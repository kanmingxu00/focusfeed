import { DEFAULT_THRESHOLD, THRESHOLD_MAX, THRESHOLD_MIN, THRESHOLD_STEP } from '@/engine/params';
import type { ChannelOverride, ClassifierConfig, VideoOverride } from '@/engine/types';

export type Device = 'wasm' | 'webgpu';

export interface Settings {
  /**
   * The user has read what Guestlist reads and where it is processed, and chose to start.
   * Nothing on YouTube is read or filtered before this is true.
   */
  consent: boolean;
  /** Master switch. */
  enabled: boolean;
  /** Topics the user wants to see, exactly as typed ("Show me"). */
  allow: string[];
  /** Topics the user never wants to see, exactly as typed ("Never show me"). */
  block: string[];
  /** Minimum relevance score. Higher = stricter. */
  threshold: number;
  disableShorts: boolean;
  debug: boolean;
  device: Device;
  /** When a decision is too close to call, look up more evidence from YouTube (a channel's recent uploads, the start of a transcript). */
  deepCheck: boolean;
  /** The block screen offers the named topics a hidden video is about, to add to "show me" with one tap. Off unless chosen. */
  suggestTopics: boolean;
  channelOverrides: ChannelOverride[];
  videoOverrides: VideoOverride[];
}

export { DEFAULT_THRESHOLD, THRESHOLD_MAX, THRESHOLD_MIN, THRESHOLD_STEP };

export const MAX_TOPICS = 40;
export const MAX_TOPIC_LENGTH = 80;

export const DEFAULT_SETTINGS: Settings = {
  consent: false,
  enabled: true,
  allow: [],
  block: [],
  threshold: DEFAULT_THRESHOLD,
  disableShorts: false,
  debug: false,
  device: 'wasm',
  deepCheck: true,
  suggestTopics: false,
  channelOverrides: [],
  videoOverrides: [],
};

const KEY = 'settings';

const topicKey = (topic: string) => topic.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Turns free text into a clean topic list: split on commas, semicolons and new lines
 * (including the full-width forms a Chinese or Japanese keyboard types), trim, collapse
 * whitespace, drop duplicates (case-insensitive) and cut over-long entries.
 */
export const TOPIC_SEPARATOR = /[,;\n，；、]/;

export function parseTopics(input: string | readonly string[]): string[] {
  const parts = (typeof input === 'string' ? [input] : [...input]).flatMap((part) => String(part ?? '').split(TOPIC_SEPARATOR));
  const seen = new Set<string>();
  const topics: string[] = [];
  for (const part of parts) {
    const topic = part.trim().replace(/\s+/g, ' ').slice(0, MAX_TOPIC_LENGTH).trim();
    const key = topicKey(topic);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    topics.push(topic);
    if (topics.length >= MAX_TOPICS) break;
  }
  return topics;
}

/** Adds topics to a list, keeping the first spelling of each. */
export function addTopics(list: readonly string[], input: string | readonly string[]): string[] {
  return parseTopics([...list, ...parseTopics(input)]);
}

export function removeTopic(list: readonly string[], topic: string): string[] {
  const key = topicKey(topic);
  return list.filter((t) => topicKey(t) !== key);
}

export type TopicList = 'allow' | 'block';

/** Whether a list holds a topic, ignoring case and spacing. */
export const hasTopic = (list: readonly string[], topic: string) => removeTopic(list, topic).length < list.length;
const otherList = (list: TopicList): TopicList => (list === 'allow' ? 'block' : 'allow');

/**
 * Adds topics to one of the two lists. A topic is never on both, so anything added to one
 * list leaves the other; `moved` names the topics that changed sides.
 */
export function addToList<S extends Pick<Settings, 'allow' | 'block'>>(
  settings: S,
  list: TopicList,
  input: string | readonly string[],
): { settings: S; moved: string[] } {
  const other = otherList(list);
  const topics = parseTopics(input);
  const target = addTopics(settings[list], topics);
  const moved = topics.filter((topic) => hasTopic(target, topic) && hasTopic(settings[other], topic));
  const rest = moved.reduce<string[]>((items, topic) => removeTopic(items, topic), settings[other]);
  return { settings: { ...settings, [list]: target, [other]: rest }, moved };
}

/**
 * Adds topics to one list and leaves the other untouched: a topic that is on the other list stays
 * there and is returned in `kept`. For text the user did not confirm (a half-typed topic committed
 * because its page went away): nobody is there to see a topic change sides, so none does.
 * Adding the same text again changes nothing.
 */
