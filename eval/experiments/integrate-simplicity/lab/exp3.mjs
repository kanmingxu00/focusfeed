// Known vs unknown topics at the same fixed threshold: is there a scale gap between topics with terms and bare names?
import { mean, p1, scorerFor, summarize, tasksOf, fx, phrases } from './kit.mjs';
import { prf } from '../../../lib/metrics.mjs';
const taus = [2.8, 3.0, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 4.0, 4.2];
const f1At = (tasks, tau) => { const keys = [...new Set(tasks.map((t) => t.topic))]; return mean(keys.map((k) => mean(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau).f1)))); };
console.log('F1 at fixed tau'.padEnd(40), taus.map((t) => t.toFixed(1).padStart(6)).join(''), '   mAP  cvAll');
const m = (await fx('card', {})).models;
const termed = new Set(phrases.filter((p) => m.get(p).anchors.length > 1));
console.log('phrases with terms:', termed.size, 'bare:', phrases.length - termed.size, '| bare:', phrases.filter((p) => !termed.has(p)).join(', '));
for (const tier of ['card', 'watch']) for (const [name, fo] of [['known', {}], ['unknown', { unknown: true }], ['lexicon only', { kbTerms: false }], ['kb only', { lexicon: false }], ['name only', { lexicon: false, kbTerms: false }]]) {
  const sc = await scorerFor(tier, fo, { handicap: 0.25, channel: false, transcript: false });
  const tasks = tasksOf(sc);
  const s = summarize(tasks);
  console.log(`${tier} ${name}`.padEnd(40), taus.map((t) => p1(f1At(tasks, t), 6)).join(''), ' ', p1(s.mAP), p1(s.cvAll));
  if (name === 'known') {
    const a = tasks.filter((t) => termed.has(t.phrase)), b = tasks.filter((t) => !termed.has(t.phrase));
    const f = (ts, tau) => mean(ts.map((t) => prf(t.scores, t.labels, tau).f1));
    console.log(`${tier}   termed phrasings (task mean)`.padEnd(40), taus.map((t) => p1(f(a, t), 6)).join(''));
    console.log(`${tier}   bare phrasings (task mean)`.padEnd(40), taus.map((t) => p1(f(b, t), 6)).join(''));
  }
}
