/** LAB ONLY: measurement helpers (labels are used here and only here). */
import { averagePrecision, evaluatePersonas, prf } from '../../../lib/metrics.mjs';
import { loadKB, loadSplit } from '../../../lib/run.mjs';
import { combine, features } from './core.mjs';

export const data = loadSplit('dev');
export const KB = loadKB();
export const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
export const p1 = (x, w = 5) => (Number.isFinite(x) ? (x * 100).toFixed(1) : 'n/a').padStart(w);

const fxCache = new Map();
export async function fx(tier, featureOptions = {}) {
  const key = `${tier}|${JSON.stringify(featureOptions)}`;
  if (!fxCache.has(key)) fxCache.set(key, await features({ videos: data.videos, phrases, tier, channels: data.channels, kb: KB }, featureOptions));
  return fxCache.get(key);
}
export async function scorerFor(tier, featureOptions = {}, combineOptions = {}) {
  const f = await fx(tier, featureOptions);
  const memo = new Map();
  return (video, phrase) => {
    const k = `${video.videoId}\u0000${phrase}`;
    if (!memo.has(k)) memo.set(k, combine(f.feat(video, phrase), tier, combineOptions));
    return memo.get(k);
  };
}

export function tasksOf(score, phrasings = [0, 1, 2]) {
  const tasks = [];
  for (const topic of data.topics) {
    const usable = data.videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const i of phrasings) tasks.push({ topic: topic.key, idx: i, phrase: topic.phrasings[i], scores: usable.map((v) => score(v, topic.phrasings[i])), labels });
  }
  return tasks;
}

function tauGrid(tasks) {
  const all = tasks.flatMap((t) => t.scores).sort((a, b) => a - b);
  return [...new Set(Array.from({ length: 200 }, (_, k) => all[Math.min(all.length - 1, Math.floor((0.5 + k * 0.0025) * all.length))]))];
}

/** mAP, best-global-threshold macroF1, mean cvMacroF1 over all 462 balanced topic splits, F1 at a fixed tau. */
export function summarize(tasks, fixedTau = null) {
  const taus = tauGrid(tasks);
  const keys = [...new Set(tasks.map((t) => t.topic))];
  const F = keys.map((k) => taus.map((tau) => mean(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau).f1))));
  let bi = 0, bv = -1;
  taus.forEach((_, j) => { const m = mean(F.map((row) => row[j])); if (m > bv) { bv = m; bi = j; } });
  const n = keys.length, half = Math.floor(n / 2), cv = [], cvTaus = [];
  for (let mask = 0; mask < 1 << n; mask++) {
    if (!(mask & 1)) continue;
    let c = 0; for (let b = 0; b < n; b++) if ((mask >> b) & 1) c++;
    if (c !== half) continue;
    const A = [], B = [];
    for (let b = 0; b < n; b++) ((mask >> b) & 1 ? A : B).push(b);
    const best = (S) => { let i = 0, v = -1; taus.forEach((_, j) => { const m = mean(S.map((s) => F[s][j])); if (m > v) { v = m; i = j; } }); return i; };
    const ja = best(A), jb = best(B);
    cv.push((mean(B.map((s) => F[s][ja])) + mean(A.map((s) => F[s][jb]))) / 2);
    cvTaus.push(taus[ja], taus[jb]);
  }
  const fixed = fixedTau === null ? NaN : mean(keys.map((k) => mean(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, fixedTau).f1))));
  return { mAP: mean(tasks.map((t) => t.ap ?? averagePrecision(t.scores, t.labels))), macroF1: bv, tau: taus[bi], cvAll: mean(cv), cvList: cv, cvTauMean: mean(cvTaus), fixedF1: fixed };
}

/** per-topic F1 at a fixed tau */
export function perTopicF1(tasks, tau) {
  const keys = [...new Set(tasks.map((t) => t.topic))];
  return Object.fromEntries(keys.map((k) => [k, mean(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau).f1))]));
}

export function personaEval(score, resolve, params, { personas = data.personas, phrasings = [0, 1, 2] } = {}) {
  const decide = (video, persona) => resolve({ allow: persona.allowPhrases.map((p) => score(video, p)), block: persona.blockPhrases.map((p) => score(video, p)) }, params);
  return evaluatePersonas(decide, { videos: data.videos, topics: data.topics, personas, phrasings });
}

export const resolveMargin = ({ allow, block }, { tau, margin = 0, tauBlockOnly = tau }) => {
  const a = allow.length ? Math.max(...allow) : null;
  const b = block.length ? Math.max(...block) : -Infinity;
  if (a === null) return !(b >= tauBlockOnly);
  return a >= tau && a - b > margin;
};

/** one printed row: scorer metrics (tuned + fixed tau) and persona metrics at fixed params */
export function row(name, score, { tau, margin = 0 } = {}) {
  const tasks = tasksOf(score);
  const s = summarize(tasks, tau);
  const p = personaEval(score, resolveMargin, { tau, margin });
  const halves = ['A', 'B'].map((h) => mean(p.perPersona.filter((x) => x.half === h).map((x) => x.accuracy)));
  return { name, ...s, acc: p.accuracy, shown: p.wronglyShown, hidden: p.wronglyHidden, accA: halves[0], accB: halves[1], tasks, persona: p };
}
export const HEADER = `${'variant'.padEnd(46)} tier              mAP  maxF1 @tau   cvAll | F1@fix |  acc  shown hidden |  accA  accB`;
export function printRow(r, tier) {
  console.log(`${r.name.padEnd(46).slice(0, 46)} ${tier.padEnd(16)} ${p1(r.mAP)} ${p1(r.macroF1)} ${r.tau.toFixed(2)}  ${p1(r.cvAll)} | ${p1(r.fixedF1, 6)} | ${p1(r.acc)} ${p1(r.shown)} ${p1(r.hidden, 6)} | ${p1(r.accA)} ${p1(r.accB)}`);
}
