import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RESTART_INTERVAL_MS,
  SILENCE_LIMIT_MS,
  WorkerSupervisor,
  type InferenceWorker,
} from '@/entrypoints/offscreen/worker-supervisor';
import type { WorkerMessage, WorkerRequest } from '@/inference/worker';
import { addDrafts, commitAbandonedDrafts, loadDrafts, saveDraft } from '@/shared/drafts';
import type { EngineStatus } from '@/shared/messages';
import { addWithoutMoving, DEFAULT_THRESHOLD, THRESHOLD_MAX, THRESHOLD_MIN, THRESHOLD_STEP, type Settings } from '@/shared/settings';
import { parseOverrideInput } from '@/ui/override-input';
import { isBlocklistOnly, relevanceBars, strictnessLabel } from '@/ui/strictness';

/** An in-memory chrome.storage area. `onSet` runs just before each write lands, to interleave another writer. */
function storageArea(onSet: () => void | Promise<void> = () => {}) {
  const data = new Map<string, unknown>();
  return {
    data,
    async get(keys: string | string[]) {
      return Object.fromEntries([keys].flat().filter((key) => data.has(key)).map((key) => [key, data.get(key)]));
    },
    async set(items: Record<string, unknown>) {
      await onSet();
      for (const [key, value] of Object.entries(items)) data.set(key, structuredClone(value));
    },
    async remove(key: string) {
      data.delete(key);
    },
  };
}

