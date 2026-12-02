/**
 * Verifier's own re-implementation of the "fields" recipe, written from the report's prose (not copied from best.mjs),
 * on top of the harness's public calibration (calibratedAnchors / scoreAgainst).
 *
 * build(tier) returns per-text score functions so that any combination can be evaluated cheaply.
 * Labels are only ever touched by the measurement helpers at the bottom of this file.
 */
import { LEXICON } from '../../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../../src/engine/reference-corpus.ts';
import { calibratedAnchors, scoreAgainst, resolve } from '../../../lib/baseline.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { averagePrecision, evaluatePersonas, evaluateScorer, prf } from '../../../lib/metrics.mjs';
import { defaultGrid, loadSplit } from '../../../lib/run.mjs';

export const data = loadSplit('dev');
const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
const hashWords = (h) => clean(String(h).replace(/^#/, '').replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2'));

/** Every text variant we may want, keyed by a short name. Missing fields → '' (dropped). */
export function textsFor(f) {
  const title = clean(f.title);
  const card = f.channel ? `${title} — ${clean(f.channel)}` : title;
  const out = { card };
  if (f.description === undefined) return out; // card tier
  const tags = (f.tags ?? []).map(clean).filter(Boolean);
  const hts = (f.hashtags ?? []).map(hashWords).filter(Boolean);
  const desc = clean(f.description);
  const category = clean(f.category);
  const withCard = (x) => (x ? `${card}. ${x}` : '');
  out.cat = category ? `${category}: ${card}` : '';
  for (const n of [12, 20, 30, 40]) out[`tags${n}`] = withCard([...tags.slice(0, n), ...hts].join(', '));
  out.tags40nohash = withCard(tags.slice(0, 40).join(', '));
  for (const n of [300, 450, 600, 900]) out[`desc${n}`] = withCard(desc.slice(0, n).trim());
  // today's second text
  const bExtra = [tags.slice(0, 12).join(', '), desc.slice(0, 300)].filter(Boolean).join('. ');
  out.base2 = bExtra ? `${title}. ${bExtra}` : '';
  // simpler one-extra-text candidates
  out.merged300 = withCard([[...tags, ...hts].join(', '), desc.slice(0, 300).trim()].filter(Boolean).join('. '));
  out.merged600 = withCard([[...tags, ...hts].join(', '), desc.slice(0, 600).trim()].filter(Boolean).join('. '));
  out.catmerged600 = out.merged600 && category ? `${category}: ${out.merged600}` : out.merged600;
  return out;
}

function lexiconTerms(phrase) {
  const name = clean(phrase).toLowerCase();
  const exact = LEXICON.find((e) => e.names.some((n) => n.toLowerCase() === name));
  if (exact) return exact.terms;
  let best = { sim: -1, terms: [] };
  for (const entry of LEXICON) for (const n of entry.names) { const sim = dot(E(phrase), E(n)); if (sim > best.sim) best = { sim, terms: entry.terms }; }
  return best.sim >= 0.85 ? best.terms : [];
}

/** → { s(video, phrase, textName) → number | null, texts(video) } */
export async function build(tier, extraPhrases = []) {
  const phrases = [...new Set([...data.topics.flatMap((t) => t.phrasings), ...extraPhrases])];
  const textsOf = new Map(data.videos.map((v) => [v.videoId, textsFor(fieldsFor(v, tier, data.channels))]));
  await embedAll([...REFERENCE_CORPUS, ...phrases, ...LEXICON.flatMap((e) => [...e.names, ...e.terms]), ...[...textsOf.values()].flatMap((o) => Object.values(o))]);
  const reference = REFERENCE_CORPUS.map((t) => E(t));
  const models = new Map(phrases.map((p) => [p, calibratedAnchors([{ text: p, kind: 'name' }, ...lexiconTerms(p).map((t) => ({ text: t, kind: 'term' }))], reference)]));
  const memo = new Map();
  const s = (video, phrase, name) => {
    const text = textsOf.get(video.videoId)[name];
    if (!text) return null;
    const key = `${text}\u0000${phrase}`;
    if (!memo.has(key)) memo.set(key, scoreAgainst(E(text), models.get(phrase)));
    return memo.get(key);
  };
  return { s, texts: (v) => textsOf.get(v.videoId), models, phrases };
}

/** score = max(card, max(others) − handicap). `others` is a list of text names. */
export const recipe = (B, others, handicap = 0) => (video, phrase) => {
  let best = B.s(video, phrase, 'card');
  for (const n of others) { const x = B.s(video, phrase, n); if (x !== null && x - handicap > best) best = x - handicap; }
  return best;
};

export const REC = ['cat', 'tags40', 'desc600'];

// ------------------------------------------------------------------ measurement (labels live only below this line)

export function tasksOf(score, phrasings = [0, 1, 2]) {
  const tasks = [];
  for (const topic of data.topics) {
    const usable = data.videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    for (const i of phrasings) { const phrase = topic.phrasings[i]; const scores = usable.map((v) => score(v, phrase)); tasks.push({ topic: topic.key, phrase, scores, labels, usable, ap: averagePrecision(scores, labels) }); }
  }
  return tasks;
}
const meanOf = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
export const f1At = (tasks, tau) => meanOf(tasks.map((t) => prf(t.scores, t.labels, tau).f1));
export function tauGrid(tasks) { const all = tasks.flatMap((t) => t.scores).sort((a, b) => a - b); const out = new Set(); for (let q = 0.5; q <= 0.999; q += 0.0025) out.add(all[Math.min(all.length - 1, Math.floor(q * all.length))]); return [...out]; }
export function bestTau(tasks, grid = tauGrid(tasks)) { let b = { tau: 0, f1: -1 }; for (const tau of grid) { const f1 = f1At(tasks, tau); if (f1 > b.f1) b = { tau, f1 }; } return b; }

/** cvMacroF1 over many random 6/6 topic splits; returns mean and the share of splits (paired with `ref` if given). */
export function repeatedCv(tasks, rounds = 200, seed0 = 4242) {
  const keys = [...new Set(tasks.map((t) => t.topic))];
  let seed = seed0; const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  const grid = tauGrid(tasks);
  const out = [];
  for (let r = 0; r < rounds; r++) {
    const sh = keys.map((k) => [rand(), k]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    const A = new Set(sh.slice(0, keys.length / 2));
    const ta = tasks.filter((t) => A.has(t.topic)), tb = tasks.filter((t) => !A.has(t.topic));
    out.push((f1At(tb, bestTau(ta, grid).tau) + f1At(ta, bestTau(tb, grid).tau)) / 2);
  }
  return out;
}

/** Leave-one-topic-out: threshold from the other 11 topics, F1 on the held-out topic. → Map topic → F1 */
export function loto(tasks) {
  const keys = [...new Set(tasks.map((t) => t.topic))];
  const grid = tauGrid(tasks);
  return new Map(keys.map((k) => { const tau = bestTau(tasks.filter((t) => t.topic !== k), grid).tau; return [k, f1At(tasks.filter((t) => t.topic === k), tau)]; }));
}

export function personaCv(score, phrasings = [0, 1, 2]) {
  const tasks = tasksOf(score);
  const tau = bestTau(tasks).tau;
  const grid = defaultGrid(tau);
  const decideWith = (params) => (video, persona) => resolve({ allow: persona.allowPhrases.map((p) => score(video, p)), block: persona.blockPhrases.map((p) => score(video, p)) }, params);
  const run = (subset, params) => evaluatePersonas(decideWith(params), { videos: data.videos, topics: data.topics, personas: subset, phrasings });
  const tune = (subset) => grid.map((params) => ({ params, accuracy: run(subset, params).accuracy })).sort((a, b) => b.accuracy - a.accuracy)[0].params;
  const out = {};
  for (const h of ['A', 'B']) { const params = tune(data.personas.filter((p) => p.half !== h)); out[h] = run(data.personas.filter((p) => p.half === h), params); }
  return out;
}

export function summary(score, phrasings = [0, 1, 2]) {
  const r = evaluateScorer(score, { videos: data.videos, topics: data.topics, phrasings });
  return r;
}
export const p1 = (x) => (x * 100).toFixed(1).padStart(5);
