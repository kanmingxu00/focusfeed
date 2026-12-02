// Second pass with the steadier evaluator: all-splits cv, per-topic AP.
import { evidenceFor, summarize, tasksFor, p1, data } from './evalx.mjs';
import { makeRule, SETS, fieldAgg } from './rules.mjs';
import { avg, topk, max } from './lib.mjs';

const tier = process.argv[2] ?? 'watch';
const B = await evidenceFor(tier);
const keys = data.topics.map((t) => t.key);
const short = { 'system-design': 'sysd', programming: 'prog', 'tech-news': 'news', 'piano-performance': 'pian', guitar: 'guit', 'learn-chinese': 'chin', 'learn-spanish': 'span', 'personal-finance': 'fin', crypto: 'cryp', cooking: 'cook', mukbang: 'mukb', basketball: 'bask' };
console.log(`\n=== ${tier} ===\n${'rule'.padEnd(46)}  mAP  macF1 cvAll oracle  tau | AP per topic: ${keys.map((k) => short[k].padStart(4)).join(' ')}`);
export function show(label, rule) {
  const s = summarize(tasksFor((v, p) => rule(B.evidence(v, p))));
  console.log(`${label.padEnd(46)} ${p1(s.mAP)} ${p1(s.macroF1)} ${p1(s.cvAll)} ${p1(s.oracle)} ${s.tau.toFixed(2).padStart(5)} | ${keys.map((k) => (s.perTopic[k].ap * 100).toFixed(0).padStart(4)).join(' ')}`);
  return s;
}
const all = (ev, fields) => fields.flatMap((f) => ev[f] ?? []);
show('title only', makeRule('title'));
show('comp only', (ev) => ev.comp?.[0] ?? ev.title[0]);
show('baseline max(title, comp)', makeRule('max', {}, SETS.comp));
show('mean(title, comp)', makeRule('mean', {}, SETS.comp));
for (const [setName, fields] of Object.entries({ bare: SETS.bare, prefixed: SETS.prefixed, 'bare+comp': [...SETS.bare, 'comp'], 'prefixed+comp': [...SETS.prefixed, 'comp'] })) {
  console.log(`--- ${setName} ---`);
  for (const name of ['max', 'mean', 'top2', 'top3', 'second', 'softmean']) show(name, makeRule(name, {}, fields));
  show('anchorMax w=.5', makeRule('anchorMax', { w: 0.5 }, fields));
  show('anchorMax w=.5 cap 1.5', makeRule('anchorMax', { w: 0.5, cap: 1.5 }, fields));
  show('anchorTop2 w=1', makeRule('anchorTop2', { w: 1 }, fields));
  show('anchorTop2 w=1 cap 2', makeRule('anchorTop2', { w: 1, cap: 2 }, fields));
  show('anchorTop2Sym w=.5', makeRule('anchorTop2Sym', { w: 0.5 }, fields));
  show('anchorMean w=.5', makeRule('anchorMean', { w: 0.5 }, fields));
  show('noisyOr mu3 T1', makeRule('noisyOr', { mu: 3, T: 1 }, fields));
}
