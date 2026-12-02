// Real failure cases and persona-half consistency for the recommended rule vs the baseline.
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { evaluateTier } from '../../lib/run.mjs';
import { pct } from '../../lib/metrics.mjs';
import { data } from './evalx.mjs';
import { makeScorer, explain } from './best.mjs';

const m = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
for (const tier of ['watch', 'watch+all']) {
  const base = await evaluateTier(makeBaselineScorer, tier, data);
  const mine = await evaluateTier(makeScorer, tier, data);
  console.log(`\n=== ${tier} ===`);
  for (const [name, r] of [['baseline', base], ['votes', mine]]) {
    const half = (h) => r.personas.perPersona.filter((p) => p.half === h);
    console.log(`${name.padEnd(9)} persona accuracy half A ${pct(m(half('A').map((p) => p.accuracy)))}  half B ${pct(m(half('B').map((p) => p.accuracy)))}   wrongly hidden A ${pct(m(half('A').filter((p) => p.shouldShow).map((p) => p.wronglyHidden)))} B ${pct(m(half('B').filter((p) => p.shouldShow).map((p) => p.wronglyHidden)))}   wrongly shown A ${pct(m(half('A').map((p) => p.wronglyShown)))} B ${pct(m(half('B').map((p) => p.wronglyShown)))}   tau ${r.scorer.tau.toFixed(2)}`);
  }
  if (process.argv.includes('--quiet')) continue;
  const tb = base.scorer.tau, tm = mine.scorer.tau;
  const rows = { 'fixed by votes (baseline wrong, votes right)': [], 'broken by votes (baseline right, votes wrong)': [], 'still wrongly hidden': [], 'still wrongly shown': [] };
  for (const topic of data.topics) for (const v of data.videos) {
    const lab = v.labels?.[topic.key] ?? 'no'; if (lab === 'borderline') continue;
    const p = topic.phrasings[0], want = lab === 'yes';
    const b = base.score(v, p) >= tb, f = mine.score(v, p) >= tm;
    const line = `[${p}] ${want ? 'ON ' : 'OFF'} "${v.title.slice(0, 70)}" — ${v.channel} | baseline ${(base.score(v, p) - tb).toFixed(2)} vs tau, votes ${(mine.score(v, p) - tm).toFixed(2)} vs tau: ${explain(v, p)}`;
    if (b !== want && f === want) rows['fixed by votes (baseline wrong, votes right)'].push(line);
    else if (b === want && f !== want) rows['broken by votes (baseline right, votes wrong)'].push(line);
    else if (b !== want && want) rows['still wrongly hidden'].push(line);
    else if (b !== want) rows['still wrongly shown'].push(line);
  }
  for (const [k, xs] of Object.entries(rows)) { console.log(`\n-- ${k}: ${xs.length}`); xs.slice(0, 14).forEach((x) => console.log('   ' + x)); }
}
