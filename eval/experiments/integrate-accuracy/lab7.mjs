// Lab 7: the joint threshold plateau of the whole pipeline, for three ways of handling knowledge-base terms.
import { BASE_P, compact, compactHeader, evalAll, merge, sumErrors } from './pipe.mjs';
const structures = { 'S0 kb 12 terms': {}, 'S1 kb 12 terms pen .03': { kbTermPenalty: 0.03 }, 'S2 kb 6 terms': { maxTerms: 6 }, 'S3 kb 8 terms': { maxTerms: 8 } };
console.log(compactHeader());
for (const [name, st] of Object.entries(structures)) {
  console.log(`-- ${name}`);
  for (const tau of [3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9]) {
    const P = merge(BASE_P, { tau, transcript: { neutral: tau - 0.4 } });
    const r = await evalAll(st, P);
    console.log(compact(`tau ${tau}`, r) + `  Σerr ${sumErrors(r)}`);
  }
}
