/**
 * Independent re-implementation of the transcript track's recommended rule, written from the
 * mechanism description in the report (not by importing their common.mjs), plus shared helpers.
 */
import { LEXICON } from '../../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../../src/engine/reference-corpus.ts';
import { baselineTexts, calibratedAnchors, scoreAgainst } from '../../../lib/baseline.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { E, centroid, dot, embedAll } from '../../../lib/embed.mjs';
import { loadSplit, evaluateTier } from '../../../lib/run.mjs';
import { prf, pct } from '../../../lib/metrics.mjs';

export const ws = (s) => (s ?? '').replace(/\s+/g, ' ').trim();

export function cleanTranscript(raw) {
  return ws((raw ?? '')
    .replace(/[\u200B-\u200F\u2060\uFEFF]/g, '')
    .replace(/\[[^\]]{0,40}\]/g, ' ')
    .replace(/\(([a-z ]{0,25})\)/gi, ' ')
    .replace(/>>+/g, ' '));
}
export function chunksOf(text, size) {
  const out = []; let rest = text;
  while (rest.length > size) {
    let cut = rest.lastIndexOf(' ', size);
    if (cut < size * 0.6) cut = size;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}
export const distinctWords = (text) => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)).size;

/** rep: { chars, chunk (0 = one text), minDistinct, clean (bool), title (bool) } → array of texts ([] = unusable) */
export function repTexts(fields, { chars = 1800, chunk = 600, minDistinct = 50, clean = true, title = false } = {}) {
  const tr = (clean ? cleanTranscript(fields.transcript) : ws(fields.transcript)).slice(0, chars);
  if (!tr) return [];
  if (distinctWords(tr) < minDistinct) return [];
  const pieces = chunk > 0 ? chunksOf(tr, chunk) : [tr];
  const kept = pieces.filter((p, i) => i === 0 || p.length >= Math.min(200, chunk / 3));
  return kept.map((p) => (title ? `${ws(fields.title)}. ${p}` : p));
}

function lexiconTerms(phrase) {
  const name = ws(phrase).toLowerCase();
  const exact = LEXICON.find((e) => e.names.some((n) => n.toLowerCase() === name));
  if (exact) return exact.terms;
  let best = { sim: -1, terms: [] };
  for (const entry of LEXICON) for (const n of entry.names) {
    const sim = dot(E(phrase), E(n));
    if (sim > best.sim) best = { sim, terms: entry.terms };
  }
  return best.sim >= 0.85 ? best.terms : [];
}

export const DATA = loadSplit('dev');
export const PHRASES = [...new Set(DATA.topics.flatMap((t) => t.phrasings))];
const TIER = 'watch+transcript';

/** Builds w(video, phrase), and for each named rep a t(video, phrase) (null when unusable). pool: 'centroid' | 'max' | 'mean' */
export async function buildTables(reps = { rec: {} }) {
  const { videos, channels } = DATA;
  const fieldsOf = new Map(videos.map((v) => [v.videoId, fieldsFor(v, TIER, channels)]));
  const watchTexts = new Map(videos.map((v) => [v.videoId, baselineTexts(fieldsOf.get(v.videoId))]));
  const repTextsOf = {};
  for (const [name, rep] of Object.entries(reps)) repTextsOf[name] = new Map(videos.map((v) => [v.videoId, repTexts(fieldsOf.get(v.videoId), rep)]));
  await embedAll([
    ...REFERENCE_CORPUS, ...PHRASES, ...LEXICON.flatMap((e) => [...e.names, ...e.terms]),
    ...[...watchTexts.values()].flat(), ...Object.values(repTextsOf).flatMap((m) => [...m.values()].flat()),
  ]);
  const reference = REFERENCE_CORPUS.map((t) => E(t));
  const models = new Map(PHRASES.map((p) => [p, calibratedAnchors([{ text: p, kind: 'name' }, ...lexiconTerms(p).map((t) => ({ text: t, kind: 'term' }))], reference)]));
  const W = new Map(), CARD = new Map(), T = {};
  for (const v of videos) for (const p of PHRASES) {
    const k = `${v.videoId}\u0000${p}`;
    const ss = watchTexts.get(v.videoId).map((t) => scoreAgainst(E(t), models.get(p)));
    W.set(k, Math.max(...ss)); CARD.set(k, ss[0]);
  }
  for (const [name, rep] of Object.entries(reps)) {
    const m = new Map();
    for (const v of videos) {
      const texts = repTextsOf[name].get(v.videoId);
      const vecs = texts.map((t) => E(t));
      const c = vecs.length ? centroid(vecs) : null;
      for (const p of PHRASES) {
        const k = `${v.videoId}\u0000${p}`;
        if (!c) { m.set(k, null); continue; }
        const pool = rep.pool ?? 'centroid';
        if (pool === 'centroid') m.set(k, scoreAgainst(c, models.get(p)));
        else { const s = vecs.map((x) => scoreAgainst(x, models.get(p))); m.set(k, pool === 'max' ? Math.max(...s) : s.reduce((a, b) => a + b, 0) / s.length); }
      }
    }
    T[name] = m;
  }
  const key = (v, p) => `${v.videoId}\u0000${p}`;
  return {
    w: (v, p) => W.get(key(v, p)), card: (v, p) => CARD.get(key(v, p)),
    t: (name) => (v, p) => T[name].get(key(v, p)),
    texts: (name, v) => repTextsOf[name].get(v.videoId), models, fieldsOf,
  };
}

