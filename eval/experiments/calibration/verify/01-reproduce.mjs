// Step 2: does an independent re-implementation of the described mechanism reproduce best.mjs score-for-score?
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { makeScorer as theirs, makeOnlineScorer } from '../best.mjs';
import { argsFor, data, makeCsls, memo, tasksOf, summarize, personaEval, line, phrases } from './vlib.mjs';

for (const tier of ['card', 'watch']) {
  const a = memo(await theirs(argsFor(tier)));
  const b = memo(await makeCsls()(argsFor(tier)));
  let maxDiff = 0;
  for (const v of data.videos) for (const p of phrases) maxDiff = Math.max(maxDiff, Math.abs(a(v, p) - b(v, p)));
  console.log(`\n[${tier}] max |theirs − mine| over ${data.videos.length * phrases.length} scores: ${maxDiff.toExponential(2)}`);
  const base = memo(await makeBaselineScorer(argsFor(tier)));
  const sb = summarize(tasksOf(base)), st = summarize(tasksOf(a)), sm = summarize(tasksOf(b));
  const on = memo(await makeOnlineScorer(argsFor(tier))); const so = summarize(tasksOf(on));
  console.log(line('baseline', sb, null, personaEval(base, sb.tau)));
  console.log(line('theirs static', st, sb, personaEval(a, st.tau)));
  console.log(line('mine static', sm, sb, personaEval(b, sm.tau)));
  console.log(line('theirs online', so, sb, personaEval(on, so.tau)));
}
