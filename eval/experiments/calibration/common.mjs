/**
 * Shared machinery for the calibration track.
 *
 * The topic representation is held fixed at the baseline's: the phrase itself ("name" anchor) plus the
 * shipping lexicon's starter terms when the phrase matches the lexicon ("term" anchors), combined as
 *   topic = max(name, 0.6·bestTerm + 0.4·name), then max over the video's texts.
 * Only the per-anchor normalisation (and, for competing-label rules, a topic-level transform) changes.
 *
 * Nothing here reads labels. Backgrounds and cohorts come from static files only (the reference corpus
 * snapshot and kb/kb.json), except where a variant is explicitly named "online".
 */
import { readFileSync } from 'node:fs';
import { baselineTexts } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { DIMS, E, dot, embedAll, mean, stddev } from '../../lib/embed.mjs';

const SNAPSHOT = JSON.parse(readFileSync(new URL('./baseline-anchors.json', import.meta.url), 'utf8'));
export const LEXICON = SNAPSHOT.lexicon;
export const REFERENCE = SNAPSHOT.reference;

const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
export const HINT_WEIGHT = 0.6; // baseline constant, held fixed
export const MIN_STD = 0.03; // baseline constant, held fixed

/** Same rule as the baseline: exact lexicon name, else the nearest lexicon name at cosine ≥ 0.85. */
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

/** Packs vectors into one flat array so that similarity sweeps are fast. */
export function pack(vectors) {
  const flat = new Float32Array(vectors.length * DIMS);
  vectors.forEach((v, i) => flat.set(v, i * DIMS));
  return { flat, n: vectors.length };
}
export function simsTo(vec, packed) {
  const { flat, n } = packed;
  const out = new Float32Array(n);
  for (let i = 0, o = 0; i < n; i++, o += DIMS) {
    let s = 0;
    for (let d = 0; d < DIMS; d++) s += vec[d] * flat[o + d];
    out[i] = s;
  }
  return out;
}

export function stats(sims, floor = MIN_STD) {
  const mu = mean(sims);
  return { mu, sd: Math.max(stddev(sims, mu), floor) };
}
/** Mean and standard deviation of the k largest values. */
export function topStats(sims, k, floor = MIN_STD) {
  const top = Float32Array.from(sims).sort().subarray(Math.max(0, sims.length - k));
  return stats(Array.from(top), floor);
}
export function quantile(sorted, q) {
  const pos = q * (sorted.length - 1), lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
/** Number of entries in an ascending array that are ≥ x. */
export function countAtLeast(sorted, x) {
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < x) lo = mid + 1; else hi = mid; }
  return sorted.length - lo;
}

const kbCache = new Map();
/** Static, video-independent data: reference titles, KB names / aliases / example titles. Built once per process. */
async function staticData(kb) {
  if (kbCache.has(kb.length)) return kbCache.get(kb.length);
  await embedAll([...REFERENCE, ...LEXICON.flatMap((e) => [...e.names, ...e.terms]), ...kb.flatMap((e) => [e.name, ...e.aliases, ...e.examples])]);
  const exampleTopic = [];
  const examples = [];
  kb.forEach((e, i) => e.examples.forEach((x) => { examples.push(E(x)); exampleTopic.push(i); }));
  const firstExample = kb.map((e) => E(e.examples[0])).filter(Boolean);
  const data = {
    kb,
    ref: pack(REFERENCE.map((t) => E(t))),
    kbNames: pack(kb.map((e) => E(e.name))),
    kbAliases: kb.map((e) => e.aliases.map((a) => E(a))),
    kbExamples: pack(examples),
    kbExampleTopic: exampleTopic,
    kbFirstExample: pack(firstExample),
  };
  kbCache.set(kb.length, data);
  return data;
}

const contexts = new Map();
/**
 * Builds (and memoises per tier) everything the variants need:
 *   ctx.texts(video)   → [{ vec, kbn }]  kbn = cosine to every KB topic name (the video-side cohort), lazily: ref, kbx
 *   ctx.model(phrase)  → { anchors: [{ kind, text, vec, ref, kbx, kbn, kbAff }], phrase }
 */
