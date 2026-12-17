// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Verdict, VideoMeta } from '@/engine/types';
import { MAX_TOPICS, normalizeSettings, updateSettings, type Settings } from '@/shared/settings';
import type { PlayerVideos } from '@/youtube/bridge-protocol';
import { gatherEvidence } from '@/youtube/gather';
import { hideOverlayTopics, hidePill, showOverlay, showOverlayTopics, showPill, type OverlayContent } from '@/youtube/overlay';
import type { PageBridge } from '@/youtube/page-bridge';
import { SUGGESTIONS_LABEL, WatchGuard, type WatchGuardDeps } from '@/youtube/watch-guard';

vi.mock('@/youtube/overlay', () => ({
  showOverlay: vi.fn(),
  hideOverlay: vi.fn(),
  showOverlayTopics: vi.fn(),
  hideOverlayTopics: vi.fn(),
  showPill: vi.fn(),
  hidePill: vi.fn(),
}));
vi.mock('@/youtube/gather', () => ({ gatherEvidence: vi.fn() }));
vi.mock('@/shared/settings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/settings')>()),
  updateSettings: vi.fn(),
}));

const A = 'aaaaaaaaaaa';
const B = 'bbbbbbbbbbb';
const WATCH = 'data-ff-watch';
const HOLD = 'data-ff-hold';
const ON: Settings = normalizeSettings({ consent: true, allow: ['system design'] });
const OFF: Settings = { ...ON, enabled: false };

function verdict(videoId: string, allowed: boolean, extra: Partial<Verdict> = {}): Verdict {
  return { videoId, allowed, reason: allowed ? 'match' : 'no-match', allow: null, block: null, ...extra };
}

/** Whether each fake <video> is paused. */
const pausedState = new WeakMap<HTMLVideoElement, boolean>();

/** A <video> whose playback state the test controls; play() fires 'play' like a real element. */
function video(parent: Element): HTMLVideoElement & { play: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn> } {
  const el = document.createElement('video');
  pausedState.set(el, true);
  Object.defineProperty(el, 'paused', { get: () => pausedState.get(el) });
  const play = vi.fn(async () => {
    pausedState.set(el, false);
    el.dispatchEvent(new Event('play'));
  });
  const pause = vi.fn(() => {
    pausedState.set(el, true);
  });
  Object.assign(el, { play, pause });
  parent.append(el);
  return el as never;
}

/** The page's main player (#movie_player) inside `parent`, with its video. */
function mainPlayer(parent: Element = document.body) {
  const player = document.createElement('div');
  player.id = 'movie_player';
  parent.append(player);
  return video(player);
}

/** YouTube starting playback by itself (autoplay). */
function autoplay(el: HTMLVideoElement): void {
  pausedState.set(el, false);
  el.dispatchEvent(new Event('play'));
}

function fakeBridge() {
  const details = new Map<string, VideoMeta>();
  const players: PlayerVideos = {};
  const bridge = {
    // Unless a test says otherwise, the page knows that the video is shown under its uploader's own channel.
    get: vi.fn((id: string): VideoMeta | undefined => details.has(id) ? { shownAs: null, ...details.get(id)! } : undefined),
    requestDetails: vi.fn(),
    players: vi.fn(async () => ({ ...players })),
    channelIds: vi.fn(async () => ({})),
    client: null,
  };
  return { bridge, details, players };
}

let guard: WatchGuard | null = null;

function setup(classify: WatchGuardDeps['classify'], extra: Pick<WatchGuardDeps, 'suggest'> = {}) {
  const { bridge, details, players } = fakeBridge();
  const deps = { classify: vi.fn(classify), onDecision: vi.fn(), bridge: bridge as unknown as PageBridge, ...extra };
  guard = new WatchGuard(deps);
  return { guard, deps, bridge, details, players };
}

