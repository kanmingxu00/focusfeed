// Lab 8: one-at-a-time sweeps of every scale-dependent constant around its label-free value (S1 structure).
import { BASE_P, evalAll, merge } from './pipe.mjs';
import { f1 } from './evalkit.mjs';
const ST = { kbTermPenalty: 0.03 };
const TAUS = [3.4, 3.5, 3.6];
async function sweep(title, tiers, variants) {
  console.log(`\n== ${title}   [per tau ${TAUS.join('/')}: mean F1@τ over ${tiers.join(', ')} | Σ persona errors]`);
  for (const [name, patch] of variants) {
    const cells = [];
    for (const tau of TAUS) {
      const P = merge(merge(BASE_P, { tau }), typeof patch === 'function' ? patch(tau) : patch);
      const r = await evalAll(ST, P, { tiers });
      const F = tiers.reduce((a, t) => a + r[t].fixedF1, 0) / tiers.length;
      const errs = tiers.reduce((a, t) => a + r[t].persona.errors, 0);
      const acc = tiers.reduce((a, t) => a + r[t].persona.accuracy, 0) / tiers.length;
      cells.push(`${f1(F)} ${f1(acc)} ${String(errs).padStart(4)}`);
    }
    console.log(name.padEnd(30) + cells.join('  |  '));
  }
}
const which = process.argv[2] ?? 'all';
if (which === 'all' || which === 'h') await sweep('watch handicap (label-free 0.30)', ['watch'], [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6].map((h) => [`h=${h}`, { handicap: h }]));
if (which === 'all' || which === 'cat') await sweep('watch texts', ['watch'], [['all four', {}], ['no category', { useCategory: false }], ['no tags', { drop: ['tags'] }], ['no description', { drop: ['description'] }]]);
if (which === 'all' || which === 'ch') {
  await sweep('channel offset κ (label-free 0.48)', ['card+channel'], [0, 0.25, 0.48, 0.75, 1, 1.5].map((x) => [`κ=${x}`, { channel: { offset: x } }]));
  await sweep('channel weight', ['card+channel'], [0.3, 0.4, 0.5, 0.6, 0.7, 1].map((x) => [`w=${x}`, { channel: { weight: x } }]));
  await sweep('channel topK', ['card+channel'], [1, 2, 3, 5].map((x) => [`topK=${x}`, { channel: { topK: x } }]));
  await sweep('channel band below', ['card+channel'], [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 99].map((x) => [`below=${x}`, { channel: { below: x } }]));
  await sweep('channel band above', ['card+channel'], [0, 0.25, 0.5, 1, 99].map((x) => [`above=${x}`, { channel: { above: x } }]));
  await sweep('channel off / on', ['card+channel'], [['off', { channel: { on: false } }], ['on', {}]]);
  await sweep('channel on the watch page (watch+all)', ['watch+all'], [['off', {}], ['on', { channel: { onWatch: true } }], ['on, transcript off', { channel: { onWatch: true }, transcript: { on: false } }], ['both off', { transcript: { on: false } }]]);
}
if (which === 'all' || which === 'tr') {
  await sweep('transcript neutral (relative to tau)', ['watch+transcript'], [-1.2, -1, -0.8, -0.6, -0.4, -0.2, 0, 0.2].map((x) => [`neutral=tau${x >= 0 ? '+' : ''}${x}`, (tau) => ({ transcript: { neutral: tau + x } })]));
  await sweep('transcript neutral (absolute)', ['watch+transcript'], [2.8, 3.0, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8].map((x) => [`neutral=${x}`, { transcript: { neutral: x } }]));
  await sweep('transcript beta', ['watch+transcript'], [0, 0.25, 0.35, 0.5, 0.75, 1].map((x) => [`beta=${x}`, { transcript: { beta: x } }]));
  await sweep('transcript band (both sides)', ['watch+transcript'], [0.15, 0.25, 0.35, 0.5, 0.75, 1, 99].map((x) => [`band=${x}`, { transcript: { below: x, above: x } }]));
  await sweep('transcript side', ['watch+transcript'], [['both', {}], ['above only', { transcript: { below: 0 } }], ['below only', { transcript: { above: 0 } }]]);
  await sweep('transcript cap (relative to tau)', ['watch+transcript'], [0.5, 1, 1.5, 99].map((x) => [`cap=tau+${x}`, (tau) => ({ transcript: { cap: tau + x } })]));
}
if (which === 'all' || which === 'm') await sweep('blacklist margin', ['card', 'card+channel', 'watch', 'watch+transcript'], [0, 0.05, 0.1, 0.15, 0.25, 0.35, 0.5, 0.75].map((x) => [`margin=${x}`, { margin: x }]));
