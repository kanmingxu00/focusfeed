/**
 * Every element that represents one recommendation "card" anywhere on YouTube.
 * Both the classic renderers and the newer view-model components are listed.
 *
 * style.css hides exactly these elements until they are classified; a unit
 * test keeps the two lists in sync.
 *
 * Deliberately not listed: the rows of the queue beside the player (ytd-playlist-panel-video-renderer),
 * a list the user chose. The rows of a playlist page are such a list too, but YouTube draws them with a
 * card listed here: see PLAYLIST_PAGE.
 */
export const ITEM_SELECTORS = [
  'ytd-rich-item-renderer', // home, subscriptions, channel pages
  'ytd-video-renderer', // search results, history
  'ytd-compact-video-renderer', // watch-page sidebar
  'ytd-grid-video-renderer', // older grids
  'ytd-reel-item-renderer', // Shorts shelf (classic)
  'ytd-compact-radio-renderer', // sidebar mixes
  'ytd-compact-playlist-renderer',
  'ytd-radio-renderer',
  'ytd-playlist-renderer',
  'ytd-movie-renderer',
  'ytd-grid-movie-renderer', // Movies & TV
  'yt-lockup-view-model', // new generic card
  'ytm-shorts-lockup-view-model', // Shorts card
  'ytm-shorts-lockup-view-model-v2',
] as const;

export const ITEM_SELECTOR = ITEM_SELECTORS.join(',');

/**
 * The page of a playlist the user opened. Nothing on it is hidden or judged: its rows are a list the user
 * chose, not recommendations. A whitelist would empty their own Watch Later and set off the "everything
 * here was hidden" pause. Playing a disallowed video from it is still stopped on the watch page.
 */
export const PLAYLIST_PAGE = "ytd-browse[page-subtype='playlist']";

/**
 * Sponsored cards. Guestlist is not an ad blocker: cards containing one of these, or inside one, are
 * left exactly as YouTube rendered them, in every mode.
 */
export const AD_SELECTOR =
  'ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer, ytd-promoted-video-renderer, ytd-promoted-sparkles-web-renderer, ytd-display-ad-renderer';

export const ATTR = {
  /** On <html>: "on" while filtering is active. */
  root: 'data-ff',
  /** On <html>: "whitelist" | "blocklist". */
  mode: 'data-ff-mode',
  rootDebug: 'data-ff-debug',
  rootNoShorts: 'data-ff-noshorts',
  /** On <html>: set while endless loading of a feed whose cards are all hidden is paused. */
  paused: 'data-ff-paused',
  /** On <html>: "pending" | "blocked" while a watch page is being checked / is blocked. */
  watch: 'data-ff-watch',
  /** On a player outside the watch page (miniplayer, channel trailer): "pending" | "blocked" while what it holds is not allowed. */
  hold: 'data-ff-hold',
  /** On <html>, debug mode only: the verdict for the open video, e.g. "✓ 4.12 · system design · tags". */
  verdict: 'data-ff-verdict',
  /** On an item: "allow" | "block". Absent while unclassified (hidden). */
  state: 'data-ff-state',
  /** On an item, debug mode only (it names the user's topics): label rendered via CSS. */
  label: 'data-ff-label',
  /** On the message at the bottom of the page: what it is about ("settings" | "engine" | "stall"). */
  notice: 'data-ff-notice',
} as const;
