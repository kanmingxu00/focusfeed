// Lab 2: F1 and persona accuracy as a function of tau, per tier and watch handicap (where do the plateaus sit?).
import { buildParts, combine, resolve } from './core.mjs';
import { ctxFor, f1, f1Curve, memoize, personasAt, tasksOf } from './evalkit.mjs';

const OFF = { channel: { on: false }, transcript: { on: false }, comments: { on: false } };
const TAUS = []; for (let t = 2.8; t <= 4.61; t += 0.1) TAUS.push(+t.toFixed(2));
console.log('tau'.padEnd(34) + TAUS.map((t) => t.toFixed(1).padStart(5)).join(' '));
async function curves(name, tier, structure, P) {
  const parts = await buildParts(ctxFor(tier), structure);
  const score = memoize((v, p) => combine(parts(v, p), { tau: 0, handicap: 0, ...OFF, ...P }).score);
  const tasks = tasksOf(score);
  console.log(`${name.padEnd(30)} F1 ` + f1Curve(tasks, TAUS).map((x) => f1(x)).join(' '));
  console.log(`${''.padEnd(30)} acc` + TAUS.map((tau) => f1(personasAt(score, resolve, { tau, margin: 0 }).accuracy)).join(' '));
  for (const i of [0, 1, 2]) console.log(`${''.padEnd(27)} F1 p${i} ` + f1Curve(tasks.filter((t) => t.idx === i), TAUS).map((x) => f1(x)).join(' '));
}
const structs = { 'lex+kb': {}, 'lex': { useKb: false }, 'name': { useLexicon: false, useKb: false } };
for (const [sn, st] of Object.entries(structs)) {
  await curves(`card ${sn}`, 'card', st, {});
  for (const h of [0, 0.25, 0.5]) await curves(`watch ${sn} h=${h}`, 'watch', st, { handicap: h });
}
