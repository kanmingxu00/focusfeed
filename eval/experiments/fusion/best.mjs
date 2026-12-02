/**
 * Fusion track — recommended rule: "title-anchored votes".
 *
 *   node eval/experiments/fusion/best.mjs            (prints the report() table; add --per-topic or --explain)
 *
 * Every piece of text is scored against the topic with the SHIPPING topic model (unchanged: phrase + lexicon terms,
 * z-scored against the reference titles, contrast penalty). Only the combination of the per-piece scores is new:
 *
 *   t        score of "title — channel"
 *   s_f      one score per supporting SOURCE f (description, tags, chapters, hashtags, comments, channel uploads,
 *            transcript): the aggregate over that source's pieces (see FIELDS in fuse.mjs / below)
 *   s_f'     = MU_T + (s_f − mu_f) · SD_T / sd_f        the source put on the title's null scale (constants in fuse.mjs)
 *   gap_f    = max(0, s_f' − t)                         a source can raise the score, never lower it
 *   score    = t + (1/3) · (sum of the 3 largest gaps)  missing sources cast no vote and cost nothing
 *
 * Imports only ../../lib, node built-ins and this directory.
 */
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { printPerTopic, report } from '../../lib/run.mjs';
import { fuse } from './fuse.mjs';

/** The recommended fusion parameters (named FUSION so it cannot be mistaken for the harness's resolve `params`). `fields` maps each supporting source to how its pieces are aggregated. */
export const FUSION = {
  fields: { desc: 'max', tags: 'first', chapters: 'first', hashtags: 'first', comments: 'top3', channel: 'top3', transcript: 'top2' },
  weights: [1 / 3, 1 / 3, 1 / 3], // K = 3 slots, equal weights: any one source closes at most a third of its gap to the title
  norm: 'scale',                  // put every source on the title's null scale before voting
};

const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
const DESC_CHUNK = 300;      // characters (~60-75 word pieces); 3 chunks = the first 900 characters
const TRANSCRIPT_CHUNK = 600; // characters; 5 chunks = the first 3,000 characters

/** The separately embedded pieces of one video, grouped by source. Only what fieldsFor() returned for the tier. */
export function piecesOf(f) {
  const title = clean(f.title);
  const out = {};
  const put = (field, texts) => { const xs = texts.map(clean).filter(Boolean); if (xs.length) out[field] = xs; };
  put('title', [f.channel ? `${title} — ${clean(f.channel)}` : title]);
  const d = clean(f.description);
  put('desc', [0, 1, 2].map((i) => d.slice(i * DESC_CHUNK, (i + 1) * DESC_CHUNK)));
  put('tags', [(f.tags ?? []).map(clean).filter(Boolean).slice(0, 12).join(', ')]);
  put('chapters', [(f.chapters ?? []).map(clean).filter(Boolean).join('. ')]);
  put('hashtags', [(f.hashtags ?? []).map((h) => clean(h).replace(/^#/, '')).filter(Boolean).slice(0, 8).join(', ')]);
  put('comments', (f.comments ?? []).map((c) => c.text));
  put('channel', (f.channelRecent ?? []).map((r) => r.title));
  const tr = clean(f.transcript);
  put('transcript', [0, 1, 2, 3, 4].map((i) => tr.slice(i * TRANSCRIPT_CHUNK, (i + 1) * TRANSCRIPT_CHUNK)));
  return out;
}

const pieceMemo = new Map(); // text → Map(phrase → score); the same text is never scored twice across tiers
let lastEvidence = null;

export async function makeScorer({ videos, phrases, tier, channels }) {
  const piecesById = new Map(videos.map((v) => [v.videoId, piecesOf(fieldsFor(v, tier, channels))]));
  // Score every piece with the shipping topic model: each piece is handed to the baseline scorer as a title-only card.
  const texts = [...new Set([...piecesById.values()].flatMap((p) => Object.values(p).flat()))];
  const asCard = new Map(texts.map((text, i) => [text, { videoId: `piece:${i}`, title: text, channel: '' }]));
  const base = await makeBaselineScorer({ videos: [...asCard.values()], phrases, tier: 'card', channels: {} });
  const pieceScore = (text, phrase) => {
    let m = pieceMemo.get(text);
    if (!m) pieceMemo.set(text, (m = new Map()));
    if (!m.has(phrase)) m.set(phrase, base(asCard.get(text), phrase));
    return m.get(phrase);
  };
  const evidence = (video, phrase) => Object.fromEntries(Object.entries(piecesById.get(video.videoId)).map(([field, xs]) => [field, xs.map((x) => pieceScore(x, phrase))]));
  lastEvidence = evidence;
  const score = (video, phrase) => fuse(evidence(video, phrase), FUSION).score;
  score.explain = (video, phrase) => explain(video, phrase, evidence);
  return score;
}

/** A debug label: "3.41 = title 1.20 + tags +0.92 + description +0.71 + chapters +0.58". */
export function explain(video, phrase, evidence = lastEvidence) {
  const r = fuse(evidence(video, phrase), FUSION);
  const names = { desc: 'description', channel: 'channel uploads' };
  return `${r.score.toFixed(2)} = title ${r.title.toFixed(2)}${r.votes.map((v) => ` + ${names[v.field] ?? v.field} +${v.bonus.toFixed(2)}`).join('')}`;
}

if (process.argv[1]?.endsWith('best.mjs')) {
  const tiers = ['card', 'watch', 'watch+comments', 'watch+channel', 'watch+transcript', 'watch+all'];
  const results = await report('fusion: title-anchored votes (K=3, null-matched)', makeScorer, { tiers });
  if (process.argv.includes('--per-topic')) for (const r of results.filter((x) => ['watch', 'watch+all'].includes(x.tier))) printPerTopic(r);
}
