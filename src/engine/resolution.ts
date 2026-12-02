import { DEFAULT_THRESHOLD } from './params';
import type { TopicMatch, VerdictReason } from './types';

/**
 * Whitelist / blacklist resolution: "the best match wins, and the never-show list wins ties".
 *
 *  - Blocklist-only mode (no "show me" topics): hide exactly the videos that match a "never show me" topic.
 *  - Whitelist mode: show a video only if it matches a "show me" topic, and that match is stronger than
 *    its best "never show me" match. Both lists are scored the same way, on the same scale.
 *
 * Why not an absolute veto, where any never-show match above the threshold hides the video? Blacklists
 * are mostly carve-outs right next to a whitelist topic ("investing" but not "crypto"), and neighbouring
 * topics always score a little against each other. Measured on real videos, an absolute veto makes the
 * same useful blocks with three to seven times as many wrong ones. A safety margin on top of "wins ties"
 * buys about one more useful block for every two wrong ones, so there is none.
 */

export interface Resolution {
  allowed: boolean;
  reason: VerdictReason;
}

/**
 * The strictness slider means "hides more" in both modes: it raises the bar a video must clear to be
 * shown in whitelist mode, and lowers the bar for hiding one in blocklist-only mode.
 */
export function blockOnlyThreshold(threshold: number): number {
  return 2 * DEFAULT_THRESHOLD - threshold;
}

/** The score a topic on each list is measured against: the bar its close calls are centred on. */
export function relevanceBar(list: 'allow' | 'block', options: { whitelist: boolean; threshold: number }): number {
  return list === 'block' && !options.whitelist ? blockOnlyThreshold(options.threshold) : options.threshold;
}

/** The decision from the two lists' best scores (-Infinity when a list has no topics). */
export function isShown(allowScore: number, blockScore: number, options: { whitelist: boolean; threshold: number }): boolean {
  if (!options.whitelist) return blockScore < blockOnlyThreshold(options.threshold);
  return allowScore >= options.threshold && allowScore > blockScore;
}

export function resolveTopics(allow: TopicMatch | null, block: TopicMatch | null, options: { whitelist: boolean; threshold: number }): Resolution {
  const a = allow?.score ?? -Infinity;
  const b = block?.score ?? -Infinity;

  if (!options.whitelist) return isShown(a, b, options) ? { allowed: true, reason: 'not-blocked' } : { allowed: false, reason: 'blocked-topic' };
  if (isShown(a, b, options)) return { allowed: true, reason: 'match' };
  // Hidden. Name the never-show topic when it is what decided: it beat a match, or matched on its own.
  const blockDecided = b >= a && (a >= options.threshold || b >= options.threshold);
  return { allowed: false, reason: blockDecided ? 'blocked-topic' : 'no-match' };
}
