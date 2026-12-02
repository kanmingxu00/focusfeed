/**
 * Candidate rules for combining "Show me" (allow) and "Never show me" (block) scores.
 * Every rule has the harness signature ({ allow: number[], block: number[] }, params) => boolean (true = show).
 * a = best allow score, b = best block score. All offsets are relative to the slider threshold tau, so a
 * rule is fully described by a few numbers that do not depend on the scorer's absolute scale.
 *
 * Blocklist-only mode (no allow topics) is handled identically by every rule: hide iff b >= tau + dOnly.
 */
const best = (xs) => (xs.length ? Math.max(...xs) : -Infinity);

function blockOnly(b, { tau, dOnly = 0 }) { return !(b >= tau + dOnly); }

/** Ignore the block list entirely (lower bound: what the block list is worth). */
export function none({ allow, block }, p) {
  if (!allow.length) return true;
  return best(allow) >= p.tau;
}

/** Absolute veto: hide if any block topic reaches its threshold tau + db (db = 0: same threshold as allow). */
export function veto({ allow, block }, p) {
  const b = best(block);
  if (!allow.length) return blockOnly(b, p);
  return best(allow) >= p.tau && !(b >= p.tau + (p.db ?? 0));
}

/** Shipping rule: block must reach tau + db AND be within `margin` of the best allow score. */
export function comparative({ allow, block }, p) {
  const b = best(block);
  if (!allow.length) return blockOnly(b, p);
  const a = best(allow);
  return a >= p.tau && !(b >= p.tau + (p.db ?? 0) && b >= a - p.margin);
}

/** Pure difference: show iff a >= tau and a - b > margin (no separate block threshold). */
export function difference({ allow, block }, p) {
  const b = best(block);
  if (!allow.length) return blockOnly(b, p);
  const a = best(allow);
  return a >= p.tau && !(b >= a - p.margin);
}

/** Ratio: hide when b >= rho * a (scores are z-like and a >= tau > 0 here, so the ratio is well defined). */
export function ratio({ allow, block }, p) {
  const b = best(block);
  if (!allow.length) return blockOnly(b, p);
  const a = best(allow);
  return a >= p.tau && !(b >= p.rho * a);
}

/**
 * Two-zone ("winner takes it, sure block always wins"):
 *   hide if b >= a - margin            (the block topic explains the video at least as well as the allow topic)
 *   or  if b >= tau + dSure            (the video is unmistakably the blocked topic, whatever else it is)
 */
export function twoZone({ allow, block }, p) {
  const b = best(block);
  if (!allow.length) return blockOnly(b, p);
  const a = best(allow);
  return a >= p.tau && !(b >= a - p.margin || b >= p.tau + p.dSure);
}

/** Soft penalty: the block score above its own floor is subtracted from the allow score before thresholding. */
export function penalty({ allow, block }, p) {
  const b = best(block);
  if (!allow.length) return blockOnly(b, p);
  const a = best(allow);
  return a - p.lambda * Math.max(0, b - (p.tau + p.db)) >= p.tau;
}

const cross = (...lists) => lists.reduce((acc, [key, values]) => acc.flatMap((o) => values.map((v) => ({ ...o, [key]: v }))), [{}]);

/** Parameter grids, all relative to tau (dTau lets the harness also move tau). */
export function gridFor(name, tau, dTaus = [0]) {
  const taus = ['tau', dTaus.map((d) => tau + d)];
  const dOnly = ['dOnly', [-1.5, -1.25, -1, -0.75, -0.5, -0.25, 0, 0.25, 0.5]];
  switch (name) {
    case 'none': return cross(taus);
    case 'veto': return cross(taus, ['db', [0]], dOnly);
    case 'veto+db': return cross(taus, ['db', [-1.5, -1, -0.5, -0.25, 0, 0.25, 0.5, 1, 1.5, 2]], dOnly);
    case 'comparative': return cross(taus, ['db', [-1.5, -1, -0.5, 0, 0.5, 1]], ['margin', [-0.5, 0, 0.25, 0.5, 0.75, 1, 1.5, 2]], dOnly);
    case 'comparative(db=0)': return cross(taus, ['db', [0]], ['margin', [-0.5, 0, 0.25, 0.5, 0.75, 1, 1.5, 2]], dOnly);
    case 'difference': return cross(taus, ['margin', [-1, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1, 1.5, 2]], dOnly);
    case 'ratio': return cross(taus, ['rho', [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25]], dOnly);
    case 'twoZone': return cross(taus, ['margin', [-0.5, 0, 0.25, 0.5, 1]], ['dSure', [0.5, 1, 1.5, 2, 3]], dOnly);
    case 'penalty': return cross(taus, ['db', [-1.5, -1, -0.5, 0]], ['lambda', [0.5, 1, 2]], dOnly);
    default: throw new Error(name);
  }
}

export const RULES = {
  none, veto, 'veto+db': veto, comparative, 'comparative(db=0)': comparative, difference, ratio, twoZone, penalty,
};
