// Generic ablation runner on the combined pipeline. Each variant = [name, featureOptions, combineOptions].
// Prints, per tier: F1 at the fixed tau / mean cvMacroF1 over all 462 topic splits / persona accuracy at the fixed tau.
import { mean, p1, personaEval, resolveMargin, scorerFor, summarize, tasksOf } from './kit.mjs';

export const TIERS = ['card', 'card+channel', 'watch', 'watch+transcript'];
export async function run(variants, { tau = 3.6, base = {}, baseCombine = {}, tiers = TIERS, margin = 0, regimes = [false] } = {}) {
  console.log(`fixed tau ${tau}; per tier: F1@tau / cvAll / persona acc@tau (wrongly shown, wrongly hidden)`);
  console.log(''.padEnd(40), tiers.map((t) => t.padEnd(34)).join(' '), ' mean F1  cvAll   acc');
  const out = [];
  for (const [name, fo, co] of variants) {
    for (const unknown of regimes) {
      const cells = [];
      for (const tier of tiers) {
        const sc = await scorerFor(tier, { ...base, ...fo, ...(unknown ? { unknown } : {}) }, { ...baseCombine, ...co, tau });
        const s = summarize(tasksOf(sc), tau);
        const p = personaEval(sc, resolveMargin, { tau, margin: co?.margin ?? margin });
        cells.push({ f: s.fixedF1, cv: s.cvAll, acc: p.accuracy, shown: p.wronglyShown, hidden: p.wronglyHidden, mAP: s.mAP, bestTau: s.tau });
      }
      console.log(`${name}${unknown ? ' [unknown]' : ''}`.padEnd(40).slice(0, 40), cells.map((c) => `${p1(c.f)} /${p1(c.cv)} /${p1(c.acc)} (${p1(c.shown, 4)},${p1(c.hidden, 5)})`).join('  '), ' ', p1(mean(cells.map((c) => c.f))), p1(mean(cells.map((c) => c.cv))), p1(mean(cells.map((c) => c.acc))));
      out.push({ name, unknown, cells });
    }
  }
  return out;
}