const at = (path: string) => history.replaceState(null, '', path);
const settle = (ms = 50) => vi.advanceTimersByTimeAsync(ms);
const overlay = (): OverlayContent | undefined => vi.mocked(showOverlay).mock.calls.at(-1)?.[0];
const watchState = () => document.documentElement.getAttribute(WATCH);

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  at('/');
});

afterEach(() => {
  guard?.dispose();
  guard = null;
  document.body.replaceChildren();
  document.title = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('releasing an allowed video (F7)', () => {
  it('waits until the player holds the allowed video before showing and starting it', async () => {
    at(`/watch?v=${A}`);
    const { guard, details, players } = setup(async (videos) => videos.map((v) => verdict(v.videoId, true)));
    details.set(A, { videoId: A, title: 'Allowed' });
    players.main = B; // still the blocked video from before
    const el = mainPlayer();
    autoplay(el);

    guard.configure(ON);
    await settle();
    expect(watchState()).toBe('pending');
    expect(el.play).not.toHaveBeenCalled();

    players.main = A;
    await settle(200);
    expect(watchState()).toBeNull();
    expect(el.play).toHaveBeenCalledTimes(1);
  });

  it('shows the page without starting anything when the player never loads it', async () => {
    at(`/watch?v=${A}`);
    const { guard, details, players } = setup(async (videos) => videos.map((v) => verdict(v.videoId, true)));
    details.set(A, { videoId: A, title: 'Allowed' });
    players.main = B;
    const el = mainPlayer();
    autoplay(el);

    guard.configure(ON);
    await settle(3000);
    expect(watchState()).toBeNull();
    expect(el.play).not.toHaveBeenCalled();
  });
});

describe('letting go of a page (F60)', () => {
  it('resumes what it held when filtering is switched off on the same video', async () => {
    at(`/watch?v=${A}`);
    const { guard } = setup(() => new Promise(() => {})); // the check never finishes
    const el = mainPlayer();
    autoplay(el);
    guard.configure(ON);
    expect(el.pause).toHaveBeenCalled();

    guard.configure(OFF);
    expect(watchState()).toBeNull();
    expect(el.play).toHaveBeenCalledTimes(1);
  });

  it('does not resume it after navigating away from the video', async () => {
    at(`/watch?v=${A}`);
    const { guard } = setup(() => new Promise(() => {}));
    const el = mainPlayer();
    autoplay(el);
    guard.configure(ON);

    at('/');
    guard.refresh();
    expect(watchState()).toBeNull();
    expect(el.play).not.toHaveBeenCalled();
  });
});

describe('a settings change over an allowed video (F21)', () => {
  it('re-checks it without hiding or pausing it, and blocks only if the verdict changes', async () => {
    at(`/watch?v=${A}`);
    let allowed = true;
    const { guard, deps, details, players } = setup(async (videos) => videos.map((v) => verdict(v.videoId, allowed)));
    details.set(A, { videoId: A, title: 'Allowed' });
    players.main = A;
    const el = mainPlayer();
    guard.configure(ON);
    await settle();
    autoplay(el);
    el.pause.mockClear();

    guard.configure({ ...ON, threshold: ON.threshold + 0.05 });
    expect(watchState()).toBeNull();
    await settle();
    expect(deps.classify).toHaveBeenCalledTimes(2);
    expect(el.pause).not.toHaveBeenCalled();

    allowed = false;
    guard.configure({ ...ON, threshold: ON.threshold + 0.1 });
    await settle();
    expect(watchState()).toBe('blocked');
    expect(el.pause).toHaveBeenCalled();
  });

  it('stops an allowed Short at once when Shorts are switched off', async () => {
    at(`/shorts/${A}`);
    const { guard, details, players } = setup(async (videos) => videos.map((v) => verdict(v.videoId, true)));
    details.set(A, { videoId: A, title: 'Allowed Short' });
    players.shorts = A;
    guard.configure(ON);
    await settle();
    expect(watchState()).toBeNull();

    guard.configure({ ...ON, disableShorts: true });
    expect(watchState()).toBe('blocked');
    expect(overlay()?.heading).toBe('Shorts are turned off');
  });

  it('takes the debug pill away when debug is switched off', async () => {
    at(`/watch?v=${A}`);
    const { guard, details, players } = setup(async (videos) => videos.map((v) => verdict(v.videoId, true)));
    details.set(A, { videoId: A, title: 'Allowed' });
    players.main = A;
    guard.configure({ ...ON, debug: true });
    await settle();
    expect(showPill).toHaveBeenCalled();
    expect(document.documentElement.hasAttribute('data-ff-verdict')).toBe(true);

    vi.mocked(hidePill).mockClear();
    guard.configure({ ...ON, debug: false });
    await settle();
    expect(hidePill).toHaveBeenCalled();
    expect(document.documentElement.hasAttribute('data-ff-verdict')).toBe(false);
  });
});

describe('looking closer (engine contract)', () => {
  it('looks at most twice and never asks again for a kind it already tried', async () => {
    at(`/watch?v=${A}`);
    const wants: Verdict['wants'][] = [['channel'], ['transcript', 'channel'], ['channel']];
    let round = 0;
    const { guard, details, players } = setup(async (videos) => videos.map((v) => verdict(v.videoId, true, { wants: wants[round++] })));
    details.set(A, { videoId: A, title: 'Close call' });
    players.main = A;
    vi.mocked(gatherEvidence).mockImplementation(async (meta, kinds) => ({ ...meta, [kinds[0]!]: kinds[0] === 'transcript' ? 'text' : [{ title: 'u' }] }));

    guard.configure({ ...ON, deepCheck: true });
    await settle();
    expect(vi.mocked(gatherEvidence).mock.calls.map((c) => c[1])).toEqual([['channel'], ['transcript']]);
    expect(vi.mocked(gatherEvidence).mock.calls[0]![2]).toMatchObject({ surface: 'watch' });
    expect(watchState()).toBeNull();
  });

  it('does not look closer when the user turned it off', async () => {
    at(`/watch?v=${A}`);
    const { guard, details } = setup(async (videos) => videos.map((v) => verdict(v.videoId, true, { wants: ['transcript'] })));
    details.set(A, { videoId: A, title: 'Close call' });
    guard.configure({ ...ON, deepCheck: false });
    await settle();
    expect(gatherEvidence).not.toHaveBeenCalled();
  });
});

describe('the block screen', () => {
  it('names an override as the reason (F56) and saves "always allow" with every channel identifier (F6)', async () => {
    at(`/watch?v=${A}`);
    const { guard, details } = setup(async (videos) => videos.map((v) => verdict(v.videoId, false, { reason: 'channel-override' })));
    details.set(A, { videoId: A, title: 'T', channel: 'Fireship', channelId: 'UCsBjURrPoezykLs9EqgamOA', handle: '@Fireship' });
    guard.configure(ON);
    await settle();

    expect(overlay()?.heading).toBe('You blocked this channel');
    expect(overlay()?.detail).toBeUndefined();
    overlay()!.actions.find((a) => a.label === 'Always allow Fireship')!.onClick();
    const patch = vi.mocked(updateSettings).mock.calls[0]![0];
    expect(patch(normalizeSettings({})).channelOverrides).toEqual([
      { key: 'UCsBjURrPoezykLs9EqgamOA', aliases: ['@Fireship'], label: 'Fireship', mode: 'allow' },
    ]);
  });

  it('leaves fullscreen so it can be seen, also when fullscreen is entered again (F33)', async () => {
    at(`/watch?v=${A}`);
    let fullscreen: Element | null = document.body;
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fullscreen });
    const exitFullscreen = vi.fn(async () => {
      fullscreen = null;
    });
    Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exitFullscreen });
    try {
      const { guard, details } = setup(async (videos) => videos.map((v) => verdict(v.videoId, false)));
      details.set(A, { videoId: A, title: 'T' });
      guard.configure(ON);
      await settle();
      expect(exitFullscreen).toHaveBeenCalledTimes(1);

      fullscreen = document.body;
      document.dispatchEvent(new Event('fullscreenchange'));
      expect(exitFullscreen).toHaveBeenCalledTimes(2);
    } finally {
      delete (document as { fullscreenElement?: unknown }).fullscreenElement;
      delete (document as { exitFullscreen?: unknown }).exitFullscreen;
    }
  });
});

