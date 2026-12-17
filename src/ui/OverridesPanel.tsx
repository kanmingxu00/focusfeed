import { useState } from 'react';
import type { OverrideMode } from '@/engine/types';
import { upsertChannelOverride, upsertVideoOverride, type Settings } from '@/shared/settings';
import type { UpdateSettings } from './hooks';
import { parseOverrideInput } from './override-input';
import { Button, cx, Empty, IconButton, SectionTitle, TextInput, XIcon } from './primitives';

function ModePill({ mode, onToggle }: { mode: OverrideMode; onToggle(): void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      title="Click to switch"
      className={cx(
        'w-[52px] shrink-0 cursor-pointer rounded-md py-0.5 text-center text-[11px] font-medium',
        mode === 'allow' ? 'bg-accent-soft text-accent' : 'bg-danger-soft text-danger',
      )}
    >
      {mode === 'allow' ? 'Allow' : 'Block'}
    </button>
  );
}

/** Why a link was not taken. */
const REJECTED = {
  'unknown-link': 'That link is not a YouTube video or channel.',
  'old-channel-link': 'That is an old channel link. Open it and use the @name on the channel’s page instead.',
} as const;

const flip = (mode: OverrideMode): OverrideMode => (mode === 'allow' ? 'block' : 'allow');

export function OverridesPanel({ settings, update }: { settings: Settings; update: UpdateSettings }) {
  const [draft, setDraft] = useState('');
  const [mode, setMode] = useState<OverrideMode>('allow');
  // The draft is a link that names neither a video nor a channel; it stays in the field to be corrected.
  const [rejected, setRejected] = useState<keyof typeof REJECTED | null>(null);

  const add = () => {
    const target = parseOverrideInput(draft);
    if (!target) return;
    if (target.kind === 'unknown-link' || target.kind === 'old-channel-link') return setRejected(target.kind);
    update((s) =>
      target.kind === 'video'
        ? { ...s, videoOverrides: upsertVideoOverride(s.videoOverrides, { videoId: target.videoId, label: target.videoId, mode }) }
        : { ...s, channelOverrides: upsertChannelOverride(s.channelOverrides, { key: target.key, label: target.key, mode }) },
    );
    setDraft('');
  };

  return (
    <div className="space-y-5">
      <div>
        <SectionTitle hint="Overrides always win over your topics. A video override beats a channel override.">
          Overrides
        </SectionTitle>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <TextInput
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setRejected(null);
            }}
            placeholder="Channel name or video link"
            aria-label="Channel or video"
            aria-invalid={rejected !== null}
          />
          <div className="flex h-8 shrink-0 rounded-lg border border-line p-0.5 text-xs">
            {(['allow', 'block'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={cx('cursor-pointer rounded-md px-2 font-medium capitalize', mode === m ? 'bg-inset text-fg' : 'text-muted')}
              >
                {m}
              </button>
            ))}
          </div>
          <Button type="submit" variant="primary" disabled={!draft.trim()}>
            Add
          </Button>
        </form>
        <p role="status" className={cx('text-xs text-danger', rejected && 'mt-1.5')}>
          {rejected && REJECTED[rejected]}
        </p>
      </div>

      <div>
        <h3 className="mb-1.5 text-xs font-medium text-muted">Channels</h3>
        {settings.channelOverrides.length === 0 ? (
          <Empty>No channel overrides.</Empty>
        ) : (
          <ul className="space-y-1.5">
            {settings.channelOverrides.map((o) => (
              <li key={o.key} className="flex items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-1.5">
                <ModePill
                  mode={o.mode}
                  onToggle={() =>
                    update((s) => ({
                      ...s,
                      channelOverrides: s.channelOverrides.map((c) => (c.key === o.key ? { ...c, mode: flip(c.mode) } : c)),
                    }))
                  }
                />
                <span className="min-w-0 flex-1 truncate text-[13px]">{o.label}</span>
                <IconButton
                  label={`Remove ${o.label}`}
                  onClick={() => update((s) => ({ ...s, channelOverrides: s.channelOverrides.filter((c) => c.key !== o.key) }))}
                >
                  <XIcon />
                </IconButton>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <h3 className="mb-1.5 text-xs font-medium text-muted">Videos</h3>
        {settings.videoOverrides.length === 0 ? (
          <Empty>No video overrides. “Allow this video” on a blocked page adds one.</Empty>
        ) : (
          <ul className="space-y-1.5">
            {settings.videoOverrides.map((o) => (
              <li key={o.videoId} className="flex items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-1.5">
                <ModePill
                  mode={o.mode}
                  onToggle={() =>
                    update((s) => ({
                      ...s,
                      videoOverrides: s.videoOverrides.map((v) => (v.videoId === o.videoId ? { ...v, mode: flip(v.mode) } : v)),
                    }))
                  }
                />
                <span className="min-w-0 flex-1 truncate text-[13px]" title={o.videoId}>
                  {o.label}
                </span>
                <IconButton
                  label={`Remove ${o.label}`}
                  onClick={() => update((s) => ({ ...s, videoOverrides: s.videoOverrides.filter((v) => v.videoId !== o.videoId) }))}
                >
                  <XIcon />
                </IconButton>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
