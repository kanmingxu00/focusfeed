import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The open video's own channel lookup goes ahead of lookups queued for feed cards
 * (src/youtube/evidence.ts). Stand-ins for extension storage and YouTube; time driven by hand.
 */

const channel = (n: number) => `UC${String(n).padStart(22, '0')}`;
const FEED = '<feed><entry><yt:videoId>aaaaaaaaaaa</yt:videoId><title>An upload</title></entry></feed>';

async function load() {
  vi.resetModules();
  vi.stubGlobal('chrome', {
    storage: {
      local: { get: async () => ({}), set: async () => {} },
      onChanged: { addListener: () => {}, removeListener: () => {} },
    },
  });
  const requests: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    requests.push(url);
    return new Response(FEED);
  });
  const evidence = await import('@/youtube/evidence');
  await vi.advanceTimersByTimeAsync(0);
  return { ...evidence, requests };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-12-01T12:00:00Z') });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the watch page’s own channel lookup', () => {
  it('goes ahead of channel lookups queued for feed cards', async () => {
    const { fetchChannel, requests } = await load();
    for (let i = 0; i < 8; i++) void fetchChannel(channel(i));
    const own = fetchChannel(channel(99), 'bbbbbbbbbbb', true);
    await vi.advanceTimersByTimeAsync(500);
    // Three go out at once (the burst); the next turn is the open video's, not the fourth card's.
    expect(requests).toHaveLength(4);
    expect(requests[3]).toContain(channel(99));
    expect(await own).toEqual([{ title: 'An upload' }]);
  });

  it('moves forward a lookup a feed card already queued for the same channel', async () => {
    const { fetchChannel, requests } = await load();
    for (let i = 0; i < 8; i++) void fetchChannel(channel(i));
    const own = fetchChannel(channel(6), 'bbbbbbbbbbb', true);
    await vi.advanceTimersByTimeAsync(500);
    expect(requests).toHaveLength(4);
    expect(requests[3]).toContain(channel(6));
    expect(await own).toEqual([{ title: 'An upload' }]);
  });
});