describe("a video shown under another channel than its uploader's", () => {
  const ARTIST = `UC${'a'.repeat(22)}`;
  const LABEL = `UC${'b'.repeat(22)}`;
  const onLabel: VideoMeta = { videoId: A, title: 'Diamonds', channel: 'RihannaVEVO', channelId: LABEL, handle: '@RihannaVEVO', shownAs: undefined };
  const shownAs = { channelId: ARTIST, channel: 'Rihanna' };

  it('gets a block screen that names and saves the channel shown, though the page learns it later', async () => {
    at(`/watch?v=${A}`);
    const { guard, details } = setup(async (videos) => videos.map((v) => verdict(v.videoId, false)));
    details.set(A, onLabel);
    guard.configure(ON);
    await settle(300);
    expect(watchState()).toBe('pending'); // held, and no block screen that names the wrong channel
    details.set(A, { ...onLabel, shownAs });
    await settle(200);

    expect(overlay()?.subtitle).toBe('Rihanna');
    overlay()!.actions.find((a) => a.label === 'Always allow Rihanna')!.onClick();
    const patch = vi.mocked(updateSettings).mock.calls[0]![0];
    expect(patch(normalizeSettings({})).channelOverrides).toEqual([{ key: ARTIST, aliases: [LABEL], label: 'Rihanna', mode: 'allow' }]);
  });

  it('is judged with that channel when the user has chosen channels', async () => {
    at(`/watch?v=${A}`);
    const { guard, deps, details } = setup(async (videos) => videos.map((v) => verdict(v.videoId, v.shownAs?.channelId !== ARTIST)));
    details.set(A, onLabel);
    guard.configure({ ...ON, channelOverrides: [{ key: ARTIST, label: 'Rihanna', mode: 'block' }] });
    await settle(300);
    expect(watchState()).toBe('pending');
    details.set(A, { ...onLabel, shownAs });
    await settle(200);
    expect(watchState()).toBe('blocked');
    expect(deps.onDecision).toHaveBeenCalledTimes(1);
  });

  it('is not waited for where it cannot matter, and not for long where the page never says', async () => {
    at(`/watch?v=${A}`);
    const { guard, deps, details } = setup(async (videos) => videos.map((v) => verdict(v.videoId, true)));
    details.set(A, onLabel);
    guard.configure(ON); // no choice about any channel, and the video matches
    await settle();
    expect(watchState()).toBeNull();

    deps.classify.mockImplementation(async (videos) => videos.map((v) => verdict(v.videoId, false)));
    guard.refresh(true);
    await settle(1000);
    expect(watchState()).toBe('pending');
    await settle(1000);
    expect(overlay()?.subtitle).toBe('RihannaVEVO');
  });
});

