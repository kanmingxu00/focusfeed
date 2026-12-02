// The report says the fused score is "purely lazy": comments are fetched only when 2.0 <= S_watch < tau. The harness persona
// numbers, however, use the fused score for EVERY pair (also when S_watch >= tau, where it changes whitelist-vs-blacklist ties).
// Measure the persona metrics of the rule exactly as the product would run it (lazy), and the real fetch rate of each.
import { evaluatePersonas, evaluateScorer } from '../../../lib/metrics.mjs';
import { defaultGrid } from '../../../lib/run.mjs';
import { data, prepare, rule, resolve, pc } from './kit.mjs';
const ctx = await prepare();
const fused = rule(ctx);
const { videos, topics, personas } = data;
const mk = (mode) => (params) => (video, persona) => {
  const s = (p, t) => { const w = ctx.W(video, p); if (mode === 'base') return w; if (mode === 'fused') return fused(video, p); return w >= 2 && w < t ? fused(video, p) : w; };
  return resolve({ allow: persona.allowPhrases.map((p) => s(p, params.tau)), block: persona.blockPhrases.map((p) => s(p, params.tauBlock ?? params.tau)) }, params);
};
const run = (mode, subset, params) => evaluatePersonas(mk(mode)(params), { videos, topics, personas: subset });
console.log('fixed strictness (tauBlock = tau, margin 0): accuracy / wrongly shown / wrongly hidden');
for (const tau of [1.5, 2.0, 2.5, 3.0, 3.5]) console.log(`  tau ${tau}: ` + ['base', 'lazy', 'fused'].map((m) => { const r = run(m, personas, { tau }); return `${m} ${pc(r.accuracy)} / ${pc(r.wronglyShown)} / ${pc(r.wronglyHidden)}`; }).join('   '));
console.log('\nharness protocol (params tuned on the other persona half; grid centred on each scorer\'s own best tau)');
const tauOf = { base: evaluateScorer(ctx.W, { videos, topics }).tau, fused: evaluateScorer(fused, { videos, topics }).tau }; tauOf.lazy = tauOf.fused;
for (const m of ['base', 'lazy', 'fused']) {
  const grid = defaultGrid(tauOf[m]);
  const folds = ['A', 'B'].map((h) => {
    const train = personas.filter((p) => p.half !== h), test = personas.filter((p) => p.half === h);
    const params = grid.map((params) => ({ params, a: run(m, train, params).accuracy })).sort((a, b) => b.a - a.a)[0].params;
    return { h, params, r: run(m, test, params) };
  });
  const avg = (f) => (f(folds[0].r) + f(folds[1].r)) / 2;
  console.log(`  ${m.padEnd(6)} acc ${pc(avg((r) => r.accuracy))} shown ${pc(avg((r) => r.wronglyShown))} hidden ${pc(avg((r) => r.wronglyHidden))}   A: ${pc(folds[0].r.accuracy)} B: ${pc(folds[1].r.accuracy)}  params ${folds.map((f) => `${f.h}:tau ${f.params.tau.toFixed(2)} blk ${f.params.tauBlock.toFixed(2)} m ${f.params.margin}`).join(' ; ')}`);
}
// same grid for everyone (remove the grid-centre advantage): slider grid 2.0..3.5 step 0.25
console.log('\nsame absolute grid for all (tau 2.0..3.5 step 0.25; tauBlock = tau + {0,0.5,1}; margin {0,0.5,1,2,inf})');
const grid2 = []; for (let tau = 2; tau <= 3.5001; tau += 0.25) for (const margin of [0, 0.5, 1, 2, 1e9]) for (const db of [0, 0.5, 1]) grid2.push({ tau, tauBlock: tau + db, margin });
for (const m of ['base', 'lazy', 'fused']) {
  const folds = ['A', 'B'].map((h) => { const train = personas.filter((p) => p.half !== h), test = personas.filter((p) => p.half === h); const params = grid2.map((params) => ({ params, a: run(m, train, params).accuracy })).sort((a, b) => b.a - a.a)[0].params; return { h, params, r: run(m, test, params) }; });
  const avg = (f) => (f(folds[0].r) + f(folds[1].r)) / 2;
  console.log(`  ${m.padEnd(6)} acc ${pc(avg((r) => r.accuracy))} shown ${pc(avg((r) => r.wronglyShown))} hidden ${pc(avg((r) => r.wronglyHidden))}   A: ${pc(folds[0].r.accuracy)} B: ${pc(folds[1].r.accuracy)}  params ${folds.map((f) => `${f.h}:tau ${f.params.tau.toFixed(2)} blk ${f.params.tauBlock.toFixed(2)} m ${f.params.margin}`).join(' ; ')}`);
}
console.log('\nwatch pages that need the comment request (share of persona x video pairs, all 48 persona variants)');
import { withPhrasings } from '../../../lib/personas.mjs';
const pv = withPhrasings(personas, topics);
for (const tau of [2.5, 3.0, 3.5]) {
  let n = 0, lazy = 0, always = 0;
  for (const persona of pv) for (const v of videos) { n++; const ws = [...persona.allowPhrases, ...persona.blockPhrases].map((p) => ctx.W(v, p)); if (ws.some((w) => w >= 2 && w < tau)) lazy++; if (ws.some((w) => w >= 2)) always++; }
  console.log(`  tau ${tau}: lazy ${pc(lazy / n)}%   fused-everywhere (what the harness measured) ${pc(always / n)}%`);
}
