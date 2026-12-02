/**
 * Shared pieces for the transcript track.
 *
 * Everything here scores text with the SAME calibrated anchors as the shipping baseline
 * (eval/lib/baseline.mjs), so the only thing that varies between variants is how the
 * transcript is cut into texts and how its score is combined with the watch-page score.
 */
import { LEXICON } from '../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../src/engine/reference-corpus.ts';
import { baselineTexts, calibratedAnchors, scoreAgainst } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { E, centroid, dot, embedAll } from '../../lib/embed.mjs';

export const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();

/**
 * Transcript clean-up: drop zero-width characters, caption annotations such as [music] / [Aplausos]
 * / (laughs), and ">>" speaker markers; collapse whitespace. Nothing topic-specific.
 */
export function cleanTranscript(raw) {
  return clean(
    (raw ?? '')
      .replace(/[\u200B-\u200F\u2060\uFEFF]/g, '')
      .replace(/\[[^\]]{0,40}\]/g, ' ')
      .replace(/\(([a-z ]{0,25})\)/gi, ' ')
      .replace(/>>+/g, ' '),
  );
}

/** Cuts `text` into pieces of at most `size` characters, breaking at the last space before the limit. */
export function chunksOf(text, size) {
  const out = [];
  let rest = text;
  while (rest.length > size) {
    let cut = rest.lastIndexOf(' ', size);
    if (cut < size * 0.6) cut = size;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** Number of distinct words (letters/digits, any script) in a text. */
export const distinctWords = (text) => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)).size;

/**
 * The texts a transcript contributes.
 *   chars        how much of the transcript is used (from the start)
 *   chunk        chunk size in characters; 0 = the whole prefix as ONE text (the model then truncates it)
 *   prefix       'none' | 'title'  (title prepended to every chunk: "title. chunk")
 *   minDistinct  a transcript whose used prefix has fewer distinct words is treated as missing
 *                (music-only captions, ASMR noises, repeated lyric lines); 0 disables the check
 *   minLen       same idea by length in characters (the first, weaker filter that was tried)
 */
export function transcriptTexts(fields, { chars = 3000, chunk = 600, prefix = 'none', minLen = 80, minDistinct = 0, raw = false } = {}) {
  const tr = (raw ? clean(fields.transcript) : cleanTranscript(fields.transcript)).slice(0, chars);
  if (tr.length < minLen || distinctWords(tr) < minDistinct) return [];
  const pieces = chunk > 0 ? chunksOf(tr, chunk) : [tr];
  // a trailing fragment shorter than a third of a chunk carries too little to be scored on its own
  const kept = pieces.filter((p, i) => i === 0 || p.length >= Math.min(200, chunk / 3));
  const title = clean(fields.title);
  return kept.map((p) => (prefix === 'title' ? `${title}. ${p}` : p));
}

function lexiconTerms(phrase) {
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

/**
 * Baseline topic models plus memoised text scoring.
 *   base.watch(video, phrase)    the shipping score for the tier's baseline texts
 *   base.text(text, phrase)      the shipping score of any embedded text
 *   base.fields(video)           fieldsFor(video, tier, channels)
 */
export async function buildBase({ videos, phrases, tier, channels }, extraTextsOf = () => [], { scoreVector = scoreAgainst, alsoEmbed = [] } = {}) {
  const fieldsOf = new Map(videos.map((v) => [v.videoId, fieldsFor(v, tier, channels)]));
  const watchTexts = new Map(videos.map((v) => [v.videoId, baselineTexts(fieldsOf.get(v.videoId))]));
  const extra = new Map(videos.map((v) => [v.videoId, extraTextsOf(fieldsOf.get(v.videoId))]));
  await embedAll([
    ...REFERENCE_CORPUS, ...phrases, ...LEXICON.flatMap((e) => [...e.names, ...e.terms]),
    ...[...watchTexts.values()].flat(), ...[...extra.values()].flat(), ...alsoEmbed,
  ]);
  const reference = REFERENCE_CORPUS.map((t) => E(t));
  const models = new Map(phrases.map((p) => [p, calibratedAnchors([{ text: p, kind: 'name' }, ...lexiconTerms(p).map((t) => ({ text: t, kind: 'term' }))], reference)]));
  const memo = new Map();
  const text = (t, phrase) => {
    const key = `${phrase}\u0000${t}`;
    let s = memo.get(key);
    if (s === undefined) { s = scoreVector(E(t), models.get(phrase)); memo.set(key, s); }
    return s;
  };
  const watch = (video, phrase) => Math.max(...watchTexts.get(video.videoId).map((t) => text(t, phrase)));
  // score of the centroid (normalised mean vector) of several texts: "one long text" without the model's length limit
  const centroidMemo = new Map();
  const centroidOf = (video) => {
    if (!centroidMemo.has(video.videoId)) centroidMemo.set(video.videoId, centroid(extra.get(video.videoId).map((t) => E(t))));
    return centroidMemo.get(video.videoId);
  };
  const extraCentroid = (video, phrase) => { const c = centroidOf(video); return c ? scoreVector(c, models.get(phrase)) : null; };
  return { watch, text, extraCentroid, fields: (video) => fieldsOf.get(video.videoId), extra: (video) => extra.get(video.videoId), models, reference };
}

/** Pools chunk scores: 'max', 'mean', or 'topK' (mean of the K best, e.g. 'top2'). ('centroid' pools vectors instead: see buildBase.) */
export function pool(scores, how = 'max') {
  if (scores.length === 0) return null;
  if (how === 'max') return Math.max(...scores);
  const sorted = [...scores].sort((a, b) => b - a);
  const k = how === 'mean' ? sorted.length : Math.min(sorted.length, Number(how.replace('top', '')));
  return sorted.slice(0, k).reduce((a, b) => a + b, 0) / k;
}

/**
 * Combines the watch-page score w with the transcript score t (null when there is no transcript).
 *   max    max(w, t − delta)                       rescue only
 *   mix    (1 − alpha)·w + alpha·(t − delta)       rescue and veto
 *   boost  w + beta·max(0, t − delta − w)          rescue only, damped
 */
export function fuse(w, t, f = { kind: 'max', delta: 0 }) {
  if (t === null || t === undefined) return w;
  const d = f.delta ?? 0;
  if (f.kind === 'max') return Math.max(w, t - d);
  if (f.kind === 'mix') return (1 - f.alpha) * w + f.alpha * (t - d);
  if (f.kind === 'boost') return w + f.beta * Math.max(0, t - d - w);
  throw new Error(`unknown fusion ${f.kind}`);
}

/**
 * A complete transcript scorer for the harness.
 *   rep   transcriptTexts options + { pool }
 *   fuse  fusion options
 *   gate  null (always use the transcript) or { lo, hi }: only when lo ≤ w < hi (a close call)
 *   only  true = "title + transcript only": the watch score is replaced by the card score
 */
export function transcriptScorer({ rep = {}, fusion = { kind: 'max', delta: 0 }, gate = null } = {}) {
  return async function makeScorer(ctx) {
    const hasTranscript = ctx.tier.includes('transcript') || ctx.tier === 'watch+all';
    const base = await buildBase(ctx, (fields) => (hasTranscript ? transcriptTexts(fields, rep) : []));
    return (video, phrase) => {
      const w = base.watch(video, phrase);
      if (!hasTranscript) return w;
      if (gate && !(w >= gate.lo && w < gate.hi)) return w;
      const t = rep.pool === 'centroid' ? base.extraCentroid(video, phrase) : pool(base.extra(video).map((x) => base.text(x, phrase)), rep.pool ?? 'max');
      return fuse(w, t, fusion);
    };
  };
}
