/**
 * integrate-robustness — ONE scoring pipeline for the product, built for the worst case.
 *
 *   node eval/experiments/integrate-robustness/final.mjs [--split holdout] [--quick] [--perturb]
 *
 * Exports: makeScorer (all tiers, close-call bands inside), resolve, PARAMS (fixed constants, default threshold "tau").
 * The porting specification is PIPELINE.md in this directory; this file is the reference implementation.
 *
 * Score of one text x for one topic (higher = more related; one scale for every topic and every tier):
 *
 *   local(a)  = cos(x, a) − W·(ceiling(a) − CEILING_REF)      ceiling(a) = mean of the 3 largest cos(a, reference title)
 *   raw       = name                                           when the topic has no term anchors
 *             = max(name, HINT·bestTerm + (1 − HINT)·name)     otherwise
 *   excess(x) = max(0, crowd(x) − CROWD_FLOOR)                 crowd(x) = mean of the 10 largest cos(x, knowledge-base topic name)
 *   S(x)      = (raw − W·excess(x)) / UNIT − TERM_LOG·log2(1 + number of term anchors)
 *
 * Both corrections are centred (a typical topic has ceiling CEILING_REF, an uncrowded text has excess 0), so S is
 * "ten times an adjusted cosine" and an error in W cannot move the operating point.
 *
 *   card      = S("title — channel")
 *   page      = max(card, max(S(category text), S(tags text), S(description text)) − HANDICAP)       (watch page)
 *   card close call  (tau − CH_BAND ≤ card < tau, channel feed available):
 *               card' = max(card, card + CH_WEIGHT·(profile − card)),  profile = mean of the 3 best S(upload title) − CH_BIAS
 *   watch close call (|page − tau| < TR_BAND, usable transcript):
 *               page' = page + TR_BETA·(S(centroid of the first transcript chunks) − TR_NEUTRAL)
 *
 * Nothing in the scorer reads labels, sourceKind or split; videos are read only through fieldsFor(); no statistic
 * is computed from the evaluated videos. The only data besides the video are shipped assets: the lexicon, the 123
 * reference titles and the knowledge base (names, aliases, terms).
 */
import { fileURLToPath } from 'node:url';
import { LEXICON } from '../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../src/engine/reference-corpus.ts';
import { fieldsFor } from '../../lib/data.mjs';
import { DIMS, E, dot, embedAll } from '../../lib/embed.mjs';
import { averagePrecision, evaluatePersonas, pct, prf } from '../../lib/metrics.mjs';
import { withPhrasings } from '../../lib/personas.mjs';
import { loadSplit, report } from '../../lib/run.mjs';

/** Every constant of the pipeline. Derivations: PIPELINE.md §7 (label-free ones come from lab/derive.mjs). */
export const PARAMS = {
  /** THE default strictness threshold, shared by feed cards and watch pages. Also the centre of both close-call bands. */
  tau: 2.75,
  /** Blacklist tie margin: the never-show list wins exact ties only (see resolve). */
  margin: 0,

  // ── score scale (display only) ──
  UNIT: 0.1, // one score unit = 0.1 cosine
  // ── local scaling ──
  W: 0.5, // weight of the anchor's ceiling and of the text's crowd excess
  CEILING_K: 3, // ceiling = mean of the 3 largest cosines of the anchor to the 123 reference titles
  CEILING_REF: 0.3, // the ceiling of a typical topic (median over the 1,530 knowledge-base topic names)
  CROWD_K: 10, // crowd = mean of the 10 largest cosines of the text to the knowledge-base topic names
  CROWD_FLOOR_Q: 0.25, // crowd floor = this quantile of the crowd of the 123 reference titles (0.3725 for the shipped KB)
  // ── topic representation ──
  HINT: 0.6, // blend weight of the best term anchor
  LEXICON_MIN_SIM: 0.85, // shipping lexicon lookup, unchanged
  KB_MAX_TERMS: 16, // all terms of the matched knowledge-base entry
  TERM_LOG: 0.105, // score units subtracted per log2(1 + number of term anchors)
  // ── watch page ──
  DESCRIPTION_CHARS: 600, MAX_TAGS: 40,
  HANDICAP: 0.3, // subtracted from the best watch-only text before it competes with the card text
  // ── feed-card close call: channel lift ──
  CH_BAND: 1.0, // lift only when tau − CH_BAND ≤ card score < tau
  CH_UPLOADS: 15, CH_TOP_K: 3, CH_WEIGHT: 0.5,
  CH_BIAS: 0.5, // upward bias of "mean of the best 3 of 15" over a single title, removed from the profile
  // ── watch-page close call: transcript second opinion ──
  TR_BAND: 0.5, // second opinion only when |page score − tau| < TR_BAND
  TR_CHARS: 1800, TR_CHUNK: 600, TR_MIN_DISTINCT_WORDS: 50,
  TR_BETA: 0.5,
  TR_NEUTRAL: 2.4, // transcript score that leaves the page score unchanged (tau − 0.35)
};

// ───────────────────────── resolution of the two lists ─────────────────────────

/**
 * Whitelist mode (≥ 1 "Show me" topic): show iff the best allow score reaches tau and beats the best block score by
 * more than `margin` (0: the never-show list wins exact ties). Blocklist-only mode: hide iff the best block score reaches tau.
 */
export function resolve({ allow, block }, params = PARAMS) {
  const tau = params.tau ?? PARAMS.tau, margin = params.margin ?? PARAMS.margin;
  const b = block.length ? Math.max(...block) : -Infinity;
  if (!allow.length) return !(b >= tau);
  const a = Math.max(...allow);
  return a >= tau && a - b > margin;
}

