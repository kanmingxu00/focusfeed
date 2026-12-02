/**
 * Verifier: shared helpers (own implementation of the rule and of the steadier evaluator).
 * Reads ev.json, an evidence cache built from the corpus by `node eval/experiments/fusion/verify/build.mjs`. It is not in
 * the repository (it quotes YouTube descriptions verbatim), so build it first.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { averagePrecision, evaluateScorer, prf } from '../../../lib/metrics.mjs';
import { evaluateTier, loadSplit } from '../../../lib/run.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const data = loadSplit('dev');
export const EV = JSON.parse(readFileSync(join(HERE, 'ev.json'), 'utf8'));
const pIndex = new Map(EV.phrases.map((p, i) => [p, i]));
export const evalPhrases = EV.evalPhrases;
export const EXTRAS = ['comments', 'channel', 'transcript', 'transcript300', 'transcript900'];
export const TIER_EXTRAS = { card: [], watch: [], 'watch+comments': ['comments'], 'watch+channel': ['channel'], 'watch+transcript': ['transcript', 'transcript300', 'transcript900'], 'watch+all': EXTRAS };

/** { field: number[] } for a video × phrase at a tier (card: title only). */
export function evidence(video, phrase, tier) {
  const j = pIndex.get(phrase);
  const p = EV.videos[video.videoId];
  const out = {};
  for (const [field, texts] of Object.entries(p)) {
    if (tier === 'card' && field !== 'title') continue;
    if (EXTRAS.includes(field) && !TIER_EXTRAS[tier].includes(field)) continue;
    out[field] = texts.map((t) => EV.scores[t][j]);
  }
  return out;
}
export const texts = (video) => EV.videos[video.videoId];

export const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
export const sdOf = (xs) => { const m = avg(xs); return Math.sqrt(avg(xs.map((x) => (x - m) ** 2))); };
const topk = (xs, k) => [...xs].sort((a, b) => b - a).slice(0, k);
export const AGG = { first: (xs) => xs[0], max: (xs) => Math.max(...xs), mean: avg, top2: (xs) => avg(topk(xs, 2)), top3: (xs) => avg(topk(xs, 3)) };
export const agg = (name, xs) => { const [a, lim] = name.split('@'); return AGG[a](lim ? xs.slice(0, +lim) : xs); };

/** The report's constants, typed in from its text. */
export const TITLE = { mean: -2.10, sd: 1.78 };
export const REPORTED = {
  sources: { desc: 'max', tags: 'first', chapters: 'first', hashtags: 'first', comments: 'top3', channel: 'top3', transcript: 'top2' },
  nulls: { desc: [-1.02, 1.62], tags: [-1.84, 1.86], chapters: [-1.84, 1.83], hashtags: [-1.33, 1.88], comments: [0.14, 1.08], channel: [-0.26, 1.35], transcript: [-1.32, 1.46] },
  K: 3,
};

/**
 * Title-anchored votes, written from the report's six steps.
 * cfg: { sources: {field: agg}, nulls: {field: [mu, sd]} | null (raw), K, weights?, twoSided?, cap? }
 */
export function fuse(ev, cfg) {
  const t = ev.title[0];
  const votes = [];
  for (const [field, a] of Object.entries(cfg.sources)) {
    const xs = ev[field];
    if (!xs?.length) continue;
    const raw = agg(a, xs);
    const n = cfg.nulls?.[field];
    const T0 = cfg.title ?? TITLE;
    const s = n ? T0.mean + ((raw - n[0]) * T0.sd) / n[1] : raw;
    votes.push({ field, raw, s, gap: cfg.twoSided ? s - t : Math.max(0, s - t) });
  }
  votes.sort((a, b) => b.gap - a.gap);
  const w = cfg.weights ?? Array(cfg.K).fill(1 / cfg.K);
  let bonus = 0;
  const used = [];
  w.forEach((wi, i) => { if (votes[i] && (cfg.twoSided || votes[i].gap > 0)) { bonus += wi * votes[i].gap; used.push({ ...votes[i], bonus: wi * votes[i].gap }); } });
  if (cfg.cap != null) bonus = Math.min(cfg.cap, bonus);
  return { score: t + bonus, title: t, votes: used, all: votes };
}

export const scorer = (cfg, tier) => (video, phrase) => fuse(evidence(video, phrase, tier), cfg).score;
export const baselineScore = (tier) => (video, phrase) => { const ev = evidence(video, phrase, tier); return Math.max(ev.title[0], ...(ev.comp ?? [])); };

