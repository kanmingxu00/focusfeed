// Whitelist/blacklist resolution on the final score scale. Persona metrics at the fixed tau; carve-out personas separately.
import { data, mean, p1, personaEval, scorerFor } from './kit.mjs';
const tau = Number(process.argv[2] ?? 3.5);
const FO = { maxTerms: 6, trChars: 600, trMinDistinct: 0 };
const S = { watchTexts: ['tagsElseDesc'], handicap: 0, chBelow: 1, trTied: true, trBand: 0.5, tau };
const TIERS = ['card', 'card+channel', 'watch', 'watch+transcript'];
const RULES = {
  'comparative, margin 0': ({ allow, block }, { tau }) => { const a = allow.length ? Math.max(...allow) : null, b = block.length ? Math.max(...block) : -Infinity; return a === null ? !(b >= tau) : a >= tau && a > b; },
  'comparative, margin 0.1': ({ allow, block }, { tau }) => { const a = allow.length ? Math.max(...allow) : null, b = block.length ? Math.max(...block) : -Infinity; return a === null ? !(b >= tau) : a >= tau && a - b > 0.1; },
  'comparative, margin 0.25': ({ allow, block }, { tau }) => { const a = allow.length ? Math.max(...allow) : null, b = block.length ? Math.max(...block) : -Infinity; return a === null ? !(b >= tau) : a >= tau && a - b > 0.25; },
  'comparative, margin 0.5': ({ allow, block }, { tau }) => { const a = allow.length ? Math.max(...allow) : null, b = block.length ? Math.max(...block) : -Infinity; return a === null ? !(b >= tau) : a >= tau && a - b > 0.5; },
  'comparative, margin 1': ({ allow, block }, { tau }) => { const a = allow.length ? Math.max(...allow) : null, b = block.length ? Math.max(...block) : -Infinity; return a === null ? !(b >= tau) : a >= tau && a - b > 1; },
  'margin -0.25 (allow wins near-ties)': ({ allow, block }, { tau }) => { const a = allow.length ? Math.max(...allow) : null, b = block.length ? Math.max(...block) : -Infinity; return a === null ? !(b >= tau) : a >= tau && a - b > -0.25; },
  'shipping (b >= tau and b >= a - 0.5)': ({ allow, block }, { tau }) => { const a = allow.length ? Math.max(...allow) : null, b = block.length ? Math.max(...block) : -Infinity; return a === null ? !(b >= tau) : a >= tau && !(b >= tau && b >= a - 0.5); },
  'block needs tau, then a > b': ({ allow, block }, { tau }) => { const a = allow.length ? Math.max(...allow) : null, b = block.length ? Math.max(...block) : -Infinity; return a === null ? !(b >= tau) : a >= tau && !(b >= tau && b >= a); },
  'absolute veto (b >= tau)': ({ allow, block }, { tau }) => { const a = allow.length ? Math.max(...allow) : null, b = block.length ? Math.max(...block) : -Infinity; return a === null ? !(b >= tau) : a >= tau && !(b >= tau); },
  'ignore block list in whitelist mode': ({ allow, block }, { tau }) => { const a = allow.length ? Math.max(...allow) : null, b = block.length ? Math.max(...block) : -Infinity; return a === null ? !(b >= tau) : a >= tau; },
};
const carve = data.personas.filter((p) => p.allow.length && p.block.length);
console.log(`tau ${tau}; all personas acc (shown, hidden) | carve-out personas (allow+block lists) acc (shown, hidden); mean over ${TIERS.join(', ')}`);
for (const [name, rule] of Object.entries(RULES)) {
  const all = [], cv = [];
  for (const tier of TIERS) { const sc = await scorerFor(tier, FO, S); all.push(personaEval(sc, rule, { tau })); cv.push(personaEval(sc, rule, { tau }, { personas: carve })); }
  const f = (rs) => `${p1(mean(rs.map((r) => r.accuracy)))} (${p1(mean(rs.map((r) => r.wronglyShown)))},${p1(mean(rs.map((r) => r.wronglyHidden)))})`;
  console.log(name.padEnd(40), f(all), '|', f(cv), '| per tier carve acc', cv.map((r) => p1(r.accuracy)).join(' '));
}
