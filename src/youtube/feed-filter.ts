import { metadataFingerprint } from '@/engine/text';
import type { EvidenceKind, Verdict, VideoMeta } from '@/engine/types';
import type { FilterMode } from '@/shared/settings';
import { extractVideo, linkedVideoId } from './extract';
import { AD_SELECTOR, ATTR, ITEM_SELECTOR, PLAYLIST_PAGE } from './selectors';

export interface FeedFilterDeps {
  classify(videos: VideoMeta[]): Promise<Verdict[]>;
  /** Called once per classified video, with its final verdict (never with a provisional close-call verdict). */
  onDecision(verdict: Verdict): void;
  /**
   * Gathers extra evidence for close calls. Resolves, in order, to the enriched video or
   * null when nothing could be added. Optional: without it close calls keep their first verdict.
   */
  enrich?(requests: { meta: VideoMeta; wants: EvidenceKind[] }[]): Promise<(VideoMeta | null)[]>;
  /** Everything YouTube loaded lately was hidden, so loading more is paused; `resume` continues loading. */
  onStall?(hiddenInARow: number, resume: () => void): void;
  onResume?(): void;
  /** Classifying keeps failing, so cards stay hidden; `retry` tries again at once instead of after the back-off. */
  onError?(message: string, retry: () => void): void;
  /** After `onError`: classifying works again, or everything is being re-evaluated. */
  onRecover?(): void;
}

export interface FeedFilterOptions {
  /** 'whitelist' hides everything that does not match; 'blocklist' hides only what matches a blocked topic. */
  mode: FilterMode;
  disableShorts: boolean;
  /** Whether close calls may trigger extra lookups. */
  deepCheck: boolean;
  /** Debug mode keeps hidden cards on screen (dimmed), so a feed without matches cannot load endlessly. */
  debug: boolean;
}

interface Waiting {
  meta: VideoMeta;
  elements: Set<Element>;
  /** A close call's first verdict, in use until the final one. */
  provisional?: Verdict;
}

const SCAN_DELAY_MS = 80;
const SEND_DELAY_MS = 30;
const MAX_PER_REQUEST = 48;
const RETRY_DELAY_MS = 1500;
const MAX_RETRY_DELAY_MS = 30_000;
/** Failed requests in a row before the user is told; fewer are an engine still starting or a restarting worker. */
const FAILURES_BEFORE_NOTICE = 3;
/**
 * Scans normally re-read only the cards that changed. This often, every card is re-read anyway, in case a
 * change slipped past the observer (it does not watch every attribute).
 */
const FULL_SCAN_INTERVAL_MS = 5000;
/** How long a close call may stay hidden while more evidence is fetched before its first verdict is used. */
const ESCALATION_TIMEOUT_MS = 3500;
/** Hidden cards in a row (with none shown) before loading more is paused. About one page of a feed. */
const STALL_AFTER = 30;
const SHORTS_SIG = 'shorts-disabled';
const NON_VIDEO_SIG = 'non-video';
const AD_SIG = 'ad';

/**
 * Classifies every recommendation card on the page and marks it allow/block.
 * Cards stay hidden (by style.css) until they carry a verdict, so nothing
 * unclassified is ever painted.
 *
 * YouTube is a SPA that recycles card elements, so a card is identified by
 * the video it currently shows (its signature), never by element identity.
 */
export class FeedFilter {
  private options: FeedFilterOptions = { mode: 'off', disableShorts: false, deepCheck: false, debug: false };
  private signature = new WeakMap<Element, string>();
  /** The video a card's mark was given for. Absent for marks that name no video (sponsored, not a video, Shorts off). */
  private markedVideo = new WeakMap<Element, string>();
  /** Final verdicts by signature, for cards that name their channel (see `settle`). */
  private readonly verdicts = new Map<string, Verdict>();
  private readonly waiting = new Map<string, Waiting>();
  private queue: string[] = [];
  /** Cards that changed since the last scan. */
  private readonly dirty = new Set<Element>();
  /** When the next scan re-reads every card rather than only the changed ones. 0: the very next scan. */
  private fullScanAt = 0;
  private scanTimer: ReturnType<typeof setTimeout> | null = null;
  private sendTimer: ReturnType<typeof setTimeout> | null = null;
  private sending = false;
  private observer: MutationObserver | null = null;
  /** Bumped whenever everything is re-evaluated, so late results from before are discarded. */
  private generation = 0;
  private hiddenInARow = 0;
  private stalled = false;
  /** Classify requests that failed in a row. */
  private failures = 0;

