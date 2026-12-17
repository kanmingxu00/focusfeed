import { ATTR } from './selectors';

/**
 * The full-page "not on your whitelist" screen and the small debug pill.
 * Rendered in a closed shadow root so YouTube's styles and ours never mix.
 */
export interface OverlayAction {
  label: string;
  primary?: boolean;
  onClick(): void;
}

/** A topic offered on the block screen. */
export interface OverlayTopic {
  label: string;
  /** Adds it; resolves to a note to show instead when it could not be added. */
  onAdd(): Promise<string | null>;
}

export interface OverlayContent {
  heading: string;
  title?: string;
  subtitle?: string;
  detail?: string;
  actions: OverlayAction[];
}

const HOST_ID = 'focusfeed-overlay';
/**
 * Offered topics ignore pointer clicks for this long after they appear: a click already on its way to
 * whatever was there before must not add a topic.
 */
const TOPICS_ARM_MS = 500;
const PILL_ID = 'focusfeed-pill';
const NOTICE_ID = 'focusfeed-notice';

const OVERLAY_CSS = `
:host { all: initial; }
.backdrop {
  position: fixed; inset: 0; top: 56px; z-index: 2147483000;
  display: grid; place-items: center; padding: 24px; overflow-y: auto; overscroll-behavior: contain;
  /* Room for a scrollbar on both sides, kept whether or not one shows: topics that make the screen scroll move nothing. */
  scrollbar-gutter: stable both-edges;
  background: radial-gradient(1200px 600px at 50% -10%, #17201c 0%, #0b0c0c 55%);
  color: #f4f5f4; font: 15px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  -webkit-font-smoothing: antialiased;
}
.card { position: relative; width: min(520px, 100%); text-align: center; }
.mark {
  width: 44px; height: 44px; margin: 0 auto 20px; border-radius: 12px;
  display: grid; place-items: center; background: #14231c; border: 1px solid #1f3a2d;
}
.eyebrow { font-size: 11px; letter-spacing: .14em; text-transform: uppercase; color: #6ee7a8; margin-bottom: 10px; }
h1 { font-size: 26px; line-height: 1.2; font-weight: 600; letter-spacing: -0.02em; margin: 0 0 18px; }
.video { padding: 14px 16px; border-radius: 12px; background: #131514; border: 1px solid #232625; text-align: left; }
.video .t { font-weight: 500; color: #e9ebea; overflow-wrap: anywhere; }
.video .s { color: #8b918e; font-size: 13px; margin-top: 2px; }
.detail { color: #8b918e; font-size: 13px; margin-top: 14px; font-variant-numeric: tabular-nums; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; margin-top: 24px; }
button {
  font: inherit; font-size: 13px; font-weight: 500; cursor: pointer; padding: 9px 14px; border-radius: 9px;
  color: #d5d9d7; background: transparent; border: 1px solid #2c302e; transition: background .15s, border-color .15s;
}
button:hover { background: #171a19; border-color: #3a3f3d; }
button:focus-visible { outline: 2px solid #6ee7a8; outline-offset: 2px; }
button.primary { color: #06140d; background: #6ee7a8; border-color: #6ee7a8; }
button.primary:hover { background: #8cf0bd; border-color: #8cf0bd; }
/* Below the buttons and out of the flow: the card keeps its size and place when topics arrive, so nothing moves. */
.topics { position: absolute; top: 100%; left: 0; right: 0; padding: 22px 0 24px; }
.topics .label { color: #8b918e; font-size: 13px; margin-bottom: 10px; }
.topics .note { color: #d5d9d7; font-size: 13px; margin-top: 10px; }
.topics .note:empty { margin: 0; }
.chips { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
button.chip { padding: 6px 12px; border-radius: 999px; color: #c8f5dc; background: #101914; border-color: #1f3a2d; }
button.chip:hover { background: #14231c; border-color: #2c5a43; }
button:disabled { opacity: .5; cursor: default; }
`;

const PILL_CSS = `
:host { all: initial; }
.pill {
  position: fixed; left: 16px; bottom: 16px; z-index: 2147483000; padding: 6px 10px; border-radius: 8px;
  font: 12px/1.3 ui-monospace, SFMono-Regular, Menlo, monospace; color: #d7f9e6; background: rgba(10, 20, 15, .92);
  border: 1px solid #1f3a2d; pointer-events: none;
}
`;

