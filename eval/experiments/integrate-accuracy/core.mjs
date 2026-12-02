/**
 * integrate-accuracy — the building blocks of the combined pipeline.
 *
 *   buildParts(ctx, structure)  →  parts(video, phrase)  : every per-text score the tier allows, on one scale
 *   combine(parts, P)           →  { score, ... }        : the order of operations with the constants in P
 *
 * final.mjs binds both with the fixed constants; the lab scripts sweep `combine` without re-embedding anything.
 * Nothing here reads labels, sourceKind or split; videos are only read through fieldsFor(video, tier, channels).
 */
import { LEXICON as SHIPPED_LEXICON } from '../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../src/engine/reference-corpus.ts';
import { fieldsFor } from '../../lib/data.mjs';
import { DIMS, E, dot, embedAll } from '../../lib/embed.mjs';

// ───────────────────────────── text recipes ─────────────────────────────
export const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
/** "#PythonForBeginners" → "Python For Beginners" */
export const hashtagWords = (h) => clean(String(h).replace(/^#/, '').replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2'));
export const cardText = (f) => (clean(f.channel) ? `${clean(f.title)} — ${clean(f.channel)}` : clean(f.title));

/** Watch-only texts. Each is omitted when its field is empty. */
export function watchTexts(f, { descriptionChars = 600, maxTags = 40 } = {}) {
  const card = cardText(f);
  const out = {};
  const category = clean(f.category);
  if (category) out.category = `${category}: ${card}`;
  const tags = (f.tags ?? []).map(clean).filter(Boolean).slice(0, maxTags);
  const hashtags = (f.hashtags ?? []).map(hashtagWords).filter(Boolean);
  const tagText = [...tags, ...hashtags].join(', ');
  if (tagText) out.tags = `${card}. ${tagText}`;
  const description = clean(f.description).slice(0, descriptionChars).trim();
  if (description) out.description = `${card}. ${description}`;
  return out;
}

/** Channel uploads: cleaned titles, de-duplicated (case-insensitive), first `uploads` kept. The video itself is already excluded by fieldsFor. */
export function uploadTitles(f, { uploads = 15 } = {}) {
  const seen = new Set();
  const out = [];
  for (const r of f.channelRecent ?? []) {
    const t = clean(r.title);
    const key = t.toLowerCase();
    if (!t || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
    if (out.length >= uploads) break;
  }
  return out;
}

export const distinctWords = (text) => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)).size;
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
/** Transcript chunks: first `chars` characters (whitespace collapsed), 600-character chunks, trailing fragment < 200 dropped; [] when there is no usable speech. */
export function transcriptChunks(f, { chars = 1200, chunk = 600, minDistinct = 50 } = {}) {
  const tr = clean(f.transcript).slice(0, chars);
  if (!tr || distinctWords(tr) < minDistinct) return [];
  return chunksOf(tr, chunk).filter((p, i) => i === 0 || p.length >= 200);
}
export function commentTexts(f, { take = 12 } = {}) {
  return (f.comments ?? []).map((c) => clean(c.text)).filter(Boolean).slice(0, take);
}

// ───────────────────────────── topic lookup ─────────────────────────────
export const norm = (s) => clean(s).toLowerCase().replace(/[’']/g, "'").replace(/&/g, 'and');
export const fold = (s) => norm(s).split(' ').map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ');

/** Shipping lexicon lookup: exact name (case-insensitive), else nearest lexicon name with cosine ≥ 0.85. Needs phrase and lexicon names embedded. */
export function lexiconLookup(phrase, lexicon, minSim = 0.85) {
  const name = clean(phrase).toLowerCase();
  const exact = lexicon.find((e) => e.names.some((n) => n.toLowerCase() === name));
  if (exact) return { entry: exact, how: 'lexicon' };
  let best = { sim: -1, entry: null };
  for (const entry of lexicon) for (const n of entry.names) {
    const sim = dot(E(phrase), E(n));
    if (sim > best.sim) best = { sim, entry };
  }
  return best.sim >= minSim ? { entry: best.entry, how: 'lexicon~' } : null;
}

/** Knowledge-base exact lookup: normalised name or alias, else plural-folded name or alias. First entry wins. */
export function kbIndex(kb) {
  const exact = new Map(), folded = new Map();
  kb.forEach((e, id) => { for (const l of [e.name, ...(e.aliases ?? [])]) if (!exact.has(norm(l))) exact.set(norm(l), id); });
  kb.forEach((e, id) => { for (const l of [e.name, ...(e.aliases ?? [])]) if (!folded.has(fold(l))) folded.set(fold(l), id); });
  return { exact, folded };
}
export function kbLookup(phrase, kb, index) {
  let id = index.exact.get(norm(phrase));
  if (id === undefined) id = index.folded.get(fold(phrase));
  return id === undefined ? null : { entry: kb[id], id, how: 'kb' };
}

/** phrase → anchor specs [{ kind: 'name' | 'term', text, label }] and the source of the terms. */
export function anchorSpecs(phrase, { lexicon, kb, index, useLexicon = true, useKb = true, ctxTerms = true, maxTerms = 16 }) {
  const specs = [{ kind: 'name', text: phrase, label: phrase }];
  const lex = useLexicon ? lexiconLookup(phrase, lexicon) : null;
  if (lex) {
    for (const t of lex.entry.terms) specs.push({ kind: 'term', text: t, label: t });
    return { specs, source: lex.how };
  }
  const hit = useKb ? kbLookup(phrase, kb, index) : null;
  if (hit) {
    const seen = new Set([norm(phrase)]);
    for (const t of hit.entry.terms.slice(0, maxTerms)) {
      if (seen.has(norm(t))) continue;
      seen.add(norm(t));
      specs.push({ kind: 'term', text: ctxTerms ? `${phrase}: ${t}` : t, label: t });
    }
    return { specs, source: `kb:${hit.entry.name}` };
  }
  return { specs, source: 'name' };
}

// ───────────────────────────── vector helpers ─────────────────────────────
export function topMean(values, k) {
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
export function unitMean(vectors) {
  const out = new Float32Array(DIMS);
  for (const v of vectors) for (let i = 0; i < DIMS; i++) out[i] += v[i];
  let n = 0; for (let i = 0; i < DIMS; i++) n += out[i] * out[i];
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < DIMS; i++) out[i] /= n;
  return out;
}

// ───────────────────────────── the scorer's structure ─────────────────────────────
export const STRUCTURE = {
  W: 0.5,            // weight of each local-scaling term (CSLS)
  K_CEILING: 3,      // anchor ceiling = mean of its 3 largest cosines to the 123 reference titles
  K_CROWD: 10,       // text crowd = mean of its 10 largest cosines to the knowledge-base topic names
  HINT: 0.6,         // topic = max(name, HINT·bestTerm + (1 − HINT)·name)
  UNIT: 0.1,         // display scale: one unit = 0.1 cosine
  OFFSET: 4,         // display offset
  useLexicon: true,
  useKb: true,
  ctxTerms: true,
  maxTerms: 16,
  descriptionChars: 600,
  maxTags: 40,
  uploads: 15,
  transcriptChars: 1200,
  transcriptChunk: 600,
  minDistinct: 50,
  comments: 12,
  calibration: 'csls', // 'csls' | 'cos' (no local scaling) — for ablation only
  ceilingMode: 'anchor', // 'anchor' | 'topic' | 'drift'
  lexiconTermPenalty: 0, // cosine units, subtracted from the term branch
  kbTermPenalty: 0,
  driftWeight: 1,
  lexicon: null,       // override the shipped lexicon (unknown-topic test)
};

// process-wide caches: crowd per text depends only on (kb identity, K_CROWD)
const crowdCaches = new WeakMap();
const cohorts = new WeakMap();

/**
 * Embeds everything the tier allows and returns parts(video, phrase):
 *   { card, category?, tags?, description?, uploads?: number[] (sorted desc), transcript?: number, comments?: number[] (sorted desc),
 *     via: { card: label|null, ... } }
 * every number being the same text score:  OFFSET + (max(name, HINT·term + (1−HINT)·name) − W·crowd(text)) / UNIT,
 * with anchor-local similarity  cos(text, anchor) − W·ceiling(anchor).
 */
export async function buildParts({ videos, phrases, tier, channels, kb }, structure = {}) {
  const S = { ...STRUCTURE, ...structure };
  const lexicon = S.lexicon ?? SHIPPED_LEXICON;
  const fieldsOf = new Map(videos.map((v) => [v.videoId, fieldsFor(v, tier, channels)]));

  // 1. video-side texts
  const texts = new Map(); // videoId → { card, category?, tags?, description?, uploads?: string[], chunks?: string[], comments?: string[] }
  for (const [id, f] of fieldsOf) {
    const t = { card: cardText(f) };
    if ('description' in f) Object.assign(t, watchTexts(f, S));
    if ('channelRecent' in f) t.uploads = uploadTitles(f, S);
    if ('transcript' in f) t.chunks = transcriptChunks(f, { chars: S.transcriptChars, chunk: S.transcriptChunk, minDistinct: S.minDistinct });
    if ('comments' in f) t.comments = commentTexts(f, { take: S.comments });
    texts.set(id, t);
  }
  const videoTexts = [...texts.values()].flatMap((t) => [t.card, t.category, t.tags, t.description, ...(t.uploads ?? []), ...(t.chunks ?? []), ...(t.comments ?? [])]).filter(Boolean);

  // 2. topic anchors
  const names = kb.map((e) => e.name).filter(Boolean);
  await embedAll([...REFERENCE_CORPUS, ...phrases, ...lexicon.flatMap((e) => [...e.names, ...e.terms]), ...names, ...videoTexts]);
  const index = kbIndex(kb);
  const specsOf = new Map(phrases.map((p) => [p, anchorSpecs(p, { ...S, lexicon, kb, index })]));
  await embedAll([...specsOf.values()].flatMap((s) => s.specs.map((a) => a.text)));

  const reference = pack(REFERENCE_CORPUS.map((t) => E(t)));
  const models = new Map();
  for (const [phrase, { specs, source }] of specsOf) {
    const anchors = specs.map((a) => {
      const vector = E(a.text);
      return { ...a, vector, ceiling: S.calibration === 'csls' ? topMean(simsTo(vector, reference), S.K_CEILING) : 0 };
    });
    const model = { anchors, source, topicCeiling: 0, drift: 0, termPenalty: source === 'name' ? 0 : source.startsWith('kb') ? S.kbTermPenalty : S.lexiconTermPenalty };
    if (S.calibration === 'csls' && S.ceilingMode !== 'anchor') {
      // score of every reference title against the whole topic (name and terms blended), for a topic-level ceiling
      const simsOfAnchor = anchors.map((a) => simsTo(a.vector, reference));
      const blendedOver = (local) => {
        const out = new Float32Array(reference.n);
        for (let r = 0; r < reference.n; r++) {
          let name = -Infinity, term = -Infinity;
          anchors.forEach((a, i) => { const v = simsOfAnchor[i][r] - (local ? S.W * a.ceiling : 0); if (a.kind === 'name') name = Math.max(name, v); else term = Math.max(term, v); });
          out[r] = Number.isFinite(term) ? Math.max(name, S.HINT * term + (1 - S.HINT) * name) : name;
        }
        return out;
      };
      if (S.ceilingMode === 'topic') model.topicCeiling = topMean(blendedOver(false), S.K_CEILING);
      if (S.ceilingMode === 'drift') model.drift = S.driftWeight * (topMean(blendedOver(true), S.K_CEILING) - (1 - S.W) * anchors[0].ceiling);
    }
    models.set(phrase, model);
  }

  // 3. crowd per vector (cached per knowledge base)
  if (!cohorts.has(kb)) cohorts.set(kb, pack(names.map((n) => E(n))));
  const cohort = cohorts.get(kb);
  if (!crowdCaches.has(kb)) crowdCaches.set(kb, new Map());
  const crowdCache = crowdCaches.get(kb);
  const crowdOf = (key, vector) => {
    if (S.calibration !== 'csls') return 0;
    const k = `${S.K_CROWD}|${key}`;
    if (!crowdCache.has(k)) crowdCache.set(k, topMean(simsTo(vector, cohort), S.K_CROWD));
    return crowdCache.get(k);
  };

  // 4. per text: vector + crowd; transcript = centroid of its chunks
  const item = (text) => ({ vector: E(text), crowd: crowdOf(`t:${text}`, E(text)) });
  const items = new Map();
  for (const [id, t] of texts) {
    const it = { card: item(t.card) };
    for (const k of ['category', 'tags', 'description']) if (t[k]) it[k] = item(t[k]);
    if (t.uploads) it.uploads = t.uploads.map((u) => ({ ...item(u), title: u }));
    if (t.chunks?.length) { const c = unitMean(t.chunks.map((x) => E(x))); it.transcript = { vector: c, crowd: crowdOf(`c:${t.chunks.join('\u0001')}`, c) }; }
    if (t.comments) it.comments = t.comments.map((c) => ({ ...item(c), text: c }));
    items.set(id, it);
  }

  /** The text score and the term that won (null when the name alone won). */
  const scoreItem = (it, model) => {
    let name = -Infinity, term = -Infinity, via = null;
    const topicLevel = S.ceilingMode === 'topic';
    for (const a of model.anchors) {
      const local = dot(it.vector, a.vector) - (topicLevel ? 0 : S.W * a.ceiling);
      if (a.kind === 'name') { if (local > name) name = local; }
      else if (local > term) { term = local; via = a.label; }
    }
    const blended = S.HINT * term + (1 - S.HINT) * name - model.termPenalty;
    const useTerm = Number.isFinite(term) && blended > name;
    const topic = (useTerm ? blended : name) - S.W * model.topicCeiling - model.drift;
    return { score: S.OFFSET + (topic - S.W * it.crowd) / S.UNIT, via: useTerm ? via : null };
  };

  const probe = fieldsOf.values().next().value ?? {};
  const has = { watch: 'description' in probe, channel: 'channelRecent' in probe, transcript: 'transcript' in probe, comments: 'comments' in probe };
  const memo = new Map();
  const parts = (video, phrase) => {
    const key = `${video.videoId}\u0000${phrase}`;
    if (memo.has(key)) return memo.get(key);
    const it = items.get(video.videoId), model = models.get(phrase);
    const out = { via: {}, source: model.source, has };
    for (const k of ['card', 'category', 'tags', 'description', 'transcript']) if (it[k]) { const r = scoreItem(it[k], model); out[k] = r.score; out.via[k] = r.via; }
    if (it.uploads) {
      const scored = it.uploads.map((u) => ({ title: u.title, score: scoreItem(u, model).score })).sort((a, b) => b.score - a.score);
      out.uploads = scored.map((u) => u.score);
      out.via.uploads = scored[0]?.title ?? null;
    }
    if (it.comments) {
      const scored = it.comments.map((c) => ({ text: c.text, score: scoreItem(c, model).score })).sort((a, b) => b.score - a.score);
      out.comments = scored.map((c) => c.score);
      out.via.comments = scored[0]?.text ?? null;
    }
    memo.set(key, out);
    return out;
  };
  parts.models = models;
  parts.fields = (video) => fieldsOf.get(video.videoId);
  parts.texts = (video) => texts.get(video.videoId);
  return parts;
}

// ───────────────────────────── order of operations ─────────────────────────────
const meanTop = (sortedDesc, k) => { const n = Math.min(k, sortedDesc.length); let s = 0; for (let i = 0; i < n; i++) s += sortedDesc[i]; return n ? s / n : null; };

/**
 * One topic's score from its parts. Returns { score, card, watch, stage, via, ... } (everything the debug label needs).
 *
 * P = { tau,
 *       handicap,                         watch-only texts must beat the card text by this much
 *       useCategory,
 *       channel: { on, weight, topK, minUploads, offset, below, above },
 *       transcript: { on, beta, neutral, cap, below, above },
 *       comments: { on, floor, watchMin, top, min } }
 */
export function combine(p, P) {
  const out = { card: p.card, stage: 'card', via: p.via.card, field: 'title' };
  let s = p.card;

  // watch page: free fields
  const isWatch = p.has.watch;
  for (const k of ['category', 'tags', 'description']) {
    if (p[k] === undefined || (k === 'category' && P.useCategory === false) || P.drop?.includes(k)) continue;
    const v = p[k] - P.handicap;
    if (v > s) { s = v; out.field = k; out.via = p.via[k]; out.stage = 'watch'; }
  }
  out.base = s;

  // channel lift (one-sided average towards the channel profile), only inside the band around tau
  const C = P.channel;
  const channelAllowed = C?.on && p.uploads && (!isWatch || C.onWatch);
  if (channelAllowed && s >= P.tau - C.below && s < P.tau + C.above) {
    out.channelAsked = true;
    if (p.uploads.length >= (C.minUploads ?? 1)) {
      const profile = meanTop(p.uploads, C.topK) - (C.offset ?? 0);
      out.profile = profile;
      const lifted = s + C.weight * (profile - s);
      if (lifted > s) { s = lifted; out.lifted = true; }
    }
  }

  // transcript: a second opinion, averaged in, only inside the band around tau
  const T = P.transcript;
  if (T?.on && p.has.transcript && s >= P.tau - T.below && s < P.tau + T.above) {
    out.transcriptAsked = true;
    if (p.transcript !== undefined) { // undefined = no usable speech: exactly neutral
      out.transcript = p.transcript;
      out.beforeTranscript = s;
      s = s + T.beta * (Math.min(p.transcript, T.cap ?? Infinity) - T.neutral);
    }
  }

  // comments: rescue only
  const M = P.comments;
  if (M?.on && p.comments && s >= P.tau - M.below && s < P.tau) {
    out.commentsAsked = true;
    if (p.comments.length >= (M.min ?? 3)) {
      const c = meanTop(p.comments, M.top ?? 3);
      out.commentEvidence = c;
      if (c >= Math.max(P.tau, M.floor)) { s = Math.max(s, Math.min(c, s + (M.cap ?? Infinity))); out.rescued = true; }
    }
  }
  out.score = s;
  return out;
}

/** Whitelist/blacklist resolution: best match wins, the never-show list wins ties and near-ties. */
export function resolve({ allow, block }, { tau, margin = 0, tauBlockOnly = tau }) {
  const a = allow.length ? Math.max(...allow) : null;
  const b = block.length ? Math.max(...block) : -Infinity;
  if (a === null) return !(b >= tauBlockOnly);
  if (a < tau) return false;
  return a - b > margin;
}
