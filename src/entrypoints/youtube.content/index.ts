import './style.css';
import type { EvidenceKind, Verdict, VideoMeta } from '@/engine/types';
import { send } from '@/shared/messages';
import { filterMode, loadSettings, normalizeSettings, watchSettings, type Settings } from '@/shared/settings';
import { FeedFilter } from '@/youtube/feed-filter';
import { gatherEvidence } from '@/youtube/gather';
import { hideNotice, showNotice, type OverlayAction } from '@/youtube/overlay';
import { PageBridge } from '@/youtube/page-bridge';
import { ATTR } from '@/youtube/selectors';
import { WatchGuard } from '@/youtube/watch-guard';

/** Upper bound on how long feed cards wait for a channel's feed. */
const CARD_EVIDENCE_TIMEOUT_MS = 3000;
/** How long a page hidden ahead of its settings waits for them before it is shown unfiltered. */
const SETTINGS_TIMEOUT_MS = 2000;

/**
 * Nothing on YouTube may be hidden or held before the user is known to have agreed, and settings cannot
 * be read synchronously. This flag in YouTube's own localStorage records that filtering was on the last
 * time settings were applied on a YouTube page; only then is a new page hidden ahead of its settings.
 * It says no more than the data-ff attribute already tells the page, and holds no topics.
 */
const ACTIVE_FLAG = 'focusfeed:active';

function wasActive(): boolean {
  try {
    return localStorage.getItem(ACTIVE_FLAG) === '1';
  } catch {
    return false; // storage blocked for this site: wait for the settings instead
  }
}

function rememberActive(active: boolean): void {
  try {
    if (active) localStorage.setItem(ACTIVE_FLAG, '1');
    else localStorage.removeItem(ACTIVE_FLAG);
  } catch {
    // Storage blocked for this site: the next page is simply not hidden ahead of its settings.
  }
}

/** Settings that change nothing about what is shown or how it is checked (where the model runs, what a block screen offers). */
const UNRELATED_SETTINGS: readonly (keyof Settings)[] = ['device', 'suggestTopics'];

/** Whether two settings filter YouTube identically. Any field not known to be unrelated counts, so a new one is never missed. */
function sameFiltering(a: Settings, b: Settings): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof Settings)[]);
  return [...keys].every((key) => UNRELATED_SETTINGS.includes(key) || JSON.stringify(a[key]) === JSON.stringify(b[key]));
}

/** The page shows one notice at a time; when several apply, the one listed first wins. */
const NOTICE_KINDS = ['settings', 'engine', 'stall'] as const;
type NoticeKind = (typeof NOTICE_KINDS)[number];
interface Notice {
  text: string;
  action: OverlayAction;
}

