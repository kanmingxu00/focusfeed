import { useId, useState } from 'react';
import { addToList, addWithoutMoving, parseTopics, removeTopic, type Settings } from '@/shared/settings';
import type { UpdateSettings } from './hooks';
import { SectionTitle } from './primitives';
import { TopicInput } from './TopicInput';

type ListId = 'allow' | 'block';

const TITLES: Record<ListId, string> = { allow: 'Show me', block: 'Never show me' };
const SUGGESTIONS = ['software engineering', 'piano performances', 'language learning', 'woodworking', 'physics lectures'];

const other = (list: ListId): ListId => (list === 'allow' ? 'block' : 'allow');
const includes = (list: readonly string[], topic: string) => removeTopic(list, topic).length < list.length;

export function TopicsPanel({ settings, update }: { settings: Settings; update: UpdateSettings }) {
  const [selected, setSelected] = useState<{ list: ListId; topic: string } | null>(null);
  const [moved, setMoved] = useState<{ to: ListId; topics: string[] } | null>(null);
  const id = useId();

  const add = (list: ListId, typed: string[]) => {
    const topics = parseTopics(typed);
    if (topics.length === 0) return Promise.resolve();
    const taken = addToList(settings, list, topics).moved;
    setMoved(taken.length > 0 ? { to: list, topics: taken } : null);
    return update((s) => addToList(s, list, topics).settings);
  };

  /** For text nobody confirmed: adds what it can and takes nothing off the other list. */
  const addQuietly = (list: ListId, typed: string[]) => {
    const { kept } = addWithoutMoving(settings, list, typed);
    const adds = parseTopics(typed).length > kept.length;
    return { stored: adds ? update((s) => addWithoutMoving(s, list, typed).settings) : Promise.resolve(), kept };
  };

  const remove = (list: ListId, topic: string) => {
    update((s) => (list === 'allow' ? { ...s, allow: removeTopic(s.allow, topic) } : { ...s, block: removeTopic(s.block, topic) }));
    setSelected((current) => (current?.list === list && current.topic === topic ? null : current));
    setMoved(null);
  };

  const hints: Record<ListId, string> = {
    allow: 'Only videos about these are shown.',
    block:
      settings.allow.length > 0
        ? 'Hidden, unless something above is a closer match.'
        : 'Videos about these are hidden. Everything else stays visible.',
  };
  const placeholders: Record<ListId, string> = {
    allow: settings.allow.length > 0 ? 'Add another' : 'Type topics, separated by commas',
    block: settings.block.length > 0 ? 'Add another' : 'For example crypto, celebrity gossip',
  };
  const suggestions = settings.allow.length < 3 ? SUGGESTIONS.filter((s) => !includes(settings.allow, s) && !includes(settings.block, s)) : [];

  const field = (list: ListId) => (
    <div>
      <SectionTitle hint={hints[list]} hintId={`${id}-${list}-hint`}>
        <label htmlFor={`${id}-${list}`}>{TITLES[list]}</label>
      </SectionTitle>
      <TopicInput
        id={`${id}-${list}`}
        label={TITLES[list]}
        tone={list}
        topics={settings[list]}
        placeholder={placeholders[list]}
        describedBy={`${id}-${list}-hint`}
        selected={selected?.list === list && settings[list].includes(selected.topic) ? selected.topic : null}
        onSelect={(topic) => setSelected(topic === null ? null : { list, topic })}
        onAdd={(typed) => add(list, typed)}
        onAddQuietly={(typed) => addQuietly(list, typed)}
        onRemove={(topic) => remove(list, topic)}
        notice={moved?.to === list ? `Moved here from “${TITLES[other(list)]}”: ${moved.topics.join(', ')}.` : null}
      />
    </div>
  );

  return (
    <div className="space-y-5">
      <div>
        {field('allow')}
        {suggestions.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                // Keeps the focus (and anything half-typed) where it is, so the row cannot shift under the pointer.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => void add('allow', [s])}
                className="cursor-pointer rounded-full border border-line px-2.5 py-1 text-xs text-muted transition-colors hover:border-accent hover:text-fg"
              >
                + {s}
              </button>
            ))}
          </div>
        )}
      </div>
      {field('block')}
    </div>
  );
}