const NOTICE_CSS = `
:host { all: initial; }
.notice {
  position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); z-index: 2147483000;
  display: flex; align-items: center; gap: 14px; max-width: min(560px, calc(100vw - 32px));
  padding: 10px 10px 10px 16px; border-radius: 12px;
  font: 13px/1.4 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  color: #e9ebea; background: rgba(15, 18, 17, .96); border: 1px solid #262a28;
  box-shadow: 0 8px 30px rgba(0, 0, 0, .35); -webkit-font-smoothing: antialiased;
}
button {
  font: inherit; font-weight: 500; white-space: nowrap; cursor: pointer; padding: 7px 12px; border-radius: 8px;
  color: #06140d; background: #6ee7a8; border: 0;
}
button:hover { background: #8cf0bd; }
button:focus-visible { outline: 2px solid #6ee7a8; outline-offset: 2px; }
`;

const MARK_SVG = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#6ee7a8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h18l-7 8.5V19l-4 1.5v-7z"/></svg>`;

function mount(id: string, css: string): ShadowRoot {
  document.getElementById(id)?.remove();
  const host = document.createElement('div');
  host.id = id;
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = css;
  root.append(style);
  document.documentElement.append(host);
  return root;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, textContent?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (textContent !== undefined) node.textContent = textContent;
  return node;
}

/** The block screen on display, so that topics can be offered on it once they are known. */
let shown: { card: HTMLElement } | null = null;

export function showOverlay(content: OverlayContent): void {
  const root = mount(HOST_ID, OVERLAY_CSS);
  const backdrop = el('div', 'backdrop');
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-label', content.heading);
  const card = el('div', 'card');

  const mark = el('div', 'mark');
  mark.innerHTML = MARK_SVG; // static markup, no user data
  card.append(mark, el('div', 'eyebrow', 'Guestlist'), el('h1', '', content.heading));

  if (content.title) {
    const video = el('div', 'video');
    video.append(el('div', 't', content.title));
    if (content.subtitle) video.append(el('div', 's', content.subtitle));
    card.append(video);
  }
  if (content.detail) card.append(el('div', 'detail', content.detail));

  const actions = el('div', 'actions');
  for (const action of content.actions) {
    const button = el('button', action.primary ? 'primary' : '', action.label);
    button.addEventListener('click', action.onClick);
    actions.append(button);
  }
  card.append(actions);
  backdrop.append(card);
  root.append(backdrop);
  shown = { card };
}

export function hideOverlay(): void {
  document.getElementById(HOST_ID)?.remove();
  shown = null;
}

/**
 * Offers topics on the block screen on display, below its buttons: one tap adds one. Replaces any
 * offered before; does nothing when no block screen is up. Nothing already on screen moves.
 */
export function showOverlayTopics(label: string, topics: OverlayTopic[]): void {
  if (!shown?.card.isConnected) return;
  hideOverlayTopics();
  const section = el('div', 'topics');
  section.setAttribute('role', 'group');
  section.setAttribute('aria-label', label);
  section.append(el('div', 'label', label));
  const chips = el('div', 'chips');
  const armed = performance.now() + TOPICS_ARM_MS;
  const note = el('div', 'note');
  note.setAttribute('role', 'status');
  let adding = false;
  const buttons = topics.map((topic) => {
    const button = el('button', 'chip', `+ ${topic.label}`);
    button.addEventListener('click', (event) => {
      // A pointer click (detail > 0) this soon was aimed at something else; keyboard presses always count.
      if (adding || (event.detail > 0 && event.timeStamp < armed)) return;
      // One tap is one topic: the screen goes as soon as the video is judged again.
      adding = true;
      for (const other of buttons) other.disabled = true;
      topic.onAdd().then(
        (problem) => {
          if (problem) note.textContent = problem;
        },
        () => {
          adding = false;
          for (const other of buttons) other.disabled = false;
          note.textContent = 'Couldn’t add it. Try again.';
        },
      );
    });
    return button;
  });
  chips.append(...buttons);
  section.append(chips, note);
  shown.card.append(section);
}

export function hideOverlayTopics(): void {
  shown?.card.querySelector('.topics')?.remove();
}

export function showPill(text: string): void {
  const root = mount(PILL_ID, PILL_CSS);
  root.append(el('div', 'pill', text));
}

export function hidePill(): void {
  document.getElementById(PILL_ID)?.remove();
}

/** A small, dismissible message at the bottom of the page with one action. `kind` is marked on it for style.css. */
export function showNotice(kind: string, text: string, action: OverlayAction): void {
  const root = mount(NOTICE_ID, NOTICE_CSS);
  root.host.setAttribute(ATTR.notice, kind);
  const notice = el('div', 'notice');
  notice.setAttribute('role', 'status');
  const button = el('button', '', action.label);
  button.addEventListener('click', action.onClick);
  notice.append(el('span', '', text), button);
  root.append(notice);
}

export function hideNotice(): void {
  document.getElementById(NOTICE_ID)?.remove();
}
