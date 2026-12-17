// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findChannelOverride } from '@/engine/overrides';
import type { VideoMeta } from '@/engine/types';
import { BRIDGE_REQUEST, BRIDGE_SOURCE, type BridgeMessage, type BridgeRequest, type CardChannel } from '@/youtube/bridge-protocol';
import { detailsToMeta, hashtagsFrom, isPlayerPage, parseVideoDetailsFromHtml, playerPageKey } from '@/youtube/extract';
import { PageBridge } from '@/youtube/page-bridge';

describe('pages that play a video their address does not name', () => {
  it('recognises clips and channel live streams', () => {
    expect(isPlayerPage('/clip/UgkxAbCdEfGhIjKlMnOpQrStUvWxYz')).toBe(true);
    expect(isPlayerPage('https://www.youtube.com/@NASA/live')).toBe(true);
    expect(isPlayerPage('/channel/UCLA_DiR1FfKNvjuUpBHmylQ/live')).toBe(true);
    expect(isPlayerPage('/c/SomeName/live/')).toBe(true);
    expect(isPlayerPage('/user/someone/live')).toBe(true);
    expect(isPlayerPage('/watch_videos?video_ids=dQw4w9WgXcQ%2CjNQXAC9IVRw&title=Videos')).toBe(true); // "Play all"
    expect(isPlayerPage('/watch?list=PLabc')).toBe(true);
    expect(isPlayerPage('/watch?v=&list=PLabc&index=2')).toBe(true);
  });

  it('are told apart by what they were given to play, not by the rest of the address', () => {
    const key = playerPageKey('/watch?list=PLabc');
    expect(playerPageKey('https://www.youtube.com/watch?v=&list=PLabc&index=2&t=5s')).toBe(key); // as YouTube rewrites it
    expect(playerPageKey('/watch?list=PLother')).not.toBe(key);
    expect(playerPageKey('/watch?v=dQw4w9WgXcQ&list=PLabc')).not.toBe(key); // the page before, at the same path
    expect(playerPageKey('/watch_videos?video_ids=a&title=x')).toBe(playerPageKey('/watch_videos?video_ids=a'));
    expect(playerPageKey('/watch_videos?video_ids=a')).not.toBe(playerPageKey('/watch_videos?video_ids=b'));
    expect(playerPageKey('http://[')).toBeNull();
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

  describe('the channel of a card that does not show it', () => {
    const UC = `UC${'a'.repeat(22)}`;
    const OTHER = `UC${'b'.repeat(22)}`;
    const PAGE = { id: UC, url: 'http://www.youtube.com/@Some%20One', name: 'Some One' };
    const card = (videoId: string, extra: Partial<VideoMeta> = {}): VideoMeta => ({ videoId, title: `Video ${videoId}`, ...extra });
    const answering = (channels: Record<string, unknown>) => {
      answer = (request) =>
        request.kind === 'channels' ? { source: BRIDGE_SOURCE, kind: 'channels', id: request.id, channels: channels as Record<string, CardChannel> } : null;
      const bridge = new PageBridge();
      bridge.setActive(true);
      return bridge;
    };
    /** Every way a choice for "Some One" may have been saved. */
    const CHOICES = [{ key: '@some one' }, { key: 'Some One' }, { key: UC }, { key: UC, aliases: ['@Some One'], label: 'Some One' }];
    const matchesEveryChoice = (video: VideoMeta) =>
      CHOICES.every((choice) => findChannelOverride(video, [{ label: choice.key, mode: 'allow', ...choice }])?.mode === 'allow');

    it('is the channel whose page it is on', async () => {
      const bridge = answering({ aaaaaaaaaaa: { page: PAGE }, bbbbbbbbbbb: { own: [{ id: UC }], page: PAGE } });
      const [video, short] = await bridge.nameChannels([card('aaaaaaaaaaa'), card('bbbbbbbbbbb', { isShort: true })]);
      expect(video).toEqual(card('aaaaaaaaaaa', { channel: 'Some One', channelId: UC, handle: '@Some One' }));
      expect(short).toEqual(card('bbbbbbbbbbb', { isShort: true, channel: 'Some One', channelId: UC, handle: '@Some One' }));
      expect([video!, short!].every(matchesEveryChoice)).toBe(true);
    });

    it('is the one in its own data anywhere else, such as beside the player', async () => {
      const bridge = answering({ aaaaaaaaaaa: { own: [{ id: UC, url: '/@Some%20One', name: 'Some One' }] }, bbbbbbbbbbb: { own: [{ id: UC }] } });
      const [video, short] = await bridge.nameChannels([card('aaaaaaaaaaa'), card('bbbbbbbbbbb')]);
      expect(video).toEqual(card('aaaaaaaaaaa', { channel: 'Some One', channelId: UC, handle: '@Some One' }));
      expect(matchesEveryChoice(video!)).toBe(true);
      expect(short).toEqual(card('bbbbbbbbbbb', { channelId: UC }));
    });

    it('is, for a joint video, the channel whose page it is on if it took part, and the uploader elsewhere', async () => {
      const own = [{ id: OTHER, url: '/@other', name: 'Other' }, { id: UC, url: '/@Some%20One' }];
      const bridge = answering({ aaaaaaaaaaa: { own, page: PAGE }, bbbbbbbbbbb: { own } });
      const [onPage, elsewhere] = await bridge.nameChannels([card('aaaaaaaaaaa'), card('bbbbbbbbbbb')]);
      expect(onPage).toMatchObject({ channel: 'Some One', channelId: UC });
      expect(elsewhere).toMatchObject({ channel: 'Other', channelId: OTHER, handle: '@other' });
    });

    it("is another channel on a channel's page when the card's own data names only that one", async () => {
      const bridge = answering({ aaaaaaaaaaa: { own: [{ id: OTHER }], page: PAGE } });
      expect(await bridge.nameChannels([card('aaaaaaaaaaa')])).toEqual([card('aaaaaaaaaaa', { channelId: OTHER })]);
    });

    it('completes a card that shows only a name or only a link, and leaves a complete one alone', async () => {
      const complete = card('aaaaaaaaaaa', { channel: 'Guest', channelId: '@guest' });
      const bridge = answering({ bbbbbbbbbbb: { own: [{ id: UC }] }, ccccccccccc: { own: [{ id: UC, name: 'Some One' }] } });
      const [first, second, third] = await bridge.nameChannels([complete, card('bbbbbbbbbbb', { channel: 'Some One' }), card('ccccccccccc', { channelId: '@some one' })]);
      expect(first).toBe(complete);
      expect(second).toMatchObject({ channel: 'Some One', channelId: UC });
      expect(third).toMatchObject({ channel: 'Some One', channelId: UC, handle: '@some one' });
      expect(requests).toMatchObject([{ kind: 'channels', about: ['bbbbbbbbbbb', 'ccccccccccc'] }]);

      requests = [];
      expect(await bridge.nameChannels([complete])).toEqual([complete]);
      expect(requests).toEqual([]);
    });

    it("is, for a playlist's card, the playlist's owner, also where the video it opens has a card of its own", async () => {
      const bridge = answering({ PLplaylist: { own: [{ id: UC, name: 'Some One' }] }, aaaaaaaaaaa: { own: [{ id: OTHER }] }, RDmix: {}, bbbbbbbbbbb: { own: [{ id: OTHER }] } });
      const playlist = card('aaaaaaaaaaa', { title: 'A playlist', playlistId: 'PLplaylist' });
      const named = await bridge.nameChannels([playlist, card('aaaaaaaaaaa'), card('bbbbbbbbbbb', { playlistId: 'RDmix' })]);
      expect(named.map((video) => video.channelId)).toEqual([UC, OTHER, OTHER]);
      expect(requests).toMatchObject([{ about: ['PLplaylist', 'aaaaaaaaaaa', 'aaaaaaaaaaa', 'RDmix', 'bbbbbbbbbbb'] }]);
    });

    it("is the page's channel for a playlist on its own channel's page, where the card says only what it is", async () => {
      const bridge = answering({ PLplaylist: { own: [{ id: UC, url: '/@Some%20One', name: 'Playlist' }], page: PAGE } });
      const shown = card('aaaaaaaaaaa', { title: 'A playlist', playlistId: 'PLplaylist', channel: 'Playlist', channelId: '@Some One' });
      const [playlist] = await bridge.nameChannels([shown]);
      expect(playlist).toEqual({ ...shown, channel: 'Some One', channelId: UC, handle: '@Some One' });
      expect(matchesEveryChoice(playlist!)).toBe(true);
    });

    it('stays as the card shows it when the page does not know, or answers with something malformed', async () => {
      const cards = ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc', 'ddddddddddd'].map((id) => card(id, { channel: 'As shown' }));
      const bridge = answering({ bbbbbbbbbbb: {}, ccccccccccc: { own: 'nope', page: { id: 5, url: 5 } }, ddddddddddd: null });
      expect(await bridge.nameChannels(cards)).toEqual(cards);
    });

    it("does not stand in for the card's own data in lookups", async () => {
      const bridge = answering({ aaaaaaaaaaa: { page: PAGE }, bbbbbbbbbbb: { own: [{ id: OTHER }, { id: UC }], page: PAGE } });
      expect(await bridge.channelIds(['aaaaaaaaaaa', 'bbbbbbbbbbb'])).toEqual({ bbbbbbbbbbb: OTHER });
    });
  });

  it('still takes an answer that was held up by a busy page until the time was up', async () => {
    vi.useFakeTimers();
    try {
      const UC = `UC${'a'.repeat(22)}`;
      const bridge = new PageBridge();
      bridge.setActive(true);
      const named = bridge.nameChannels([{ videoId: 'aaaaaaaaaaa', title: 'A video' }]);
      const [request] = requests;
      // One long task: the timer is overdue when it ends, and the answer comes right behind it.
      setTimeout(() => setTimeout(() => fromWindow({ source: BRIDGE_SOURCE, kind: 'channels', id: (request as { id: number }).id, channels: { aaaaaaaaaaa: { own: [{ id: UC }] } } }), 0), 800);
      await vi.advanceTimersByTimeAsync(900);
      expect(await named).toMatchObject([{ channelId: UC }]);
    } finally {
      vi.useRealTimers();
    }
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
