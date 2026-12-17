// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hideNotice, hideOverlay, hideOverlayTopics, showNotice, showOverlay, showOverlayTopics, type OverlayTopic } from '@/youtube/overlay';

/** The overlay renders into a closed shadow root; keep a handle on it to look inside. */
let roots: ShadowRoot[] = [];
const attach = Element.prototype.attachShadow;
const root = () => roots.at(-1)!;
const chips = () => [...root().querySelectorAll<HTMLButtonElement>('button.chip')];
const note = () => root().querySelector('.topics .note');

/** A click as the browser sends it: from a pointer (detail 1) or from the keyboard (detail 0), at a given time. */
function click(button: HTMLButtonElement, { at, pointer = true }: { at: number; pointer?: boolean }): void {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail: pointer ? 1 : 0 });
  Object.defineProperty(event, 'timeStamp', { value: at });
  button.dispatchEvent(event);
}

const topic = (label: string, onAdd: OverlayTopic['onAdd'] = async () => null) => ({ label, onAdd: vi.fn(onAdd) });

beforeEach(() => {
  roots = [];
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init: ShadowRootInit) {
    const shadow = attach.call(this, init);
    roots.push(shadow);
    return shadow;
  });
  vi.spyOn(performance, 'now').mockReturnValue(1_000);
  showOverlay({ heading: 'This video isn’t on your whitelist', actions: [{ label: 'Watch anyway', onClick: () => {} }] });
});

afterEach(() => {
  hideOverlay();
  vi.restoreAllMocks();
});

describe('topics offered on the block screen', () => {
  it('appear below the buttons, labelled, with room for a note; a new offer replaces the old one', () => {
    showOverlayTopics('Add a topic', [topic('sourdough'), topic('bread baking')]);
    const card = root().querySelector('.card')!;
    const section = card.querySelector('.topics')!;
    expect(section.previousElementSibling?.className).toBe('actions');
    expect(section.getAttribute('role')).toBe('group');
    expect(section.getAttribute('aria-label')).toBe('Add a topic');
    expect(chips().map((c) => c.textContent)).toEqual(['+ sourdough', '+ bread baking']);
    expect(note()?.getAttribute('role')).toBe('status');

    showOverlayTopics('Add a topic', [topic('piano')]);
    expect(card.querySelectorAll('.topics')).toHaveLength(1);
    expect(chips().map((c) => c.textContent)).toEqual(['+ piano']);
    hideOverlayTopics();
    expect(card.querySelector('.topics')).toBeNull();
  });

  it('are not shown without a block screen', () => {
    hideOverlay();
    showOverlayTopics('Add a topic', [topic('sourdough')]);
    expect(document.getElementById('focusfeed-overlay')).toBeNull();
  });

  it('ignore a pointer click in the first half second, which was aimed at what was there before', () => {
    const first = topic('sourdough');
    showOverlayTopics('Add a topic', [first]);
    click(chips()[0]!, { at: 1_400 });
    expect(first.onAdd).not.toHaveBeenCalled();
    expect(chips()[0]!.disabled).toBe(false);
    click(chips()[0]!, { at: 1_600 });
    expect(first.onAdd).toHaveBeenCalledTimes(1);
  });

  it('take a key press at once', () => {
    const first = topic('sourdough');
    showOverlayTopics('Add a topic', [first]);
    click(chips()[0]!, { at: 1_001, pointer: false });
    expect(first.onAdd).toHaveBeenCalledTimes(1);
  });

  it('add one topic per tap: all are disabled while it is added, and a reason it could not be is shown', async () => {
    const full = topic('sourdough', async () => '“Show me” is full (40 topics). Remove one to add another.');
    const other = topic('bread baking');
    showOverlayTopics('Add a topic', [full, other]);
    click(chips()[0]!, { at: 2_000 });
    expect(chips().every((c) => c.disabled)).toBe(true);
    click(chips()[1]!, { at: 2_100 });
    expect(other.onAdd).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(note()?.textContent).toBe('“Show me” is full (40 topics). Remove one to add another.'));
  });

  it('can be tapped again after adding failed', async () => {
    const flaky = topic('sourdough', async () => Promise.reject(new Error('storage unavailable')));
    const other = topic('bread baking');
    showOverlayTopics('Add a topic', [flaky, other]);
    click(chips()[0]!, { at: 2_000 });
    await vi.waitFor(() => expect(note()?.textContent).toBe('Couldn’t add it. Try again.'));
    expect(chips().every((c) => !c.disabled)).toBe(true);
    // The same topic again, then another: each tap is taken.
    click(chips()[0]!, { at: 3_000 });
    expect(flaky.onAdd).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(chips().every((c) => !c.disabled)).toBe(true));
    click(chips()[1]!, { at: 4_000 });
    expect(other.onAdd).toHaveBeenCalledTimes(1);
  });
});

describe('the message at the bottom of the page', () => {
  const visible = () => getComputedStyle(document.getElementById('focusfeed-notice')!).display !== 'none';
  const action = { label: 'OK', onClick: () => {} };

  afterEach(() => {
    hideNotice();
    document.documentElement.removeAttribute('data-ff-watch');
  });

  it('about a paused feed waits while the open video is checked or blocked; any other shows at once', () => {
    const css = readFileSync('src/entrypoints/youtube.content/style.css', 'utf8');
    const rule = /^html\[data-ff-watch\] #focusfeed-notice.*?^\}/ms.exec(css)?.[0];
    expect(rule, 'rule not found in style.css').toBeDefined();
    const style = document.createElement('style');
    style.textContent = rule!;
    document.head.append(style);

    showNotice('stall', 'The last 30 items here were all hidden.', action);
    expect(visible()).toBe(true);
    for (const state of ['pending', 'blocked']) {
      document.documentElement.setAttribute('data-ff-watch', state);
      expect(visible()).toBe(false);
    }
    showNotice('engine', 'Videos cannot be checked right now.', action);
    expect(visible()).toBe(true);

    showNotice('stall', 'The last 30 items here were all hidden.', action);
    document.documentElement.removeAttribute('data-ff-watch'); // the video was allowed: the feed is back in view
    expect(visible()).toBe(true);
    style.remove();
  });
});
