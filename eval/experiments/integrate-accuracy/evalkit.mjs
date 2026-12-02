/**
 * Measurement helpers (labels are used here and only here).
 *   - split-averaged cvMacroF1 over every balanced halving of the topics (the harness uses a single split)
 *   - macro-F1 and persona metrics at a FIXED threshold, overall / per phrasing / per persona half
 */
import { averagePrecision, evaluatePersonas, prf } from '../../lib/metrics.mjs';
import { expected, withPhrasings } from '../../lib/personas.mjs';
import { loadKB, loadSplit } from '../../lib/run.mjs';

export const meanOf = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
export const f1 = (x, w = 5) => (Number.isFinite(x) ? (x * 100).toFixed(1) : 'n/a').padStart(w);

let DATA = null;
export function devData(split = 'dev') {
  if (!DATA || DATA.split !== split) { DATA = loadSplit(split); DATA.kb = loadKB(); DATA.phrases = [...new Set(DATA.topics.flatMap((t) => t.phrasings))]; }
  return DATA;
}
export const ctxFor = (tier, data = devData(), kb = data.kb) => ({ videos: data.videos, phrases: data.phrases, tier, channels: data.channels, kb });

export function memoize(score) {
  const m = new Map();
  return (video, phrase) => { const key = `${video.videoId}\u0000${phrase}`; if (!m.has(key)) m.set(key, score(video, phrase)); return m.get(key); };
}

export function tasksOf(score, data = devData(), phrasings = [0, 1, 2]) {
  const tasks = [];
  for (const topic of data.topics) {
    const usable = data.videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const i of phrasings) { const phrase = topic.phrasings[i % topic.phrasings.length]; tasks.push({ topic: topic.key, phrase, idx: i, labels, scores: usable.map((v) => score(v, phrase)) }); }
  }
  return tasks;
}

function taus(tasks) {
  const all = tasks.flatMap((t) => t.scores).filter(Number.isFinite).sort((a, b) => a - b);
  const set = new Set();
  for (let q = 0.5; q <= 0.999; q += 0.0025) set.add(all[Math.min(all.length - 1, Math.floor(q * all.length))]);
  return [...set].sort((a, b) => a - b);
}

/** mAP, macroF1 at the best global threshold, split-averaged cvMacroF1 (all balanced halvings), and macroF1 at a fixed threshold. */
export function summarize(tasks, fixedTau = null) {
  const T = taus(tasks);
  const keys = [...new Set(tasks.map((t) => t.topic))];
  const F = keys.map((k) => T.map((tau) => meanOf(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau).f1))));
  const n = keys.length, half = n >> 1, splits = [], chosen = [];
  for (let mask = 0; mask < 1 << n; mask++) {
    let bits = 0; for (let i = 0; i < n; i++) bits += (mask >> i) & 1;
    if (bits !== half) continue;
    let best = -1, bj = 0;
    for (let j = 0; j < T.length; j++) { let s = 0; for (let i = 0; i < n; i++) if ((mask >> i) & 1) s += F[i][j]; if (s > best) { best = s; bj = j; } }
    let test = 0; for (let i = 0; i < n; i++) if (!((mask >> i) & 1)) test += F[i][bj];
    splits.push(test / (n - half)); chosen.push(T[bj]);
  }
  let g = -1, gj = 0; for (let j = 0; j < T.length; j++) { const s = meanOf(F.map((f) => f[j])); if (s > g) { g = s; gj = j; } }
  const fixed = fixedTau === null ? NaN : meanOf(keys.map((k) => meanOf(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, fixedTau).f1))));
  const sortedChosen = [...chosen].sort((a, b) => a - b);
  return { mAP: meanOf(tasks.map((t) => averagePrecision(t.scores, t.labels))), macroF1: g, tau: T[gj], cvAll: meanOf(splits), splits, fixedF1: fixed,
    tauMedian: sortedChosen[sortedChosen.length >> 1], tauLo: sortedChosen[Math.floor(sortedChosen.length * 0.1)], tauHi: sortedChosen[Math.floor(sortedChosen.length * 0.9)] };
}

/** Macro-F1 over topics as a function of tau (for plateau inspection). */
export function f1Curve(tasks, tauList) {
  const keys = [...new Set(tasks.map((t) => t.topic))];
  return tauList.map((tau) => meanOf(keys.map((k) => meanOf(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau).f1)))));
}

/** Persona metrics at fixed parameters. Returns overall, per phrasing index and per half. */
export function personasAt(score, resolver, params, data = devData(), phrasings = [0, 1, 2]) {
  const decide = (video, persona) => resolver({ allow: persona.allowPhrases.map((p) => score(video, p)), block: persona.blockPhrases.map((p) => score(video, p)) }, params);
  const r = evaluatePersonas(decide, { videos: data.videos, topics: data.topics, personas: data.personas, phrasings });
  const agg = (rows) => ({ accuracy: meanOf(rows.map((x) => x.accuracy)), wronglyShown: meanOf(rows.map((x) => x.wronglyShown)), wronglyHidden: meanOf(rows.filter((x) => x.shouldShow > 0).map((x) => x.wronglyHidden)), errors: rows.reduce((a, x) => a + x.errors.length, 0) });
  const by = (f) => { const out = {}; for (const row of r.perPersona) (out[f(row)] ??= []).push(row); return Object.fromEntries(Object.entries(out).map(([k, rows]) => [k, agg(rows)])); };
  return { ...agg(r.perPersona), perPhrasing: by((x) => x.phrasing), perHalf: by((x) => x.half), perPersona: r.perPersona };
}

/** One-line summary: scorer metrics + persona metrics at fixed params. */
export function measure(score, resolver, params, data = devData()) {
  const s = memoize(score);
  const sum = summarize(tasksOf(s, data), params.tau);
  const per = personasAt(s, resolver, params, data);
  return { ...sum, persona: per };
}
export const HEADER = 'variant                                            mAP macF1@best (tau)  cvAll  F1@tau | pers  shown hidden errs |  A     B   | p0    p1    p2';
export function row(name, m) {
  const p = m.persona;
  const halves = Object.keys(p.perHalf).sort().map((h) => f1(p.perHalf[h].accuracy)).join(' ');
  return `${name.padEnd(48)} ${f1(m.mAP)} ${f1(m.macroF1)} (${m.tau.toFixed(2)}) ${f1(m.cvAll)}  ${f1(m.fixedF1)} | ${f1(p.accuracy)} ${f1(p.wronglyShown)} ${f1(p.wronglyHidden)} ${String(p.errors).padStart(4)} | ${halves} | ${[0, 1, 2].map((i) => f1(p.perPhrasing[i]?.accuracy)).join(' ')}`;
}

/** Share of persona × video decisions for which some listed topic satisfies `inBand(video, phrase)`. */
export function requestRate(inBand, data = devData()) {
  const personas = withPhrasings(data.personas, data.topics);
  let n = 0, hit = 0;
  for (const persona of personas) for (const video of data.videos) {
    n++;
    if ([...persona.allowPhrases, ...persona.blockPhrases].some((p) => inBand(video, p))) hit++;
  }
  return hit / n;
}
export { expected, withPhrasings, prf };
