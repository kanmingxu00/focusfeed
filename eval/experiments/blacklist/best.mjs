/**
 * Track "blacklist": how to combine "Show me" (allow) and "Never show me" (block) topics.
 *
 * Recommendation — "best match wins, the block list wins ties":
 *
 *   a = best allow score, b = best block score (both from the same scorer, same scale)
 *   whitelist mode (>= 1 allow topic):  show  iff  a >= tau  and  a - b > MARGIN
 *   blocklist-only mode (no allow topic): hide iff  b >= tauBlockOnly        (default tauBlockOnly = tau)
 *
 * The block list has no threshold of its own in whitelist mode: a never-show topic hides a video exactly when it
 * explains the video at least as well as the best show-me topic (minus a small tie-break margin). See NOTES.md.
 *
 * The scorer is deliberately the shipping baseline: this track changes the resolution rule only, so the numbers
 * printed here are directly comparable with the reference table. Run from the project root:
 *   node eval/experiments/blacklist/best.mjs
 */
import { fileURLToPath } from 'node:url';
import { makeBaselineScorer } from '../../lib/baseline.mjs';

/** Tie-break margin in score units (the baseline's z-like scale, where the default threshold is about 2.7). */
export const MARGIN = 0.25;

/** The scorer this track evaluates with (harness contract). */
export const makeScorer = makeBaselineScorer;

/** Harness contract: ({ allow: number[], block: number[] }, params) => boolean (true = show). */
export function resolve({ allow, block }, { tau, margin = MARGIN, tauBlockOnly = tau }) {
  return decide({ allow, block }, { tau, margin, tauBlockOnly }).show;
}

/** Same rule, with the reason the debug label needs. `allow`/`block` are score arrays in list order. */
export function decide({ allow, block }, { tau, margin = MARGIN, tauBlockOnly = tau }) {
  const arg = (xs) => xs.reduce((best, x, i) => (x > xs[best] ? i : best), 0);
  const ai = allow.length ? arg(allow) : -1, bi = block.length ? arg(block) : -1;
  const a = ai >= 0 ? allow[ai] : null, b = bi >= 0 ? block[bi] : -Infinity;
  if (a === null) {
    return b >= tauBlockOnly ? { show: false, reason: 'blocked-topic', blockIndex: bi } : { show: true, reason: 'not-blocked' };
  }
  if (a < tau) return { show: false, reason: b >= tau && b >= a - margin ? 'blocked-topic' : 'no-match', allowIndex: ai, blockIndex: bi };
  if (b >= a - margin) return { show: false, reason: 'blocked-topic', allowIndex: ai, blockIndex: bi, lostBy: b - a + margin };
  return { show: true, reason: 'match', allowIndex: ai, wonBy: a - b - margin };
}

/**
 * The single user-facing strictness slider. `strictness` is an offset in score units (0 = default, positive =
 * stricter, suggested range -1 .. +1); tau0 is the scorer's default threshold.
 *   whitelist mode:      the allow threshold rises with strictness; the margin does not move.
 *   blocklist-only mode: the block threshold FALLS with strictness, so "stricter" always means "hides more".
 */
export function thresholds(tau0, strictness = 0) {
  return { tau: tau0 + strictness, margin: MARGIN, tauBlockOnly: tau0 - strictness };
}

/** A decision worth spending a request on (channel feed / comments / transcript): the two lists nearly tie. */
export const CLOSE_CALL_BAND = 0.5;
export function isCloseCall({ allow, block }, { tau, margin = MARGIN }) {
  if (!allow.length || !block.length) return false;
  const a = Math.max(...allow), b = Math.max(...block);
  return a >= tau && Math.abs(a - b - margin) < CLOSE_CALL_BAND;
}

/** Parameter candidates for report(): only the global threshold is tuned (same offsets as the harness default grid). */
export function grid(tau) {
  return [-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6].map((dt) => ({ tau: tau + dt, margin: MARGIN, tauBlockOnly: tau + dt }));
}
export const params = (tau) => ({ tau, margin: MARGIN, tauBlockOnly: tau });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { report } = await import('../../lib/run.mjs');
  const { scoreTier } = await import('./common.mjs');
  const TIERS = ['card', 'watch'];
  console.log('REFERENCE: baseline scorer + shipping rule (block must reach tau and be within 0.5 of the allow score), harness default grid');
  await report('baseline scorer, shipping resolve', makeScorer, { tiers: TIERS });
  const taus = {};
  for (const tier of TIERS) taus[tier] = (await scoreTier(makeScorer, tier)).scorer.tau;
  console.log('\nRECOMMENDED: best match wins, block list wins ties (margin 0.25); only tau is tuned, cross-validated across persona halves');
  for (const tier of TIERS) await report(`blacklist/best — a >= tau and a - b > ${MARGIN}`, makeScorer, { tiers: [tier], resolve, grid: grid(taus[tier]) });
  console.log('\nRECOMMENDED, nothing tuned on personas: tau fixed at the scorer\'s own topic-level threshold');
  for (const tier of TIERS) await report(`blacklist/best — fixed tau ${taus[tier].toFixed(2)}, margin ${MARGIN}`, makeScorer, { tiers: [tier], resolve, params: params(taus[tier]) });
}
