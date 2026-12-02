/**
 * Verifier's own, independent implementation of the calibration track's CSLS scorer (written from the
 * description in the report, not copied from best.mjs), plus evaluation helpers for stress tests.
 * Nothing in a scorer reads labels; videos are read only through fieldsFor().
 */
import { LEXICON } from '../../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../../src/engine/reference-corpus.ts';
import { baselineTexts, resolve } from '../../../lib/baseline.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { DIMS, E, dot, embedAll } from '../../../lib/embed.mjs';
import { evaluatePersonas, evaluateScorer, prf, averagePrecision } from '../../../lib/metrics.mjs';
import { defaultGrid, loadKB, loadSplit } from '../../../lib/run.mjs';

export const data = loadSplit('dev');
export const KB = loadKB();
export const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
export const argsFor = (tier, kb = KB) => ({ videos: data.videos, phrases, tier, channels: data.channels, kb });

const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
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

const pack = (vectors) => { const flat = new Float32Array(vectors.length * DIMS); vectors.forEach((v, i) => flat.set(v, i * DIMS)); return { flat, n: vectors.length }; };
function simsTo(vec, { flat, n }) {
  const out = new Float32Array(n);
  for (let i = 0, o = 0; i < n; i++, o += DIMS) { let s = 0; for (let d = 0; d < DIMS; d++) s += vec[d] * flat[o + d]; out[i] = s; }
  return out;
}
export function topMean(values, k) {
  const sorted = Float32Array.from(values).sort();
  const n = Math.min(k, sorted.length);
  let sum = 0;
  for (let i = 1; i <= n; i++) sum += sorted[sorted.length - i];
  return n ? sum / n : 0;
}

/**
 * CSLS scorer factory.
 *   opts.K, Kc (ceiling K), Kv (crowd K), Wc (ceiling weight), Wv (crowd weight), hint
 *   opts.background: 'kb1' (one example title per KB topic) | 'ref' (the 123 shipped reference titles) | 'none'
 *   opts.cohort: 'kbnames' | 'none'
 *   opts.kbFor(phrase) → kb subset used for THIS phrase's ceiling and crowd (to simulate topics the KB does not cover)
 *   opts.constCeiling: number → replace every anchor's ceiling by a constant
 */
export function makeCsls(opts = {}) {
  const { K = 10, Kc = K, Kv = K, W = 0.5, Wc = W, Wv = W, hint = 0.6, background = 'kb1', cohort = 'kbnames', kbFor = null, constCeiling = null, unit = 0.1, offset = 4 } = opts;
  return async ({ videos, phrases: ps, tier, channels, kb }) => {
    const textsOf = new Map(videos.map((v) => [v.videoId, baselineTexts(fieldsFor(v, tier, channels))]));
    const usable = kb.filter((e) => e.name && e.examples?.[0]);
    await embedAll([...ps, ...REFERENCE_CORPUS, ...LEXICON.flatMap((e) => [...e.names, ...e.terms]), ...[...textsOf.values()].flat(), ...usable.flatMap((e) => [e.name, e.examples[0]])]);
    const allNames = pack(usable.map((e) => E(e.name)));
    const allTitles = pack(background === 'ref' ? REFERENCE_CORPUS.map((t) => E(t)) : usable.map((e) => E(e.examples[0])));
    const index = new Map(usable.map((e, i) => [e, i]));

    // per text: similarities to every KB name (once)
    const nameSims = new Map();
    const simsOfText = (text) => { if (!nameSims.has(text)) nameSims.set(text, simsTo(E(text), allNames)); return nameSims.get(text); };

    const models = new Map(ps.map((phrase) => {
      const keep = kbFor ? new Set(kbFor(phrase, usable).map((e) => index.get(e))) : null; // null = all
      const pick = (sims) => (keep ? sims.filter((_, i) => keep.has(i)) : sims);
      const anchors = [phrase, ...lexiconTerms(phrase)].map((text, i) => {
        const vec = E(text);
        let ceiling = 0;
        if (constCeiling != null) ceiling = constCeiling;
        else if (background !== 'none') { const sims = simsTo(vec, allTitles); ceiling = topMean(background === 'ref' ? sims : pick(sims), Kc); }
        return { kind: i === 0 ? 'name' : 'term', text, vec, ceiling };
      });
      const crowdCache = new Map();
      const crowd = (text) => {
        if (cohort === 'none') return 0;
        if (!crowdCache.has(text)) crowdCache.set(text, topMean(pick(simsOfText(text)), Kv));
        return crowdCache.get(text);
      };
      return [phrase, { anchors, crowd }];
    }));
    // when kbFor is null the crowd does not depend on the phrase: share the cache
    if (!kbFor) { const shared = new Map(); for (const m of models.values()) m.crowd = (text) => { if (cohort === 'none') return 0; if (!shared.has(text)) shared.set(text, topMean(simsOfText(text), Kv)); return shared.get(text); }; }

    const explain = (video, phrase) => {
      const m = models.get(phrase);
      let best = { score: -Infinity };
      for (const text of textsOf.get(video.videoId)) {
        const vec = E(text);
        let name = -Infinity, term = -Infinity, via = null, rawName = 0, rawTerm = 0, ceilName = 0, ceilTerm = 0;
        for (const a of m.anchors) {
          const raw = dot(vec, a.vec), local = raw - Wc * a.ceiling;
          if (a.kind === 'name') { if (local > name) { name = local; rawName = raw; ceilName = a.ceiling; } }
          else if (local > term) { term = local; via = a.text; rawTerm = raw; ceilTerm = a.ceiling; }
        }
        const blended = hint * term + (1 - hint) * name;
        const useTerm = Number.isFinite(term) && blended > name;
        const c = m.crowd(text);
        const score = offset + ((useTerm ? blended : name) - Wv * c) / unit;
        if (score > best.score) best = { score, via: useTerm ? via : null, rawName, rawTerm, ceilName, ceilTerm, crowd: c, text };
      }
      return best;
    };
    const score = (video, phrase) => explain(video, phrase).score;
    score.explain = explain;
    score.models = models;
    return score;
  };
}

