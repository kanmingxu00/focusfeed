// Per-phrasing AP: baseline vs errors/best, with where each phrasing gets its related terms from.
// Shows exactly which phrasings the KB fallback touches and whether it helped. (Labels for measurement only.)
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { evaluateTier, loadSplit } from '../../lib/run.mjs';
import { makeScorer } from './best.mjs';
const data = loadSplit('dev');
let captured;
const wrapped = async (ctx) => { captured = await makeScorer(ctx); return captured; };
for (const tier of process.argv.slice(2).length ? process.argv.slice(2) : ['card', 'watch']) {
  const a = await evaluateTier(makeBaselineScorer, tier, data), b = await evaluateTier(wrapped, tier, data);
  console.log(`\n${tier}: phrasing                     terms from              AP base → best     F1@global base → best`);
  const sum = { lexicon: [0, 0, 0], kb: [0, 0, 0], none: [0, 0, 0] };
  a.scorer.perTopic.forEach((row, i) => {
    const nb = b.scorer.perTopic[i];
    const source = captured.models.get(row.phrase).source;
    const g = source.startsWith('kb') ? 'kb' : source;
    sum[g][0]++; sum[g][1] += row.ap; sum[g][2] += nb.ap;
    console.log(`  ${row.phrase.padEnd(28)} ${source.padEnd(22)} ${(row.ap * 100).toFixed(1).padStart(5)} → ${(nb.ap * 100).toFixed(1).padStart(5)} ${source.startsWith('kb') ? ((nb.ap - row.ap) * 100).toFixed(1).padStart(6) : '      '}    ${(row.f1 * 100).toFixed(0).padStart(3)} → ${(nb.f1 * 100).toFixed(0).padStart(3)}`);
  });
  for (const [g, [n, x, y]] of Object.entries(sum)) if (n) console.log(`  mean AP, ${g.padEnd(8)} (${String(n).padStart(2)} phrasings): ${(x / n * 100).toFixed(1)} → ${(y / n * 100).toFixed(1)}`);
}
