// Candidate simplifications and one safety variant (capped shift); block-topic handling.
import { resolve } from '../../../lib/baseline.mjs';
import { evaluatePersonas } from '../../../lib/metrics.mjs';
import { defaultGrid } from '../../../lib/run.mjs';
import { DATA, buildTables, rule, evalScore, row, HEADER, meanOf } from './lib.mjs';

const { videos, topics, personas } = DATA;
const tb = await buildTables({
  rec: {},
  plain3: { minDistinct: 0, clean: false },            // 3 chunks, no clean-up, no filter
  filt3: { clean: false },                              // 3 chunks, filter only
  one1000: { chars: 1000, chunk: 0, clean: false },     // one text (1 embedding), filter only
  two600: { chars: 1200, clean: false },                // 2 chunks, filter only
});
const show = async (name, score) => console.log(row(name, await evalScore(score)));
const mk = (rep, opt = {}) => { const tt = tb.t(rep); return (v, p) => rule(tb.w(v, p), tt(v, p), opt); };
const t = tb.t('rec');
console.log(HEADER);
await show('watch', tb.w);
await show('RECOMMENDED (clean + filter, 3x600, gated)', mk('rec'));
await show('3x600, filter only (no regex clean-up)', mk('filt3'));
await show('3x600, no clean-up, no filter', mk('plain3'));
await show('2x600, filter only', mk('two600'));
await show('one text 1000 chars, filter only (1 embedding)', mk('one1000'));
await show('rec, shift capped to [-1, +1]', (v, p) => { const w = tb.w(v, p), x = t(v, p); if (x === null || Math.abs(w - 2.8) >= 1) return w; return w + Math.max(-1, Math.min(1, 0.5 * (x - 2))); });
await show('rec, shift capped to [-1, +0.5]', (v, p) => { const w = tb.w(v, p), x = t(v, p); if (x === null || Math.abs(w - 2.8) >= 1) return w; return w + Math.max(-1, Math.min(0.5, 0.5 * (x - 2))); });
await show('rec, t capped at 4 (shift <= +1)', (v, p) => { const w = tb.w(v, p), x = t(v, p); if (x === null || Math.abs(w - 2.8) >= 1) return w; return w + 0.5 * (Math.min(x, 4) - 2); });

console.log('== block topics: apply the transcript rule to allow topics only vs both (params tuned on the other persona half, same grid)');
const P = (x) => (x * 100).toFixed(1);
function personaCV(allowScore, blockScore) {
  const grid = defaultGrid(2.8);
  const decideWith = (params) => (video, persona) => resolve({ allow: persona.allowPhrases.map((p) => allowScore(video, p, params.tau)), block: persona.blockPhrases.map((p) => blockScore(video, p, params.tauBlock)) }, params);
  const run = (subset, params) => evaluatePersonas(decideWith(params), { videos, topics, personas: subset });
  const tune = (subset) => grid.map((params) => ({ params, accuracy: run(subset, params).accuracy })).sort((a, b) => b.accuracy - a.accuracy)[0].params;
  const folds = ['A', 'B'].map((h) => { const params = tune(personas.filter((p) => p.half !== h)); return { r: run(personas.filter((p) => p.half === h), params) }; });
  const all = folds.flatMap((f) => f.r.perPersona);
  const by = (name) => P(meanOf(all.filter((x) => x.persona.startsWith(name)).map((x) => x.accuracy)));
  return `acc ${P(meanOf(folds.map((f) => f.r.accuracy)))} shown ${P(meanOf(folds.map((f) => f.r.wronglyShown)))} hidden ${P(meanOf(folds.map((f) => f.r.wronglyHidden)))} | blocklist-only A ${by('blocklist only A')} B ${by('blocklist only B')} | with-block personas ${P(meanOf(all.filter((x) => x.block.length && x.allow.length).map((x) => x.accuracy)))}`;
}
const W = (v, p) => tb.w(v, p), R = (v, p, c) => rule(tb.w(v, p), t(v, p), { centre: c });
console.log(`  watch for both            ${personaCV(W, W)}`);
console.log(`  transcript rule for both  ${personaCV(R, R)}`);
console.log(`  rule for allow only       ${personaCV(R, W)}`);
console.log(`  rule for block only       ${personaCV(W, R)}`);
