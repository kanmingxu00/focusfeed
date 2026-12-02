// Exploration 3: blend shapes (linear / boost-only / capped / gated / max) for three profiles, and the flips they cause.
// node eval/experiments/channel/explore3.mjs [--watch] [--flips]
import { loadKB, loadSplit } from '../../lib/run.mjs';
import { line, quick } from './evalkit.mjs';
import { buildFeatures, meanOf, topK } from './features.mjs';

const data = loadSplit('dev');
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const tier = process.argv.includes('--watch') ? 'watch+channel' : 'card+channel';
const F = await buildFeatures({ ...data, phrases, tier, kb: loadKB() });
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

const P = {
  mean: (v, p) => meanOf(F.uploads(v, p)),
  top3: (v, p) => topK(F.uploads(v, p), 3),
  concat: (v, p) => F.concat(v, p, 15),
};
const results = new Map();
const run = (name, score) => { const r = quick(score, data); console.log(line(name, r)); results.set(name, { r, score }); return r; };
console.log(`##### ${tier}`);
run('baseline', F.base);

for (const [pn, prof] of Object.entries(P)) {
  console.log(`\n-- profile: ${pn} --`);
  const c = (v, p) => prof(v, p);
  for (const w of [0.25, 0.5]) run(`linear   b + ${w}·c`, (v, p) => F.base(v, p) + w * (c(v, p) ?? 0));
  // boost-only: the channel can only help, and only once it is clearly on-topic (c above c0)
  for (const c0 of [0, 1, 2]) for (const w of [0.25, 0.5, 1]) run(`boost    b + ${w}·max(0, c − ${c0})`, (v, p) => F.base(v, p) + w * Math.max(0, (c(v, p) ?? 0) - c0));
  // capped boost: the channel's contribution saturates, so it cannot carry an off-topic title on its own
  for (const cap of [1, 2]) for (const w of [0.5, 1]) run(`capped   b + ${w}·clamp(c − 1, 0, ${cap})`, (v, p) => F.base(v, p) + w * clamp((c(v, p) ?? 0) - 1, 0, cap));
  // penalty-only: the channel can only hurt
  run('penalty  b + 0.5·min(0, c − 1)', (v, p) => F.base(v, p) + 0.5 * Math.min(0, (c(v, p) ?? 1) - 1));
  // proof: channel alone suffices
  run('proof    max(b, c)', (v, p) => Math.max(F.base(v, p), c(v, p) ?? -9));
  run('proof    max(b, c − 1)', (v, p) => Math.max(F.base(v, p), (c(v, p) ?? -9) - 1));
  // mean of the two with the title never losing: max(b, (b + c)/2)
  run('lift     max(b, (b + c)/2)', (v, p) => { const b = F.base(v, p), x = c(v, p); return x === null ? b : Math.max(b, (b + x) / 2); });
  run('lift     max(b, 0.7b + 0.3c)', (v, p) => { const b = F.base(v, p), x = c(v, p); return x === null ? b : Math.max(b, 0.7 * b + 0.3 * x); });
  run('lift     max(b, 0.3b + 0.7c)', (v, p) => { const b = F.base(v, p), x = c(v, p); return x === null ? b : Math.max(b, 0.3 * b + 0.7 * x); });
}
