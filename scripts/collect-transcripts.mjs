/**
 * Adds transcript text to an already collected corpus, using the transcript panel request
 * the watch page itself makes (POST /youtubei/v1/get_panel, panel "PAmodern_transcript_view").
 * No token and no cookies are needed. Only the first 6,000 characters are kept.
 *
 * Usage: node scripts/collect-transcripts.mjs --in <videos.jsonl> --out <transcripts.json>
 *
 * READ BEFORE RUNNING: one automated request to YouTube per video (about 400 for the corpus),
 * one per second, from your IP address; automated access may conflict with YouTube's Terms of
 * Service. Transcripts are other people's content: keep the output out of version control. It
 * stops on HTTP 429 or 403, and after 10 failed requests in a row.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer';

const arg = (name) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : undefined; };
const input = arg('--in');
const output = arg('--out');
if (!input || !output) throw new Error('--in and --out are required');
const ids = readFileSync(input, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).videoId);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ headless: true, args: ['--no-first-run', '--mute-audio'] });
const page = await browser.newPage();
const result = {};
try {
  await page.goto('https://www.youtube.com/results?search_query=hello&hl=en&gl=US', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForFunction(() => window.ytcfg?.get?.('INNERTUBE_CONTEXT'), { timeout: 30000 });
  let done = 0, withText = 0, failuresInARow = 0;
  for (const id of ids) {
    const r = await page.evaluate(async (videoId) => {
      try {
        const context = window.ytcfg.get('INNERTUBE_CONTEXT');
        // protobuf: field 149 { field 1: videoId } field 3: 2
        const params = btoa(String.fromCharCode(0xaa, 0x09, 0x0f, 0x0a, 0x0b) + videoId + String.fromCharCode(0x18, 0x02));
        const res = await fetch('/youtubei/v1/get_panel?prettyPrint=false', { method: 'POST', credentials: 'omit', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ context, panelId: 'PAmodern_transcript_view', params }) });
        if (!res.ok) return { status: res.status };
        const text = await res.text();
        const segments = [...text.matchAll(/"transcriptSegmentViewModel":\{[^{}]*?"simpleText":"((?:[^"\\]|\\.)*)"/g)].map((m) => { try { return JSON.parse(`"${m[1]}"`); } catch { return ''; } });
        return { status: 200, bytes: text.length, segments: segments.length, transcript: segments.join(' ').replace(/\s+/g, ' ').slice(0, 6000) };
      } catch (e) { return { error: String(e) }; }
    }, id);
    if (r.status === 429 || r.status === 403) throw new Error(`rate limited (${r.status}); stopping`);
    if (r.status !== 200 && ++failuresInARow >= 10) throw new Error(`10 failed requests in a row (last: ${r.status ?? r.error}); stopping`);
    if (r.status === 200) failuresInARow = 0;
    result[id] = r.transcript ?? '';
    if (r.transcript) withText++;
    if (++done % 50 === 0) console.log(`  ${done}/${ids.length} (${withText} with transcript)`);
    await sleep(1000);
  }
  console.log(`Done: ${withText}/${ids.length} videos have a transcript`);
} finally {
  writeFileSync(output, JSON.stringify(result));
  await browser.close();
}