describe('when the page publishes nothing (F35, F58)', () => {
  /** A fetch that never answers: it ends only when aborted. */
  const hangingFetch = () =>
    vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_r, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted')))));

  it('fetches the watch page without cookies, gives up in time, and never trusts a tab title left from the video before', async () => {
    at(`/watch?v=${A}`);
    const fetch = hangingFetch();
    vi.stubGlobal('fetch', fetch);
    const { guard, deps } = setup(async (videos) => videos.map((v) => verdict(v.videoId, true)));
    guard.configure(ON);
    at(`/watch?v=${B}`); // in-page navigation: the tab title still belongs to A
    document.title = 'The video before - YouTube';
    guard.refresh();

    await settle(2600);
    expect(fetch).toHaveBeenCalledWith(`/watch?v=${B}`, expect.objectContaining({ credentials: 'omit', redirect: 'manual', cache: 'no-store' }));
    const signal = fetch.mock.calls.at(-1)![1].signal!;
    await settle(5300);
    expect(signal.aborted).toBe(true);
    expect(overlay()?.heading).toBe('Couldn’t check this video');
    expect(deps.classify).not.toHaveBeenCalled();
  });

  it('uses the details the page publishes while the fetch is still under way', async () => {
    at(`/watch?v=${A}`);
    vi.stubGlobal('fetch', hangingFetch());
    const { guard, deps, details } = setup(async (videos) => videos.map((v) => verdict(v.videoId, true)));
    guard.configure(ON);
    await settle(3000);
    details.set(A, { videoId: A, title: 'Late but real' });
    await settle(200);
    expect(deps.classify).toHaveBeenCalledWith([expect.objectContaining({ title: 'Late but real' })]);
  });

  it('falls back to the tab title only on the video the document was loaded at', async () => {
    at(`/watch?v=${A}`);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 429 })));
    const { guard, deps } = setup(async (videos) => videos.map((v) => verdict(v.videoId, true)));
    document.title = '(3) The real title - YouTube';
    guard.configure(ON);
    await settle(8000);
    expect(deps.classify).toHaveBeenCalledWith([expect.objectContaining({ videoId: A, title: 'The real title' })]);
  });
});

