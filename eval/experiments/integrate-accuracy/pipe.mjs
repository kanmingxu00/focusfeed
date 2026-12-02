// Shared lab helper: evaluate the whole pipeline (all tiers) for a structure and a parameter set.
import { buildParts, combine, resolve } from './core.mjs';
import { ctxFor, devData, f1, memoize, personasAt, summarize, tasksOf, prf, meanOf } from './evalkit.mjs';

export const TIERS = ['card', 'card+channel', 'watch', 'watch+transcript', 'watch+all'];
// Starting point of the exploration (labs 7–9). The final constants live in final.mjs (PARAMS) and cmp.mjs (FINAL_P).
export const BASE_P = {
  tau: 3.5, margin: 0, handicap: 0.3,
  channel: { on: true, weight: 0.5, topK: 3, offset: 0.5, below: 1.5, above: 0, onWatch: false },
  transcript: { on: true, beta: 0.5, neutral: 3.4, cap: Infinity, below: 0.5, above: 0.5 },
  comments: { on: false, floor: 3.9, below: 1, top: 3, min: 3 },
};
export const merge = (a, b) => { const out = { ...a }; for (const [k, v] of Object.entries(b ?? {})) out[k] = v && typeof v === 'object' && !Array.isArray(v) ? merge(a[k] ?? {}, v) : v; return out; };

const partsCache = new Map();
export async function partsFor(tier, structure = {}, data = devData(), kb = data.kb, tag = '') {
  const key = `${tier}|${JSON.stringify(structure, (k, v) => (k === 'lexicon' && v ? `lex${v.length}` : v))}|${tag}|${data.split}`;
  if (!partsCache.has(key)) partsCache.set(key, await buildParts(ctxFor(tier, data, kb), structure));
  return partsCache.get(key);
}
export const scorerOf = (parts, P) => memoize((v, p) => combine(parts(v, p), P).score);

/** Fixed-parameter metrics for one tier. `full` adds the split-averaged cvMacroF1 (slow). */
export async function evalTier(tier, structure, P, { full = false, data = devData(), kb = data.kb, tag = '' } = {}) {
  const parts = await partsFor(tier, structure, data, kb, tag);
  const score = scorerOf(parts, P);
  const tasks = tasksOf(score, data);
  const keys = [...new Set(tasks.map((t) => t.topic))];
  const fixedF1 = meanOf(keys.map((k) => meanOf(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, P.tau).f1))));
  const per = personasAt(score, resolve, { tau: P.tau, margin: P.margin }, data);
  const out = { tier, fixedF1, persona: per, score, tasks };
  if (full) Object.assign(out, summarize(tasks, P.tau));
  return out;
}
export async function evalAll(structure, P, opts = {}) {
  const out = {};
  for (const tier of opts.tiers ?? TIERS) out[tier] = await evalTier(tier, structure, P, opts);
  return out;
}
/** compact: F1@tau acc errs per tier */
export function compact(name, r, tiers = TIERS) {
  return name.padEnd(34) + tiers.map((t) => `${f1(r[t].fixedF1)} ${f1(r[t].persona.accuracy)} ${String(r[t].persona.errors).padStart(3)}`).join(' | ');
}
export const compactHeader = (tiers = TIERS) => ''.padEnd(34) + tiers.map((t) => t.padEnd(15)).join(' | ') + '\n' + ''.padEnd(34) + tiers.map(() => '  F1@τ   acc err').join(' | ');
export function sumErrors(r, tiers = TIERS) { return tiers.reduce((a, t) => a + r[t].persona.errors, 0); }
