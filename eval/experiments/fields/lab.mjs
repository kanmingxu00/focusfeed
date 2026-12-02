/**
 * Shared machinery for the "fields" track.
 *
 * A recipe turns the fields of one video into a small list of texts. Every text is scored with the
 * baseline's calibration (z-score against background titles minus the contrast penalty; see
 * eval/lib/baseline.mjs) and the per-text scores are combined by an aggregator.
 */
import { LEXICON } from '../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../src/engine/reference-corpus.ts';
import { calibratedAnchors, scoreAgainst } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { E, dot, embedAll } from '../../lib/embed.mjs';
import { pct, prf } from '../../lib/metrics.mjs';
import { evaluateTier, loadSplit } from '../../lib/run.mjs';

export const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- field → string helpers

export const titleOf = (f) => clean(f.title);
export const cardText = (f) => (f.channel ? `${titleOf(f)} — ${clean(f.channel)}` : titleOf(f));

/** First n tags joined with ", " (the baseline uses n = 12). */
export const tagsText = (f, n = 12) => (f.tags ?? []).map(clean).filter(Boolean).slice(0, n).join(', ');

/** "#PythonForBeginners" → "Python For Beginners". */
export const hashtagWords = (h) => clean(h.replace(/^#/, '').replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2'));
export const hashtagsText = (f) => (f.hashtags ?? []).map(hashtagWords).filter(Boolean).join(', ');

const GENERIC_CHAPTER = /^(intro(duction)?|outro|overview|credits|sponsor(s|ed)?|conclusion|summary|recap|final thoughts|closing( thoughts)?|welcome|start|end|q ?& ?a|thanks?( for watching)?|wrap ?up|preview|teaser|opening|bonus)$/i;
/** Chapter titles joined with ", ", capped at maxChars. dropGeneric removes "Intro", "Outro", … */
export function chaptersText(f, { maxChars = 300, dropGeneric = true } = {}) {
  let list = (f.chapters ?? []).map(clean).filter(Boolean);
  if (dropGeneric) list = list.filter((c) => !GENERIC_CHAPTER.test(c.replace(/[^\p{L}\p{N}& ]/gu, '').trim()));
  let out = '';
  for (const c of list) { const next = out ? `${out}, ${c}` : c; if (next.length > maxChars) break; out = next; }
  return out;
}

const URL = /(?:https?:\/\/|www\.)\S+/gi;
const TIMESTAMP = /\b\d{1,2}:\d{2}(?::\d{2})?\b/;
const PROMO = /\b(subscribe|sponsor|affiliate|discount|coupon|promo code|use code|% off|free trial|sign up|newsletter|patreon|merch|shop|instagram|twitter|tiktok|facebook|discord|telegram|follow (me|us)|join (my|our|the)|download|check out|link in|business inquir|contact)\b/i;

/** The baseline's description: whitespace-collapsed, first n characters. */
export const descRaw = (f, n = 300) => clean(f.description).slice(0, n);
/** URLs removed, then first n characters. */
export const descNoUrl = (f, n = 300) => clean((f.description ?? '').replace(URL, ' ')).slice(0, n);

/**
 * "Prose" description: keep only lines that read like sentences about the video.
 * A line is dropped when it contains a URL, a timestamp, is a hashtag line, has fewer than
 * `minWords` words, or (strict) contains promotion vocabulary.
 */
export function descProse(f, n = 300, { minWords = 6, dropPromo = true } = {}) {
  const lines = (f.description ?? '').split(/\n+/).map(clean).filter(Boolean);
  const kept = lines.filter((line) => {
    if (URL.test(line)) { URL.lastIndex = 0; return false; }
    URL.lastIndex = 0;
    if (TIMESTAMP.test(line)) return false;
    if (/^(#\S+\s*)+$/.test(line)) return false;
    if (line.split(' ').length < minWords) return false;
    if (dropPromo && PROMO.test(line)) return false;
    return true;
  });
  return kept.join(' ').slice(0, n);
}

/** Cuts a string at the last word boundary at or before n characters. */
export const cutWords = (s, n) => (s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, ''));

/** Joins non-empty parts with ". ". */
export const join = (...parts) => parts.map(clean).filter(Boolean).join('. ');

// ---------------------------------------------------------------- aggregators (per-text scores → one score)

export const AGG = {
  max: (s) => Math.max(...s),
  mean: (s) => s.reduce((a, b) => a + b, 0) / s.length,
  first: (s) => s[0],
  last: (s) => s[s.length - 1],
  /** card score, raised (never lowered) toward the best other text by weight w. */
  lift: (w) => (s) => (s.length === 1 ? s[0] : s[0] + w * Math.max(0, Math.max(...s.slice(1)) - s[0])),
  /** convex blend of the card score and the best other text (can lower the card score). */
  blend: (w) => (s) => (s.length === 1 ? s[0] : (1 - w) * s[0] + w * Math.max(...s.slice(1))),
  /** blend of the max and the mean of all texts. */
  maxMean: (w) => (s) => w * Math.max(...s) + (1 - w) * (s.reduce((a, b) => a + b, 0) / s.length),
};

// ---------------------------------------------------------------- scorer factory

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

export async function baselineModels(phrases) {
  await embedAll([...REFERENCE_CORPUS, ...phrases, ...LEXICON.flatMap((e) => [...e.names, ...e.terms])]);
  const reference = REFERENCE_CORPUS.map((t) => E(t));
  return new Map(phrases.map((p) => [p, calibratedAnchors([{ text: p, kind: 'name' }, ...lexiconTerms(p).map((t) => ({ text: t, kind: 'term' }))], reference)]));
}

/**
 * recipe(fields, tier) → string[] (empty strings are dropped; the first text must always exist).
 * agg(scores[]) → number. `post(score, video fields, phrase, ctx)` is an optional final adjustment.
 */
export function recipeScorer(recipe, agg = AGG.max, { scoreOptions } = {}) {
  return async ({ videos, phrases, tier, channels }) => {
    const textsOf = new Map(videos.map((v) => [v.videoId, recipe(fieldsFor(v, tier, channels), tier).map(clean).filter(Boolean)]));
    await embedAll([...textsOf.values()].flat());
    const models = await baselineModels(phrases);
    return (video, phrase) => agg(textsOf.get(video.videoId).map((t) => scoreAgainst(E(t), models.get(phrase), scoreOptions)));
  };
}

// ---------------------------------------------------------------- compact runner

const data = loadSplit('dev');
export const devData = data;

export function header(title) {
  console.log(`\n### ${title}`);
  console.log(`${'variant'.padEnd(46)} tier   mAP    mF1    cvF1   rcvF1  orcF1 | pAcc   shown  hidden | accA   accB  | emb/video`);
}

/**
 * A steadier version of the harness's cvMacroF1 (measurement only; labels never reach a scorer):
 * the same procedure (threshold picked on one half of the topics, applied to the other, both ways)
 * averaged over 40 seeded random 6/6 topic splits instead of the single even/odd split.
 */
function repeatedCv(score, rounds = 40) {
  const tasks = [];
  for (const topic of data.topics) {
    const usable = data.videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const phrase of topic.phrasings) tasks.push({ topic: topic.key, scores: usable.map((v) => score(v, phrase)), labels });
  }
  const all = tasks.flatMap((t) => t.scores).sort((a, b) => a - b);
  const taus = new Set();
  for (let q = 0.5; q <= 0.999; q += 0.0025) taus.add(all[Math.min(all.length - 1, Math.floor(q * all.length))]);
  const tauList = [...taus];
  // f1[task][tau]
  const f1 = tasks.map((t) => tauList.map((tau) => prf(t.scores, t.labels, tau).f1));
  const keys = [...new Set(tasks.map((t) => t.topic))];
  let seed = 12345;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  const meanAt = (idx, j) => idx.reduce((a, i) => a + f1[i][j], 0) / idx.length;
  const best = (idx) => { let bj = 0, bv = -1; tauList.forEach((_, j) => { const v = meanAt(idx, j); if (v > bv) { bv = v; bj = j; } }); return bj; };
  let total = 0;
  for (let r = 0; r < rounds; r++) {
    const shuffled = [...keys].map((k) => [rand(), k]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    const halfA = new Set(shuffled.slice(0, Math.floor(keys.length / 2)));
    const A = tasks.map((t, i) => (halfA.has(t.topic) ? i : -1)).filter((i) => i >= 0);
    const B = tasks.map((t, i) => (halfA.has(t.topic) ? -1 : i)).filter((i) => i >= 0);
    total += (meanAt(B, best(A)) + meanAt(A, best(B))) / 2;
  }
  return total / rounds;
}

/** Evaluates one variant on one tier and prints one row. Returns the evaluateTier result. */
export async function row(name, makeScorer, tier = 'watch', { countTexts } = {}) {
  const r = await evaluateTier(makeScorer, tier, data);
  const halfAcc = (h) => { const xs = r.personas.perPersona.filter((p) => p.half === h).map((p) => p.accuracy); return xs.reduce((a, b) => a + b, 0) / xs.length; };
  const n = countTexts ? avgTexts(countTexts, tier) : NaN;
  const p = (x) => pct(x).padStart(6);
  r.rcvF1 = repeatedCv(r.score);
  console.log(`${name.padEnd(46)} ${tier.padEnd(5)} ${p(r.scorer.mAP)} ${p(r.scorer.macroF1)} ${p(r.scorer.cvMacroF1)} ${p(r.rcvF1)} ${p(r.scorer.oracleMacroF1)} | ${p(r.personas.accuracy)} ${p(r.personas.wronglyShown)} ${p(r.personas.wronglyHidden)} | ${p(halfAcc('A'))} ${p(halfAcc('B'))} | ${Number.isFinite(n) ? n.toFixed(2) : ''}`);
  return r;
}

export function avgTexts(recipe, tier = 'watch') {
  const counts = data.videos.map((v) => recipe(fieldsFor(v, tier, data.channels), tier).map(clean).filter(Boolean).length);
  return counts.reduce((a, b) => a + b, 0) / counts.length;
}

/** Shorthand: evaluate a recipe with an aggregator. */
export const run = (name, recipe, agg = AGG.max, tier = 'watch', opts) => row(name, recipeScorer(recipe, agg, opts), tier, { countTexts: recipe });

export function perTopic(result) {
  const byTopic = new Map();
  for (const r of result.scorer.perTopic) { const c = byTopic.get(r.topic) ?? { ap: [], f1: [] }; c.ap.push(r.ap); c.f1.push(r.f1); byTopic.set(r.topic, c); }
  const m = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return new Map([...byTopic].map(([k, v]) => [k, { ap: m(v.ap), f1: m(v.f1) }]));
}

// ---------------------------------------------------------------- paired bootstrap (measurement only)

function tasksOf(score) {
  const tasks = [];
  for (const topic of data.topics) {
    const idx = data.videos.map((v, i) => i).filter((i) => (data.videos[i].labels?.[topic.key] ?? 'no') !== 'borderline');
    if (!idx.some((i) => data.videos[i].labels?.[topic.key] === 'yes')) continue;
    for (const phrase of topic.phrasings) {
      const rows = idx.map((i) => ({ i, s: score(data.videos[i], phrase), y: data.videos[i].labels?.[topic.key] === 'yes' })).sort((a, b) => b.s - a.s);
      tasks.push({ topic: topic.key, rows });
    }
  }
  const all = tasks.flatMap((t) => t.rows.map((r) => r.s)).sort((a, b) => a - b);
  const taus = new Set();
  for (let q = 0.5; q <= 0.999; q += 0.005) taus.add(all[Math.min(all.length - 1, Math.floor(q * all.length))]);
  return { tasks, taus: [...taus].sort((a, b) => b - a) };
}

function weighted({ tasks, taus }, w) {
  let apSum = 0; const f1Sum = new Float64Array(taus.length);
  for (const t of tasks) {
    let cumW = 0, cumPos = 0, ap = 0, totalPos = 0;
    for (const r of t.rows) if (r.y) totalPos += w[r.i];
    let k = 0, tp = 0, fp = 0;
    const f1At = () => { const fn = totalPos - tp; const p = tp + fp ? tp / (tp + fp) : 1, rc = tp + fn ? tp / (tp + fn) : 1; return p + rc ? (2 * p * rc) / (p + rc) : 0; };
    for (const r of t.rows) {
      while (k < taus.length && r.s < taus[k]) { f1Sum[k] += f1At(); k++; }
      const wi = w[r.i]; if (!wi) continue;
      cumW += wi; if (r.y) { cumPos += wi; ap += wi * (cumPos / cumW); tp += wi; } else fp += wi;
    }
    while (k < taus.length) { f1Sum[k] += f1At(); k++; }
    apSum += totalPos ? ap / totalPos : 0;
  }
  return { mAP: apSum / tasks.length, macroF1: Math.max(...f1Sum) / tasks.length };
}

/**
 * Paired bootstrap over videos: B − A for mAP and for macro-F1 at each system's own best global threshold.
 * Prints the mean difference, a 90% interval and the share of resamples where B is ahead.
 */
export function paired(label, rA, rB, rounds = 400) {
  const A = tasksOf(rA.score), B = tasksOf(rB.score);
  let seed = 987654321;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  const n = data.videos.length; const dAP = [], dF1 = [];
  for (let r = 0; r < rounds; r++) {
    const w = new Uint16Array(n);
    for (let i = 0; i < n; i++) w[Math.floor(rand() * n)]++;
    const a = weighted(A, w), b = weighted(B, w);
    dAP.push(b.mAP - a.mAP); dF1.push(b.macroF1 - a.macroF1);
  }
  const summary = (xs) => { const s = [...xs].sort((x, y) => x - y); const m = xs.reduce((x, y) => x + y, 0) / xs.length; return `${(m * 100).toFixed(1).padStart(5)} [${(s[Math.floor(0.05 * s.length)] * 100).toFixed(1)}, ${(s[Math.floor(0.95 * s.length)] * 100).toFixed(1)}] P(>0)=${(xs.filter((x) => x > 0).length / xs.length).toFixed(2)}`; };
  console.log(`  Δ ${label.padEnd(44)} mAP ${summary(dAP)}   macroF1 ${summary(dF1)}`);
}
