/**
 * Adaptive ("online") scoring: the shipping baseline plus optional layers that learn from the
 * UNLABELED videos a user has already seen (the "feed"). Labels are never read here.
 *
 *   calibration   where an anchor's mean/std come from: the static reference corpus ('ref', today),
 *                 the observed feed ('feed'), or both pooled ('pool', optionally sigma-clipped)
 *   proto         pseudo-relevance feedback: the most confident observed matches become extra anchors
 *   channel       channel memory: shrink a video's score toward the mean score of the other observed
 *                 videos from the same channel
 *   knn           neighbour smoothing: shrink toward the mean score of the nearest observed videos
 *
 * The feed is always observed as feed cards ("title — channel"), whatever tier is being evaluated,
 * because that is what the extension embeds for almost every video it sees.
 */
import { readFileSync } from 'node:fs';
import { baselineTexts } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { DIMS, E, dot, embedAll } from '../../lib/embed.mjs';

const STATIC = JSON.parse(readFileSync(new URL('./static.json', import.meta.url), 'utf8'));
export const REFERENCE = STATIC.reference;
export const LEXICON = STATIC.lexicon;

const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
const STD_FLOOR = 0.03; // same floor as the shipping calibration
const CLIP_Z = 2; // same "this background title is on topic" cut the shipping scorer uses

export function lexiconTerms(phrase) {
  const name = clean(phrase).toLowerCase();
  const exact = LEXICON.find((e) => e.names.some((n) => n.toLowerCase() === name));
  if (exact) return exact.terms;
  let best = { sim: -1, terms: [] };
  for (const entry of LEXICON) for (const n of entry.names) {
    const sim = dot(E(phrase), E(n));
    if (sim > best.sim) best = { sim, terms: entry.terms };
  }
  return best.sim >= 0.85 ? best.terms : [];
}

/** Weighted mean/std; with `clip`, values at z ≥ 2 are dropped and the statistics recomputed (≤ 5 rounds). */
export function robustStats(values, weights, clip) {
  if (clip === 'left') return leftStats(values);
  let keep = values.map(() => true);
  let mu = 0, sd = STD_FLOOR;
  for (let round = 0; round < (clip ? 5 : 1); round++) {
    let w = 0, s = 0;
    values.forEach((v, i) => { if (keep[i]) { w += weights[i]; s += weights[i] * v; } });
    mu = w ? s / w : 0;
    let q = 0;
    values.forEach((v, i) => { if (keep[i]) q += weights[i] * (v - mu) ** 2; });
    sd = Math.max(Math.sqrt(w ? q / w : 0), STD_FLOOR);
    if (!clip) break;
    const next = values.map((v) => (v - mu) / sd < CLIP_Z);
    if (next.every((k, i) => k === keep[i])) break;
    keep = next;
  }
  return { mean: mu, std: sd };
}

/**
 * Statistics from the lower half only: median, and the RMS deviation of the values below it.
 * On-topic videos sit in the upper tail, so (unless they are the majority) they move this very little.
 */
export function leftStats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return { mean: 0, std: STD_FLOOR };
  const mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const below = sorted.filter((v) => v < median);
  const rms = below.length ? Math.sqrt(below.reduce((a, v) => a + (v - median) ** 2, 0) / below.length) : 0;
  return { mean: median, std: Math.max(rms, STD_FLOOR) };
}

const refSimCache = new WeakMap();
let refVectors = null;
function refSims(vector) {
  let sims = refSimCache.get(vector);
  if (!sims) {
    sims = new Float32Array(refVectors.length);
    for (let i = 0; i < refVectors.length; i++) sims[i] = dot(vector, refVectors[i]);
    refSimCache.set(vector, sims);
  }
  return sims;
}

function normalise(v) {
  let n = 0;
  for (let i = 0; i < DIMS; i++) n += v[i] * v[i];
  n = Math.sqrt(n) || 1;
  const out = new Float32Array(DIMS);
  for (let i = 0; i < DIMS; i++) out[i] = v[i] / n;
  return out;
}

export const DEFAULTS = {
  calib: 'ref', // 'ref' | 'feed' | 'pool'
  clip: false, // one-sided sigma clipping of the calibration sample
  refWeight: 1, // 'pool': weight of each reference title relative to one observed video
  minFeed: 0, // calibration falls back to 'ref' until this many videos were observed
  onlyMean: false, // decomposition: take only the mean from the online sample (std stays static)
  onlyStd: false, // decomposition: take only the std from the online sample (mean stays static)
  proto: null, // { mode: 'anchors' | 'centroid', k, conf, minCount, weight, combine: 'max' | 'avg' }
  channel: null, // { alpha, kappa, upOnly }
  knn: null, // { k, minSim, alpha }
  noLexicon: false, // robustness check: a weaker base scorer (topic name only, no starter terms)
  staticBackground: null, // control: a different STATIC text sample for the calibration statistics (not adaptive)
  contrastWeight: 0.5,
  hintWeight: 0.6,
};

