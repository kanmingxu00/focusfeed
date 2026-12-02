import { useId, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { MAX_TOPIC_LENGTH, MAX_TOPICS, TOPIC_SEPARATOR as SEPARATOR } from '@/shared/settings';
import { useSavedDraft, useTopicExplanation } from './hooks';
import { cx, XIcon } from './primitives';

interface TopicInputProps {
  id: string;
  /** Accessible name of the text field. */
  label: string;
  tone: 'allow' | 'block';
  topics: readonly string[];
  placeholder: string;
  describedBy?: string;
  /** The topic whose explanation is shown under the field. */
  selected: string | null;
  onSelect(topic: string | null): void;
  /** Receives what was typed, already split at the separators; not yet trimmed or de-duplicated. Settles once stored. */
  onAdd(topics: string[]): Promise<void>;
  /**
   * The same, for text the user may not be there to see committed: nothing is taken off the other list.
   * `kept` names the topics left out because they are on it.
   */
  onAddQuietly(topics: string[]): { stored: Promise<void>; kept: string[] };
  onRemove(topic: string): void;
  /** A short status line, e.g. after a topic moved here from the other list. */
  notice?: string | null;
}

/**
 * A list of topics edited as free text: existing topics are chips, new ones are typed after them.
 * A comma, a semicolon, Enter or leaving the field commits what was typed.
 */
export function TopicInput({ id, label, tone, topics, placeholder, describedBy, selected, onSelect, onAdd, onAddQuietly, onRemove, notice }: TopicInputProps) {
  // One saved draft per list.
  const { draft, setDraft, settleWhen } = useSavedDraft(tone);
  const [cursor, setCursor] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const removeHintId = useId();

  const full = topics.length >= MAX_TOPICS;
  // The chips are one tab stop; arrow keys move between them.
  const tabStop = Math.max(0, Math.min(cursor, topics.length - 1));

  const add = (text: string) => (text.trim() ? onAdd(text.split(SEPARATOR)) : Promise.resolve());
  const commit = (text: string) => {
    void add(text);
    setDraft('');
  };

  /**
   * Leaving the field commits what was typed. If the focus only moved within this page, that is an ordinary
   * commit. If the page itself lost focus, the popup may be closing and nobody would see a topic taken off
   * the other list, so such a topic stays in the field as text instead.
   */
  const leave = () => {
    if (document.hasFocus()) return settleWhen(add(draft));
    const { stored, kept } = onAddQuietly(draft.split(SEPARATOR));
    settleWhen(stored, kept.join(', '));
  };

  /** Focuses the chip at `index`, or the text field when there is no such chip. */
  const focusChip = (index: number) => {
    const chip = box.current?.querySelectorAll<HTMLButtonElement>('.topic-chip-label')[index];
    (chip ?? input.current)?.focus();
  };

  const onChipKeyDown = (event: KeyboardEvent, index: number) => {
    if (event.key === 'ArrowLeft') {
      if (index > 0) focusChip(index - 1);
    } else if (event.key === 'ArrowRight') {
      focusChip(index + 1);
    } else if ((event.key === 'Backspace' || event.key === 'Delete') && !event.repeat) {
      // Move focus to a neighbour first so it is not lost with the removed chip.
      const hasNext = index + 1 < topics.length;
      focusChip(hasNext ? index + 1 : index - 1);
      setCursor(hasNext ? index : index - 1);
      onRemove(topics[index]!);
    } else {
      return;
    }
    event.preventDefault();
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      commit(draft);
    } else if (draft === '' && topics.length > 0) {
      if (event.key === 'Backspace' && !event.repeat) {
        event.preventDefault();
        onRemove(topics[topics.length - 1]!);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        focusChip(topics.length - 1);
      }
    }
  };

  const edit = (value: string, composing: boolean) => {
    // An input method is still building the text; leave it alone until it is done.
    if (composing) return setDraft(value);
    const parts = value.split(SEPARATOR);
    if (parts.length > 1) void onAdd(parts.slice(0, -1));
    setDraft(parts[parts.length - 1]!.trimStart());
  };

  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text');
    if (!SEPARATOR.test(pasted)) return;
    event.preventDefault();
    const { selectionStart, selectionEnd } = event.currentTarget;
    commit(draft.slice(0, selectionStart ?? draft.length) + pasted + draft.slice(selectionEnd ?? draft.length));
  };

  return (
    <div>
      <div
        ref={box}
        className="topic-box flex cursor-text flex-wrap items-center gap-1.5 rounded-lg border border-line bg-inset p-1.5 transition-colors focus-within:border-accent"
        onMouseDown={(event) => {
          if (event.target === input.current) return;
          // Keep the focus where it is. Taking it out of a field commits a half-typed topic, and the new chip
          // would shift everything under the pointer before the click lands.
          event.preventDefault();
          if (event.target === event.currentTarget) input.current?.focus();
        }}
      >
        <ul className="contents" aria-label={`${label} topics`}>
          {topics.map((topic, index) => {
            const isSelected = topic === selected;
            return (
              <li
                key={topic}
                className={cx(
                  'topic-chip flex h-6 max-w-full items-center rounded-md border text-xs transition-colors',
                  !isSelected && 'border-line bg-surface',
                  isSelected && (tone === 'allow' ? 'border-accent bg-accent-soft' : 'border-danger bg-danger-soft'),
                )}
              >
                <button
                  type="button"
                  className="topic-chip-label flex h-full min-w-0 cursor-pointer items-center gap-1.5 rounded-l-md pr-1 pl-2"
                  aria-pressed={isSelected}
                  aria-describedby={removeHintId}
                  title={topic}
                  tabIndex={index === tabStop ? 0 : -1}
                  onFocus={() => setCursor(index)}
                  onClick={() => {
                    setCursor(index);
                    onSelect(isSelected ? null : topic);
                  }}
                  onKeyDown={(event) => onChipKeyDown(event, index)}
                >
                  <span className={cx('h-1.5 w-1.5 shrink-0 rounded-full', tone === 'allow' ? 'bg-accent' : 'bg-danger')} />
                  <span className="truncate">{topic}</span>
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${topic}`}
                  title={`Remove ${topic}`}
                  tabIndex={-1}
                  className="grid h-full w-5 shrink-0 cursor-pointer place-items-center rounded-r-md text-muted transition-colors hover:text-fg"
                  onClick={() => {
                    input.current?.focus();
                    onRemove(topic);
                  }}
                >
                  <XIcon size={12} />
                </button>
              </li>
            );
          })}
        </ul>
        <input
          ref={input}
          id={id}
          type="text"
          value={draft}
          readOnly={full}
          maxLength={MAX_TOPIC_LENGTH}
          placeholder={full ? 'List is full' : placeholder}
          aria-label={label}
          aria-describedby={describedBy}
          autoComplete="off"
          spellCheck={false}
          className="topic-text h-6 min-w-24 flex-1 bg-transparent px-1 text-[13px] text-fg placeholder:text-muted"
          onChange={(event) => edit(event.target.value, (event.nativeEvent as InputEvent).isComposing)}
          onCompositionEnd={(event) => edit(event.currentTarget.value, false)}
          onKeyDown={onInputKeyDown}
          onPaste={onPaste}
          onBlur={leave}
        />
      </div>
      <span id={removeHintId} hidden>
        Press Delete to remove.
      </span>
      <Explanation topic={selected} />
      <p role="status" className={cx('text-xs text-muted', (full || notice) && 'mt-1.5')}>
        {full ? `That is the limit of ${MAX_TOPICS} topics. Remove one to add another.` : notice}
      </p>
    </div>
  );
}

/** How the selected topic is understood. Read-only: related terms are worked out by the engine. */
function Explanation({ topic }: { topic: string | null }) {
  const explanation = useTopicExplanation(topic);

  return (
    <p aria-live="polite" aria-busy={explanation?.status === 'loading'} className={cx('text-xs text-muted', explanation && 'mt-1.5')}>
      {explanation?.status === 'loading' && 'Checking…'}
      {explanation?.status === 'error' && 'Could not check this topic right now.'}
      {explanation?.status === 'ready' &&
        (explanation.related.length > 0 ? (
          <>
            Also matches: <span className="text-fg">{explanation.related.join(', ')}</span>
          </>
        ) : (
          'Matched by its own wording.'
        ))}
    </p>
  );
}