describe('pages that do not name their video (F1)', () => {
  it('holds a clip page and checks the video its page data names', async () => {
    at('/clip/UgkxAbCdEfGhIjKlMnOpQrStUvWxYz');
    const { guard, deps, details, players } = setup(async (videos) => videos.map((v) => verdict(v.videoId, false)));
    guard.holdEarly();
    expect(watchState()).toBe('pending');

    details.set(A, { videoId: A, title: 'Clipped' });
    players.page = A;
    guard.configure(ON);
    await settle();
    expect(deps.classify).toHaveBeenCalledWith([expect.objectContaining({ videoId: A, surface: 'watch' })]);
    expect(watchState()).toBe('blocked');
  });

  it('checks a playlist opened without naming a video, and the next one opened the same way', async () => {
    at('/watch?list=PLfirst');
    const { guard, details, players } = setup(async (videos) => videos.map((v) => verdict(v.videoId, v.videoId === A)));
    for (const videoId of [A, B]) details.set(videoId, { videoId, title: videoId });
    guard.holdEarly();
    expect(watchState()).toBe('pending');
    players.page = players.main = A;
    guard.configure(ON);
    await settle();
    expect(watchState()).toBeNull();

    at('/watch?v=&list=PLfirst'); // YouTube rewrites the address once the page has loaded: still the same page
    guard.refresh();
    expect(watchState()).toBeNull();

    at('/watch?list=PLsecond');
    players.page = players.main = B;
    guard.refresh();
    expect(watchState()).toBe('pending');
    await settle();
    expect(watchState()).toBe('blocked');
  });

  it('lets a live page go when nothing plays there, but fails closed when something does', async () => {
    at('/@someone/live');
    const quiet = setup(async () => []);
    quiet.guard.configure(ON);
    await settle(3000);
    expect(watchState()).toBeNull();
    quiet.guard.dispose();

    const playing = setup(async () => []);
    const el = mainPlayer();
    playing.guard.configure(ON);
    autoplay(el);
    await settle(3000);
    expect(watchState()).toBe('blocked');
    expect(overlay()?.heading).toBe('Couldn’t check this video');
  });
});

