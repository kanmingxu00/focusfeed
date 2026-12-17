import type { VideoMeta } from '@/engine/types';
import {
  BRIDGE_REQUEST,
  BRIDGE_SOURCE,
  type BridgeMessage,
  type BridgeRequest,
  type CardChannel,
  type ChannelRef,
  type ClientInfo,
  type PlayerVideos,
} from './bridge-protocol';
import { detailsToMeta, idsOf, mergeMeta, parseChannelUrl } from './extract';

const CHANNELS_TIMEOUT_MS = 800;
/** The page answers within the same task; this only bounds a page whose bridge did not load. */
const PLAYERS_TIMEOUT_MS = 300;
/** How much longer to wait for an answer that may be on its way when the time is up. */
const GRACE_MS = 100;
const VIDEO_ID = /^[\w-]{11}$/;
const CHANNEL_ID = /^UC[\w-]{10,}$/;
const PLAYER_SLOTS = ['main', 'shorts', 'trailer', 'page'] as const satisfies readonly (keyof PlayerVideos)[];

/**
 * The isolated-world side of the page bridge: remembers the rich metadata the page
 * publishes and asks it questions. Everything received is validated before use.
 *
 * It is inactive until filtering is switched on: it then neither asks the page anything
 * nor keeps what it is told, and switching filtering off forgets everything it held.
 */
export class PageBridge {
  private readonly details = new Map<string, VideoMeta>();
  private readonly pending = new Map<number, (message: BridgeMessage) => void>();
  private nextId = 1;
  private clientInfo: ClientInfo | null = null;
  private active = false;

  constructor() {
    window.addEventListener('message', (event: MessageEvent<BridgeMessage>) => {
      if (!this.active || event.source !== window || event.data?.source !== BRIDGE_SOURCE) return;
      const message = event.data;
      if (message.kind === 'details') this.remember(message);
      else this.pending.get(message.id)?.(message);
    });
  }

  /** Filtering is on (the page may be read) or off (nothing is asked, and everything held is forgotten). */
  setActive(active: boolean): void {
    this.active = active;
    if (active) return;
    this.details.clear();
    this.clientInfo = null;
  }

  /** What the page has published about a video so far, if anything. */
  get(videoId: string): VideoMeta | undefined {
    return this.details.get(videoId);
  }

  get client(): ClientInfo | null {
    return this.clientInfo;
  }

  /** Asks the page to publish what it currently knows about a video (answers arrive as messages). */
  requestDetails(videoId: string): void {
    if (this.active) this.send({ source: BRIDGE_REQUEST, kind: 'details', videoId });
  }

  /** The video each player holds right now. Never rejects; a player that cannot say is left out. */
  async players(): Promise<PlayerVideos> {
    const message = await this.ask<'players'>('players', PLAYERS_TIMEOUT_MS, (id) => ({ source: BRIDGE_REQUEST, kind: 'players', id }));
    const players: PlayerVideos = {};
    for (const slot of PLAYER_SLOTS) {
      const videoId = message?.players?.[slot];
      if (typeof videoId === 'string' && VIDEO_ID.test(videoId)) players[slot] = videoId;
    }
    return players;
  }

  /** Channel ids ("UC…") for feed cards, where the cards' own data names them. Never rejects. */
  async channelIds(videoIds: string[]): Promise<Record<string, string>> {
    const ids: Record<string, string> = {};
    for (const [videoId, { own }] of Object.entries(await this.cardChannels(videoIds))) if (own?.[0]) ids[videoId] = own[0].id;
    return ids;
  }

