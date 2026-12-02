// Baseline on card and watch only (same as eval/baseline.mjs but two tiers), with per-topic output.
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { printPerTopic, report } from '../../../lib/run.mjs';
const results = await report('baseline (shipping today)', makeBaselineScorer, { tiers: ['card', 'watch'] });
for (const r of results) printPerTopic(r);
