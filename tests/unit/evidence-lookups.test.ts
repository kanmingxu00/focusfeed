import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '@/shared/settings';

/**
 * The "look closer" lookups (src/youtube/evidence.ts), run against a stand-in for extension
 * storage and for YouTube. The module keeps its limits in module state, so each test loads a
 * fresh copy; time is driven by hand.
 */

const BACKOFF_KEY = 'evidenceBackoffUntil';
const BUDGET_KEY = 'evidenceChannelLookups';
const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

const channel = (n: number) => `UC${String(n).padStart(22, '0')}`;
const FEED = '<feed><entry><yt:videoId>aaaaaaaaaaa</yt:videoId><title>An upload</title></entry></feed>';
const TRANSCRIPT = '{"transcriptSegmentViewModel":{"simpleText":"hello and welcome"}}';
const REDIRECT = { type: 'opaqueredirect', status: 0, ok: false, body: null } as unknown as Response;

type Reply = (url: string, signal: AbortSignal) => Response | Promise<Response>;
type StorageListener = (changes: Record<string, { newValue?: unknown }>, area: string) => void;

const youtube: Reply = (url) => new Response(url.includes('get_panel') ? TRANSCRIPT : FEED);
/** A request that is never answered: it ends only when it is aborted. */
const silence: Reply = (_url, signal) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));

async function load(initial: Record<string, unknown> = {}) {
  vi.resetModules();
  const store: Record<string, unknown> = { ...initial };
  const listeners: StorageListener[] = [];
  /** A write to extension storage, by this tab or any other: every tab hears about it. */
  const write = (patch: Record<string, unknown>) => {
    Object.assign(store, structuredClone(patch));
    const changes = Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, { newValue: structuredClone(value) }]));
    for (const listener of listeners) listener(changes, 'local');
  };
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: async (keys: string[]) => Object.fromEntries(keys.filter((key) => key in store).map((key) => [key, store[key]])),
        set: async (patch: Record<string, unknown>) => write(patch),
      },
      onChanged: { addListener: (listener: StorageListener) => listeners.push(listener), removeListener: () => {} },
    },
  });

  const requests: { url: string; init: RequestInit }[] = [];
  const state = { reply: youtube };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    return state.reply(url, init.signal!);
  });

  const evidence = await import('@/youtube/evidence');
  await vi.advanceTimersByTimeAsync(0);
  return { ...evidence, store, write, requests, state };
}

const spent = (store: Record<string, unknown>) => (store[BUDGET_KEY] as number[] | undefined)?.length ?? 0;
const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-12-01T12:00:00Z') });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('how a lookup is sent', () => {
  it('carries no cookies and no page address, follows no redirect and leaves nothing in the cache', async () => {
    const { fetchChannel, fetchTranscript, requests } = await load();
    expect(await fetchTranscript('dQw4w9WgXcQ', null)).toBe('hello and welcome');
    expect(await fetchChannel(channel(1))).toEqual([{ title: 'An upload' }]);
    expect(requests.map((r) => r.url)).toEqual(['/youtubei/v1/get_panel?prettyPrint=false', `/feeds/videos.xml?channel_id=${channel(1)}`]);
    for (const { init } of requests) expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'origin', redirect: 'manual', cache: 'no-store' });
  });

  it('leaves out the video being judged', async () => {
    const { fetchChannel } = await load();
    expect(await fetchChannel(channel(1), 'aaaaaaaaaaa')).toEqual([]);
  });
});

