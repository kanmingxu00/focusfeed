import type { ChannelUpload } from '@/engine/types';
import { SCORING } from '@/engine/params';
import { filterMode, watchSettings } from '@/shared/settings';
import type { ClientInfo } from './bridge-protocol';
import { parseChannelFeed, transcriptFromPartialJson, transcriptParams, type FeedEntry } from './extract';

/**
 * Extra evidence for close calls, fetched from YouTube itself.
 *
 * These are the same requests YouTube's own pages make when you open a video's transcript or
 * follow a channel's public feed. They are made:
 *  - anonymously: no cookies, no page address and a minimal client description, so nothing in
 *    the request ties it to an account or to the page the user is on;
 *  - sparingly: only for decisions that are too close to call, behind a rate limit and a budget,
 *    and never for an answer nobody is waiting for any more;
 *  - politely: any sign of throttling switches them off for an hour, in every open tab.
 * Every function resolves to null on any failure and never throws.
 */

const FALLBACK_CLIENT: ClientInfo = { clientVersion: '2.20261130.00.00' };
/** The language and region every request states. The same for everyone, so that they say nothing about the user. */
const LOCALE = { hl: 'en', gl: 'US' } as const;
/** A short burst is allowed (a watch page may ask for three things at once); after that, one request per interval. */
const BURST = 3;
const REFILL_MS = 500;
const BACKOFF_MS = 60 * 60 * 1000;
const BACKOFF_KEY = 'evidenceBackoffUntil';
const BUDGET_KEY = 'evidenceChannelLookups';
const TIMEOUT_MS = 6000;
/**
 * Channel feeds are the only lookup made for videos that have not been opened: keep it small. Feed cards
 * may not use the last few, so that the video the user opens can still be looked at closely.
 */
const CHANNEL_BUDGET = { max: 30, windowMs: 10 * 60 * 1000, reservedForOpenVideo: 5 };
/** Neither endpoint normally redirects. One redirect may be a hiccup; this many in a row is YouTube sending us to its "unusual traffic" page. */
const REDIRECT_LIMIT = 3;
/** A channel lookup that was sent but failed is not repeated before this has passed, however many cards ask. */
const RETRY_MS = 2 * 60 * 1000;
/** As much of a transcript as the engine reads. */
export const TRANSCRIPT_CHARS = SCORING.transcriptChars;

type Kind = 'transcript' | 'channel';

/**
 * How long a lookup may wait for its turn under the rate limit. The callers stop waiting soon
 * after (feed cards after 3 s, the watch page after 4 s), so a request sent later than this
 * would fetch an answer that nothing uses.
 */
const MAX_WAIT_MS: Record<Kind, number> = { transcript: 3000, channel: 2500 };

/**
 * No cookies; the site's origin instead of the page address as referrer; a redirect is never followed, so no request
 * can end up at another host; and the answer is not kept in the browser's cache on disk, where a channel's feed
 * would otherwise stay.
 */
const ANONYMOUS = { credentials: 'omit', referrerPolicy: 'origin', redirect: 'manual', cache: 'no-store' } as const satisfies RequestInit;

// ---------------------------------------------------------------------------------------------
// What every open tab shares (through extension storage): the back-off and the channel budget.
// ---------------------------------------------------------------------------------------------

let backoffUntil = 0;
/** When recent channel lookups were made, by any tab. */
let channelStarts: number[] = [];

const recent = (times: number[], now: number) => times.filter((t) => t > now - CHANNEL_BUDGET.windowMs && t <= now);

/** Takes on a back-off recorded by another tab or an earlier page; a later one of our own stands. */
function adoptBackoff(stored: unknown): void {
  // A stored time further ahead than any back-off can be (the clock was changed) must not switch lookups off for good.
  const until = Math.min(Number(stored) || 0, Date.now() + BACKOFF_MS);
  // One that is already over (storage keeps the last one for good) changes nothing, and must not drop what is waiting.
  if (until <= Math.max(backoffUntil, Date.now())) return;
  backoffUntil = until;
  dropQueued();
}

/** Adds the channel lookups other tabs have made to the ones made here. */
function adoptChannelLookups(stored: unknown): void {
  if (!Array.isArray(stored)) return;
  const theirs = stored.filter((t): t is number => typeof t === 'number');
  channelStarts = recent([...new Set([...channelStarts, ...theirs])], Date.now()).sort((a, b) => a - b);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[BACKOFF_KEY]) adoptBackoff(changes[BACKOFF_KEY].newValue);
  if (changes[BUDGET_KEY]) adoptChannelLookups(changes[BUDGET_KEY].newValue);
});

void chrome.storage.local.get([BACKOFF_KEY, BUDGET_KEY]).then(
  (stored) => {
    adoptBackoff(stored[BACKOFF_KEY]);
    adoptChannelLookups(stored[BUDGET_KEY]);
  },
  () => {},
);

