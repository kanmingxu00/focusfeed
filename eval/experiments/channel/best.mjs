/**
 * Channel track — recommended scorer: "channel lift".
 *
 *   b = the shipping title score for this video and topic (eval/lib/baseline.mjs, a z-score)
 *   u_i = the same shipping score applied to the TITLE of each of the channel's most recent uploads
 *         (up to CHANNEL.uploads of them, the video itself excluded)
 *   c = mean of the CHANNEL.topK largest u_i            (the channel profile: "does this creator cover the topic?")
 *   s = max(b, b + CHANNEL.weight · (c − b))            (the lift: the channel can raise a score, never lower it)
 *
 * With weight 0.5 this is max(b, (b + c) / 2): a strongly on-topic channel moves an ambiguous title half-way
 * towards the channel's own score. It is a prior, not proof: at a threshold near 3 a title with b = 0 needs a
 * channel at c ≥ 6, which only the most single-minded channels reach. Scores stay in the baseline's z-units, and a
 * card whose channel has not been fetched simply keeps s = b, so one global threshold still applies to everything.
 *
 * Tiers without channelRecent (card, watch) fall through to the baseline unchanged.
 *
 * Run from the project root:  node eval/experiments/channel/best.mjs
 */
import { resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { printPerTopic, report } from '../../lib/run.mjs';

/**
 * uploads  15   everything the RSS feed returns. Gains grow steadily with n (n=5 gives about half of n=15).
 * topK      3   one matching upload can be a fluke (it is the max of 15 noisy scores); three make it a recurring
 *               theme. Results are flat for k = 1…5; the mean over ALL uploads does not work (mixed channels).
 * weight  0.5   equal say for the title and the creator. Flat between 0.3 and 0.7; 1.0 ("channel as proof") is worse.
 * useSelf false when true, the video's own feed description (channelSelf) is scored as a second text, as the
 *               watch page does with its description. Free once the feed is fetched, but adds nothing measurable
 *               on top of the lift, so it is off by default.
 */
export const CHANNEL = { uploads: 15, topK: 3, weight: 0.5, useSelf: false };

const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();

/** The channel profile: mean of the k best per-upload scores (fewer than k uploads → mean of what there is). */
export function channelProfile(uploadScores, k = CHANNEL.topK) {
  if (!uploadScores.length) return null;
  const best = [...uploadScores].sort((a, b) => b - a).slice(0, k);
  return best.reduce((a, b) => a + b, 0) / best.length;
}

/** The lift: s = max(b, b + weight·(c − b)). No profile → b. */
export function lift(b, c, weight = CHANNEL.weight) {
  return c === null || c === undefined ? b : Math.max(b, b + weight * (c - b));
}

/**
 * Builds { score, explain }. `explain(video, phrase)` returns the pieces a debug label needs:
 *   { score, title, channel, lifted, via: [the upload titles behind the channel profile] }
 */
export async function makeChannelModel({ videos, phrases, tier, channels }, options = {}) {
  const cfg = { ...CHANNEL, ...options };
  const fields = new Map(videos.map((v) => [v.videoId, fieldsFor(v, tier, channels)]));
  const base = await makeBaselineScorer({ videos, phrases, tier, channels });

  // Score arbitrary texts with the shipping scorer by wrapping each one as a title-only pseudo-video.
  const texts = new Set();
  const selfTextOf = (f) => (cfg.useSelf && f.channelSelf && clean(f.channelSelf.description) ? `${clean(f.title)}. ${clean(f.channelSelf.description).slice(0, 300)}` : '');
  for (const f of fields.values()) {
    for (const r of (f.channelRecent ?? []).slice(0, cfg.uploads)) if (clean(r.title)) texts.add(clean(r.title));
    if (selfTextOf(f)) texts.add(selfTextOf(f));
  }
  const pseudo = new Map([...texts].map((t) => [t, { videoId: `text:${t}`, title: t, channel: '' }]));
  const textBase = await makeBaselineScorer({ videos: [...pseudo.values()], phrases, tier: 'card', channels: {} });
  const memo = new Map();
  const textScore = (text, phrase) => {
    const key = `${text}\u0000${phrase}`;
    if (!memo.has(key)) memo.set(key, textBase(pseudo.get(text), phrase));
    return memo.get(key);
  };

  const explain = (video, phrase) => {
    const f = fields.get(video.videoId);
    let title = base(video, phrase);
    const self = selfTextOf(f);
    if (self) title = Math.max(title, textScore(self, phrase));
    const uploads = (f.channelRecent ?? []).slice(0, cfg.uploads).map((r) => clean(r.title)).filter(Boolean).map((t) => ({ title: t, score: textScore(t, phrase) }));
    const channel = channelProfile(uploads.map((u) => u.score), cfg.topK);
    const score = lift(title, channel, cfg.weight);
    const via = [...uploads].sort((a, b) => b.score - a.score).slice(0, cfg.topK).map((u) => u.title);
    return { score, title, channel, lifted: score > title, via };
  };
  const scores = new Map();
  const score = (video, phrase) => {
    const key = `${video.videoId}\u0000${phrase}`;
    if (!scores.has(key)) scores.set(key, explain(video, phrase).score);
    return scores.get(key);
  };
  return { score, explain };
}

/** Harness contract. */
export async function makeScorer(context) {
  return (await makeChannelModel(context)).score;
}

if (process.argv[1] && resolvePath(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const results = await report('channel lift: s = max(b, (b + top3 of channel uploads) / 2)', makeScorer, { tiers: ['card', 'card+channel', 'watch', 'watch+channel'] });
  if (process.argv.includes('--per-topic')) for (const r of results) printPerTopic(r);
}
