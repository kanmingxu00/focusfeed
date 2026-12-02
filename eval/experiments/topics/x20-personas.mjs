// Diagnostic: per-persona accuracy (by phrasing index) for the baseline, exact-only and the recommended scorer.
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { makeScorerWith as best } from './best.mjs';
import { runVariant } from './lab.mjs';
const runs = [['baseline', makeBaselineScorer], ['exact only', best({ params: { cutoff: 2 } })], ['recommended', best()]];
for (const tier of ['card', 'watch']) {
  const cols = [];
  for (const [name, mk] of runs) { const [row] = await runVariant(name, null, { makeScorer: mk, tiers: [tier] }); cols.push(row.result.personas.perPersona); }
  console.log(`\n${tier}: persona (phrasing) | ${runs.map((r) => r[0]).join(' | ')}`);
  cols[0].forEach((p, i) => {
    const vals = cols.map((c) => c[i].accuracy);
    const flag = Math.abs(vals[2] - vals[1]) >= 0.015 ? '  <<' : '';
    console.log(`  ${`${p.persona} (${p.phrasing})`.padEnd(28)} ${vals.map((v) => (100 * v).toFixed(1).padStart(6)).join(' ')}   allow=[${p.allow.join(', ')}] block=[${p.block.join(', ')}]${flag}`);
  });
}
