import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addTopics,
  DEFAULT_SETTINGS,
  filterMode,
  isFilteringActive,
  normalizeSettings,
  parseTopics,
  removeTopic,
  THRESHOLD_MAX,
  upsertChannelOverride,
  upsertVideoOverride,
} from '@/shared/settings';
import { addToStats, dayKey, deleteOldDays, emptyStats, loadStats } from '@/shared/stats';
import { ITEM_SELECTORS, PLAYLIST_PAGE } from '@/youtube/selectors';

describe('settings', () => {
  it('normalises missing or corrupt values to safe defaults', () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    const s = normalizeSettings({ threshold: 99, device: 'cuda', allow: 'nope', block: [1, ' x '], enabled: 0 });
    expect(s.threshold).toBe(THRESHOLD_MAX);
    expect(s.device).toBe('wasm');
    expect(s.allow).toEqual([]);
    expect(s.block).toEqual(['1', 'x']);
    expect(s.enabled).toBe(false);
    expect(normalizeSettings({ threshold: Number.NaN }).threshold).toBe(DEFAULT_SETTINGS.threshold);
  });

  it('offers topic suggestions only to someone who switched them on', () => {
    expect(DEFAULT_SETTINGS.suggestTopics).toBe(false);
    expect(normalizeSettings({ suggestTopics: 'yes' }).suggestTopics).toBe(false);
    expect(normalizeSettings({ suggestTopics: true }).suggestTopics).toBe(true);
  });

  it('migrates version-1 topic objects to the "show me" list', () => {
    const s = normalizeSettings({ topics: [{ id: '1', name: 'system design', hints: ['caching'] }, { id: '2', name: ' Piano ' }, null] });
    expect(s.allow).toEqual(['system design', 'Piano']);
    expect(s.block).toEqual([]);
  });

  it('does not carry over a version-1 strictness, which was on another scale', () => {
    const v1 = normalizeSettings({ topics: [{ id: '1', name: 'chess' }], threshold: 1.5 });
    expect(v1.threshold).toBe(DEFAULT_SETTINGS.threshold);
    expect(normalizeSettings({ allow: ['chess'], threshold: 1.5 }).threshold).toBe(1.5);
  });

  it('a topic cannot be on both lists', () => {
    expect(normalizeSettings({ allow: ['Crypto'], block: ['crypto', 'drama'] })).toMatchObject({ allow: ['Crypto'], block: ['drama'] });
  });

  it('parses comma-separated topics', () => {
    expect(parseTopics('system design,  piano  performances ;Chinese\nsystem Design, ,')).toEqual(['system design', 'piano performances', 'Chinese']);
    expect(parseTopics('')).toEqual([]);
    expect(parseTopics('x'.repeat(200))[0]).toHaveLength(80);
    expect(parseTopics(Array.from({ length: 100 }, (_, i) => `t${i}`).join(','))).toHaveLength(40);
  });

  it('adds and removes topics case-insensitively', () => {
    expect(addTopics(['Chess'], 'chess, go, Go ')).toEqual(['Chess', 'go']);
    expect(removeTopic(['Chess', 'go'], 'CHESS')).toEqual(['go']);
  });

  it('derives the filtering mode from the two lists', () => {
    expect(filterMode({ ...DEFAULT_SETTINGS, allow: ['x'] })).toBe('off'); // nothing happens before the user has agreed to start
    const base = { ...DEFAULT_SETTINGS, consent: true };
    expect(filterMode(base)).toBe('off');
    expect(filterMode({ ...base, allow: ['x'] })).toBe('whitelist');
    expect(filterMode({ ...base, allow: ['x'], block: ['y'] })).toBe('whitelist');
    expect(filterMode({ ...base, block: ['y'] })).toBe('blocklist');
    expect(filterMode({ ...base, allow: ['x'], enabled: false })).toBe('off');
    expect(isFilteringActive({ ...base, block: ['y'] })).toBe(true);
  });

  it('upserts overrides without duplicates', () => {
    const videos = upsertVideoOverride([{ videoId: 'a', label: 'old', mode: 'block' }], { videoId: 'a', label: 'new', mode: 'allow' });
    expect(videos).toEqual([{ videoId: 'a', label: 'new', mode: 'allow' }]);
    const channels = upsertChannelOverride([{ key: '@Foo', label: 'Foo', mode: 'block' }], { key: '@foo', label: 'Foo', mode: 'allow' });
    expect(channels).toEqual([{ key: '@foo', label: 'Foo', mode: 'allow' }]);
  });
});