describe('the queue', () => {
  it('sends only the lookups that get a turn while someone is still waiting, and charges only those', async () => {
    const { fetchChannel, requests, store } = await load();
    const results = Promise.all(Array.from({ length: 30 }, (_, i) => fetchChannel(channel(i))));
    await wait(20_000);
    // A burst of three, then one every 500 ms until the 2.5 s limit.
    expect(requests).toHaveLength(7);
    expect(spent(store)).toBe(7);
    expect((await results).filter(Boolean)).toHaveLength(7);

    // A lookup that was dropped is not remembered as a failure.
    expect(await fetchChannel(channel(29))).toEqual([{ title: 'An upload' }]);
    expect(requests).toHaveLength(8);
  });

  it('lets the transcript of the open video go ahead of channel lookups', async () => {
    const { fetchChannel, fetchTranscript, requests } = await load();
    for (let i = 0; i < 8; i++) void fetchChannel(channel(i));
    const transcript = fetchTranscript('dQw4w9WgXcQ', null);
    await wait(500);
    expect(requests).toHaveLength(4);
    expect(requests[3]!.url).toContain('get_panel');
    expect(await transcript).toBe('hello and welcome');
  });

  it('withdraws waiting and running lookups when "look closer" is switched off', async () => {
    const { fetchChannel, requests, state, write } = await load();
    state.reply = silence;
    const results = Promise.all(Array.from({ length: 8 }, (_, i) => fetchChannel(channel(i))));
    await wait(100);
    write({ settings: { ...DEFAULT_SETTINGS, consent: true, allow: ['databases'], deepCheck: false } });
    await wait(20_000);
    expect(requests).toHaveLength(3);
    expect(requests.every((r) => r.init.signal!.aborted)).toBe(true);
    expect(await results).toEqual(Array.from({ length: 8 }, () => null));
  });

  it('sends nothing for a caller that asks just after the switch-off, and resumes when switched back on', async () => {
    const { fetchChannel, fetchTranscript, requests, write } = await load();
    const on = { ...DEFAULT_SETTINGS, consent: true, allow: ['databases'] };
    write({ settings: { ...on, enabled: false } });
    expect(await fetchChannel(channel(1))).toBeNull();
    expect(await fetchTranscript('dQw4w9WgXcQ', null)).toBeNull();
    expect(requests).toHaveLength(0);

    write({ settings: on });
    expect(await fetchChannel(channel(1))).toEqual([{ title: 'An upload' }]);
    expect(await fetchTranscript('dQw4w9WgXcQ', null)).toBe('hello and welcome');
  });

  it('leaves lookups alone when an unrelated setting changes', async () => {
    const { fetchChannel, requests, write } = await load();
    const results = Promise.all(Array.from({ length: 5 }, (_, i) => fetchChannel(channel(i))));
    write({ settings: { ...DEFAULT_SETTINGS, consent: true, allow: ['databases'], threshold: 0.5 } });
    await wait(5000);
    expect(requests).toHaveLength(5);
    expect((await results).every(Boolean)).toBe(true);
  });
});

describe('limits shared between tabs', () => {
  it('stops at once when another tab backs off', async () => {
    const { fetchChannel, fetchTranscript, requests, write } = await load();
    const queued = Promise.all(Array.from({ length: 8 }, (_, i) => fetchChannel(channel(i))));
    await wait(100);
    write({ [BACKOFF_KEY]: Date.now() + HOUR });
    await wait(20_000);
    expect(requests).toHaveLength(3);
    expect((await queued).filter(Boolean)).toHaveLength(3);
    expect(await fetchChannel(channel(50))).toBeNull();
    expect(await fetchTranscript('dQw4w9WgXcQ', null)).toBeNull();
    expect(requests).toHaveLength(3);

    await wait(HOUR);
    expect(await fetchChannel(channel(50))).toEqual([{ title: 'An upload' }]);
  });

  it('honours a back-off found in storage, but not one further ahead than a back-off can be', async () => {
    const backedOff = await load({ [BACKOFF_KEY]: Date.now() + 30 * MINUTE });
    expect(await backedOff.fetchChannel(channel(1))).toBeNull();
    expect(backedOff.requests).toHaveLength(0);

    const clockChanged = await load({ [BACKOFF_KEY]: Date.now() + 1000 * HOUR });
    await wait(HOUR + 1);
    expect(await clockChanged.fetchChannel(channel(1))).not.toBeNull();
  });

  it('is not disturbed by a back-off that is already over', async () => {
    const { fetchChannel, requests, write } = await load();
    const queued = Promise.all(Array.from({ length: 5 }, (_, i) => fetchChannel(channel(i))));
    await wait(100);
    write({ [BACKOFF_KEY]: Date.now() - MINUTE });
    await wait(5000);
    expect(requests).toHaveLength(5);
    expect((await queued).every(Boolean)).toBe(true);
  });

  it("counts other tabs' channel lookups against the budget, along with its own", async () => {
    const { fetchChannel, requests, store, write } = await load();
    expect(await fetchChannel(channel(1))).not.toBeNull();
    expect(await fetchChannel(channel(2))).not.toBeNull();
    // Another tab writes its own view, which does not include the two lookups made here.
    write({ [BUDGET_KEY]: Array.from({ length: 28 }, (_, i) => Date.now() - i * 1000 - 0.5) });
    expect(await fetchChannel(channel(3))).toBeNull();
    expect(requests).toHaveLength(2);

    await wait(10 * MINUTE + 1);
    expect(await fetchChannel(channel(3))).not.toBeNull();
    // The next write carries only what is still inside the window.
    expect(spent(store)).toBe(1);
  });

  it('starts from the budget already spent before this page loaded', async () => {
    const { fetchChannel, requests } = await load({ [BUDGET_KEY]: Array.from({ length: 30 }, (_, i) => Date.now() - i * 1000) });
    expect(await fetchChannel(channel(1))).toBeNull();
    expect(requests).toHaveLength(0);
  });
});

