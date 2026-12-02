// Blocklist-only mode: which threshold? Sweeps dOnly (block threshold = tau + dOnly) on the two blocklist-only
// personas (x 3 phrasings) and, for more evidence, on every single dev topic used as a one-topic blocklist.
// Usage: node eval/experiments/blacklist/blockonly.mjs [baseline|kb]
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { scoreTier, runPersonas, kindOf, cv, p1 } from './common.mjs';
import { veto, gridFor } from './rules.mjs';

const which = process.argv[2] ?? 'baseline';
const makeScorer = which === 'baseline' ? makeBaselineScorer : (await import('./scorer.mjs')).makeScorer;
const D = [-2, -1.75, -1.5, -1.25, -1, -0.75, -0.5, -0.25, 0, 0.25, 0.5];

for (const tier of ['card', 'watch']) {
  const T = await scoreTier(makeScorer, tier);
  const tau = T.scorer.tau;
  const only = T.personas.filter((p) => kindOf(p) === 'blockOnly');
  // every dev topic as a single-topic blocklist (half assigned as in metrics.mjs: alternating topics)
  const single = T.topics.map((t, i) => ({ name: `block ${t.key}`, half: i % 2 ? 'B' : 'A', allow: [], block: [t.key] }));
  console.log(`\n##### ${which} / ${tier} tau=${tau.toFixed(2)} — blocklist-only: hide iff best block score >= tau + dOnly`);
  console.log('  dOnly   | 2 personas: acc   missed-block  over-hidden  balErr | 12 single-topic blocklists: acc  missed  over-hidden  balErr');
  for (const d of D) {
    const a = runPersonas(T, veto, { tau, dOnly: d }, only), b = runPersonas(T, veto, { tau, dOnly: d }, single);
    console.log(`  ${String(d).padStart(5)}   |             ${p1(a.accuracy)}  ${p1(a.wronglyShown).padStart(10)}  ${p1(a.wronglyHidden).padStart(11)}  ${p1((a.wronglyShown + a.wronglyHidden) / 2).padStart(6)} |                            ${p1(b.accuracy)}  ${p1(b.wronglyShown).padStart(6)}  ${p1(b.wronglyHidden).padStart(11)}  ${p1((b.wronglyShown + b.wronglyHidden) / 2).padStart(6)}`);
  }
  for (const [label, personas] of [['2 personas', only], ['12 single-topic', single]]) for (const objective of ['accuracy', 'balanced']) {
    const TT = { ...T, personas };
    const r = cv(TT, veto, D.map((d) => ({ tau, dOnly: d })), { objective });
    console.log(`  CV (${label}, tuned for ${objective}): acc ${p1(r.accuracy)} missed ${p1(r.wronglyShown)} over-hidden ${p1(r.wronglyHidden)} | dOnly chosen: ${r.folds.map((f) => f.params.dOnly).join(' ; ')}`);
  }
  // per topic at a few thresholds: missed / over-hidden
  console.log('  per single-topic blocklist (avg of 3 phrasings): missed% / over-hidden% at dOnly = 0, -0.5, -1');
  for (const s of single) {
    const cells = [0, -0.5, -1].map((d) => { const r = runPersonas(T, veto, { tau, dOnly: d }, [s]); return `${p1(r.wronglyShown).padStart(5)}/${p1(r.wronglyHidden).padStart(4)}`; });
    console.log(`    ${s.name.padEnd(24)} ${cells.join('   ')}`);
  }
}
