/**
 * Verifier's independent re-implementation of "online neighbour smoothing" (written from the report's spec,
 * not copied from best.mjs), working on precomputed base-score matrices so that many variants are cheap.
 * Labels are only read by the measuring code (harness metrics) and by explicitly label-shaped feed scenarios.
 */
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { loadSplit, evaluateTier } from '../../../lib/run.mjs';
import { evaluateScorer, prf } from '../../../lib/metrics.mjs';

export const data = loadSplit('dev');
export const { videos, topics, channels } = data;
export const phrases = [...new Set(topics.flatMap((t) => t.phrasings))];
export const vIdx = new Map(videos.map((v, i) => [v.videoId, i]));
export const pIdx = new Map(phrases.map((p, i) => [p, i]));
export const topicOfPhrase = new Map(topics.flatMap((t) => t.phrasings.map((p) => [p, t.key])));
const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
export const cardText = (v) => { const f = fieldsFor(v, 'card', channels); return f.channel ? `${clean(f.title)} — ${clean(f.channel)}` : clean(f.title); };

export const base = {}; // tier -> [video][phrase]
export let SIM = null; // [video][video] cosine of card texts
export async function setup() {
  for (const tier of ['card', 'watch']) {
    const s = await makeBaselineScorer({ videos, phrases, tier, channels });
    base[tier] = videos.map((v) => phrases.map((p) => s(v, p)));
  }
  await embedAll(videos.map(cardText)); // all already cached by the baseline run
  const vec = videos.map((v) => E(cardText(v)));
  SIM = vec.map((a) => vec.map((b) => dot(a, b)));
}

/**
 * Smoothed score matrix.
 *   mem(i, j, p)  may video j be in the memory when video i is scored for phrase index p? (i !== j is enforced here)
 *   perPhrase     set when mem depends on p
 *   fade          multiply alpha by |N|/k (the report's rule); false = plain alpha whenever at least one neighbour
 *   dir           'both' | 'down' | 'up'
 *   memTier       tier of the remembered neighbours' scores ('card' in the report, also for watch pages)
 *   weight        'mean' | 'sim' (similarity-weighted mean)
 */
export function smooth({ tier, mem = () => true, perPhrase = false, k = 5, minSim = 0.5, alpha = 0.5, fade = true, dir = 'both', memTier = 'card', weight = 'mean', memScores = null, memSim = null }) {
  const own = base[tier], nb = memScores ?? base[memTier], sim = memSim ?? SIM;
  const nMem = nb.length;
  const out = own.map((row) => row.slice());
  const stats = { withNeighbour: 0, total: 0 };
  for (let i = 0; i < own.length; i++) {
    let cached = null;
    for (let p = 0; p < phrases.length; p++) {
      if (!cached || perPhrase) {
        const c = [];
        for (let j = 0; j < nMem; j++) if ((memSim || j !== i) && sim[i][j] >= minSim && mem(i, j, p)) c.push(j);
        c.sort((a, b) => sim[i][b] - sim[i][a]);
        cached = c.slice(0, k);
        if (p === 0) { stats.total++; if (cached.length) stats.withNeighbour++; }
      }
      if (!cached.length) continue;
      let m;
      if (weight === 'sim') { let w = 0, s = 0; for (const j of cached) { w += sim[i][j]; s += sim[i][j] * nb[j][p]; } m = s / w; }
      else m = cached.reduce((a, j) => a + nb[j][p], 0) / cached.length;
      const s = own[i][p];
      let adj = s + alpha * (fade ? cached.length / k : 1) * (m - s);
      if (dir === 'down') adj = Math.min(s, adj);
      if (dir === 'up') adj = Math.max(s, adj);
      out[i][p] = adj;
    }
  }
  out.stats = stats;
  return out;
}

export const fromMatrix = (M) => (video, phrase) => M[vIdx.get(video.videoId)][pIdx.get(phrase)];

/** Topic-membership tasks exactly as the harness builds them. */
export function tasksOf(M, { subset = videos, phrasings = [0, 1, 2] } = {}) {
  const score = fromMatrix(M);
  const out = [];
  for (const topic of topics) {
    const usable = subset.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const i of phrasings) { const phrase = topic.phrasings[i]; out.push({ topic: topic.key, phrase, usable, labels, scores: usable.map((v) => score(v, phrase)) }); }
  }
  return out;
}
export const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
export const sd = (xs) => { const m = mean(xs); return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, xs.length - 1)); };
export function f1At(M, tau, opts) { const t = tasksOf(M, opts); return { f1: mean(t.map((x) => prf(x.scores, x.labels, tau).f1)), p: mean(t.map((x) => prf(x.scores, x.labels, tau).precision)), r: mean(t.map((x) => prf(x.scores, x.labels, tau).recall)), tasks: t }; }
export function scorerMetrics(M, { subset = videos, phrasings = [0, 1, 2] } = {}) { return evaluateScorer(fromMatrix(M), { videos: subset, topics, phrasings }); }
export async function personaMetrics(M, tier) { const r = await evaluateTier(async () => fromMatrix(M), tier, data); return r.personas; }

export function rng(seed) { let s = (seed * 2654435761) >>> 0; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
export function shuffledIdx(n, seed) { const r = rng(seed + 1); const a = [...Array(n).keys()]; for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
export const f = (x, w = 5) => (x * 100).toFixed(1).padStart(w);
export const sg = (x, w = 5) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}`.padStart(w);