/**
 * Returns a harness-compatible makeScorer that adapts on `feed`.
 *   feed: video[] | (phrase) => video[]   the unlabeled videos observed so far (may be empty)
 */
export function adaptive(feed, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const feedFor = typeof feed === 'function' ? feed : () => feed;

  return async function makeScorer({ videos, phrases, tier, channels }) {
    const textsOf = new Map(videos.map((v) => [v.videoId, baselineTexts(fieldsFor(v, tier, channels))]));
    const card = (v) => { const f = fieldsFor(v, 'card', channels); return { id: v.videoId, channel: clean(f.channel), text: baselineTexts(f)[0] }; };
    const feeds = new Map(phrases.map((p) => [p, feedFor(p).map(card)]));
    await embedAll([...REFERENCE, ...phrases, ...LEXICON.flatMap((e) => [...e.names, ...e.terms]), ...[...textsOf.values()].flat(), ...[...feeds.values()].flat().map((f) => f.text)]);
    if (o.staticBackground) await embedAll(o.staticBackground);
    const altVectors = o.staticBackground ? o.staticBackground.map((t) => E(t)) : null;
    refVectors ??= REFERENCE.map((t) => E(t));
    for (const list of feeds.values()) for (const f of list) f.vector ??= E(f.text);

    const models = new Map();
    for (const phrase of phrases) {
      const observed = feeds.get(phrase);
      const useFeed = o.calib !== 'ref' && observed.length >= Math.max(1, o.minFeed);
      /** Calibrates one anchor vector; `skipId` leaves one observed video out (an anchor never calibrates on itself). */
      const calibrate = (vector, skipId) => {
        const ref = altVectors ? altVectors.map((a) => dot(vector, a)) : refSims(vector);
        const fixed = robustStats([...ref], [...ref].map(() => 1), useFeed ? false : o.clip);
        if (!useFeed) return fixed;
        const seen = observed.filter((f) => f.id !== skipId).map((f) => dot(vector, f.vector));
        const online = o.calib === 'feed'
          ? robustStats(seen, seen.map(() => 1), o.clip)
          : robustStats([...ref, ...seen], [...[...ref].map(() => o.refWeight), ...seen.map(() => 1)], o.clip);
        if (o.onlyMean) return { mean: online.mean, std: fixed.std };
        if (o.onlyStd) return { mean: fixed.mean, std: online.std };
        return online;
      };
      const specs = [{ text: phrase, kind: 'name' }, ...(o.noLexicon ? [] : lexiconTerms(phrase)).map((t) => ({ text: t, kind: 'term' }))];
      // The contrast background stays static: reference titles that are not on topic by the reference statistics.
      const onTopic = new Array(refVectors.length).fill(false);
      const anchors = specs.map(({ text, kind }) => {
        const vector = E(text);
        const ref = refSims(vector);
        const st = robustStats([...ref], [...ref].map(() => 1), false);
        ref.forEach((s, i) => { if ((s - st.mean) / st.std >= CLIP_Z) onTopic[i] = true; });
        return { kind, text, vector, ...calibrate(vector) };
      });
      const background = onTopic.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
      const model = { phrase, anchors, background, observed, calibrate, pseudo: [], byChannel: new Map() };
      models.set(phrase, model);

      // Teacher pass: score every observed card with the un-refined model (never with a refined one: no drift loop).
      for (const f of observed) (f.base ??= new Map()).set(phrase, baseScore(f.vector, model, o));
      const scored = observed.map((f) => ({ f, s: f.base.get(phrase) }));
      for (const { f, s } of scored) {
        if (!model.byChannel.has(f.channel)) model.byChannel.set(f.channel, []);
        model.byChannel.get(f.channel).push({ id: f.id, s });
      }
      if (o.proto) {
        // 'top': the k highest-scoring confident matches; 'recent': the k most recently seen confident matches.
        const passing = scored.filter((x) => x.s >= o.proto.conf);
        const confident = (o.proto.select ?? 'top') === 'recent' ? passing.slice(-o.proto.k) : [...passing].sort((a, b) => b.s - a.s).slice(0, o.proto.k);
        if (confident.length >= (o.proto.minCount ?? 1)) {
          model.pseudo = confident.map(({ f, s }) => ({ id: f.id, channel: f.channel, text: f.text, vector: f.vector, teacher: s, ...calibrate(f.vector, f.id) }));
        }
      }
    }

    // The k most similar observed cards (cosine ≥ minSim) to this video's card text, never the video itself.
    const nearCache = new WeakMap();
    const neighbours = (video, observed, k, minSim) => {
      if (!nearCache.has(observed)) nearCache.set(observed, new Map());
      const cache = nearCache.get(observed);
      if (!cache.has(video.videoId)) {
        const vector = E(textsOf.get(video.videoId)[0]);
        cache.set(video.videoId, observed.filter((f) => f.id !== video.videoId).map((f) => ({ f, sim: dot(vector, f.vector) })).filter((x) => x.sim >= minSim).sort((a, b) => b.sim - a.sim).slice(0, k));
      }
      return cache.get(video.videoId);
    };
    const explain = new Map();
    const channelOf = (video) => clean(fieldsFor(video, 'card', channels).channel);
    const scorer = (video, phrase) => {
      const model = models.get(phrase);
      let best = -Infinity, why = null;
      for (const text of textsOf.get(video.videoId)) {
        const vector = E(text);
        let s = baseScore(vector, model, o);
        let via = 'topic';
        if (o.proto && model.pseudo.length) {
          const r = protoScore(vector, video.videoId, model, o, channelOf(video));
          if (r) {
            const w = o.proto.weight ?? 0.5;
            const mixed = w * r.score + (1 - w) * s;
            const next = (o.proto.combine ?? 'max') === 'max' ? Math.max(s, mixed) : mixed;
            if (next > s) via = `similar to "${r.via}"`;
            s = next;
          }
        }
        if (s > best) { best = s; why = via; }
      }
      if (o.knn) {
        // Neighbour smoothing: pull the score toward the mean (un-smoothed) score of the most similar observed cards.
        const { k = 5, minSim = 0.5, alpha = 0.5 } = o.knn;
        const near = neighbours(video, model.observed, k, minSim);
        if (near.length) {
          const nbMean = near.reduce((a, x) => a + x.f.base.get(phrase), 0) / near.length;
          best += alpha * (near.length / k) * (nbMean - best);
          why = `${why}; ${near.length} similar earlier videos average ${nbMean.toFixed(1)} (nearest: "${near[0].f.text}")`;
        }
      }
      if (o.channel) {
        const { alpha = 1, kappa = 2, upOnly = false } = o.channel;
        const f = fieldsFor(video, 'card', channels);
        const others = (model.byChannel.get(clean(f.channel)) ?? []).filter((x) => x.id !== video.videoId);
        if (others.length) {
          const chMean = others.reduce((a, x) => a + x.s, 0) / others.length;
          const delta = alpha * (others.length / (others.length + kappa)) * (chMean - best);
          if (!upOnly || delta > 0) { best += delta; why = `${why} + channel history (${others.length} seen, mean ${chMean.toFixed(1)})`; }
        }
      }
      explain.set(`${video.videoId}\u0000${phrase}`, why);
      return best;
    };
    scorer.explain = (video, phrase) => explain.get(`${video.videoId}\u0000${phrase}`);
    scorer.models = models;
    return scorer;
  };
}

