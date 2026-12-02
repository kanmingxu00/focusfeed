import {
  BRIDGE_REQUEST,
  BRIDGE_SOURCE,
  type BridgeDetails,
  type BridgeMessage,
  type BridgeRequest,
  type ClientInfo,
  type PlayerVideos,
} from '@/youtube/bridge-protocol';

/**
 * Runs in the page's own JavaScript world (no extension APIs) so it can read what
 * YouTube already holds in memory, and only when asked. Strictly read-only: no network
 * requests, no patched functions, no DOM changes. (YouTube enforces Trusted Types here, so this
 * script must never assign HTML strings either.)
 */
export default defineContentScript({
  matches: ['*://www.youtube.com/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    type Json = Record<string, any>;
    const CARD_SELECTOR = 'ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, yt-lockup-view-model';

    const post = (message: BridgeMessage) => window.postMessage(message, location.origin);

    /** Bounded depth-first walk; `visit` returns true to stop. */
    const walk = (root: unknown, visit: (node: Json) => boolean | void, budget = 60_000): void => {
      const stack: unknown[] = [root];
      while (stack.length && budget-- > 0) {
        const node = stack.pop();
        if (!node || typeof node !== 'object') continue;
        if (visit(node as Json) === true) return;
        for (const key in node as Json) {
          const child = (node as Json)[key];
          if (child && typeof child === 'object') stack.push(child);
        }
      }
    };

    const strings = (value: unknown, max: number): string[] | undefined =>
      Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string').slice(0, max) : undefined;

    /** The details FocusFeed judges a watch page on, from a player response. */
    const pick = (player: Json | undefined): BridgeDetails | null => {
      const d = player?.videoDetails;
      if (!d || typeof d.videoId !== 'string' || typeof d.title !== 'string') return null;
      const micro = player?.microformat?.playerMicroformatRenderer;
      return {
        videoId: d.videoId,
        title: d.title,
        author: typeof d.author === 'string' ? d.author : undefined,
        channelId: typeof d.channelId === 'string' ? d.channelId : undefined,
        channelUrl: typeof micro?.ownerProfileUrl === 'string' ? micro.ownerProfileUrl : undefined,
        // Descriptions are at most 5000 characters; the bound only guards against a malformed response.
        shortDescription: typeof d.shortDescription === 'string' ? d.shortDescription.slice(0, 5000) : undefined,
        keywords: strings(d.keywords, 30),
        category: typeof micro?.category === 'string' ? micro.category : undefined,
      };
    };

    const client = (): ClientInfo | null => {
      try {
        const c = (window as any).ytcfg?.get?.('INNERTUBE_CONTEXT')?.client;
        if (typeof c?.clientVersion !== 'string') return null;
        return { clientVersion: c.clientVersion, hl: typeof c.hl === 'string' ? c.hl : 'en', gl: typeof c.gl === 'string' ? c.gl : 'US' };
      } catch {
        return null;
      }
    };

    const PLAYER_IDS = { main: 'movie_player', shorts: 'shorts-player', trailer: 'c4-player' } as const;

    /** A player element's API, where YouTube has attached it. */
    const playerApi = (id: string): Json | undefined => (document.getElementById(id) as any) ?? undefined;

    /** The current page's data; after both full loads and in-page navigation. */
    const pageData = (): Json | undefined => {
      try {
        return (document.querySelector('ytd-page-manager') as any)?.getCurrentData?.() ?? undefined;
      } catch {
        return undefined; // not ready
      }
    };

    /** Publishes what the page currently knows about one video, and nothing about any other. */
    const publish = (videoId: string) => {
      const players: (Json | undefined)[] = [pageData()?.playerResponse];
      for (const id of Object.values(PLAYER_IDS)) {
        try {
          players.push(playerApi(id)?.getPlayerResponse?.());
        } catch {
          /* player not ready */
        }
      }
      // Only valid until the first in-page navigation; the id check below rules out a stale one.
      players.push((window as any).ytInitialPlayerResponse);

      // Player responses about other videos are not read.
      const details = players.map((player) => (player?.videoDetails?.videoId === videoId ? pick(player) : null)).find(Boolean);
      if (details) post({ source: BRIDGE_SOURCE, kind: 'details', details, client: client() });
    };

    const videoIn = (id: string): string | undefined => {
      try {
        const api = playerApi(id);
        const videoId = api?.getVideoData?.()?.video_id ?? api?.getPlayerResponse?.()?.videoDetails?.videoId;
        return typeof videoId === 'string' && videoId ? videoId : undefined;
      } catch {
        return undefined;
      }
    };

    /** The video of the page now shown, only when the page's data is for the current address (not the page before). */
    const pageVideo = (): string | undefined => {
      const data = pageData();
      if (typeof data?.url !== 'string') return undefined;
      try {
        if (new URL(data.url, location.origin).pathname !== location.pathname) return undefined;
      } catch {
        return undefined;
      }
      const videoId = data.playerResponse?.videoDetails?.videoId;
      return typeof videoId === 'string' ? videoId : undefined;
    };

    const players = (): PlayerVideos => ({
      main: videoIn(PLAYER_IDS.main),
      shorts: videoIn(PLAYER_IDS.shorts),
      trailer: videoIn(PLAYER_IDS.trailer),
      page: pageVideo(),
    });

    /** The view model behind a card element, across YouTube's component generations. */
    const cardData = (el: any): Json | null => {
      try {
        const raw = el.data ?? el.polymerController?.data ?? el.rawProps?.data ?? el.componentProps?.data;
        const value = typeof raw === 'function' ? raw() : raw;
        return value && typeof value === 'object' ? value : null;
      } catch {
        return null;
      }
    };

    /** Maps the requested card video ids to their channel ids ("UC…"), where the page exposes them. */
    const channelsFor = (videoIds: string[]): Record<string, string> => {
      const wanted = new Set(videoIds);
      const found: Record<string, string> = {};
      for (const el of document.querySelectorAll(CARD_SELECTOR)) {
        if (Object.keys(found).length >= wanted.size) break;
        const data = cardData(el);
        if (!data) continue;
        const inner = data.content?.videoRenderer ?? data.content?.lockupViewModel ?? data;
        const videoId = inner.videoId ?? inner.contentId;
        if (typeof videoId !== 'string' || !wanted.has(videoId) || found[videoId]) continue;
        walk(
          inner,
          (node) => {
            const id = node.browseEndpoint?.browseId;
            if (typeof id === 'string' && id.startsWith('UC')) {
              found[videoId] = id;
              return true;
            }
          },
          4000,
        );
      }
      return found;
    };

    // The bridge only ever answers. It listens to none of YouTube's own events, so nothing on the page
    // is read unless the content script asks, which it does only while filtering is on.
    window.addEventListener('message', (event: MessageEvent<BridgeRequest>) => {
      if (event.source !== window || event.data?.source !== BRIDGE_REQUEST) return;
      const request = event.data;
      if (request.kind === 'details' && typeof request.videoId === 'string') publish(request.videoId);
      else if (request.kind === 'players' && typeof request.id === 'number') {
        post({ source: BRIDGE_SOURCE, kind: 'players', id: request.id, players: players() });
      } else if (request.kind === 'channels' && Array.isArray(request.videoIds) && typeof request.id === 'number') {
        post({ source: BRIDGE_SOURCE, kind: 'channels', id: request.id, channels: channelsFor(request.videoIds.slice(0, 100)) });
      }
    });
  },
});
