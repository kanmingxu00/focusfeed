import { parseChannelUrl, parseVideoUrl } from '@/youtube/extract';

/** What the text typed into the overrides field refers to. */
export type OverrideTarget =
  | { kind: 'video'; videoId: string }
  | { kind: 'channel'; key: string }
  /** A link that leads to neither a YouTube video nor a channel. */
  | { kind: 'unknown-link' };

const SCHEME = /^https?:\/\//i;
/** A YouTube address typed or pasted without "https://". */
const BARE_YOUTUBE_LINK = /^(?:[a-z]+\.)?(?:youtube\.com|youtu\.be)(?:[/?#]|$)/i;
const VIDEO_ID = /^[\w-]{11}$/;

function parseLink(value: string): URL | null {
  try {
    return new URL(SCHEME.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
}

function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** "@handle", "UC…" id, or the name in an old-style /c/ or /user/ address. */
function channelKeyFrom(url: URL): string | undefined {
  const legacy = /^\/(?:c|user)\/([^/]+)/.exec(url.pathname)?.[1];
  return parseChannelUrl(url.pathname) ?? (legacy && decoded(legacy));
}

/**
 * Reads the overrides field by shape: only a link to a video is a video; any other text is a
 * channel's name or handle. (A bare video id is not accepted: channel names such as "3Blue1Brown"
 * look exactly like one.)
 */
export function parseOverrideInput(input: string): OverrideTarget | null {
  const value = input.trim();
  if (!value) return null;
  if (!SCHEME.test(value) && !BARE_YOUTUBE_LINK.test(value)) return { kind: 'channel', key: value };

  const url = parseLink(value);
  const host = url?.hostname.toLowerCase().replace(/^(?:www|m|music)\./, '');
  if (url && host === 'youtu.be') {
    const videoId = url.pathname.split('/')[1] ?? '';
    return VIDEO_ID.test(videoId) ? { kind: 'video', videoId } : { kind: 'unknown-link' };
  }
  if (!url || host !== 'youtube.com') return { kind: 'unknown-link' };

  const video = parseVideoUrl(url.href);
  if (video) return { kind: 'video', videoId: video.videoId };
  const key = channelKeyFrom(url);
  return key ? { kind: 'channel', key } : { kind: 'unknown-link' };
}
