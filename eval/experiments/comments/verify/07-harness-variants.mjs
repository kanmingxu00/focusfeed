// Harness numbers (evaluateTier, same protocol as report()) for the variants quoted in my verdict.
import { evaluateTier } from '../../../lib/run.mjs';
import { data, prepare, rule, evidence, DEFAULTS, pc } from './kit.mjs';
const ctx = await prepare();
const variants = {
  'baseline watch': ctx.W,
  'best.mjs (6 constants)': rule(ctx),
  'simplified: no cap, no min-comments': rule(ctx, { cap: Infinity, minC: 1 }),
  'floor 3.75 (+7%)': rule(ctx, { floor: 3.75 }),
  'floor 3.0 (-14%)': rule(ctx, { floor: 3.0 }),
  'take 9 (-25%)': rule(ctx, { take: 9 }),
  'comments only: top-3 of 20': (v, p) => evidence(ctx, v, p, { take: 20, top: 3, minC: 1 }) ?? -5,
  'always 0.8*watch + 0.2*top-3 of 20': (v, p) => { const c = evidence(ctx, v, p, { take: 20, top: 3, minC: 1 }); return c === null ? ctx.W(v, p) : 0.8 * ctx.W(v, p) + 0.2 * c; },
};
for (const [name, score] of Object.entries(variants)) {
  const r = await evaluateTier(async () => score, 'watch+comments', data);
  const half = (h) => { const rows = r.personas.perPersona.filter((p) => p.half === h); return pc(rows.reduce((a, p) => a + p.accuracy, 0) / rows.length); };
  console.log(`${name.padEnd(38)} mAP ${pc(r.scorer.mAP)} macroF1 ${pc(r.scorer.macroF1)} cv ${pc(r.scorer.cvMacroF1)} oracle ${pc(r.scorer.oracleMacroF1)} tau ${r.scorer.tau.toFixed(2)} | acc ${pc(r.personas.accuracy)} shown ${pc(r.personas.wronglyShown)} hidden ${pc(r.personas.wronglyHidden)} | A ${half('A')} B ${half('B')}`);
}
