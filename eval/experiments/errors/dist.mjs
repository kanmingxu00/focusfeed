// Per topic x phrasing: where positives and the top negatives sit on the score scale, and the
// threshold that would be best for that phrasing alone. Shows cross-topic miscalibration.
import { fileURLToPath } from 'node:url';
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { prf } from '../../lib/metrics.mjs';
import { evaluateTier, loadSplit } from '../../lib/run.mjs';
export async function dist(make, tier) {
  const data = loadSplit('dev');
  const r = await evaluateTier(make, tier, data);
  console.log(`tier ${tier}, global tau ${r.scorer.tau.toFixed(2)}`);
  console.log('phrase                       pos: min   q25   med  | neg: max   3rd   10th | own best tau  F1@own  F1@global');
  for (const topic of data.topics) for (const phrase of topic.phrasings) {
    const usable = data.videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    const scores = usable.map((v) => r.score(v, phrase));
    const pos = scores.filter((_, i) => labels[i]).sort((a, b) => a - b), neg = scores.filter((_, i) => !labels[i]).sort((a, b) => b - a);
    let best = { f1: -1, tau: 0 };
    for (const tau of [...new Set(scores)]) { const f1 = prf(scores, labels, tau).f1; if (f1 > best.f1) best = { f1, tau }; }
    const f = (x) => x.toFixed(2).padStart(5);
    console.log(`${phrase.padEnd(28)} ${f(pos[0])} ${f(pos[Math.floor(pos.length / 4)])} ${f(pos[Math.floor(pos.length / 2)])}  |    ${f(neg[0])} ${f(neg[2])} ${f(neg[9])}  |  ${f(best.tau)}       ${(best.f1 * 100).toFixed(0).padStart(3)}     ${(prf(scores, labels, r.scorer.tau).f1 * 100).toFixed(0).padStart(3)}`);
  }
  return r;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await dist(makeBaselineScorer, process.argv[2] ?? 'card');
