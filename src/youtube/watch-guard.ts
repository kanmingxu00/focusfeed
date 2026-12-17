import { channelOverrideFor } from '@/engine/overrides';
import type { EvidenceKind, Verdict, VideoMeta } from '@/engine/types';
import {
  addToList,
  filterMode,
  hasTopic,
  MAX_TOPICS,
  updateSettings,
  upsertChannelOverride,
  upsertVideoOverride,
  type Settings,
} from '@/shared/settings';
import { extractVideo, isPlayerPage, parseVideoDetailsFromHtml, parseVideoUrl, playerPageKey } from './extract';
import { describeVerdict } from './feed-filter';
import { gatherEvidence } from './gather';
import { hideOverlay, hideOverlayTopics, hidePill, showOverlay, showOverlayTopics, showPill, type OverlayContent } from './overlay';
import type { PageBridge } from './page-bridge';
import { ATTR } from './selectors';

export interface WatchGuardDeps {
  classify(videos: VideoMeta[]): Promise<Verdict[]>;
  onDecision(verdict: Verdict): void;
  bridge: PageBridge;
  /** Topics that would get a hidden video shown, for its block screen (see Classifier.suggestTopics). */
  suggest?(video: VideoMeta): Promise<string[]>;
}

/** Above the topics a block screen offers. */
export const SUGGESTIONS_LABEL = 'Add a topic to show videos like this';

const BRIDGE_TIMEOUT_MS = 2500;
const BRIDGE_POLL_MS = 150;
/** How long to wait for the channel shown under the video, which the page learns a moment after the player's details. */
const SHOWN_CHANNEL_TIMEOUT_MS = 1500;
/** How long the watch page's own HTML may take when the page itself has published nothing. */
const FETCH_TIMEOUT_MS = 5000;
/** Upper bound on how long close calls may wait for a transcript or channel feed, all looks together. */
const EVIDENCE_TIMEOUT_MS = 4000;
/** A first look can make a second kind of evidence worth having (the channel lifts the page into the transcript's range); never more. */
const MAX_LOOKS = 2;
/** How long an allowed video may wait for the player to load it before the page is shown anyway, without starting playback. */
const PLAYER_WAIT_MS = 2500;
/** The players of the watch page and of Shorts (the main one moves into the miniplayer). */
const MAIN_PLAYER_VIDEOS = '#movie_player video, #shorts-player video';
/** Players outside the watch page. Hover previews on feed cards are not among them and are never touched. */
const OFF_PAGE_PLAYERS = 'ytd-miniplayer, ytd-channel-video-player-renderer';
const TRAILER = 'ytd-channel-video-player-renderer';

type Mode = 'idle' | 'pending' | 'blocked' | 'allowed';

/** What the address plays: the video it names, or (`videoId` null) one only the player knows, as for a clip or a channel's live stream. */
interface PageTarget {
  videoId: string | null;
  isShort: boolean;
}

