/**
 * Track "adaptive": can the classifier improve itself from the unlabeled videos it has already seen?
 *
 * RECOMMENDED (and implemented here): online neighbour smoothing.
 *   The extension keeps the cards it has scored recently (their embedding and their per-topic score — both already
 *   computed). A new video's score is pulled toward the mean score of the cards most similar to it:
 *
 *       N        = the k = 5 most similar remembered cards with cosine ≥ 0.5 (never the video itself)
 *       adjusted = s + 0.5 · (|N| / 5) · (mean of N's own un-smoothed scores − s)
 *
 *   No neighbours → no change, so a cold start is exactly today's behaviour. Nothing is calibrated on the feed and
 *   the topic anchors never move, so there is no drift loop and the score scale (the strictness slider) is untouched.
 *
 * NOT recommended (measured in exp1–exp9, see NOTES.md): per-topic score statistics from the feed (the gain is an
 * artefact of every topic being equally common in the benchmark; it halves recall for a topic that dominates the
 * feed), and adding confident matches as extra anchors (better ranking, but it shifts the score scale).
 *
 * Run from the project root:   node eval/experiments/adaptive/best.mjs            (report table + split-half check)
 *                              node eval/experiments/adaptive/best.mjs --quick    (report table only)
 */
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { E, dot, embedAll } from '../../lib/embed.mjs';
import { printPerTopic, report } from '../../lib/run.mjs';

/** Defaults, each with its reason (sensitivity: exp10-knn.mjs — every value tried was ≥ baseline in every feed). */
export const params = {
  k: 5, // neighbours averaged: enough to average out one odd title, few enough to stay local (3 and 10 also work)
  minSim: 0.5, // "about the same thing": only 1.2% of card pairs in dev reach it (median pair 0.09, 99th percentile 0.53)
  alpha: 0.5, // the video's own evidence never counts for less than half
};

const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
const cardText = (video, channels) => { const f = fieldsFor(video, 'card', channels); return f.channel ? `${clean(f.title)} — ${clean(f.channel)}` : clean(f.title); };

/**
 * Wraps ANY base scorer factory with neighbour smoothing.
 *   makeBase   a harness makeScorer (default: the shipping baseline)
 *   observed   the unlabeled videos the user has already seen; null = the videos being scored themselves, minus
 *              the one being scored (the "transductive" online setting: a feed is scored while it is being seen)
 * Observed videos are always remembered as feed cards (title — channel) with their card-tier score, because that
 * is what the extension has for almost everything it sees — also when the video being scored is on a watch page.
 */
export function withNeighbourSmoothing(makeBase = makeBaselineScorer, { observed = null, k = params.k, minSim = params.minSim, alpha = params.alpha } = {}) {
  return async function makeScorer(context) {
    const { videos, tier, channels } = context;
    const memory = observed ?? videos;
    const base = await makeBase(context);
    const cardScore = tier === 'card' && memory === videos ? base : await makeBase({ ...context, videos: memory, tier: 'card' });
    await embedAll([...videos, ...memory].map((v) => cardText(v, channels)));
    const remembered = memory.map((v) => ({ video: v, vector: E(cardText(v, channels)), scores: new Map() }));
    const rememberedScore = (m, phrase) => { if (!m.scores.has(phrase)) m.scores.set(phrase, cardScore(m.video, phrase)); return m.scores.get(phrase); };

    const neighbourCache = new Map();
    const neighbours = (video) => {
      if (!neighbourCache.has(video.videoId)) {
        const vector = E(cardText(video, channels));
        neighbourCache.set(video.videoId, remembered
          .filter((m) => m.video.videoId !== video.videoId)
          .map((m) => ({ m, sim: dot(vector, m.vector) }))
          .filter((x) => x.sim >= minSim)
          .sort((a, b) => b.sim - a.sim)
          .slice(0, k));
      }
      return neighbourCache.get(video.videoId);
    };

    const detail = (video, phrase) => {
      const own = base(video, phrase);
      const near = neighbours(video);
      if (near.length === 0) return { score: own, own, neighbours: 0, label: `${phrase}: ${own.toFixed(2)}` };
      const neighbourMean = near.reduce((a, x) => a + rememberedScore(x.m, phrase), 0) / near.length;
      const score = own + alpha * (near.length / k) * (neighbourMean - own);
      return { score, own, neighbours: near.length, neighbourMean, nearest: near[0].m.video.title,
        label: `${phrase}: ${score.toFixed(2)} (own ${own.toFixed(2)}; ${near.length} similar earlier videos average ${neighbourMean.toFixed(2)}, e.g. "${near[0].m.video.title}")` };
    };
    const scorer = (video, phrase) => detail(video, phrase).score;
    scorer.detail = detail; // for the debug label
    return scorer;
  };
}

/** The recommended scorer, online and transductive: the feed being scored is also the memory (each video minus itself). */
export const makeScorer = withNeighbourSmoothing(makeBaselineScorer);

/** The same with an explicit memory of earlier videos (used by the split-half protocol). */
export const makeOnlineScorer = (observed, options = {}) => withNeighbourSmoothing(makeBaselineScorer, { observed, ...options });

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  await report('baseline (static, for reference)', makeBaselineScorer, { tiers: ['card', 'watch'] });
  const results = await report('online neighbour smoothing (transductive: memory = the same feed, minus the video itself)', makeScorer, { tiers: ['card', 'watch'] });
  for (const r of results) printPerTopic(r);
  if (!process.argv.includes('--quick')) {
    // The honest protocol: remember one random half of the videos (labels never used), score the other half.
    const { fixedThreshold } = await import('./fixed.mjs');
    const { natural, unevenFeed } = await import('./scenarios.mjs');
    const variants = [{ name: 'baseline (static)', build: () => makeBaselineScorer }, { name: 'online neighbour smoothing', build: (feed) => makeOnlineScorer(feed) }];
    for (const [name, scenario] of Object.entries({ natural, unevenFeed })) await fixedThreshold(variants, { scenario, title: `online neighbour smoothing, split-half, feed "${name}"` });
  }
}