describe('stats', () => {
  it('accumulates totals and per-day counts, keeping 30 days', () => {
    let stats = emptyStats(0);
    for (let day = 1; day <= 40; day++) {
      stats = addToStats(stats, { allowed: 1, blocked: 2 }, new Date(2026, 0, day));
    }
    expect(stats.allowed).toBe(40);
    expect(stats.blocked).toBe(80);
    expect(Object.keys(stats.days)).toHaveLength(30);
    expect(stats.days[dayKey(new Date(2026, 0, 40))]).toEqual({ allowed: 1, blocked: 2 });
    expect(stats.days[dayKey(new Date(2026, 0, 1))]).toBeUndefined();
  });

  describe('days without use in between', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    /** One day in ten counted, the last of them on 10 October 2026. */
    const sparse = () => {
      let stats = emptyStats(0);
      for (let n = 27; n >= 0; n--) stats = { ...stats, days: { ...stats.days, [dayKey(new Date(2026, 9, 10 - 10 * n))]: { allowed: 1, blocked: 1 } } };
      return stats;
    };

    it('do not make older days stay longer', () => {
      const stats = addToStats(sparse(), { allowed: 1, blocked: 2 }, new Date(2026, 9, 15));
      expect(Object.keys(stats.days).sort()).toEqual(['2026-09-20', '2026-09-30', '2026-10-10', '2026-10-15']);
    });

    it('are not shown once past 30 days, and are deleted from storage when the extension next runs', async () => {
      const store: Record<string, unknown> = { stats: { ...sparse(), allowed: 28, blocked: 28 } };
      const set = vi.fn(async (patch: Record<string, unknown>) => void Object.assign(store, patch));
      vi.stubGlobal('chrome', { storage: { local: { get: async (key: string) => ({ [key]: store[key] }), set } } });
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 25) });
      expect(await loadStats()).toMatchObject({ allowed: 28, blocked: 28, days: { '2026-09-30': { allowed: 1, blocked: 1 }, '2026-10-10': { allowed: 1, blocked: 1 } } });
      expect(Object.keys((await loadStats()).days)).toHaveLength(2);

      await deleteOldDays();
      expect(Object.keys((store.stats as { days: object }).days).sort()).toEqual(['2026-09-30', '2026-10-10']);
      await deleteOldDays(); // nothing left to delete: storage is not written again
      expect(set).toHaveBeenCalledTimes(1);
    });
  });
});

describe('content stylesheet', () => {
  const css = readFileSync(new URL('../../src/entrypoints/youtube.content/style.css', import.meta.url), 'utf8');
  /** The card list of the rule on the line that matches: the selectors inside its :is(…). */
  const cardList = (matches: (line: string) => boolean): string[] => {
    const line = css.split('\n').find((l) => l.includes(':is(') && matches(l));
    const list = line && /:is\(([^)]*)\)/.exec(line)?.[1];
    if (!list) throw new Error('rule not found in style.css');
    return list.split(',').map((s) => s.trim());
  };

  // Both directions: a card type the filter does not scan would stay hidden for good, one the CSS
  // misses would flash before its verdict. Sorted, not de-duplicated, so a repeated entry fails too.
  it('hides exactly the card types the feed filter classifies, until they are classified', () => {
    expect(cardList((l) => l.includes(':not([data-ff-state])')).sort()).toEqual([...ITEM_SELECTORS].sort());
  });

  it('removes exactly the card types the feed filter classifies, once blocked', () => {
    expect(cardList((l) => l.includes("[data-ff-state='block'] {")).sort()).toEqual([...ITEM_SELECTORS].sort());
  });

  // The feed filter gives these rows no verdict, so a rule that forgot them would hide them for good.
  it('leaves the rows of an opened playlist alone in every rule that hides cards', () => {
    const rules = css.split('\n').filter((l) => l.includes(':is(') && l.includes('yt-lockup-view-model'));
    expect(rules).toHaveLength(3);
    for (const rule of rules) expect(rule).toContain(`:not(${PLAYLIST_PAGE} *)`);
  });
});

describe('adding topics to a list', () => {
  it('moves a topic that was on the other list and reports it', async () => {
    const { addToList } = await import('@/shared/settings');
    const start = { allow: ['Chess', 'go'], block: ['crypto'] };
    const { settings, moved } = addToList(start, 'block', 'chess, drama');
    expect(settings).toEqual({ allow: ['go'], block: ['crypto', 'chess', 'drama'] });
    expect(moved).toEqual(['chess']);
    expect(addToList(start, 'allow', 'go').moved).toEqual([]);
  });

  it('splits on full-width separators too', async () => {
    const { parseTopics } = await import('@/shared/settings');
    expect(parseTopics('钢琴，编程；chess、tea')).toEqual(['钢琴', '编程', 'chess', 'tea']);
  });
});
