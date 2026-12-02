import { useCallback, useEffect, useRef, useState } from 'react';
import { loadDrafts, saveDraft, type Drafts } from '@/shared/drafts';
import { DRAFT_HEARTBEAT_MS, DRAFT_PORT, send, type EngineStatus, type EngineStatusBroadcast } from '@/shared/messages';
import { loadSettings, normalizeSettings, saveSettings, watchSettings, type Device, type Settings, type TopicList } from '@/shared/settings';
import { loadStats, STATS_KEY, type Stats } from '@/shared/stats';

/** Applies a change at once; the promise settles when it has reached storage. */
export type UpdateSettings = (patch: (current: Settings) => Settings) => Promise<void>;

export function useSettings(): [Settings | null, UpdateSettings] {
  const [settings, setSettings] = useState<Settings | null>(null);
  // The newest settings known here, ahead of React's render cycle, so that updates made in the same tick build on each other.
  const latest = useRef<Settings | null>(null);
  // Our own writes still on their way to storage. Their change events arrive late and would briefly undo newer edits.
  const writing = useRef(0);

  const adopt = useCallback((stored: Settings) => {
    if (writing.current > 0) return;
    latest.current = stored;
    setSettings(stored);
  }, []);

  useEffect(() => {
    void loadSettings().then(adopt);
    return watchSettings(adopt);
  }, [adopt]);

  const update = useCallback<UpdateSettings>(
    (patch) => {
      if (!latest.current) return Promise.resolve();
      const next = normalizeSettings(patch(latest.current));
      latest.current = next;
      setSettings(next);
      // Saved right here rather than in a state updater: the popup may close before React renders again.
      writing.current += 1;
      return saveSettings(next)
        .catch(() => undefined)
        .then(() => {
          writing.current -= 1;
          // Storage is the truth again: pick up a failed write, or what another page changed in the meantime.
          if (writing.current === 0) void loadSettings().then(adopt);
        });
    },
    [adopt],
  );

  return [settings, update];
}

export function useStats(): Stats | null {
  const [stats, setStats] = useState<Stats | null>(null);
  useEffect(() => {
    const refresh = () => void loadStats().then(setStats);
    refresh();
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes[STATS_KEY]) refresh();
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);
  return stats;
}

/** Starts loading the model (if it is not loaded yet) and tracks its progress. */
export function useEngineStatus(device: Device | undefined): [EngineStatus, () => void] {
  const [status, setStatus] = useState<EngineStatus>({ state: 'loading', progress: 0, device: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!device) return;
    let cancelled = false;
    const onMessage = (message: EngineStatusBroadcast) => {
      if (message?.type === 'engine-status-changed') setStatus(message.status);
    };
    chrome.runtime.onMessage.addListener(onMessage);
    // The device goes with the request: the background may not have seen a change made a moment ago.
    send({ type: 'warmup', device }).then(
      (s) => !cancelled && setStatus(s),
      (e: unknown) =>
        !cancelled &&
        setStatus({ state: 'error', progress: 0, device: null, detail: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      cancelled = true;
      chrome.runtime.onMessage.removeListener(onMessage);
    };
  }, [device, attempt]);

  return [status, () => setAttempt((n) => n + 1)];
}

/** What each topic field on this page holds uncommitted. */
const held: Drafts = { allow: '', block: '' };
let draftPort: chrome.runtime.Port | null = null;
let heartbeat: ReturnType<typeof setInterval> | null = null;

/** Tells the background this page is still here, connecting first if there is no port (yet, or any more). */
function beat(): void {
  try {
    if (!draftPort) {
      const port = chrome.runtime.connect({ name: DRAFT_PORT });
      // The service worker was restarted. The next beat reconnects; until then the draft store still has the text.
      port.onDisconnect.addListener(() => {
        if (draftPort === port) draftPort = null;
      });
      draftPort = port;
    }
    draftPort.postMessage('alive');
  } catch {
    draftPort = null;
  }
}

/**
 * Records what a field holds, and keeps the background watching this page for as long as any field
 * holds something: if the page goes away then, the background commits the text (see background.ts).
 */
function hold(list: TopicList, text: string): void {
  held[list] = text;
  const holding = held.allow !== '' || held.block !== '';
  if (holding && !heartbeat) {
    beat();
    heartbeat = setInterval(beat, DRAFT_HEARTBEAT_MS);
  } else if (!holding && heartbeat) {
    clearInterval(heartbeat);
    heartbeat = null;
  }
}

/**
 * Text typed into a topic field but not committed yet.
 *
 * The toolbar popup is destroyed the moment it loses focus, and a write made on the way out (on blur) often does
 * not reach storage in time. So every keystroke goes to the draft store (see shared/drafts.ts), which is the one
 * copy of the text outside this field: the background commits it from there if this page disappears, and if even
 * that does not happen, the next page finds it there and shows it in the field again.
 */
export function useSavedDraft(list: TopicList) {
  const [draft, setState] = useState('');
  // The field's text ahead of React's render cycle.
  const field = useRef('');

  const show = useCallback(
    (text: string) => {
      field.current = text;
      setState(text);
      hold(list, text);
    },
    [list],
  );

  // Text an earlier page left behind that nobody committed: back into the field, for the user to finish.
  useEffect(() => {
    let cancelled = false;
    loadDrafts().then(
      (left) => {
        if (!cancelled && left[list] && field.current === '') show(left[list]);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [list, show]);

  return {
    draft,
    /** Updates the field and the stored draft. */
    setDraft(text: string) {
      show(text);
      void saveDraft(list, text).catch(() => undefined);
    },
    /**
     * For a commit that may not arrive (the page may be closing): leaves `rest` in the field now, but keeps the
     * stored draft as it is until `stored` settles, so the text is not lost with the write. Text typed in the
     * meantime wins.
     */
    settleWhen(stored: Promise<void>, rest = '') {
      if (field.current === rest) return;
      show(rest);
      void stored.then(() => {
        if (field.current === rest) void saveDraft(list, rest).catch(() => undefined);
      });
    },
  };
}

export type TopicExplanationState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; related: string[] };

/** Related terms per topic. They depend only on the bundled knowledge base, so they are kept for the page's lifetime. */
const explanations = new Map<string, string[]>();

/** How the engine understands a topic (the related terms matched alongside it), or null when no topic is given. */
export function useTopicExplanation(topic: string | null): TopicExplanationState | null {
  const [fetched, setFetched] = useState<{ topic: string; state: TopicExplanationState } | null>(null);

  useEffect(() => {
    if (!topic || explanations.has(topic)) return;
    let cancelled = false;
    send({ type: 'explain-topic', topic }).then(
      ({ related }) => {
        explanations.set(topic, related);
        if (!cancelled) setFetched({ topic, state: { status: 'ready', related } });
      },
      () => !cancelled && setFetched({ topic, state: { status: 'error' } }),
    );
    return () => {
      cancelled = true;
    };
  }, [topic]);

  if (!topic) return null;
  const cached = explanations.get(topic);
  if (cached) return { status: 'ready', related: cached };
  return fetched?.topic === topic ? fetched.state : { status: 'loading' };
}
