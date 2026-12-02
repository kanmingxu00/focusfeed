// Exploration 1: channel profile shape × blend rule. Scorer metrics only (fast); personas come later.
// node eval/experiments/channel/explore1.mjs
import { evaluateScorer, pct } from '../../lib/metrics.mjs';
import { loadKB, loadSplit } from '../../lib/run.mjs';
import { buildFeatures, maxOf, meanOf, medianOf, topK } from './features.mjs';

const data = loadSplit('dev');
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const tiers = process.argv.includes('--watch') ? ['watch+channel'] : ['card+channel'];

for (const tier of tiers) {
  const F = await buildFeatures({ ...data, phrases, tier, kb: loadKB() });
  const show = (name, score) => {
    const r = evaluateScorer(score, data);
    console.log(`${name.padEnd(46)} mAP ${pct(r.mAP).padStart(6)}  macroF1 ${pct(r.macroF1).padStart(6)}  cv ${pct(r.cvMacroF1).padStart(6)}  oracle ${pct(r.oracleMacroF1).padStart(6)}  tau ${r.tau.toFixed(2)}`);
    return r;
  };
  console.log(`\n##### ${tier}`);
  show('baseline (title — channel)', F.base);
  show('title only (no channel name)', F.titleOnly);
  show('channel name alone', (v, p) => F.channelName(v, p) ?? -9);

  const profiles = {
    mean: (v, p, d) => meanOf(F.uploads(v, p, d)),
    median: (v, p, d) => medianOf(F.uploads(v, p, d)),
    top3: (v, p, d) => topK(F.uploads(v, p, d), 3),
    top5: (v, p, d) => topK(F.uploads(v, p, d), 5),
    max: (v, p, d) => maxOf(F.uploads(v, p, d)),
    concat15: (v, p) => F.concat(v, p, 15),
  };
  console.log('\n-- channel profile alone (no title at all) --');
  for (const [name, prof] of Object.entries(profiles)) show(`profile only: ${name}`, (v, p) => prof(v, p, false) ?? -9);
  for (const name of ['mean', 'top3', 'max']) show(`profile only: ${name} +desc`, (v, p) => profiles[name](v, p, true) ?? -9);

  console.log('\n-- additive blend: base + w·profile (titles only) --');
  for (const [name, prof] of Object.entries(profiles)) for (const w of [0.25, 0.5, 1]) {
    show(`base + ${w}·${name}`, (v, p) => { const c = prof(v, p, false); return F.base(v, p) + (c === null ? 0 : w * c); });
  }
  console.log('\n-- additive blend with descriptions in the profile --');
  for (const name of ['mean', 'top3']) for (const w of [0.25, 0.5, 1]) {
    show(`base + ${w}·${name}+desc`, (v, p) => { const c = profiles[name](v, p, true); return F.base(v, p) + (c === null ? 0 : w * c); });
  }
  console.log('\n-- max (channel as proof) --');
  for (const name of ['mean', 'top3', 'max']) show(`max(base, ${name})`, (v, p) => Math.max(F.base(v, p), profiles[name](v, p, false) ?? -9));
}
