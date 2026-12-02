/**
 * Comments track — the only use of top comments that survived testing: a rescue-only tie-breaker.
 *
 *   S_watch = today's watch score (eval/lib/baseline.mjs, unchanged)
 *   C       = mean of the 3 highest per-comment scores among the first 12 top comments, each comment scored
 *             against the topic exactly like a title (same anchors, same calibration); needs ≥ 3 comments
 *   S       = max(S_watch, min(C, S_watch + CAP))   if S_watch ≥ WATCH_MIN and C ≥ FLOOR
 *           = S_watch                               otherwise (also: comments off, fewer than 3 comments)
 *
 * Thresholding S at the user's strictness τ gives exactly the same decisions as the lazy product rule
 *   "only when WATCH_MIN ≤ S_watch < τ: fetch the comments, and count the topic as matched iff C ≥ max(τ, FLOOR)",
 * so the request and the 12 embeddings are spent on close calls only, and never when τ ≤ WATCH_MIN.
 * Comments never lower a score: averaging them in and letting them veto were both tested and lose (NOTES.md).
 *
 * Constants, on the shipping score scale (the strictness slider runs 0 … 3.5):
 *   TAKE = 12        comments embedded; with the watch score's 2 texts this is the "about a dozen" budget.
 *                    5 → no effect, 8 → under half the gain, 20 → more rescues but a worse fix:break ratio.
 *   TOP = 3          one enthusiastic comment is not evidence (max is noisier), and the mean of all comments
 *                    drowns in reactions ("this is better than some movies").
 *   FLOOR = 3.5      cleared by 59% of on-topic video × topic pairs and by 0.4% of unrelated ones on the
 *                    development set (99th percentile of unrelated pairs: 3.1).
 *                    THE SENSITIVE CONSTANT: 3.0 lets sibling topics through, 4.0 removes almost every rescue.
 *   WATCH_MIN = 2.0  the page itself must already look related. With a watch score of 1.5–2.0 only one video
 *                    in ten belongs to the topic (fewer further down), and rescues there went 1 right, 3 wrong.
 *   CAP = 1.5        = slider maximum − WATCH_MIN, the widest gap a rescue can ever have to bridge. It changes
 *                    no topic decision; it only stops comment evidence from outranking a strong watch score of
 *                    another topic when the whitelist and the blacklist are compared.
 *
 * Run: node eval/experiments/comments/best.mjs
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeBaselineScorer, resolve } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { printPerTopic, report } from '../../lib/run.mjs';

export const TAKE = 12, TOP = 3, MIN_COMMENTS = 3, FLOOR = 3.5, WATCH_MIN = 2.0, CAP = 1.5;
export { resolve }; // whitelist/blacklist resolution is unchanged; the fused score feeds both lists

const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();

/** Should the product spend the comment request for this topic? (τ = the strictness threshold in force) */
export const needsComments = (watchScore, tau) => watchScore >= WATCH_MIN && watchScore < tau;

/** Fuses the watch score with comment evidence (null = no usable comments). Never lowers the watch score. */
export function fuse(watchScore, commentEvidence) {
  if (commentEvidence === null || commentEvidence < FLOOR || watchScore < WATCH_MIN) return watchScore;
  return Math.max(watchScore, Math.min(commentEvidence, watchScore + CAP));
}

export async function makeScorer({ videos, phrases, tier, channels }) {
  const watch = await makeBaselineScorer({ videos, phrases, tier, channels });
  // First TAKE comments in YouTube's "top comments" order; tiers without comments yield none → plain watch score.
  const commentsOf = new Map(videos.map((v) => [v.videoId, (fieldsFor(v, tier, channels).comments ?? []).map((c) => clean(c.text)).filter(Boolean).slice(0, TAKE)]));
  // A comment is scored like a channel-less title, by the shipping scorer itself: same anchors, same calibration.
  const asCard = (text) => ({ videoId: `comment:${text}`, title: text, channel: '' });
  const commentScore = await makeBaselineScorer({ videos: [...new Set([...commentsOf.values()].flat())].map(asCard), phrases, tier: 'card', channels: {} });

  const evidence = (video, phrase) => {
    const comments = commentsOf.get(video.videoId);
    if (comments.length < MIN_COMMENTS) return null;
    const ranked = comments.map((text) => ({ text, score: commentScore(asCard(text), phrase) })).sort((a, b) => b.score - a.score).slice(0, TOP);
    return { score: ranked.reduce((a, r) => a + r.score, 0) / ranked.length, via: ranked[0].text };
  };
  const score = (video, phrase) => fuse(watch(video, phrase), evidence(video, phrase)?.score ?? null);
  /** Debug label material, e.g. `matched cooking via comment "<the best-matching comment>"`. */
  score.explain = (video, phrase) => {
    const w = watch(video, phrase), e = evidence(video, phrase), s = fuse(w, e?.score ?? null);
    return { watch: w, comments: e?.score ?? null, score: s, rescuedByComments: s > w, via: s > w ? e.via : null };
  };
  return score;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const base = await report('baseline (shipping today)', makeBaselineScorer, { tiers: ['watch', 'watch+comments'] });
  const results = await report(`comments as a rescue-only tie-breaker (top ${TOP} of first ${TAKE}; watch ≥ ${WATCH_MIN}, comments ≥ ${FLOOR})`, makeScorer, { tiers: ['watch', 'watch+comments'] });
  printPerTopic(base[0]);
  printPerTopic(results[1]);
}
