// First pass: every fusion family on the watch tier, for bare vs title-prefixed supporting fields.
import { pathToFileURL } from "node:url";
import { evaluateTier, loadSplit } from '../../lib/run.mjs';
import { pct, prf } from '../../lib/metrics.mjs';
import { scorerFor } from './lib.mjs';
import { makeRule, SETS, fieldAgg } from './rules.mjs';

const data = loadSplit('dev');
const tier = process.argv[2] ?? 'watch';
const m = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

export async function row(label, rule, t = tier) {
  const r = await evaluateTier(scorerFor(rule), t, data);
  const s = r.scorer, p = r.personas;
  console.log(`${label.padEnd(44)} ${pct(s.mAP).padStart(6)} ${pct(s.macroF1).padStart(6)} ${pct(s.cvMacroF1).padStart(6)} ${pct(s.oracleMacroF1).padStart(6)} | ${pct(p.accuracy).padStart(6)} ${pct(p.wronglyShown).padStart(6)} ${pct(p.wronglyHidden).padStart(6)} | tau ${s.tau.toFixed(2)}`);
  return r;
}
const head = () => console.log(`${'rule'.padEnd(44)}    mAP  macF1   cvF1 oracle |    acc  shown hidden`);

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(`\n=== tier ${tier} ===`); head();
  await row('title only', makeRule('title'));
  await row('comp only (early fusion)', (ev) => ev.comp?.[0] ?? ev.title[0]);
  await row('baseline = max(title, comp)', makeRule('max', {}, SETS.comp));
  for (const [setName, fields] of Object.entries({ bare: SETS.bare, prefixed: SETS.prefixed })) {
    console.log(`--- supporting fields: ${setName} (${fields.join(', ')}) ---`);
    await row('max', makeRule('max', {}, fields));
    await row('mean', makeRule('mean', {}, fields));
    await row('top-2 mean', makeRule('top2', {}, fields));
    await row('top-3 mean', makeRule('top3', {}, fields));
    await row('second best', makeRule('second', {}, fields));
    await row('soft mean T=1', makeRule('softmean', { T: 1 }, fields));
    await row('anchorMax w=1 cap=1.5', makeRule('anchorMax', { w: 1, cap: 1.5 }, fields));
    await row('anchorMax w=0.5 cap=inf', makeRule('anchorMax', { w: 0.5 }, fields));
    await row('anchorMax w=0.5 cap=1.5', makeRule('anchorMax', { w: 0.5, cap: 1.5 }, fields));
    await row('anchorTop2 w=1 cap=inf', makeRule('anchorTop2', { w: 1 }, fields));
    await row('anchorTop2 w=1 cap=1.5', makeRule('anchorTop2', { w: 1, cap: 1.5 }, fields));
    await row('anchorTop2 w=0.5 cap=1.5', makeRule('anchorTop2', { w: 0.5, cap: 1.5 }, fields));
    await row('anchorMean w=0.5 (two-sided, unbounded)', makeRule('anchorMean', { w: 0.5 }, fields));
    await row('anchorMean w=0.5 ±1.5', makeRule('anchorMean', { w: 0.5, up: 1.5 }, fields));
    await row('anchorTop2Sym w=0.5 (two-sided)', makeRule('anchorTop2Sym', { w: 0.5 }, fields));
    await row('anchorTop2Sym w=0.5 ±1.5', makeRule('anchorTop2Sym', { w: 0.5, up: 1.5 }, fields));
    await row('anchorTop2Sym w=0.67 ±2', makeRule('anchorTop2Sym', { w: 0.67, up: 2 }, fields));
    await row('noisy-OR mu=3 T=1', makeRule('noisyOr', { mu: 3, T: 1 }, fields));
    await row('noisy-OR mu=3 T=1 pcap=.5', makeRule('noisyOr', { mu: 3, T: 1, pcap: 0.5 }, fields));
    await row('noisy-OR mu=3 T=2', makeRule('noisyOr', { mu: 3, T: 2 }, fields));
  }
}
