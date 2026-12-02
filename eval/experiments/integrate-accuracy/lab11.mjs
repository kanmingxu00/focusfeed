// Lab 11: structural constants re-checked on the combined pipeline (fixed constants, tau 3.5).
import { FINAL_P, FINAL_ST, HEAD, line } from './cmp.mjs';
console.log(HEAD);
const variants = [['final', {}], ['W 0.4', { W: 0.4 }], ['W 0.6', { W: 0.6 }], ['K_CROWD 5', { K_CROWD: 5 }], ['K_CROWD 20', { K_CROWD: 20 }], ['K_CEILING 2', { K_CEILING: 2 }], ['K_CEILING 5', { K_CEILING: 5 }], ['HINT 0.5', { HINT: 0.5 }], ['HINT 0.7', { HINT: 0.7 }],
  ['kb pen 0', { kbTermPenalty: 0 }], ['kb pen 0.02', { kbTermPenalty: 0.02 }], ['kb pen 0.04', { kbTermPenalty: 0.04 }], ['kb 6 terms, pen 0', { kbTermPenalty: 0, maxTerms: 6 }], ['kb 6 terms, pen .02', { kbTermPenalty: 0.02, maxTerms: 6 }], ['kb plain terms', { ctxTerms: false }], ['desc 300', { descriptionChars: 300 }], ['desc 1000', { descriptionChars: 1000 }]];
for (const tier of ['card+channel', 'watch+transcript']) for (const [name, st] of variants) await line(name, tier, { ...FINAL_ST, ...st }, FINAL_P);
