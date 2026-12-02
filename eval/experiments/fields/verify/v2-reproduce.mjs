// Independent re-implementation: does it give the report's numbers? Then per phrasing, per persona half, LOTO, repeated CV.
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { build, recipe, REC, data, tasksOf, bestTau, f1At, repeatedCv, loto, personaCv, summary, p1 } from './vlib.mjs';

const W = await build('watch');
const C = await build('card');
const variants = {
  'card (tier card)': recipe(C, []),
  'baseline watch (card + base2)': recipe(W, ['base2']),
  'REC h=0.5': recipe(W, REC, 0.5),
  'REC h=0': recipe(W, REC, 0),
  '3 texts no cat h=0.5': recipe(W, ['tags40', 'desc600'], 0.5),
  '3 texts no cat h=0': recipe(W, ['tags40', 'desc600'], 0),
};
// sanity: my baseline equals the harness baseline
const hb = await makeBaselineScorer({ videos: data.videos, phrases: W.phrases, tier: 'watch', channels: data.channels });
let maxDiff = 0; for (const v of data.videos) for (const p of W.phrases) maxDiff = Math.max(maxDiff, Math.abs(hb(v, p) - variants['baseline watch (card + base2)'](v, p)));
console.log('max |harness baseline − my baseline| =', maxDiff.toExponential(2));

console.log('\nvariant                          mAP   mF1   cvF1  tau  | ph0 cv  ph1 cv  ph2 cv | ph0 mF1 ph1 mF1 ph2 mF1 | rcv mean  | accA  accB  hidA  hidB  shA  shB');
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const store = {};
for (const [name, sc] of Object.entries(variants)) {
  const r = summary(sc);
  const ph = [0, 1, 2].map((i) => summary(sc, [i]));
  const tasks = tasksOf(sc);
  const rcv = repeatedCv(tasks);
  const pc = personaCv(sc);
  store[name] = { tasks, rcv, r };
  console.log(`${name.padEnd(32)} ${p1(r.mAP)} ${p1(r.macroF1)} ${p1(r.cvMacroF1)} ${r.tau.toFixed(2)} | ${ph.map((x) => p1(x.cvMacroF1)).join('   ')} | ${ph.map((x) => p1(x.macroF1)).join('   ')} | ${p1(mean(rcv))}     | ${p1(pc.A.accuracy)} ${p1(pc.B.accuracy)} ${p1(pc.A.wronglyHidden)} ${p1(pc.B.wronglyHidden)} ${p1(pc.A.wronglyShown)} ${p1(pc.B.wronglyShown)}`);
}
const base = store['baseline watch (card + base2)'];
console.log('\nrepeated 6/6 topic-split CV (200 splits), paired vs baseline: mean Δ, share of splits where variant wins');
for (const [name, s] of Object.entries(store)) { const d = s.rcv.map((x, i) => x - base.rcv[i]); console.log(`  ${name.padEnd(32)} Δ ${p1(mean(d))}  wins ${(d.filter((x) => x > 0).length / d.length * 100).toFixed(0)}%`); }

console.log('\nleave-one-topic-out F1 (threshold from the other 11 topics)');
const keys = data.topics.map((t) => t.key);
console.log(' '.repeat(34) + keys.map((k) => k.slice(0, 7).padStart(8)).join('') + '    mean');
for (const [name, s] of Object.entries(store)) { const m = loto(s.tasks); console.log(`  ${name.padEnd(32)}${keys.map((k) => p1(m.get(k)).padStart(8)).join('')}   ${p1(mean([...m.values()]))}`); }

console.log('\nper-topic AP');
for (const [name, s] of Object.entries(store)) { console.log(`  ${name.padEnd(32)}${keys.map((k) => p1(mean(s.tasks.filter((t) => t.topic === k).map((t) => t.ap))).padStart(8)).join('')}`); }

// one threshold for both tiers: pick tau on card tasks ∪ watch tasks
console.log('\nsingle threshold shared by feed cards and watch pages (joint best tau over card tasks + watch tasks)');
const cardTasks = store['card (tier card)'].tasks;
for (const name of Object.keys(variants).slice(1)) {
  const wt = store[name].tasks; const joint = bestTau([...cardTasks, ...wt]);
  console.log(`  ${name.padEnd(32)} joint tau ${joint.tau.toFixed(2)}  card F1 ${p1(f1At(cardTasks, joint.tau))}  watch F1 ${p1(f1At(wt, joint.tau))}  | watch F1 at the card's own tau (${store['card (tier card)'].r.tau.toFixed(2)}): ${p1(f1At(wt, store['card (tier card)'].r.tau))}`);
}
