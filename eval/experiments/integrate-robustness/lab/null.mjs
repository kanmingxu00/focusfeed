// Label-free null cohort: knowledge-base topic names used as if a user had typed them, scored against videos
// they were not collected for. No labels anywhere in this file.
import { E, dot } from '../../../lib/embed.mjs';
import { KB, data } from './kit.mjs';

export function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** n knowledge-base topic names, seeded. */
export function nullPhrases(n = 200, seed = 7) {
  const r = rng(seed);
  const idx = KB.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return idx.slice(0, n).map((i) => KB[i].name);
}
export const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)))];
export const sortNum = (xs) => Float64Array.from(xs).sort();
export const nullCtx = (tier, phrasesList) => ({ videos: data.videos, phrases: phrasesList, tier, channels: data.channels, kb: KB });
