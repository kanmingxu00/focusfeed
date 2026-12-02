/**
 * Collects a real-video evaluation corpus from youtube.com.
 *
 * Everything is fetched from inside one YouTube tab with the same same-origin
 * requests the page itself makes (search, player, next, comments, channel RSS),
 * so the corpus contains exactly the signals the extension could see.
 *
 * Output (git-ignored): eval/corpus/videos.jsonl, eval/corpus/channels.json
 * Usage: node scripts/collect-corpus.mjs [--limit N]
 *
 * READ BEFORE RUNNING
 *  - It makes about 1,800 automated requests to YouTube from your IP address (searches, the
 *    internal youtubei endpoints a watch page uses, comments and channel RSS feeds) over 5-10
 *    minutes. Automated access may conflict with YouTube's Terms of Service; run it only for
 *    research on your own machine, and prefer --limit for a small sample.
 *  - What it collects (titles, descriptions, viewer comments, channel feeds) is other people's
 *    content: never commit or redistribute eval/corpus. It is git-ignored for that reason.
 *  - It is throttled and stops at the first sign of rate limiting (HTTP 429 or 403).
 *  - It drives Chrome for Testing through puppeteer (downloaded by npm install).
 */
import { createWriteStream, existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'eval/corpus');
const spec = JSON.parse(readFileSync(join(root, 'eval/topics.json'), 'utf8'));
const limitArg = process.argv.indexOf('--limit');
const LIMIT = limitArg > -1 ? Number(process.argv[limitArg + 1]) : Infinity;

const PER_QUERY = 3;
const PER_CREATOR = 3;
const PER_DISTRACTOR = 3;
const PAUSE_MS = 140;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await mkdir(outDir, { recursive: true });
const browser = await puppeteer.launch({ headless: true, args: ['--no-first-run', '--mute-audio'], defaultViewport: { width: 1280, height: 900 } });
const page = await browser.newPage();

/** Installs the in-page helpers. They return only the compact fields we keep. */
async function install() {
  await page.goto('https://www.youtube.com/results?search_query=hello&hl=en&gl=US', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForFunction(() => window.ytcfg?.get?.('INNERTUBE_CONTEXT'), { timeout: 30000 });
  await page.evaluate(() => {
    const walk = (o, fn, depth = 0) => {
      if (!o || typeof o !== 'object' || depth > 60) return;
      if (fn(o) === false) return;
      for (const k in o) walk(o[k], fn, depth + 1);
    };
    const runs = (t) => (t?.simpleText ?? (t?.runs ?? []).map((r) => r.text).join('') ?? '').trim();
    const post = async (path, body) => {
      const context = window.ytcfg.get('INNERTUBE_CONTEXT');
      const res = await fetch(`/youtubei/v1/${path}?prettyPrint=false`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ context, ...body }) });
      if (!res.ok) throw new Error(`${path} ${res.status}`);
      return res.json();
    };
    const seconds = (text) => (text ?? '').split(':').map(Number).reduce((a, n) => a * 60 + n, 0);

    window.__ff = {
      async search(query) {
        const json = await post('search', { query });
        const out = [];
        walk(json, (o) => {
          const v = o.videoRenderer;
          if (!v?.videoId) return;
          const by = v.ownerText?.runs?.[0] ?? v.longBylineText?.runs?.[0];
          out.push({
            videoId: v.videoId,
            title: runs(v.title),
            channel: by?.text ?? '',
            channelId: by?.navigationEndpoint?.browseEndpoint?.browseId ?? '',
            handle: by?.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl ?? '',
            snippet: (v.detailedMetadataSnippets ?? []).map((s) => runs(s.snippetText)).join(' ').slice(0, 300),
            length: seconds(v.lengthText?.simpleText),
            live: !v.lengthText,
          });
          return false;
        });
        return out;
      },

      async video(videoId) {
        const [player, next] = await Promise.all([post('player', { videoId }), post('next', { videoId })]);
        const d = player.videoDetails;
        if (!d?.title) throw new Error(`no details (${player.playabilityStatus?.status})`);
        const mf = player.microformat?.playerMicroformatRenderer ?? {};

        const chapters = [];
        walk(next, (o) => { const t = o.chapterRenderer?.title?.simpleText; if (t && !chapters.includes(t)) chapters.push(t); });
        const rich = [];
        walk(next, (o) => { const r = o.richMetadataRenderer; if (r?.title) rich.push([runs(r.title), runs(r.subtitle), runs(r.callToAction)].filter(Boolean).join(' · ')); });
        let hashtags = [];
        walk(next, (o) => { const s = o.videoPrimaryInfoRenderer?.superTitleLink; if (s?.runs) hashtags = s.runs.map((r) => r.text.trim()).filter((t) => t.startsWith('#')); });
        let token = null;
        walk(next, (o) => {
          if (o.sectionIdentifier === 'comment-item-section' && !token) {
            walk(o, (x) => { const t = x.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token; if (t && !token) token = t; });
          }
        });

        let comments = [];
        if (token) {
          try {
            const c = await post('next', { continuation: token });
            comments = (c.frameworkUpdates?.entityBatchUpdate?.mutations ?? [])
              .map((m) => m.payload?.commentEntityPayload)
              .filter((p) => p?.properties?.content?.content && String(p.properties.replyLevel ?? 0) === '0')
              .slice(0, 20)
              .map((p) => ({ text: p.properties.content.content.replace(/\s+/g, ' ').slice(0, 300), likes: (p.toolbar?.likeCountNotliked ?? '').trim() }));
          } catch { /* comments are optional */ }
        }

        return {
          videoId,
          title: d.title,
          channel: d.author ?? '',
          channelId: d.channelId ?? '',
          handle: (mf.ownerProfileUrl ?? '').replace(/^https?:\/\/www\.youtube\.com/, ''),
          lengthSeconds: Number(d.lengthSeconds ?? 0),
          isLive: Boolean(d.isLiveContent),
          category: mf.category ?? '',
          publishDate: (mf.publishDate ?? '').slice(0, 10),
          tags: (d.keywords ?? []).slice(0, 40),
          description: (d.shortDescription ?? '').slice(0, 3000),
          chapters: chapters.slice(0, 40),
          richMetadata: rich.slice(0, 6),
          hashtags,
          captionLanguages: (player.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? []).map((t) => `${t.languageCode}${t.kind === 'asr' ? ':auto' : ''}`),
          commentsAvailable: Boolean(token),
          comments,
        };
      },

      async channel(channelId) {
        const res = await fetch(`/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`);
        if (!res.ok) throw new Error(`rss ${res.status}`);
        // YouTube enforces Trusted Types in the page world, so DOMParser is unavailable here: parse with regexes.
        const xml = await res.text();
        const decode = (t) => (t ?? '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
        const tag = (block, name) => decode(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(block)?.[1]);
        const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].slice(0, 15).map(([, block]) => ({
          videoId: tag(block, 'yt:videoId'),
          title: tag(block, 'title'),
          description: tag(block, 'media:description').replace(/\s+/g, ' ').slice(0, 300),
        }));
        return { channelId, title: tag(xml.split('<entry>')[0], 'title'), recent: entries };
      },
    };
  });
}

