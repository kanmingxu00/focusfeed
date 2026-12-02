import type { VideoMeta } from '@/engine/types';
import {
  BRIDGE_REQUEST,
  BRIDGE_SOURCE,
  type BridgeMessage,
  type BridgeRequest,
  type ClientInfo,
  type PlayerVideos,
} from './bridge-protocol';
import { detailsToMeta, mergeMeta } from './extract';

const CHANNELS_TIMEOUT_MS = 800;
/** The page answers within the same task; this only bounds a page whose bridge did not load. */
const PLAYERS_TIMEOUT_MS = 300;
const VIDEO_ID = /^[\w-]{11}$/;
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

  /** Channel ids ("UC…") for feed cards, where the page exposes them. Never rejects. */
  async channelIds(videoIds: string[]): Promise<Record<string, string>> {
    if (videoIds.length === 0) return {};
    const message = await this.ask<'channels'>('channels', CHANNELS_TIMEOUT_MS, (id) => ({ source: BRIDGE_REQUEST, kind: 'channels', id, videoIds }));
    const channels: Record<string, string> = {};
    for (const [videoId, channelId] of Object.entries(message?.channels ?? {})) {
      if (typeof channelId === 'string' && /^UC[\w-]{10,}$/.test(channelId)) channels[videoId] = channelId;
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
    const c = message.client;
    if (c && typeof c.clientVersion === 'string' && /^[\d.]+$/.test(c.clientVersion)) {
      this.clientInfo = { clientVersion: c.clientVersion, hl: String(c.hl ?? 'en').slice(0, 10), gl: String(c.gl ?? 'US').slice(0, 5) };
    }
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
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve(null);
      }, timeoutMs);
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
