import { useState } from 'react';
import type { EngineStatus } from '@/shared/messages';
import { filterMode, type Settings } from '@/shared/settings';
import { dayKey, type Stats } from '@/shared/stats';
import { useEngineStatus, useSettings, useStats } from './hooks';
import { OverridesPanel } from './OverridesPanel';
import { Button, Card, cx, Logo, Switch } from './primitives';
import { TopicsPanel } from './TopicsPanel';
import { TunePanel } from './TunePanel';

type Tab = 'topics' | 'overrides' | 'tune';
const TABS: { id: Tab; label: string }[] = [
  { id: 'topics', label: 'Topics' },
  { id: 'overrides', label: 'Overrides' },
  { id: 'tune', label: 'Tune' },
];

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

export function App({ variant }: { variant: 'popup' | 'page' }) {
  const [settings, update] = useSettings();
  const stats = useStats();
  const [status, retry] = useEngineStatus(settings?.device);
  const [tab, setTab] = useState<Tab>('topics');

  if (!settings) return <div className={variant === 'popup' ? 'h-[560px] w-[384px]' : 'min-h-screen'} />;

  const active = filterMode(settings) !== 'off';
  const header = (
    <header className="flex items-center gap-3">
      <div className={cx('grid h-9 w-9 place-items-center rounded-[10px] transition-colors', active ? 'bg-accent-soft text-accent' : 'bg-inset text-muted')}>
        <Logo />
      </div>
      <div className="min-w-0 flex-1">
        <h1 className="text-[15px] leading-tight font-semibold tracking-tight">FocusFeed</h1>
        <p className="truncate text-xs text-muted">{summary(settings)}</p>
      </div>
      {settings.consent && (
        <Switch label="Enable FocusFeed" checked={settings.enabled} onChange={(v) => update((s) => ({ ...s, enabled: v }))} />
      )}
    </header>
  );
  const consent = settings.consent ? null : <ConsentCard onAccept={() => update((s) => ({ ...s, consent: true }))} />;

  const panels = {
    topics: <TopicsPanel settings={settings} update={update} />,
    overrides: <OverridesPanel settings={settings} update={update} />,
    tune: <TunePanel settings={settings} update={update} />,
  };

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
        <StatsRow stats={stats} />
        <EngineLine status={status} onRetry={retry} />
        {TABS.map((t) => (
          <Card key={t.id} className="p-4">
            {panels[t.id]}
          </Card>
        ))}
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

  return (
    <main className="flex h-[560px] w-[384px] flex-col">
      <div className="space-y-3 px-4 pt-4">
        {header}
        <StatsRow stats={stats} />
        <EngineLine status={status} onRetry={retry} />
        <nav
          className="flex gap-1 rounded-[10px] bg-inset p-1"
          role="tablist"
          aria-label="Sections"
          onKeyDown={(event) => {
            // The tabs are one tab stop; the arrow keys move between them.
            const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
            if (step === 0) return;
            event.preventDefault();
            const next = TABS[(TABS.findIndex((t) => t.id === tab) + step + TABS.length) % TABS.length]!;
            setTab(next.id);
            event.currentTarget.querySelector<HTMLElement>(`#tab-${next.id}`)?.focus();
          }}
        >
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls="tab-panel"
              tabIndex={tab === t.id ? 0 : -1}
              onClick={() => setTab(t.id)}
              className={cx(
                'h-7 flex-1 cursor-pointer rounded-[7px] text-xs font-medium transition-colors',
                tab === t.id ? 'bg-surface text-fg shadow-sm' : 'text-muted hover:text-fg',
              )}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </div>
      <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-4">
        {panels[tab]}
      </div>
    </main>
  );
}

function StatsRow({ stats }: { stats: Stats | null }) {
  const today = stats?.days[dayKey()] ?? { allowed: 0, blocked: 0 };
  const seen = today.allowed + today.blocked;
  const items = [
    { label: 'Hidden today', value: today.blocked },
    { label: 'Shown today', value: today.allowed },
    { label: 'Hidden all time', value: stats?.blocked ?? 0 },
  ];
  return (
    <Card className="grid grid-cols-3">
      {items.map((item, i) => (
        <div key={item.label} className={cx('px-3 py-2.5', i > 0 && 'border-l border-line')}>
          <div className="text-lg leading-tight font-semibold tabular-nums tracking-tight">{item.value.toLocaleString()}</div>
          <div className="text-[11px] text-muted">{item.label}</div>
        </div>
      ))}
      <div className="col-span-3 border-t border-line px-3 py-1.5 text-[11px] text-muted">
        {seen === 0 ? 'Nothing filtered yet today.' : `${Math.round((today.blocked / seen) * 100)}% of today’s recommendations were hidden.`}
      </div>
    </Card>
  );
}

function EngineLine({ status, onRetry }: { status: EngineStatus; onRetry(): void }) {
  if (status.state === 'ready') {
    return (
      <div className="flex items-center gap-2 px-0.5 text-[11px] text-muted" title={status.detail}>
        <span className="h-1.5 w-1.5 rounded-full bg-accent" />
        On-device model ready · {status.device === 'webgpu' ? 'WebGPU' : 'WebAssembly'}
        {status.detail && <span className="truncate">· {status.detail}</span>}
      </div>
    );
  }
  if (status.state === 'error') {
    return (
      <div className="flex items-center gap-2 rounded-lg bg-danger-soft px-2.5 py-1.5 text-xs text-danger">
        <span className="min-w-0 flex-1 truncate" title={status.detail}>
          Model failed to load: {status.detail}
        </span>
        <button type="button" className="cursor-pointer font-medium underline" onClick={onRetry}>
          Retry
        </button>
      </div>
    );
  }
  const percent = Math.round(status.progress * 100);
  return (
    <div className="px-0.5" role="status">
      <div className="mb-1 flex justify-between text-[11px] text-muted">
        <span>Loading on-device model…</span>
        <span className="tabular-nums">{percent}%</span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-inset" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${Math.max(4, percent)}%` }} />
      </div>
    </div>
  );
}

/** First-run disclosure. FocusFeed reads nothing on YouTube until the user has seen this and chosen to start. */
function ConsentCard({ onAccept }: { onAccept(): void }) {
  const points = [
    ['What it reads', 'Titles, channel names, descriptions, tags and chapter titles of videos on the YouTube pages you visit.'],
    ['Where it goes', 'Nowhere. A model inside this extension compares them with your topics on this device. There is no server, account or tracking.'],
    [
      'Looking closer',
      'For close calls it can also ask YouTube, without your cookies, for the start of a video’s transcript or a channel’s public feed. You can turn this off under Tune.',
    ],
    ['What it keeps', 'Your topics and settings, simple counters, and a cache of numbers computed from video text. All stay in this browser.'],
  ] as const;
  return (
    <Card className="p-4">
      <h2 className="text-[15px] font-semibold tracking-tight">Before FocusFeed starts</h2>
      <dl className="mt-3 space-y-2.5">
        {points.map(([term, detail]) => (
          <div key={term}>
            <dt className="text-xs font-medium">{term}</dt>
            <dd className="mt-0.5 text-xs text-muted">{detail}</dd>
          </div>
        ))}
      </dl>
      <Button variant="primary" className="mt-4 w-full" onClick={onAccept}>
        Start filtering
      </Button>
    </Card>
  );
}
