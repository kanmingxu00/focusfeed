import {
  BRIDGE_REQUEST,
  BRIDGE_SOURCE,
  type BridgeDetails,
  type BridgeMessage,
  type BridgeRequest,
  type ChannelRef,
  type ClientInfo,
  type PlayerVideos,
} from '@/youtube/bridge-protocol';
import { channelsOnPage } from '@/youtube/card-channels';
import { ownerOf, playerPageKey } from '@/youtube/extract';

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
    const post = (message: BridgeMessage) => window.postMessage(message, location.origin);

    const strings = (value: unknown, max: number): string[] | undefined =>
      Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string').slice(0, max) : undefined;

    /** The details Guestlist judges a watch page on, from a player response. */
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
        const clientVersion = (window as any).ytcfg?.get?.('INNERTUBE_CONTEXT')?.client?.clientVersion;
        return typeof clientVersion === 'string' ? { clientVersion } : null;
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

    /** The channel a player's own Subscribe button is for: the one the video is shown under. */
    const subscribeTo = (player: Json | undefined): string | undefined => {
      const id = player?.playerConfig?.webPlayerConfig?.webPlayerActionsPorting?.subscribeCommand?.subscribeEndpoint?.channelIds?.[0];
      return typeof id === 'string' ? id : undefined;
    };

    /**
     * The channel a video is shown under, or null when that is its uploader's, as for nearly every video: the player
     * tells that at once. The name of another one is in what the page draws the part under the video from, which
     * arrives a little later; undefined until then.
     */
    const shownChannel = ({ videoId, channelId }: BridgeDetails, shown: string | undefined): ChannelRef | null | undefined => {
      if (shown && shown === channelId) return null;
      try {
        // The second is only valid until the first in-page navigation. Data about other videos is not read.
        const page = [pageData()?.response, (window as any).ytInitialData].find((next) => next?.currentVideoEndpoint?.watchEndpoint?.videoId === videoId);
        if (!page) return undefined;
        const parts: Json[] = page.contents.twoColumnWatchNextResults.results.results.contents;
        return ownerOf(parts.find((part) => part.videoSecondaryInfoRenderer)?.videoSecondaryInfoRenderer.owner?.videoOwnerRenderer, shown);
      } catch {
        return null; // built differently: nothing to wait for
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
      const own = players.filter((player) => player?.videoDetails?.videoId === videoId);
      const details = own.map(pick).find(Boolean);
      if (!details) return;
      const shown = shownChannel(details, own.map(subscribeTo).find(Boolean));
      post({ source: BRIDGE_SOURCE, kind: 'details', details: { ...details, shownChannel: shown }, client: client() });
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
      if (typeof data?.url !== 'string' || playerPageKey(data.url) !== playerPageKey(location.href)) return undefined;
      const videoId = data.playerResponse?.videoDetails?.videoId;
      return typeof videoId === 'string' ? videoId : undefined;
    };

    const players = (): PlayerVideos => ({
      main: videoIn(PLAYER_IDS.main),
      shorts: videoIn(PLAYER_IDS.shorts),
      trailer: videoIn(PLAYER_IDS.trailer),
      page: pageVideo(),
    });

    // The bridge only ever answers. It listens to none of YouTube's own events, so nothing on the page
    // is read unless the content script asks, which it does only while filtering is on.
    window.addEventListener('message', (event: MessageEvent<BridgeRequest>) => {
      if (event.source !== window || event.data?.source !== BRIDGE_REQUEST) return;
      const request = event.data;
      if (request.kind === 'details' && typeof request.videoId === 'string') publish(request.videoId);
      else if (request.kind === 'players' && typeof request.id === 'number') {
        post({ source: BRIDGE_SOURCE, kind: 'players', id: request.id, players: players() });
      } else if (request.kind === 'channels' && Array.isArray(request.about) && typeof request.id === 'number') {
        post({ source: BRIDGE_SOURCE, kind: 'channels', id: request.id, channels: channelsOnPage(request.about.slice(0, 100)) });
      }
    });
  },
});
