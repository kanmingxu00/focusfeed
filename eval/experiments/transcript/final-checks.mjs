// Final rule: consistency across persona halves and topic halves, and paired bootstrap of its variants.
import { pct } from '../../lib/metrics.mjs';
import { bestTau, bootstrapDiff, evaluate, loadTable, macroF1At, tasksFor } from './table.mjs';

const table = await loadTable({ chars: 1800, chunk: 600, pool: 'centroid', minDistinct: 50 });
const watch = (x) => x.w;
const rule = (lo = 1, hi = 1, beta = 0.5, m = 2, tau = 2.8) => (x) => (x.t === null || x.w < tau - lo || x.w >= tau + hi ? x.w : x.w + beta * (x.t - m));
const variants = [['watch', watch], ['recommended (both sides, band 1)', rule()], ['above the threshold only', rule(0, 1)], ['always on', rule(Infinity, Infinity)]];
for (const [name, r] of variants) {
  const res = await evaluate(table, r);
  const half = (h) => { const rows = res.personas.perPersona.filter((p) => p.half === h); const m = (k) => rows.reduce((a, p) => a + p[k], 0) / rows.length; const hid = rows.filter((p) => p.shouldShow > 0); return `acc ${pct(m('accuracy'))} shown ${pct(m('wronglyShown'))} hidden ${pct(hid.reduce((a, p) => a + p.wronglyHidden, 0) / hid.length)}`; };
  // topic halves, as in cvMacroF1: threshold fitted on one half, F1 on the other
  const tasks = tasksFor(table, r);
  const keys = [...new Set(tasks.map((t) => t.topic))];
  const A = new Set(keys.filter((_, i) => i % 2 === 0));
  const tA = tasks.filter((t) => A.has(t.topic)), tB = tasks.filter((t) => !A.has(t.topic));
  console.log(`${name.padEnd(34)} personas A: ${half('A')} | personas B: ${half('B')} | topics: fit on A → B ${pct(macroF1At(tB, bestTau(tA).tau))}, fit on B → A ${pct(macroF1At(tA, bestTau(tB).tau))}`);
}
const show = (label, b) => console.log(`  ${label.padEnd(52)} mean ${(b.mean * 100).toFixed(1).padStart(5)} pts   90% interval [${(b.lo * 100).toFixed(1)}, ${(b.hi * 100).toFixed(1)}]   better in ${(b.pPositive * 100).toFixed(0)}% of resamples`);
console.log('paired bootstrap over videos, macroF1 at the best global threshold');
show('watch -> recommended', bootstrapDiff(table, watch, rule()));
show('watch -> above the threshold only', bootstrapDiff(table, watch, rule(0, 1)));
show('watch -> below the threshold only', bootstrapDiff(table, watch, rule(1, 0)));
show('watch -> always on', bootstrapDiff(table, watch, rule(Infinity, Infinity)));
show('watch -> plain max(w, t)', bootstrapDiff(table, watch, (x) => (x.t === null ? x.w : Math.max(x.w, x.t))));
show('above only -> recommended', bootstrapDiff(table, rule(0, 1), rule()));
show('recommended -> always on', bootstrapDiff(table, rule(), rule(Infinity, Infinity)));
