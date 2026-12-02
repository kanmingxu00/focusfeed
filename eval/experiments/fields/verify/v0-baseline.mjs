// Baseline, card and watch only (same as node eval/baseline.mjs but restricted to two tiers).
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { printPerTopic, report } from '../../../lib/run.mjs';
const results = await report('baseline (shipping today)', makeBaselineScorer, { tiers: ['card', 'watch'] });
for (const r of results) printPerTopic(r);
