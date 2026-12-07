// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Verdict } from '@/engine/types';
import { normalizeSettings, type Settings } from '@/shared/settings';
import { showOverlay, type OverlayContent } from '@/youtube/overlay';
import type { PageBridge } from '@/youtube/page-bridge';
import { WatchGuard, type WatchGuardDeps } from '@/youtube/watch-guard';
import { autoplay, fakeBridge, mainPlayer, verdict } from '../helpers/watch-fakes';

/**
 * The watch guard's basic states, driven through its public calls the way the content script
 * drives them: consent, Shorts off, failing closed, and in-page navigation. The finer points of
 * releasing, players outside the watch page and looking closer are in watch-guard.test.ts.
 */

vi.mock('@/youtube/overlay', () => ({
  showOverlay: vi.fn(),
  hideOverlay: vi.fn(),
  showOverlayTopics: vi.fn(),
  hideOverlayTopics: vi.fn(),
  showPill: vi.fn(),
  hidePill: vi.fn(),
}));
vi.mock('@/youtube/gather', () => ({ gatherEvidence: vi.fn(async (meta: unknown) => meta) }));

const A = 'aaaaaaaaaaa';
const B = 'bbbbbbbbbbb';
const ON: Settings = normalizeSettings({ consent: true, allow: ['system design'] });

let guard: WatchGuard | null = null;

function setup(classify: WatchGuardDeps['classify']) {
  const { bridge, details, players } = fakeBridge();
  const deps = { classify: vi.fn(classify), onDecision: vi.fn(), bridge: bridge as unknown as PageBridge };
  guard = new WatchGuard(deps);
  return { guard, deps, bridge, details, players };
}

const at = (path: string) => history.replaceState(null, '', path);
const settle = (ms = 50) => vi.advanceTimersByTimeAsync(ms);
const overlay = (): OverlayContent | undefined => vi.mocked(showOverlay).mock.calls.at(-1)?.[0];
const watchState = () => document.documentElement.getAttribute('data-ff-watch');

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  at('/');
});

