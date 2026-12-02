// Weights fitted with cross-validation across topic halves (measurement script: uses labels to FIT, never inside best.mjs).
// Model: score = t + Σ_f β_f · (s_f − t) for the fields the video has   (missing field → contributes 0, never punished)
// Fitted as a class-balanced, L2-regularised logistic regression on [1, t, d_f...]; β_f = w_f / w_t.
import { evidenceFor, summarize, tasksFor, p1, data } from './evalx.mjs';
import { prf } from '../../lib/metrics.mjs';
import { max, avg } from './lib.mjs';

const tier = process.argv[2] ?? 'watch';
const B = await evidenceFor(tier);
const AGG = { comments: (xs) => avg([...xs].sort((a, b) => b - a).slice(0, 3)), channel: (xs) => avg([...xs].sort((a, b) => b - a).slice(0, 3)), transcript: max };
const fieldScore = (ev, f) => (ev[f]?.length ? (AGG[f] ?? max)(ev[f]) : null);

function features(ev, fields, mode) {
  const t = ev.title[0];
  const x = [1, t];
  for (const f of fields) {
    const s = fieldScore(ev, f);
    const d = s === null ? 0 : s - t;
    if (mode === 'two-sided') x.push(d);
    else if (mode === 'up') x.push(Math.max(0, d));
    else { x.push(Math.max(0, d)); x.push(Math.min(0, d)); }
  }
  return x;
}

function fitLogistic(X, y, { l2 = 1e-2, iters = 400 } = {}) {
  const n = X.length, k = X[0].length;
  const nPos = y.filter(Boolean).length, wPos = n / (2 * nPos), wNeg = n / (2 * (n - nPos));
  const w = new Array(k).fill(0); w[1] = 1;
  // Newton-Raphson (IRLS) — small k
  for (let it = 0; it < 30; it++) {
    const g = new Array(k).fill(0), H = Array.from({ length: k }, () => new Array(k).fill(0));
    for (let i = 0; i < n; i++) {
      let z = 0; for (let j = 0; j < k; j++) z += w[j] * X[i][j];
      const p = 1 / (1 + Math.exp(-z)), sw = y[i] ? wPos : wNeg;
      for (let j = 0; j < k; j++) { g[j] += sw * (p - (y[i] ? 1 : 0)) * X[i][j]; for (let l = 0; l < k; l++) H[j][l] += sw * p * (1 - p) * X[i][j] * X[i][l]; }
    }
    for (let j = 1; j < k; j++) { g[j] += l2 * n * w[j]; H[j][j] += l2 * n; }
    // solve H·dx = g (Gaussian elimination)
    const A = H.map((r, i) => [...r, g[i]]);
    for (let c = 0; c < k; c++) {
      let piv = c; for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
      [A[c], A[piv]] = [A[piv], A[c]];
      for (let r = 0; r < k; r++) if (r !== c) { const m = A[r][c] / A[c][c]; for (let q = c; q <= k; q++) A[r][q] -= m * A[c][q]; }
    }
    let step = 0;
    for (let j = 0; j < k; j++) { const dx = A[j][k] / A[j][j]; w[j] -= dx; step += Math.abs(dx); }
    if (step < 1e-8) break;
  }
  return w;
}

function rowsFor(topics, fields, mode) {
  const X = [], y = [];
  for (const topic of topics) for (const phrase of topic.phrasings) for (const v of data.videos) {
    const lab = v.labels?.[topic.key] ?? 'no'; if (lab === 'borderline') continue;
    X.push(features(B.evidence(v, phrase), fields, mode)); y.push(lab === 'yes');
  }
  return { X, y };
}
const scoreWith = (w, fields, mode) => (v, p) => { const x = features(B.evidence(v, p), fields, mode); let z = 0; for (let j = 1; j < x.length; j++) z += (w[j] / w[1]) * x[j]; return z; };
const fmtW = (w, fields, mode) => { const b = w.slice(2).map((x) => x / w[1]); const per = mode === 'both' ? 2 : 1; return fields.map((f, i) => `${f}:${b.slice(i * per, i * per + per).map((x) => x.toFixed(2)).join('/')}`).join(' '); };

const topics = data.topics;
const SPLITS = { 'first6/last6': [topics.slice(0, 6), topics.slice(6)], 'even/odd': [topics.filter((_, i) => i % 2 === 0), topics.filter((_, i) => i % 2 === 1)] };
const tauFor = (score, ts) => summarize(tasksFor(score, data.videos, ts)).tau;
const f1At = (score, ts, tau) => { const tasks = tasksFor(score, data.videos, ts); return avg(tasks.map((t) => prf(t.scores, t.labels, tau).f1)); };

console.log(`\n=== fitted weights, tier ${tier} ===`);
const SETS = (tier === 'watch'
  ? { comp: ['comp'], bare: ['desc', 'tags', 'chapters', 'hashtags'], prefixed: ['tdesc', 'ttags', 'tchapters', 'hashtags'], 'bare+comp': ['desc', 'tags', 'chapters', 'hashtags', 'comp'], 'bare+category': ['desc', 'tags', 'chapters', 'hashtags', 'category'] }
  : { 'bare+extras': ['desc', 'tags', 'chapters', 'hashtags', 'comments', 'channel', 'transcript'], 'comp+extras': ['comp', 'comments', 'channel', 'transcript'], extras: ['comments', 'channel', 'transcript'] });
for (const [setName, fields] of Object.entries(SETS)) for (const mode of ['two-sided', 'up', 'both']) {
  const all = fitLogistic(...Object.values(rowsFor(topics, fields, mode)));
  const sAll = summarize(tasksFor(scoreWith(all, fields, mode)));
  console.log(`\n[${setName} | ${mode}]  in-sample (optimistic): mAP ${p1(sAll.mAP)} macroF1 ${p1(sAll.macroF1)}   β: ${fmtW(all, fields, mode)}`);
  for (const [splitName, [A, Bh]] of Object.entries(SPLITS)) {
    const wA = fitLogistic(...Object.values(rowsFor(A, fields, mode))), wB = fitLogistic(...Object.values(rowsFor(Bh, fields, mode)));
    // clean nested: weights AND threshold from the training half only
    const sA = scoreWith(wA, fields, mode), sB = scoreWith(wB, fields, mode);
    const nested = (f1At(sA, Bh, tauFor(sA, A)) + f1At(sB, A, tauFor(sB, Bh))) / 2;
    const title = (v, p) => B.evidence(v, p).title[0];
    const nestedTitle = (f1At(title, Bh, tauFor(title, A)) + f1At(title, A, tauFor(title, Bh))) / 2;
    const base = (v, p) => { const ev = B.evidence(v, p); return Math.max(ev.title[0], ev.comp?.[0] ?? -Infinity); };
    const nestedBase = (f1At(base, Bh, tauFor(base, A)) + f1At(base, A, tauFor(base, Bh))) / 2;
    const apOther = (avg(tasksFor(sA, data.videos, Bh).map((t) => summarize([t]).mAP)) + avg(tasksFor(sB, data.videos, A).map((t) => summarize([t]).mAP))) / 2;
    console.log(`   ${splitName.padEnd(13)} held-out mAP ${p1(apOther)}  nested F1 ${p1(nested)} (title ${p1(nestedTitle)}, baseline ${p1(nestedBase)})  βA: ${fmtW(wA, fields, mode)} | βB: ${fmtW(wB, fields, mode)}`);
  }
}
