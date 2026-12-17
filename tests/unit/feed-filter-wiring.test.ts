// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Verdict, VideoMeta } from '@/engine/types';
import { extractVideo } from '@/youtube/extract';
import { FeedFilter, type FeedFilterDeps, type FeedFilterOptions } from '@/youtube/feed-filter';

// The real extractor, wrapped so a test can count how many cards a scan re-reads.
vi.mock('@/youtube/extract', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/youtube/extract')>();
  return { ...actual, extractVideo: vi.fn(actual.extractVideo) };
});

const WHITELIST: FeedFilterOptions = { mode: 'whitelist', disableShorts: false, deepCheck: false, debug: false };
const BLOCKLIST: FeedFilterOptions = { ...WHITELIST, mode: 'blocklist' };
const STATE = 'data-ff-state';
const LABEL = 'data-ff-label';

/** An 11-character video id. */
const id = (n: number) => String(n).padStart(11, 'v');

/**
 * A search-result card whose title lives in a text node (no title attribute). The title is an <h3>
 * rather than YouTube's #video-title: jsdom mis-scopes id selectors when an id repeats in a document.
 */
function videoCard(n: number, title: string): HTMLElement {
  const el = document.createElement('ytd-video-renderer');
  el.innerHTML = `<a href="/watch?v=${id(n)}"><h3>${title}</h3></a>`;
  document.body.append(el);
  return el;
}

function playlistCard(n: number): HTMLElement {
  const el = document.createElement('ytd-playlist-renderer');
  el.innerHTML = `<a href="/playlist?list=PL${n}">A playlist</a>`;
  document.body.append(el);
  return el;
}

/** Titles containing "good" are allowed. The topic stands in for something the user typed. */
function verdictFor(meta: Pick<VideoMeta, 'videoId' | 'title'>, extra: Partial<Verdict> = {}): Verdict {
  const allowed = meta.title.includes('good');
  return {
    videoId: meta.videoId,
    allowed,
    reason: allowed ? 'match' : 'no-match',
    allow: { topic: 'secret topic', score: 1, similarity: 0.5, via: '' },
    block: null,
    ...extra,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

type Classify = FeedFilterDeps['classify'];
const classifyAll: Classify = async (videos) => videos.map((v) => verdictFor(v));

let feed: FeedFilter | null = null;

/** A filter wired to spies; `overrides` replaces some of them (the returned `deps` are the spies). */
function setup(overrides: Partial<FeedFilterDeps> = {}) {
  const deps = {
    classify: vi.fn<Classify>(classifyAll),
    onDecision: vi.fn<FeedFilterDeps['onDecision']>(),
    onStall: vi.fn<NonNullable<FeedFilterDeps['onStall']>>(),
    onResume: vi.fn<NonNullable<FeedFilterDeps['onResume']>>(),
    onError: vi.fn<NonNullable<FeedFilterDeps['onError']>>(),
    onRecover: vi.fn<NonNullable<FeedFilterDeps['onRecover']>>(),
  };
  feed = new FeedFilter({ ...deps, ...overrides });
  return { feed, deps };
}

/** Long enough for a scan, a request and its (immediately resolved) answer. */
const settle = () => vi.advanceTimersByTimeAsync(200);
/** Lets the MutationObserver deliver, without reaching the debounced scan. */
const observed = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(extractVideo).mockClear();
});