// ---------- evaluation ----------
const meanOf = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const sdOf = (xs) => { const m = meanOf(xs); return Math.sqrt(meanOf(xs.map((x) => (x - m) ** 2))); };
export { meanOf, sdOf };

export function memo(score) {
  const m = new Map();
  const f = (video, phrase) => { const key = `${video.videoId}\u0000${phrase}`; if (!m.has(key)) m.set(key, score(video, phrase)); return m.get(key); };
  f.explain = score.explain; f.models = score.models;
  return f;
}

/** tasks[]: one per topic × phrasing; rows restricted to non-borderline videos. `rows` optionally resamples videos (bootstrap). */
export function tasksOf(score, { phrasings = [0, 1, 2], videoIdx = null } = {}) {
  const vids = videoIdx ? videoIdx.map((i) => data.videos[i]) : data.videos;
  const tasks = [];
  for (const topic of data.topics) {
    const usable = vids.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const i of phrasings) { const phrase = topic.phrasings[i]; tasks.push({ topic: topic.key, phrase, labels, scores: usable.map((v) => score(v, phrase)) }); }
  }
  return tasks;
}
function taus(tasks) {
  const all = tasks.flatMap((t) => t.scores).filter(Number.isFinite).sort((a, b) => a - b);
  const set = new Set();
  for (let q = 0.5; q <= 0.999; q += 0.0025) set.add(all[Math.min(all.length - 1, Math.floor(q * all.length))]);
  return [...set];
}
/** Split-averaged cvMacroF1 over all 6/6 topic splits, leave-one-topic-out F1, macroF1, oracle, mAP. */
export function summarize(tasks) {
  const T = taus(tasks);
  const keys = [...new Set(tasks.map((t) => t.topic))];
  const F = keys.map((k) => T.map((tau) => meanOf(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau).f1))));
  const n = keys.length, half = n >> 1, splits = [];
  for (let mask = 0; mask < 1 << n; mask++) {
    let bits = 0; for (let i = 0; i < n; i++) bits += (mask >> i) & 1;
    if (bits !== half) continue;
    let best = -1, bj = 0;
    for (let j = 0; j < T.length; j++) { let s = 0; for (let i = 0; i < n; i++) if ((mask >> i) & 1) s += F[i][j]; if (s > best) { best = s; bj = j; } }
    let test = 0; for (let i = 0; i < n; i++) if (!((mask >> i) & 1)) test += F[i][bj];
    splits.push(test / (n - half));
  }
  // harness split: even-indexed topics vs odd-indexed
  const harness = (() => {
    const one = (trainEven) => { let best = -1, bj = 0; for (let j = 0; j < T.length; j++) { let s = 0; for (let i = 0; i < n; i++) if ((i % 2 === 0) === trainEven) s += F[i][j]; if (s > best) { best = s; bj = j; } } let test = 0, c = 0; for (let i = 0; i < n; i++) if ((i % 2 === 0) !== trainEven) { test += F[i][bj]; c++; } return test / c; };
    return (one(true) + one(false)) / 2;
  })();
  const loto = keys.map((_, o) => { let best = -1, bj = 0; for (let j = 0; j < T.length; j++) { let s = 0; for (let i = 0; i < n; i++) if (i !== o) s += F[i][j]; if (s > best) { best = s; bj = j; } } return F[o][bj]; });
  let g = -1, gj = 0; for (let j = 0; j < T.length; j++) { const s = meanOf(F.map((f) => f[j])); if (s > g) { g = s; gj = j; } }
  const oracle = meanOf(tasks.map((t) => { let b = -1; for (const tau of taus([t])) b = Math.max(b, prf(t.scores, t.labels, tau).f1); return b; }));
  return { mAP: meanOf(tasks.map((t) => averagePrecision(t.scores, t.labels))), macroF1: g, tau: T[gj], cv: harness, oracle, gap: oracle - g, splitF1: meanOf(splits), splitSd: sdOf(splits), splits, loto: meanOf(loto), lotoPer: Object.fromEntries(keys.map((k, i) => [k, loto[i]])), perTopicAtTau: Object.fromEntries(keys.map((k, i) => [k, F[i][gj]])) };
}
export function paired(a, b) { const d = a.splits.map((x, i) => x - b.splits[i]); return { diff: meanOf(d), win: d.filter((x) => x > 0).length / d.length }; }