let consecutiveFailures = 0;
async function call(fn, arg) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const value = await page.evaluate((f, a) => window.__ff[f](a), fn, arg);
      consecutiveFailures = 0;
      await sleep(PAUSE_MS);
      return value;
    } catch (error) {
      const message = String(error?.message ?? error);
      if (/ 429| 403/.test(message)) throw new Error(`YouTube is rate limiting (${message}); stopping.`);
      if (attempt === 1) {
        if (++consecutiveFailures >= 6) throw new Error(`Too many consecutive failures; stopping. Last: ${message}`);
        return { error: message.slice(0, 200) };
      }
      await sleep(1200);
    }
  }
}

try {
  await install();

  // 1. Discover videos per topic / distractor query.
  const picked = new Map(); // videoId -> {source...}
  const pick = (results, n, source) => {
    let taken = 0;
    for (const r of results) {
      if (taken >= n) break;
      if (r.live || r.length < 120 || picked.has(r.videoId)) continue;
      picked.set(r.videoId, { ...source, search: { snippet: r.snippet, rank: results.indexOf(r) } });
      taken++;
    }
    return taken;
  };
  const jobs = [];
  for (const t of spec.topics) {
    for (const q of t.queries) jobs.push({ query: q, n: PER_QUERY, source: { sourceTopic: t.key, sourceKind: 'query', sourceQuery: q, split: t.split } });
    for (const q of t.creators) jobs.push({ query: q, n: PER_CREATOR, source: { sourceTopic: t.key, sourceKind: 'creator', sourceQuery: q, split: t.split } });
  }
  spec.distractorQueries.forEach((q, i) => jobs.push({ query: q, n: PER_DISTRACTOR, source: { sourceTopic: null, sourceKind: 'distractor', sourceQuery: q, split: i % 2 === 0 ? 'dev' : 'holdout' } }));

  for (const job of jobs) {
    if (picked.size >= LIMIT) break;
    const results = await call('search', job.query);
    if (results?.error) { console.log(`search failed: ${job.query}: ${results.error}`); continue; }
    const taken = pick(results, job.n, job.source);
    console.log(`search "${job.query}" → ${results.length} results, took ${taken}`);
  }
  console.log(`\n${picked.size} videos selected`);

  // 2. Fetch every signal for each video.
  const out = createWriteStream(join(outDir, 'videos.jsonl'));
  const channels = new Map();
  let done = 0, failed = 0;
  for (const [videoId, source] of picked) {
    const video = await call('video', videoId);
    if (!video || video.error) { failed++; console.log(`video ${videoId} failed: ${video?.error}`); continue; }
    out.write(JSON.stringify({ ...video, ...source }) + '\n');
    if (video.channelId && !channels.has(video.channelId)) channels.set(video.channelId, null);
    if (++done % 25 === 0) console.log(`  ${done}/${picked.size} videos`);
  }
  await new Promise((r) => out.end(r));

  // 3. Channel profiles (recent uploads) from the public RSS feed.
  let ch = 0;
  for (const channelId of channels.keys()) {
    const profile = await call('channel', channelId);
    channels.set(channelId, profile?.error ? null : profile);
    if (++ch % 50 === 0) console.log(`  ${ch}/${channels.size} channels`);
  }
  await writeFile(join(outDir, 'channels.json'), JSON.stringify(Object.fromEntries(channels)));
  console.log(`\nDone: ${done} videos (${failed} failed), ${[...channels.values()].filter(Boolean).length}/${channels.size} channel profiles → eval/corpus`);
} finally {
  await browser.close();
}
