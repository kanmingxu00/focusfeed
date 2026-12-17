import type { ChannelOverride, ClassifierConfig, OverrideMode, VideoMeta } from './types';

/** Normalises a channel identifier or name for comparison: case, whitespace, URL prefix and "@". */
export function normalizeChannelKey(value: string | undefined): string {
  if (!value) return '';
  let v = value.trim().toLowerCase();
  v = v.replace(/^https?:\/\/(www\.)?youtube\.com\//, '').replace(/^\/+/, '');
  v = v.replace(/^channel\//, '').replace(/^c\//, '').replace(/^user\//, '');
  v = v.split(/[/?#]/)[0] ?? '';
  return v.replace(/^@/, '').replace(/\s+/g, ' ');
}

/**
 * An identifier that names exactly one channel: its "UC…" id or its "@handle" (bare or in a link).
 * Display names do not: any channel can call itself anything.
 */
interface ChannelId {
  kind: 'id' | 'handle';
  value: string;
}

function channelId(raw: string | undefined): ChannelId | null {
  const v = raw?.trim() ?? '';
  // Exactly 24 characters, so that a bare handle typed without "@" that happens to start with "UC" is not taken for one.
  if (/^(?:https?:\/\/(?:www\.)?youtube\.com)?\/?(?:channel\/)?UC[\w-]{22}(?:[/?#]|$)/.test(v)) return { kind: 'id', value: normalizeChannelKey(v) };
  if (/^(?:https?:\/\/(?:www\.)?youtube\.com)?\/?@[^/?#\s]/.test(v)) return { kind: 'handle', value: normalizeChannelKey(v) };
  return null;
}

function channelIds(values: (string | undefined)[]): ChannelId[] {
  return values.map(channelId).filter((id): id is ChannelId => id !== null);
}

/** Stored overrides are not validated on load; anything but a list of strings counts as no aliases. */
function aliasesOf(override: ChannelOverride): string[] {
  return Array.isArray(override.aliases) ? override.aliases.filter((a): a is string => typeof a === 'string') : [];
}

function matches(override: ChannelOverride, videoIds: ChannelId[], name: string): boolean {
  const own = channelIds([override.key, ...aliasesOf(override)]);
  if (own.length === 0) {
    // Typed as plain text: a bare handle or a display name, so compared with both, as the user expects. Spaces do not
    // count: "Imagine Dragons" calls itself "ImagineDragons".
    const key = joined(normalizeChannelKey(override.key));
    return key !== '' && [name, ...videoIds.map((id) => id.value)].some((own) => joined(own) === key);
  }
  if (own.some((o) => videoIds.some((v) => v.kind === o.kind && v.value === o.value))) return true;
  // The same kind of identifier, but a different value: another channel, whatever it calls itself.
  if (own.some((o) => videoIds.some((v) => v.kind === o.kind))) return false;
  // Nothing to compare (the override knows only the "UC…" id, a card only the handle): the name saved with it decides.
  // For a typed handle that is the handle itself, so "@TaylorSwift" has to find "Taylor Swift", whose cards show none.
  const label = joined(normalizeChannelKey(override.label));
  return label !== '' && label === joined(name);
}

/** A name the way most handles are written: without spaces and the marks a handle may have in their place. */
function joined(name: string): string {
  return name.replace(/[\s._·-]+/g, '');
}

/**
 * The override for a video's channel. Identifiers decide wherever both sides have one of the same
 * kind, so a look-alike channel with the same name is not matched; names are used only for overrides
 * typed as a name, or when the two sides share no kind of identifier. A video shown under another channel than the
 * one it was uploaded to counts as either's, the shown one first.
 */
export function findChannelOverride(
  meta: Pick<VideoMeta, 'channel' | 'channelId' | 'handle' | 'shownAs'>,
  overrides: ChannelOverride[],
): ChannelOverride | undefined {
  const shown = meta.shownAs ? findChannelOverride({ ...meta.shownAs }, overrides) : undefined;
  if (shown) return shown;
  const ids = channelIds([meta.channelId, meta.handle]);
  const name = normalizeChannelKey(meta.channel);
  if (ids.length === 0 && name === '') return undefined;
  return overrides.find((o) => matches(o, ids, name));
}

/**
 * An override for the channel of a video the user is looking at, keyed by its most stable identifier
 * and carrying the others, so that it applies both on the watch page (which knows the "UC…" id) and on
 * feed cards (which know the "@handle"). Where the video is shown under another channel, that is the one the user
 * sees and the one on its cards: the override is for it, and carries the uploader's id, not its handle, which would
 * tell the two apart. Null when the video names no channel.
 */
export function channelOverrideFor(
  meta: Pick<VideoMeta, 'channel' | 'channelId' | 'handle' | 'shownAs'>,
  mode: OverrideMode,
): ChannelOverride | null {
  const { shownAs } = meta;
  const known = shownAs ? [shownAs.channelId, meta.channelId] : [meta.channelId, meta.handle];
  const ids = [...new Set(known.filter((v): v is string => Boolean(v)))];
  const name = shownAs?.channel ?? meta.channel;
  const key = ids[0] ?? name;
  if (!key) return null;
  const aliases = ids.slice(1);
  return { key, ...(aliases.length > 0 ? { aliases } : {}), label: name ?? key, mode };
}

export interface OverrideDecision {
  mode: OverrideMode;
  reason: 'video-override' | 'channel-override';
}

/** Explicit overrides win over semantics; a per-video override wins over a per-channel one. */
export function resolveOverride(
  meta: VideoMeta,
  config: Pick<ClassifierConfig, 'channelOverrides' | 'videoOverrides'>,
): OverrideDecision | undefined {
  const video = config.videoOverrides.find((o) => o.videoId === meta.videoId);
  if (video) return { mode: video.mode, reason: 'video-override' };
  const channel = findChannelOverride(meta, config.channelOverrides);
  if (channel) return { mode: channel.mode, reason: 'channel-override' };
  return undefined;
}
