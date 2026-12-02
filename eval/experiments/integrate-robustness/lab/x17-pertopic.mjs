// Per-topic F1 at the fixed threshold for every tier, and the per-persona accuracy table.
import { prf } from '../../../lib/metrics.mjs';
import { makeScorerWith, PARAMS, resolve } from '../final.mjs';
import { data, KB, phrases, tasksOf, f1At, personas, p1, meanOf } from './kit.mjs';

const TIERS = ['card', 'card+channel', 'watch', 'watch+transcript'];
const S = {};
for (const tier of TIERS) { const raw = await makeScorerWith({})({ videos: data.videos, phrases, tier, channels: data.channels, kb: KB }); const m = new Map(); S[tier] = (v, p) => { const k = v.videoId + '\u0000' + p; if (!m.has(k)) m.set(k, raw(v, p)); return m.get(k); }; S[tier].raw = raw; }
console.log(`${'topic'.padEnd(20)} ${TIERS.map((t) => t.padEnd(30)).join('')}   (F1 at tau per phrasing, mean)`);
for (const topic of data.topics) {
  const cells = TIERS.map((tier) => { const ts = tasksOf(S[tier], { topics: [topic] }); return `${ts.map((t) => p1(prf(t.scores, t.labels, PARAMS.tau).f1)).join(' ')} =${p1(f1At(ts, PARAMS.tau))}`.padEnd(30); });
  console.log(`${topic.key.padEnd(20)} ${cells.join('')}`);
}
console.log(`\n${'persona'.padEnd(24)} ${TIERS.map((t) => t.padEnd(22)).join('')}  (accuracy / wrongly shown / wrongly hidden, mean of 3 phrasings)`);
const PR = Object.fromEntries(TIERS.map((t) => [t, personas(S[t], PARAMS, { resolver: resolve })]));
for (const p of data.personas) console.log(`${p.name.padEnd(24)} ${TIERS.map((t) => { const r = PR[t].by((x) => x.persona === p.name); return `${p1(r.acc)} ${p1(r.shown)} ${p1(r.hidden)}`.padEnd(22); }).join('')}`);
// transcript flips by correctness
const sc = S['watch+transcript'].raw;
let good = 0, bad = 0, goodUp = 0, badUp = 0;
for (const t of data.topics) for (const ph of t.phrasings) for (const v of data.videos) {
  const lab = v.labels?.[t.key] ?? 'no'; if (lab === 'borderline') continue;
  const e = sc.explain(v, ph);
  if (e.base >= PARAMS.tau && e.score < PARAMS.tau) (lab === 'yes' ? bad++ : good++);
  if (e.base < PARAMS.tau && e.score >= PARAMS.tau) (lab === 'yes' ? goodUp++ : badUp++);
}
console.log(`\ntranscript flips: demoted off-topic ${good}, demoted on-topic ${bad}; promoted on-topic ${goodUp}, promoted off-topic ${badUp}`);
const sc2 = S['card+channel'].raw; good = 0; bad = 0;
for (const t of data.topics) for (const ph of t.phrasings) for (const v of data.videos) { const lab = v.labels?.[t.key] ?? 'no'; if (lab === 'borderline') continue; const e = sc2.explain(v, ph); if (e.base < PARAMS.tau && e.score >= PARAMS.tau) (lab === 'yes' ? good++ : bad++); }
console.log(`channel flips: lifted on-topic ${good}, lifted off-topic ${bad}`);
console.log('\nexample labels:');
for (const [tier, id, ph] of [['card+channel', null, null]]) { let n = 0; for (const v of data.videos) { for (const p of ['system design', 'cooking']) { const e = S[tier].raw.explain(v, p); if (e.lifted && n < 2) { console.log('  ' + S[tier].raw.label(v, p)); n++; } } } }
{ let n = 0; for (const v of data.videos) for (const p of ['learn Mandarin', 'personal finance']) { const e = sc.explain(v, p); if (e.transcript !== undefined && n < 3) { console.log('  ' + sc.label(v, p)); n++; } } }
{ let n = 0; for (const v of data.videos) for (const p of ['mukbang']) { const e = S.watch.raw.explain(v, p); if (e.score >= PARAMS.tau && n < 2) { console.log('  ' + S.watch.raw.label(v, p)); n++; } } }