function pageTarget(href: string): PageTarget | null {
  return parseVideoUrl(href) ?? (isPlayerPage(href) ? { videoId: null, isShort: false } : null);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Guards playback. Whenever the URL points at a video (direct link, SPA navigation, autoplay,
 * Shorts swipe, a clip or a channel's live stream) the player is hidden and paused until the
 * video has been classified; disallowed videos get a full-page block screen. Outside the watch
 * page, the miniplayer and a channel's trailer are held while what they play is not allowed.
 */
export class WatchGuard {
  private settings: Settings | null = null;
  private key: string | null = null;
  private target: PageTarget | null = null;
  /** The video the current page plays, once known (for a clip or a live stream, from the player). */
  private videoId: string | null = null;
  private run = 0;
  private mode: Mode = 'idle';
  private readonly paused = new Set<HTMLVideoElement>();
  /** A player on this page tried to play while it was being checked. */
  private playAttempted = false;
  /** Verdicts under the current settings, so a video seen again (in the miniplayer, say) is not judged again. */
  private readonly verdicts = new Map<string, boolean>();
  /** The allowed video each element was showing; forgotten as soon as it loads anything else. */
  private readonly released = new WeakMap<HTMLVideoElement, string>();
  /** Off-page players held by the guard, and the container hidden with each. */
  private readonly held = new Map<HTMLVideoElement, Element>();
  /** The off-page check under way for an element, by the round it belongs to. */
  private readonly checking = new WeakMap<HTMLVideoElement, number>();
  /** Bumped whenever off-page checks under way must be discarded (settings changed, the watch page took over). */
  private offPageRun = 0;
  /** The video this document was loaded at; only its title can be trusted to be in the tab title. */
  private readonly initialVideoId = parseVideoUrl(location.href)?.videoId ?? null;
  private navigatedAway = false;
  /** The block screen offers topics to add (an opt-in setting that changes no verdict). */
  private suggestTopics = false;
  /** The video on the block screen, while topics may be offered for it. */
  private offer: { meta: VideoMeta } | null = null;

  constructor(private readonly deps: WatchGuardDeps) {
    const onPlay = (event: Event) => {
      const video = event.target;
      if (!(video instanceof HTMLVideoElement)) return;
      if (this.mode === 'pending' || this.mode === 'blocked') {
        if (video.matches(MAIN_PLAYER_VIDEOS)) this.playAttempted = true;
        this.pause(video);
      } else if (this.mode === 'idle' && event.type === 'play') {
        this.guardOffPage(video);
      }
    };
    document.addEventListener('play', onPlay, true);
    document.addEventListener('playing', onPlay, true);
    // New media in an element: whatever it was allowed to show before says nothing about what it shows now.
    document.addEventListener('loadstart', (event) => event.target instanceof HTMLVideoElement && this.released.delete(event.target), true);
    // The block screen cannot be drawn over a fullscreen player, and YouTube's "f" key can re-enter fullscreen behind it.
    document.addEventListener('fullscreenchange', () => this.mode === 'blocked' && leaveFullscreen());
  }

  /** Before settings are known: hold any video the page was opened on, so nothing flashes or plays. */
  holdEarly(): void {
    if (pageTarget(location.href)) this.setMode('pending');
  }

  /**
   * New settings. Everything is judged again under them, except that an allowed video stays on
   * screen and playing while that happens: it is stopped only if its verdict changes.
   */
  configure(settings: Settings): void {
    this.settings = settings;
    this.verdicts.clear();
    this.recheckOffPage();
    const target = this.target;
    // Shorts just switched off is not a verdict to re-check: the Short is stopped whatever it is about.
    const quiet = this.mode === 'allowed' && target && this.videoId && !this.shortsOff(target, settings);
    if (quiet && this.keyFor(pageTarget(location.href), settings) === this.key) {
      void this.evaluate({ ...target, videoId: this.videoId }, ++this.run, settings, true);
      return;
    }
    this.refresh(true);
  }

  /**
   * Whether block screens offer topics to add. Changes no verdict, so nothing is judged again: a
   * block screen already up gains or loses its offer.
   */
  setSuggestTopics(on: boolean): void {
    if (on === this.suggestTopics) return;
    this.suggestTopics = on;
    if (on) this.offerTopics();
    else hideOverlayTopics();
  }

  /** Stops guarding and releases anything held (the extension was reloaded or removed). */
  dispose(): void {
    this.settings = null;
    this.key = null;
    this.run++;
    this.setMode('idle', pageTarget(location.href) !== null);
    this.releaseOffPage(true);
  }

  /** Re-evaluates the current URL. Cheap to call often; only acts when the target video changes. */
  refresh(force = false): void {
    const target = pageTarget(location.href);
    // Noted before settings are known too: a navigation then still makes the tab title untrustworthy.
    if ((target?.videoId ?? null) !== this.initialVideoId) this.navigatedAway = true;
    const settings = this.settings;
    if (!settings) return;
    const key = this.keyFor(target, settings);
    if (!force && key === this.key) return;

    this.key = key;
    this.target = target;
    this.videoId = target?.videoId ?? null;
    this.playAttempted = false;
    const run = ++this.run;
    // Letting go of a page that still shows a video (filtering is off for it): what was held for the check plays on.
    if (!target || !key) return this.setMode('idle', target !== null);

    this.setMode('pending');
    if (this.shortsOff(target, settings)) {
      return this.block({
        heading: 'Shorts are turned off',
        detail: 'You turned off Shorts in Guestlist.',
        actions: [this.backAction(true)],
      });
    }
    void this.evaluate(target, run, settings);
  }

  private shortsOff(target: PageTarget | null, settings: Settings): boolean {
    return settings.consent && settings.enabled && settings.disableShorts && Boolean(target?.isShort);
  }

  /** What identifies the guarded page; null when it is not guarded. */
  private keyFor(target: PageTarget | null, settings: Settings): string | null {
    if (!target || (filterMode(settings) === 'off' && !this.shortsOff(target, settings))) return null;
    return target.videoId ?? `page:${playerPageKey(location.href)}`;
  }

  /** `quiet`: the video is already allowed and playing; it is only stopped if the new verdict blocks it. */
  private async evaluate(target: PageTarget, run: number, settings: Settings, quiet = false): Promise<void> {
    const current = () => run === this.run;
    try {
      const videoId = target.videoId ?? (await this.resolvePlayerVideo(current));
      if (!current()) return;
      // Nothing plays on this page (a channel that is not live): there is nothing to guard.
      if (!videoId) return this.setMode('idle', true);
      this.videoId = videoId;

      const judged = await this.judge({ videoId, isShort: target.isShort }, current, settings);
      if (!judged || !current()) return;
      const { verdict, meta } = judged;
      this.verdicts.set(videoId, verdict.allowed);
      this.deps.onDecision(verdict);
      const label = settings.debug ? describeVerdict(verdict) : null;
      if (label) document.documentElement.setAttribute(ATTR.verdict, label);
      else {
        // A quiet re-check after debug was switched off: the pill and its topic names go.
        document.documentElement.removeAttribute(ATTR.verdict);
        hidePill();
      }

      if (!verdict.allowed) {
        this.block(this.blockScreen(verdict, meta, settings));
        // Only for a video that matched nothing the user asked for: one hidden by a never-show topic stays hidden.
        if (verdict.reason === 'no-match') {
          this.offer = { meta };
          this.offerTopics();
        }
        return;
      }
      if (!quiet) await this.release(videoId, target.isShort, current);
      if (label && current()) showPill(label);
    } catch (error) {
      // A video that is already playing is not stopped because checking it again failed.
      if (!current() || quiet) return;
      // Fail closed: an unclassifiable video stays blocked, but the user can retry.
      this.block({
        heading: 'Couldn’t check this video',
        detail: error instanceof Error ? error.message : String(error),
        actions: [{ label: 'Try again', primary: true, onClick: () => this.refresh(true) }, this.backAction(false)],
      });
    }
  }

  /**
   * The verdict for a video, looking closer when it is a close call and the user allows it: at most
   * twice, never asking again for evidence already looked up, all within one time limit. Null when
   * superseded.
   */
  private async judge(
    { videoId, isShort }: { videoId: string; isShort: boolean },
    current: () => boolean,
    settings: Settings,
  ): Promise<{ verdict: Verdict; meta: VideoMeta } | null> {
    const details = await this.metadata(videoId, current);
    if (!details || !current()) return null;
    let meta: VideoMeta = { ...details, surface: 'watch' };
    let verdict = await this.classifyOne(meta);

    // Many music videos are shown under the artist's channel but uploaded to the label's. Waited for only where it
    // matters: when a choice about a channel could change the verdict, and for the channel a block screen offers.
    const overridden = verdict.reason === 'video-override' || verdict.reason === 'channel-override';
    if (!isShort && meta.shownAs === undefined && (!verdict.allowed || (!overridden && settings.channelOverrides.length > 0))) {
      const shownAs = await this.shownChannel(videoId, current);
      if (!current()) return null;
      if (shownAs) {
        meta = { ...meta, shownAs };
        verdict = await this.classifyOne(meta);
      }
    }

    const tried = new Set<EvidenceKind>();
    const deadline = Date.now() + EVIDENCE_TIMEOUT_MS;
    for (let look = 0; look < MAX_LOOKS && settings.deepCheck; look++) {
      if (!current()) return null;
      const wants = (verdict.wants ?? []).filter((kind) => !tried.has(kind));
      const timeLeft = deadline - Date.now();
      if (wants.length === 0 || timeLeft <= 0) break;
      for (const kind of wants) tried.add(kind);
      const enriched = await gatherEvidence(meta, wants, { bridge: this.deps.bridge, surface: 'watch', timeoutMs: timeLeft });
      if (!current()) return null;
      if (enriched === meta) break;
      meta = enriched;
      verdict = await this.classifyOne(meta);
    }
    return current() ? { verdict, meta } : null;
  }

  /** The channel the page shows this video under, if that is another one than the uploader's. */
  private async shownChannel(videoId: string, current: () => boolean): Promise<VideoMeta['shownAs']> {
    const deadline = Date.now() + SHOWN_CHANNEL_TIMEOUT_MS;
    while (current()) {
      this.deps.bridge.requestDetails(videoId);
      await sleep(BRIDGE_POLL_MS);
      const shownAs = this.deps.bridge.get(videoId)?.shownAs;
      if (shownAs !== undefined || Date.now() >= deadline) return shownAs;
    }
    return undefined;
  }

  private async classifyOne(meta: VideoMeta): Promise<Verdict> {
    const [verdict] = await this.deps.classify([meta]);
    if (!verdict) throw new Error('No verdict came back for this video.');
    return verdict;
  }

  /**
   * The video a clip or live-stream page plays, from the page's own data for this address (never
   * the page before). Null when nothing tried to play by the deadline; throws when something did
   * but cannot be identified, so that it stays blocked.
   */
  private async resolvePlayerVideo(current: () => boolean): Promise<string | null> {
    const deadline = Date.now() + BRIDGE_TIMEOUT_MS;
    while (current()) {
      const { page } = await this.deps.bridge.players();
      if (page) return page;
      if (Date.now() >= deadline) break;
      await sleep(BRIDGE_POLL_MS);
    }
    if (this.playAttempted) throw new Error('Guestlist couldn’t tell which video this page plays.');
    return null;
  }

  /**
   * Shows an allowed video once the player really holds it. A verdict that comes back fast (from a
   * cache) can arrive while the player still holds the video before, which may be a blocked one;
   * until the player has loaded the allowed one the page stays hidden and held. A player that cannot
   * say is trusted; one still holding another video after PLAYER_WAIT_MS is shown, but not started.
   */
  private async release(videoId: string, isShort: boolean, current: () => boolean): Promise<void> {
    const deadline = Date.now() + PLAYER_WAIT_MS;
    let holds = await this.loadedVideo(isShort);
    while (current() && holds !== undefined && holds !== videoId && Date.now() < deadline) {
      await sleep(BRIDGE_POLL_MS);
      holds = await this.loadedVideo(isShort);
    }
    if (!current()) return;
    const ready = holds === undefined || holds === videoId;
    this.setMode('allowed', ready);
    if (ready) for (const video of document.querySelectorAll<HTMLVideoElement>(MAIN_PLAYER_VIDEOS)) this.released.set(video, videoId);
  }

  private async loadedVideo(isShort: boolean): Promise<string | undefined> {
    const players = await this.deps.bridge.players();
    return isShort ? players.shorts : players.main;
  }

  private blockScreen(verdict: Verdict, meta: VideoMeta, settings: Settings): OverlayContent {
    const channel = meta.shownAs?.channel ?? meta.channel;
    const channelOverride = channel ? channelOverrideFor(meta, 'allow') : null;
    return {
      ...explain(verdict, settings.threshold),
      title: meta.title,
      subtitle: channel,
      actions: [
        this.backAction(true),
        {
          label: 'Allow this video',
          onClick: () =>
            void updateSettings((s) => ({
              ...s,
              videoOverrides: upsertVideoOverride(s.videoOverrides, { videoId: meta.videoId, label: meta.title, mode: 'allow' }),
            })),
        },
        ...(channelOverride
          ? [
              {
                label: `Always allow ${truncate(channelOverride.label, 28)}`,
                // Saved with every identifier the page knows, so it also applies to the channel's feed cards.
                onClick: () =>
                  void updateSettings((s) => ({ ...s, channelOverrides: upsertChannelOverride(s.channelOverrides, channelOverride) })),
              },
            ]
          : []),
      ],
    };
  }

  /** Asks which topics would show the video on the block screen, and offers them there once known. */
  private offerTopics(): void {
    const offer = this.offer;
    const suggest = this.deps.suggest;
    if (!offer || !this.suggestTopics || !suggest) return;
    const still = () => this.offer === offer && this.mode === 'blocked' && this.suggestTopics;
    suggest(offer.meta).then(
      (topics) => {
        if (!still() || topics.length === 0) return;
        showOverlayTopics(
          SUGGESTIONS_LABEL,
          topics.map((topic) => ({ label: topic, onAdd: () => addSuggestion(topic) })),
        );
      },
      // A nicety: when it cannot be had, the block screen simply has no offer.
      () => undefined,
    );
  }

  private backAction(primary: boolean) {
    return {
      label: 'Back to my feed',
      primary,
      onClick: () => {
        location.assign('/');
      },
    };
  }

  /**
   * Best available metadata: what the page itself holds; failing that, the watch page's HTML
   * (fetched without cookies, while still listening to the page, which may publish after all);
   * the tab title only when this document was loaded at this very video, since during in-page
   * navigation it still shows the video before. Null when superseded; throws when nothing usable came.
   */
  private async metadata(videoId: string, current: () => boolean): Promise<VideoMeta | null> {
    const fromPage = await this.waitForDetails(videoId, BRIDGE_TIMEOUT_MS, current);
    if (fromPage || !current()) return fromPage;

    let settled = false;
    const controller = new AbortController();
    const stillListening = this.waitForDetails(videoId, FETCH_TIMEOUT_MS, () => current() && !settled).finally(() => controller.abort());
    const found = await firstFound([this.fetchDetails(videoId, controller.signal), stillListening]);
    settled = true;
    if (!current()) return null;
    if (found) return found;

    const title = document.title.replace(/^\(\d+\)\s*/, '').replace(/\s*-\s*YouTube$/, '').trim();
    if (this.navigatedAway || videoId !== this.initialVideoId || !title || title === 'YouTube') {
      throw new Error('Video details were not available.');
    }
    return { videoId, title };
  }

  /** What the page publishes about a video, asking it again until `ms` has passed or `keepWaiting` says stop. */
  private async waitForDetails(videoId: string, ms: number, keepWaiting: () => boolean): Promise<VideoMeta | null> {
    const deadline = Date.now() + ms;
    for (;;) {
      const meta = this.deps.bridge.get(videoId);
      if (meta) return meta;
      if (!keepWaiting() || Date.now() >= deadline) return null;
      this.deps.bridge.requestDetails(videoId);
      await sleep(BRIDGE_POLL_MS);
    }
  }

  /**
   * The watch page's HTML, as an anonymous visitor gets it: no cookies, no redirect followed, nothing left in the
   * browser's cache, and only the origin as referrer (the address of the page the user is on would tie the request
   * to their visit).
   * Null on any failure.
   */
  private async fetchDetails(videoId: string, signal: AbortSignal): Promise<VideoMeta | null> {
    try {
      const response = await fetch(`/watch?v=${encodeURIComponent(videoId)}`, { credentials: 'omit', referrerPolicy: 'origin', redirect: 'manual', cache: 'no-store', signal });
      if (!response.ok) return null;
      return parseVideoDetailsFromHtml(await response.text(), videoId);
    } catch {
      return null;
    }
  }

  // ---- players outside the watch page: the miniplayer and a channel's trailer -------------------------

  /** A player outside the watch page started: it may play only a video that is allowed. */
  private guardOffPage(video: HTMLVideoElement): void {
    if (!this.settings || filterMode(this.settings) === 'off' || this.released.has(video)) return;
    // On a clip or live page whose player had nothing to play at first, the main player counts too.
    const container = video.closest(OFF_PAGE_PLAYERS) ?? (isPlayerPage(location.href) ? video.closest('#movie_player') : null);
    if (container) void this.checkOffPage(video, container);
  }

  private async checkOffPage(video: HTMLVideoElement, container: Element): Promise<void> {
    const run = this.offPageRun;
    const current = () => run === this.offPageRun;
    video.pause();
    this.hold(video, container, 'pending');
    if (this.checking.get(video) === run) return;
    this.checking.set(video, run);
    try {
      const videoId = await this.offPageVideo(container);
      if (!current()) return;
      // A player that cannot say what it holds (an advert, say): Guestlist is not an ad blocker, so it plays.
      const allowed = videoId === undefined || (this.verdicts.get(videoId) ?? (await this.judgeOffPage(videoId, container, current)));
      if (!current()) return;
      if (!allowed) return this.hold(video, container, 'blocked');
      if (videoId) this.released.set(video, videoId);
      this.unhold(video, true);
    } catch {
      // Fail closed for this one player: it stays paused and hidden, and starting it again checks again.
      if (current()) this.hold(video, container, 'blocked');
    } finally {
      if (this.checking.get(video) === run) this.checking.delete(video);
    }
  }

  private async offPageVideo(container: Element): Promise<string | undefined> {
    if (!container.matches(TRAILER)) return (await this.deps.bridge.players()).main;
    return extractVideo(container)?.videoId ?? (await this.deps.bridge.players()).trailer;
  }

  /** Judged on what the page knows about the video, or for a trailer on its title, like a card. No lookups. */
  private async judgeOffPage(videoId: string, container: Element, current: () => boolean): Promise<boolean> {
    const details = await this.waitForDetails(videoId, BRIDGE_TIMEOUT_MS, current);
    const card = container.matches(TRAILER) ? extractVideo(container) : null;
    const meta: VideoMeta | null = details ? { ...details, surface: 'watch' } : card?.videoId === videoId && card.title ? card : null;
    if (!meta) throw new Error('Video details were not available.');
    const verdict = await this.classifyOne(meta);
    if (current()) {
      this.verdicts.set(videoId, verdict.allowed);
      this.deps.onDecision(verdict);
    }
    return verdict.allowed;
  }

  private hold(video: HTMLVideoElement, container: Element, state: 'pending' | 'blocked'): void {
    this.held.set(video, container);
    container.setAttribute(ATTR.hold, state);
  }

  private unhold(video: HTMLVideoElement, resume: boolean): void {
    const container = this.held.get(video);
    this.held.delete(video);
    if (container && ![...this.held.values()].includes(container)) container.removeAttribute(ATTR.hold);
    if (resume && video.isConnected && video.paused) void video.play().catch(() => {});
  }

  /** Lets every off-page player go; `resume` starts what the guard stopped (filtering was switched off). */
  private releaseOffPage(resume: boolean): void {
    this.offPageRun++;
    for (const video of [...this.held.keys()]) this.unhold(video, resume);
  }

  /** New settings: held players are judged again under them, or let go when filtering is off. */
  private recheckOffPage(): void {
    const settings = this.settings;
    if (!settings || filterMode(settings) === 'off') return this.releaseOffPage(true);
    this.offPageRun++;
    for (const [video, container] of [...this.held]) void this.checkOffPage(video, container);
  }

  // ---- page state -----------------------------------------------------------------------------------

  private block(content: OverlayContent): void {
    this.setMode('blocked');
    leaveFullscreen();
    showOverlay(content);
  }

  /** `resume`: start again what was paused for the check (on release, or when letting go of the page). */
  private setMode(mode: Mode, resume = mode === 'allowed'): void {
    this.mode = mode;
    // Whatever was offered belonged to the block screen before.
    this.offer = null;
    const root = document.documentElement;
    if (mode === 'pending' || mode === 'blocked') {
      root.setAttribute(ATTR.watch, mode);
      for (const video of document.querySelectorAll('video')) this.pause(video);
    } else {
      root.removeAttribute(ATTR.watch);
    }
    // The watch page has taken over: off-page holds and checks under way no longer apply.
    if (mode !== 'idle') this.releaseOffPage(false);
    if (mode === 'idle' || mode === 'pending') root.removeAttribute(ATTR.verdict);
    if (mode !== 'blocked') hideOverlay();
    if (mode !== 'allowed') hidePill();
    if (mode === 'allowed' || mode === 'idle') {
      // Only what is still on the page and still paused: the user may have started or removed it meanwhile.
      if (resume) for (const video of this.paused) if (video.isConnected && video.paused) void video.play().catch(() => {});
      this.paused.clear();
    }
  }

  private pause(video: HTMLVideoElement): void {
    if (!video.paused) {
      this.paused.add(video);
      video.pause();
    }
  }
}

/**
 * Adds a suggested topic to "show me" like a typed one; the video is then judged again under it, and
 * plays. Resolves to what to tell the user when it could not be added: the list filled up after the
 * offer was made (suggestions are only asked for while there is room).
 */
async function addSuggestion(topic: string): Promise<string | null> {
  const saved = await updateSettings((s) => addToList(s, 'allow', [topic]).settings);
  return hasTopic(saved.allow, topic) ? null : `“Show me” is full (${MAX_TOPICS} topics). Remove one to add another.`;
}

/** Heading and detail of the block screen, both from the reason, so they cannot contradict each other. */
function explain(verdict: Verdict, threshold: number): Pick<OverlayContent, 'heading' | 'detail'> {
  switch (verdict.reason) {
    case 'video-override':
      return { heading: 'You blocked this video' };
    case 'channel-override':
      return { heading: 'You blocked this channel' };
    case 'blocked-topic':
      return {
        heading: 'This is on your never-show list',
        detail: verdict.block ? `It matches “${verdict.block.topic}”, which is on your never-show list.` : undefined,
      };
    default:
      return {
        heading: 'This video isn’t on your whitelist',
        detail:
          !verdict.allow || !Number.isFinite(verdict.allow.score)
            ? 'It doesn’t match any of your topics.'
            : `Closest topic: ${verdict.allow.topic} · relevance ${verdict.allow.score.toFixed(2)} (needs ${threshold.toFixed(2)})`,
      };
  }
}

function leaveFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
}

/** The first search to find something, or null once none has. */
function firstFound<T>(searches: Promise<T | null>[]): Promise<T | null> {
  return new Promise((resolve) => {
    let left = searches.length;
    const missed = () => --left === 0 && resolve(null);
    for (const search of searches) search.then((found) => (found === null ? missed() : resolve(found)), missed);
  });
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
