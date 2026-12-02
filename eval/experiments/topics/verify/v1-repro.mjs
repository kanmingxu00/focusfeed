// 1. Does my from-the-prose re-implementation give the same scores as their best.mjs?  2. How does each dev phrase resolve?
// 3. Headline rows with all-split cross-validation and per-topic deltas against the baseline.
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { E, dot } from '../../../lib/embed.mjs';
import { loadKB } from '../../../lib/run.mjs';
import { makeScorer as theirs } from '../best.mjs';
import { HEADER, dev, kbIndex, makeScorerV, mean, measure, perTopicAP, resolvePhrase } from './vlib.mjs';

const data = dev();
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const kb = loadKB();

// 1. score equality
for (const tier of ['card', 'watch']) {
  const a = await theirs({ videos: data.videos, phrases, tier, channels: data.channels, kb });
  const b = await makeScorerV()({ videos: data.videos, phrases, tier, channels: data.channels, kb });
  let maxDiff = 0;
  for (const v of data.videos) for (const p of phrases) maxDiff = Math.max(maxDiff, Math.abs(a(v, p) - b(v, p)));
  console.log(`${tier}: max |their score − my re-implementation| over ${data.videos.length * phrases.length} pairs = ${maxDiff.toExponential(2)}`);
}

// 2. resolution table
const index = await kbIndex(kb);
console.log('\nphrase → entry (how, similarity) | runner-up | when that entry is removed');
let exact = 0, near = 0, none = 0;
for (const t of data.topics) for (const p of t.phrasings) {
  const m = resolvePhrase(p, index, { cutoff: 0 });
  const accepted = m.how === 'exact' || m.sim >= 0.58;
  if (m.how === 'exact') exact++; else if (accepted) near++; else none++;
  const m2 = resolvePhrase(p, index, { cutoff: 0, absent: new Set([m.entry.id]) });
  const nTerms = m.entry.terms.length;
  console.log(`  ${t.key.padEnd(18)} ${p.padEnd(28)} → ${m.entry.name.padEnd(26)} ${m.how.padEnd(7)} ${m.sim.toFixed(2)}${accepted ? ' ' : '✗'} terms ${String(nTerms).padStart(2)} | next ${(m.runnerUp ? `${m.runnerUp.entry.name} ${m.runnerUp.sim.toFixed(2)}` : '(exact)').padEnd(34)} | removed → ${m2.entry.name} ${m2.sim.toFixed(2)}${m2.how === 'exact' ? ' (exact!)' : ''}`);
}
console.log(`  exact ${exact}, nearest accepted ${near}, none ${none}`);

// 3. headline
console.log(`\n${HEADER}`);
const rows = {};
for (const tier of ['card', 'watch']) {
  rows[`b${tier}`] = await measure('baseline (42-entry lexicon)', makeBaselineScorer, tier);
  rows[`n${tier}`] = await measure('name only', makeScorerV({ nameOnly: () => true }), tier);
  rows[`r${tier}`] = await measure('recommended (my re-implementation)', makeScorerV(), tier);
}
for (const tier of ['card', 'watch']) {
  const b = rows[`b${tier}`], r = rows[`r${tier}`], n = rows[`n${tier}`];
  const d = r.cvAll.map((x, i) => x - b.cvAll[i]);
  const dn = r.cvAll.map((x, i) => x - n.cvAll[i]);
  const sd = (xs) => Math.sqrt(mean(xs.map((x) => (x - mean(xs)) ** 2)));
  console.log(`\n${tier}: cvMacroF1 over all 462 topic splits: baseline ${(100 * mean(b.cvAll)).toFixed(1)} ± ${(100 * sd(b.cvAll)).toFixed(1)}, name-only ${(100 * mean(n.cvAll)).toFixed(1)} ± ${(100 * sd(n.cvAll)).toFixed(1)}, recommended ${(100 * mean(r.cvAll)).toFixed(1)} ± ${(100 * sd(r.cvAll)).toFixed(1)}`);
  console.log(`   recommended − baseline: mean ${(100 * mean(d)).toFixed(1)}, wins ${(100 * mean(d.map((x) => (x > 0 ? 1 : 0)))).toFixed(0)}% of splits;  recommended − name-only: mean ${(100 * mean(dn)).toFixed(1)}, wins ${(100 * mean(dn.map((x) => (x > 0 ? 1 : 0)))).toFixed(0)}%`);
  const tb = perTopicAP(b), tr = perTopicAP(r), tn = perTopicAP(n);
  console.log('   topic               AP base / name / rec  (rec−base)      F1@own-global-tau base / name / rec');
  for (const [k, v] of tb) console.log(`   ${k.padEnd(18)} ${(100 * v.ap).toFixed(1).padStart(5)} / ${(100 * tn.get(k).ap).toFixed(1).padStart(5)} / ${(100 * tr.get(k).ap).toFixed(1).padStart(5)}  (${((tr.get(k).ap - v.ap) * 100).toFixed(1).padStart(5)})      ${(100 * v.f1).toFixed(1).padStart(5)} / ${(100 * tn.get(k).f1).toFixed(1).padStart(5)} / ${(100 * tr.get(k).f1).toFixed(1).padStart(5)}`);
  const noMuk = [...tb.keys()].filter((k) => k !== 'mukbang');
  console.log(`   mAP without mukbang: baseline ${(100 * mean(noMuk.map((k) => tb.get(k).ap))).toFixed(1)}, name-only ${(100 * mean(noMuk.map((k) => tn.get(k).ap))).toFixed(1)}, recommended ${(100 * mean(noMuk.map((k) => tr.get(k).ap))).toFixed(1)}`);
}
