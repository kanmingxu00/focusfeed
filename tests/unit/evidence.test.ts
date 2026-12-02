import { describe, expect, it } from 'vitest';
import {
  detailsToMeta,
  mergeMeta,
  parseChannelFeed,
  parseVideoDetailsFromHtml,
  transcriptFromPartialJson,
  transcriptParams,
} from '@/youtube/extract';

describe('request parameters', () => {
  it('builds the transcript panel parameters for a video', () => {
    expect(transcriptParams('dQw4w9WgXcQ')).toBe('qgkPCgtkUXc0dzlXZ1hjURgC');
  });
});

describe('transcriptFromPartialJson', () => {
  const segment = (text: string) => `{"transcriptSegmentViewModel":{"startMs":"0","simpleText":${JSON.stringify(text)},"x":1}}`;

  it('extracts segments from a complete or truncated body', () => {
    const body = `{"content":[${segment('Welcome to the "course".')},${segment('Today:\nsharding')},{"transcriptSegmentViewModel":{"simpleText":"cut off in the mid`;
    expect(transcriptFromPartialJson(body)).toBe('Welcome to the "course". Today: sharding');
  });

  it('stops at the requested length', () => {
    const body = Array.from({ length: 50 }, (_, i) => segment(`segment number ${i}`)).join(',');
    const text = transcriptFromPartialJson(body, 60);
    expect(text.length).toBeLessThanOrEqual(60);
    expect(text.startsWith('segment number 0 segment number 1')).toBe(true);
  });

  it('returns an empty string when there is no transcript', () => {
    expect(transcriptFromPartialJson('{"error":{"code":400}}')).toBe('');
  });
});

describe('parseChannelFeed', () => {
  const feed = `<?xml version="1.0"?><feed><title>Some &amp; Channel</title>
    <entry><id>yt:video:aaaaaaaaaaa</id><yt:videoId>aaaaaaaaaaa</yt:videoId><title>Why caches are &quot;fast&quot;</title>
      <media:group><media:title>ignored</media:title><media:description>Line one
      line two &lt;3</media:description></media:group></entry>
    <entry><yt:videoId>bbbbbbbbbbb</yt:videoId><title>Second upload</title><media:group><media:description></media:description></media:group></entry>
  </feed>`;

  it('reads titles, ids and descriptions', () => {
    expect(parseChannelFeed(feed)).toEqual([
      { videoId: 'aaaaaaaaaaa', title: 'Why caches are "fast"', description: 'Line one line two <3' },
      { videoId: 'bbbbbbbbbbb', title: 'Second upload', description: '' },
    ]);
  });

  it('applies the limit and tolerates junk', () => {
    expect(parseChannelFeed(feed, 1)).toHaveLength(1);
    expect(parseChannelFeed('<html>not a feed</html>')).toEqual([]);
  });
});

describe('rich video details', () => {
  const details = { videoId: 'eeeeeeeeeee', title: 'T', author: 'A', keywords: ['k', 2], category: 'Education', hashtags: ['#x'] };

  it('keeps category, tags and hashtags', () => {
    expect(detailsToMeta(details, 'eeeeeeeeeee')).toMatchObject({ category: 'Education', hashtags: ['#x'], tags: ['k'] });
  });

  it('merges two descriptions of the same video field by field', () => {
    const basic = { videoId: 'x', title: 'T', channel: 'A', tags: ['a', 'b'] };
    const rich = { videoId: 'x', title: 'T', channel: undefined, tags: ['a'], hashtags: ['#intro'], description: '' };
    expect(mergeMeta(basic, rich)).toEqual({ videoId: 'x', title: 'T', channel: 'A', tags: ['a', 'b'], hashtags: ['#intro'] });
  });

  it('reads the category from watch-page HTML', () => {
    const html = `<script>var ytInitialPlayerResponse = {"videoDetails":${JSON.stringify({ videoId: 'eeeeeeeeeee', title: 'T' })},"microformat":{"playerMicroformatRenderer":{"title":{"simpleText":"T"},"category":"Science \\u0026 Technology"}}};</script>`;
    expect(parseVideoDetailsFromHtml(html, 'eeeeeeeeeee')).toMatchObject({ title: 'T', category: 'Science & Technology' });
  });
});