afterEach(() => {
  feed?.stop();
  feed = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('FeedFilter: settings change while a request is in flight (F4)', () => {
  it('drops the stale answer and still sends the queue the change built', async () => {
    const stale = deferred<Verdict[]>();
    const classify = vi.fn<Classify>(classifyAll).mockReturnValueOnce(stale.promise);
    const { feed } = setup({ classify });
    const card = videoCard(1, 'a good one');
    feed.configure(WHITELIST);
    feed.start();
    await settle();
    expect(classify).toHaveBeenCalledTimes(1);

    feed.configure({ ...WHITELIST, deepCheck: true });
    await settle(); // the rescan queues the card again, but cannot send while the old request is out
    stale.resolve([verdictFor({ videoId: id(1), title: 'a good one' }, { allowed: false, reason: 'no-match' })]);
    await settle();

    expect(classify).toHaveBeenCalledTimes(2);
    expect(card.getAttribute(STATE)).toBe('allow');
  });

  it('has nothing left to send after stop()', async () => {
    const pending = deferred<Verdict[]>();
    const classify = vi.fn<Classify>(() => pending.promise);
    const { feed } = setup({ classify });
    for (let n = 0; n < 60; n++) videoCard(n, 'a good one'); // more than one request's worth
    feed.configure(WHITELIST);
    feed.start();
    await settle();
    feed.stop();
    pending.resolve([]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(classify).toHaveBeenCalledTimes(1);
  });
});

describe('FeedFilter: recycled cards (F28)', () => {
  it('takes the old verdict off a rebound card before the next scan', async () => {
    const { feed } = setup();
    const card = videoCard(1, 'a good one');
    feed.configure(WHITELIST);
    feed.start();
    await settle();
    expect(card.getAttribute(STATE)).toBe('allow');

    card.querySelector('a')!.setAttribute('href', `/watch?v=${id(2)}`);
    card.querySelector('h3')!.textContent = 'something else';
    await observed();
    expect(card.hasAttribute(STATE)).toBe(false);

    await settle();
    expect(card.getAttribute(STATE)).toBe('block');
  });

  it('does not give a card rebound while its video is judged the old video\'s verdict', async () => {
    const answer = deferred<Verdict[]>();
    const classify = vi.fn<Classify>(classifyAll).mockReturnValueOnce(answer.promise);
    const { feed } = setup({ classify });
    const card = videoCard(1, 'a good one');
    feed.configure(WHITELIST);
    feed.start();
    await settle();

    card.querySelector('a')!.setAttribute('href', `/watch?v=${id(2)}`);
    card.querySelector('h3')!.textContent = 'something else';
    answer.resolve([verdictFor({ videoId: id(1), title: 'a good one' })]);
    await observed();
    expect(card.hasAttribute(STATE)).toBe(false);

    await settle();
    expect(card.getAttribute(STATE)).toBe('block');
  });

  it('hides a card whose new video has no title yet', async () => {
    const { feed } = setup();
    const card = videoCard(1, 'a good one');
    feed.configure(WHITELIST);
    feed.start();
    await settle();

    card.querySelector('h3')!.textContent = '';
    await settle();
    expect(card.hasAttribute(STATE)).toBe(false);
  });

  it('never hides a sponsored card, even briefly', async () => {
    const { feed, deps } = setup();
    const ad = document.createElement('ytd-rich-item-renderer');
    ad.innerHTML = `<ytd-ad-slot-renderer><a href="/watch?v=${id(7)}">Sponsored</a></ytd-ad-slot-renderer>`;
    document.body.append(ad);
    feed.configure(WHITELIST);
    feed.start();
    await settle();
    expect(ad.getAttribute(STATE)).toBe('allow');

    ad.querySelector('a')!.setAttribute('href', `/watch?v=${id(8)}`);
    await observed();
    expect(ad.getAttribute(STATE)).toBe('allow');
    await settle();
    expect(ad.getAttribute(STATE)).toBe('allow');
    expect(deps.classify).not.toHaveBeenCalled();
  });

  // Search results put the sponsored marker around the card rather than inside it.
  it.each([
    ['whose title cannot be read', '<a href="https://www.googleadservices.com/pagead/aclk?x=1">Visit site</a>'],
    ['that links to a video', `<a href="/watch?v=${id(9)}"><h3>a sponsored video</h3></a>`],
    ['that has not been filled in yet', ''],
  ])('never hides a card inside a sponsored slot: one %s', async (_, html) => {
    for (const options of [WHITELIST, BLOCKLIST]) {
      const { feed, deps } = setup();
      const slot = document.createElement('ytd-ad-slot-renderer');
      slot.innerHTML = `<ytd-in-feed-ad-layout-renderer><yt-lockup-view-model>${html}</yt-lockup-view-model></ytd-in-feed-ad-layout-renderer>`;
      document.body.append(slot);
      feed.configure(options);
      feed.start();
      await settle();
      expect(slot.querySelector('yt-lockup-view-model')!.getAttribute(STATE)).toBe('allow');
      expect(deps.classify).not.toHaveBeenCalled();
      feed.stop();
      slot.remove();
    }
  });
});

describe('FeedFilter: scans re-read only what changed (F27)', () => {
  it('re-reads the one card that changed, and every card again after the safety interval', async () => {
    const { feed } = setup();
    const cards = [1, 2, 3, 4, 5].map((n) => videoCard(n, 'a good one'));
    feed.configure(WHITELIST);
    feed.start();
    await settle();
    expect(extractVideo).toHaveBeenCalledTimes(5);
    vi.mocked(extractVideo).mockClear();

    // A text node edited in place: neither a child-list nor an attribute change.
    cards[2]!.querySelector('h3')!.firstChild!.nodeValue = 'now something else';
    await settle();
    expect(extractVideo).toHaveBeenCalledTimes(1);
    expect(cards.map((c) => c.getAttribute(STATE))).toEqual(['allow', 'allow', 'block', 'allow', 'allow']);
    vi.mocked(extractVideo).mockClear();

    document.body.append(document.createElement('div')); // nothing to do with any card
    await settle();
    expect(extractVideo).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(5000);
    document.body.append(document.createElement('div'));
    await settle();
    expect(extractVideo).toHaveBeenCalledTimes(5);
  });

  it('mirrors the verdict onto a card nested inside a classified one', async () => {
    const { feed } = setup();
    const outer = document.createElement('ytd-rich-item-renderer');
    outer.innerHTML = `<yt-lockup-view-model><a href="/watch?v=${id(1)}"><h3>a good one</h3></a></yt-lockup-view-model>`;
    document.body.append(outer);
    feed.configure(WHITELIST);
    feed.start();
    await settle();
    expect(outer.getAttribute(STATE)).toBe('allow');
    expect(outer.querySelector('yt-lockup-view-model')!.getAttribute(STATE)).toBe('allow');

    outer.append(document.createElement('yt-lockup-view-model')); // YouTube re-renders the inner card
    await settle();
    expect(outer.lastElementChild!.getAttribute(STATE)).toBe('allow');
  });
});

describe('FeedFilter: classify keeps failing (F30)', () => {
  it('backs off, tells the user after three failures, and recovers on retry', async () => {
    const classify = vi.fn<Classify>().mockRejectedValue(new Error('model failed to load'));
    const { feed, deps } = setup({ classify });
    const card = videoCard(1, 'a good one');
    feed.configure(WHITELIST);
    feed.start();

    await settle();
    expect(classify).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1500);
    expect(classify).toHaveBeenCalledTimes(2);
    expect(deps.onError).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3000);
    expect(classify).toHaveBeenCalledTimes(3);
    expect(deps.onError).toHaveBeenCalledTimes(1);
    expect(deps.onError.mock.calls[0]![0]).toBe('model failed to load');
    expect(card.hasAttribute(STATE)).toBe(false); // fail closed

    classify.mockImplementation(classifyAll);
    deps.onError.mock.calls[0]![1](); // "Try again": at once, not after the six-second back-off
    await vi.advanceTimersByTimeAsync(10);
    expect(classify).toHaveBeenCalledTimes(4);
    expect(card.getAttribute(STATE)).toBe('allow');
    expect(deps.onRecover).toHaveBeenCalledTimes(1);
  });
});

describe('FeedFilter: pausing a feed that hides everything (F31)', () => {
  it('pauses in blocklist mode, and resumes when a card is shown', async () => {
    const { feed, deps } = setup();
    for (let n = 0; n < 30; n++) videoCard(n, 'never show this');
    feed.configure(BLOCKLIST);
    feed.start();
    await settle();
    expect(deps.onStall).toHaveBeenCalledTimes(1);
    expect(deps.onStall.mock.calls[0]![0]).toBe(30);
    expect(document.documentElement.hasAttribute('data-ff-paused')).toBe(true);

    videoCard(99, 'a good one');
    await settle();
    expect(deps.onResume).toHaveBeenCalledTimes(1);
    expect(document.documentElement.hasAttribute('data-ff-paused')).toBe(false);
  });

  it('counts cards hidden without a verdict, but waits for verdicts still on their way', async () => {
    const answer = deferred<Verdict[]>();
    const { feed, deps } = setup({ classify: vi.fn<Classify>(() => answer.promise) });
    videoCard(1, 'a good one');
    for (let n = 0; n < 30; n++) playlistCard(n); // hidden by a whitelist: not a video
    feed.configure(WHITELIST);
    feed.start();
    await settle();
    expect(deps.onStall).not.toHaveBeenCalled();

    answer.resolve([verdictFor({ videoId: id(1), title: 'a good one' })]);
    await settle();
    expect(deps.onStall).not.toHaveBeenCalled();
  });

  it('pauses a page of nothing but cards hidden without a verdict', async () => {
    const { feed, deps } = setup();
    for (let n = 0; n < 30; n++) playlistCard(n);
    feed.configure(WHITELIST);
    feed.start();
    await settle();
    expect(deps.onStall).toHaveBeenCalledTimes(1);
    expect(deps.classify).not.toHaveBeenCalled();
  });

  it('does not count cards YouTube still adds to the page before, kept in the document but hidden', async () => {
    const { feed, deps } = setup();
    const before = document.createElement('ytd-browse');
    before.hidden = true;
    document.body.append(before);
    for (let n = 0; n < 30; n++) before.append(videoCard(n, 'never show this'), playlistCard(n));
    for (let n = 100; n < 120; n++) videoCard(n, 'never show this'); // the page now shown: not a page's worth yet
    feed.configure(WHITELIST);
    feed.start();
    await settle();
    expect(before.querySelectorAll(`[${STATE}="block"]`)).toHaveLength(60); // judged all the same
    expect(deps.onStall).not.toHaveBeenCalled();

    for (let n = 200; n < 210; n++) videoCard(n, 'never show this');
    await settle();
    expect(deps.onStall).toHaveBeenCalledTimes(1);
  });

  it('does not pause in debug mode, where hidden cards stay on screen', async () => {
    const { feed, deps } = setup();
    for (let n = 0; n < 30; n++) videoCard(n, 'never show this');
    feed.configure({ ...BLOCKLIST, debug: true });
    feed.start();
    await settle();
    expect(deps.onStall).not.toHaveBeenCalled();
  });
});

describe('FeedFilter: labels (F32)', () => {
  it('writes no label outside debug mode', async () => {
    const { feed } = setup();
    const card = videoCard(1, 'a good one');
    playlistCard(1);
    feed.configure(WHITELIST);
    feed.start();
    await settle();
    expect(card.getAttribute(STATE)).toBe('allow');
    expect(document.querySelector(`[${LABEL}]`)).toBeNull();
  });

  it('labels cards in debug mode', async () => {
    const { feed } = setup();
    const card = videoCard(1, 'a good one');
    feed.configure({ ...WHITELIST, debug: true });
    feed.start();
    await settle();
    expect(card.getAttribute(LABEL)).toContain('secret topic');
  });
});

describe('FeedFilter: provisional close-call verdicts (F54, F55)', () => {
  it('replaces the provisional verdict on every card and reports only the final one', async () => {
    const evidence = deferred<(VideoMeta | null)[]>();
    const classify = vi.fn<Classify>(async (videos) =>
      videos.map((v) => (v.channelRecent ? verdictFor(v, { allowed: false, reason: 'no-match' }) : verdictFor(v, { wants: ['channel'] }))),
    );
    const { feed, deps } = setup({ classify, enrich: vi.fn(() => evidence.promise) });
    const first = videoCard(1, 'a good close call');
    feed.configure({ ...WHITELIST, deepCheck: true });
    feed.start();

    await settle();
    expect(first.hasAttribute(STATE)).toBe(false); // hidden while the lookup runs

    await vi.advanceTimersByTimeAsync(3500);
    expect(first.getAttribute(STATE)).toBe('allow'); // the first verdict, for now
    expect(deps.onDecision).not.toHaveBeenCalled();

    const second = videoCard(1, 'a good close call'); // the same video appears in another shelf
    await settle();
    expect(second.getAttribute(STATE)).toBe('allow');

    evidence.resolve([{ videoId: id(1), title: 'a good close call', channelRecent: [{ title: 'unrelated upload' }] }]);
    await settle();
    expect(first.getAttribute(STATE)).toBe('block');
    expect(second.getAttribute(STATE)).toBe('block');
    expect(deps.onDecision).toHaveBeenCalledTimes(1);
    expect(deps.onDecision.mock.calls[0]![0].allowed).toBe(false);
  });
});

describe('FeedFilter: the page of an opened playlist', () => {
  /** A page of YouTube's, holding what is given. */
  function browsePage(subtype: string, ...children: Element[]): HTMLElement {
    const page = document.createElement('ytd-browse');
    page.setAttribute('page-subtype', subtype);
    page.append(...children);
    document.body.append(page);
    return page;
  }
  /** YouTube draws playlist rows and recommendations with the same element. */
  function lockup(n: number, title: string): HTMLElement {
    const el = document.createElement('yt-lockup-view-model');
    el.innerHTML = `<a href="/watch?v=${id(n)}&list=PLx"><h3>${title}</h3></a>`;
    return el;
  }

  it.each([WHITELIST, { ...WHITELIST, disableShorts: true }, BLOCKLIST])('is neither judged nor counted: %o', async (options) => {
    const { feed, deps } = setup();
    const rows = Array.from({ length: 40 }, (_, n) => lockup(n, 'never show this'));
    browsePage('playlist', ...rows);
    feed.configure(options);
    feed.start();
    await settle();
    expect(rows.filter((row) => row.hasAttribute(STATE))).toEqual([]);
    expect(deps.classify).not.toHaveBeenCalled();
    expect(deps.onStall).not.toHaveBeenCalled();
  });

  it('is the only page left alone: the same cards anywhere else are judged', async () => {
    const { feed } = setup();
    const [row, video] = [lockup(1, 'never show this'), lockup(1, 'never show this')];
    browsePage('playlist', row);
    browsePage('channels', video);
    feed.configure(WHITELIST);
    feed.start();
    await settle();
    expect(row.hasAttribute(STATE)).toBe(false);
    expect(video.getAttribute(STATE)).toBe('block');
  });
});

describe('FeedFilter: cards that name no channel', () => {
  const nameless = (n: number) => videoCard(n, 'a title without a channel');
  const named = (n: number) => {
    const el = videoCard(n, 'a title with a channel');
    el.insertAdjacentHTML('beforeend', '<a href="/@someone">Someone</a>');
    return el;
  };

  it('are judged again wherever they appear next: the page they are on tells whose they are', async () => {
    // Hidden in search, where nothing matches; shown on the page of a channel the user always allows.
    const classify = vi.fn<Classify>(classifyAll);
    const { feed } = setup({ classify });
    const inSearch = nameless(1);
    feed.configure(WHITELIST);
    feed.start();
    await settle();
    expect(inSearch.getAttribute(STATE)).toBe('block');

    classify.mockImplementation(async (videos) => videos.map((v) => verdictFor(v, { allowed: true, reason: 'channel-override' })));
    feed.navigated();
    const onChannelPage = nameless(1);
    await settle();
    expect(onChannelPage.getAttribute(STATE)).toBe('allow');
    expect(classify).toHaveBeenCalledTimes(2);
  });

  it('keep their verdict while they stay, and a card that names its channel keeps it on every page', async () => {
    const { feed, deps } = setup();
    nameless(1);
    named(2);
    feed.configure(WHITELIST);
    feed.start();
    await settle();
    expect(deps.classify).toHaveBeenCalledTimes(1);

    feed.navigated(); // every card is read again
    named(2);
    await settle();
    expect(deps.classify).toHaveBeenCalledTimes(1);
  });
});