describe('players outside the watch page (F1 trailer, F5 miniplayer)', () => {
  it('holds the miniplayer while it checks the next video, and keeps it hidden and paused if blocked', async () => {
    const { guard, details, players } = setup(async (videos) => videos.map((v) => verdict(v.videoId, v.videoId === A)));
    guard.configure(ON);
    const mini = document.createElement('ytd-miniplayer');
    document.body.append(mini);
    const el = mainPlayer(mini);
    details.set(B, { videoId: B, title: 'Next in the playlist' });
    players.main = B;

    autoplay(el);
    expect(mini.getAttribute(HOLD)).toBe('pending');
    expect(el.pause).toHaveBeenCalled();
    await settle();
    expect(mini.getAttribute(HOLD)).toBe('blocked');
    expect(el.play).not.toHaveBeenCalled();

    // The next one is allowed: shown and started again.
    details.set(A, { videoId: A, title: 'Allowed' });
    players.main = A;
    el.dispatchEvent(new Event('loadstart'));
    autoplay(el);
    await settle();
    expect(mini.hasAttribute(HOLD)).toBe(false);
    expect(el.play).toHaveBeenCalledTimes(1);
  });

  it('does not interrupt a video that was allowed on the watch page when it moves to the miniplayer', async () => {
    at(`/watch?v=${A}`);
    const { guard, deps, details, players } = setup(async (videos) => videos.map((v) => verdict(v.videoId, true)));
    details.set(A, { videoId: A, title: 'Allowed' });
    players.main = A;
    const mini = document.createElement('ytd-miniplayer');
    document.body.append(mini);
    const el = mainPlayer(mini);
    guard.configure(ON);
    await settle();

    at('/');
    guard.refresh();
    el.pause.mockClear();
    autoplay(el);
    expect(el.pause).not.toHaveBeenCalled();
    expect(deps.classify).toHaveBeenCalledTimes(1);
  });

  it('checks a channel trailer by its own link, and lets it go when filtering is switched off', async () => {
    at('/@someone');
    const { guard, deps } = setup(async (videos) => videos.map((v) => verdict(v.videoId, false)));
    guard.configure(ON);
    const trailer = document.createElement('ytd-channel-video-player-renderer');
    trailer.innerHTML = `<a href="/watch?v=${B}"><h3>Channel trailer</h3></a>`;
    document.body.append(trailer);
    const el = video(trailer);

    autoplay(el);
    await settle(3000);
    expect(deps.classify).toHaveBeenCalledWith([expect.objectContaining({ videoId: B, title: 'Channel trailer' })]);
    expect(trailer.getAttribute(HOLD)).toBe('blocked');

    guard.configure(OFF);
    expect(trailer.hasAttribute(HOLD)).toBe(false);
    expect(el.play).toHaveBeenCalledTimes(1);
  });

  it('leaves other players (hover previews) alone', async () => {
    const { guard, deps } = setup(async () => []);
    guard.configure(ON);
    const preview = document.createElement('ytd-video-preview');
    document.body.append(preview);
    const el = video(preview);
    autoplay(el);
    await settle();
    expect(el.pause).not.toHaveBeenCalled();
    expect(deps.classify).not.toHaveBeenCalled();
  });
});