function stubStorage(onSettingsWrite?: () => void | Promise<void>) {
  const local = storageArea(onSettingsWrite);
  const session = storageArea();
  vi.stubGlobal('chrome', { storage: { local, session } });
  const lists = () => {
    const stored = local.data.get('settings') as Pick<Settings, 'allow' | 'block'> | undefined;
    return { allow: stored?.allow ?? [], block: stored?.block ?? [] };
  };
  const setLists = (allow: string[], block: string[]) => local.data.set('settings', { consent: true, enabled: true, allow, block });
  return { local, session, lists, setLists };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('adding unconfirmed topics', () => {
  it('adds to one list and never takes a topic off the other', () => {
    const start = { allow: ['chess'], block: ['Gaming'] };
    const { settings, kept } = addWithoutMoving(start, 'allow', 'gaming, piano');
    expect(settings).toEqual({ allow: ['chess', 'piano'], block: ['Gaming'] });
    expect(kept).toEqual(['gaming']);
  });

  it('changes nothing when the same text is added again', () => {
    const once = addWithoutMoving({ allow: ['chess'], block: [] }, 'allow', 'Piano').settings;
    expect(addWithoutMoving(once, 'allow', 'piano').settings).toEqual(once);
  });

  it('lets "never show me" win when both fields hold the same new topic', () => {
    const { settings, rest } = addDrafts({ allow: [], block: [] }, { allow: 'gaming', block: 'gaming' });
    expect(settings).toEqual({ allow: [], block: ['gaming'] });
    expect(rest).toEqual({ allow: 'gaming', block: '' });
  });
});

describe('drafts left behind by a closed page', () => {
  it('are added to their lists and taken out of the store', async () => {
    const { lists, setLists } = stubStorage();
    setLists(['chess'], []);
    await saveDraft('allow', 'pian');
    await saveDraft('block', 'gambling');
    await commitAbandonedDrafts();
    expect(lists()).toEqual({ allow: ['chess', 'pian'], block: ['gambling'] });
    expect(await loadDrafts()).toEqual({ allow: '', block: '' });
  });

  it('are not committed again after the user removed or moved the topic', async () => {
    const { lists, setLists } = stubStorage();
    setLists([], []);
    await saveDraft('allow', 'news');
    await commitAbandonedDrafts();
    expect(lists().allow).toEqual(['news']);

    // The user takes the chip off "Show me" and puts the topic on "Never show me"; then another page closes.
    setLists([], ['news']);
    await commitAbandonedDrafts();
    expect(lists()).toEqual({ allow: [], block: ['news'] });
  });

  it('do not write settings when there is nothing to commit', async () => {
    const { local } = stubStorage();
    await saveDraft('allow', '   ');
    await commitAbandonedDrafts();
    expect(local.data.has('settings')).toBe(false);
  });

  it('never move a topic off the other list: the text stays a draft', async () => {
    const { lists, setLists } = stubStorage();
    setLists(['chess'], ['gaming']);
    await saveDraft('allow', 'gaming');
    await commitAbandonedDrafts();
    await commitAbandonedDrafts();
    expect(lists()).toEqual({ allow: ['chess'], block: ['gaming'] });
    expect(await loadDrafts()).toEqual({ allow: 'gaming', block: '' });
  });

  it('agree with the closing page when its own last write lands as well', async () => {
    const { lists, setLists } = stubStorage();
    setLists(['chess', 'pian'], []); // the page's write on blur made it
    await saveDraft('allow', 'pian'); // but it did not live to clear its draft
    await commitAbandonedDrafts();
    expect(lists()).toEqual({ allow: ['chess', 'pian'], block: [] });
    expect(await loadDrafts()).toEqual({ allow: '', block: '' });
  });

  it('leave alone what was typed while the commit was under way', async () => {
    const { lists, setLists } = stubStorage(() => saveDraft('allow', 'piano lessons'));
    setLists([], []);
    await saveDraft('allow', 'piano');
    await commitAbandonedDrafts();
    expect(lists().allow).toEqual(['piano']);
    expect((await loadDrafts()).allow).toBe('piano lessons');
  });
});

describe('strictness', () => {
  it('reads "Balanced" at the default and names both ends of the slider', () => {
    expect(strictnessLabel(THRESHOLD_MIN)).toBe('Relaxed');
    expect(strictnessLabel(DEFAULT_THRESHOLD)).toBe('Balanced');
    expect(strictnessLabel(THRESHOLD_MAX)).toBe('Very strict');
  });

  it('only ever gets stricter along the slider, and reaches every label', () => {
    const order = ['Relaxed', 'Balanced', 'Strict', 'Very strict'];
    const steps = Math.round((THRESHOLD_MAX - THRESHOLD_MIN) / THRESHOLD_STEP);
    const ranks = Array.from({ length: steps + 1 }, (_, i) => order.indexOf(strictnessLabel(THRESHOLD_MIN + i * THRESHOLD_STEP)));
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
    expect(new Set(ranks).size).toBe(order.length);
  });

  it('turns the bar round for "never show me" topics when there is no "show me" topic', () => {
    const strict = DEFAULT_THRESHOLD + 1;
    expect(isBlocklistOnly({ allow: [], block: ['crypto'] })).toBe(true);
    expect(isBlocklistOnly({ allow: ['chess'], block: ['crypto'] })).toBe(false);
    expect(isBlocklistOnly({ allow: [], block: [] })).toBe(false);

    const blocklistOnly = relevanceBars({ allow: [], block: ['crypto'], threshold: strict });
    expect(blocklistOnly.allow).toBe(strict);
    expect(blocklistOnly.block).toBeCloseTo(DEFAULT_THRESHOLD - 1, 10);
    expect(relevanceBars({ allow: ['chess'], block: ['crypto'], threshold: strict })).toEqual({ allow: strict, block: strict });
    expect(relevanceBars({ allow: [], block: ['crypto'], threshold: DEFAULT_THRESHOLD }).block).toBeCloseTo(DEFAULT_THRESHOLD, 10);
  });
});

describe('overrides field', () => {
  const video = { kind: 'video', videoId: 'dQw4w9WgXcQ' };

  it('takes any plain text for a channel, even when it is as long as a video id', () => {
    for (const name of ['3Blue1Brown', 'Numberphile', 'CrashCourse', '@veritasium', 'Tom Scott']) {
      expect(parseOverrideInput(` ${name} `)).toEqual({ kind: 'channel', key: name });
    }
    expect(parseOverrideInput('   ')).toBeNull();
  });

  it('recognises video links with or without "https://"', () => {
    for (const link of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s',
      'youtube.com/watch?v=dQw4w9WgXcQ',
      'www.youtube.com/shorts/dQw4w9WgXcQ',
      'm.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ?si=abc',
      'youtu.be/dQw4w9WgXcQ',
    ]) {
      expect(parseOverrideInput(link), link).toEqual(video);
    }
  });

  it('reduces channel links to the handle or id that identifies the channel', () => {
    expect(parseOverrideInput('youtube.com/@veritasium/videos')).toEqual({ kind: 'channel', key: '@veritasium' });
    expect(parseOverrideInput('https://www.youtube.com/channel/UCHnyfMqiRRG1u-2MsSQLbXA')).toEqual({ kind: 'channel', key: 'UCHnyfMqiRRG1u-2MsSQLbXA' });
    expect(parseOverrideInput('https://www.youtube.com/@Caf%C3%A9')).toEqual({ kind: 'channel', key: '@Café' });
  });

  it('does not take an old channel link, whose name is nowhere on the channel or its cards', () => {
    for (const link of ['https://www.youtube.com/c/inanutshell', 'youtube.com/c/inanutshell/videos', 'https://m.youtube.com/user/Kurzgesagt']) {
      expect(parseOverrideInput(link), link).toEqual({ kind: 'old-channel-link' });
    }
  });

  it('rejects links that are neither', () => {
    for (const link of ['youtube.com', 'https://www.youtube.com/feed/subscriptions', 'youtu.be/short', 'https://example.com/watch?v=dQw4w9WgXcQ']) {
      expect(parseOverrideInput(link), link).toEqual({ kind: 'unknown-link' });
    }
  });
});

