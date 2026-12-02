/**
 * Verifier: independent evidence builder.
 *
 * Re-implements the piece extraction from the report's text (not from their code), scores every piece with the
 * shipping topic model by handing it to makeBaselineScorer as a title-only card (eval/lib only), and stores
 * the per-piece scores on disk so the analysis scripts are fast.
 *
 *   node eval/experiments/fusion/verify/build.mjs
 *
 * Output: verify/ev.json  { phrases, cohortA, cohortB, videos: { id: { field: [text...] } }, scores: { text: [score per phrase] } }
 * Phrases = evaluation phrasings + two disjoint cohorts of knowledge-base topic names (for null statistics).
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeBaselineScorer, baselineTexts } from '../../../lib/baseline.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { loadKB, loadSplit } from '../../../lib/run.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
const chunks = (text, size, n) => Array.from({ length: n }, (_, i) => text.slice(i * size, (i + 1) * size));

/** Pieces per source. Extra variants (other chunk sizes) are stored under their own field names. */
export function pieces(f) {
  const out = {};
  const put = (k, xs) => { const ys = xs.map(clean).filter(Boolean); if (ys.length) out[k] = ys; };
  const title = clean(f.title);
  put('title', [f.channel ? `${title} — ${clean(f.channel)}` : title]);
  const comp = baselineTexts(f)[1];
  if (comp) put('comp', [comp]);
  const d = clean(f.description);
  put('desc', chunks(d, 300, 3));
  put('desc150', chunks(d, 150, 6));   // same 900 characters, half-size chunks
  put('desc450', chunks(d, 450, 2));   // same 900 characters, 1.5x chunks
  put('tags', [(f.tags ?? []).map(clean).filter(Boolean).slice(0, 12).join(', ')]);
  put('tags6', [(f.tags ?? []).map(clean).filter(Boolean).slice(0, 6).join(', ')]);
  put('chapters', [(f.chapters ?? []).map(clean).filter(Boolean).join('. ')]);
  put('hashtags', [(f.hashtags ?? []).map((h) => clean(h).replace(/^#/, '')).filter(Boolean).slice(0, 8).join(', ')]);
  put('comments', (f.comments ?? []).map((c) => c.text));
  put('channel', (f.channelRecent ?? []).map((r) => r.title));
  const tr = clean(f.transcript);
  put('transcript', chunks(tr, 600, 5));
  put('transcript300', chunks(tr, 300, 10));
  put('transcript900', chunks(tr, 900, 3));
  return out;
}

if (process.argv[1]?.endsWith('build.mjs')) {
  const data = loadSplit('dev');
  const evalPhrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
  const kb = loadKB();
  const lower = new Set(evalPhrases.map((p) => p.toLowerCase()));
  const pick = (r) => kb.filter((_, i) => i % 25 === r).map((e) => e.name).filter((n) => !lower.has(n.toLowerCase()));
  const cohortA = pick(7);   // the researcher's cohort
  const cohortB = pick(16);  // a second, disjoint cohort
  const phrases = [...new Set([...evalPhrases, ...cohortA, ...cohortB])];

  // sanity: the watch tier must be a strict subset of watch+all for the fields we use
  const videos = {};
  for (const v of data.videos) {
    const all = pieces(fieldsFor(v, 'watch+all', data.channels));
    const watch = pieces(fieldsFor(v, 'watch', data.channels));
    for (const [k, xs] of Object.entries(watch)) if (JSON.stringify(xs) !== JSON.stringify(all[k])) throw new Error(`tier mismatch ${k}`);
    for (const k of ['comments', 'channel', 'transcript']) if (watch[k]) throw new Error('watch leaked an extra');
    videos[v.videoId] = all;
  }
  const texts = [...new Set(Object.values(videos).flatMap((p) => Object.values(p).flat()))];
  console.log(`${texts.length} unique pieces × ${phrases.length} phrases`);
  const cards = texts.map((text, i) => ({ videoId: `p${i}`, title: text, channel: '' }));
  const base = await makeBaselineScorer({ videos: cards, phrases, tier: 'card', channels: {} });
  const scores = {};
  const t0 = Date.now();
  cards.forEach((c, i) => { scores[c.title] = phrases.map((p) => +base(c, p).toFixed(5)); if (i % 2000 === 0) console.log(i, ((Date.now() - t0) / 1000).toFixed(0) + 's'); });
  writeFileSync(join(HERE, 'ev.json'), JSON.stringify({ phrases, evalPhrases, cohortA, cohortB, videos, scores }));
  console.log('written');
}
