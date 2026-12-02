// Experiment 1 — online calibration: where should an anchor's mean/std come from?
import { adaptive } from './lib.mjs';
import { splitHalf } from './protocol.mjs';

const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const V = (name, options) => ({ name, build: (feed) => adaptive(feed, options) });
await splitHalf([
  V('baseline (static reference)', {}),
  V('static, clipped reference', { clip: true }),
  V('online feed stats', { calib: 'feed' }),
  V('online feed stats, clipped', { calib: 'feed', clip: true }),
  V('online pool ref+feed', { calib: 'pool' }),
  V('online pool ref+feed, clipped', { calib: 'pool', clip: true }),
], { seeds, title: 'online calibration' });