afterEach(() => {
  guard?.dispose();
  guard = null;
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe('before the user has agreed (F9)', () => {
  const NO_CONSENT: Settings = normalizeSettings({ consent: false, allow: ['system design'], disableShorts: true });

  it.each([`/watch?v=${A}`, `/shorts/${A}`])('lets go of %s held ahead of its settings, and reads nothing about it', async (path) => {
    at(path);
    const { guard, deps, bridge } = setup(async (videos) => videos.map((v) => verdict(v.videoId, false)));
    guard.holdEarly();
    const el = mainPlayer();
    autoplay(el);
    expect(el.pause).toHaveBeenCalled();

    guard.configure(NO_CONSENT);
    await settle(8000);
    expect(watchState()).toBeNull();
    expect(el.play).toHaveBeenCalledTimes(1);
    expect(showOverlay).not.toHaveBeenCalled();
    expect(deps.classify).not.toHaveBeenCalled();
    expect(bridge.requestDetails).not.toHaveBeenCalled();
    expect(bridge.players).not.toHaveBeenCalled();
  });

  it('leaves the miniplayer alone', async () => {
    const { guard, deps, bridge } = setup(async (videos) => videos.map((v) => verdict(v.videoId, false)));
    guard.configure(NO_CONSENT);
    const mini = document.createElement('ytd-miniplayer');
    document.body.append(mini);
    const el = mainPlayer(mini);
    autoplay(el);
    await settle(3000);
    expect(mini.hasAttribute('data-ff-hold')).toBe(false);
    expect(el.pause).not.toHaveBeenCalled();
    expect(deps.classify).not.toHaveBeenCalled();
    expect(bridge.players).not.toHaveBeenCalled();
  });
});

describe('Shorts turned off (F38)', () => {
  // No topics: filtering itself is off, so only the Shorts setting can stop anything.
  const NO_TOPICS: Settings = normalizeSettings({ consent: true });

  it('blocks a Short by the setting alone, without judging it', async () => {
    at(`/shorts/${A}`);
    const { guard, deps } = setup(async (videos) => videos.map((v) => verdict(v.videoId, true)));
    const el = mainPlayer();
    autoplay(el);
    guard.configure({ ...NO_TOPICS, disableShorts: true });
    await settle();
    expect(watchState()).toBe('blocked');
    expect(overlay()?.heading).toBe('Shorts are turned off');
    expect(el.paused).toBe(true);
    expect(deps.classify).not.toHaveBeenCalled();
  });

  it('leaves Shorts alone when they are not turned off, and other videos alone when they are', async () => {
    at(`/shorts/${A}`);
    const { guard, deps } = setup(async (videos) => videos.map((v) => verdict(v.videoId, false)));
    guard.configure(NO_TOPICS);
    await settle();
    expect(watchState()).toBeNull();

    at(`/watch?v=${B}`);
    guard.configure({ ...NO_TOPICS, disableShorts: true });
    await settle();
    expect(watchState()).toBeNull();
    expect(showOverlay).not.toHaveBeenCalled();
    expect(deps.classify).not.toHaveBeenCalled();
  });
});

describe('failing closed (F29)', () => {
  it('blocks a video it cannot classify, and lets it go once "Try again" works', async () => {
    at(`/watch?v=${A}`);
    let failing = true;
    const { guard, details, players } = setup(async (videos) => {
      if (failing) throw new Error('Inference worker stopped responding');
      return videos.map((v) => verdict(v.videoId, true));
    });
    details.set(A, { videoId: A, title: 'Allowed once it can be checked' });
    players.main = A;
    const el = mainPlayer();
    autoplay(el);
    guard.configure(ON);
    await settle();
    expect(watchState()).toBe('blocked');
    expect(overlay()).toMatchObject({ heading: 'Couldn’t check this video', detail: 'Inference worker stopped responding' });
    expect(el.paused).toBe(true);

    failing = false;
    overlay()!.actions.find((a) => a.label === 'Try again')!.onClick();
    await settle(200);
    expect(watchState()).toBeNull();
    expect(el.play).toHaveBeenCalledTimes(1);
  });

  it('blocks a video for which no verdict comes back', async () => {
    at(`/watch?v=${A}`);
    const { guard, details } = setup(async () => []);
    details.set(A, { videoId: A, title: 'T' });
    guard.configure(ON);
    await settle();
    expect(watchState()).toBe('blocked');
    expect(overlay()?.heading).toBe('Couldn’t check this video');
  });
});

describe('in-page navigation (F10, F29)', () => {
  it('checks the new video, and drops the verdict for the video before when it arrives late', async () => {
    at(`/watch?v=${A}`);
    const answers = new Map<string, (verdicts: Verdict[]) => void>();
    const { guard, deps, details, players } = setup((videos) => new Promise((resolve) => answers.set(videos[0]!.videoId, resolve)));
    details.set(A, { videoId: A, title: 'First' });
    details.set(B, { videoId: B, title: 'Second' });
    guard.configure(ON);
    await settle();
    expect([...answers.keys()]).toEqual([A]);

    at(`/watch?v=${B}`);
    guard.refresh();
    await settle();
    expect([...answers.keys()]).toEqual([A, B]);

    answers.get(A)!([verdict(A, false)]);
    await settle();
    expect(watchState()).toBe('pending');
    expect(showOverlay).not.toHaveBeenCalled();
    expect(deps.onDecision).not.toHaveBeenCalled();

    players.main = B;
    answers.get(B)!([verdict(B, true)]);
    await settle(200);
    expect(watchState()).toBeNull();
    expect(deps.onDecision).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ videoId: B }));
  });

  it('holds and blocks a disallowed video opened from an allowed one', async () => {
    at(`/watch?v=${A}`);
    const { guard, details, players } = setup(async (videos) => videos.map((v) => verdict(v.videoId, v.videoId === A)));
    details.set(A, { videoId: A, title: 'Allowed' });
    details.set(B, { videoId: B, title: 'Not allowed' });
    players.main = A;
    const el = mainPlayer();
    guard.configure(ON);
    await settle();
    autoplay(el);
    expect(watchState()).toBeNull();

    at(`/watch?v=${B}`);
    guard.refresh();
    expect(watchState()).toBe('pending');
    expect(el.paused).toBe(true);
    await settle();
    expect(watchState()).toBe('blocked');
    expect(overlay()?.heading).toBe('This video isn’t on your whitelist');
    expect(el.paused).toBe(true);
  });
});
