// Mixed regimes: half of the topics unknown. Which term calibration keeps ONE fixed threshold good everywhere?
import { data, mean, p1, scorerFor, summarize, tasksOf } from './kit.mjs';
import { prf } from '../../../lib/metrics.mjs';
const taus = [3.0, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8];
const f1At = (tasks, tau) => { const keys = [...new Set(tasks.map((t) => t.topic))]; return mean(keys.map((k) => mean(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau).f1)))); };
const half = (k) => data.topics.filter((_, i) => i % 2 === k).flatMap((t) => t.phrasings);
const REGIMES = [['known', false], ['halfA unk', half(0)], ['halfB unk', half(1)], ['all unk', true]];
const VARIANTS = [
  ['none', {}],
  ['const .02', { termCal: 'const', termHandicap: 0.02 }],
  ['drift x0.5', { termCal: 'drift', driftScale: 0.5 }],
  ['drift', { termCal: 'drift' }],
  ['topic ceiling', { termCal: 'topic' }],
  ...(process.argv[2] ? JSON.parse(process.argv[2]) : []),
];
console.log('mean F1 over the 4 regimes at a fixed tau'.padEnd(34), taus.map((t) => t.toFixed(1).padStart(6)).join(''), '  | min over regimes at best tau | mean cvAll, mAP');
for (const tier of ['card', 'watch']) for (const [name, fo] of VARIANTS) {
  const per = [];
  for (const [, unknown] of REGIMES) { const tasks = tasksOf(await scorerFor(tier, { ...fo, unknown }, { handicap: 0.25, channel: false, transcript: false })); per.push({ f: taus.map((t) => f1At(tasks, t)), s: summarize(tasks) }); }
  const avg = taus.map((_, j) => mean(per.map((p) => p.f[j])));
  const bj = avg.indexOf(Math.max(...avg));
  console.log(`${tier} ${name}`.padEnd(34), avg.map((x) => p1(x, 6)).join(''), `  | ${per.map((p) => p1(p.f[bj])).join(' ')} | ${p1(mean(per.map((p) => p.s.cvAll)))} ${p1(mean(per.map((p) => p.s.mAP)))}`);
}
