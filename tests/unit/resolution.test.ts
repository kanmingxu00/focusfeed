import { describe, expect, it } from 'vitest';
import { DEFAULT_THRESHOLD } from '@/engine/params';
import { blockOnlyThreshold, isShown, relevanceBar, resolveTopics } from '@/engine/resolution';
import type { TopicMatch } from '@/engine/types';

const m = (topic: string, score: number): TopicMatch => ({ topic, score, similarity: 0.3, via: '' });
const T = DEFAULT_THRESHOLD + 0.4; // any strictness: the rules are relative to it
const wl = { whitelist: true, threshold: T };

describe('whitelist / blacklist resolution', () => {
  it('whitelist mode: shows only what matches a "show me" topic', () => {
    expect(resolveTopics(m('a', T + 0.5), null, wl)).toEqual({ allowed: true, reason: 'match' });
    expect(resolveTopics(m('a', T), null, wl)).toEqual({ allowed: true, reason: 'match' });
    expect(resolveTopics(m('a', T - 0.01), null, wl)).toEqual({ allowed: false, reason: 'no-match' });
    expect(resolveTopics(null, null, wl)).toEqual({ allowed: false, reason: 'no-match' });
  });

  it('whitelist mode: the better match wins and a "never show" topic wins exact ties', () => {
    expect(resolveTopics(m('a', T + 1), m('b', T + 1), wl)).toEqual({ allowed: false, reason: 'blocked-topic' });
    expect(resolveTopics(m('a', T + 1), m('b', T + 2), wl)).toEqual({ allowed: false, reason: 'blocked-topic' });
    expect(resolveTopics(m('a', T + 1), m('b', T + 0.99), wl)).toEqual({ allowed: true, reason: 'match' });
  });

  it('whitelist mode: a "never show" match below the show-me match does not veto it, even above the threshold', () => {
    expect(resolveTopics(m('a', T + 3), m('b', T + 0.5), wl)).toEqual({ allowed: true, reason: 'match' });
  });

  it('whitelist mode: names the never-show topic only when it is what decided', () => {
    expect(resolveTopics(m('a', T - 2), m('b', T + 2), wl)).toEqual({ allowed: false, reason: 'blocked-topic' });
    expect(resolveTopics(m('a', T - 2), m('b', T - 1), wl)).toEqual({ allowed: false, reason: 'no-match' });
    expect(resolveTopics(m('a', T - 0.5), m('b', T - 0.2), wl)).toEqual({ allowed: false, reason: 'no-match' });
  });

  it('blocklist-only mode: hides exactly the matches', () => {
    const bl = { whitelist: false, threshold: DEFAULT_THRESHOLD };
    expect(resolveTopics(null, m('b', DEFAULT_THRESHOLD), bl)).toEqual({ allowed: false, reason: 'blocked-topic' });
    expect(resolveTopics(null, m('b', DEFAULT_THRESHOLD - 0.01), bl)).toEqual({ allowed: true, reason: 'not-blocked' });
    expect(resolveTopics(null, null, bl)).toEqual({ allowed: true, reason: 'not-blocked' });
  });

  it('blocklist-only mode: a stricter slider hides more, as in whitelist mode', () => {
    expect(blockOnlyThreshold(DEFAULT_THRESHOLD)).toBe(DEFAULT_THRESHOLD);
    expect(blockOnlyThreshold(DEFAULT_THRESHOLD + 1)).toBeCloseTo(DEFAULT_THRESHOLD - 1);
    const borderline = m('b', DEFAULT_THRESHOLD - 0.5);
    expect(resolveTopics(null, borderline, { whitelist: false, threshold: DEFAULT_THRESHOLD }).allowed).toBe(true);
    expect(resolveTopics(null, borderline, { whitelist: false, threshold: DEFAULT_THRESHOLD + 1 }).allowed).toBe(false);
  });

  it('each list is measured against the bar resolution actually uses', () => {
    expect(relevanceBar('allow', wl)).toBe(T);
    expect(relevanceBar('block', wl)).toBe(T);
    expect(relevanceBar('block', { whitelist: false, threshold: T })).toBe(blockOnlyThreshold(T));
    // isShown is the same decision on bare scores
    expect(isShown(T, T - 0.1, wl)).toBe(true);
    expect(isShown(T, T, wl)).toBe(false);
    expect(isShown(-Infinity, blockOnlyThreshold(T) - 0.01, { whitelist: false, threshold: T })).toBe(true);
  });
});
