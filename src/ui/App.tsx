import { useEffect, useRef, useState } from 'react';
import { filterMode, type Settings } from '@/shared/settings';
import { dayKey, type Stats } from '@/shared/stats';
import { AdvancedPanel } from './AdvancedPanel';
import { EngineLine } from './EngineLine';
import { useEngineStatus, useSettings, useStats } from './hooks';
import { Button, Card, ChevronIcon, cx, IconButton, Logo, Switch } from './primitives';
import { TopicsPanel } from './TopicsPanel';

const topicCount = (n: number) => `${n} topic${n === 1 ? '' : 's'}`;

/** One line under the product name saying what the filter is doing right now. */
function summary(settings: Settings): string {
  if (!settings.consent) return 'Not started yet';
  if (!settings.enabled) return 'Paused — YouTube is unfiltered';
  switch (filterMode(settings)) {
    case 'whitelist':
      return `Showing only ${topicCount(settings.allow.length)}${settings.block.length > 0 ? ` · ${settings.block.length} never shown` : ''}`;
    case 'blocklist':
      return `Hiding ${topicCount(settings.block.length)}; everything else is visible`;
    case 'off':
      return 'Add a topic to start filtering';
  }
}

/** True once `active` has held for `ms`, so a model that is ready in a moment never flashes a progress bar. */
function useAfter(active: boolean, ms: number): boolean {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setElapsed(true), ms);
    return () => {
      clearTimeout(timer);
      setElapsed(false);
    };
  }, [active, ms]);
  return active && elapsed;
}

/**
 * The popup and the options page. The main screen is only ever about topics: the two lists, an on/off
 * switch and one line of numbers. Strictness, the title tester, the switches and overrides live under
 * "Advanced settings".
 */
export function App({ variant }: { variant: 'popup' | 'page' }) {
  const [settings, update] = useSettings();
  const stats = useStats();
  const [status, retry] = useEngineStatus(settings?.device);
  const [advanced, setAdvanced] = useState(false);
  // In the popup, focus follows the switch between the two screens.
  const returning = useRef(false);
  const slow = useAfter(status.state === 'loading' || status.state === 'idle', 400);

  if (!settings) return <div className={variant === 'popup' ? 'h-[560px] w-[384px]' : 'min-h-screen'} />;

  const active = filterMode(settings) !== 'off';
  const header = (
    <header className="flex items-center gap-3">
      <div className={cx('grid h-9 w-9 place-items-center rounded-[10px] transition-colors', active ? 'bg-accent-soft text-accent' : 'bg-inset text-muted')}>
        <Logo />
      </div>
      <div className="min-w-0 flex-1">
        <h1 className="text-[15px] leading-tight font-semibold tracking-tight">Guestlist</h1>
        <p className="truncate text-xs text-muted">{summary(settings)}</p>
      </div>
      {settings.consent && (
        <Switch label="Enable Guestlist" checked={settings.enabled} onChange={(v) => update((s) => ({ ...s, enabled: v }))} />
      )}
    </header>
  );
  const consent = settings.consent ? null : <ConsentCard onAccept={() => update((s) => ({ ...s, consent: true }))} />;
  // On the main screen the model is mentioned only while it holds things up; Advanced always shows its state,
  // so while Advanced is on screen that is the only place it is mentioned.
  const engineNotice = status.state === 'error' || slow ? <EngineLine status={status} onRetry={retry} /> : null;
  const advancedPanel = <AdvancedPanel settings={settings} update={update} status={status} onRetry={retry} />;

  if (variant === 'page') {
    return (
      <main className="mx-auto max-w-[620px] space-y-4 px-5 py-10">
        <div className="mb-6">
          <p className="mb-5 text-[22px] leading-snug font-semibold tracking-tight">
            Don’t quit YouTube.
            <br />
            <span className="text-muted">Decide what YouTube is allowed to show you.</span>
          </p>
          {header}
        </div>
        {consent}
        {!advanced && engineNotice}
        {/* Like the popup: nothing to type into, and so nothing to store, before the user has agreed. */}
        {settings.consent && (
          <>
            <Card className="p-4">
              <TopicsPanel settings={settings} update={update} />
            </Card>
            <div className="flex items-center justify-between gap-3 px-0.5">
              <TodayLine stats={stats} filtering={active} />
              <AdvancedToggle expanded={advanced} onClick={() => setAdvanced((open) => !open)} />
            </div>
            {advanced && (
              <Card id="advanced-settings" className="p-4">
                {advancedPanel}
              </Card>
            )}
          </>
        )}
        <p className="pt-2 text-center text-xs text-muted">
          Everything runs on this device. No account, no server, no telemetry. The only site it ever contacts is YouTube itself.
        </p>
      </main>
    );
  }

  if (consent) {
    return (
      <main className="flex h-[560px] w-[384px] flex-col gap-3 overflow-y-auto p-4">
        {header}
        {consent}
        <EngineLine status={status} onRetry={retry} />
      </main>
    );
  }

  // The two screens are keyed apart, so each opens at its own top rather than where the other was scrolled to.
  if (advanced) {
    return (
      <main key="advanced" className="flex h-[560px] w-[384px] flex-col">
        <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
          <IconButton
            label="Back to topics"
            autoFocus
            onClick={() => {
              returning.current = true;
              setAdvanced(false);
            }}
          >
            <ChevronIcon direction="left" />
          </IconButton>
          <h1 className="text-[13px] font-semibold tracking-tight">Advanced settings</h1>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{advancedPanel}</div>
      </main>
    );
  }

  return (
    <main key="topics" className="flex h-[560px] w-[384px] flex-col">
      <div className="space-y-3 px-4 pt-4">
        {header}
        {engineNotice}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-5 pb-4">
        <TopicsPanel settings={settings} update={update} />
      </div>
      <footer className="flex items-center justify-between gap-3 border-t border-line px-4 py-2">
        <TodayLine stats={stats} filtering={active} />
        <AdvancedToggle
          autoFocus={returning.current}
          onClick={() => {
            returning.current = false;
            setAdvanced(true);
          }}
        />
      </footer>
    </main>
  );
}

