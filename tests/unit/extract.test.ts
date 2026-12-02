// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { detailsToMeta, extractVideo, parseChannelUrl, parseVideoDetailsFromHtml, parseVideoUrl } from '@/youtube/extract';

function fragment(html: string): Element {
  const host = document.createElement('div');
  host.innerHTML = html;
  return host.firstElementChild!;
}

describe('parseVideoUrl', () => {
  it('understands every playable URL shape', () => {
    expect(parseVideoUrl('/watch?v=dQw4w9WgXcQ&t=10s')).toEqual({ videoId: 'dQw4w9WgXcQ', isShort: false });
    expect(parseVideoUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toEqual({ videoId: 'dQw4w9WgXcQ', isShort: true });
    expect(parseVideoUrl('/live/dQw4w9WgXcQ?feature=share')).toEqual({ videoId: 'dQw4w9WgXcQ', isShort: false });
    expect(parseVideoUrl('/embed/dQw4w9WgXcQ')).toEqual({ videoId: 'dQw4w9WgXcQ', isShort: false });
  });

  it('rejects non-video URLs', () => {
    expect(parseVideoUrl('/')).toBeNull();
    expect(parseVideoUrl('/watch')).toBeNull();
    expect(parseVideoUrl('/watch?v=short')).toBeNull();
    expect(parseVideoUrl('/playlist?list=PL123')).toBeNull();
    expect(parseVideoUrl('/@channel/videos')).toBeNull();
  });
});

describe('parseChannelUrl', () => {
  it('extracts handles and channel ids', () => {
    expect(parseChannelUrl('/@ByteByteGo')).toBe('@ByteByteGo');
    expect(parseChannelUrl('/channel/UCZgt6AzoyjslHTC9dz0UoTw/videos')).toBe('UCZgt6AzoyjslHTC9dz0UoTw');
    expect(parseChannelUrl('/watch?v=x')).toBeUndefined();
    expect(parseChannelUrl(null)).toBeUndefined();
  });
});

describe('extractVideo', () => {
  it('reads a classic renderer (search result)', () => {
    const el = fragment(`
      <ytd-video-renderer>
        <a id="thumbnail" href="/watch?v=aaaaaaaaaaa"></a>
        <a id="video-title" title="How Netflix handles millions of concurrent requests" href="/watch?v=aaaaaaaaaaa">ignored</a>
        <ytd-channel-name><yt-formatted-string id="text"><a href="/@ByteByteGo">ByteByteGo</a></yt-formatted-string></ytd-channel-name>
        <yt-formatted-string class="metadata-snippet-text">A look at  the  architecture.</yt-formatted-string>
      </ytd-video-renderer>`);
    expect(extractVideo(el)).toEqual({
      videoId: 'aaaaaaaaaaa',
      title: 'How Netflix handles millions of concurrent requests',
      channel: 'ByteByteGo',
      channelId: '@ByteByteGo',
      isShort: undefined,
    });
  });

  it('reads a view-model lockup (home / sidebar)', () => {
    const el = fragment(`
      <yt-lockup-view-model>
        <a class="yt-lockup-view-model__content-image" href="/watch?v=bbbbbbbbbbb&pp=abc"></a>
        <h3 class="yt-lockup-metadata-view-model__heading-reset" title="Raft consensus explained">
          <a class="yt-lockup-metadata-view-model__title" href="/watch?v=bbbbbbbbbbb"><span>Raft consensus explained</span></a>
        </h3>
        <div class="yt-content-metadata-view-model__metadata-row">
          <span class="yt-content-metadata-view-model__metadata-text"><a href="/@CoreDump">Core Dump</a></span>
        </div>
        <div class="yt-content-metadata-view-model__metadata-row">
          <span class="yt-content-metadata-view-model__metadata-text">120K views</span>
        </div>
      </yt-lockup-view-model>`);
    expect(extractVideo(el)).toMatchObject({ videoId: 'bbbbbbbbbbb', title: 'Raft consensus explained', channel: 'Core Dump', channelId: '@CoreDump' });
  });

  it('flags Shorts', () => {
    const el = fragment(`
      <ytm-shorts-lockup-view-model>
        <a href="/shorts/ccccccccccc" title="Wait for it"></a>
        <h3><a href="/shorts/ccccccccccc"><span>Wait for it</span></a></h3>
      </ytm-shorts-lockup-view-model>`);
    expect(extractVideo(el)).toMatchObject({ videoId: 'ccccccccccc', title: 'Wait for it', isShort: true });
  });

  it('returns null for cards that are not videos, and an empty title while rendering', () => {
    expect(extractVideo(fragment('<ytd-ad-slot-renderer><a href="https://example.com">Ad</a></ytd-ad-slot-renderer>'))).toBeNull();
    expect(extractVideo(fragment('<ytd-rich-item-renderer></ytd-rich-item-renderer>'))).toBeNull();
    expect(extractVideo(fragment('<ytd-rich-item-renderer><a href="/watch?v=ddddddddddd"></a></ytd-rich-item-renderer>'))!.title).toBe('');
  });
});

describe('watch-page details', () => {
  const details = {
    videoId: 'eeeeeeeeeee',
    title: 'A "quoted" title with {braces}',
    author: 'Some Channel',
    channelId: 'UCabc',
    shortDescription: 'Line one\nLine two }',
    keywords: ['system design', 'scaling', 42],
  };

  it('parses videoDetails embedded in page HTML', () => {
    const html = `<script>var ytInitialPlayerResponse = {"x":1,"videoDetails":${JSON.stringify(details)},"y":{}};</script>`;
    expect(parseVideoDetailsFromHtml(html, 'eeeeeeeeeee')).toEqual({
      videoId: 'eeeeeeeeeee',
      title: 'A "quoted" title with {braces}',
      channel: 'Some Channel',
      channelId: 'UCabc',
      description: 'Line one\nLine two }',
      tags: ['system design', 'scaling'],
    });
  });

  it('rejects details for a different video or malformed input', () => {
    expect(detailsToMeta(details, 'fffffffffff')).toBeNull();
    expect(detailsToMeta(null, 'eeeeeeeeeee')).toBeNull();
    expect(parseVideoDetailsFromHtml('<html></html>', 'eeeeeeeeeee')).toBeNull();
    expect(parseVideoDetailsFromHtml('"videoDetails":{"videoId":"eeeeeeeeeee"', 'eeeeeeeeeee')).toBeNull();
  });
});
