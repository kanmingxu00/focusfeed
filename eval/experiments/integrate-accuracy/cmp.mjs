// Detailed comparison of pipeline variants: per tier cvAll, F1@τ, persona metrics, halves and phrasings.
import { BASE_P, evalTier, merge } from './pipe.mjs';
import { devData, f1 } from './evalkit.mjs';
import { withoutTopics as wt } from './unknown.mjs';
import { kbIndex as _ki, kbLookup as _kl, lexiconLookup as _ll } from './core.mjs';
const withoutTopics = (kb, topics) => wt(kb, topics, { lexicon: (p, lex) => _ll(p, lex)?.entry ?? null, kb: (p, k) => _kl(p, k, _ki(k))?.entry ?? null });

export const FINAL_ST = { kbTermPenalty: 0.03 };
// the final constants of final.mjs, expressed for the lab engine (check.mjs verifies that both give the same scores)
export const FINAL_P = merge(BASE_P, { tau: 3.5, margin: 0, handicap: 0.3, channel: { offset: 0.5, below: 1.25 }, transcript: { neutral: 3.2, below: 0.5, above: 0.5 } });
export const HEAD = 'variant'.padEnd(40) + 'tier'.padEnd(17) + '  mAP macF1@best(tau)  cvAll F1@τ | pers shown hidden errs |   A     B  |  p0    p1    p2 | F1 p0   p1   p2';
export async function line(name, tier, st, P, opts = {}) {
  const r = await evalTier(tier, st, P, { full: true, ...opts });
  const p = r.persona;
  const keys = [...new Set(r.tasks.map((t) => t.topic))];
  const { prf, meanOf } = await import('./evalkit.mjs');
  const fp = [0, 1, 2].map((i) => meanOf(keys.map((k) => meanOf(r.tasks.filter((t) => t.topic === k && t.idx === i).map((t) => prf(t.scores, t.labels, P.tau).f1)))));
  console.log(`${name.padEnd(40)}${tier.padEnd(17)} ${f1(r.mAP)} ${f1(r.macroF1)} (${r.tau.toFixed(2)}) ${f1(r.cvAll)} ${f1(r.fixedF1)} | ${f1(p.accuracy)} ${f1(p.wronglyShown)} ${f1(p.wronglyHidden)} ${String(p.errors).padStart(4)} | ${Object.keys(p.perHalf).sort().map((h) => f1(p.perHalf[h].accuracy)).join(' ')} | ${[0, 1, 2].map((i) => f1(p.perPhrasing[i].accuracy)).join(' ')} | ${fp.map((x) => f1(x)).join(' ')}`);
  return r;
}
if (process.argv[1].endsWith('cmp.mjs')) {
  const data = devData();
  const which = process.argv[2] ?? 'tr';
  console.log(HEAD);
  if (which === 'tr') {
    const unk = await withoutTopics(data.kb, data.topics);
    for (const [name, patch] of [['transcript off', { transcript: { on: false } }], ['both sides', {}], ['above only', { transcript: { below: 0 } }], ['below only', { transcript: { above: 0 } }], ['both, neutral 3.8', { transcript: { neutral: 3.8 } }], ['both, beta .25', { transcript: { beta: 0.25 } }]]) {
      await line(name, 'watch+transcript', FINAL_ST, merge(FINAL_P, patch));
      await line(`${name} [unknown]`, 'watch+transcript', { ...FINAL_ST, lexicon: unk.lexicon }, merge(FINAL_P, patch), { kb: unk.kb, tag: 'unknown' });
    }
  }
  if (which === 'co') {
    for (const [name, patch] of [['comments off', {}], ...[3.8, 4.0, 4.2, 4.4, 4.6].flatMap((fl) => [0.5, 1].map((b) => [`comments floor ${fl} below ${b}`, { comments: { on: true, floor: fl, below: b } }]))]) await line(name, 'watch+all', FINAL_ST, merge(FINAL_P, patch));
  }
}
