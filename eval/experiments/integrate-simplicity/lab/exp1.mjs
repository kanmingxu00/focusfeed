// Base scorer on the new scale: where do the per-tier optima sit, and what does each handicap do?
import { HEADER, printRow, row, scorerFor } from './kit.mjs';
const TAU = Number(process.argv[2] ?? 3.4);
console.log(HEADER);
for (const [name, fo, co] of [
  ['card', {}, {}],
  ['watch h=0', {}, { handicap: 0 }],
  ['watch h=0.25', {}, { handicap: 0.25 }],
  ['watch h=0.5', {}, { handicap: 0.5 }],
  ['watch h=0.75', {}, { handicap: 0.75 }],
]) {
  const tier = name.startsWith('card') ? 'card' : 'watch';
  printRow(row(name, await scorerFor(tier, fo, { ...co, tau: TAU, channel: false, transcript: false }), { tau: TAU }), tier);
}