  constructor(private readonly deps: FeedFilterDeps) {}

  start(): void {
    if (this.observer) return;
    this.observer = new MutationObserver((records) => this.observe(records));
    this.observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['href', 'title'],
    });
    this.fullScanAt = 0;
    this.scheduleScan();
  }

  stop(): void {
    this.observer?.disconnect();
    this.observer = null;
    if (this.scanTimer) clearTimeout(this.scanTimer);
    if (this.sendTimer) clearTimeout(this.sendTimer);
    this.scanTimer = this.sendTimer = null;
    this.reset();
  }

  /** Applies new options and re-evaluates everything (topics, threshold or overrides may have changed). */
  configure(options: FeedFilterOptions): void {
    this.options = options;
    this.reset();
    this.fullScanAt = 0;
    this.scheduleScan();
  }

  /** A new page: the "everything here was hidden" pause no longer applies, and every card is looked at afresh. */
  navigated(): void {
    this.resume();
    this.fullScanAt = 0;
    this.scheduleScan();
  }

  /** Forgets every verdict and mark. Nothing stays queued, so a request still in flight has nothing to restart. */
  private reset(): void {
    this.generation++;
    this.verdicts.clear();
    this.waiting.clear();
    this.queue = [];
    this.dirty.clear();
    this.signature = new WeakMap();
    this.markedVideo = new WeakMap();
    this.clearMarks();
    this.resume();
    this.clearFailures();
  }

  private clearMarks(): void {
    for (const el of document.querySelectorAll(`[${ATTR.state}]`)) clearMark(el);
  }

  /**
   * Runs before the page is next painted. Notes which cards changed, so the scan re-reads only those,
   * and takes the mark off a card that YouTube has rebound to another video: waiting for the scan
   * would leave the new video painted under the old video's verdict.
   */
  private observe(records: MutationRecord[]): void {
    if (this.options.mode === 'off') return;
    const touched = new Set<Element>();
    for (const record of records) {
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      const card = target && outermostCard(target);
      if (card) {
        touched.add(card);
        continue;
      }
      for (const node of record.addedNodes) {
        if (!(node instanceof Element)) continue;
        if (node.matches(ITEM_SELECTOR)) touched.add(node);
        else for (const inner of node.querySelectorAll(ITEM_SELECTOR)) touched.add(inner);
      }
    }
    for (const card of touched) {
      this.dirty.add(card);
      // Marks that name no video are left to the scan: a sponsored card must never be hidden, however briefly.
      const video = this.markedVideo.get(card);
      if (video !== undefined && card.hasAttribute(ATTR.state) && linkedVideoId(card) !== video) {
        clearMark(card);
        mirrorInner(card);
      }
    }
    if (this.dirty.size > 0 || Date.now() >= this.fullScanAt) this.scheduleScan();
  }

  private scheduleScan(): void {
    if (this.scanTimer || this.options.mode === 'off') return;
    this.scanTimer = setTimeout(() => {
      this.scanTimer = null;
      this.scan();
    }, SCAN_DELAY_MS);
  }

  private scan(): void {
    if (this.options.mode === 'off') return;
    const full = Date.now() >= this.fullScanAt;
    if (full) this.fullScanAt = Date.now() + FULL_SCAN_INTERVAL_MS;
    for (const el of full ? document.querySelectorAll(ITEM_SELECTOR) : this.dirty) {
      // Cards can nest (a rich item wraps a lockup); the outermost one owns the verdict.
      if (!el.isConnected || el.parentElement?.closest(ITEM_SELECTOR)) continue;
      this.inspect(el);
      mirrorInner(el);
    }
    this.dirty.clear();
    this.scheduleSend(SEND_DELAY_MS);
    this.checkStall();
  }

  /** Reads one outermost card, then marks it, queues it for classification, or leaves it hidden. */
  private inspect(el: Element): void {
    // A playlist the user opened: its rows are not judged, and style.css does not hide them.
    if (el.closest(PLAYLIST_PAGE)) return this.forget(el);
    // Sponsored cards are not ours to judge: leave them exactly as they are.
    // YouTube puts its marker inside the card on the home page and around it in search results.
    if (el.closest(AD_SELECTOR) || el.querySelector(AD_SELECTOR)) return this.markStatic(el, AD_SIG, 'allow', '');

    const meta = extractVideo(el);
    if (!meta) {
      if (!el.querySelector('a[href]')) return this.forget(el); // still rendering — stays hidden
      // Rendered but not a video (post, channel, playlist). A whitelist cannot contain it;
      // a blocklist has nothing to say about it.
      if (this.options.mode === 'whitelist') return this.markStatic(el, NON_VIDEO_SIG, 'block', '✕ not a video');
      return this.markStatic(el, NON_VIDEO_SIG, 'allow', '');
    }
    if (meta.isShort && this.options.disableShorts) return this.markStatic(el, SHORTS_SIG, 'block', '✕ Shorts off');
    if (!meta.title) return this.forget(el); // still rendering — stays hidden

    const sig = `${meta.videoId}|${metadataFingerprint(meta)}`;
    if (this.signature.get(el) === sig && (el.hasAttribute(ATTR.state) || this.waiting.has(sig))) return;
    this.signature.set(el, sig);
    this.markedVideo.set(el, meta.videoId);

    let entry = this.waiting.get(sig);
    const known = entry?.provisional ?? this.verdicts.get(sig);
    if (known) {
      // A provisional verdict is followed by the final one, which this card must receive as well.
      entry?.elements.add(el);
      this.mark(el, known);
      return;
    }
    clearMark(el);
    if (!entry) {
      entry = { meta, elements: new Set() };
      this.waiting.set(sig, entry);
      this.queue.push(sig);
    }
    entry.elements.add(el);
  }

  /** A card with nothing to judge (yet). A recycled element must not keep its previous video's mark. */
  private forget(el: Element): void {
    this.signature.delete(el);
    this.markedVideo.delete(el);
    clearMark(el);
  }

  private mark(el: Element, verdict: Verdict): void {
    el.setAttribute(ATTR.state, verdict.allowed ? 'allow' : 'block');
    this.setLabel(el, this.options.debug ? describeVerdict(verdict) : '');
  }

  private markStatic(el: Element, sig: string, state: 'allow' | 'block', label: string): void {
    if (this.signature.get(el) === sig && el.getAttribute(ATTR.state) === state) return;
    this.signature.set(el, sig);
    this.markedVideo.delete(el);
    el.setAttribute(ATTR.state, state);
    this.setLabel(el, label);
    // Counted once, when the mark is first given. Sponsored cards say nothing about what the feed holds.
    if (sig !== AD_SIG && onShownPage(el)) this.count(state === 'block');
  }

  /** Labels name the user's topics and any page script can read an attribute, so they exist in debug mode only. */
  private setLabel(el: Element, label: string): void {
    if (label && this.options.debug) el.setAttribute(ATTR.label, label);
    else el.removeAttribute(ATTR.label);
  }

  private scheduleSend(delay: number): void {
    if (this.sendTimer || this.sending || this.queue.length === 0) return;
    this.sendTimer = setTimeout(() => {
      this.sendTimer = null;
      void this.send();
    }, delay);
  }

  private async send(): Promise<void> {
    const sigs = this.queue.splice(0, MAX_PER_REQUEST).filter((sig) => this.waiting.has(sig));
    if (sigs.length === 0) return this.scheduleSend(0);

    this.sending = true;
    const generation = this.generation;
    let retryDelay = 0;
    try {
      const verdicts = await this.deps.classify(sigs.map((sig) => this.waiting.get(sig)!.meta));
      // A result from before a re-evaluation is dropped, but the queue that re-evaluation built is still
      // sent below: its own attempt to send was refused while this request was in flight.
      if (generation === this.generation) this.accept(sigs, verdicts);
    } catch (error) {
      // Engine still starting, or the service worker was restarting: keep cards hidden and retry.
      if (generation === this.generation) {
        this.queue.unshift(...sigs.filter((sig) => this.waiting.has(sig)));
        retryDelay = this.failed(error);
      }
    } finally {
      this.sending = false;
    }
    this.scheduleSend(retryDelay);
  }

  private accept(sigs: string[], verdicts: Verdict[]): void {
    this.clearFailures();
    const closeCalls: { sig: string; verdict: Verdict }[] = [];
    sigs.forEach((sig, i) => {
      const verdict = verdicts[i];
      if (!verdict || !this.waiting.has(sig)) return;
      if (verdict.wants?.length && this.options.deepCheck && this.deps.enrich) closeCalls.push({ sig, verdict });
      else this.settle(sig, verdict);
    });
    if (closeCalls.length > 0) void this.escalate(closeCalls, this.generation);
    if (this.verdicts.size > 5000) this.verdicts.clear();
  }

  /** Counts a failed request and returns how long to wait before the next attempt. */
  private failed(error: unknown): number {
    this.failures++;
    // Told once per run of failures: cards stay hidden (fail closed), but never without a word.
    if (this.failures === FAILURES_BEFORE_NOTICE) {
      this.deps.onError?.(error instanceof Error ? error.message : String(error), () => this.retryNow());
    }
    return Math.min(RETRY_DELAY_MS * 2 ** (this.failures - 1), MAX_RETRY_DELAY_MS);
  }

  private clearFailures(): void {
    if (this.failures >= FAILURES_BEFORE_NOTICE) this.deps.onRecover?.();
    this.failures = 0;
  }

  private retryNow(): void {
    if (this.sendTimer) clearTimeout(this.sendTimer);
    this.sendTimer = null;
    this.scheduleSend(0);
  }

  /**
   * Close calls: fetch more evidence and classify again. The card stays hidden meanwhile, so
   * nothing is shown and then retracted; after a short wait the first verdict is used, and a
   * later, better-informed verdict may still replace it.
   */
  private async escalate(closeCalls: { sig: string; verdict: Verdict }[], generation: number): Promise<void> {
    const current = () => generation === this.generation;
    const timer = setTimeout(() => {
      if (current()) for (const { sig, verdict } of closeCalls) if (this.waiting.has(sig)) this.settle(sig, verdict, true);
    }, ESCALATION_TIMEOUT_MS);

    try {
      const calls = closeCalls.filter(({ sig }) => this.waiting.has(sig));
      const enriched = await this.deps.enrich!(calls.map(({ sig, verdict }) => ({ meta: this.waiting.get(sig)!.meta, wants: verdict.wants! })));
      if (!current()) return;
      const improved = calls.map((call, i) => ({ ...call, meta: enriched[i] })).filter((c) => c.meta);
      const second = improved.length > 0 ? await this.deps.classify(improved.map((c) => c.meta!)) : [];
      if (!current()) return;
      const finals = new Map(improved.map((c, i) => [c.sig, second[i]]));
      for (const { sig, verdict } of closeCalls) this.settle(sig, finals.get(sig) ?? verdict);
    } catch {
      if (current()) for (const { sig, verdict } of closeCalls) this.settle(sig, verdict);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Records a verdict for a signature and applies it to every card showing that video. A provisional
   * verdict keeps the signature waiting: the final one replaces it on the same cards, and only the
   * final one is reported and counted.
   */
  private settle(sig: string, verdict: Verdict, provisional = false): void {
    const entry = this.waiting.get(sig);
    if (!entry) return;
    if (provisional) entry.provisional = verdict;
    // A card that shows no channel (a Short, one beside the player, one on the channel's own page) is judged with
    // what its page knows about that. Another page may know more or less, so there it is judged again.
    else if (entry.meta.channel || entry.meta.channelId) this.verdicts.set(sig, verdict);
    for (const el of entry.elements) {
      if (this.signature.get(el) !== sig) continue;
      // Rebound to another video while this one was being judged: the next scan reads it afresh.
      if (linkedVideoId(el) !== this.markedVideo.get(el)) continue;
      this.mark(el, verdict);
      mirrorInner(el);
    }
    if (provisional) return;
    this.waiting.delete(sig);
    this.deps.onDecision(verdict);
    if ([...entry.elements].some(onShownPage)) this.count(!verdict.allowed);
    this.checkStall();
  }

  /**
   * Keeps the run of hidden cards with none shown in between. Hidden cards are removed from the layout
   * in every mode, so a page of nothing but hidden cards makes YouTube load more without end; debug
   * mode keeps them on screen, so there is nothing to pause.
   */
  private count(hidden: boolean): void {
    if (this.options.debug) return;
    if (hidden) this.hiddenInARow++;
    else this.resume(); // something is shown: the page is not a wall of hidden cards (any more)
  }

  /**
   * Pauses loading once a page's worth of cards in a row was hidden. Judged only when nothing is waiting
   * for a verdict: cards hidden without one (Shorts off, not a video) are counted the moment they are
   * seen, ahead of the verdicts of cards that came before them and may yet be shown.
   */
  private checkStall(): void {
    if (this.stalled || this.hiddenInARow < STALL_AFTER || this.waiting.size > 0) return;
    this.stalled = true;
    document.documentElement.setAttribute(ATTR.paused, '');
    this.deps.onStall?.(this.hiddenInARow, () => this.resume());
  }

  private resume(): void {
    this.hiddenInARow = 0;
    if (!this.stalled) return;
    this.stalled = false;
    document.documentElement.removeAttribute(ATTR.paused);
    this.deps.onResume?.();
  }
}

/**
 * Whether a card is on the page now shown. YouTube keeps the pages one came from in the document, hidden, and may still
 * be adding to them: those cards say nothing about this page.
 */
function onShownPage(el: Element): boolean {
  return el.isConnected && !el.closest('[hidden]');
}

function clearMark(el: Element): void {
  el.removeAttribute(ATTR.state);
  el.removeAttribute(ATTR.label);
}

/** Cards nested inside a card carry their owner's state, so the stylesheet treats them alike. */
function mirrorInner(owner: Element): void {
  const state = owner.getAttribute(ATTR.state);
  for (const inner of owner.querySelectorAll(ITEM_SELECTOR)) {
    if (state === null) inner.removeAttribute(ATTR.state);
    else if (inner.getAttribute(ATTR.state) !== state) inner.setAttribute(ATTR.state, state);
  }
}

/** The outermost card an element belongs to, or null when it is outside every card. */
function outermostCard(el: Element): Element | null {
  let card: Element | null = null;
  for (let at = el.closest(ITEM_SELECTOR); at; at = at.parentElement?.closest(ITEM_SELECTOR) ?? null) card = at;
  return card;
}

/** Compact, human-readable summary of a verdict for debug labels: "✓ 4.31 · system design (load balancing · tags)". */
export function describeVerdict(verdict: Verdict): string {
  const mark = verdict.allowed ? '✓' : '✕';
  if (verdict.reason === 'video-override') return `${mark} video override`;
  if (verdict.reason === 'channel-override') return `${mark} channel override`;
  const fmt = (m: Verdict['allow']) => (m ? `${Number.isFinite(m.score) ? m.score.toFixed(2) : '–'} · ${m.topic}${m.via ? ` (${m.via})` : ''}` : '');
  if (verdict.reason === 'blocked-topic') return `${mark} ${fmt(verdict.block)} (never show)`;
  if (verdict.reason === 'not-blocked') return verdict.block ? `${mark} ${fmt(verdict.block)} (not blocked)` : mark;
  return `${mark} ${fmt(verdict.allow)}`.trim();
}
