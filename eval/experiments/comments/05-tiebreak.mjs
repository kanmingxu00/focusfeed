// Step 5: comments ALWAYS versus only as a TIE-BREAKER for close calls (|watch score − τ| ≤ δ),
// with the threshold known to the scorer, as it is in the product. Fix/break counts are against the
// watch baseline; each side uses its own cross-validated threshold.
// Run: node eval/experiments/comments/05-tiebreak.mjs
import { AGG, prepare, select } from './common.mjs';
import { data, fixBreak, pct } from './evalkit.mjs';
import { evaluateAt } from './taukit.mjs';

const { videos, topics, channels } = data;
const phrases = [...new Set(topics.flatMap((t) => t.phrasings))];
const ctx = await prepare({ videos, phrases, tier: 'watch+comments', channels });

const cmemo = new Map();
export function evidence(agg, sel = {}) {
  const tag = `${agg}|${JSON.stringify(sel)}`;
  return (v, p) => {
    const key = `${tag}|${v.videoId}|${p}`;
    if (!cmemo.has(key)) cmemo.set(key, AGG[agg](ctx, select(ctx.comments(v), sel), p));
    return cmemo.get(key);
  };
}
const bmemo = new Map();
const base = (v, p) => { const k = `${v.videoId}|${p}`; if (!bmemo.has(k)) bmemo.set(k, ctx.base(v, p)); return bmemo.get(k); };

/** mode: 'avg' (rescue and veto), 'rescue' (only raises), 'veto' (only lowers). delta = Infinity → always. */
export function fused({ C, mode, w = 0.5, m = 0, delta = Infinity }) {
  const inBand = (v, p, tau) => Math.abs(base(v, p) - tau) <= delta;
  const scoreAt = (v, p, tau) => {
    const s = base(v, p);
    if (!inBand(v, p, tau)) return s;
    const c = C(v, p);
    if (c === null) return s;
    if (mode === 'avg') return (1 - w) * s + w * c;
    if (mode === 'rescue') return Math.max(s, c - m);
    if (mode === 'veto') return Math.min(s, (1 - w) * s + w * c);
    throw new Error(mode);
  };
  return { scoreAt, fetched: inBand };
}

const baseAt = (v, p) => base(v, p);
const B = evaluateAt(baseAt);
const line = (name, r) => {
  const fb = r === B ? null : fixBreak(B.decisions, r.decisions);
  const pf = fb ? [...B.personas.errors].filter((e) => !r.personas.errors.has(e)).length : 0;
  const pb = fb ? [...r.personas.errors].filter((e) => !B.personas.errors.has(e)).length : 0;
  return `${name.padEnd(34)} ${pct(r.macroF1).padStart(6)} @${r.tau.toFixed(2)} ${pct(r.cvMacroF1).padStart(6)} (τ ${r.cvTaus.map((t) => t.toFixed(2)).join('/')}) | ${pct(r.personas.accuracy).padStart(6)} ${pct(r.personas.wronglyShown).padStart(6)} ${pct(r.personas.wronglyHidden).padStart(6)} | fetch ${pct(r.personas.fetchRate).padStart(6)}`
    + (fb ? ` | topic fix ${String(fb.fixed).padStart(3)} (FN ${fb.fixedFN} FP ${fb.fixedFP}) break ${String(fb.broken).padStart(3)} (TP ${fb.brokeTP} TN ${fb.brokeTN}) | persona fix ${pf} break ${pb}` : '');
};
console.log(`${'variant'.padEnd(34)} ${'macroF1 @τ'.padStart(12)} ${'cvF1'.padStart(6)} ${''.padEnd(15)} | ${'pAcc'.padStart(6)} ${'wShow'.padStart(6)} ${'wHide'.padStart(6)} |`);
console.log(line('baseline watch', B));

const only = process.argv[2];
const C = evidence('top3');
const configs = [];
for (const delta of [0.5, 1, 1.5, 2, Infinity]) {
  for (const w of [0.3, 0.5]) configs.push({ mode: 'avg', w, delta });
  for (const m of [0, 0.5, 1]) configs.push({ mode: 'rescue', m, delta });
  for (const w of [0.3, 0.5]) configs.push({ mode: 'veto', w, delta });
}
for (const c of configs) {
  const name = `top3 ${c.mode} ${c.mode === 'rescue' ? `m=${c.m}` : `w=${c.w}`} δ=${c.delta === Infinity ? '∞ (always)' : c.delta}`;
  if (only && !name.includes(only)) continue;
  const f = fused({ C, ...c });
  console.log(line(name, evaluateAt(f.scoreAt, { fetched: Number.isFinite(c.delta) ? f.fetched : () => true })));
}
