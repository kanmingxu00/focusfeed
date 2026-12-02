// Step 4 (sanity): read individual decisions. For each topic × phrasing, where do baseline and CSLS disagree at
// their own global thresholds? Prints counts (fixed / broken) and the decomposition of a sample of decisions.
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { argsFor, data, makeCsls, memo, tasksOf, summarize } from './vlib.mjs';

const tier = process.argv[2] ?? 'card';
const show = Number(process.argv[3] ?? 3);
const base = memo(await makeBaselineScorer(argsFor(tier)));
const csls = memo(await makeCsls()(argsFor(tier)));
const tb = summarize(tasksOf(base)).tau, tc = summarize(tasksOf(csls)).tau;
console.log(`tier ${tier}: baseline tau ${tb.toFixed(2)}, CSLS tau ${tc.toFixed(2)}`);
let totFixed = 0, totBroken = 0;
for (const topic of data.topics) {
  for (const [pi, phrase] of topic.phrasings.entries()) {
    const fixed = [], broken = [];
    for (const v of data.videos) {
      const lab = v.labels?.[topic.key] ?? 'no';
      if (lab === 'borderline') continue;
      const yes = lab === 'yes';
      const b = base(v, phrase) >= tb, c = csls(v, phrase) >= tc;
      if (b === c) continue;
      (c === yes ? fixed : broken).push(v);
    }
    totFixed += fixed.length; totBroken += broken.length;
    console.log(`\n"${phrase}" (${topic.key}): CSLS fixes ${fixed.length}, breaks ${broken.length}; ceiling(name) ${csls.models.get(phrase).anchors[0].ceiling.toFixed(3)}`);
    if (pi !== 0) continue;
    const pr = (tag, v) => { const e = csls.explain(v, phrase); const f = fieldsFor(v, tier, data.channels); console.log(`   ${tag} ${v.labels?.[topic.key] === 'yes' ? 'POS' : 'neg'} base ${base(v, phrase).toFixed(2)} csls ${e.score.toFixed(2)} = cos ${(e.via ? e.rawTerm : e.rawName).toFixed(2)}${e.via ? ` via "${e.via}" (name cos ${e.rawName.toFixed(2)})` : ''} ceil ${(e.via ? e.ceilTerm : e.ceilName).toFixed(2)} crowd ${e.crowd.toFixed(2)} | ${f.title.slice(0, 80)} — ${f.channel}`); };
    fixed.slice(0, show).forEach((v) => pr('FIXED ', v));
    broken.slice(0, show).forEach((v) => pr('BROKEN', v));
  }
}
console.log(`\nTOTAL over all topic×phrasing decisions: CSLS fixes ${totFixed}, breaks ${totBroken}`);