describe('topic suggestions on the block screen', () => {
  const offered = () => vi.mocked(showOverlayTopics).mock.calls.at(-1);

  it('are offered once switched on, for a video that matched nothing, and one tap adds the topic', async () => {
    at(`/watch?v=${A}`);
    const suggest = vi.fn(async () => ['sourdough', 'bread baking']);
    const { guard, details } = setup(async (videos) => videos.map((v) => verdict(v.videoId, false)), { suggest });
    details.set(A, { videoId: A, title: 'Easy sourdough starter' });
    guard.configure(ON);
    await settle();
    expect(overlay()?.heading).toBe('This video isn’t on your whitelist');
    expect(suggest).not.toHaveBeenCalled(); // off unless chosen

    // Switched on while the block screen is up: it gains the offer without judging anything again.
    guard.setSuggestTopics(true);
    await settle();
    expect(suggest).toHaveBeenCalledWith(expect.objectContaining({ videoId: A, surface: 'watch' }));
    const [label, topics] = offered()!;
    expect(label).toBe(SUGGESTIONS_LABEL);
    expect(topics.map((t) => t.label)).toEqual(['sourdough', 'bread baking']);

    vi.mocked(updateSettings).mockImplementation(async (patch) => normalizeSettings(patch(ON)));
    await expect(topics[1]!.onAdd()).resolves.toBeNull();
    const patch = vi.mocked(updateSettings).mock.calls.at(-1)![0];
    expect(patch(ON).allow).toEqual(['system design', 'bread baking']);

    guard.setSuggestTopics(false);
    expect(hideOverlayTopics).toHaveBeenCalled();
  });

  it('say so when the topic could not be added because "show me" filled up after the offer', async () => {
    at(`/watch?v=${A}`);
    const suggest = vi.fn(async () => ['sourdough']);
    const { guard, details } = setup(async (videos) => videos.map((v) => verdict(v.videoId, false)), { suggest });
    details.set(A, { videoId: A, title: 'Easy sourdough starter' });
    guard.setSuggestTopics(true);
    guard.configure(ON);
    await settle();
    const full = normalizeSettings({ ...ON, allow: Array.from({ length: MAX_TOPICS }, (_, i) => `topic ${i}`) });
    vi.mocked(updateSettings).mockImplementation(async (patch) => normalizeSettings(patch(full)));
    await expect(offered()![1][0]!.onAdd()).resolves.toBe(`“Show me” is full (${MAX_TOPICS} topics). Remove one to add another.`);
  });

  it.each([
    ['a never-show topic', 'blocked-topic', 'This is on your never-show list'],
    ['a video override', 'video-override', 'You blocked this video'],
    ['a channel override', 'channel-override', 'You blocked this channel'],
  ] as const)('are not offered for a video %s hid, even when switched off and on again', async (_, reason, heading) => {
    at(`/watch?v=${A}`);
    const suggest = vi.fn(async () => ['anything']);
    const { guard, details } = setup(async (videos) => videos.map((v) => verdict(v.videoId, false, { reason })), { suggest });
    details.set(A, { videoId: A, title: 'T' });
    guard.setSuggestTopics(true);
    guard.configure(ON);
    await settle();
    expect(overlay()?.heading).toBe(heading);
    guard.setSuggestTopics(false);
    guard.setSuggestTopics(true);
    await settle();
    expect(suggest).not.toHaveBeenCalled();
    expect(showOverlayTopics).not.toHaveBeenCalled();
  });

  it('are not offered when the video could not be checked', async () => {
    at(`/watch?v=${A}`);
    const suggest = vi.fn(async () => ['anything']);
    const { guard, details } = setup(async () => Promise.reject(new Error('engine down')), { suggest });
    details.set(A, { videoId: A, title: 'T' });
    guard.setSuggestTopics(true);
    guard.configure(ON);
    await settle();
    expect(overlay()?.heading).toBe('Couldn’t check this video');
    guard.setSuggestTopics(false);
    guard.setSuggestTopics(true);
    await settle();
    expect(suggest).not.toHaveBeenCalled();
    expect(showOverlayTopics).not.toHaveBeenCalled();
  });

  it('that arrive after the page moved on are dropped', async () => {
    at(`/watch?v=${A}`);
    let answer: (topics: string[]) => void = () => {};
    const suggest = vi.fn(() => new Promise<string[]>((resolve) => (answer = resolve)));
    const { guard, details } = setup(async (videos) => videos.map((v) => verdict(v.videoId, v.videoId === B)), { suggest });
    details.set(A, { videoId: A, title: 'Hidden' });
    details.set(B, { videoId: B, title: 'Allowed' });
    guard.setSuggestTopics(true);
    guard.configure(ON);
    await settle();
    expect(suggest).toHaveBeenCalledTimes(1);

    at(`/watch?v=${B}`);
    guard.refresh();
    await settle();
    answer(['too late']);
    await settle();
    expect(showOverlayTopics).not.toHaveBeenCalled();
  });
});
