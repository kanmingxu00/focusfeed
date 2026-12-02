// Reference numbers for today's scoring. Usage: node eval/baseline.mjs [--split holdout] [--per-topic]
import { makeBaselineScorer } from './lib/baseline.mjs';
import { printPerTopic, report } from './lib/run.mjs';

const split = process.argv.includes('--split') ? process.argv[process.argv.indexOf('--split') + 1] : 'dev';
const results = await report('baseline (v1 scorer)', makeBaselineScorer, { split });
if (process.argv.includes('--per-topic')) for (const r of results.filter((x) => ['card', 'watch'].includes(x.tier))) printPerTopic(r);
