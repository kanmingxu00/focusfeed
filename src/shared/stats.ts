export interface DayStats {
  allowed: number;
  blocked: number;
}

export interface Stats {
  allowed: number;
  blocked: number;
  since: number;
  /** Per local day, keyed "YYYY-MM-DD", for the last 30 days. */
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

/**
 * The last 30 days, today included. Told by their dates: days on which nothing was counted have no entry,
 * so keeping the last 30 entries would keep far older days.
 */
function recentDays(days: Stats['days'], today: Date): Stats['days'] {
  const oldest = dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - KEEP_DAYS + 1));
  return Object.fromEntries(Object.entries(days).filter(([day]) => day >= oldest));
}

export function addToStats(stats: Stats, delta: DayStats, date = new Date()): Stats {
  const key = dayKey(date);
  const today = stats.days[key] ?? { allowed: 0, blocked: 0 };
  const days = {
    ...stats.days,
    [key]: { allowed: today.allowed + delta.allowed, blocked: today.blocked + delta.blocked },
  };
  return {
    ...stats,
    allowed: stats.allowed + delta.allowed,
    blocked: stats.blocked + delta.blocked,
    days: recentDays(days, date),
  };
}

async function storedStats(): Promise<Partial<Stats>> {
  const stored = await chrome.storage.local.get(KEY);
  return (stored[KEY] as Partial<Stats> | undefined) ?? {};
}

export async function loadStats(): Promise<Stats> {
  const stored = await storedStats();
  return { ...emptyStats(), ...stored, days: recentDays(stored.days ?? {}, new Date()) };
}

export async function saveStats(stats: Stats): Promise<void> {
  await chrome.storage.local.set({ [KEY]: stats });
}

/** Deletes days that are past their time from storage, where they would otherwise stay until something is counted again. */
export async function deleteOldDays(): Promise<void> {
  const stored = await storedStats();
  const stats = await loadStats();
  if (Object.keys(stored.days ?? {}).length > Object.keys(stats.days).length) await saveStats(stats);
}

export const STATS_KEY = KEY;