  /**
   * The same videos, with the channel filled in where the card does not show it in a readable way: Shorts, the
   * cards beside the player, the videos on a channel's own page. The user's choice for that channel, and its
   * name beside the title, then count there as they do everywhere else. A playlist's card is always asked about:
   * on its channel's own page it says "Playlist" or "Course" where others say whose they are. Never rejects; a
   * video whose channel the page does not know stays as it is.
   */
  async nameChannels(videos: VideoMeta[]): Promise<VideoMeta[]> {
    const incomplete = new Set(videos.filter((video) => !video.channel || !video.channelId || video.playlistId));
    const channels = await this.cardChannels([...incomplete].flatMap(idsOf));
    return videos.map((video) => {
      if (!incomplete.has(video)) return video;
      const answers = idsOf(video).map((id) => channels[id]);
      return withChannel(video, answers.find((card) => card?.own?.length) ?? answers.find(Boolean));
    });
  }

  /** Asked about video ids, and the ids of the playlists that cards stand for. */
  private async cardChannels(about: string[]): Promise<Record<string, CardChannel>> {
    if (about.length === 0) return {};
    const message = await this.ask<'channels'>('channels', CHANNELS_TIMEOUT_MS, (id) => ({ source: BRIDGE_REQUEST, kind: 'channels', id, about }));
    const channels: Record<string, CardChannel> = {};
    for (const [id, card] of Object.entries(message?.channels ?? {})) {
      const own = Array.isArray(card?.own) ? card.own.map(channelRef).filter((ref): ref is ChannelRef => ref !== null) : [];
      channels[id] = { own, page: channelRef(card?.page) ?? undefined };
    }
    return channels;
  }

  private remember(message: Extract<BridgeMessage, { kind: 'details' }>): void {
    const id = message.details?.videoId;
    const meta = typeof id === 'string' ? detailsToMeta(message.details, id) : null;
    if (!meta) return;
    if (this.details.size > 60) this.details.delete(this.details.keys().next().value!);
    const existing = this.details.get(meta.videoId);
    this.details.set(meta.videoId, existing ? mergeMeta(existing, meta) : meta);
    const clientVersion = message.client?.clientVersion;
    if (typeof clientVersion === 'string' && /^[\d.]+$/.test(clientVersion)) this.clientInfo = { clientVersion };
  }

  /** Sends a request and waits for the answer carrying its id; null when inactive or out of time. */
  private ask<K extends 'players' | 'channels'>(
    kind: K,
    timeoutMs: number,
    request: (id: number) => BridgeRequest,
  ): Promise<Extract<BridgeMessage, { kind: K }> | null> {
    if (!this.active) return Promise.resolve(null);
    const id = this.nextId++;
    return new Promise((resolve) => {
      const giveUp = () => {
        this.pending.delete(id);
        resolve(null);
      };
      // While YouTube keeps the page busy, its answer and this timer are both held up, and the timer may go off first.
      let timer = setTimeout(() => (timer = setTimeout(giveUp, GRACE_MS)), timeoutMs);
      this.pending.set(id, (message) => {
        if (message.kind !== kind) return;
        clearTimeout(timer);
        this.pending.delete(id);
        resolve(message as Extract<BridgeMessage, { kind: K }>);
      });
      this.send(request(id));
    });
  }

  private send(request: BridgeRequest): void {
    window.postMessage(request, location.origin);
  }
}

/** A channel the page named, checked; null unless it has a proper id. */
function channelRef(value: unknown): ChannelRef | null {
  const { id, url, name } = (value ?? {}) as Partial<Record<keyof ChannelRef, unknown>>;
  if (typeof id !== 'string' || !CHANNEL_ID.test(id)) return null;
  return { id, url: typeof url === 'string' ? url : undefined, name: typeof name === 'string' ? name : undefined };
}

/** The video with what the page knows about its channel; what the card shows stays where the page has nothing to say. */
function withChannel(video: VideoMeta, { own = [], page }: CardChannel = {}): VideoMeta {
  // On a channel's page, a card that names nobody else shows that channel's video, alone or made together with others.
  const channel = page && (own.length === 0 || own.some(({ id }) => id === page.id)) ? page : own[0];
  if (!channel) return video;
  return {
    ...video,
    channel: channel.name || video.channel,
    channelId: channel.id,
    handle: parseChannelUrl(channel.url) ?? video.handle ?? video.channelId,
  };
}
