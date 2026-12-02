import type { VideoMeta } from '@/engine/types';

export interface VideoRef {
  videoId: string;
  isShort: boolean;
}

const ID = /^[\w-]{11}$/;

/** Extracts the video a URL points to: /watch?v=, /shorts/, /live/, /embed/. */
export function parseVideoUrl(href: string, base = 'https://www.youtube.com'): VideoRef | null {
  let url: URL;
  try {
    url = new URL(href, base);
  } catch {
    return null;
  }
  if (url.pathname === '/watch') {
    const id = url.searchParams.get('v') ?? '';
    return ID.test(id) ? { videoId: id, isShort: false } : null;
  }
  const match = /^\/(shorts|live|embed)\/([\w-]{11})(?:[/?#]|$)/.exec(url.pathname);
  if (match) return { videoId: match[2]!, isShort: match[1] === 'shorts' };
  return null;
}

/**
 * Pages that play a video without naming it in their address: a clip (/clip/…) and a channel's
 * live stream (/@handle/live, /channel/UC…/live, /c/…/live, /user/…/live). Which video they play
 * is only known once the page has loaded it.
 */
export function isPlayerPage(href: string, base = 'https://www.youtube.com'): boolean {
  let url: URL;
  try {
    url = new URL(href, base);
  } catch {
    return false;
  }
  return /^\/clip\/[\w-]+\/?$/.test(url.pathname) || /^\/(?:@[^/]+|channel\/[\w-]+|c\/[^/]+|user\/[^/]+)\/live\/?$/.test(url.pathname);
}

/** "@handle" or "UC…" id from a channel URL. */
export function parseChannelUrl(href: string | null | undefined): string | undefined {
  if (!href) return undefined;
  const match = /\/(@[^/?#]+)|\/channel\/(UC[\w-]+)/.exec(href);
  if (!match) return undefined;
  try {
    return decodeURIComponent(match[1] ?? match[2]!);
  } catch {
    return match[1] ?? match[2];
  }
}

const TITLE_SELECTORS = [
  '#video-title',
  '#video-title-link',
  'h3[title]',
  '[class*="lockup-metadata-view-model"][class*="title"]',
  '[class*="shortsLockupViewModelHostMetadataTitle"]',
  '[class*="ShortsLockupViewModelHostMetadataTitle"]',
  'h3',
];

const CHANNEL_SELECTORS = [
  'ytd-channel-name #text',
  '#channel-name #text',
  '#channel-name',
  '[class*="content-metadata-view-model"] a[href^="/@"]',
  '[class*="content-metadata-view-model"][class*="metadata-text"]',
  'a[href^="/@"]',
];

function text(node: Element | null | undefined): string {
  return (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function firstText(root: Element, selectors: string[]): string {
  for (const selector of selectors) {
    const node = root.querySelector(selector);
    if (!node) continue;
    const value = (node.getAttribute('title') ?? '').trim() || text(node);
    if (value) return value;
  }
  return '';
}

/**
 * Reads what a recommendation card exposes about its video: its title and channel, which is all a
 * card is judged on (search results also show a description snippet; it is not read).
 * Returns null when the card does not (yet) link to a video. `title` may be
 * empty while YouTube is still rendering the card.
 */
export function extractVideo(item: Element): VideoMeta | null {
  let ref: VideoRef | null = null;
  let anchor: HTMLAnchorElement | null = null;
  for (const a of item.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    ref = parseVideoUrl(a.getAttribute('href') ?? '');
    if (ref) {
      anchor = a;
      break;
    }
  }
  if (!ref || !anchor) return null;

  const title = firstText(item, TITLE_SELECTORS) || (anchor.getAttribute('title') ?? '').trim();
  const channel = firstText(item, CHANNEL_SELECTORS);
  const channelLink = item.querySelector<HTMLAnchorElement>('a[href^="/@"], a[href^="/channel/"]');

  return {
    videoId: ref.videoId,
    title,
    channel: channel || undefined,
    channelId: parseChannelUrl(channelLink?.getAttribute('href')),
    isShort: ref.isShort || undefined,
  };
}

/** A JSON string value that follows `"name":` inside the player's microformat, decoded. */
function microformatString(html: string, name: string): string | undefined {
  const raw = new RegExp(`"playerMicroformatRenderer":\\{[\\s\\S]{0,20000}?"${name}":"((?:[^"\\\\]|\\\\.)*)"`).exec(html)?.[1];
  if (raw === undefined) return undefined;
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return undefined;
  }
}

/** Pulls `videoDetails` out of a watch page's HTML (fallback when the page bridge is silent). */
export function parseVideoDetailsFromHtml(html: string, videoId: string): VideoMeta | null {
  const start = html.indexOf('"videoDetails":');
  if (start === -1) return null;
  const open = html.indexOf('{', start);
  if (open === -1) return null;
  let depth = 0;
  let inString = false;
  for (let i = open; i < html.length && i < open + 200_000; i++) {
    const ch = html[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) {
      try {
        const details = JSON.parse(html.slice(open, i + 1)) as unknown;
        if (!details || typeof details !== 'object') return null;
        return detailsToMeta(
          { ...details, category: microformatString(html, 'category'), channelUrl: microformatString(html, 'ownerProfileUrl') },
          videoId,
        );
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** How many hashtags YouTube shows above a video's title. */
const SHOWN_HASHTAGS = 3;

/**
 * The hashtags YouTube shows above a video's title: the first few in its title and description.
 * Derived here rather than read from the watch-next data, which arrives later than the player's own
 * details: every source of a video's details then yields the same hashtags, and so the same verdict.
 */
export function hashtagsFrom(title: string, description = ''): string[] | undefined {
  const found = new Map<string, string>();
  for (const [, tag] of `${title}\n${description}`.matchAll(/(?:^|[^\p{L}\p{N}_&])(#[\p{L}\p{N}_]*\p{L}[\p{L}\p{N}_]*)/gu)) {
    const key = tag!.toLowerCase();
    if (!found.has(key)) found.set(key, tag!);
    if (found.size >= SHOWN_HASHTAGS) break;
  }
  return found.size > 0 ? [...found.values()] : undefined;
}

/** The "@handle" in a channel address such as "http://www.youtube.com/@name"; nothing for any other form. */
function handleFrom(channelUrl: unknown): string | undefined {
  const key = typeof channelUrl === 'string' ? parseChannelUrl(channelUrl) : undefined;
  return key?.startsWith('@') ? key : undefined;
}

export function detailsToMeta(details: unknown, videoId: string): VideoMeta | null {
  if (!details || typeof details !== 'object') return null;
  const d = details as Record<string, unknown>;
  if (d.videoId !== videoId || typeof d.title !== 'string' || !d.title) return null;
  const strings = (value: unknown) => (Array.isArray(value) ? value.filter((k): k is string => typeof k === 'string') : undefined);
  const description = typeof d.shortDescription === 'string' ? d.shortDescription : undefined;
  return {
    videoId,
    title: d.title,
    channel: typeof d.author === 'string' ? d.author : undefined,
    channelId: typeof d.channelId === 'string' ? d.channelId : undefined,
    handle: handleFrom(d.channelUrl),
    description,
    tags: strings(d.keywords),
    category: typeof d.category === 'string' ? d.category : undefined,
    hashtags: strings(d.hashtags) ?? hashtagsFrom(d.title, description),
  };
}

/** Field-wise merge of two descriptions of the same video; defined values in `b` win, longer lists win. */
export function mergeMeta(a: VideoMeta, b: VideoMeta): VideoMeta {
  const out: VideoMeta = { ...a };
  for (const [key, value] of Object.entries(b) as [keyof VideoMeta, unknown][]) {
    if (value === undefined || value === '') continue;
    const current = out[key];
    if (Array.isArray(value) && Array.isArray(current) && current.length > value.length) continue;
    (out as unknown as Record<string, unknown>)[key] = value;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Extra evidence: the same requests the watch page itself makes, parsed into plain text.
// ---------------------------------------------------------------------------------------------

const binary = (...parts: (string | number[])[]) =>
  btoa(parts.map((p) => (typeof p === 'string' ? p : String.fromCharCode(...p))).join(''));

/** Parameters of the transcript panel request for a video. */
export function transcriptParams(videoId: string): string {
  return binary([0xaa, 0x09, 0x0f, 0x0a, 0x0b], videoId, [0x18, 0x02]);
}

const SEGMENT = /"transcriptSegmentViewModel":\{[^{}]*?"simpleText":"((?:[^"\\]|\\.)*)"/g;

/** Transcript text found so far in a (possibly incomplete) transcript panel response body. */
export function transcriptFromPartialJson(body: string, maxLength = Infinity): string {
  let out = '';
  for (const match of body.matchAll(SEGMENT)) {
    let segment = '';
    try {
      segment = JSON.parse(`"${match[1]}"`) as string;
    } catch {
      continue;
    }
    out += (out ? ' ' : '') + segment.replace(/\s+/g, ' ').trim();
    if (out.length >= maxLength) break;
  }
  return out.slice(0, maxLength);
}

export interface FeedEntry {
  videoId: string;
  title: string;
  description: string;
}

const decodeXml = (text: string | undefined) =>
  (text ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');

/** A channel's latest uploads from its public RSS feed. */
export function parseChannelFeed(xml: string, limit = 15, maxDescription = 300): FeedEntry[] {
  const tag = (block: string, name: string) => decodeXml(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(block)?.[1]);
  const entries: FeedEntry[] = [];
  for (const [, block] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const title = tag(block!, 'title').trim();
    if (!title) continue;
    entries.push({
      videoId: tag(block!, 'yt:videoId').trim(),
      title,
      description: tag(block!, 'media:description').replace(/\s+/g, ' ').trim().slice(0, maxDescription),
    });
    if (entries.length >= limit) break;
  }
  return entries;
}
