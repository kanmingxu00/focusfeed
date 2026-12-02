// Lab 3: where do the anchors of each phrase come from, and does the best threshold depend on it?
import { buildParts, combine } from './core.mjs';
import { ctxFor, devData, f1, f1Curve, memoize, tasksOf } from './evalkit.mjs';

const OFF = { channel: { on: false }, transcript: { on: false }, comments: { on: false } };
const data = devData();
const parts = await buildParts(ctxFor('card'), {});
for (const t of data.topics) console.log(t.key.padEnd(18), t.phrasings.map((p) => `${p} [${parts.models.get(p).source}, ${parts.models.get(p).anchors.length - 1} terms, ceil ${parts.models.get(p).anchors[0].ceiling.toFixed(2)}]`).join(' | '));
const TAUS = []; for (let t = 2.6; t <= 4.61; t += 0.1) TAUS.push(+t.toFixed(2));
console.log('tau'.padEnd(34) + TAUS.map((t) => t.toFixed(1).padStart(5)).join(' '));
for (const tier of ['card', 'watch']) {
  const pr = await buildParts(ctxFor(tier), {});
  const score = memoize((v, p) => combine(pr(v, p), { tau: 0, handicap: tier === 'watch' ? 0.25 : 0, ...OFF }).score);
  const tasks = tasksOf(score);
  const group = (t) => { const s = pr.models.get(t.phrase).source; return s === 'name' ? 'name' : s.startsWith('kb') ? 'kb' : 'lexicon'; };
  for (const g of ['name', 'lexicon', 'kb']) {
    const ts = tasks.filter((t) => group(t) === g);
    console.log(`${tier} ${g} (${ts.length} phrases)`.padEnd(30) + ' F1 ' + f1Curve(ts, TAUS).map((x) => f1(x)).join(' '));
  }
}