const budgetFor = (priority: Priority) => CHANNEL_BUDGET.max - (priority.urgent ? 0 : CHANNEL_BUDGET.reservedForOpenVideo);
const channelBudgetLeft = (priority: Priority) => recent(channelStarts, Date.now()).length < budgetFor(priority);

/** Takes one channel lookup from the budget, if any is left for this priority. */
function spendChannelLookup(priority: Priority): boolean {
  const now = Date.now();
  channelStarts = recent(channelStarts, now);
  if (channelStarts.length >= budgetFor(priority)) return false;
  // The random fraction makes every entry distinct, so merging with other tabs' entries neither drops nor double-counts one.
  channelStarts.push(now - Math.random());
  void chrome.storage.local.set({ [BUDGET_KEY]: channelStarts }).catch(() => {});
  return true;
}

function backOff(): void {
  backoffUntil = Date.now() + BACKOFF_MS;
  void chrome.storage.local.set({ [BACKOFF_KEY]: backoffUntil }).catch(() => {});
  dropQueued();
}

// ---------------------------------------------------------------------------------------------
// The rate limit: a token bucket, and a queue of lookups waiting for a token.
// ---------------------------------------------------------------------------------------------

/**
 * Whether a lookup is for the video the user has open (its transcript, or its channel's feed), which
 * goes ahead of lookups for feed cards. Shared by everyone waiting on one request, so that the open
 * video asking for a channel a card already queued moves that request forward.
 */
interface Priority {
  urgent: boolean;
}

interface Waiter {
  kind: Kind;
  priority: Priority;
  /** After this, nobody is waiting for the answer. */
  deadline: number;
  settle: (granted: boolean) => void;
}

let tokens = BURST;
let lastRefill = Date.now();
const queue: Waiter[] = [];
let pumpTimer: ReturnType<typeof setTimeout> | null = null;
const inFlight = new Set<AbortController>();

function refill(now: number): void {
  const earned = Math.floor((now - lastRefill) / REFILL_MS);
  if (earned <= 0) return;
  tokens = Math.min(BURST, tokens + earned);
  lastRefill = tokens === BURST ? now : lastRefill + earned * REFILL_MS;
}

/**
 * Hands free tokens to waiting lookups. Lookups for the video the user has opened go ahead of
 * channel feeds for cards; otherwise first come first served. A lookup that
 * has waited too long is dropped, and the channel budget is charged only here, for a request
 * that is really about to be sent.
 */
function pump(): void {
  pumpTimer = null;
  const now = Date.now();
  refill(now);
  while (tokens > 0 && queue.length > 0) {
    const next = queue.splice(Math.max(0, queue.findIndex((w) => w.priority.urgent)), 1)[0]!;
    if (next.deadline <= now || (next.kind === 'channel' && !spendChannelLookup(next.priority))) {
      next.settle(false);
      continue;
    }
    tokens--;
    next.settle(true);
  }
  if (queue.length > 0) pumpTimer = setTimeout(pump, Math.max(20, lastRefill + REFILL_MS - now));
}

/** Waits for a turn under the rate limit. Resolves to false when the lookup should not be sent after all. */
function turn(kind: Kind, priority: Priority): Promise<boolean> {
  return new Promise((settle) => {
    queue.push({ kind, priority, deadline: Date.now() + MAX_WAIT_MS[kind], settle });
    // A pending timer means the bucket is empty: the pump will come round by itself.
    if (pumpTimer === null) pump();
  });
}

function dropQueued(): void {
  for (const waiter of queue.splice(0)) waiter.settle(false);
}

/**
 * Set while the settings last seen say Guestlist or "look closer" is off. Callers only ask while
 * both are on, but one that was already on its way to asking when the switch was flipped (it was
 * waiting for a channel id, say) must not get a request out afterwards.
 */
let switchedOff = false;

// Switching Guestlist or "look closer" off withdraws every lookup that is still waiting or under way.
watchSettings((settings) => {
  switchedOff = !settings.deepCheck || filterMode(settings) === 'off';
  if (!switchedOff) return;
  dropQueued();
  for (const controller of inFlight) controller.abort();
});

/** No request may be made at the moment. */
const closed = () => switchedOff || Date.now() < backoffUntil;

/**
 * How a lookup ended:
 *  - 'unsent': no request was made (no turn in time, budget spent, backed off, switched off);
 *  - 'failed': a request was made but brought no usable answer;
 *  - otherwise YouTube's answer, null when it has nothing for us.
 */
type Outcome<T> = 'unsent' | 'failed' | { value: T | null };

/** Runs a request under the rate limit, with a timeout. The task throws for anything worth another try later. */
async function lookup<T>(kind: Kind, priority: Priority, task: (signal: AbortSignal) => Promise<T | null>): Promise<Outcome<T>> {
  if (closed() || !(await turn(kind, priority))) return 'unsent';
  const controller = new AbortController();
  inFlight.add(controller);
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return { value: await task(controller.signal) };
  } catch {
    return 'failed';
  } finally {
    clearTimeout(timer);
    inFlight.delete(controller);
  }
}

