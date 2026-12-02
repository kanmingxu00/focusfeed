// Lab 14: request rate against accuracy for the two bands (final scorer).
import { makeScorerWith, PARAMS, resolve } from './final.mjs';
import { ctxFor, devData, f1, memoize, personasAt, requestRate, summarize, tasksOf } from './evalkit.mjs';
const data = devData();
for (const [what, tier, key, flag, values] of [['channel band', 'card+channel', 'CHANNEL_BAND', 'channelRequested', [0.5, 0.75, 1, 1.25, 1.5, 2]], ['transcript band', 'watch+transcript', 'TRANSCRIPT_BAND', 'transcriptRequested', [0.25, 0.35, 0.5, 0.75, 1]]]) {
  console.log(`${what}:   value  requests(% persona×video)  pairs%   cvAll  F1@tau   acc  shown hidden errs`);
  for (const v of values) {
    const raw = await makeScorerWith({ [key]: v })(ctxFor(tier));
    const score = memoize(raw);
    const sum = summarize(tasksOf(score), PARAMS.tau), per = personasAt(score, resolve, PARAMS);
    let pairs = 0, hit = 0; for (const video of data.videos) for (const p of data.phrases) { pairs++; if (raw.explain(video, p)[flag]) hit++; }
    console.log(`   ${String(v).padEnd(6)} ${f1(requestRate((video, p) => raw.explain(video, p)[flag]), 8)}  ${f1(hit / pairs, 8)}   ${f1(sum.cvAll)}  ${f1(sum.fixedF1)}  ${f1(per.accuracy)} ${f1(per.wronglyShown)} ${f1(per.wronglyHidden)} ${String(per.errors).padStart(4)}`);
  }
}
