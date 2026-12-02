// ORACLE / UPPER BOUND, not shippable as written: what would a `children` field in the KB be worth for a broad
// topic whose members are named after entities the model cannot connect to the topic name ("Rust in 100 Seconds")?
// The child list below is hand-written from general knowledge of the KB's software topics (every language,
// framework and practice topic in the software-engineering domain), for the "programming" topic only.
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { evaluateTier, loadSplit } from '../../lib/run.mjs';
import { pct } from '../../lib/metrics.mjs';
import { makeScorerWith } from './scorer.mjs';
import { lexicon, REF } from './run-variants.mjs';

const CHILDREN = ['C programming', 'C#', 'C++', 'CSS', 'Go', 'HTML', 'Java', 'JavaScript', 'Kotlin', 'Next.js', 'Node.js', 'PHP', 'Python', 'React', 'Rust', 'Swift', 'TypeScript', 'learn to code', 'web development', 'Android development', 'iOS development', 'mobile app development', 'frontend development', 'backend development', 'APIs', 'Git', 'clean code', 'design patterns', 'software testing', 'data structures and algorithms'];
const PROGRAMMING = new Set(['programming tutorials', 'coding', 'software development']);
const withChildren = (phrase, mode) => (mode === 'collect' ? [...lexicon(phrase, mode), ...CHILDREN] : [...lexicon(phrase), ...(PROGRAMMING.has(phrase) ? CHILDREN : [])]);
const data = loadSplit('dev');
for (const tier of ['card', 'watch']) {
  for (const [name, make] of [['baseline', makeBaselineScorer], ['baseline + oracle children for "programming"', makeScorerWith({ anchors: withChildren, reference: REF })]]) {
    const r = await evaluateTier(make, tier, data);
    const rows = r.scorer.perTopic.filter((x) => x.topic === 'programming');
    console.log(`${tier.padEnd(6)} ${name.padEnd(46)} programming AP ${rows.map((x) => pct(x.ap)).join(' / ')}  F1 ${rows.map((x) => pct(x.f1)).join(' / ')} | all topics: mAP ${pct(r.scorer.mAP)} cvF1 ${pct(r.scorer.cvMacroF1)} | persona acc ${pct(r.personas.accuracy)} hidden ${pct(r.personas.wronglyHidden)}`);
  }
}
