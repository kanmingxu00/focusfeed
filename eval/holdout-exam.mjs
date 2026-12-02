/**
 * The final exam: every candidate pipeline, with its constants frozen, on topics that played no
 * part in designing it (and on the development topics for comparison).
 *
 * Usage: FOCUSFEED_HOLDOUT_DIR=<dir> node eval/holdout-exam.mjs [candidate-dir ...]
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeBaselineScorer, resolve as baselineResolve } from './lib/baseline.mjs';
import { ROOT } from './lib/embed.mjs';
import { pct } from './lib/metrics.mjs';
import { evaluateTier, loadSplit } from './lib/run.mjs';

const TIERS = ['card', 'card+channel', 'watch', 'watch+transcript', 'watch+all'];
const dirs = process.argv.slice(2).length
  ? process.argv.slice(2)
  : readdirSync(join(ROOT, 'eval/experiments')).filter((d) => d.startsWith('integrate-')).map((d) => join('eval/experiments', d));

const candidates = [
  // Today's scorer with the thresholds its own development run picked (card 2.67, watch 2.80) and today's resolution rule.
  { name: 'baseline (shipping)', makeScorer: makeBaselineScorer, resolve: baselineResolve, paramsFor: (tier) => ({ tau: tier.startsWith('card') ? 2.67 : 2.8, margin: 0.5 }) },
];
for (const dir of dirs) {
  const file = join(ROOT, dir, 'final.mjs');
  if (!existsSync(file)) { console.log(`(skipping ${dir}: no final.mjs)`); continue; }
  const mod = await import(pathToFileURL(file).href);
  candidates.push({ name: dir.split('/').pop(), makeScorer: mod.makeScorer, resolve: mod.resolve, paramsFor: () => mod.PARAMS });
}

for (const split of ['dev', 'holdout']) {
  const data = loadSplit(split);
  console.log(`\n================ ${split.toUpperCase()}: ${data.videos.length} videos, ${data.topics.length} topics, ${data.personas.length} personas x 3 phrasings ================`);
  console.log(`${'candidate'.padEnd(24)} ${'tier'.padEnd(17)} mAP    macroF1  | acc    shown  hidden | F1@fixed-tau`);
  for (const c of candidates) {
    for (const tier of TIERS) {
      const params = c.paramsFor(tier);
      const r = await evaluateTier(c.makeScorer, tier, data, { params, resolve: c.resolve });
      // topic-level F1 at the candidate's own frozen threshold (no tuning on this split)
      const byTopic = new Map();
      for (const row of r.scorer.perTopic) byTopic.set(row.phrase, row);
      const { videos, topics } = data;
      let f1sum = 0, n = 0;
      for (const topic of topics) for (const phrase of topic.phrasings) {
        const usable = videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
        const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
        if (!labels.some(Boolean)) continue;
        let tp = 0, fp = 0, fn = 0;
        usable.forEach((v, i) => { const shown = r.score(v, phrase) >= params.tau; if (shown && labels[i]) tp++; else if (shown) fp++; else if (labels[i]) fn++; });
        const p = tp + fp ? tp / (tp + fp) : 1, rec = tp + fn ? tp / (tp + fn) : 1;
        f1sum += p + rec ? (2 * p * rec) / (p + rec) : 0; n++;
      }
      console.log(`${c.name.padEnd(24)} ${tier.padEnd(17)} ${pct(r.scorer.mAP).padStart(5)}  ${pct(r.scorer.macroF1).padStart(6)}  | ${pct(r.personas.accuracy).padStart(5)}  ${pct(r.personas.wronglyShown).padStart(5)}  ${pct(r.personas.wronglyHidden).padStart(5)} | ${pct(f1sum / n).padStart(6)}`);
    }
  }
}
