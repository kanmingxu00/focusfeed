// Lab 20: blacklist margin on the final scores (sum of wrong persona decisions over card, card+channel, watch, watch+transcript),
// and the useful / false vetoes of the comparative rule among videos that pass the allow threshold.
import { makeScorer, PARAMS, resolve } from './final.mjs';
import { ctxFor, devData, expected, memoize, personasAt, withPhrasings } from './evalkit.mjs';
const data = devData();
const scores = {};
for (const tier of ['card', 'card+channel', 'watch', 'watch+transcript']) scores[tier] = memoize(await makeScorer(ctxFor(tier)));
console.log('margin   wrong persona decisions per tier (card, card+channel, watch, watch+transcript)   sum');
for (const margin of [0, 0.05, 0.1, 0.15, 0.25, 0.5]) { const e = Object.values(scores).map((s) => personasAt(s, resolve, { ...PARAMS, margin }).errors); console.log(`${String(margin).padEnd(8)} ${e.join(', ').padEnd(30)} ${e.reduce((a, b) => a + b, 0)}`); }
console.log('\nvetoes (allow score ≥ tau, hidden because of a block topic): useful = should be hidden, false = should be shown');
const personas = withPhrasings(data.personas.filter((p) => p.allow.length && p.block.length), data.topics);
for (const [tier, s] of Object.entries(scores)) for (const [name, rule] of [['a > b (final)', (a, b) => b >= a], ['absolute veto b ≥ tau', (a, b) => b >= PARAMS.tau]]) {
  let useful = 0, wrong = 0;
  for (const p of personas) for (const v of data.videos) {
    const a = Math.max(...p.allowPhrases.map((x) => s(v, x))), b = Math.max(...p.blockPhrases.map((x) => s(v, x)));
    if (a < PARAMS.tau || !rule(a, b)) continue;
    const want = expected(v, p);
    if (want === 'hide') useful++; else if (want === 'show') wrong++;
  }
  console.log(`  ${tier.padEnd(18)} ${name.padEnd(24)} useful ${String(useful).padStart(3)}  false ${String(wrong).padStart(3)}`);
}
