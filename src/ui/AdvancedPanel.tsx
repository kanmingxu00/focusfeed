import { useEffect, useEffectEvent, useRef, useState, type CSSProperties } from 'react';
import type { TextVerdict, TopicMatch } from '@/engine/types';
import { send, type EngineStatus } from '@/shared/messages';
import { DEFAULT_THRESHOLD, THRESHOLD_MAX, THRESHOLD_MIN, THRESHOLD_STEP, type Device, type Settings } from '@/shared/settings';
import { EngineLine } from './EngineLine';
import type { UpdateSettings } from './hooks';
import { OverridesPanel } from './OverridesPanel';
import { Button, cx, SectionTitle, SettingRow, Switch, TextInput } from './primitives';
import { isBlocklistOnly, relevanceBars, strictnessLabel } from './strictness';

/**
 * Everything except the two topic lists: how strict matching is, a title tester, the switches, and
 * overrides. Kept off the main screen, which is only ever about topics.
 */
export function AdvancedPanel({
  settings,
  update,
  status,
  onRetry,
}: {
  settings: Settings;
  update: UpdateSettings;
  status: EngineStatus;
  onRetry(): void;
}) {
  const [cleared, setCleared] = useState(false);

  return (
    <div className="space-y-5">
      <EngineLine status={status} onRetry={onRetry} />

      <Strictness settings={settings} update={update} />

      <Playground settings={settings} />

      <div className="divide-y divide-line border-t border-line">
        <SettingRow
          title="Hide Shorts"
          hint="Removes Shorts shelves, tabs and the Shorts player."
          control={<Switch label="Hide Shorts" checked={settings.disableShorts} onChange={(v) => update((s) => ({ ...s, disableShorts: v }))} />}
        />
        <SettingRow
          title="Suggest topics on the block screen"
          hint={
            'When a video you open is hidden for matching nothing on “Show me”, offers up to three topics that would show it. ' +
            'One tap adds one to “Show me”.' +
            (settings.allow.length === 0 ? ' Needs at least one “Show me” topic.' : '')
          }
          control={
            <Switch
              label="Suggest topics on the block screen"
              checked={settings.suggestTopics}
              onChange={(v) => update((s) => ({ ...s, suggestTopics: v }))}
            />
          }
        />
        <SettingRow
          title="Look closer when unsure"
          hint="For close calls, also reads the channel’s public feed or the start of the video’s transcript from YouTube. Nothing is sent anywhere else."
          control={<Switch label="Look closer when unsure" checked={settings.deepCheck} onChange={(v) => update((s) => ({ ...s, deepCheck: v }))} />}
        />
        <SettingRow
          title="Debug mode"
          hint="Shows each video’s score and closest topic; hidden videos appear dimmed. While it is on, YouTube’s own scripts could read these labels."
          control={<Switch label="Debug mode" checked={settings.debug} onChange={(v) => update((s) => ({ ...s, debug: v }))} />}
        />
        <SettingRow
          title="Acceleration"
          hint="WebGPU is experimental and falls back to WebAssembly."
          control={
            <select
              aria-label="Acceleration"
              value={settings.device}
              onChange={(e) => update((s) => ({ ...s, device: e.target.value as Device }))}
              className="h-8 cursor-pointer rounded-lg border border-line bg-inset px-2 text-xs text-fg"
            >
              <option value="wasm">WebAssembly</option>
              <option value="webgpu">WebGPU</option>
            </select>
          }
        />
        <SettingRow
          title="Embedding cache"
          hint="Stored only on this device. Clearing it is always safe."
          control={
            <Button
              onClick={() =>
                void send({ type: 'clear-cache' }).then(() => {
                  setCleared(true);
                  setTimeout(() => setCleared(false), 1500);
                })
              }
            >
              {cleared ? 'Cleared' : 'Clear'}
            </Button>
          }
        />
      </div>

      <div className="border-t border-line pt-5">
        <OverridesPanel settings={settings} update={update} />
      </div>
    </div>
  );
}

/**
 * The strictness slider. Every stored change makes each open YouTube tab hide and judge its videos again,
 * so the value is stored once the thumb is let go, not at every step on the way there.
 */
