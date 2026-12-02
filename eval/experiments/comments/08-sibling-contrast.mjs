// Step 8: the rescue rule's wrong rescues are sibling topics (a Spanish lesson rescued into "learn Mandarin").
// Does a contrast against the topic's nearest knowledge-base neighbours remove them without losing the fixes?
//   competitors(T) = the K knowledge-base topics most similar to T, skipping those with name/alias cosine ≥ SELF
//                    (the same topic, or a parent/child too close to tell apart)
//   rescue only if  C_T ≥ max_j C_j − κ   (C = mean of the 3 best comment scores, same calibration for T and j)
// A refused rescue falls back to the watch decision, so the contrast can only move results toward the baseline.
// Run: node eval/experiments/comments/08-sibling-contrast.mjs
import { REFERENCE_CORPUS } from '../../../src/engine/reference-corpus.ts';
import { calibratedAnchors, scoreAgainst } from '../../lib/baseline.mjs';
import { E, dot, embedAll } from '../../lib/embed.mjs';
import { prf } from '../../lib/metrics.mjs';
import { loadKB } from '../../lib/run.mjs';
import { AGG, prepare, select } from './common.mjs';
import { data, pct } from './evalkit.mjs';
import { tasksFor } from './taukit.mjs';

const { videos, topics, channels } = data;
const phrases = [...new Set(topics.flatMap((t) => t.phrasings))];
const ctx = await prepare({ videos, phrases, tier: 'watch+comments', channels });
const kb = loadKB();
await embedAll(kb.flatMap((e) => [e.name, ...e.aliases]));
const reference = REFERENCE_CORPUS.map((t) => E(t));

function competitors(phrase, { K = 8, SELF = 0.75 }) {
  return kb.map((e) => ({ e, sim: Math.max(...[e.name, ...e.aliases].map((x) => dot(E(phrase), E(x)))) }))
    .filter((r) => r.sim < SELF).sort((a, b) => b.sim - a.sim).slice(0, K)
    .map((r) => ({ name: r.e.name, model: calibratedAnchors([{ text: r.e.name, kind: 'name' }], reference) }));
}
const compMemo = new Map();
const top3 = (v, p) => AGG.top3(ctx, select(ctx.comments(v)), p);
function rivalEvidence(v, p, opts) {
  const key = `${JSON.stringify(opts)}|${p}`;
  if (!compMemo.has(key)) compMemo.set(key, competitors(p, opts));
  let best = { c: -Infinity, name: null };
  for (const comp of compMemo.get(key)) {
    const s = ctx.comments(v).map((c) => scoreAgainst(E(c.text), comp.model)).sort((a, b) => b - a).slice(0, 3);
    const c = s.reduce((a, b) => a + b, 0) / s.length;
    if (c > best.c) best = { c, name: comp.name };
  }
  return best;
}

const tasks = tasksFor();
const meanOf = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
function tally(decide, tau, log) {
  let fix = 0, brk = 0; const pf = new Set(), pb = new Set();
  const f1 = meanOf(tasks.map((t) => prf(t.usable.map((v, i) => {
    const s = ctx.base(v, t.phrase), shown0 = s >= tau, shown1 = decide(v, t.phrase, s, tau, log ? (m) => log(`${t.labels[i] ? 'lost FIX ' : 'avoided BREAK'} [${t.phrase}] ${m} :: ${v.title.slice(0, 60)}`) : null);
    if (shown0 !== shown1) { if (shown1 === t.labels[i]) { fix++; pf.add(v.videoId + t.topic); } else { brk++; pb.add(v.videoId + t.topic); } }
    return shown1 ? 1 : 0;
  }), t.labels, 0.5).f1));
  return `${pct(f1).padStart(6)}  ${String(fix).padStart(3)}/${String(brk).padEnd(3)} (${pf.size}/${pb.size})`.padEnd(30);
}
const DELTA = 1.5, FLOOR = 3.5;
const rescue = (contrast) => (v, p, s, tau, log) => {
  if (s >= tau) return true;
  if (tau - s > DELTA) return false;
  const c = top3(v, p);
  if (c === null || c < Math.max(tau, FLOOR)) return false;
  if (!contrast) return true;
  const rival = rivalEvidence(v, p, { K: contrast.K, SELF: contrast.SELF });
  const ok = c >= rival.c - contrast.kappa;
  if (!ok && log) log(`topic ${c.toFixed(2)} < rival "${rival.name}" ${rival.c.toFixed(2)}`);
  return ok;
};
const TAUS = [2.5, 3.0, 3.5];
console.log(''.padEnd(40) + TAUS.map((t) => `τ=${t}: F1  fix/break (pairs)`.padEnd(30)).join(''));
console.log('baseline watch'.padEnd(40) + TAUS.map((t) => tally((v, p, s, tau) => s >= tau, t)).join(''));
console.log('rescue, no contrast'.padEnd(40) + TAUS.map((t) => tally(rescue(null), t)).join(''));
for (const SELF of [0.75, 0.85]) for (const K of [8]) for (const kappa of [0, 0.5, 1]) {
  console.log(`rescue + contrast K=${K} self≥${SELF} κ=${kappa}`.padEnd(40) + TAUS.map((t) => tally(rescue({ K, SELF, kappa }), t)).join(''));
}
if (process.argv.includes('--log')) tally(rescue({ K: 8, SELF: 0.75, kappa: 0.5 }), 3.0, console.log);
