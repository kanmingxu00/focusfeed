// Lab 19: how much does the pipeline depend on knowledge-base coverage? Unknown-topic regime plus a random share of the
// remaining entries removed (the crowd cohort shrinks with it). Fixed constants.
import { kbLookup, lexiconLookup, makeScorerWith, PARAMS, resolve } from './final.mjs';
import { ctxFor, devData, f1, memoize, personasAt, summarize, tasksOf } from './evalkit.mjs';
import { withoutTopics } from './unknown.mjs';
const data = devData();
const unk = await withoutTopics(data.kb, data.topics, { lexicon: (p, lex) => lexiconLookup(p, lex, PARAMS.LEXICON_MIN_SIM), kb: kbLookup });
console.log('regime'.padEnd(46) + ['card', 'watch', 'watch+transcript'].map((t) => `${t}: cvAll F1@tau acc errs`.padEnd(34)).join(' | '));
async function run(name, kb, sw) {
  const cells = [];
  for (const tier of ['card', 'watch', 'watch+transcript']) {
    const score = memoize(await makeScorerWith({}, sw)(ctxFor(tier, data, kb)));
    const sum = summarize(tasksOf(score), PARAMS.tau), per = personasAt(score, resolve, PARAMS);
    cells.push(`${f1(sum.cvAll)} ${f1(sum.fixedF1)} ${f1(per.accuracy)} ${String(per.errors).padStart(4)}`.padEnd(34));
  }
  console.log(name.padEnd(46) + cells.join(' | '));
}
await run('known', data.kb, {});
await run('unknown (matched entries removed)', unk.kb, { lexicon: unk.lexicon });
for (const share of [0.25, 0.5, 0.75]) for (const seed0 of [1, 2]) {
  let seed = seed0 * 9973; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  await run(`unknown + ${share * 100}% of the KB removed (seed ${seed0})`, unk.kb.filter(() => rnd() >= share), { lexicon: unk.lexicon });
}
await run('unknown + no crowd term at all (tau not re-derived)', unk.kb, { lexicon: unk.lexicon, noCrowd: true });