export async function buildContext({ videos, phrases, tier, channels, kb }) {
  const key = `${tier}:${videos.length}:${phrases.length}`;
  if (contexts.has(key)) return contexts.get(key);
  const S = await staticData(kb);
  const textsOf = new Map(videos.map((v) => [v.videoId, baselineTexts(fieldsFor(v, tier, channels))]));
  await embedAll([...phrases, ...[...textsOf.values()].flat()]);

  const lazy = (obj, name, make) => Object.defineProperty(obj, name, { configurable: true, get() { const value = make(); Object.defineProperty(obj, name, { value }); return value; } });
  const textObjs = new Map();
  const textObj = (text) => {
    if (!textObjs.has(text)) {
      const vec = E(text);
      const o = { text, vec };
      lazy(o, 'kbn', () => simsTo(vec, S.kbNames)); // video → every KB topic name
      lazy(o, 'ref', () => simsTo(vec, S.ref)); // video → reference titles (for the baseline's contrast)
      lazy(o, 'kbnStats', () => stats(o.kbn, 0));
      lazy(o, 'kbnSorted', () => Float32Array.from(o.kbn).sort());
      textObjs.set(text, o);
    }
    return textObjs.get(text);
  };
  const videoTexts = new Map(videos.map((v) => [v.videoId, textsOf.get(v.videoId).map(textObj)]));

  const anchorObjs = new Map();
  const anchorObj = (text) => {
    if (!anchorObjs.has(text)) {
      const vec = E(text);
      const o = { text, vec };
      lazy(o, 'refSims', () => simsTo(vec, S.ref));
      lazy(o, 'ref', () => stats(o.refSims));
      lazy(o, 'kbxSims', () => simsTo(vec, S.kbExamples)); // anchor → every KB example title (a 12k-title background)
      lazy(o, 'kbx', () => stats(o.kbxSims));
      lazy(o, 'kbxSorted', () => Float32Array.from(o.kbxSims).sort());
      lazy(o, 'kb1Sims', () => simsTo(vec, S.kbFirstExample)); // one example per KB topic (1.5k titles)
      lazy(o, 'kb1', () => stats(o.kb1Sims));
      lazy(o, 'kbn', () => simsTo(vec, S.kbNames)); // anchor → KB topic names
      // affinity of each KB topic to this anchor: the best of its name and aliases
      lazy(o, 'kbAff', () => Float32Array.from(S.kb.map((_, k) => Math.max(o.kbn[k], ...S.kbAliases[k].map((a) => dot(vec, a))))));
      anchorObjs.set(text, o);
    }
    return anchorObjs.get(text);
  };
  const models = new Map(phrases.map((p) => {
    const model = { phrase: p, anchors: [p, ...lexiconTerms(p)].map((t, i) => ({ kind: i === 0 ? 'name' : 'term', a: anchorObj(t) })) };
    // the baseline's contrast background: reference titles that are not on-topic (z ≥ 2) for any anchor
    lazy(model, 'refOff', () => {
      const on = new Array(S.ref.n).fill(false);
      for (const { a } of model.anchors) a.refSims.forEach((s, i) => { if ((s - a.ref.mu) / a.ref.sd >= 2) on[i] = true; });
      return on.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
    });
    return [p, model];
  }));

  const ctx = {
    tier, S, videos, phrases,
    texts: (video) => videoTexts.get(video.videoId),
    allTexts: () => [...new Set([...videoTexts.values()].flat())],
    model: (phrase) => models.get(phrase),
    /** KB topics that count as neighbours of the user's topic (excluded from competitor sets): affinity ≥ rho to any anchor. */
    neighbours(model, rho, { aliases = true, nameOnly = false } = {}) {
      const key2 = `nb:${rho}:${aliases}:${nameOnly}`;
      if (!model[key2]) {
        const mask = new Uint8Array(S.kb.length);
        for (const { kind, a } of model.anchors) {
          if (nameOnly && kind !== 'name') continue;
          const aff = aliases ? a.kbAff : a.kbn;
          for (let k = 0; k < mask.length; k++) if (aff[k] >= rho) mask[k] = 1;
        }
        model[key2] = mask;
      }
      return model[key2];
    },
  };
  contexts.set(key, ctx);
  return ctx;
}

/** The baseline's corroboration rule, applied to per-anchor scores. */
export function combine(model, anchorScore, hint = HINT_WEIGHT) {
  let name = -Infinity, term = -Infinity;
  for (const an of model.anchors) {
    const s = anchorScore(an.a, an.kind);
    if (an.kind === 'name') name = Math.max(name, s); else term = Math.max(term, s);
  }
  return Number.isFinite(term) ? Math.max(name, hint * term + (1 - hint) * name) : name;
}

/**
 * Generic per-anchor scorer: norm(sim, anchor, text, model) → number, then the baseline's combine, then max over texts.
 */
export function anchorScorer(ctx, norm) {
  return (video, phrase) => {
    const model = ctx.model(phrase);
    let best = -Infinity;
    for (const t of ctx.texts(video)) {
      const s = combine(model, (a) => norm(dot(t.vec, a.vec), a, t, model));
      if (s > best) best = s;
    }
    return best;
  };
}