// ───────────── evaluation ─────────────
export function tasksFor(score, { videos = data.videos, topics = data.topics, phrasings = [0, 1, 2] } = {}) {
  const tasks = [];
  for (const topic of topics) {
    const usable = videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const i of phrasings) { const phrase = topic.phrasings[i]; tasks.push({ topic: topic.key, phrase, videos: usable, labels, scores: usable.map((v) => score(v, phrase)) }); }
  }
  return tasks;
}
function taus(tasks) {
  const all = tasks.flatMap((t) => t.scores).filter(Number.isFinite).sort((a, b) => a - b);
  const out = new Set();
  for (let q = 0.5; q <= 0.999; q += 0.0025) out.add(all[Math.min(all.length - 1, Math.floor(q * all.length))]);
  return [...out];
}
let MASKS = null;
function masks(n) { if (MASKS?.n === n) return MASKS.list; const list = []; for (let m = 0; m < 1 << n; m++) { let c = 0; for (let i = 0; i < n; i++) c += (m >> i) & 1; if (c === n >> 1 && (m & 1)) list.push(m); } MASKS = { n, list }; return list; }

/** mAP, macroF1 at the best global threshold, and cvAll = the harness's cvMacroF1 averaged over every halving of the topics. */
export function summarize(tasks) {
  const T = taus(tasks);
  const keys = [...new Set(tasks.map((t) => t.topic))];
  const topicF1 = keys.map((k) => { const rows = tasks.filter((t) => t.topic === k).map((t) => T.map((tau) => prf(t.scores, t.labels, tau).f1)); return T.map((_, j) => avg(rows.map((r) => r[j]))); });
  const best = (rows) => { let bj = 0, bv = -1; T.forEach((_, j) => { const v = avg(rows.map((r) => r[j])); if (v > bv) { bv = v; bj = j; } }); return bj; };
  const gj = best(topicF1);
  let cv = 0, n = 0;
  for (const m of masks(keys.length)) {
    const A = topicF1.filter((_, i) => (m >> i) & 1), B = topicF1.filter((_, i) => !((m >> i) & 1));
    cv += (avg(B.map((r) => r[best(A)])) + avg(A.map((r) => r[best(B)]))) / 2; n++;
  }
  const aps = tasks.map((t) => averagePrecision(t.scores, t.labels));
  return { mAP: avg(aps), macroF1: avg(topicF1.map((r) => r[gj])), tau: T[gj], cvAll: cv / n, perTopic: Object.fromEntries(keys.map((k, i) => [k, { ap: avg(aps.filter((_, j) => tasks[j].topic === k)), f1: topicF1[i][gj] }])) };
}
export const f1At = (tasks, tau) => avg(tasks.map((t) => prf(t.scores, t.labels, tau).f1));

/** Official harness numbers for a (video, phrase) → score function. */
export async function official(score, { phrasings = [0, 1, 2] } = {}) {
  const s = evaluateScorer(score, { videos: data.videos, topics: data.topics, phrasings });
  return s;
}
export async function officialTier(score) {
  const r = await evaluateTier(async () => score, 'card', data); // tier is unused: the score function already carries its tier
  const half = (h) => { const rows = r.personas.perPersona.filter((p) => p.half === h); return { acc: avg(rows.map((p) => p.accuracy)), shown: avg(rows.map((p) => p.wronglyShown)), hidden: avg(rows.filter((p) => p.shouldShow > 0).map((p) => p.wronglyHidden)) }; };
  const phr = (i) => { const rows = r.personas.perPersona.filter((p) => p.phrasing === i); return avg(rows.map((p) => p.accuracy)); };
  return { ...r.scorer, persona: r.personas, halfA: half('A'), halfB: half('B'), byPhrasing: [0, 1, 2].map(phr) };
}
export const p1 = (x) => (x * 100).toFixed(1).padStart(5);

/** Null statistics (mean, sd) of each source aggregate over video × cohort-topic pairs. Label-free. */
export function nullStats(sources, cohort, videos = data.videos, tier = 'watch+all') {
  const out = {};
  const collect = (f, a) => { const xs = []; for (const v of videos) for (const p of cohort) { const ev = evidence(v, p, tier); if (ev[f]?.length) xs.push(agg(a, ev[f])); } return xs; };
  for (const [f, a] of Object.entries(sources)) { const xs = collect(f, a); out[f] = [avg(xs), sdOf(xs)]; }
  const t = collect('title', 'first'); out.title = [avg(t), sdOf(t)];
  return out;
}

export function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
