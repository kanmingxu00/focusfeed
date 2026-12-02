// Summary numbers for NOTES.md: per-phrasing cross-validated F1, and what every dev phrase resolves to (known and unknown).
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { loadKB } from '../../lib/run.mjs';
import { buildTopicIndex, makeScorerWith as best, resolveTopic } from './best.mjs';
import { devData, runVariant } from './lab.mjs';
import { embedAll } from '../../lib/embed.mjs';
const p = (x) => `${(100 * x).toFixed(1)}`;
for (const [name, mk] of [['baseline', makeBaselineScorer], ['name only', best({ params: { cutoff: 2, terms: 0 } })], ['recommended', best()], ['recommended, all unknown', best({ unknown: () => true })]]) {
  for (const row of await runVariant(name, null, { makeScorer: mk })) console.log(`${name.padEnd(26)} ${row.tier.padEnd(5)} cvMacroF1 by phrasing ${row.perIndex.map((x) => p(x.cvMacroF1)).join(' / ')}   mAP ${row.perIndex.map((x) => p(x.mAP)).join(' / ')}   F1@global tau ${row.perIndex.map((x) => p(x.f1AtGlobalTau)).join(' / ')}`);
}
const data = devData();
const phrases = data.topics.flatMap((t) => t.phrasings);
await embedAll(phrases);
const index = await buildTopicIndex(loadKB());
console.log('\nphrase → entry (known) → entry when that one is absent (unknown)');
for (const ph of phrases) {
  const a = resolveTopic(ph, index);
  const b = a ? resolveTopic(ph, index, { absent: new Set([a.entry.id]) }) : null;
  const f = (m) => (m ? `${m.entry.name} (${m.how}${m.how === 'nearest' ? ` ${m.similarity.toFixed(2)}` : ''})` : '—');
  console.log(`  ${ph.padEnd(28)} ${f(a).padEnd(36)} ${f(b)}`);
}