export function addWithoutMoving<S extends Pick<Settings, 'allow' | 'block'>>(
  settings: S,
  list: TopicList,
  input: string | readonly string[],
): { settings: S; kept: string[] } {
  const taken = settings[otherList(list)];
  const topics = parseTopics(input);
  const kept = topics.filter((topic) => hasTopic(taken, topic));
  const free = topics.filter((topic) => !hasTopic(taken, topic));
  return { settings: { ...settings, [list]: addTopics(settings[list], free) }, kept };
}

export function normalizeSettings(raw: unknown): Settings {
  const input = raw && typeof raw === 'object' ? (raw as Partial<Settings> & { topics?: unknown }) : {};
  const s = { ...DEFAULT_SETTINGS, ...input };
  // v1 stored `topics: { name, hints }[]` and measured strictness on another scale: its topics carry over,
  // its strictness does not. Related terms are now derived automatically.
  const fromV1 = Array.isArray(input.topics) && !Array.isArray(input.allow);
  const threshold = !fromV1 && Number.isFinite(s.threshold) ? s.threshold : DEFAULT_THRESHOLD;

  const legacy = Array.isArray(input.topics)
    ? input.topics.map((t) => (t && typeof t === 'object' ? String((t as { name?: unknown }).name ?? '') : ''))
    : [];
  const allow = parseTopics([...(Array.isArray(input.allow) ? input.allow.map(String) : []), ...legacy]);
  const allowKeys = new Set(allow.map(topicKey));
  // A topic cannot be on both lists; the whitelist entry is the one the user most plausibly meant to keep.
  const block = parseTopics(Array.isArray(input.block) ? input.block.map(String) : []).filter((t) => !allowKeys.has(topicKey(t)));

  return {
    consent: s.consent === true,
    enabled: Boolean(s.enabled),
    allow,
    block,
    threshold: Math.min(THRESHOLD_MAX, Math.max(THRESHOLD_MIN, threshold)),
    disableShorts: Boolean(s.disableShorts),
    debug: Boolean(s.debug),
    device: s.device === 'webgpu' ? 'webgpu' : 'wasm',
    deepCheck: s.deepCheck !== false,
    suggestTopics: s.suggestTopics === true,
    channelOverrides: Array.isArray(s.channelOverrides) ? s.channelOverrides : [],
    videoOverrides: Array.isArray(s.videoOverrides) ? s.videoOverrides : [],
  };
}

export async function loadSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(KEY);
  return normalizeSettings(stored[KEY]);
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [KEY]: settings });
}

/** Read-modify-write helper. */
export async function updateSettings(patch: (current: Settings) => Settings): Promise<Settings> {
  const next = normalizeSettings(patch(await loadSettings()));
  await saveSettings(next);
  return next;
}

export function watchSettings(listener: (settings: Settings) => void): () => void {
  const handler = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && changes[KEY]) listener(normalizeSettings(changes[KEY].newValue));
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}

/**
 * How filtering behaves:
 *  - 'whitelist'  there is at least one "show me" topic: only matching videos are shown
 *                 (and "never show me" topics carve exceptions out of them)
 *  - 'blocklist'  only "never show me" topics: everything is shown except what matches them
 *  - 'off'        not started, disabled, or nothing configured yet
 */
export type FilterMode = 'off' | 'whitelist' | 'blocklist';

export function filterMode(settings: Pick<Settings, 'consent' | 'enabled' | 'allow' | 'block'>): FilterMode {
  if (!settings.consent || !settings.enabled) return 'off';
  if (settings.allow.length > 0) return 'whitelist';
  return settings.block.length > 0 ? 'blocklist' : 'off';
}

export function isFilteringActive(settings: Pick<Settings, 'consent' | 'enabled' | 'allow' | 'block'>): boolean {
  return filterMode(settings) !== 'off';
}

export function toClassifierConfig(settings: Settings): ClassifierConfig {
  return {
    allow: settings.allow,
    block: settings.block,
    threshold: settings.threshold,
    channelOverrides: settings.channelOverrides,
    videoOverrides: settings.videoOverrides,
  };
}

export function upsertVideoOverride(list: VideoOverride[], entry: VideoOverride): VideoOverride[] {
  return [entry, ...list.filter((o) => o.videoId !== entry.videoId)];
}

export function upsertChannelOverride(list: ChannelOverride[], entry: ChannelOverride): ChannelOverride[] {
  const key = entry.key.trim().toLowerCase();
  return [entry, ...list.filter((o) => o.key.trim().toLowerCase() !== key)];
}
