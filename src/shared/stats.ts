export interface DayStats {
  allowed: number;
  blocked: number;
}

export interface Stats {
  allowed: number;
  blocked: number;
  since: number;
  /** Per local day, keyed "YYYY-MM-DD". Only the most recent days are kept. */
  days: Record<string, DayStats>;
}

const KEY = 'stats';
const KEEP_DAYS = 30;

export function emptyStats(now = Date.now()): Stats {
  return { allowed: 0, blocked: 0, since: now, days: {} };
}

export function dayKey(date = new Date()): string {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

export function addToStats(stats: Stats, delta: DayStats, date = new Date()): Stats {
  const key = dayKey(date);
  const today = stats.days[key] ?? { allowed: 0, blocked: 0 };
  const days = {
    ...stats.days,
    [key]: { allowed: today.allowed + delta.allowed, blocked: today.blocked + delta.blocked },
  };
  const kept = Object.keys(days).sort().slice(-KEEP_DAYS);
  return {
    ...stats,
    allowed: stats.allowed + delta.allowed,
    blocked: stats.blocked + delta.blocked,
    days: Object.fromEntries(kept.map((k) => [k, days[k]!])),
  };
}

export async function loadStats(): Promise<Stats> {
  const stored = await chrome.storage.local.get(KEY);
  const raw = stored[KEY] as Partial<Stats> | undefined;
  return { ...emptyStats(), ...(raw ?? {}), days: raw?.days ?? {} };
}

export async function saveStats(stats: Stats): Promise<void> {
  await chrome.storage.local.set({ [KEY]: stats });
}

export const STATS_KEY = KEY;