// ───────────────────────── text recipes ─────────────────────────

export const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
export const norm = (s) => clean(s).toLowerCase().replace(/[’']/g, "'").replace(/&/g, 'and');
/** norm plus one trailing "s" dropped from every word longer than 3 characters that does not end in "ss". */
export const fold = (s) => norm(s).split(' ').map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ');
/** "#PythonForBeginners" → "Python For Beginners" */
const hashtagWords = (h) => clean(String(h).replace(/^#/, '').replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2'));

export function cardText(f) {
  const title = clean(f.title);
  return f.channel ? `${title} — ${clean(f.channel)}` : title;
}
/** Watch-only texts, each omitted when its field is empty or not available: [{ via, text }]. */
export function watchTexts(f, o = PARAMS) {
  const card = cardText(f);
  const out = [];
  const category = clean(f.category);
  if (o.useCategory !== false && category) out.push({ via: 'category', text: `${category}: ${card}` });
  const tags = (f.tags ?? []).map(clean).filter(Boolean).slice(0, o.MAX_TAGS);
  const hashtags = (f.hashtags ?? []).map(hashtagWords).filter(Boolean);
  const tagText = [...tags, ...hashtags].join(', ');
  if (o.useTags !== false && tagText) out.push({ via: 'tags', text: `${card}. ${tagText}` });
  const description = clean(f.description).slice(0, o.DESCRIPTION_CHARS).trim();
  if (o.useDescription !== false && description) out.push({ via: 'description', text: `${card}. ${description}` });
  return out;
}
/** Cuts text into pieces of at most `size` characters at the last space before the limit. */
export function chunksOf(text, size) {
  const out = [];
  let rest = text;
  while (rest.length > size) {
    let cut = rest.lastIndexOf(' ', size);
    if (cut < size * 0.6) cut = size;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}
const distinctWords = (text) => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)).size;
/** The transcript chunks to embed ([] = no usable transcript: no speech, music, lyrics, ASMR). */
export function transcriptChunks(f, o = PARAMS) {
  const tr = clean(f.transcript).slice(0, o.TR_CHARS);
  if (!tr || distinctWords(tr) < o.TR_MIN_DISTINCT_WORDS) return [];
  return chunksOf(tr, o.TR_CHUNK).slice(0, Math.ceil(o.TR_CHARS / o.TR_CHUNK)).filter((c, i) => i === 0 || c.length >= 200);
}
/** Titles of the channel's latest uploads (the video itself is already excluded by fieldsFor), de-duplicated. */
export function uploadTitles(f, o = PARAMS) {
  return [...new Set((f.channelRecent ?? []).map((r) => clean(r.title)).filter(Boolean))].slice(0, o.CH_UPLOADS);
}

// ───────────────────────── topic lookup ─────────────────────────

/** Shipping lexicon lookup: exact name, else the nearest name with cosine ≥ LEXICON_MIN_SIM. */
export function lexiconEntryFor(phrase, o = PARAMS, absent = null) {
  const name = clean(phrase).toLowerCase();
  const entries = LEXICON.map((e, i) => ({ e, i })).filter((x) => !absent?.has(x.i));
  const exact = entries.find((x) => x.e.names.some((n) => n.toLowerCase() === name));
  if (exact) return { index: exact.i, entry: exact.e, how: 'exact' };
  let best = { sim: -1, x: null };
  for (const x of entries) for (const n of x.e.names) { const sim = dot(E(phrase), E(n)); if (sim > best.sim) best = { sim, x }; }
  return best.sim >= o.LEXICON_MIN_SIM ? { index: best.x.i, entry: best.x.e, how: 'nearest' } : null;
}
/** Knowledge-base lookup: a name or alias equal to the phrase after norm(); else equal after fold(). No nearest neighbour. */
export function kbEntryFor(phrase, kb, absent = null) {
  const n = norm(phrase), f = fold(phrase);
  let folded = -1;
  for (let i = 0; i < kb.length; i++) {
    if (absent?.has(i)) continue;
    const labels = [kb[i].name, ...(kb[i].aliases ?? [])];
    if (labels.some((l) => norm(l) === n)) return { index: i, entry: kb[i], how: 'exact' };
    if (folded < 0 && labels.some((l) => fold(l) === f)) folded = i;
  }
  return folded >= 0 ? { index: folded, entry: kb[folded], how: 'fold' } : null;
}
/**
 * Unknown-topic simulation: every knowledge-base and lexicon entry that any of the phrases matches by the rules above
 * (repeated until nothing matches); with `rho`, also every entry with a name or alias at cosine ≥ rho to any phrase.
 */
export async function entriesMatching(phrases, kb, rho = null) {
  await embedAll([...phrases, ...LEXICON.flatMap((e) => e.names)]);
  const out = { kb: new Set(), lexicon: new Set() };
  for (const p of phrases) {
    for (;;) { const m = lexiconEntryFor(p, PARAMS, out.lexicon); if (!m) break; out.lexicon.add(m.index); }
    for (;;) { const m = kbEntryFor(p, kb, out.kb); if (!m) break; out.kb.add(m.index); }
  }
  if (rho !== null) {
    await embedAll(kb.flatMap((e) => [e.name, ...(e.aliases ?? [])]));
    const pv = phrases.map((p) => E(p));
    const near = (labels) => labels.some((l) => { const v = E(l); return pv.some((p) => dot(p, v) >= rho); });
    kb.forEach((e, i) => { if (near([e.name, ...(e.aliases ?? [])])) out.kb.add(i); });
    LEXICON.forEach((e, i) => { if (near(e.names)) out.lexicon.add(i); });
  }
  return out;
}

// ───────────────────────── numeric helpers ─────────────────────────

function topMean(values, k) {
  const sorted = Float32Array.from(values).sort();
  const n = Math.min(k, sorted.length);
  let sum = 0;
  for (let i = 1; i <= n; i++) sum += sorted[sorted.length - i];
  return n ? sum / n : 0;
}
const pack = (vectors) => { const flat = new Float32Array(vectors.length * DIMS); vectors.forEach((v, i) => flat.set(v, i * DIMS)); return { flat, n: vectors.length }; };
function simsTo(vec, { flat, n }) {
  const out = new Float32Array(n);
  for (let i = 0, o = 0; i < n; i++, o += DIMS) { let s = 0; for (let d = 0; d < DIMS; d++) s += vec[d] * flat[o + d]; out[i] = s; }
  return out;
}
function unitMean(vectors) {
  if (!vectors.length) return null;
  const out = new Float32Array(DIMS);
  for (const v of vectors) for (let i = 0; i < DIMS; i++) out[i] += v[i];
  let n = 0; for (let i = 0; i < DIMS; i++) n += out[i] * out[i];
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < DIMS; i++) out[i] /= n;
  return out;
}
/** Per-dimension symmetric int8 quantisation (what the shipped knowledge-base name vectors use). */
function int8(v) {
  let m = 0; for (const x of v) m = Math.max(m, Math.abs(x));
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = Math.round((v[i] / m) * 127) * (m / 127);
  return out;
}
const quantileOf = (xs, q) => { const s = Float64Array.from(xs).sort(); const pos = q * (s.length - 1); const lo = Math.floor(pos), hi = Math.ceil(pos); return s[lo] + (s[hi] - s[lo]) * (pos - lo); };

/** Raw crowd values are a pure function of (vector, cohort, K): cached across scorer builds to keep the ablations fast. */
const CROWD_CACHE = new Map();

/** Comment-evidence floor for the (not shipped) comments rescue: 99.5th percentile of comment evidence on the null cohort (lab/x13-comments-floor.mjs). */
const COMMENT_FLOOR = 3.1;

/** Scorers built most recently, per tier (so that the report code can read explain() for the band statistics). */
export const LAST = new Map();

// ───────────────────────── the scorer ─────────────────────────

/**
 * options: any PARAMS override, plus switches used only for the ablation / stress tables:
 *   useLexicon, useKb, useCategory, useTags, useDescription, useChannel, useTranscript   (default true)
 *   unknown: null | 'matched' | number (rho)   remove matched entries from the knowledge base and the lexicon
 *   calibration: 'local' (default) | 'z'       'z' = today's z-score + contrast penalty, for the ablation table only
 *   int8: true                                  quantise the knowledge-base name vectors as the shipped asset would be
 *   channelOnWatch: true                        NOT part of the pipeline: carry the card's channel lift over to the watch page
 *   comments: { take, floor, band }             NOT part of the pipeline: rescue-only comment evidence, to show what it adds
 */
export function makeScorerWith(options = {}) {
  const o = { ...PARAMS, ...options };
  return async function makeScorer({ videos, phrases, tier, channels, kb }) {
    await embedAll([...REFERENCE_CORPUS, ...phrases, ...LEXICON.flatMap((e) => [...e.names, ...e.terms]), ...kb.map((e) => e.name)]);
    const removed = o.unknown ? await entriesMatching(phrases, kb, o.unknown === 'matched' ? null : o.unknown) : { kb: null, lexicon: null };
    const reference = REFERENCE_CORPUS.map((t) => E(t));
    const refPack = pack(reference);
    const cohortIdx = kb.map((e, i) => i).filter((i) => kb[i].name && !removed.kb?.has(i));
    const cohort = pack(cohortIdx.map((i) => (o.int8 ? int8(E(kb[i].name)) : E(kb[i].name))));
    const cacheKey = `${o.CROWD_K}|${o.int8 ? 'q' : 'f'}|${cohortIdx.length}|${removed.kb ? [...removed.kb].sort((a, b) => a - b).join(',') : ''}`;
    if (!CROWD_CACHE.has(cacheKey)) CROWD_CACHE.set(cacheKey, new Map());
    const rawCrowdCache = CROWD_CACHE.get(cacheKey);
    const rawCrowd = (vec) => { let c = rawCrowdCache.get(vec); if (c === undefined) { c = topMean(simsTo(vec, cohort), o.CROWD_K); rawCrowdCache.set(vec, c); } return c; };
    // The floor follows the shipped knowledge base: a constant in the product (0.3725), recomputed here because the
    // unknown-topic simulation ships a smaller knowledge base.
    const floorAt = (q) => quantileOf(reference.map(rawCrowd), q);
    // (ablation only: without a floor the excess is measured from the same reference point, but may be negative)
    const crowdFloor = o.W_CROWD === 0 ? 0 : floorAt(o.CROWD_FLOOR_Q ?? PARAMS.CROWD_FLOOR_Q);
    const wCeiling = o.W_CEILING ?? o.W, wCrowd = o.W_CROWD ?? o.W; // one constant in the product; split only for the ablation table
    const excess = (vec) => (wCrowd ? (o.CROWD_FLOOR_Q === null ? rawCrowd(vec) - crowdFloor : Math.max(0, rawCrowd(vec) - crowdFloor)) : 0);

    // topics: lexicon first, else knowledge-base exact name/alias, else the name alone
    const specsOf = new Map();
    for (const phrase of phrases) {
      const specs = [{ kind: 'name', text: phrase, label: phrase }];
      let source = 'name only';
      const lex = o.useLexicon !== false ? lexiconEntryFor(phrase, o, removed.lexicon) : null;
      if (lex) { source = `lexicon: ${lex.entry.names[0]}`; for (const t of lex.entry.terms) specs.push({ kind: 'term', text: t, label: t }); }
      else if (o.useKb !== false) {
        const m = kbEntryFor(phrase, kb, removed.kb);
        if (m) {
          source = `kb: ${m.entry.name}`;
          const seen = new Set([norm(phrase)]);
          for (const t of m.entry.terms.slice(0, o.KB_MAX_TERMS)) {
            if (seen.has(norm(t))) continue;
            seen.add(norm(t));
            specs.push({ kind: 'term', text: `${phrase}: ${t}`, label: t });
          }
        }
      }
      specsOf.set(phrase, { specs, source });
    }
    await embedAll([...specsOf.values()].flatMap((s) => s.specs.map((x) => x.text)));
    const models = new Map();
    for (const [phrase, { specs, source }] of specsOf) {
      const anchors = specs.map((s) => {
        const vec = E(s.text);
        const sims = simsTo(vec, refPack);
        const a = { ...s, vec, ceiling: topMean(sims, o.CEILING_K) };
        if (o.calibration === 'z') { let mu = 0; for (const x of sims) mu += x; mu /= sims.length; let sd = 0; for (const x of sims) sd += (x - mu) ** 2; a.mu = mu; a.sd = Math.max(Math.sqrt(sd / sims.length), 0.03); a.sims = sims; }
        return a;
      });
      const nTerms = anchors.length - 1;
      const model = { phrase, source, anchors, nTerms, termPenalty: o.TERM_LOG * Math.log2(1 + nTerms) };
      if (o.calibration === 'z') {
        const onTopic = new Array(reference.length).fill(false);
        for (const a of anchors) a.sims.forEach((x, i) => { if ((x - a.mu) / a.sd >= 2) onTopic[i] = true; });
        model.background = reference.filter((_, i) => !onTopic[i]);
      }
      models.set(phrase, model);
    }

    // videos: only what the tier provides
    const F = new Map(videos.map((v) => [v.videoId, fieldsFor(v, tier, channels)]));
    const V = new Map();
    const texts = [];
    for (const v of videos) {
      const f = F.get(v.videoId);
      const isWatch = f.description !== undefined; // the watch page is open
      const rec = {
        isWatch,
        card: cardText(f),
        watch: isWatch ? watchTexts(f, o) : [],
        // the channel feed is only ever consulted for feed cards
        uploads: (!isWatch || o.channelOnWatch) && o.useChannel !== false && f.channelRecent !== undefined ? uploadTitles(f, o) : null,
        chunks: isWatch && o.useTranscript !== false && typeof f.transcript === 'string' ? transcriptChunks(f, o) : null,
        comments: isWatch && o.comments && Array.isArray(f.comments) ? f.comments.map((c) => clean(c.text)).filter(Boolean).slice(0, o.comments.take) : null,
      };
      V.set(v.videoId, rec);
      texts.push(rec.card, ...rec.watch.map((t) => t.text), ...(rec.uploads ?? []), ...(rec.chunks ?? []), ...(rec.comments ?? []));
    }
    await embedAll(texts);
    for (const rec of V.values()) rec.centroid = rec.chunks?.length ? unitMean(rec.chunks.map((c) => E(c))) : null;

    /** S(x) for one vector and one topic: { score, anchor } (anchor = the term behind the score, or null for the name). */
    const memo = new Map();
    const S = (vec, model) => {
      let byModel = memo.get(model);
      if (!byModel) memo.set(model, (byModel = new Map()));
      let r = byModel.get(vec);
      if (r) return r;
      let name = -Infinity, term = -Infinity, anchor = null;
      if (o.calibration === 'z') {
        let nearest = -1;
        for (const b of model.background) { const s = dot(vec, b); if (s > nearest) nearest = s; }
        for (const a of model.anchors) {
          const sim = dot(vec, a.vec);
          const z = (sim - a.mu) / a.sd - (0.5 * Math.max(0, nearest - sim)) / a.sd;
          if (a.kind === 'name') name = z; else if (z > term) { term = z; anchor = a.label; }
        }
        const blended = model.nTerms ? o.HINT * term + (1 - o.HINT) * name : -Infinity;
        r = blended > name ? { score: blended - model.termPenalty, anchor } : { score: name - model.termPenalty, anchor: null };
      } else {
        for (const a of model.anchors) {
          const local = dot(vec, a.vec) - wCeiling * (a.ceiling - o.CEILING_REF);
          if (a.kind === 'name') name = local; else if (local > term) { term = local; anchor = a.label; }
        }
        const blended = model.nTerms ? o.HINT * term + (1 - o.HINT) * name : -Infinity;
        const useTerm = blended > name;
        r = { score: ((useTerm ? blended : name) - wCrowd * excess(vec)) / o.UNIT - model.termPenalty, anchor: useTerm ? anchor : null };
      }
      byModel.set(vec, r);
      return r;
    };

    /**
     * Full account of one decision input. `tau` is the threshold in force (the user's strictness; PARAMS.tau by default):
     * both bands are centred on it.
     */
    const explain = (video, phrase, tau = o.tau) => {
      const rec = V.get(video.videoId), model = models.get(phrase);
      const c = S(E(rec.card), model);
      const out = { phrase, source: model.source, card: c.score, score: c.score, via: 'title', anchor: c.anchor };
      if (rec.isWatch && o.channelOnWatch && rec.uploads?.length && c.score >= tau - o.CH_BAND && c.score < tau) {
        // (measured, not shipped) a cached channel profile carried over to the watch page: the page starts from the lifted card score
        const best = rec.uploads.map((t) => S(E(t), model).score).sort((a, b) => b - a).slice(0, o.CH_TOP_K);
        const lifted = c.score + o.CH_WEIGHT * (best.reduce((a, b) => a + b, 0) / best.length - o.CH_BIAS - c.score);
        if (lifted > out.score) { out.score = lifted; out.via = 'title + channel'; }
      }
      for (const t of rec.watch) {
        const s = S(E(t.text), model);
        if (s.score - o.HANDICAP > out.score) { out.score = s.score - o.HANDICAP; out.via = t.via; out.anchor = s.anchor; }
      }
      out.base = out.score; // card score on a feed card, page score on a watch page
      if (!rec.isWatch) {
        // feed-card close call: the channel's recent uploads may lift the score, never lower it
        out.channelBand = out.base >= tau - o.CH_BAND && out.base < tau;
        if (out.channelBand && rec.uploads?.length) {
          const best = rec.uploads.map((t) => ({ title: t, score: S(E(t), model).score })).sort((a, b) => b.score - a.score).slice(0, o.CH_TOP_K);
          out.profile = best.reduce((a, b) => a + b.score, 0) / best.length - o.CH_BIAS;
          out.uploads = best.map((u) => u.title);
          const lifted = out.base + o.CH_WEIGHT * (out.profile - out.base);
          if (lifted > out.score) { out.score = lifted; out.lifted = true; }
        }
      } else {
        // watch-page close call: the start of the transcript is averaged in as a second opinion
        out.transcriptBand = Math.abs(out.base - tau) < o.TR_BAND;
        if (out.transcriptBand && rec.centroid) {
          out.transcript = S(rec.centroid, model).score;
          out.score = out.base + o.TR_BETA * (out.transcript - o.TR_NEUTRAL);
        }
        if (o.comments && rec.comments && rec.comments.length >= 3 && out.base < tau && out.base >= tau - o.comments.band) {
          const best = rec.comments.map((t) => S(E(t), model).score).sort((a, b) => b - a).slice(0, 3);
          const C = best.reduce((a, b) => a + b, 0) / best.length;
          if (C >= o.comments.floor) out.score = Math.max(out.score, C);
        }
      }
      return out;
    };
    const score = (video, phrase) => explain(video, phrase).score;
    score.explain = explain;
    score.label = (video, phrase, tau) => debugLabel(explain(video, phrase, tau));
    score.models = models;
    score.crowdFloor = crowdFloor;
    score.S = S;
    score.records = V;
    LAST.set(tier, score);
    return score;
  };
}

/** The debug label shown next to a decision (format: PIPELINE.md §9). */
export function debugLabel(x) {
  const f = (n) => n.toFixed(2);
  let s = `${f(x.score)} ${x.phrase} [${x.source}]: ${x.via} ${f(x.base)}${x.anchor ? ` via "${x.anchor}"` : ''}`;
  if (x.lifted) s += `; channel lift, profile ${f(x.profile)} from ${x.uploads.map((t) => `"${t}"`).join(', ')}`;
  if (x.transcript !== undefined) s += `; transcript ${f(x.transcript)} → ${x.score >= x.base ? '+' : '−'}${f(Math.abs(x.score - x.base))}`;
  return s;
}

/** Harness contract. */
export const makeScorer = makeScorerWith();

// ───────────────────────── measurement (labels are used below this line only) ─────────────────────────

const meanOf = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const P = (x) => pct(x).padStart(6);

function tasksOf(score, { videos, topics }, phrasings = [0, 1, 2]) {
  const tasks = [];
  for (const topic of topics) {
    const usable = videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const i of phrasings) { const phrase = topic.phrasings[i % topic.phrasings.length]; tasks.push({ topic: topic.key, phrasing: i, phrase, labels, scores: usable.map((v) => score(v, phrase)) }); }
  }
  return tasks;
}
const f1At = (tasks, tau) => meanOf(tasks.map((t) => prf(t.scores, t.labels, tau).f1));
const mapOf = (tasks) => meanOf(tasks.map((t) => averagePrecision(t.scores, t.labels)));
function tauGrid(tasks) {
  const all = tasks.flatMap((t) => t.scores).filter(Number.isFinite).sort((a, b) => a - b);
  const set = new Set();
  for (let q = 0.5; q <= 0.999; q += 0.0025) set.add(all[Math.min(all.length - 1, Math.floor(q * all.length))]);
  return [...set];
}
/** cvMacroF1 averaged over every balanced split of the topics (the harness uses one split, which is noisy). */
function allSplitCv(tasks) {
  const T = tauGrid(tasks);
  const keys = [...new Set(tasks.map((t) => t.topic))];
  const Fm = keys.map((k) => T.map((tau) => f1At(tasks.filter((t) => t.topic === k), tau)));
  const n = keys.length, half = n >> 1, out = [];
  if (n < 2 || n > 16) return NaN;
  for (let mask = 0; mask < 1 << n; mask++) {
    let bits = 0; for (let i = 0; i < n; i++) bits += (mask >> i) & 1;
    if (bits !== half) continue;
    let best = -1, bj = 0;
    for (let j = 0; j < T.length; j++) { let s = 0; for (let i = 0; i < n; i++) if ((mask >> i) & 1) s += Fm[i][j]; if (s > best) { best = s; bj = j; } }
    let test = 0; for (let i = 0; i < n; i++) if (!((mask >> i) & 1)) test += Fm[i][bj];
    out.push(test / (n - half));
  }
  return meanOf(out);
}
function bestF1(tasks) { let best = { f1: -1, tau: 0 }; for (const tau of tauGrid(tasks)) { const f = f1At(tasks, tau); if (f > best.f1) best = { f1: f, tau }; } return best; }
function personaRows(score, data, params) {
  const decide = (video, persona) => resolve({ allow: persona.allowPhrases.map((p) => score(video, p)), block: persona.blockPhrases.map((p) => score(video, p)) }, params);
  return evaluatePersonas(decide, { videos: data.videos, topics: data.topics, personas: data.personas });
}
const slice = (rows, f) => { const r = rows.filter(f); return { acc: meanOf(r.map((x) => x.accuracy)), shown: meanOf(r.map((x) => x.wronglyShown)), hidden: meanOf(r.filter((x) => x.shouldShow > 0).map((x) => x.wronglyHidden)) }; };

/** One line per tier: fixed-threshold topic metrics, fixed-parameter persona metrics, and the weakest slice. */
async function fixedRow(name, make, tier, data, kb, params = PARAMS) {
  const raw = await make({ videos: data.videos, phrases: [...new Set(data.topics.flatMap((t) => t.phrasings))], tier, channels: data.channels, kb });
  const m = new Map();
  const score = (v, p) => { const k = `${v.videoId}\u0000${p}`; let s = m.get(k); if (s === undefined) { s = raw(v, p); m.set(k, s); } return s; };
  const tasks = tasksOf(score, data);
  const pr = personaRows(score, data, params);
  const halves = [...new Set(data.personas.map((p) => p.half))];
  const ph = [0, 1, 2].map((i) => ({ f1: f1At(tasks.filter((t) => t.phrasing === i), params.tau), map: mapOf(tasks.filter((t) => t.phrasing === i)), ...slice(pr.perPersona, (x) => x.phrasing === i) }));
  const hv = halves.map((h) => ({ half: h, ...slice(pr.perPersona, (x) => x.half === h) }));
  const best = bestF1(tasks);
  return { name, tier, raw, score, tasks, mAP: mapOf(tasks), f1: f1At(tasks, params.tau), best, cvAll: allSplitCv(tasks), acc: pr.accuracy, shown: pr.wronglyShown, hidden: pr.wronglyHidden, ph, hv, worstPhF1: Math.min(...ph.map((x) => x.f1)), worstAcc: Math.min(...ph.map((x) => x.acc), ...hv.map((x) => x.acc)) };
}
const fmtRow = (r) => `${r.name.slice(0, 42).padEnd(42)} ${r.tier.padEnd(16)} ${P(r.mAP)} ${P(r.f1)} ${P(r.worstPhF1)} ${P(r.best.f1)}@${r.best.tau.toFixed(2)} ${P(r.cvAll)} | ${P(r.acc)} ${P(r.shown)} ${P(r.hidden)} ${P(r.worstAcc)}`;
const ROW_HEADER = `${'variant'.padEnd(42)} ${'tier'.padEnd(16)}    mAP F1@tau worstPh  best F1@tau*  cvAll | pers.acc  shown hidden worst slice`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
  const split = arg('--split') ?? 'dev';
  const quick = process.argv.includes('--quick');
  const TIERS = ['card', 'card+channel', 'watch', 'watch+transcript', 'watch+all'];
  const { loadKB } = await import('../../lib/run.mjs');
  const kb = loadKB();

  // 1. the harness report with the FIXED constants
  console.log(`PARAMS ${JSON.stringify(PARAMS)}`);
  await report(`integrate-robustness: fixed constants (tau ${PARAMS.tau}, margin ${PARAMS.margin})`, makeScorer, { params: PARAMS, resolve, tiers: TIERS, split });
  // 2. for reference: the harness's own cross-validated persona numbers (threshold and margin tuned on the other persona half)
  await report('integrate-robustness: harness cross-validation, for reference', makeScorer, { resolve, tiers: TIERS, split });

  const data = loadSplit(split);
  // 3. fixed-threshold view, per phrasing index and per persona half
  console.log(`\n=== fixed constants, tau ${PARAMS.tau}: topic F1 at the fixed threshold, weakest phrasing, tuned optimum, all-split cv | personas ===`);
  console.log(ROW_HEADER);
  const rows = [];
  for (const tier of TIERS) { const r = await fixedRow('final pipeline', makeScorer, tier, data, kb); rows.push(r); console.log(fmtRow(r)); }
  {
    const m = rows[0].raw.models, count = {};
    for (const x of m.values()) { const k = x.source.split(':')[0]; count[k] = (count[k] ?? 0) + 1; }
    console.log(`\ntopic representation of the ${m.size} typed phrasings: ${Object.entries(count).map(([k, v]) => `${k} ${v}`).join(', ')}; crowd floor ${rows[0].raw.crowdFloor.toFixed(4)}`);
    for (const t of data.topics) console.log(`  ${t.key.padEnd(20)} ${t.phrasings.map((p) => `${p} [${m.get(p).source}${m.get(p).nTerms ? `, ${m.get(p).nTerms} terms` : ''}]`).join(' | ')}`);
  }
  console.log(`\n=== per phrasing index (topic: mAP, F1 at tau | personas: accuracy, wrongly shown, wrongly hidden) and per persona half ===`);
  for (const r of rows) {
    console.log(`${r.tier.padEnd(16)} ${r.ph.map((x, i) => `ph${i}: mAP ${P(x.map)} F1 ${P(x.f1)} acc ${P(x.acc)} sh ${P(x.shown)} hid ${P(x.hidden)}`).join(' | ')}`);
    console.log(`${''.padEnd(16)} ${r.hv.map((x) => `half ${x.half}: acc ${P(x.acc)} sh ${P(x.shown)} hid ${P(x.hidden)}`).join(' | ')}`);
  }

  // 4. how often each request would be made at the default threshold
  console.log(`\n=== requests at the default threshold (share of video × persona-variant decisions with a listed topic inside the band) ===`);
  const PV = withPhrasings(data.personas, data.topics);
  for (const [tier, flag, what] of [['card+channel', 'channelBand', 'channel feed (feed card)'], ['watch+transcript', 'transcriptBand', 'transcript (watch page)']]) {
    const sc = rows.find((r) => r.tier === tier).raw;
    let need = 0, tot = 0, pairs = 0, pairTot = 0, changed = 0, flips = 0;
    const perPersona = [];
    for (const p of PV) {
      let n = 0;
      for (const v of data.videos) { tot++; if ([...p.allowPhrases, ...p.blockPhrases].some((ph) => sc.explain(v, ph)[flag])) { need++; n++; } }
      perPersona.push(n / data.videos.length);
    }
    for (const v of data.videos) for (const ph of new Set(data.topics.flatMap((t) => t.phrasings))) { pairTot++; const e = sc.explain(v, ph); if (e[flag]) pairs++; if (e.score !== e.base) changed++; if ((e.score >= PARAMS.tau) !== (e.base >= PARAMS.tau)) flips++; }
    console.log(`${what.padEnd(26)} ${P(need / tot)} of decisions (per persona variant: min ${P(Math.min(...perPersona))} max ${P(Math.max(...perPersona))}); ${P(pairs / pairTot)} of video × topic pairs in the band; score changed for ${P(changed / pairTot)}, side of the threshold changed for ${P(flips / pairTot)}`);
  }

  // 5. unknown topics: every entry any phrasing of the evaluated topics matches is removed from the knowledge base and the lexicon
  console.log(`\n=== unknown topics ===`);
  console.log(ROW_HEADER);
  for (const [name, unknown] of [['matched entries removed (KB + lexicon)', 'matched'], ['every entry at cosine ≥ 0.7 removed', 0.7], ['every entry at cosine ≥ 0.5 removed', 0.5]]) {
    for (const tier of TIERS.slice(0, quick ? 1 : 4)) console.log(fmtRow(await fixedRow(name, makeScorerWith({ unknown }), tier, data, kb)));
  }

  // 6. ablations: each component removed from the final pipeline in turn (constants not re-tuned)
  if (!quick) {
    console.log(`\n=== ablations (difference to the final pipeline in points: F1@tau / weakest-phrasing F1 / persona accuracy / weakest persona slice) ===`);
    // rows marked `rescale` change the score scale, so they are judged at their OWN best threshold (chosen with labels on
    // the card and watch tiers together: optimistic for the ablated variant), with both bands re-centred on it.
    const ABL = [
      ['knowledge-base terms (lexicon only)', { useKb: false }],
      ['lexicon (knowledge base only)', { useLexicon: false }],
      ['all term anchors (name only)', { useKb: false, useLexicon: false }],
      ['term offset (TERM_LOG 0)', { TERM_LOG: 0 }],
      ['crowd floor (crowd centred but not clipped)', { CROWD_FLOOR_Q: null }],
      ['crowd neighbourhood 10 → 40', { CROWD_K: 40 }, { rescale: true }],
      ['crowd term (ceiling only)', { W_CROWD: 0 }, { rescale: true }],
      ['ceiling term (crowd only)', { W_CEILING: 0 }, { rescale: true }],
      ['local scaling → today\'s z-score + contrast', { calibration: 'z' }, { rescale: true }],
      ['category text', { useCategory: false }, { only: ['watch', 'watch+transcript'] }],
      ['tags text', { useTags: false }, { only: ['watch', 'watch+transcript'] }],
      ['description text', { useDescription: false }, { only: ['watch', 'watch+transcript'] }],
      ['watch handicap (0)', { HANDICAP: 0 }, { only: ['watch', 'watch+transcript'] }],
      ['channel lift', { useChannel: false }, { only: ['card+channel'] }],
      ['channel bias (0)', { CH_BIAS: 0 }, { only: ['card+channel'] }],
      ['channel band (lift at any score)', { CH_BAND: 1e9 }, { only: ['card+channel'] }],
      ['transcript second opinion', { useTranscript: false }, { only: ['watch+transcript'] }],
      ['transcript band (second opinion at any score)', { TR_BAND: 1e9 }, { only: ['watch+transcript'] }],
      ['blacklist margin 0 → 0.25', {}, { params: { ...PARAMS, margin: 0.25 } }],
      ['int8 knowledge-base name vectors (shipped form)', { int8: true }],
      ['ADD the card\'s channel lift on the watch page', { channelOnWatch: true }, { only: ['watch+all'] }],
      ['ADD comments rescue to the watch page', { comments: { take: 12, floor: COMMENT_FLOOR, band: 1.0 } }, { only: ['watch+comments'] }],
      ['ADD comments rescue on top of the transcript', { comments: { take: 12, floor: COMMENT_FLOOR, band: 1.0 } }, { only: ['watch+all'] }],
    ];
    const ATIERS = ['card', 'card+channel', 'watch', 'watch+transcript'];
    const baseBy = new Map(rows.map((r) => [r.tier, r]));
    baseBy.set('watch+comments', await fixedRow('final pipeline', makeScorer, 'watch+comments', data, kb));
    const d = (a, b) => `${((a - b) * 100 >= 0 ? '+' : '') + ((a - b) * 100).toFixed(1)}`.padStart(5);
    console.log(`${'removed'.padEnd(52)} ${ATIERS.map((t) => t.padEnd(25)).join('')}`);
    for (const [name, opts, extra = {}] of ABL) {
      let cfg = { ...opts }, params = extra.params ?? PARAMS, note = '';
      if (extra.rescale) {
        const c = await fixedRow('', makeScorerWith({ ...cfg, useChannel: false, useTranscript: false }), 'card', data, kb), w = await fixedRow('', makeScorerWith({ ...cfg, useChannel: false, useTranscript: false }), 'watch', data, kb);
        let best = -1, tau = PARAMS.tau;
        for (let t = 0; t <= 8.001; t += 0.05) { const f = f1At(c.tasks, t) + f1At(w.tasks, t); if (f > best) { best = f; tau = t; } }
        cfg = { ...cfg, tau, TR_NEUTRAL: tau - (PARAMS.tau - PARAMS.TR_NEUTRAL) };
        params = { ...PARAMS, tau };
        note = ` (own tau ${tau.toFixed(2)})`;
      }
      const tiers = name.startsWith('ADD') ? extra.only : ATIERS;
      const cells = [];
      for (const tier of tiers) {
        if (extra.only && !extra.only.includes(tier)) { cells.push(''.padEnd(25)); continue; }
        const r = await fixedRow(name, makeScorerWith(cfg), tier, data, kb, params), b = baseBy.get(tier);
        cells.push(`${d(r.f1, b.f1)} ${d(r.worstPhF1, b.worstPhF1)} ${d(r.acc, b.acc)} ${d(r.worstAcc, b.worstAcc)}`.padEnd(25));
      }
      console.log(`${(name + note).slice(0, 52).padEnd(52)} ${name.startsWith('ADD') ? `${tiers[0]} with versus without it: ` : ''}${cells.join('')}`);
    }
  }

  // 7. every constant perturbed by ±30 %
  if (process.argv.includes('--perturb')) {
    console.log(`\n=== constants perturbed by −30 % / +30 % (F1@tau and persona accuracy; tiers card, card+channel, watch, watch+transcript) ===`);
    const baseRows = rows.slice(0, 4);
    const line = (name, rs) => console.log(`${name.padEnd(34)} ${rs.map((r) => `${P(r.f1)} ${P(r.acc)} ${P(r.worstAcc)}`).join(' | ')}`);
    line('final pipeline', baseRows);
    const worst = baseRows.map((r) => ({ f1: r.f1, acc: r.acc, worstAcc: r.worstAcc }));
    const KEYS = ['W', 'CEILING_K', 'CROWD_K', 'CROWD_FLOOR_Q', 'HINT', 'TERM_LOG', 'HANDICAP', 'DESCRIPTION_CHARS', 'CH_BAND', 'CH_WEIGHT', 'CH_BIAS', 'CH_TOP_K', 'CH_UPLOADS', 'TR_BAND', 'TR_BETA', 'TR_NEUTRAL', 'TR_CHARS'];
    for (const key of KEYS) for (const factor of [0.7, 1.3]) {
      let value = PARAMS[key] * factor;
      if (['CEILING_K', 'CROWD_K', 'CH_TOP_K', 'CH_UPLOADS', 'DESCRIPTION_CHARS'].includes(key)) value = Math.round(value);
      if (key === 'TR_NEUTRAL') value = PARAMS.tau - (PARAMS.tau - PARAMS.TR_NEUTRAL) * factor; // the offset below tau is the constant
      if (key === 'TR_CHARS') value = factor < 1 ? 1200 : 2400; // whole chunks
      const rs = [];
      for (const tier of ['card', 'card+channel', 'watch', 'watch+transcript']) rs.push(await fixedRow(key, makeScorerWith({ [key]: value }), tier, data, kb));
      rs.forEach((r, i) => { worst[i].f1 = Math.min(worst[i].f1, r.f1); worst[i].acc = Math.min(worst[i].acc, r.acc); worst[i].worstAcc = Math.min(worst[i].worstAcc, r.worstAcc); });
      line(`${key} ${PARAMS[key]} → ${Number(value.toFixed(3))}`, rs);
    }
    for (const dt of [-0.3, -0.15, 0.15, 0.3]) {
      // the threshold itself: the bands and the neutral point move with it, as they do when the user moves the slider
      const rs = [];
      for (const tier of ['card', 'card+channel', 'watch', 'watch+transcript']) rs.push(await fixedRow('tau', makeScorerWith({ tau: PARAMS.tau + dt }), tier, data, kb, { ...PARAMS, tau: PARAMS.tau + dt }));
      line(`tau ${PARAMS.tau} → ${(PARAMS.tau + dt).toFixed(2)} (slider)`, rs);
    }
    line('worst over ±30 % perturbations', worst);
  }
}
