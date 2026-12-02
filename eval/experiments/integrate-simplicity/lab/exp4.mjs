// Term-inflation corrections: null alignment (termed vs name-only quantiles on random KB topics) and F1 curves.
import { features } from './core.mjs';
import { KB, data, mean, p1, scorerFor, summarize, tasksOf } from './kit.mjs';
import { prf } from '../../../lib/metrics.mjs';
const taus = [2.8, 3.0, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 4.0];
const f1At = (tasks, tau) => { const keys = [...new Set(tasks.map((t) => t.topic))]; return mean(keys.map((k) => mean(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau).f1)))); };
const nullPhrases = KB.filter((_, i) => i % 13 === 5).map((e) => e.name);
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
async function nullQ(fo) {
  const fx = await features({ videos: data.videos, phrases: nullPhrases, tier: 'card', channels: data.channels, kb: KB }, fo);
  const xs = []; for (const v of data.videos) for (const p of nullPhrases) xs.push(fx.feat(v, p).card);
  return [0.5, 0.95, 0.98, 0.99, 0.995].map((p) => q(xs, p).toFixed(2)).join(' ');
}
const VARIANTS = [
  ['none', {}],
  ['const .02', { termCal: 'const', termHandicap: 0.02 }],
  ['const .04', { termCal: 'const', termHandicap: 0.04 }],
  ['drift (mean uplift on ref)', { termCal: 'drift' }],
  ['drift x0.5', { termCal: 'drift', driftScale: 0.5 }],
  ['driftq (top3 uplift on ref)', { termCal: 'driftq' }],
  ['topic-level ceiling', { termCal: 'topic' }],
];
console.log('null card quantiles .5 .95 .98 .99 .995 — name-only:', await nullQ({ lexicon: false, kbTerms: false }));
for (const [name, fo] of VARIANTS) console.log(`  termed, ${name}`.padEnd(40), await nullQ(fo));
console.log('\nF1 at fixed tau'.padEnd(41), taus.map((t) => t.toFixed(1).padStart(6)).join(''), '   mAP  cvAll');
for (const tier of ['card', 'watch']) for (const [name, fo] of VARIANTS) for (const regime of ['known', 'unknown']) {
  const sc = await scorerFor(tier, { ...fo, unknown: regime === 'unknown' }, { handicap: 0.25, channel: false, transcript: false });
  const tasks = tasksOf(sc);
  const s = summarize(tasks);
  console.log(`${tier} ${name} ${regime}`.padEnd(40), taus.map((t) => p1(f1At(tasks, t), 6)).join(''), ' ', p1(s.mAP), p1(s.cvAll));
}
