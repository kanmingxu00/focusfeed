import type { VideoMeta } from '@/engine/types';
import type { ChannelRef } from './bridge-protocol';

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
 * Pages that play a video without naming it in their address, or name a whole row of them: a clip
 * (/clip/…), a channel's live stream (/@handle/live, /channel/UC…/live, /c/…/live, /user/…/live), a
 * playlist started from its beginning (/watch?list=…, which YouTube turns into /watch?v=&list=…), and
 * "Play all" on a channel's page (/watch_videos?video_ids=…). Which video they play is only known once
 * the page has loaded it.
 */
export function isPlayerPage(href: string, base = 'https://www.youtube.com'): boolean {
  let url: URL;
  try {
    url = new URL(href, base);
  } catch {
    return false;
  }
  if (url.pathname === '/watch') return !ID.test(url.searchParams.get('v') ?? '');
  return /^\/(?:clip\/[\w-]+|watch_videos|(?:@[^/]+|channel\/[\w-]+|c\/[^/]+|user\/[^/]+)\/live)\/?$/.test(url.pathname);
}

/**
 * What tells one page that plays a video from the next: its path, and the video, list or row of videos it was
 * given. The rest of the address does not count, since YouTube rewrites it once the page has loaded.
 */
export function playerPageKey(href: string, base = 'https://www.youtube.com'): string | null {
  try {
    const { pathname, searchParams } = new URL(href, base);
    return [pathname, ...['v', 'list', 'video_ids'].map((name) => searchParams.get(name) ?? '')].join(' ').trimEnd();
  } catch {
    return null;
  }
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

/** The first link of a card that leads to a video, and the list it opens the video in, if any. */
function videoLink(card: Element): { ref: VideoRef; anchor: Element; playlistId?: string } | null {
  for (const anchor of card.querySelectorAll('a[href]')) {
    const href = anchor.getAttribute('href') ?? '';
    const ref = parseVideoUrl(href);
    if (ref) return { ref, anchor, playlistId: /[?&]list=([\w-]+)/.exec(href)?.[1] };
  }
  return null;
}

/** The video a card links to right now: the one `extractVideo` reads, without the rest of its work. */
export function linkedVideoId(card: Element): string | null {
  return videoLink(card)?.ref.videoId ?? null;
}

/** The ids YouTube's own data may know a card by: a playlist's card goes by the list in its link, any other by the video. */
export function idsOf({ playlistId, videoId }: Pick<VideoMeta, 'playlistId' | 'videoId'>): string[] {
  return playlistId ? [playlistId, videoId] : [videoId];
}

/** The same, read from a card. */
export function linkedIds(card: Element): string[] {
  const link = videoLink(card);
  return link ? idsOf({ playlistId: link.playlistId, videoId: link.ref.videoId }) : [];
}

/**
 * Reads what a recommendation card exposes about its video: its title and channel, which is all a
 * card is judged on (search results also show a description snippet; it is not read).
 * Returns null when the card does not (yet) link to a video. `title` may be
 * empty while YouTube is still rendering the card.
 */
export function extractVideo(item: Element): VideoMeta | null {
  const link = videoLink(item);
  if (!link) return null;
  const { ref, anchor, playlistId } = link;

  const title = firstText(item, TITLE_SELECTORS) || (anchor.getAttribute('title') ?? '').trim();
  const channel = firstText(item, CHANNEL_SELECTORS);
  const channelLink = item.querySelector<HTMLAnchorElement>('a[href^="/@"], a[href^="/channel/"]');

  return {
    videoId: ref.videoId,
    title,
    channel: channel || undefined,
    channelId: parseChannelUrl(channelLink?.getAttribute('href')),
    playlistId,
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

/** The object that follows `"name":` in a page's HTML; undefined when it is missing, cut off or malformed. */
function objectNamed(html: string, name: string): object | undefined {
  const start = html.indexOf(`"${name}":`);
  if (start === -1) return undefined;
  const open = html.indexOf('{', start);
  if (open === -1) return undefined;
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
        return JSON.parse(html.slice(open, i + 1)) as object;
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/** Pulls a video's details out of its watch page's HTML (fallback when the page bridge is silent). */
export function parseVideoDetailsFromHtml(html: string, videoId: string): VideoMeta | null {
  const details = objectNamed(html, 'videoDetails');
  if (!details) return null;
  return detailsToMeta(
    {
      ...details,
      category: microformatString(html, 'category'),
      channelUrl: microformatString(html, 'ownerProfileUrl'),
      shownChannel: ownerOf(objectNamed(html, 'videoOwnerRenderer')),
    },
    videoId,
  );
}

/**
 * The channel named in the part of a watch page under the video. A video of several channels opens a list of them
 * there: then it is the one the player's Subscribe button is for (`subscribeTo`), or null when that is not known.
 */
export function ownerOf(videoOwnerRenderer: unknown, subscribeTo?: string): ChannelRef | null {
  const owner = videoOwnerRenderer as Record<string, any> | undefined;
  const ref = (id: string, name: unknown): ChannelRef => ({ id, name: typeof name === 'string' ? name.trim() : undefined });
  const id = owner?.navigationEndpoint?.browseEndpoint?.browseId;
  if (typeof id === 'string') return ref(id, owner?.title?.runs?.[0]?.text);

  const list = owner?.navigationEndpoint?.showDialogCommand?.panelLoadingStrategy?.inlineContent?.dialogViewModel?.customContent?.listViewModel?.listItems;
  for (const item of Array.isArray(list) ? list : []) {
    const title = item?.listItemViewModel?.title;
    const listed = title?.commandRuns?.[0]?.onTap?.innertubeCommand?.browseEndpoint?.browseId;
    if (typeof listed === 'string' && listed === subscribeTo) return ref(listed, title.content);
  }
  return null;
}

/** The channel a video is shown under, when it is another one than `uploader`. */
function otherChannel(shown: unknown, uploader: unknown): VideoMeta['shownAs'] {
  if (shown === undefined) return undefined;
  const { id, name } = (shown ?? {}) as Partial<ChannelRef>;
  if (typeof id !== 'string' || !/^UC[\w-]{22}$/.test(id) || id === uploader) return null;
  return { channelId: id, channel: typeof name === 'string' && name ? name : undefined };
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
    shownAs: otherChannel(d.shownChannel, d.channelId),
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
}

const decodeXml = (text: string | undefined) =>
  (text ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');

/** A channel's latest uploads from its public RSS feed. The feed holds their descriptions too; those are not read. */
export function parseChannelFeed(xml: string, limit = 15): FeedEntry[] {
  const tag = (block: string, name: string) => decodeXml(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(block)?.[1]);
  const entries: FeedEntry[] = [];
  for (const [, block] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const title = tag(block!, 'title').trim();
    if (!title) continue;
    entries.push({ videoId: tag(block!, 'yt:videoId').trim(), title });
    if (entries.length >= limit) break;
  }
  return entries;
}
