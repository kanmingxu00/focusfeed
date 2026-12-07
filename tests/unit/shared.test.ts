import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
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
import { addToStats, dayKey, emptyStats } from '@/shared/stats';
import { ITEM_SELECTORS } from '@/youtube/selectors';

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
});

describe('content stylesheet', () => {
  /** The card list of the rule on the line that matches: the selectors inside its :is(…). */
  const cardList = (matches: (line: string) => boolean): string[] => {
    const css = readFileSync(new URL('../../src/entrypoints/youtube.content/style.css', import.meta.url), 'utf8');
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