/** Harness-style persona evaluation (tune on one half, test on the other). Returns overall and per tested half. */
export function personaEval(cached, tau, { phrasings = [0, 1, 2], grid = defaultGrid(tau), resolver = resolve } = {}) {
  const { videos, topics, personas } = data;
  const decideWith = (params) => (video, persona) => resolver({ allow: persona.allowPhrases.map((p) => cached(video, p)), block: persona.blockPhrases.map((p) => cached(video, p)) }, params);
  const run = (subset, params) => evaluatePersonas(decideWith(params), { videos, topics, personas: subset, phrasings });
  const tune = (subset) => grid.map((params) => ({ params, accuracy: run(subset, params).accuracy })).sort((a, b) => b.accuracy - a.accuracy)[0].params;
  const folds = ['A', 'B'].map((h) => { const params = tune(personas.filter((p) => p.half !== h)); return { half: h, params, r: run(personas.filter((p) => p.half === h), params) }; });
  const avg = (f) => meanOf(folds.map((x) => f(x.r)));
  return { acc: avg((r) => r.accuracy), shown: avg((r) => r.wronglyShown), hidden: avg((r) => r.wronglyHidden), A: folds[0].r, B: folds[1].r, paramsA: folds[0].params, paramsB: folds[1].params, perPersona: folds.flatMap((f) => f.r.perPersona) };
}
export const f1 = (x) => (x * 100).toFixed(1).padStart(5);
export function line(name, s, base = null, p = null) {
  const d = base ? paired(s, base) : null;
  return `${name.padEnd(46)} mAP ${f1(s.mAP)} macro ${f1(s.macroF1)} cv ${f1(s.cv)} oracle ${f1(s.oracle)} gap ${f1(s.gap)} | split ${f1(s.splitF1)}${d ? ` (${d.diff >= 0 ? '+' : ''}${(d.diff * 100).toFixed(1)}, win ${(d.win * 100).toFixed(0)}%)` : ''} loto ${f1(s.loto)}${p ? ` | pers ${f1(p.acc)} shown ${f1(p.shown)} hid ${f1(p.hidden)} A ${f1(p.A.accuracy)} B ${f1(p.B.accuracy)}` : ''}`;
}
export { evaluateScorer };
