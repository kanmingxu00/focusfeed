// Sanity check: on tiers without a transcript best.mjs must equal the shipping baseline exactly.
import { report } from '../../lib/run.mjs';
import { makeScorer } from './best.mjs';
await report('best.mjs on every tier (card and watch must equal the baseline: 73.8% / 74.9% cvMacroF1)', makeScorer, { tiers: ['card', 'watch', 'watch+transcript', 'watch+all'] });
