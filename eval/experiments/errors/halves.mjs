// Consistency check: persona metrics per persona half and persona-level error causes, baseline vs errors/best.
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { evaluateTier, loadSplit } from '../../lib/run.mjs';
import { makeScorer, makeScorerWith } from './best.mjs';
import { personaCauses } from './persona-causes.mjs';
const data = loadSplit('dev');
const m = (rows, f) => (rows.reduce((a, x) => a + f(x), 0) / rows.length * 100).toFixed(1);
for (const [name, make, tier] of [['baseline', makeBaselineScorer, 'card'], ['KB fallback', makeScorerWith({ channelPrior: false }), 'card'], ['best', makeScorer, 'card+channel'], ['baseline', makeBaselineScorer, 'watch'], ['KB fallback', makeScorerWith({ channelPrior: false }), 'watch'], ['best', makeScorer, 'watch+channel']]) {
  const r = await evaluateTier(make, tier, data);
  const out = ['A', 'B'].map((h) => { const rows = r.personas.perPersona.filter((p) => p.half === h); return `half ${h}: acc ${m(rows, (x) => x.accuracy)} shown ${m(rows, (x) => x.wronglyShown)} hidden ${m(rows.filter((x) => x.shouldShow > 0), (x) => x.wronglyHidden)}`; });
  console.log(`${name.padEnd(12)} ${tier.padEnd(14)} ${out.join(' | ')}`);
  await personaCauses(`   ${name}`, make, tier);
}
