// Baseline vs pipeline per phrasing index and per persona half (fixed thresholds), plus the int8 reference-title check.
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { makeScorer, resolve, PARAMS } from '../final.mjs';
import { ctx, tasksOf, f1At, personas, memo, p1 } from './vkit.mjs';
const shipping = ({ allow, block }, { tau }) => { const a = allow.length ? Math.max(...allow) : null, b = block.length ? Math.max(...block) : -Infinity; if (a === null) return !(b >= tau); if (a < tau) return false; return !(b >= tau && b >= a - 0.5); };
const line = (name, s, rule, params, tau) => { const t = tasksOf(s), per = personas(s, rule, params);
  console.log(`${name.padEnd(28)} F1 per phrasing ${[0, 1, 2].map((i) => p1(f1At(t.filter((x) => x.idx === i), tau))).join(' ')} | acc per phrasing ${[0, 1, 2].map((i) => p1(per.phr[i].acc)).join(' ')} errs ${[0, 1, 2].map((i) => per.phr[i].errs).join('/')} | half A ${p1(per.half.A.acc)}/${p1(per.half.A.shown, 4)}/${p1(per.half.A.hidden, 4)} errs ${per.half.A.errs}  half B ${p1(per.half.B.acc)}/${p1(per.half.B.shown, 4)}/${p1(per.half.B.hidden, 4)} errs ${per.half.B.errs}`); };
for (const tier of ['card', 'watch']) line(`baseline ${tier} @2.68`, memo(await makeBaselineScorer(ctx(tier))), shipping, { tau: 2.68 }, 2.68);
for (const tier of ['card', 'card+channel', 'watch', 'watch+transcript']) line(`pipeline ${tier} @3.5`, memo(await makeScorer(ctx(tier))), resolve, PARAMS, 3.5);
