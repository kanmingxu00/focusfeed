import { addWithoutMoving, updateSettings, type Settings, type TopicList } from './settings';

/**
 * Text typed into a topic field but not committed yet, one entry per list.
 *
 * This store is the only copy of such text outside the field that shows it. The page holding the
 * field writes every keystroke here; nothing else keeps the text, so there is nothing that can go
 * stale and be committed a second time. Whoever commits a draft also takes it out of the store:
 *  - the page itself, when the user commits or leaves the field;
 *  - the background, when the page has gone away with text still here (commitAbandonedDrafts);
 *  - failing both (the service worker was not running), the text waits and the next popup or
 *    options page puts it back into its field. Opening a page never commits anything.
 *
 * It lives in session storage: both the pages and the service worker can reach it (unlike
 * localStorage), and text is not written to disk while it is being typed.
 */
export type Drafts = Record<TopicList, string>;

const key = (list: TopicList) => `draft:${list}`;

export async function loadDrafts(): Promise<Drafts> {
  const stored = await chrome.storage.session.get([key('allow'), key('block')]);
  const text = (list: TopicList) => (typeof stored[key(list)] === 'string' ? (stored[key(list)] as string) : '');
  return { allow: text('allow'), block: text('block') };
}

export async function saveDraft(list: TopicList, text: string): Promise<void> {
  if (text) await chrome.storage.session.set({ [key(list)]: text });
  else await chrome.storage.session.remove(key(list));
}

/**
 * Adds drafts to their lists without moving anything between the lists. `rest` is what could not
 * be added for that reason and stays a draft. "Never show me" goes first, so when both fields hold
 * the same new topic the stricter reading wins.
 */
export function addDrafts<S extends Pick<Settings, 'allow' | 'block'>>(settings: S, drafts: Drafts): { settings: S; rest: Drafts } {
  const block = addWithoutMoving(settings, 'block', drafts.block);
  const allow = addWithoutMoving(block.settings, 'allow', drafts.allow);
  return { settings: allow.settings, rest: { allow: allow.kept.join(', '), block: block.kept.join(', ') } };
}

/**
 * Finishes what a closed page left half-typed: adds the drafts to their lists and takes them out
 * of the store. Running it again, or alongside the closing page's own last write, changes nothing
 * more: it only ever adds, and a topic that is already on the other list is left there, with the
 * text kept as a draft for the user to decide about the next time a page is open.
 */
export async function commitAbandonedDrafts(): Promise<void> {
  const drafts = await loadDrafts();
  if (!drafts.allow.trim() && !drafts.block.trim()) return;
  let rest = drafts;
  await updateSettings((current) => {
    const added = addDrafts(current, drafts);
    rest = added.rest;
    return added.settings;
  });
  // Only now, so that a commit that failed leaves the text in place; and only where the store still
  // holds what was committed, so that anything typed in the meantime is not erased.
  const now = await loadDrafts();
  const settled = (['allow', 'block'] as const).filter((list) => now[list] === drafts[list] && rest[list] !== drafts[list]);
  await Promise.all(settled.map((list) => saveDraft(list, rest[list])));
}
