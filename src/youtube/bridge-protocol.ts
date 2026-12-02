/**
 * Messages between the isolated content script and the page-world bridge.
 *
 * The bridge is read-only: it reads data structures YouTube already holds in memory
 * (player response, watch-next data, card view models) and posts plain, validated
 * values. It makes no network requests and changes nothing on the page. It only ever
 * answers requests, and the content script only asks while filtering is on, so before
 * consent or while FocusFeed is off nothing on the page is read.
 */
export const BRIDGE_SOURCE = 'focusfeed:bridge';
export const BRIDGE_REQUEST = 'focusfeed:request';

export interface BridgeDetails {
  videoId: string;
  title: string;
  author?: string;
  /** "UC…" channel id. */
  channelId?: string;
  /** The channel's address as the player gives it, e.g. "http://www.youtube.com/@name". */
  channelUrl?: string;
  shortDescription?: string;
  keywords?: string[];
  /** YouTube's own category, e.g. "Education". */
  category?: string;
}

/** What YouTube's web client calls itself; needed to make the same requests the page makes. */
export interface ClientInfo {
  clientVersion: string;
  hl: string;
  gl: string;
}

/** The video each of the page's players currently holds. */
export interface PlayerVideos {
  /** The main player (#movie_player): the watch page, and the miniplayer. */
  main?: string;
  /** The Shorts player. */
  shorts?: string;
  /** A channel's trailer on its home tab. */
  trailer?: string;
  /** The video of the page now shown, from the page's own data, when that data is for this address. */
  page?: string;
}

export type BridgeRequest =
  /** Details of one video only: the one being checked. */
  | { source: typeof BRIDGE_REQUEST; kind: 'details'; videoId: string }
  | { source: typeof BRIDGE_REQUEST; kind: 'players'; id: number }
  | { source: typeof BRIDGE_REQUEST; kind: 'channels'; id: number; videoIds: string[] };

export type BridgeMessage =
  | { source: typeof BRIDGE_SOURCE; kind: 'details'; details: BridgeDetails; client: ClientInfo | null }
  | { source: typeof BRIDGE_SOURCE; kind: 'players'; id: number; players: PlayerVideos }
  | { source: typeof BRIDGE_SOURCE; kind: 'channels'; id: number; channels: Record<string, string> };