describe('signs of throttling', () => {
  it('backs off after three redirects in a row, without following any', async () => {
    const { fetchChannel, fetchTranscript, requests, state, store } = await load();
    state.reply = () => REDIRECT;
    expect(await fetchChannel(channel(1))).toBeNull();
    expect(await fetchTranscript('dQw4w9WgXcQ', null)).toBeNull();
    expect(store[BACKOFF_KEY]).toBeUndefined();
    expect(await fetchChannel(channel(2))).toBeNull();
    expect(store[BACKOFF_KEY]).toBe(Date.now() + HOUR);

    state.reply = youtube;
    expect(await fetchChannel(channel(3))).toBeNull();
    expect(requests).toHaveLength(3);
  });

  it('does not back off for a redirect followed by a proper answer', async () => {
    const { fetchChannel, state, store } = await load();
    for (let i = 0; i < 6; i++) {
      state.reply = i % 2 === 0 ? () => REDIRECT : youtube;
      await fetchChannel(channel(i));
      await wait(1000);
    }
    expect(store[BACKOFF_KEY]).toBeUndefined();
  });

  it('backs off on 429 and charges nothing to the budget while backed off', async () => {
    const { fetchChannel, requests, state, store } = await load();
    state.reply = () => new Response('', { status: 429 });
    expect(await fetchChannel(channel(0))).toBeNull();
    expect(store[BACKOFF_KEY]).toBe(Date.now() + HOUR);

    state.reply = youtube;
    for (let i = 1; i <= 40; i++) expect(await fetchChannel(channel(i))).toBeNull();
    expect(requests).toHaveLength(1);
    expect(spent(store)).toBe(1);

    // Nothing was remembered about channels that were never asked about.
    await wait(HOUR);
    expect(await fetchChannel(channel(40))).toEqual([{ title: 'An upload' }]);
  });
});

describe('what is remembered', () => {
  it("asks for the open video's transcript once, however often it is re-checked", async () => {
    const { fetchTranscript, requests } = await load();
    const [first, second] = await Promise.all([fetchTranscript('dQw4w9WgXcQ', null), fetchTranscript('dQw4w9WgXcQ', null)]);
    expect(first).toBe('hello and welcome');
    expect(second).toBe(first);
    await wait(MINUTE);
    expect(await fetchTranscript('dQw4w9WgXcQ', null)).toBe(first);
    expect(requests).toHaveLength(1);

    // Only one transcript is held: opening another video lets go of this one.
    await fetchTranscript('aaaaaaaaaaa', null);
    await fetchTranscript('dQw4w9WgXcQ', null);
    expect(requests).toHaveLength(3);
  });

  it('tries a failed transcript lookup again', async () => {
    const { fetchTranscript, requests, state } = await load();
    state.reply = () => Promise.reject(new TypeError('offline'));
    expect(await fetchTranscript('dQw4w9WgXcQ', null)).toBeNull();
    state.reply = youtube;
    expect(await fetchTranscript('dQw4w9WgXcQ', null)).toBe('hello and welcome');
    expect(requests).toHaveLength(2);
  });

  it('shares one request between cards from the same channel', async () => {
    const { fetchChannel, requests } = await load();
    const results = await Promise.all([fetchChannel(channel(1)), fetchChannel(channel(1), 'aaaaaaaaaaa'), fetchChannel(channel(1))]);
    expect(results).toEqual([[{ title: 'An upload' }], [], [{ title: 'An upload' }]]);
    expect(requests).toHaveLength(1);
  });

  it('repeats a failed channel lookup, but not before a couple of minutes have passed', async () => {
    const { fetchChannel, requests, state } = await load();
    state.reply = () => new Response('', { status: 503 });
    expect(await fetchChannel(channel(1))).toBeNull();
    state.reply = youtube;
    await wait(MINUTE);
    expect(await fetchChannel(channel(1))).toBeNull();
    expect(requests).toHaveLength(1);

    await wait(MINUTE);
    expect(await fetchChannel(channel(1))).toEqual([{ title: 'An upload' }]);
    expect(requests).toHaveLength(2);
  });

  it('gives up on a request that is never answered', async () => {
    const { fetchChannel, requests, state } = await load();
    state.reply = silence;
    const result = fetchChannel(channel(1));
    await wait(6000);
    expect(await result).toBeNull();
    expect(requests[0]!.init.signal!.aborted).toBe(true);
  });

  it('remembers that a channel has no feed', async () => {
    const { fetchChannel, requests, state } = await load();
    state.reply = () => new Response('', { status: 404 });
    expect(await fetchChannel(channel(1))).toBeNull();
    state.reply = youtube;
    await wait(30 * MINUTE);
    expect(await fetchChannel(channel(1))).toBeNull();
    expect(requests).toHaveLength(1);
  });
});