function anchorScore(vector, sim, anchor, nearest, o) {
  return (sim - anchor.mean) / anchor.std - (o.contrastWeight * Math.max(0, nearest - sim)) / anchor.std;
}

function nearestBackground(vector, model) {
  const sims = refSims(vector);
  let nearest = -1;
  for (const i of model.background) if (sims[i] > nearest) nearest = sims[i];
  return nearest;
}

/** The shipping formula: max(name, hint·bestTerm + (1 − hint)·name), every anchor z-scored with a contrast penalty. */
export function baseScore(vector, model, o) {
  const nearest = nearestBackground(vector, model);
  let name = -Infinity, term = -Infinity;
  for (const a of model.anchors) {
    const score = anchorScore(vector, dot(vector, a.vector), a, nearest, o);
    if (a.kind === 'name') name = Math.max(name, score);
    else term = Math.max(term, score);
  }
  return Number.isFinite(term) ? Math.max(name, o.hintWeight * term + (1 - o.hintWeight) * name) : name;
}

/** Score against the pseudo-anchors, leaving out the video itself. Returns { score, via } or null. */
function protoScore(vector, videoId, model, o, channel) {
  // `otherChannelsOnly` is an ablation: how much of the gain is "same channel as an earlier match"?
  const usable = model.pseudo.filter((p) => p.id !== videoId && !(o.proto.otherChannelsOnly && p.channel === channel));
  if (usable.length < (o.proto.minCount ?? 1)) return null;
  const nearest = nearestBackground(vector, model);
  if (o.proto.mode === 'centroid') {
    // Rocchio: the topic name and the centroid of the confident matches, equally weighted.
    const key = usable.map((p) => p.id).join('|');
    model.centroids ??= new Map();
    if (!model.centroids.has(key)) {
      const c = new Float32Array(DIMS);
      for (const p of usable) for (let i = 0; i < DIMS; i++) c[i] += p.vector[i];
      const cn = normalise(c);
      const q = model.anchors[0].vector;
      const beta = o.proto.beta ?? 1;
      const mix = new Float32Array(DIMS);
      for (let i = 0; i < DIMS; i++) mix[i] = q[i] + beta * cn[i];
      const vectorQ = normalise(mix);
      model.centroids.set(key, { vector: vectorQ, ...model.calibrate(vectorQ) });
    }
    const a = model.centroids.get(key);
    return { score: anchorScore(vector, dot(vector, a.vector), a, nearest, o), via: `${usable.length} earlier matches` };
  }
  let best = null;
  for (const p of usable) {
    const score = anchorScore(vector, dot(vector, p.vector), p, nearest, o);
    if (!best || score > best.score) best = { score, via: p.text };
  }
  return best;
}
