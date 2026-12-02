// Sanity check: with no feed and default options, lib.mjs must reproduce the shipping baseline exactly.
import { report } from '../../lib/run.mjs';
import { adaptive } from './lib.mjs';
await report('adaptive lib, no adaptation (must equal baseline)', adaptive([]), { tiers: ['card', 'watch'] });
