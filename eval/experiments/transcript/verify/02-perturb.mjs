// Each main constant perturbed 25–50% in both directions; simpler variants; shuffle control.
import { DATA, buildTables, rule, evalScore, row, HEADER } from './lib.mjs';

const tb = await buildTables({
  rec: {},
  c900: { chars: 900 }, c1200: { chars: 1200 }, c2700: { chars: 2700 },
  k300: { chunk: 300 }, k450: { chunk: 450 }, k900: { chunk: 900 },
  d0: { minDistinct: 0 }, d25: { minDistinct: 25 }, d75: { minDistinct: 75 }, d100: { minDistinct: 100 },
  one600raw: { chars: 600, chunk: 0, minDistinct: 0, clean: false },
  one600: { chars: 600, chunk: 0 },
  one1000raw: { chars: 1000, chunk: 0, minDistinct: 0, clean: false },
  raw3: { minDistinct: 0, clean: false },
});
const t = tb.t('rec');
const mk = (opt = {}, rep = 'rec') => { const tt = tb.t(rep); return (v, p) => rule(tb.w(v, p), tt(v, p), opt); };
const show = async (name, score) => console.log(row(name, await evalScore(score)));

console.log(HEADER);
await show('watch', tb.w);
await show('RECOMMENDED', mk());
console.log('-- beta (default 0.5)');
for (const beta of [0.25, 0.375, 0.625, 0.75, 1.0]) await show(`beta ${beta}`, mk({ beta }));
console.log('-- neutral (default 2.0)');
for (const neutral of [1.0, 1.5, 2.5, 3.0]) await show(`neutral ${neutral}`, mk({ neutral }));
console.log('-- band (default 1.0)');
for (const band of [0.5, 0.75, 1.25, 1.5, Infinity]) await show(`band ${band}`, mk({ band }));
console.log('-- gate centre (default 2.8)');
for (const centre of [1.8, 2.3, 2.55, 3.05, 3.3, 3.8]) await show(`centre ${centre}`, mk({ centre }));
console.log('-- side');
for (const side of ['above', 'below']) await show(`side ${side}`, mk({ side }));
console.log('-- chars (default 1800) / chunk (default 600) / minDistinct (default 50)');
for (const r of ['c900', 'c1200', 'c2700', 'k300', 'k450', 'k900', 'd0', 'd25', 'd75', 'd100']) await show(`rep ${r}`, mk({}, r));
console.log('-- simpler');
await show('3x600, no clean-up, no filter', mk({}, 'raw3'));
await show('one text 600 chars, cleaned+filter', mk({}, 'one600'));
await show('one text 600 chars raw, no filter', mk({}, 'one600raw'));
await show('one text 1000 chars raw, no filter', mk({}, 'one1000raw'));
await show('always on, one text 600 raw', mk({ band: Infinity }, 'one600raw'));
await show('always on, 3x600 (no gate constants)', mk({ band: Infinity }));
await show('veto only: w - 0.5*max(0, 2 - t), above', (v, p) => { const w = tb.w(v, p), x = t(v, p); return w >= 2.8 && w < 3.8 && x !== null ? w - 0.5 * Math.max(0, 2 - x) : w; });
await show('veto only, always on: w - 0.5*max(0, 2 - t)', (v, p) => { const w = tb.w(v, p), x = t(v, p); return x !== null ? w - 0.5 * Math.max(0, 2 - x) : w; });
await show('plain mean (w + t)/2 always on', (v, p) => { const w = tb.w(v, p), x = t(v, p); return x === null ? w : (w + x) / 2; });
await show('plain weighted (2w + t)/3 always on', (v, p) => { const w = tb.w(v, p), x = t(v, p); return x === null ? w : (2 * w + x) / 3; });
await show('max(w, t)', (v, p) => { const w = tb.w(v, p), x = t(v, p); return x === null ? w : Math.max(w, x); });
await show('min(w, t) always on', (v, p) => { const w = tb.w(v, p), x = t(v, p); return x === null ? w : Math.min(w, x); });

console.log('-- controls: transcript taken from ANOTHER video (seeded shuffles among usable transcripts)');
const usable = DATA.videos.filter((v) => tb.texts('rec', v).length);
let seed = 12345; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
for (let rep = 0; rep < 3; rep++) {
  const perm = [...usable]; for (let i = perm.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  const other = new Map(usable.map((v, i) => [v.videoId, perm[i]]));
  await show(`shuffled transcripts #${rep + 1}`, (v, p) => { const o = other.get(v.videoId); return rule(tb.w(v, p), o ? t(o, p) : null); });
}
await show('control: constant penalty in band (t := 1.0)', (v, p) => rule(tb.w(v, p), t(v, p) === null ? null : 1.0));
await show('control: t := card score', (v, p) => rule(tb.w(v, p), tb.card(v, p)));
