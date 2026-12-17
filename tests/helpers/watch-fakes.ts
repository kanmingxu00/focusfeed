import { vi } from 'vitest';
import type { Verdict, VideoMeta } from '@/engine/types';
import type { PlayerVideos } from '@/youtube/bridge-protocol';

/**
 * Stand-ins for what the watch guard talks to: the page's <video> elements and the page bridge.
 * jsdom has no media playback, so each fake video keeps its own paused state.
 */

export type FakeVideo = HTMLVideoElement & { play: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn> };

export function verdict(videoId: string, allowed: boolean, extra: Partial<Verdict> = {}): Verdict {
  return { videoId, allowed, reason: allowed ? 'match' : 'no-match', allow: null, block: null, ...extra };
}

const pausedState = new WeakMap<HTMLVideoElement, boolean>();

/** A <video> in `parent` whose playback the test controls; play() fires 'play' like a real element. */
export function video(parent: Element): FakeVideo {
  const el = document.createElement('video');
  pausedState.set(el, true);
  Object.defineProperty(el, 'paused', { get: () => pausedState.get(el) });
  const play = vi.fn(async () => {
    pausedState.set(el, false);
    el.dispatchEvent(new Event('play'));
  });
  const pause = vi.fn(() => pausedState.set(el, true));
  Object.assign(el, { play, pause });
  parent.append(el);
  return el as FakeVideo;
}

/** The page's main player (#movie_player) inside `parent`, with its video. */
export function mainPlayer(parent: Element = document.body): FakeVideo {
  const player = document.createElement('div');
  player.id = 'movie_player';
  parent.append(player);
  return video(player);
}

/** YouTube starting playback by itself (autoplay), without going through play(). */
export function autoplay(el: HTMLVideoElement): void {
  pausedState.set(el, false);
  el.dispatchEvent(new Event('play'));
}

/** A page bridge answering from maps the test fills: published details and what each player holds. */
export function fakeBridge() {
  const details = new Map<string, VideoMeta>();
  const players: PlayerVideos = {};
  const bridge = {
    // Unless a test says otherwise, the page knows that the video is shown under its uploader's own channel.
    get: vi.fn((id: string): VideoMeta | undefined => details.has(id) ? { shownAs: null, ...details.get(id)! } : undefined),
    requestDetails: vi.fn(),
    players: vi.fn(async () => ({ ...players })),
    channelIds: vi.fn(async (_videoIds: string[]): Promise<Record<string, string>> => ({})),
    nameChannels: vi.fn(async (videos: VideoMeta[]) => videos),
    client: null,
  };
  return { bridge, details, players };
}
