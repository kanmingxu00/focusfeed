/**
 * Transcript track — recommended use of the start of the transcript.
 *
 *   w  = today's watch-page score for the topic (eval/lib/baseline.mjs, unchanged)
 *   t  = the same topic score, computed on the centroid of the first three 600-character chunks of the transcript
 *
 *   close call (|w − τ| < 1) and usable transcript:   s = w + 0.5 · (t − 2)
 *   otherwise:                                        s = w
 *
 * The transcript is a second opinion on close calls, never a new way to match: it moves a score by half of how far
 * the transcript is from "neutral" (2.0 = where on-topic and off-topic close calls are equally likely), and it is only
 * fetched when the page's own metadata leaves the decision within one unit of the threshold.
 *
 * Run from the project root:  node eval/experiments/transcript/best.mjs
 */
import { pathToFileURL } from 'node:url';
import { printPerTopic, report } from '../../lib/run.mjs';
import { buildBase, transcriptTexts } from './common.mjs';

export const TRANSCRIPT = {
  /** How much transcript is read. The gain is flat from 1,200 to 3,000 characters; 600 is a little worse, 6,000 no better. */
  chars: 1800,
  /** Chunk size in characters (about 130 word pieces: safely inside the model's 256-piece limit). */
  chunk: 600,
  /** Fewer distinct words than this in the part that is read = no usable speech (music, ASMR, repeated lyric lines). */
  minDistinct: 50,
  /** Weight of the transcript evidence. 0.5 means the page's own metadata counts twice as much (0.33 to 1 behave alike). */
  beta: 0.5,
  /** Transcript score that is neutral evidence: 75% of on-topic close calls score above it, 75% of off-topic ones below. */
  neutral: 2.0,
  /** Half-width of the close-call band around the threshold, in score units. Wider changes nothing, 0.5 loses a little. */
  band: 1.0,
  /**
   * Centre of the band. In the product this is the user's strictness threshold; the harness tunes its threshold after
   * scoring, so here it is the baseline's default operating point on the watch tier.
   */
  threshold: 2.8,
  /** 'both' (recommended) or 'above': only verify videos the page score would show (half the requests, ~85% of the gain). */
  side: 'both',
};

export function makeScorerWith(options = {}) {
  const o = { ...TRANSCRIPT, ...options };
  return async function makeScorer(ctx) {
    // fieldsFor() only returns `transcript` on tiers that pay for it; elsewhere this is exactly the baseline
    const base = await buildBase(ctx, (fields) => transcriptTexts(fields, { chars: o.chars, chunk: o.chunk, minDistinct: o.minDistinct, minLen: 0 }));
    return (video, phrase) => {
      const w = base.watch(video, phrase);
      const below = o.side === 'above' ? 0 : o.band;
      if (w < o.threshold - below || w >= o.threshold + o.band) return w; // not a close call: no request
      const t = base.extraCentroid(video, phrase); // null when there is no usable transcript
      return t === null ? w : w + o.beta * (t - o.neutral);
    };
  };
}

export const makeScorer = makeScorerWith();

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tiers = ['watch', 'watch+transcript'];
  const results = await report('transcript as a second opinion on close calls: s = w + 0.5·(t − 2) when |w − 2.8| < 1', makeScorer, { tiers });
  printPerTopic(results[0]);
  printPerTopic(results[1]);
  await report('variant: only verify videos the page score would show (2.8 ≤ w < 3.8)', makeScorerWith({ side: 'above' }), { tiers: ['watch+transcript'] });
  await report('variant: always on (transcript fetched for every watch page)', makeScorerWith({ band: Infinity }), { tiers: ['watch+transcript'] });
}
