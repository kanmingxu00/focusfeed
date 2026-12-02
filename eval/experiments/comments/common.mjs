/**
 * Shared machinery for the comments track.
 *
 * Everything is scored with the SHIPPING calibration (eval/lib/baseline.mjs): a text's score for a
 * topic is the baseline's z-score against background titles. A comment is therefore scored on the same
 * scale as a title, which is what makes "comment evidence" comparable with the watch score and with
 * the one global strictness threshold.
 */
import { LEXICON } from '../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../src/engine/reference-corpus.ts';
import { baselineTexts, calibratedAnchors, scoreAgainst } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { E, centroid, dot, embedAll } from '../../lib/embed.mjs';

export const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();

/** "2.1K" → 2100, "35K" → 35000, "" → 0 (YouTube omits the count when a comment has no likes). */
export function parseLikes(raw) {
  const m = /^([\d.,]+)\s*([KMB])?$/i.exec(String(raw ?? '').trim());
  if (!m) return 0;
  const n = Number(m[1].replace(/,/g, ''));
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] ?? '').toUpperCase()] ?? 1;
  return Number.isFinite(n) ? n * mult : 0;
}

function lexiconTerms(phrase) { // same lookup as eval/lib/baseline.mjs (not exported there)
  const name = clean(phrase).toLowerCase();
  const exact = LEXICON.find((e) => e.names.some((n) => n.toLowerCase() === name));
  if (exact) return exact.terms;
  let best = { sim: -1, terms: [] };
  for (const entry of LEXICON) for (const n of entry.names) {
    const sim = dot(E(phrase), E(n));
    if (sim > best.sim) best = { sim, terms: entry.terms };
  }
  return best.sim >= 0.85 ? best.terms : [];
}

const memo = new Map(); // `${phrase}\0${text}` → calibrated score (shared by every variant in one process)

/**
 * Prepares one tier. Returns
 *   base(video, phrase)       the shipping watch score (identical to makeBaselineScorer)
 *   comments(video)           [{ text, likes, rank, words }] in YouTube's "top comments" order ([] below watch+comments)
 *   textScore(text, phrase)   calibrated score of any embedded text
 *   vecScore(vector, phrase)  calibrated score of an arbitrary vector (centroids)
 *   extraTexts                call embed(texts) for anything else a variant needs
 */
export async function prepare({ videos, phrases, tier, channels }) {
  const baseTexts = new Map(), commentsOf = new Map(), titleOf = new Map();
  for (const v of videos) {
    const f = fieldsFor(v, tier, channels);
    baseTexts.set(v.videoId, baselineTexts(f));
    titleOf.set(v.videoId, clean(f.title));
    commentsOf.set(v.videoId, (f.comments ?? [])
      .map((c, rank) => ({ text: clean(c.text), likes: parseLikes(c.likes), rank }))
      .filter((c) => c.text)
      .map((c) => ({ ...c, words: c.text.split(' ').length })));
  }
  await embedAll([
    ...REFERENCE_CORPUS, ...phrases, ...LEXICON.flatMap((e) => [...e.names, ...e.terms]),
    ...[...baseTexts.values()].flat(), ...[...commentsOf.values()].flat().map((c) => c.text),
  ]);
  const reference = REFERENCE_CORPUS.map((t) => E(t));
  const models = new Map(phrases.map((p) => [p, calibratedAnchors([{ text: p, kind: 'name' }, ...lexiconTerms(p).map((t) => ({ text: t, kind: 'term' }))], reference)]));
  const textScore = (text, phrase) => {
    const key = `${phrase}\u0000${text}`;
    let s = memo.get(key);
    if (s === undefined) { s = scoreAgainst(E(text), models.get(phrase)); memo.set(key, s); }
    return s;
  };
  return {
    base: (video, phrase) => Math.max(...baseTexts.get(video.videoId).map((t) => textScore(t, phrase))),
    comments: (video) => commentsOf.get(video.videoId),
    title: (video) => titleOf.get(video.videoId),
    textScore,
    vecScore: (vector, phrase) => scoreAgainst(vector, models.get(phrase)),
    embed: embedAll,
  };
}

/** Which comments to look at: the first `take` in YouTube's order, optionally only those with ≥ minWords words. */
export function select(comments, { take = 20, minWords = 0 } = {}) {
  return comments.filter((c) => c.words >= minWords).slice(0, take);
}

const likeWeight = (c) => 1 + Math.log10(1 + c.likes); // 0 likes → 1, 9 → 2, 999 → 4: likes matter, but sub-linearly

/**
 * Comment evidence aggregators. Each maps (ctx, selected comments, phrase, video) → score or null (no comments).
 * All but `centroid*`/`concat*` cost one embedding per comment; those cost one embedding (or a few chunks).
 */
export const AGG = {
  max: (ctx, cs, p) => (cs.length ? Math.max(...cs.map((c) => ctx.textScore(c.text, p))) : null),
  mean: (ctx, cs, p) => (cs.length ? cs.reduce((a, c) => a + ctx.textScore(c.text, p), 0) / cs.length : null),
  top2: (ctx, cs, p) => topK(cs.map((c) => ctx.textScore(c.text, p)), 2),
  top3: (ctx, cs, p) => topK(cs.map((c) => ctx.textScore(c.text, p)), 3),
  top5: (ctx, cs, p) => topK(cs.map((c) => ctx.textScore(c.text, p)), 5),
  likeMean: (ctx, cs, p) => {
    if (!cs.length) return null;
    let sw = 0, s = 0;
    for (const c of cs) { const w = likeWeight(c); sw += w; s += w * ctx.textScore(c.text, p); }
    return s / sw;
  },
  likeTop3: (ctx, cs, p) => { // top-3 by like-weighted score: a liked topical comment counts for more
    if (!cs.length) return null;
    const rows = cs.map((c) => ({ s: ctx.textScore(c.text, p), w: likeWeight(c) })).sort((a, b) => b.s - a.s).slice(0, 3);
    return rows.reduce((a, r) => a + r.w * r.s, 0) / rows.reduce((a, r) => a + r.w, 0);
  },
  centroid: (ctx, cs, p) => (cs.length ? ctx.vecScore(centroid(cs.map((c) => E(c.text))), p) : null),
  likeCentroid: (ctx, cs, p) => {
    if (!cs.length) return null;
    const out = new Float32Array(384);
    for (const c of cs) { const w = likeWeight(c), v = E(c.text); for (let i = 0; i < 384; i++) out[i] += w * v[i]; }
    return ctx.vecScore(centroid([out]), p);
  },
};

function topK(scores, k) {
  if (!scores.length) return null;
  const top = [...scores].sort((a, b) => b - a).slice(0, k);
  return top.reduce((a, b) => a + b, 0) / top.length;
}

/** Packs comments into chunks of at most `maxChars` characters (≈100 word pieces at 400), each optionally prefixed by the title. */
export function chunkComments(cs, { maxChars = 400, title = '' } = {}) {
  const chunks = [];
  let cur = '';
  for (const c of cs) {
    if (cur && cur.length + c.text.length + 1 > maxChars) { chunks.push(cur); cur = ''; }
    cur = cur ? `${cur} ${c.text}` : c.text;
  }
  if (cur) chunks.push(cur);
  return chunks.map((t) => (title ? `${title}. ${t}` : t));
}