describe('inference worker supervisor', () => {
  class FakeWorker implements InferenceWorker {
    onmessage: ((event: MessageEvent<WorkerMessage>) => void) | null = null;
    onerror: ((event: ErrorEvent) => void) | null = null;
    readonly requests: WorkerRequest[] = [];
    terminated = false;
    postMessage(request: WorkerRequest): void {
      this.requests.push(request);
    }
    terminate(): void {
      this.terminated = true;
    }
    say(message: WorkerMessage): void {
      this.onmessage?.({ data: message } as MessageEvent<WorkerMessage>);
    }
    answer(index: number, value: unknown): void {
      this.say({ kind: 'result', id: this.requests[index]!.id, result: { ok: true, value } });
    }
    crash(message: string): void {
      this.onerror?.({ message } as ErrorEvent);
    }
  }

  const loading: EngineStatus = { state: 'loading', progress: 0.5, device: null };

  function setup() {
    const workers: FakeWorker[] = [];
    const statuses: EngineStatus[] = [];
    const supervisor = new WorkerSupervisor(
      () => {
        workers.push(new FakeWorker());
        return workers[workers.length - 1]!;
      },
      (status) => statuses.push(status),
    );
    return { supervisor, workers, statuses };
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('relays requests, answers and status reports', async () => {
    const { supervisor, workers, statuses } = setup();
    const first = supervisor.request('status', {});
    const second = supervisor.request('warmup', { device: 'wasm' });
    expect(workers).toHaveLength(1);
    workers[0]!.say({ kind: 'status', status: loading });
    workers[0]!.answer(1, 'second');
    workers[0]!.answer(0, 'first');
    expect(await first).toEqual({ ok: true, value: 'first' });
    expect(await second).toEqual({ ok: true, value: 'second' });
    expect(statuses).toEqual([loading]);
  });

  it('answers the waiting requests when the worker crashes, and starts a fresh worker for the next one', async () => {
    const { supervisor, workers } = setup();
    const lost = supervisor.request('classify', {});
    await vi.advanceTimersByTimeAsync(RESTART_INTERVAL_MS);
    workers[0]!.crash('out of memory');
    expect(await lost).toEqual({ ok: false, error: 'Inference worker crashed: out of memory' });
    expect(workers[0]!.terminated).toBe(true);

    const next = supervisor.request('status', {});
    expect(workers).toHaveLength(2);
    workers[1]!.answer(0, 'idle');
    expect(await next).toEqual({ ok: true, value: 'idle' });
  });

  it('does not restart a worker that dies on every start more often than the restart interval', async () => {
    const { supervisor, workers } = setup();
    void supervisor.request('warmup', {});
    workers[0]!.crash('bad module');

    expect(await supervisor.request('classify', {})).toEqual({ ok: false, error: 'Inference worker crashed: bad module' });
    expect(workers).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(RESTART_INTERVAL_MS);
    void supervisor.request('classify', {});
    expect(workers).toHaveLength(2);
  });

  it('gives up on a worker that stays silent with requests waiting', async () => {
    const { supervisor, workers } = setup();
    const stuck = supervisor.request('classify', {});
    await vi.advanceTimersByTimeAsync(SILENCE_LIMIT_MS);
    expect(await stuck).toEqual({ ok: false, error: 'Inference worker stopped responding' });
    expect(workers[0]!.terminated).toBe(true);

    void supervisor.request('classify', {});
    expect(workers).toHaveLength(2);
  });

  it('does not mistake a slow model load for a hang while progress keeps coming', async () => {
    const { supervisor, workers } = setup();
    let settled = false;
    const slow = supervisor.request('warmup', {}).then((result) => {
      settled = true;
      return result;
    });
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(SILENCE_LIMIT_MS - 1000);
      workers[0]!.say({ kind: 'status', status: loading });
    }
    expect(settled).toBe(false);
    workers[0]!.answer(0, 'ready');
    expect(await slow).toEqual({ ok: true, value: 'ready' });

    // With nothing waiting, an idle worker is left alone however long it is quiet.
    await vi.advanceTimersByTimeAsync(SILENCE_LIMIT_MS * 3);
    expect(workers[0]!.terminated).toBe(false);
  });
});
