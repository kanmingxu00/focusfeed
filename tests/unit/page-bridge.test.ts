// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BRIDGE_REQUEST, BRIDGE_SOURCE, type BridgeMessage, type BridgeRequest } from '@/youtube/bridge-protocol';
import { detailsToMeta, hashtagsFrom, isPlayerPage, parseVideoDetailsFromHtml } from '@/youtube/extract';
import { PageBridge } from '@/youtube/page-bridge';

describe('pages that play a video their address does not name', () => {
  it('recognises clips and channel live streams', () => {
    expect(isPlayerPage('/clip/UgkxAbCdEfGhIjKlMnOpQrStUvWxYz')).toBe(true);
    expect(isPlayerPage('https://www.youtube.com/@NASA/live')).toBe(true);
    expect(isPlayerPage('/channel/UCLA_DiR1FfKNvjuUpBHmylQ/live')).toBe(true);
    expect(isPlayerPage('/c/SomeName/live/')).toBe(true);
    expect(isPlayerPage('/user/someone/live')).toBe(true);
  });

  it('leaves every other page alone', () => {
    expect(isPlayerPage('/@NASA')).toBe(false);
    expect(isPlayerPage('/@NASA/videos')).toBe(false);
    expect(isPlayerPage('/live/dQw4w9WgXcQ')).toBe(false); // names its video: parseVideoUrl handles it
    expect(isPlayerPage('/watch?v=dQw4w9WgXcQ')).toBe(false);
    expect(isPlayerPage('/feed/clips')).toBe(false);
  });
});

describe('hashtags', () => {
  it('are the first three in the title and description, whichever source the details came from', () => {
    expect(hashtagsFrom('Caching explained #SystemDesign', 'More: #Redis #systemdesign #Backend #Extra')).toEqual(['#SystemDesign', '#Redis', '#Backend']);
    expect(hashtagsFrom('Episode #1 &#39;quoted&#39;', 'issue#2 is not a hashtag')).toBeUndefined();
    expect(hashtagsFrom('Plain title')).toBeUndefined();
  });

  it('are derived when the details carry none, so a basic and a full publish agree', () => {
    const basic = detailsToMeta({ videoId: 'eeeeeeeeeee', title: 'T', shortDescription: 'about #Raft' }, 'eeeeeeeeeee');
    expect(basic?.hashtags).toEqual(['#Raft']);
  });
});

describe('the channel handle on the watch page', () => {
  it('comes from the player microformat, in the bridge and in the HTML fallback', () => {
    expect(detailsToMeta({ videoId: 'eeeeeeeeeee', title: 'T', channelUrl: 'http://www.youtube.com/@Fire%20ship' }, 'eeeeeeeeeee')?.handle).toBe('@Fire ship');
    expect(detailsToMeta({ videoId: 'eeeeeeeeeee', title: 'T', channelUrl: 'http://www.youtube.com/channel/UCabc' }, 'eeeeeeeeeee')?.handle).toBeUndefined();
    const html =
      '<script>var ytInitialPlayerResponse = {"videoDetails":{"videoId":"eeeeeeeeeee","title":"T","channelId":"UCabc"},' +
      '"microformat":{"playerMicroformatRenderer":{"ownerProfileUrl":"http:\\/\\/www.youtube.com\\/@Fireship","category":"Science \\u0026 Technology"}}};</script>';
    expect(parseVideoDetailsFromHtml(html, 'eeeeeeeeeee')).toMatchObject({ channelId: 'UCabc', handle: '@Fireship', category: 'Science & Technology' });
  });
});

describe('PageBridge', () => {
  let requests: BridgeRequest[];
  let answer: (request: BridgeRequest) => BridgeMessage | null;
  const onMessage = (event: MessageEvent) => {
    if (event.data?.source !== BRIDGE_REQUEST) return;
    requests.push(event.data);
    const reply = answer(event.data);
    if (reply) window.postMessage(reply, '*');
  };
  /** jsdom delivers postMessage without a source; the bridge only trusts messages from the window itself. */
  const fromWindow = (data: unknown) => window.dispatchEvent(new MessageEvent('message', { data, source: window }));

  beforeEach(() => {
    requests = [];
    answer = () => null;
    window.addEventListener('message', onMessage);
    // Re-dispatch every answer as coming from the window, as a real page would.
    vi.spyOn(window, 'postMessage').mockImplementation((message: unknown) => {
      const data = message as { source?: string };
      if (data?.source === BRIDGE_REQUEST) onMessage(new MessageEvent('message', { data }));
      else fromWindow(message);
    });
  });

  afterEach(() => {
    window.removeEventListener('message', onMessage);
    vi.restoreAllMocks();
  });

  const details = (videoId: string): BridgeMessage => ({
    source: BRIDGE_SOURCE,
    kind: 'details',
    details: { videoId, title: `Video ${videoId}` },
    client: null,
  });

  it('asks nothing and keeps nothing until filtering is on', async () => {
    const bridge = new PageBridge();
    bridge.requestDetails('aaaaaaaaaaa');
    expect(await bridge.players()).toEqual({});
    expect(await bridge.channelIds(['aaaaaaaaaaa'])).toEqual({});
    fromWindow(details('aaaaaaaaaaa'));
    expect(requests).toEqual([]);
    expect(bridge.get('aaaaaaaaaaa')).toBeUndefined();
  });

  it('asks only about the video being checked, once filtering is on', () => {
    const bridge = new PageBridge();
    bridge.setActive(true);
    bridge.requestDetails('aaaaaaaaaaa');
    expect(requests).toEqual([{ source: BRIDGE_REQUEST, kind: 'details', videoId: 'aaaaaaaaaaa' }]);
  });

  it('forgets what it was told when filtering goes off', () => {
    const bridge = new PageBridge();
    bridge.setActive(true);
    fromWindow(details('aaaaaaaaaaa'));
    expect(bridge.get('aaaaaaaaaaa')?.title).toBe('Video aaaaaaaaaaa');
    bridge.setActive(false);
    expect(bridge.get('aaaaaaaaaaa')).toBeUndefined();
  });

  it('reports the video each player holds, keeping only valid ids', async () => {
    const bridge = new PageBridge();
    bridge.setActive(true);
    answer = (request) =>
      request.kind === 'players'
        ? { source: BRIDGE_SOURCE, kind: 'players', id: request.id, players: { main: 'bbbbbbbbbbb', shorts: 'not an id', page: 'ccccccccccc' } }
        : null;
    expect(await bridge.players()).toEqual({ main: 'bbbbbbbbbbb', page: 'ccccccccccc' });
  });

  it('gives up on a page that does not answer', async () => {
    vi.useFakeTimers();
    try {
      const bridge = new PageBridge();
      bridge.setActive(true);
      const players = bridge.players();
      await vi.advanceTimersByTimeAsync(400);
      expect(await players).toEqual({});
    } finally {
      vi.useRealTimers();
    }
  });
});
