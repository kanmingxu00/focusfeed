/**
 * LAB ONLY (not the deliverable): a fully switchable version of the combined pipeline, split in two stages so that
 * sweeps are cheap:
 *
 *   features(ctx, cfg)  → per (video, phrase): the calibrated score of every piece of evidence
 *   combine(f, cfg)     → the final score for the tier
 *
 * Nothing here reads labels, sourceKind or split. Videos are read only through fieldsFor().
 */
import { LEXICON } from '../../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../../src/engine/reference-corpus.ts';
import { TIERS, fieldsFor } from '../../../lib/data.mjs';
import { DIMS, E, centroid, dot, embedAll } from '../../../lib/embed.mjs';

export const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
export const norm = (s) => clean(s).toLowerCase().replace(/[’']/g, "'").replace(/&/g, 'and');
export const fold = (s) => norm(s).split(' ').map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ');
const hashtagWords = (h) => clean(String(h).replace(/^#/, '').replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2'));

export const FEATURE_DEFAULTS = {
  // calibration
  Wc: 0.5, Kc: 3, ceiling: 'ref', // 'ref' | 'none'
  Wv: 0.5, Kv: 10, cohortEvery: 1, // crowd cohort = every n-th KB name
  hint: 0.6, unit: 0.1, offset: 4,
  // topic representation
  lexicon: true, lexNearest: 0.85, lexCtx: false,
  kbTerms: true, kbCtx: true, kbFold: true, kbFirst: false, maxTerms: 99,
  // term-inflation correction: 'none' | 'const' (termHandicap, cosine units) | 'drift' (mean uplift on the reference titles)
  // | 'driftq' (uplift of the top-Kc mean on the reference titles) | 'topic' (topic-level ceiling instead of per-anchor ceilings)
  termCal: 'none', termHandicap: 0, driftScale: 1,
  // texts
  descChars: 600, maxTags: 40, hashtags: true, comments: 12,
  // channel
  uploads: 15,
  // transcript
  trChars: 1200, trChunk: 600, trMinDistinct: 50, trMinChars: 0,
  // unknown-topic regime: drop every lexicon and KB entry that any evaluated phrasing matches
  unknown: false,
};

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

export function videoTexts(f, o) {
  const title = clean(f.title);
  const card = f.channel ? `${title} — ${clean(f.channel)}` : title;
  const out = { card };
  if (f.description === undefined) return out; // not a watch tier
  const category = clean(f.category);
  if (category) out.cat = `${category}: ${card}`;
  const tags = (f.tags ?? []).map(clean).filter(Boolean).slice(0, o.maxTags);
  const hashtags = o.hashtags ? (f.hashtags ?? []).map(hashtagWords).filter(Boolean) : [];
  const tagText = [...tags, ...hashtags].join(', ');
  if (tagText) out.tags = `${card}. ${tagText}`;
  const description = clean(f.description).slice(0, o.descChars).trim();
  if (description) out.desc = `${card}. ${description}`;
  // one merged text (for the two-embedding variant)
  const merged = [tagText, description].filter(Boolean).join('. ');
  if (merged) out.merged = `${card}. ${merged}`;
  return out;
}

export function transcriptChunks(f, o) {
  if (!f.transcript) return [];
  const all = clean(f.transcript);
  if (all.length < o.trMinChars) return [];
  const tr = all.slice(0, o.trChars);
  if (distinctWords(tr) < o.trMinDistinct) return [];
  const pieces = chunksOf(tr, o.trChunk);
  return pieces.filter((p, i) => i === 0 || p.length >= Math.min(200, o.trChunk / 3));
}

/** The lexicon / knowledge-base entries a phrase resolves to (used both for anchors and for the unknown-topic regime). */
export function resolveTopic(phrase, lexicon, kbIndex, o) {
  const out = { lex: null, kb: null };
  if (o.lexicon) {
    const name = norm(phrase);
    out.lex = lexicon.find((e) => e.names.some((n) => norm(n) === name)) ?? null;
    if (!out.lex && o.lexNearest < 1) {
      let best = { sim: -1, entry: null };
      for (const entry of lexicon) for (const n of entry.names) { const sim = dot(E(phrase), E(n)); if (sim > best.sim) best = { sim, entry }; }
      if (best.sim >= o.lexNearest) out.lex = best.entry;
    }
  }
  if (o.kbTerms) {
    let e = kbIndex.exact.get(norm(phrase));
    if (e === undefined && o.kbFold) e = kbIndex.folded.get(fold(phrase));
    out.kb = e ?? null;
  }
  return out;
}

export function indexKB(kb) {
  const exact = new Map(), folded = new Map();
  for (const e of kb) for (const l of [e.name, ...(e.aliases ?? [])]) if (!exact.has(norm(l))) exact.set(norm(l), e);
  for (const e of kb) for (const l of [e.name, ...(e.aliases ?? [])]) if (!folded.has(fold(l))) folded.set(fold(l), e);
  return { exact, folded };
}

export async function features(ctx, options = {}) {
  const o = { ...FEATURE_DEFAULTS, ...options };
  const { videos, phrases, tier, channels } = ctx;
  let kb = ctx.kb.filter((e) => e.name);
  let lexicon = [...LEXICON];
  await embedAll([...phrases, ...LEXICON.flatMap((e) => [...e.names, ...e.terms]), ...REFERENCE_CORPUS, ...kb.map((e) => e.name)]);

  if (o.unknown) {
    // every entry that ANY evaluated phrasing matches is removed (lexicon and KB), then everything is rebuilt
    const idx = indexKB(kb);
    const full = { ...o, lexicon: true, kbTerms: true, kbFold: true, lexNearest: Math.min(o.lexNearest, 0.85) };
    const dropLex = new Set(), dropKb = new Set();
    for (const p of (Array.isArray(o.unknown) ? o.unknown : phrases)) { const r = resolveTopic(p, lexicon, idx, full); if (r.lex) dropLex.add(r.lex); if (r.kb) dropKb.add(r.kb); }
    lexicon = lexicon.filter((e) => !dropLex.has(e));
    kb = kb.filter((e) => !dropKb.has(e));
  }
  const kbIndex = indexKB(kb);

  // ── video-side texts ──
  const has = (name) => TIERS[tier].includes(name);
  const F = new Map(videos.map((v) => [v.videoId, fieldsFor(v, tier, channels)]));
  const texts = new Map(videos.map((v) => [v.videoId, videoTexts(F.get(v.videoId), o)]));
  const uploads = new Map(videos.map((v) => [v.videoId, has('channelRecent') ? [...new Set((F.get(v.videoId).channelRecent ?? []).slice(0, o.uploads).map((r) => clean(r.title)).filter(Boolean))] : []]));
  const chunks = new Map(videos.map((v) => [v.videoId, has('transcript') ? transcriptChunks(F.get(v.videoId), o) : []]));
  const comments = new Map(videos.map((v) => [v.videoId, has('comments') ? (F.get(v.videoId).comments ?? []).map((c) => clean(c.text)).filter(Boolean).slice(0, o.comments) : []]));
  await embedAll([...[...texts.values()].flatMap((t) => Object.values(t)), ...[...uploads.values()].flat(), ...[...chunks.values()].flat(), ...[...comments.values()].flat()]);

  // ── topic models ──
  const reference = pack(REFERENCE_CORPUS.map((t) => E(t)));
  const models = new Map();
  const toEmbed = [];
  const specsOf = new Map();
  for (const phrase of phrases) {
    const r = resolveTopic(phrase, lexicon, kbIndex, o);
    const specs = [{ kind: 'name', text: phrase, label: phrase }];
    const seen = new Set([norm(phrase)]);
    const add = (terms, ctxForm, source) => { for (const t of terms.slice(0, o.maxTerms)) { if (seen.has(norm(t))) continue; seen.add(norm(t)); specs.push({ kind: 'term', text: ctxForm ? `${phrase}: ${t}` : t, label: t, source }); } };
    const order = o.kbFirst ? ['kb', 'lex'] : ['lex', 'kb'];
    for (const which of order) {
      if (specs.length > 1) break; // first hit wins
      if (which === 'lex' && r.lex) add(r.lex.terms, o.lexCtx, 'lexicon');
      if (which === 'kb' && r.kb) add(r.kb.terms, o.kbCtx, `kb:${r.kb.name}`);
    }
    specsOf.set(phrase, specs);
    toEmbed.push(...specs.map((s) => s.text));
  }
  await embedAll(toEmbed);
  for (const phrase of phrases) {
    const anchors = specsOf.get(phrase).map((s) => {
      const vector = E(s.text);
      const ceiling = o.ceiling === 'ref' ? topMean(simsTo(vector, reference), o.Kc) : 0;
      return { ...s, vector, ceiling };
    });
    // label-free, per topic: how much do the terms lift this topic's score on the generic reference titles?
    const model = { anchors, drift: 0, topicCeiling: 0 };
    if (anchors.length > 1 && o.termCal !== 'none') {
      const rows = anchors.map((a) => simsTo(a.vector, reference));
      const nameV = [], bothV = [], rawV = [];
      for (let r = 0; r < reference.n; r++) {
        let name = -Infinity, term = -Infinity, rn = -Infinity, rt = -Infinity;
        anchors.forEach((a, i) => { const local = rows[i][r] - o.Wc * a.ceiling; if (a.kind === 'name') { name = Math.max(name, local); rn = Math.max(rn, rows[i][r]); } else { term = Math.max(term, local); rt = Math.max(rt, rows[i][r]); } });
        nameV.push(name); bothV.push(Math.max(name, o.hint * term + (1 - o.hint) * name)); rawV.push(Math.max(rn, o.hint * rt + (1 - o.hint) * rn));
      }
      if (o.termCal === 'const') model.drift = o.termHandicap;
      if (o.termCal === 'drift') model.drift = o.driftScale * (bothV.reduce((a, b) => a + b, 0) - nameV.reduce((a, b) => a + b, 0)) / reference.n;
      if (o.termCal === 'driftq') model.drift = o.driftScale * (topMean(bothV, o.Kc) - topMean(nameV, o.Kc));
      if (o.termCal === 'topic') model.topicCeiling = topMean(rawV, o.Kc);
    } else if (o.termCal === 'topic') model.topicCeiling = anchors[0].ceiling;
    models.set(phrase, model);
  }

  // ── crowd ──
  const cohort = pack(kb.filter((_, i) => i % o.cohortEvery === 0).map((e) => E(e.name)));
  const crowdMemo = new Map();
  const crowdOf = (key, vec) => {
    if (!crowdMemo.has(key)) crowdMemo.set(key, o.Wv ? topMean(simsTo(vec, cohort), o.Kv) : 0);
    return crowdMemo.get(key);
  };

  /** score of one vector against one topic */
  const scoreVec = (key, vec, phrase) => {
    let name = -Infinity, term = -Infinity, via = null;
    const model = models.get(phrase);
    const topicLevel = o.termCal === 'topic';
    for (const a of model.anchors) {
      const local = dot(vec, a.vector) - (topicLevel ? 0 : o.Wc * a.ceiling);
      if (a.kind === 'name') name = Math.max(name, local);
      else if (local > term) { term = local; via = a.label; }
    }
    const blended = o.hint * term + (1 - o.hint) * name - model.drift;
    const useTerm = Number.isFinite(term) && blended > name;
    return { score: o.offset + ((useTerm ? blended : name) - (topicLevel ? o.Wc * model.topicCeiling : 0) - o.Wv * crowdOf(key, vec)) / o.unit, via: useTerm ? via : null };
  };
  const memo = new Map();
  const scoreText = (text, phrase) => {
    const k = `${phrase}\u0000${text}`;
    if (!memo.has(k)) memo.set(k, scoreVec(text, E(text), phrase).score);
    return memo.get(k);
  };
  const centroids = new Map(videos.map((v) => [v.videoId, chunks.get(v.videoId).length ? centroid(chunks.get(v.videoId).map((c) => E(c))) : null]));

  const featMemo = new Map();
  /** every piece of evidence for one (video, phrase); undefined/null = not available at this tier */
  const feat = (video, phrase) => {
    const k = `${video.videoId}\u0000${phrase}`;
    if (featMemo.has(k)) return featMemo.get(k);
    const t = texts.get(video.videoId);
    const f = { card: scoreText(t.card, phrase) };
    for (const name of ['cat', 'tags', 'desc', 'merged']) if (t[name]) f[name] = scoreText(t[name], phrase);
    if (t.tags || t.desc) f.tagsElseDesc = f.tags ?? f.desc;
    const ups = uploads.get(video.videoId);
    f.uploads = ups.length ? ups.map((u) => scoreText(u, phrase)).sort((a, b) => b - a) : null;
    const c = centroids.get(video.videoId);
    f.tr = c ? scoreVec(`centroid:${video.videoId}`, c, phrase).score : null;
    f.trChunks = c ? chunks.get(video.videoId).map((x) => scoreText(x, phrase)) : null;
    const cs = comments.get(video.videoId);
    f.comments = cs.length >= 3 ? cs.map((x) => scoreText(x, phrase)).sort((a, b) => b - a) : null;
    featMemo.set(k, f);
    return f;
  };
  return { feat, models, tier, o, texts, uploads, chunks, scoreText, scoreVec };
}

export const COMBINE_DEFAULTS = {
  tau: 3.4,
  watchTexts: ['cat', 'tags', 'desc'], handicap: 0.5,
  // channel lift (card tiers that have channelRecent): s = max(b, b + weight·(c − chOffset − b)), c = mean of the topK best
  channel: true, chTopK: 3, chWeight: 0.5, chOffset: 0, chBelow: 2.5, chAbove: 0,
  // transcript second opinion (watch tiers that have a transcript): s = w + beta·(t − neutral)
  transcript: true, trBeta: 0.5, trNeutral: 2.6, trBand: 1.0, trCap: Infinity, trTied: false,
  // watch tiers may also use an available channel profile
  channelOnWatch: false,
  comments: false, cmBand: 0.5, cmOffset: 0,
};

export function combine(f, tier, options = {}) {
  const c = { ...COMBINE_DEFAULTS, ...options };
  const isWatch = tier.startsWith('watch');
  let s = f.card;
  if (isWatch) for (const name of c.watchTexts) if (f[name] !== undefined && f[name] - c.handicap > s) s = f[name] - c.handicap;
  if (c.channel && f.uploads && (!isWatch || c.channelOnWatch) && s >= c.tau - c.chBelow && s < c.tau + c.chAbove) {
    const top = f.uploads.slice(0, c.chTopK);
    const prof = top.reduce((a, b) => a + b, 0) / top.length - c.chOffset;
    s = Math.max(s, s + c.chWeight * (prof - s));
  }
  if (c.transcript && isWatch && f.tr !== null && f.tr !== undefined && Math.abs(s - c.tau) < c.trBand) {
    const t = Math.min(f.tr, c.trCap);
    s = c.trTied ? s + c.trBeta * (t - s) : s + c.trBeta * (t - c.trNeutral);
  }
  if (c.comments && isWatch && f.comments && Math.abs(s - c.tau) < c.cmBand) {
    const C = f.comments.slice(0, 3).reduce((a, b) => a + b, 0) / 3 - c.cmOffset;
    s = c.comments === 'rescue' ? Math.max(s, (s + C) / 2) : (s + C) / 2;
  }
  return s;
}

export function makeScorerWith(featureOptions = {}, combineOptions = {}) {
  return async function makeScorer(ctx) {
    const fx = await features(ctx, featureOptions);
    return (video, phrase) => combine(fx.feat(video, phrase), ctx.tier, combineOptions);
  };
}