export default defineContentScript({
  matches: ['*://www.youtube.com/*'],
  runAt: 'document_start',
  main(ctx) {
    const root = document.documentElement;

    // Filtering was on when YouTube was last open: assume it still is until settings arrive (a few ms),
    // because hiding briefly beats flashing a feed. Otherwise the page is left alone until they do.
    const hiddenEarly = wasActive();
    if (hiddenEarly) root.setAttribute(ATTR.root, 'on');

    // ---- notices: each kind is raised and cleared by its own owner, so one never removes another's
    const notices = new Map<NoticeKind, Notice>();
    const notify = (kind: NoticeKind, notice: Notice | null) => {
      if (notice) notices.set(kind, notice);
      else if (!notices.delete(kind)) return;
      const top = NOTICE_KINDS.find((k) => notices.has(k));
      if (top) showNotice(top, notices.get(top)!.text, notices.get(top)!.action);
      else hideNotice();
    };

    // ---- statistics: count each video once per page, report in small batches
    const counted = new Set<string>();
    const delta = { allowed: 0, blocked: 0 };
    let statsTimer: ReturnType<typeof setTimeout> | null = null;
    const flushStats = () => {
      statsTimer = null;
      if (!ctx.isValid || (delta.allowed === 0 && delta.blocked === 0)) return;
      const payload = { ...delta };
      delta.allowed = delta.blocked = 0;
      send({ type: 'stats-add', ...payload }).catch(() => {});
    };
    const onDecision = (verdict: Verdict) => {
      if (counted.has(verdict.videoId)) return;
      counted.add(verdict.videoId);
      if (verdict.allowed) delta.allowed++;
      else delta.blocked++;
      statsTimer ??= setTimeout(flushStats, 1500);
    };

    const classify = async (videos: VideoMeta[]): Promise<Verdict[]> => {
      if (!ctx.isValid) throw new Error('Guestlist was updated — reload this tab.');
      return (await send({ type: 'classify', videos })).verdicts;
    };

    const bridge = new PageBridge();

    const classifyCards = async (videos: VideoMeta[]): Promise<Verdict[]> => classify(await bridge.nameChannels(videos));

    // Close calls on feed cards may only use the channel's public feed (never anything about the video itself).
    const enrich = async (requests: { meta: VideoMeta; wants: EvidenceKind[] }[]): Promise<(VideoMeta | null)[]> => {
      const [videos, channelIds] = await Promise.all([
        bridge.nameChannels(requests.map((r) => r.meta)),
        bridge.channelIds(requests.filter((r) => r.wants.includes('channel')).map((r) => r.meta.videoId)),
      ]);
      return Promise.all(
        requests.map(async ({ wants }, i) => {
          const enriched = await gatherEvidence(videos[i]!, wants, { bridge, surface: 'card', timeoutMs: CARD_EVIDENCE_TIMEOUT_MS, channelIds });
          return enriched === videos[i] ? null : enriched;
        }),
      );
    };

    const feed = new FeedFilter({
      classify: classifyCards,
      onDecision,
      enrich,
      onStall: (hidden, resume) =>
        notify('stall', {
          text: `The last ${hidden} items here were all hidden, so Guestlist paused loading more.`,
          action: { label: 'Keep looking', onClick: resume },
        }),
      onResume: () => notify('stall', null),
      onError: (message, retry) =>
        notify('engine', {
          text: `Guestlist can’t check videos right now, so they stay hidden (${message}). You can pause it from its toolbar button.`,
          action: { label: 'Try again', onClick: retry },
        }),
      onRecover: () => notify('engine', null),
    });
    const suggest = async (video: VideoMeta): Promise<string[]> => {
      if (!ctx.isValid) return [];
      return (await send({ type: 'suggest-topics', video })).topics;
    };
    const guard = new WatchGuard({ classify, onDecision, bridge, suggest });
    if (hiddenEarly) guard.holdEarly();

    let settingsKnown = false;
    /** The settings feed and guard were last configured with. */
    let applied: Settings | null = null;
    const applySettings = (settings: Settings) => {
      settingsKnown = true;
      notify('settings', null);
      const mode = filterMode(settings);
      const active = mode !== 'off';
      root.toggleAttribute(ATTR.rootDebug, active && settings.debug);
      const shortsOff = settings.consent && settings.enabled && settings.disableShorts;
      root.toggleAttribute(ATTR.rootNoShorts, shortsOff);
      if (active) {
        root.setAttribute(ATTR.root, 'on');
        root.setAttribute(ATTR.mode, mode);
      } else {
        root.removeAttribute(ATTR.root);
        root.removeAttribute(ATTR.mode);
      }
      rememberActive(active || shortsOff);
      // The page's own data is read (on request) only while filtering is on; switching it off forgets what was read.
      bridge.setActive(active);
      guard.setSuggestTopics(active && settings.suggestTopics);
      // Re-configuring re-hides and re-checks everything on the page: only for a change that can alter a verdict.
      if (!applied || !sameFiltering(applied, settings)) {
        feed.configure({ mode, disableShorts: shortsOff, deepCheck: settings.deepCheck, debug: settings.debug });
        guard.configure(settings);
      }
      applied = settings;
      // Only now is the page watched and read; never before the settings say filtering is on.
      if (active) feed.start();
    };

    // Settings that fail to arrive, or take too long, must not leave YouTube hidden and paused:
    // show it unfiltered and say so. Whenever they do arrive (late, on retry, or changed) they apply.
    const failOpen = () => {
      if (settingsKnown || !ctx.isValid) return;
      root.removeAttribute(ATTR.root);
      guard.configure(normalizeSettings(undefined));
      // A page that was never hidden early belongs to someone who may not have agreed yet: say nothing.
      if (!hiddenEarly) return;
      notify('settings', {
        text: 'Guestlist couldn’t read its settings, so nothing on this page is filtered.',
        action: { label: 'Try again', onClick: readSettings },
      });
    };
    const readSettings = () => {
      const watchdog = ctx.setTimeout(failOpen, SETTINGS_TIMEOUT_MS);
      void loadSettings()
        .then((settings) => {
          if (ctx.isValid) applySettings(settings);
        }, failOpen)
        .finally(() => clearTimeout(watchdog));
    };
    readSettings();
    const unwatch = watchSettings(applySettings);

    // ---- SPA navigation: YouTube's own events, history, and a cheap URL poll as a safety net
    let lastUrl = location.href;
    const onNavigate = (event?: Event) => {
      // The address changes first. Until the new page is there, the one being left goes on adding cards, and may
      // have paused again: so once more when it has arrived.
      if (location.href !== lastUrl || event?.type === 'yt-navigate-finish') {
        lastUrl = location.href;
        feed.navigated();
      }
      guard.refresh();
    };
    for (const name of ['yt-navigate-start', 'yt-navigate-finish', 'yt-page-data-updated']) {
      ctx.addEventListener(document, name as keyof DocumentEventMap, onNavigate);
    }
    ctx.addEventListener(window, 'popstate', onNavigate);
    ctx.setInterval(() => {
      if (location.href !== lastUrl) onNavigate();
    }, 300);

    ctx.addEventListener(document, 'visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushStats();
    });

    // Extension reloaded/updated: this script is orphaned. Stop filtering rather than hide YouTube forever.
    ctx.onInvalidated(() => {
      unwatch();
      feed.stop();
      guard.dispose();
      notices.clear();
      hideNotice();
      for (const attr of [ATTR.root, ATTR.mode, ATTR.rootDebug, ATTR.rootNoShorts, ATTR.paused, ATTR.watch, ATTR.verdict]) root.removeAttribute(attr);
    });
  },
});
