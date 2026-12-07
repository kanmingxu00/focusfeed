import { describe, expect, it } from 'vitest';
import { SCORING } from '@/engine/params';
import {
  bestOf,
  channelLift,
  inChannelBand,
  inTranscriptBand,
  quantile,
  scoreAnchors,
  scoreText,
  topMean,
  transcriptOpinion,
  type Score,
} from '@/engine/scoring';
import type { Anchor, TopicModel } from '@/engine/topic-model';

/**
 * The scoring maths on hand-built vectors. Expected values are written in terms of SCORING, so these
 * tests pin the formulas (signs, what is divided by what, which correction applies where), not the
 * tuning.
 */
const { localWeight: w, unit, ceilingReference: ref, termWeight: hint } = SCORING;

/** A unit vector at angle θ from the x axis, in four dimensions: cos(a, b) is cos(θa − θb). */
const at = (theta: number) => new Float32Array([Math.cos(theta), Math.sin(theta), 0, 0]);
const anchor = (kind: Anchor['kind'], theta: number, ceiling: number = ref, label: string = kind): Anchor => ({ kind, label, text: label, vector: at(theta), ceiling });
const model = (anchors: Anchor[], termPenalty = 0): TopicModel => ({ topic: 't', anchors, termPenalty, source: null, matched: null, related: [] });

const x = at(0);
const cos60 = Math.cos(Math.PI / 3);

describe('scoreText', () => {
  it('is the cosine in units when nothing needs correcting', () => {
    expect(scoreText(x, 0, model([anchor('name', Math.PI / 3)])).score).toBeCloseTo(cos60 / unit, 6);
  });

  it('discounts anchors that match generic titles well (a high ceiling), and rewards low ones', () => {
    const plain = scoreText(x, 0, model([anchor('name', Math.PI / 3)])).score;
    expect(scoreText(x, 0, model([anchor('name', Math.PI / 3, ref + 0.2)])).score).toBeCloseTo(plain - (w * 0.2) / unit, 6);
    expect(scoreText(x, 0, model([anchor('name', Math.PI / 3, ref - 0.1)])).score).toBeCloseTo(plain + (w * 0.1) / unit, 6);
  });

  it('discounts text that sits in a crowded neighbourhood', () => {
    const plain = scoreText(x, 0, model([anchor('name', Math.PI / 3)])).score;
    expect(scoreText(x, 0.1, model([anchor('name', Math.PI / 3)])).score).toBeCloseTo(plain - (w * 0.1) / unit, 6);
  });

  it('blends a better-matching related term with the typed topic, and says which term it was', () => {
    const name = cos60;
    const term = Math.cos(Math.PI / 6);
    const score = scoreText(x, 0, model([anchor('name', Math.PI / 3), anchor('term', Math.PI / 6, ref, 'load balancing')]));
    expect(score.score).toBeCloseTo((hint * term + (1 - hint) * name) / unit, 6);
    expect(score.term).toBe('load balancing');
    expect(score.similarity).toBeCloseTo(term, 6);
  });

  it('ignores a related term that matches worse than the topic itself', () => {
    const score = scoreText(x, 0, model([anchor('name', Math.PI / 6), anchor('term', Math.PI / 3)]));
    expect(score.score).toBeCloseTo(Math.cos(Math.PI / 6) / unit, 6);
    expect(score.term).toBeNull();
  });

  it('subtracts the term penalty in score units, after scaling', () => {
    const plain = scoreText(x, 0, model([anchor('name', Math.PI / 3)])).score;
    expect(scoreText(x, 0, model([anchor('name', Math.PI / 3)], 0.4)).score).toBeCloseTo(plain - 0.4, 6);
  });
});

