/**
 * Live check of the anonymous requests the extension makes to youtube.com, using the extension's real
 * request parameters and parsers. Everything is requested the way the extension does it: from a YouTube
 * page, without cookies, following no redirect, with a minimal client description.
 *   - the "look closer" lookups (src/youtube/evidence.ts): transcript panel and channel feed, sent with
 *     only the origin as referrer;
 *   - the watch page's HTML, which the watch guard fetches when the page itself publishes nothing
 *     (src/youtube/watch-guard.ts).
 * A redirect here would make the extension's request fail (and three in a row start its back-off).
 *
 * Usage: node tests/e2e/evidence.live.mjs [videoId]
 */
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import {
  parseChannelFeed,
  parseVideoDetailsFromHtml,
  transcriptFromPartialJson,
  transcriptParams,
} from '../../src/youtube/extract.ts';

const videoId = process.argv[2] ?? 'WpXmMxIgzdU';
const ok = (msg) => console.log(`  ✓ ${msg}`);

const browser = await puppeteer.launch({ headless: true, args: ['--no-first-run', '--mute-audio'] });
try {
  const page = await browser.newPage();
  await page.goto('https://www.youtube.com/results?search_query=hello&hl=en', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForFunction(() => window.ytcfg?.get?.('INNERTUBE_CONTEXT'), { timeout: 30000 });

  const raw = await page.evaluate(
    async ({ videoId, transcript }) => {
      // The same options as ANONYMOUS in src/youtube/evidence.ts and the watch guard's fetch; keep them in step.
      const anonymous = { credentials: 'omit', referrerPolicy: 'origin', redirect: 'manual' };
      const watchPage = { credentials: 'omit', referrerPolicy: 'origin', redirect: 'manual' };
      const answer = async (response) => ({ status: response.status, type: response.type, text: await response.text() });
      const c = window.ytcfg.get('INNERTUBE_CONTEXT').client;
      const context = { client: { clientName: 'WEB', clientVersion: c.clientVersion, hl: c.hl ?? 'en', gl: c.gl ?? 'US' } };
      const post = (path, body) =>
        fetch(`/youtubei/v1/${path}?prettyPrint=false`, { ...anonymous, method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ context, ...body }) }).then(answer);
      const watch = await fetch(`/watch?v=${videoId}`, watchPage).then(answer);
      const channelId = /"channelId":"(UC[\w-]+)"/.exec(watch.text)?.[1] ?? '';
      const feed = channelId ? await fetch(`/feeds/videos.xml?channel_id=${channelId}`, anonymous).then(answer) : { status: 0, type: '', text: '' };
      return { transcript: await post('get_panel', { panelId: 'PAmodern_transcript_view', params: transcript }), feed, watch };
    },
    { videoId, transcript: transcriptParams(videoId) },
  );

  console.log(`\n▸ Anonymous requests for ${videoId} (no cookies, no redirects, minimal client)`);
  for (const [name, response] of Object.entries(raw)) {
    assert.notEqual(response.type, 'opaqueredirect', `${name}: YouTube answered with a redirect, which the extension does not follow`);
  }

  assert.equal(raw.watch.status, 200, 'watch page');
  const details = parseVideoDetailsFromHtml(raw.watch.text, videoId);
  assert.ok(details?.title, 'watch page details');
  ok(`watch page: "${details.title}" · category ${details.category ?? 'n/a'} · ${details.tags?.length ?? 0} tags · handle ${details.handle ?? 'n/a'}`);

  assert.equal(raw.transcript.status, 200);
  const transcript = transcriptFromPartialJson(raw.transcript.text, 3000);
  assert.ok(transcript.length >= 500, `expected a transcript, got ${transcript.length} chars`);
  // a truncated body must still yield the beginning
  const partial = transcriptFromPartialJson(raw.transcript.text.slice(0, 60000), 3000);
  assert.ok(partial.length >= 300 && transcript.startsWith(partial.slice(0, 200)));
  ok(`transcript: ${transcript.length} chars, starts "${transcript.slice(0, 70)}"`);

  assert.equal(raw.feed.status, 200);
  const feed = parseChannelFeed(raw.feed.text);
  assert.ok(feed.length >= 5 && feed[0].title && feed[0].videoId, 'channel feed');
  ok(`channel feed: ${feed.length} uploads, e.g. "${feed[0].title.slice(0, 60)}"; ${feed.filter((e) => e.description).length} with descriptions`);

  console.log('\nAll anonymous requests work.');
} finally {
  await browser.close();
}
