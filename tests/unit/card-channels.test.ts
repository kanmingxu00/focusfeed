// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { channelsOnPage } from '@/youtube/card-channels';

const A = `UC${'a'.repeat(22)}`;
const B = `UC${'b'.repeat(22)}`;
const id = (n: number) => `video${String(n).padStart(6, '0')}`;

/** The shapes below are cut down from what YouTube gave its components in December 2026. */
const channelLink = (channel: string, url?: string) => ({ onTap: { innertubeCommand: { browseEndpoint: { browseId: channel, ...(url && { canonicalBaseUrl: url }) } } } });
const lines = (...rows: string[][]) => ({ contentMetadataViewModel: { metadataRows: rows.map((parts) => ({ metadataParts: parts.map((content) => ({ text: { content } })) })) } });
const lockup = (n: number, image: object, metadata: object) => ({
  contentImage: { thumbnailViewModel: {} },
  metadata: { lockupMetadataViewModel: { title: { content: `Video ${n}` }, image, metadata, menuButton: { buttonViewModel: { onTap: {} } } } },
  contentId: id(n),
});
const avatar = (channel: string, url: string) => ({ decoratedAvatarViewModel: { rendererContext: { commandContext: channelLink(channel, url) } } });
const avatars = (...channels: [string, string][]) => ({ avatarStackViewModel: { listItems: channels.map(([channel, url]) => ({ listItemViewModel: channelLink(channel, url) })) } });
const short = (n: number, channel: string) => {
  const message = `\x08\x01\xba\x01\x18${channel}\xc0\x01\xfb\xff`;
  const params = encodeURIComponent(btoa(message).replace(/\+/g, '-').replace(/\//g, '_'));
  return { onTap: { innertubeCommand: { reelWatchEndpoint: { videoId: id(n), params } } }, entityId: 'x' };
};

/** The ways YouTube's components hold their data. */
const HOLDERS: [string, (el: Element, data: object) => void][] = [
  ['in its data property', (el, data) => void Object.assign(el, { data })],
  ['in its controller', (el, data) => void Object.assign(el, { polymerController: { data } })],
  ['behind a function, with a placeholder as data', (el, data) => void Object.assign(el, { data: Symbol('data'), rawProps: { data: () => data } })],
  ['in its props', (el, data) => void Object.assign(el, { data: Symbol('data'), componentProps: { data } })],
];
const hold = HOLDERS[0]![1];

function card(tag: string, n: number, parent: Element = document.body, path = '/watch?v='): HTMLElement {
  const el = document.createElement(tag);
  el.innerHTML = `<a href="${path}${id(n)}">Video ${n}</a>`;
  parent.append(el);
  return el;
}
function page(metadata: object | undefined, put = hold): HTMLElement {
  const el = document.createElement('ytd-browse');
  put(el, { contents: {}, ...(metadata && { metadata: { channelMetadataRenderer: metadata } }) });
  document.body.append(el);
  return el;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('channelsOnPage', () => {
  it.each(HOLDERS)("reads a card's channel when the data is %s", (_, put) => {
    put(card('yt-lockup-view-model', 1), lockup(1, avatar(A, '/@a'), lines(['Channel A'], ['9.9M', '9y ago'])));
    expect(channelsOnPage([id(1)])).toEqual({ [id(1)]: { own: [{ id: A, url: '/@a', name: 'Channel A' }] } });
  });

  it('names the uploader of a joint video first, then the others', () => {
    hold(card('yt-lockup-view-model', 1), lockup(1, avatars([A, '/@a'], [B, '/@b']), lines(['Channel A', 'and Channel B'], ['10M', '1y ago'])));
    expect(channelsOnPage([id(1)])[id(1)]!.own).toEqual([{ id: A, url: '/@a', name: 'Channel A' }, { id: B, url: '/@b' }]);
  });

  it("tells a playlist's owner from the uploader of the video it opens", () => {
    const playlist = `PL${'p'.repeat(32)}`;
    const opens = { onTap: { innertubeCommand: { watchEndpoint: { videoId: id(1), playlistId: playlist } } } };
    const owner = { text: { content: 'Channel A', commandRuns: [channelLink(A, '/@a')] } };
    const rows = (...parts: object[][]) => ({ metadata: { contentMetadataViewModel: { metadataRows: parts.map((metadataParts) => ({ metadataParts })) } } });
    const firstVideo = { text: { content: 'Video 1 · 18:40', commandRuns: [opens] } };
    hold(card('yt-lockup-view-model', 1, document.body, `/watch?list=${playlist}&v=`), {
      // In search results an empty line separates the owner from the first videos.
      metadata: { lockupMetadataViewModel: rows([owner, { text: { content: 'Playlist' } }], [], [firstVideo]) },
      contentId: playlist,
      rendererContext: { commandContext: opens },
    });
    const expected = { own: [{ id: A, url: '/@a', name: 'Channel A' }] };
    expect(channelsOnPage([playlist, id(1)])).toEqual({ [playlist]: expected, [id(1)]: {} });

    hold(card('yt-lockup-view-model', 1), lockup(1, avatar(B, '/@b'), lines(['Channel B'], ['9.9M'])));
    expect(channelsOnPage([playlist, id(1)])).toEqual({ [playlist]: expected, [id(1)]: { own: [{ id: B, url: '/@b', name: 'Channel B' }] } });
  });

  it('reads the older kind of playlist card as well', () => {
    const byline = { runs: [{ text: 'Channel A', navigationEndpoint: { browseEndpoint: { browseId: A, canonicalBaseUrl: '/@a' } } }] };
    hold(card('ytd-playlist-renderer', 1, document.body, '/watch?list=PLold&v='), { playlistId: 'PLold', navigationEndpoint: { watchEndpoint: { videoId: id(1), playlistId: 'PLold' } }, longBylineText: byline });
    expect(channelsOnPage(['PLold', id(1)])).toEqual({ PLold: { own: [{ id: A, url: '/@a' }] }, [id(1)]: {} });
  });

  it('does not take views and age for a name', () => {
    hold(card('yt-lockup-view-model', 1), lockup(1, avatar(A, '/@a'), lines(['10M', '1y ago'])));
    expect(channelsOnPage([id(1)])[id(1)]!.own).toEqual([{ id: A, url: '/@a' }]);
  });

  it.each(HOLDERS)("tells whose page a card is on when the page's data is %s", (_, put) => {
    const channelPage = page({ externalId: A, vanityChannelUrl: 'http://www.youtube.com/@a', title: 'Channel A' }, put);
    const outer = card('ytd-rich-item-renderer', 1, channelPage);
    put(outer, { content: { lockupViewModel: lockup(1, {}, lines(['10h ago'], [])) } });
    expect(channelsOnPage([id(1)])).toEqual({ [id(1)]: { page: { id: A, url: 'http://www.youtube.com/@a', name: 'Channel A' } } });
  });

  it('goes by the page in view, not by one YouTube keeps hidden, for a video that is on both', () => {
    const before = page({ externalId: B, vanityChannelUrl: 'http://www.youtube.com/@b', title: 'Channel B' });
    const joint = lockup(1, avatars([A, '/@a'], [B, '/@b']), lines(['Channel A', 'and Channel B'], ['10M']));
    const own = [{ id: A, url: '/@a', name: 'Channel A' }, { id: B, url: '/@b' }];
    hold(card('ytd-rich-item-renderer', 1, before), joint);
    hold(card('ytd-rich-item-renderer', 2, before), lockup(2, {}, lines(['5M', '1y ago'])));
    const pageB = { id: B, url: 'http://www.youtube.com/@b', name: 'Channel B' };
    expect(channelsOnPage([id(1), id(2)])).toEqual({ [id(1)]: { own, page: pageB }, [id(2)]: { page: pageB } });

    before.hidden = true;
    hold(card('yt-lockup-view-model', 1), joint);
    expect(channelsOnPage([id(1), id(2)])).toEqual({ [id(1)]: { own }, [id(2)]: { page: pageB } });
  });

  it("knows no channel for a card on one of YouTube's topic pages, or on a page that is no channel's", () => {
    card('ytd-rich-item-renderer', 1, page({ externalId: A, vanityChannelUrl: 'http://www.youtube.com/channel/UCx', title: 'Music' }));
    card('ytd-rich-item-renderer', 2, page(undefined));
    expect(channelsOnPage([id(1), id(2)])).toEqual({ [id(1)]: {}, [id(2)]: {} });
  });

  describe('a Short', () => {
    it("has its channel's id in its link", () => {
      hold(card('ytm-shorts-lockup-view-model', 1, document.body, '/shorts/'), short(1, A));
      const classic = card('ytd-reel-item-renderer', 2, document.body, '/shorts/');
      hold(classic, { videoId: id(2), navigationEndpoint: short(2, B).onTap.innertubeCommand });
      const onPage = card('ytd-rich-item-renderer', 3, document.body, '/shorts/');
      hold(onPage, { content: { shortsLockupViewModel: short(3, A) } });
      expect(channelsOnPage([id(1), id(2), id(3)])).toEqual({ [id(1)]: { own: [{ id: A }] }, [id(2)]: { own: [{ id: B }] }, [id(3)]: { own: [{ id: A }] } });
    });

    it('that holds no data itself is found in that of the shelf around it', () => {
      const shelf = document.createElement('grid-shelf-view-model');
      document.body.append(shelf);
      hold(shelf, { contents: [{ shortsLockupViewModel: short(1, A) }, { shortsLockupViewModel: short(2, B) }, { shortsLockupViewModel: short(3, B) }] });
      for (const n of [1, 2, 3]) Object.assign(card('ytm-shorts-lockup-view-model-v2', n, shelf, '/shorts/'), { data: Symbol('data') });
      expect(channelsOnPage([id(1), id(2)])).toEqual({ [id(1)]: { own: [{ id: A }] }, [id(2)]: { own: [{ id: B }] } });
    });

    it.each(['', '%', 'AAAA', 5, undefined])('with an unreadable parameter (%s) has none', (params) => {
      hold(card('ytm-shorts-lockup-view-model', 1, document.body, '/shorts/'), { onTap: { innertubeCommand: { reelWatchEndpoint: { videoId: id(1), params } } } });
      expect(channelsOnPage([id(1)])).toEqual({ [id(1)]: {} });
    });
  });

  it('ignores data that is still about the video the element showed before', () => {
    hold(card('yt-lockup-view-model', 2), lockup(1, avatar(A, '/@a'), lines(['Channel A'], ['9.9M'])));
    expect(channelsOnPage([id(2)])).toEqual({ [id(2)]: {} });
  });

  it('looks only into cards that show a video it was asked about', () => {
    let reads = 0;
    const other = card('yt-lockup-view-model', 1);
    Object.defineProperty(other, 'data', { get: () => void reads++ });
    expect(channelsOnPage([id(2)])).toEqual({});
    expect(reads).toBe(0);
  });

  it('answers for the other cards when one throws while it is read, or holds something unexpected', () => {
    const throws = { get: () => { throw new Error('not now'); } };
    Object.defineProperty(card('yt-lockup-view-model', 1), 'data', throws);
    hold(card('yt-lockup-view-model', 2), { contentId: id(2), inner: Object.defineProperty({}, 'browseEndpoint', { ...throws, enumerable: true }) });
    const odd = lockup(3, avatar(A, '/@a'), { contentMetadataViewModel: { metadataRows: 'none' } });
    hold(card('yt-lockup-view-model', 3), odd);
    hold(card('yt-lockup-view-model', 4), lockup(4, avatar(B, '/@b'), lines(['Channel B'], ['1M'])));
    expect(channelsOnPage([1, 2, 3, 4].map(id))).toEqual({
      [id(1)]: {},
      [id(2)]: {},
      [id(3)]: { own: [{ id: A, url: '/@a' }] },
      [id(4)]: { own: [{ id: B, url: '/@b', name: 'Channel B' }] },
    });
  });
});
