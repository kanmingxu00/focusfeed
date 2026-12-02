import { relevanceBar } from '@/engine/resolution';
import { DEFAULT_THRESHOLD, THRESHOLD_MAX, THRESHOLD_MIN, type Settings, type TopicList } from '@/shared/settings';

export type StrictnessLabel = 'Relaxed' | 'Balanced' | 'Strict' | 'Very strict';

/** Where a threshold sits between the default (0) and the two ends of the slider (-1 and 1). */
function position(threshold: number): number {
  const reach = threshold < DEFAULT_THRESHOLD ? DEFAULT_THRESHOLD - THRESHOLD_MIN : THRESHOLD_MAX - DEFAULT_THRESHOLD;
  return reach > 0 ? (threshold - DEFAULT_THRESHOLD) / reach : 0;
}

/**
 * Names a strictness. The bands are measured from the default towards each end of the slider rather
 * than at fixed scores, so whatever the score scale is tuned to, the default reads "Balanced" and the
 * two ends read "Relaxed" and "Very strict".
 */
export function strictnessLabel(threshold: number): StrictnessLabel {
  const at = position(threshold);
  if (at < -1 / 3) return 'Relaxed';
  if (at <= 1 / 3) return 'Balanced';
  return at <= 2 / 3 ? 'Strict' : 'Very strict';
}

/** Only "never show me" topics: everything is shown except what matches one of them. */
export function isBlocklistOnly(settings: Pick<Settings, 'allow' | 'block'>): boolean {
  return settings.allow.length === 0 && settings.block.length > 0;
}

/**
 * The relevance a topic on each list has to reach to count at this strictness. Without "show me"
 * topics the engine turns the scale round for the "never show me" list, so that stricter still
 * means "hides more". Taken from the engine's own rule so that the two cannot drift apart.
 */
export function relevanceBars(settings: Pick<Settings, 'allow' | 'block' | 'threshold'>): Record<TopicList, number> {
  const options = { whitelist: settings.allow.length > 0, threshold: settings.threshold };
  return { allow: relevanceBar('allow', options), block: relevanceBar('block', options) };
}
