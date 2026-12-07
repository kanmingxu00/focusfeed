import { dot } from './math';
import { SCORING } from './params';
import type { Anchor, TopicModel } from './topic-model';

/**
 * Scoring
 * -------
 * Raw cosine similarity between a typed topic and a video title is small and not comparable
 * across topics, so a single cut-off on it works poorly. Each cosine is therefore scaled by its
 * two neighbourhoods (the "CSLS" idea from cross-lingual retrieval):
 *
 *   local(anchor)  = cosine(text, anchor) − ½·(ceiling(anchor) − typical ceiling)
 *   score          = ( topic − ½·excess(text) ) / unit − termPenalty
 *
 *   ceiling(anchor)  how high the anchor scores against its best-matching generic titles:
 *                    high for concrete phrases ("piano"), low for abstract ones ("system design")
 *   excess(text)     how much closer than usual the text sits to its nearest topics in the knowledge
 *                    base: text that resembles many topics is discounted for it
 *
 * Both corrections are centred, so a typical topic and an ordinary text are not corrected at all,
 * and a knowledge base that knows nothing about a text simply leaves it alone.
 *
 * A topic is its typed name plus related terms. Taking the plain maximum over many anchors would
 * inflate scores, so a term only counts blended with the name itself,
 *
 *   topic = max(name, w·bestTerm + (1 − w)·name)
 *
 * and topics with related terms pay a small penalty that grows with the number of terms.
 */

export interface Score {
  score: number;
  /** Raw cosine of the anchor that produced the score. */
  similarity: number;
  /** The related term that produced it, or null when the typed topic itself matched best. */
  term: string | null;
}

export const NO_SCORE: Score = { score: -Infinity, similarity: 0, term: null };

/** Mean of the k largest values (0 when there are none). */
export function topMean(values: ArrayLike<number>, k: number): number {
  const sorted = Array.from(values).sort((a, b) => b - a).slice(0, Math.max(0, k));
  return sorted.length === 0 ? 0 : sorted.reduce((a, b) => a + b, 0) / sorted.length;
}

/** The q-quantile of values, with linear interpolation (0 when there are none). */
export function quantile(values: ArrayLike<number>, q: number): number {
  const sorted = Array.from(values).sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  const position = q * (sorted.length - 1);
  const low = Math.floor(position);
  const high = Math.min(sorted.length - 1, low + 1);
  return sorted[low]! + (sorted[high]! - sorted[low]!) * (position - low);
}

/** Scores one piece of text (its embedding and its crowd excess) against one topic. */
export function scoreText(vector: Float32Array, excess: number, model: TopicModel): Score {
  const w = SCORING.localWeight;
  let name: { local: number; similarity: number } | null = null;
  let term: { local: number; similarity: number; label: string } | null = null;
  for (const anchor of model.anchors) {
    const similarity = dot(vector, anchor.vector);
    const local = similarity - w * (anchor.ceiling - SCORING.ceilingReference);
    if (anchor.kind === 'name') {
      if (!name || local > name.local) name = { local, similarity };
    } else if (!term || local > term.local) term = { local, similarity, label: anchor.label };
  }
  if (!name) return NO_SCORE;

  const blended = term ? SCORING.termWeight * term.local + (1 - SCORING.termWeight) * name.local : -Infinity;
  const viaTerm = term !== null && blended > name.local;
  const raw = viaTerm ? blended : name.local;
  return {
    score: (raw - w * excess) / SCORING.unit - model.termPenalty,
    similarity: viaTerm ? term!.similarity : name.similarity,
    term: viaTerm ? term!.label : null,
  };
}

/**
 * Scores one piece of text against anchors that each count in full: no name to blend with, and no penalty
 * (the caller knows which applies). -Infinity when there are no anchors.
 */
export function scoreAnchors(vector: Float32Array, excess: number, anchors: readonly Anchor[]): number {
  const w = SCORING.localWeight;
  let best = -Infinity;
  for (const anchor of anchors) best = Math.max(best, dot(vector, anchor.vector) - w * (anchor.ceiling - SCORING.ceilingReference));
  return (best - w * excess) / SCORING.unit;
}

/**
 * Watch page: the card text plus texts only the watch page has. The best of the extra texts must
 * beat the card by a handicap, because every additional text is another chance to match by
 * accident and the feed and the watch page share one threshold.
 */
export function bestOf<S extends string>(card: Score, extras: { source: S; score: Score }[]): Score & { source: S | null } {
  let best: Score & { source: S | null } = { ...card, source: null };
  for (const extra of extras) {
    const adjusted = extra.score.score - SCORING.watchHandicap;
    if (adjusted > best.score) best = { ...extra.score, score: adjusted, source: extra.source };
  }
  return best;
}

/**
 * Channel lift: what a creator usually posts can raise a card's score, never lower it. The
 * channel's profile is the mean of its best few upload-title scores (a mean over all uploads is
 * diluted by off-topic ones; a single best is too easily a coincidence), less the bias that
 * picking the best few of many introduces.
 */
export function channelLift(own: number, uploadScores: number[]): number {
  if (uploadScores.length === 0) return own;
  const profile = topMean(uploadScores, SCORING.channelTopK) - SCORING.channelBias;
  return Math.max(own, own + SCORING.channelWeight * (profile - own));
}

/**
 * Transcript as a second opinion: it moves the page's score up or down by part of its distance
 * from a neutral point. Averaged in, never taken as a maximum: its main job is to correct pages
 * whose title and tags merely resemble the topic.
 */
export function transcriptOpinion(page: number, transcript: number): number {
  return page + SCORING.transcriptWeight * (transcript - SCORING.transcriptNeutral);
}

/** Feed cards just under the threshold are worth a look at the channel. */
export function inChannelBand(cardScore: number, threshold: number): boolean {
  return cardScore < threshold && cardScore >= threshold - SCORING.channelBand;
}

/** Watch pages near the threshold, on either side, are worth a look at the transcript. */
export function inTranscriptBand(pageScore: number, threshold: number): boolean {
  return Math.abs(pageScore - threshold) < SCORING.transcriptBand;
}