export const DEFAULTS = { beta: 0.5, neutral: 2.0, band: 1.0, centre: 2.8, side: 'both' };
export function rule(w, t, opt = {}) {
  const o = { ...DEFAULTS, ...opt };
  const below = o.side === 'above' ? 0 : o.band, above = o.side === 'below' ? 0 : o.band;
  if (w < o.centre - below || w >= o.centre + above) return w;
  return t === null || t === undefined ? w : w + o.beta * (t - o.neutral);
}

const meanOf = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Runs the harness on a ready score function; returns the usual metrics plus persona accuracy per half and per phrasing. */
export async function evalScore(score, options = {}) {
  const r = await evaluateTier(async () => score, TIER, DATA, options);
  const pp = r.personas.perPersona;
  const acc = (f) => meanOf(pp.filter(f).map((x) => x.accuracy));
  return {
    mAP: r.scorer.mAP, macroF1: r.scorer.macroF1, cv: r.scorer.cvMacroF1, oracle: r.scorer.oracleMacroF1, tau: r.scorer.tau,
    acc: r.personas.accuracy, shown: r.personas.wronglyShown, hidden: r.personas.wronglyHidden,
    accA: acc((x) => x.half === 'A'), accB: acc((x) => x.half === 'B'),
    accP: [0, 1, 2].map((i) => acc((x) => x.phrasing === i)), raw: r,
  };
}
const f = (x) => (x * 100).toFixed(1).padStart(5);
export const HEADER = `${'variant'.padEnd(58)}   mAP macF1  cvF1  orac   tau |   acc shown hiddn |  accA  accB |  ph0   ph1   ph2`;
export function row(name, m) {
  return `${name.padEnd(58)} ${f(m.mAP)} ${f(m.macroF1)} ${f(m.cv)} ${f(m.oracle)} ${m.tau.toFixed(2).padStart(5)} | ${f(m.acc)} ${f(m.shown)} ${f(m.hidden)} | ${f(m.accA)} ${f(m.accB)} | ${m.accP.map(f).join(' ')}`;
}

/** Labelled tasks for measurement (labels never reach a scorer). */
export function tasksFor(score, { topics = DATA.topics, videos = DATA.videos, phrasings = [0, 1, 2] } = {}) {
  const tasks = [];
  for (const topic of topics) {
    const usable = videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const i of phrasings) { const phrase = topic.phrasings[i]; tasks.push({ topic: topic.key, phrase, videos: usable, labels, scores: score ? usable.map((v) => score(v, phrase)) : null }); }
  }
  return tasks;
}
export const macroF1At = (tasks, tau, scoresOf = (t) => t.scores) => meanOf(tasks.map((t) => prf(scoresOf(t), t.labels, tau).f1));
export { prf, pct, meanOf };
