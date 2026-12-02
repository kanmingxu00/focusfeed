// Experiment 23: how many terms are enough? Ranking quality versus what a persona experiences.
import { makeScorerWith as best } from './best.mjs';
import { averageRows, phrasesOfTopics, printRows, runVariant } from './lab.mjs';
let first = true;
for (const n of [0, 1, 2, 3, 4, 6, 8, 10, 12]) {
  const known = await runVariant(`${n} terms`, null, { makeScorer: best({ params: { terms: n } }) });
  const half = averageRows('  half unknown', [0, 1].map((k) => phrasesOfTopics(k)).length ? [await runVariant('', null, { makeScorer: best({ params: { terms: n }, unknown: (p) => phrasesOfTopics(0).has(p) }) }), await runVariant('', null, { makeScorer: best({ params: { terms: n }, unknown: (p) => phrasesOfTopics(1).has(p) }) })] : []);
  printRows([...known, ...half], { header: first }); first = false;
}