/** The way into the advanced settings: deliberately small, at the bottom. */
function AdvancedToggle({ expanded, autoFocus, onClick }: { expanded?: boolean; autoFocus?: boolean; onClick(): void }) {
  return (
    <button
      type="button"
      autoFocus={autoFocus}
      aria-expanded={expanded}
      aria-controls={expanded === undefined ? undefined : 'advanced-settings'}
      onClick={onClick}
      className="-mr-1 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1 py-1 text-xs text-muted transition-colors hover:text-fg"
    >
      Advanced settings
      <ChevronIcon direction={expanded === undefined ? 'right' : expanded ? 'up' : 'down'} size={12} />
    </button>
  );
}

/** Today's count of hidden videos, in one quiet line. */
function TodayLine({ stats, filtering }: { stats: Stats | null; filtering: boolean }) {
  // Chrome does not run a new extension in tabs that were already open, so nothing happens there at first.
  if (filtering && stats && stats.allowed + stats.blocked === 0) {
    return <p className="min-w-0 text-[11px] text-muted">YouTube already open? Reload that tab once.</p>;
  }
  const hiddenToday = stats?.days[dayKey()]?.blocked ?? 0;
  const hiddenEver = stats?.blocked ?? 0;
  return (
    <p className="min-w-0 truncate text-[11px] text-muted tabular-nums">
      {hiddenToday === 0
        ? 'Nothing hidden yet today'
        : `${hiddenToday.toLocaleString()} hidden today · ${hiddenEver.toLocaleString()} all time`}
    </p>
  );
}

/** First-run disclosure. Guestlist reads nothing on YouTube until the user has seen this and chosen to start. */
function ConsentCard({ onAccept }: { onAccept(): void }) {
  const points = [
    [
      'What it reads',
      'The YouTube page’s address and its videos’ titles, links and channel names. For a video you open, or a trailer that plays by itself, also the description, tags and category.',
    ],
    [
      'Where it goes',
      'A model inside this extension compares it with your topics, on this device. Nothing goes to the developer, or to anyone but YouTube. There is no server, account or tracking.',
    ],
    [
      'What it asks YouTube',
      'If the page does not describe a video you open in time, it requests that video’s own page. For close calls it can also request the start of a video’s transcript or a channel’s public feed; you can turn those two off in Advanced settings. No request carries your cookies.',
    ],
    ['What it keeps', 'Only in this browser: your topics and settings, the videos and channels you allow or block, daily counts, request times, and a cache of numbers computed from video text and topics.'],
  ] as const;
  return (
    <Card className="p-4">
      <h2 className="text-[15px] font-semibold tracking-tight">Before Guestlist starts</h2>
      <dl className="mt-3 space-y-2.5">
        {points.map(([term, detail]) => (
          <div key={term}>
            <dt className="text-[11px] font-medium">{term}</dt>
            <dd className="mt-0.5 text-[11px] text-muted">{detail}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-[12px]">By choosing “Start filtering” you agree to this data being read and used as described.</p>
      <Button variant="primary" className="mt-2.5 w-full" onClick={onAccept}>
        Start filtering
      </Button>
    </Card>
  );
}
