/**
 * Background service worker. Deliberately stateless apart from caches that can
 * be rebuilt at any time: Chrome may suspend it whenever it is idle, and every
 * incoming message must be serviceable from a cold start.
 */
import { commitAbandonedDrafts } from '@/shared/drafts';
import { DRAFT_PORT, type ClientMessage, type EngineApi, type EngineMethod, type OffscreenRequest, type RpcResult } from '@/shared/messages';
import { isFilteringActive, loadSettings, MAX_TOPICS, toClassifierConfig, watchSettings, type Settings } from '@/shared/settings';
import { addToStats, deleteOldDays, emptyStats, loadStats, saveStats } from '@/shared/stats';

const OFFSCREEN_URL = 'offscreen.html';

export default defineBackground(() => {
  // ---- settings (cached per service-worker lifetime, kept fresh by storage events)
  let settings: Promise<Settings> | null = null;
  const getSettings = () => (settings ??= loadSettings());
  watchSettings((next) => {
    settings = Promise.resolve(next);
    showStartBadge(next);
  });

  /**
   * Topics are set but filtering was never started (for example, settings carried over from a version
   * without the first-run consent step): YouTube is deliberately left alone until the user agrees, so say
   * so on the toolbar icon instead of leaving it silently unfiltered.
   */
  function showStartBadge(s: Settings): void {
    const waiting = !s.consent && (s.allow.length > 0 || s.block.length > 0);
    void chrome.action.setBadgeText({ text: waiting ? '!' : '' }).catch(() => {});
    void chrome.action.setTitle({ title: waiting ? 'Guestlist: not started yet. Click to review and start filtering.' : 'Guestlist' }).catch(() => {});
    if (waiting) void chrome.action.setBadgeBackgroundColor({ color: '#b45309' }).catch(() => {});
  }

  // ---- offscreen inference runtime
  let creating: Promise<void> | null = null;

  async function ensureOffscreen(): Promise<void> {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    if (contexts.length > 0) return;
    creating ??= chrome.offscreen
      .createDocument({
        url: OFFSCREEN_URL,
        reasons: ['WORKERS'],
        justification: 'Runs the on-device embedding model in a Web Worker to classify video titles.',
      })
      .catch((error: unknown) => {
        // A concurrent service-worker instance may have created it first.
        if (!String(error).includes('Only a single offscreen document')) throw error;
      })
      .finally(() => {
        creating = null;
      });
    await creating;
  }

  async function engine<M extends EngineMethod>(
    method: M,
    params: Parameters<EngineApi[M]>[0],
  ): Promise<Awaited<ReturnType<EngineApi[M]>>> {
    type Value = Awaited<ReturnType<EngineApi[M]>>;
    const request: OffscreenRequest = { target: 'offscreen', method, params };
    for (let attempt = 0; ; attempt++) {
      await ensureOffscreen();
      try {
        const result = (await chrome.runtime.sendMessage(request)) as RpcResult<Value> | undefined;
        if (!result) throw new Error('Receiving end does not exist');
        if (!result.ok) throw new Error(result.error);
        return result.value;
      } catch (error) {
        // The document can be mid-load right after creation; retry briefly.
        const transient = String(error).includes('Receiving end does not exist');
        if (!transient || attempt >= 4) throw error;
        await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
      }
    }
  }

  // ---- statistics (serialised read-modify-write)
  let statsChain: Promise<unknown> = deleteOldDays().catch(() => {});
  function updateStats(allowed: number, blocked: number): Promise<unknown> {
    statsChain = statsChain
      .then(async () => saveStats(addToStats(await loadStats(), { allowed, blocked })))
      .catch(() => {});
    return statsChain;
  }

  async function handle(message: ClientMessage): Promise<unknown> {
    switch (message.type) {
      case 'classify': {
        const s = await getSettings();
        const verdicts = await engine('classify', {
          videos: message.videos,
          config: toClassifierConfig(s),
          device: s.device,
          alwaysScore: s.debug,
        });
        return { verdicts };
      }
      case 'score-text': {
        const s = await getSettings();
        return engine('scoreText', { text: message.text, config: toClassifierConfig(s), device: s.device });
      }
      case 'explain-topic':
        return engine('explainTopic', { topic: message.topic, device: (await getSettings()).device });
      case 'suggest-topics': {
        const s = await getSettings();
        // Only for someone who chose to see suggestions, only while filtering is on, and only while there is
        // room on "show me" for one more topic (a full list would silently drop it).
        if (!s.suggestTopics || !isFilteringActive(s) || s.allow.length >= MAX_TOPICS) return { topics: [] };
        return {
          topics: await engine('suggestTopics', {
            video: message.video,
            config: toClassifierConfig(s),
            deepCheck: s.deepCheck,
            device: s.device,
          }),
        };
      }
      case 'engine-status':
        return engine('status', {});
      case 'warmup': {
        // A page that has just changed Acceleration names the backend it wants: its write may not
        // have reached the settings cached here yet.
        const requested = message.device === 'webgpu' || message.device === 'wasm' ? message.device : null;
        return engine('warmup', { device: requested ?? (await getSettings()).device });
      }
      case 'clear-cache':
        await engine('clearCache', {});
        return { ok: true };
      case 'stats-add':
        await updateStats(message.allowed, message.blocked);
        return { ok: true };
      case 'stats-get':
        await statsChain;
        return loadStats();
      case 'stats-reset': {
        const fresh = emptyStats();
        statsChain = statsChain.then(() => saveStats(fresh));
        await statsChain;
        return fresh;
      }
    }
  }

  chrome.runtime.onMessage.addListener((message: ClientMessage | OffscreenRequest, _sender, sendResponse) => {
    // Ignore traffic addressed to the offscreen document and its status broadcasts.
    if (!message || 'target' in message || !('type' in message)) return;
    if ((message.type as string) === 'engine-status-changed') return;
    handle(message).then(
      (value) => sendResponse({ ok: true, value } satisfies RpcResult<unknown>),
      (error: unknown) =>
        sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) } satisfies RpcResult<unknown>),
    );
    return true;
  });

  // The toolbar popup is destroyed the moment it loses focus, often before a topic that was still being
  // typed has been saved. A page with such text holds this port open; when the port closes the page is
  // gone and we finish the job from the draft store. No copy of the text is kept here.
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== DRAFT_PORT) return;
    // The heartbeats say nothing; receiving them is what keeps this worker running to see the port close.
    port.onMessage.addListener(() => {});
    port.onDisconnect.addListener(() => void commitAbandonedDrafts().catch(() => {}));
  });

  chrome.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'install') void chrome.runtime.openOptionsPage();
  });

  // Load the model eagerly so the first YouTube page does not wait for it, but only when there is
  // something to filter: switched off, not started or without topics, nothing would use it.
  const warm = () =>
    void getSettings()
      .then((s) => {
        showStartBadge(s);
        return isFilteringActive(s) ? engine('warmup', { device: s.device }) : undefined;
      })
      .catch(() => {});
  chrome.runtime.onStartup.addListener(warm);
  chrome.runtime.onInstalled.addListener(warm);
});
