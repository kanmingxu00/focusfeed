import type { CardChannel, ChannelRef } from './bridge-protocol';
import { linkedIds } from './extract';
import { ITEM_SELECTOR } from './selectors';

/**
 * Whose videos the cards on the page show, from what YouTube gave its own components to draw. Runs in the
 * page's JavaScript world (youtube-bridge.content.ts), the only place where that is readable. It only reads.
 */

/** YouTube's own data: undocumented, so every field may be missing or something else. */
type Json = Record<string, any>;

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/** Every object in some data, in its own order, within a bounded number of steps. `visit` returns true to stop. */
function walk(root: unknown, visit: (node: Json) => boolean | void, budget = 60_000): void {
  const stack: unknown[] = [root];
  while (stack.length && budget-- > 0) {
    const node = stack.pop() as Json;
    if (visit(node) === true) return;
    const children: unknown[] = [];
    for (const key in node) {
      const child = node[key];
      if (child && typeof child === 'object') children.push(child);
    }
    stack.push(...children.reverse());
  }
}

/**
 * What a component was given to draw. Where it keeps that depends on how YouTube built it, and several kinds
 * are in use at once; on the newer ones `data` itself is only a placeholder.
 */
function dataOf(el: Element): Json | null {
  const component = el as unknown as Json;
  for (const place of ['', 'polymerController', 'rawProps', 'componentProps']) {
    try {
      const holder = place ? component[place] : component;
      const data = typeof holder?.data === 'function' ? holder.data() : holder?.data;
      if (data && typeof data === 'object') return data;
    } catch {
      // Not readable here: try the next place.
    }
  }
  return null;
}

/** A card's own data or, for a card that holds none, that of the shelf or list around it. */
function nearestData(card: Element): Json | null {
  for (let at: Element | null = card; at; at = at.parentElement) {
    const data = dataOf(at);
    if (data) return data;
  }
  return null;
}

/**
 * The channel of a Short. Its card names none; only the opaque parameter of its link does, a base64-encoded
 * message with the channel's id, 24 characters long, in field 23.
 */
function channelOfShort(params: unknown): ChannelRef[] {
  if (typeof params !== 'string') return [];
  try {
    const message = atob(decodeURIComponent(params).replace(/-/g, '+').replace(/_/g, '/'));
    const id = /\xba\x01\x18(UC[\w-]{22})/.exec(message)?.[1];
    return id ? [{ id }] : [];
  } catch {
    return [];
  }
}

/** The channels a card's data names: the uploader (or a playlist's owner) first, then those a joint video was made with. */
function channelsIn(card: Json): ChannelRef[] {
  const found = new Map<string, ChannelRef>();
  walk(
    card,
    (node) => {
      const id = text(node.browseEndpoint?.browseId);
      if (id?.startsWith('UC') && !found.has(id)) found.set(id, { id, url: text(node.browseEndpoint.canonicalBaseUrl) });
    },
    4000,
  );
  const [uploader, ...others] = found.values();
  if (!uploader) return [];
  // The first line under the title is the channel's name, unless it is the only one: then it holds views and age.
  const rows = card.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows;
  const [first, ...rest]: (Json | undefined)[] = Array.isArray(rows) ? rows : [];
  const name = rest.some((line) => line?.metadataParts?.length) ? first?.metadataParts?.[0]?.text?.content : undefined;
  return [{ ...uploader, name: text(name) }, ...others];
}

/**
 * The channel whose page a card is on. YouTube's own topic pages (Music, Sports, …) are channels as well, but
 * not the cards': they are told by having no handle.
 */
function pageChannel(card: Element): ChannelRef | undefined {
  const page = card.closest('ytd-browse');
  const channel = page && dataOf(page)?.metadata?.channelMetadataRenderer;
  const [id, url, name] = [text(channel?.externalId), text(channel?.vanityChannelUrl), text(channel?.title)];
  return id && url?.includes('/@') ? { id, url, name } : undefined;
}

/** What the page knows about the channels of the cards for these videos and playlists. Only those cards are looked into. */
export function channelsOnPage(ids: string[]): Record<string, CardChannel> {
  const wanted = new Set(ids);
  const found: Record<string, CardChannel> = {};
  const read = new Set<Json>(); // a shelf's data is read once, not once per card
  // YouTube keeps the pages one came from in the document, hidden. The page a video counts as being on is the one in
  // view: a card beside a video is not on the channel's page that was open before, though it may be listed there too.
  const inView: Element[] = [];
  const behind: Element[] = [];
  for (const el of document.querySelectorAll(ITEM_SELECTOR)) (el.closest('[hidden]') ? behind : inView).push(el);
  for (const el of [...inView, ...behind]) {
    const cards = linkedIds(el).filter((id) => wanted.has(id)).map((id) => (found[id] ??= { page: pageChannel(el) }));
    const data = cards.every((card) => card.own) ? null : nearestData(el);
    if (!data || read.has(data)) continue;
    read.add(data);
    try {
      walk(data, (node) => {
        // Only data about something wanted counts: an element's data can still be its previous video's.
        const short = node.reelWatchEndpoint;
        const about = text(short?.videoId ?? node.contentId ?? node.videoId ?? node.playlistId);
        if (!about || !wanted.has(about) || found[about]?.own) return;
        const own = short ? channelOfShort(short.params) : channelsIn(node);
        if (own.length > 0) (found[about] ??= {}).own = own;
      });
    } catch {
      // Not what it looks like: the other cards are still answered for.
    }
  }
  return found;
}