let redirectsInARow = 0;

/**
 * Sorts YouTube's reply: the response when it is usable, null for a definite "nothing here"
 * (such as 404), and a throw for anything that may work later. Signs of throttling start the back-off.
 */
function checked(response: Response): Response | null {
  if (response.type === 'opaqueredirect') {
    if (++redirectsInARow >= REDIRECT_LIMIT) {
      redirectsInARow = 0;
      backOff();
    }
    throw new Error('redirected');
  }
  redirectsInARow = 0;
  const throttling = response.status === 429 || response.status === 403;
  if (throttling) backOff();
  if (throttling || response.status >= 500) throw new Error(`HTTP ${response.status}`);
  return response.ok ? response : null;
}

function innertube(path: string, body: Record<string, unknown>, client: ClientInfo | null, signal: AbortSignal): Promise<Response> {
  const { clientVersion } = client ?? FALLBACK_CLIENT;
  return fetch(`/youtubei/v1/${path}?prettyPrint=false`, {
    ...ANONYMOUS,
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion, ...LOCALE } }, ...body }),
  });
}

/**
 * The transcript last asked for: that of the video the user has open. Held in memory only, and
 * only until another video is asked about, so that re-checking the open video (after a settings
 * change, say) does not ask YouTube for the same text again.
 */
let lastTranscript: { videoId: string; maxChars: number; text: Promise<string | null> } | null = null;

/** The start of the transcript, or null. Stops downloading as soon as enough text has arrived. */
export function fetchTranscript(videoId: string, client: ClientInfo | null, maxChars = TRANSCRIPT_CHARS): Promise<string | null> {
  if (lastTranscript?.videoId === videoId && lastTranscript.maxChars === maxChars) return lastTranscript.text;
  const text: Promise<string | null> = lookup('transcript', { urgent: true }, async (signal) => {
    const response = checked(await innertube('get_panel', { panelId: 'PAmodern_transcript_view', params: transcriptParams(videoId) }, client, signal));
    if (!response?.body) return null;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let body = '';
    let transcript = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      body += decoder.decode(value, { stream: true });
      transcript = transcriptFromPartialJson(body, maxChars);
      if (transcript.length >= maxChars || body.length > 3_000_000) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
    return transcript || null;
  }).then((outcome) => {
    if (typeof outcome !== 'string') return outcome.value;
    // Only YouTube's own answer is kept: a lookup that failed or was never sent may be tried again.
    if (lastTranscript?.text === text) lastTranscript = null;
    return null;
  });
  lastTranscript = { videoId, maxChars, text };
  return text;
}

interface CachedFeed {
  entries: Promise<FeedEntry[] | null>;
  priority: Priority;
  /** YouTube's answer stands for the life of the page; a failed lookup only until it may be tried again. */
  validUntil: number;
}

const channelCache = new Map<string, CachedFeed>();

function channelFeed(channelId: string, urgent: boolean): Promise<FeedEntry[] | null> {
  const cached = channelCache.get(channelId);
  if (cached && Date.now() < cached.validUntil) {
    if (urgent) cached.priority.urgent = true;
    return cached.entries;
  }
  const priority: Priority = { urgent };
  // A lookup that cannot be sent now is not queued, charged to the budget or remembered.
  if (closed() || !channelBudgetLeft(priority)) return Promise.resolve(null);

  const entry: CachedFeed = {
    validUntil: Infinity,
    priority,
    // Cached while under way too, so cards from one channel share a single request.
    entries: lookup('channel', priority, async (signal) => {
      const response = checked(await fetch(`/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`, { ...ANONYMOUS, signal }));
      if (!response) return null;
      const entries = parseChannelFeed(await response.text());
      return entries.length > 0 ? entries : null;
    }).then((outcome) => {
      if (typeof outcome !== 'string') return outcome.value;
      if (channelCache.get(channelId) === entry) {
        if (outcome === 'unsent') channelCache.delete(channelId);
        else entry.validUntil = Date.now() + RETRY_MS;
      }
      return null;
    }),
  };
  channelCache.delete(channelId);
  if (channelCache.size >= 300) channelCache.delete(channelCache.keys().next().value!);
  channelCache.set(channelId, entry);
  return entry.entries;
}

/**
 * A channel's latest uploads from its public RSS feed (cached per page), without the video
 * being judged itself. Resolves to null when the feed is unavailable or the budget is spent.
 * `urgent`: the lookup is for the video the user has open, and goes ahead of those for feed cards.
 */
export function fetchChannel(channelId: string, exceptVideoId?: string, urgent = false): Promise<ChannelUpload[] | null> {
  if (!/^UC[\w-]{10,}$/.test(channelId)) return Promise.resolve(null);
  return channelFeed(channelId, urgent).then((entries) => entries && entries.filter((e) => e.videoId !== exceptVideoId).map((e) => ({ title: e.title })));
}