function Strictness({ settings, update }: { settings: Settings; update: UpdateSettings }) {
  const input = useRef<HTMLInputElement>(null);
  // Where the thumb is while it is being moved; null once it rests on the stored value.
  const [moving, setMoving] = useState<number | null>(null);
  // An arrow key held down keeps stepping; the value is stored when the key comes up.
  const keyDown = useRef(false);

  const threshold = moving ?? settings.threshold;
  const blocklistOnly = isBlocklistOnly(settings);
  const fill = ((threshold - THRESHOLD_MIN) / (THRESHOLD_MAX - THRESHOLD_MIN)) * 100;

  const store = (next: number) => {
    setMoving(null);
    if (next !== settings.threshold) void update((s) => ({ ...s, threshold: next }));
  };
  const settle = () => {
    keyDown.current = false;
    if (moving !== null) store(moving);
  };

  // React's onChange fires at every step. The browser's own "change" event is the one that says the
  // pointer has let go of the thumb, wherever on the page that happens.
  const onRelease = useEffectEvent(() => {
    if (!keyDown.current) settle();
  });
  useEffect(() => {
    const element = input.current;
    element?.addEventListener('change', onRelease);
    return () => element?.removeEventListener('change', onRelease);
  }, []);

  return (
    <div>
      <SectionTitle
        hint={
          blocklistOnly
            ? 'How readily Guestlist hides a video that resembles a “never show me” topic. Stricter hides more.'
            : 'How sure Guestlist must be before it shows a video. Stricter hides more.'
        }
      >
        Strictness
      </SectionTitle>
      <div className="mb-2 flex items-baseline justify-between">
        <span className="text-[13px] font-medium">{strictnessLabel(threshold)}</span>
        <span className="text-xs tabular-nums text-muted">
          {blocklistOnly
            ? `hides at relevance ≥ ${relevanceBars({ ...settings, threshold }).block.toFixed(2)}`
            : `needs relevance ≥ ${threshold.toFixed(2)}`}
          {threshold !== DEFAULT_THRESHOLD && (
            <button type="button" className="ml-2 cursor-pointer text-accent hover:underline" onClick={() => store(DEFAULT_THRESHOLD)}>
              reset
            </button>
          )}
        </span>
      </div>
      <input
        ref={input}
        type="range"
        aria-label="Strictness"
        aria-valuetext={strictnessLabel(threshold)}
        min={THRESHOLD_MIN}
        max={THRESHOLD_MAX}
        step={THRESHOLD_STEP}
        value={threshold}
        style={{ '--fill': `${fill}%` } as CSSProperties}
        onChange={(e) => setMoving(Number(e.target.value))}
        onKeyDown={() => {
          keyDown.current = true;
        }}
        onKeyUp={settle}
        onBlur={settle}
      />
      <div className="mt-1.5 flex justify-between text-[11px] text-muted">
        <span>Relaxed</span>
        <span>Strict</span>
      </div>
    </div>
  );
}

type PlaygroundResult = { status: 'ok'; verdict: TextVerdict } | { status: 'error' };

/** Type any title and see how it would be judged against both lists at the current strictness. */
function Playground({ settings }: { settings: Settings }) {
  const [text, setText] = useState('');
  const [result, setResult] = useState<PlaygroundResult | null>(null);
  const value = text.trim();
  const hasTopics = settings.allow.length + settings.block.length > 0;
  const configKey = JSON.stringify([settings.allow, settings.block, settings.threshold]);
  const bars = relevanceBars(settings);

  useEffect(() => {
    if (!value || !hasTopics) return setResult(null);
    let cancelled = false;
    const timer = setTimeout(() => {
      send({ type: 'score-text', text: value }).then(
        (verdict) => !cancelled && setResult({ status: 'ok', verdict }),
        () => !cancelled && setResult({ status: 'error' }),
      );
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [value, hasTopics, configKey]);

  return (
    <div>
      <SectionTitle hint="Paste a video title to see how it would be judged.">Try a title</SectionTitle>
      <TextInput value={text} onChange={(e) => setText(e.target.value)} placeholder="How Netflix handles millions of concurrent requests" aria-label="Title to test" />
      <div aria-live="polite">
        {value && !hasTopics && <p className="mt-2 text-xs text-muted">Add a topic first, then try a title.</p>}
        {result?.status === 'error' && <p className="mt-2 text-xs text-muted">Could not check this title right now.</p>}
        {result?.status === 'ok' && (
          <div className="mt-2 rounded-lg border border-line bg-surface p-2.5">
            <div className={cx('text-xs font-medium', result.verdict.allowed ? 'text-accent' : 'text-danger')}>
              {result.verdict.allowed ? 'Would be shown' : 'Would be hidden'}
            </div>
            <p className="mt-0.5 text-xs text-muted">{reasonText(result.verdict)}</p>
            <ScoreList title="Show me" tone="allow" matches={result.verdict.allow.slice(0, 4)} bar={bars.allow} />
            <ScoreList title="Never show me" tone="block" matches={result.verdict.block.slice(0, 3)} bar={bars.block} />
          </div>
        )}
      </div>
    </div>
  );
}

function reasonText(verdict: TextVerdict): string {
  switch (verdict.reason) {
    case 'match':
      return `Matches “${verdict.allow[0]?.topic}”.`;
    case 'no-match':
      return 'Matches nothing on your show list.';
    case 'blocked-topic':
      return `Matches “${verdict.block[0]?.topic}”, which you never want to see.`;
    case 'not-blocked':
      return 'Matches nothing you never want to see.';
    default:
      return '';
  }
}

/** `bar` is the relevance a topic on this list has to reach to count. */
function ScoreList({ title, tone, matches, bar: required }: { title: string; tone: 'allow' | 'block'; matches: TopicMatch[]; bar: number }) {
  if (matches.length === 0) return null;
  return (
    <div className="mt-2.5">
      <h3 className="mb-1.5 text-[11px] text-muted">{title}</h3>
      <ul className="space-y-1.5">
        {matches.map((match) => {
          const pass = match.score >= required;
          const width = Math.max(2, Math.min(100, (match.score / THRESHOLD_MAX) * 100));
          const bar = tone === 'allow' ? (pass ? 'bg-accent' : 'bg-muted') : pass ? 'bg-danger' : 'bg-danger/40';
          return (
            <li key={match.topic} className="grid grid-cols-[1fr_auto] items-center gap-x-3 text-xs">
              <span className={cx('truncate', tone === 'block' && pass && 'text-danger')}>{match.topic}</span>
              <span className="tabular-nums text-muted">{match.score.toFixed(2)}</span>
              <span className="col-span-2 mt-1 h-1 overflow-hidden rounded-full bg-inset">
                <span className={cx('block h-full rounded-full', bar)} style={{ width: `${width}%` }} />
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
