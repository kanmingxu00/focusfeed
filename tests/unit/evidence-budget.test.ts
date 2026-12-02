import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Feed cards may not spend the whole channel-lookup budget: the last few lookups are kept for the
 * video the user opens (src/youtube/evidence.ts). Stand-ins for extension storage and YouTube.
 */

const NOW = new Date('2026-12-01T12:00:00Z').getTime();
const channel = (n: number) => `UC${String(n).padStart(22, '0')}`;
const FEED = '<feed><entry><yt:videoId>aaaaaaaaaaa</yt:videoId><title>An upload</title></entry></feed>';

/** Loads the module as a page would, with `spent` channel lookups already made in the last few minutes. */
async function load(spent: number) {
  vi.resetModules();
  const earlier = Array.from({ length: spent }, (_, i) => NOW - 60_000 - i * 1_000);
  vi.stubGlobal('chrome', {
    storage: {
      local: { get: async () => ({ evidenceChannelLookups: earlier }), set: async () => {} },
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
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the channel-lookup budget', () => {
  it('keeps its last few lookups for the video the user opens', async () => {
    const { fetchChannel, requests } = await load(25);
    expect(await fetchChannel(channel(1))).toBeNull(); // a feed card: its share is spent
    expect(requests).toHaveLength(0);
    expect(await fetchChannel(channel(2), 'bbbbbbbbbbb', true)).toEqual([{ title: 'An upload' }]);
    expect(requests).toHaveLength(1);
  });

  it('lets feed cards use everything but that reserve', async () => {
    const { fetchChannel, requests } = await load(24);
    expect(await fetchChannel(channel(1))).toEqual([{ title: 'An upload' }]);
    expect(await fetchChannel(channel(2))).toBeNull();
    expect(requests).toHaveLength(1);
  });

  it('refuses even the open video once the whole budget is spent', async () => {
    const { fetchChannel, requests } = await load(30);
    expect(await fetchChannel(channel(2), 'bbbbbbbbbbb', true)).toBeNull();
    expect(requests).toHaveLength(0);
  });
});
