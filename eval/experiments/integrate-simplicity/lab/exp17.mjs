// Calibration ablations change the score scale, so each variant gets its OWN best fixed tau (in-sample: favours the ablation).
import { mean, p1, personaEval, resolveMargin, scorerFor, summarize, tasksOf } from './kit.mjs';
const FO = { maxTerms: 6, trChars: 600, trMinDistinct: 0 };
const S = { watchTexts: ['tagsElseDesc'], handicap: 0, chBelow: 1, trTied: true, trBand: 0.5 };
const TIERS = ['card', 'card+channel', 'watch', 'watch+transcript'];
async function at(fo, tau) {
  const cells = [];
  for (const tier of TIERS) { const sc = await scorerFor(tier, { ...FO, ...fo }, { ...S, tau }); const s = summarize(tasksOf(sc), tau); const p = personaEval(sc, resolveMargin, { tau }); cells.push({ f: s.fixedF1, cv: s.cvAll, acc: p.accuracy, mAP: s.mAP }); }
  return cells;
}
console.log('variant'.padEnd(34), 'best tau | F1@tau per tier (card, card+channel, watch, watch+transcript) | mean F1, cvAll, acc, mAP');
for (const [name, fo, grid] of [
  ['CSLS (ceiling ref K3 + crowd K10)', {}, [3.3, 3.4, 3.5, 3.6, 3.7]],
  ['no ceiling', { Wc: 0 }, [4.6, 4.8, 5.0, 5.2, 5.4, 5.6, 5.8]],
  ['no crowd', { Wv: 0 }, [5.2, 5.4, 5.6, 5.8, 6.0, 6.2, 6.4, 6.6]],
  ['raw cosine', { Wc: 0, Wv: 0 }, [6.6, 6.8, 7.0, 7.2, 7.4, 7.6, 7.8, 8.0, 8.2]],
  ['crowd: 510 names, K 3', { cohortEvery: 3, Kv: 3 }, [3.3, 3.5, 3.7, 3.9, 4.1]],
  ['crowd: 510 names, K 10', { cohortEvery: 3 }, [3.7, 3.9, 4.1, 4.3, 4.5]],
  ['crowd: 765 names, K 5', { cohortEvery: 2, Kv: 5 }, [3.3, 3.5, 3.7, 3.9, 4.1]],
  ['crowd K 5', { Kv: 5 }, [3.1, 3.2, 3.3, 3.4, 3.5]],
  ['crowd K 20', { Kv: 20 }, [3.6, 3.7, 3.8, 3.9, 4.0]],
  ['ceiling K 1', { Kc: 1 }, [3.0, 3.1, 3.2, 3.3, 3.4]],
  ['ceiling K 5', { Kc: 5 }, [3.5, 3.6, 3.7, 3.8, 3.9]],
  ['W .25 both', { Wc: 0.25, Wv: 0.25 }, [5.0, 5.2, 5.4, 5.6, 5.8, 6.0]],
  ['W .75 both', { Wc: 0.75, Wv: 0.75 }, [1.2, 1.4, 1.6, 1.8, 2.0, 2.2]],
]) {
  let best = null;
  for (const tau of grid) { const cells = await at(fo, tau); const m = mean(cells.map((c) => c.f)); if (!best || m > best.m) best = { tau, cells, m }; }
  const c = best.cells;
  console.log(name.padEnd(34), String(best.tau).padStart(5), ' |', c.map((x) => p1(x.f)).join(' '), ' |', p1(best.m), p1(mean(c.map((x) => x.cv))), p1(mean(c.map((x) => x.acc))), p1(mean(c.map((x) => x.mAP))), best.tau === grid[0] || best.tau === grid[grid.length - 1] ? ' (edge of grid!)' : '');
}