describe('scoreAnchors', () => {
  it('counts the best anchor in full, scaled like a typed topic, with nothing blended in', () => {
    const terms = [anchor('term', Math.PI / 3), anchor('term', Math.PI / 6, ref + 0.2)];
    expect(scoreAnchors(x, 0, terms)).toBeCloseTo(Math.max(cos60, Math.cos(Math.PI / 6) - w * 0.2) / unit, 6);
    // The same correction for a crowded text as scoreText makes.
    expect(scoreAnchors(x, 0.1, terms)).toBeCloseTo(scoreAnchors(x, 0, terms) - (w * 0.1) / unit, 6);
    // Equal to scoreText for a single anchor taken as the name.
    expect(scoreAnchors(x, 0.1, [anchor('name', Math.PI / 4)])).toBeCloseTo(scoreText(x, 0.1, model([anchor('name', Math.PI / 4)])).score, 6);
  });

  it('is -Infinity without anchors', () => {
    expect(scoreAnchors(x, 0, [])).toBe(-Infinity);
  });
});

describe('evidence rules', () => {
  const s = (score: number): Score => ({ score, similarity: 0, term: null });

  it('a watch-only text must beat the title by the handicap', () => {
    const card = s(2);
    expect(bestOf(card, [{ source: 'tags', score: s(2 + SCORING.watchHandicap) }])).toMatchObject({ score: 2, source: null });
    const better = bestOf(card, [
      { source: 'tags', score: s(3) },
      { source: 'description', score: s(3.5) },
    ]);
    expect(better.score).toBeCloseTo(3.5 - SCORING.watchHandicap, 9);
    expect(better.source).toBe('description');
  });

  it('the channel lift moves part of the way to the channel profile, and never down', () => {
    const uploads = [5, 1, 4, 0, 4.5, 2];
    const profile = (5 + 4.5 + 4) / SCORING.channelTopK - SCORING.channelBias;
    expect(channelLift(2, uploads)).toBeCloseTo(2 + SCORING.channelWeight * (profile - 2), 9);
    expect(channelLift(2, [0, 0.5, 1])).toBe(2);
    expect(channelLift(2, [])).toBe(2);
    // fewer uploads than the top-K: the mean of all of them
    expect(channelLift(0, [3])).toBeCloseTo(SCORING.channelWeight * (3 - SCORING.channelBias), 9);
  });

  it('the transcript moves a score either way around its neutral point', () => {
    expect(transcriptOpinion(2.5, SCORING.transcriptNeutral)).toBe(2.5);
    expect(transcriptOpinion(2.5, SCORING.transcriptNeutral + 2)).toBeCloseTo(2.5 + 2 * SCORING.transcriptWeight, 9);
    expect(transcriptOpinion(2.5, SCORING.transcriptNeutral - 2)).toBeCloseTo(2.5 - 2 * SCORING.transcriptWeight, 9);
  });

  it('the channel band is just below the bar; the transcript band straddles it', () => {
    const bar = 2.75;
    expect(inChannelBand(bar, bar)).toBe(false);
    expect(inChannelBand(bar - 0.01, bar)).toBe(true);
    expect(inChannelBand(bar - SCORING.channelBand, bar)).toBe(true);
    expect(inChannelBand(bar - SCORING.channelBand - 0.01, bar)).toBe(false);
    expect(inTranscriptBand(bar, bar)).toBe(true);
    expect(inTranscriptBand(bar + SCORING.transcriptBand - 0.01, bar)).toBe(true);
    expect(inTranscriptBand(bar - SCORING.transcriptBand, bar)).toBe(false);
  });
});

describe('statistics', () => {
  it('topMean averages the k largest values', () => {
    expect(topMean([1, 5, 3, 4], 2)).toBe(4.5);
    expect(topMean([1, 2], 5)).toBe(1.5);
    expect(topMean([], 3)).toBe(0);
  });

  it('quantile interpolates linearly', () => {
    expect(quantile([4, 1, 3, 2], 0)).toBe(1);
    expect(quantile([4, 1, 3, 2], 1)).toBe(4);
    expect(quantile([4, 1, 3, 2], 0.25)).toBeCloseTo(1.75, 9);
    expect(quantile([], 0.25)).toBe(0);
  });
});
