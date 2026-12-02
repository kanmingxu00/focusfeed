/**
 * EXPLORATORY lab engine (x01 … x12): one configurable scorer that contains every candidate component, so that the
 * combination (not the parts) could be measured, ablated and perturbed while the design was open.
 * The reference implementation is ../final.mjs; this file is kept only so the exploration scripts still run.
 * Units: lab score = final score + 0.6375 (the lab form is not centred: OFFSET 4, raw ceiling and raw crowd).
 * Defaults below are the final constants expressed in lab units.
 *
 * Nothing here reads labels, sourceKind or split. Videos are read only through fieldsFor().
 */
import { LEXICON } from '../../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../../src/engine/reference-corpus.ts';
import { fieldsFor } from '../../../lib/data.mjs';
import { DIMS, E, dot, embedAll } from '../../../lib/embed.mjs';

export const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
export const norm = (s) => clean(s).toLowerCase().replace(/[’']/g, "'").replace(/&/g, 'and');
export const fold = (s) => norm(s).split(' ').map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ');
const hashtagWords = (h) => clean(String(h).replace(/^#/, '').replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2'));

export const CONFIG = {
  // topic representation
  lexicon: true, // shipping lexicon first (exact name, else nearest name ≥ 0.85); plain terms
  kb: true, // else knowledge-base exact name/alias (plural fold); terms as "<phrase>: <term>"
  kbTermForm: 'ctx',
  maxTerms: 16,
  hint: 0.6,
  // calibration
  calib: 'csls', // 'csls' | 'z' (shipping z-score + contrast)
  Wc: 0.5, Kc: 3, // ceiling: mean of the top Kc cosines of the anchor to the 123 reference titles
  Wv: 0.5, Kv: 10, // crowd: mean of the top Kv cosines of the text to the KB topic names
  crowdFloor: 0, crowdCeil: Infinity, // optional clipping of the crowd value (cosine units)
  crowdFloorQ: 0.25, // if set: floor = this quantile of the crowd values of the 123 reference titles (label-free, follows the shipped KB)
  unit: 0.1, offset: 4,
  drift: 0, // weight of the topic-level drift correction (0 = off)
  termOffset: 0, // constant (display units) subtracted from topics that have term anchors
  termLog: 0.105, // display units subtracted per log2(1 + number of term anchors)
  // watch fields
  category: true, tags: true, description: true, descChars: 600, maxTags: 40, handicap: 0.3,
  // channel lift (card tiers with channelRecent)
  channel: true, chWeight: 0.5, chTopK: 3, chUploads: 15, chDedupe: true, chBelow: 1.0, chAbove: 0, chOnWatch: false, chBias: 0.5,
  // transcript second opinion (watch tiers with transcript)
  transcript: true, trChars: 1800, trChunk: 600, trMinDistinct: 50, trBeta: 0.5, trNeutral: 3.0375, trBand: 0.5, trCap: Infinity, trSide: 'both',
  // default threshold: the centre of both bands
  tau: 3.3875,
  // unknown-topic simulation: (phrases, kb, lexicon) → { kb: Set<index>, lexicon: Set<index> } entries to remove
  remove: null,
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
export function unitMean(vectors) {
  if (!vectors.length) return null;
  const out = new Float32Array(DIMS);
  for (const v of vectors) for (let i = 0; i < DIMS; i++) out[i] += v[i];
  let n = 0; for (let i = 0; i < DIMS; i++) n += out[i] * out[i];
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < DIMS; i++) out[i] /= n;
  return out;
}

// ───────────────────────── texts ─────────────────────────

export function cardText(f) {
  const title = clean(f.title);
  return f.channel ? `${title} — ${clean(f.channel)}` : title;
}
/** Watch-only texts [{ via, text }]; fields that the tier does not provide (undefined) or that are empty are omitted. */
export function watchTexts(f, o = CONFIG) {
  const card = cardText(f);
  const out = [];
  const category = clean(f.category);
  if (o.category && category) out.push({ via: 'category', text: `${category}: ${card}` });
  const tags = (f.tags ?? []).map(clean).filter(Boolean).slice(0, o.maxTags);
  const hashtags = (f.hashtags ?? []).map(hashtagWords).filter(Boolean);
  const tagText = [...tags, ...hashtags].join(', ');
  if (o.tags && tagText) out.push({ via: 'tags', text: `${card}. ${tagText}` });
  const description = clean(f.description).slice(0, o.descChars).trim();
  if (o.description && description) out.push({ via: 'description', text: `${card}. ${description}` });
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
export const distinctWords = (text) => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)).size;
export function transcriptChunks(f, o = CONFIG) {
  const tr = clean(f.transcript).slice(0, o.trChars);
  if (!tr || distinctWords(tr) < o.trMinDistinct) return [];
  return chunksOf(tr, o.trChunk).slice(0, Math.ceil(o.trChars / o.trChunk)).filter((c, i) => i === 0 || c.length >= 200);
}
export function uploadTitles(f, o = CONFIG) {
  const titles = (f.channelRecent ?? []).map((r) => clean(r.title)).filter(Boolean);
  const list = o.chDedupe ? [...new Set(titles)] : titles;
  return list.slice(0, o.chUploads);
}

// ───────────────────────── topics ─────────────────────────

export function lexiconEntryFor(phrase, absent = null) {
  const name = clean(phrase).toLowerCase();
  const entries = LEXICON.map((e, i) => ({ e, i })).filter((x) => !absent?.has(x.i));
  const exact = entries.find((x) => x.e.names.some((n) => n.toLowerCase() === name));
  if (exact) return { index: exact.i, entry: exact.e, how: 'exact' };
  let best = { sim: -1, x: null };
  for (const x of entries) for (const n of x.e.names) {
    const sim = dot(E(phrase), E(n));
    if (sim > best.sim) best = { sim, x };
  }
  return best.sim >= 0.85 ? { index: best.x.i, entry: best.x.e, how: `nearest ${best.sim.toFixed(2)}` } : null;
}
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
/** Every KB and lexicon entry that any of the phrases matches by the pipeline's own matching rules (repeated until nothing matches). */
export function matchedEntries(phrases, kb) {
  const out = { kb: new Set(), lexicon: new Set() };
  for (const p of phrases) {
    for (;;) { const m = lexiconEntryFor(p, out.lexicon); if (!m) break; out.lexicon.add(m.index); }
    for (;;) { const m = kbEntryFor(p, kb, out.kb); if (!m) break; out.kb.add(m.index); }
  }
  return out;
}
/** Deeper removal: every KB entry with a name or alias at cosine ≥ rho to any phrase, and every lexicon entry likewise. */
export async function nearEntries(phrases, kb, rho) {
  await embedAll([...phrases, ...kb.flatMap((e) => [e.name, ...(e.aliases ?? [])]), ...LEXICON.flatMap((e) => e.names)]);
  const out = matchedEntries(phrases, kb);
  const pv = phrases.map((p) => E(p));
  kb.forEach((e, i) => { if ([e.name, ...(e.aliases ?? [])].some((l) => { const v = E(l); return pv.some((p) => dot(p, v) >= rho); })) out.kb.add(i); });
  LEXICON.forEach((e, i) => { if (e.names.some((l) => { const v = E(l); return pv.some((p) => dot(p, v) >= rho); })) out.lexicon.add(i); });
  return out;
}

// ───────────────────────── the scorer ─────────────────────────

export function makeScorerWith(overrides = {}) {
  const o = { ...CONFIG, ...overrides };
  return async function makeScorer({ videos, phrases, tier, channels, kb }) {
    await embedAll([...REFERENCE_CORPUS, ...phrases, ...LEXICON.flatMap((e) => [...e.names, ...e.terms]), ...kb.map((e) => e.name)]);
    const removed = o.remove ? await o.remove(phrases, kb) : { kb: null, lexicon: null };
    const reference = REFERENCE_CORPUS.map((t) => E(t));
    const refPack = pack(reference);
    const cohort = pack(kb.filter((e, i) => e.name && !removed.kb?.has(i)).map((e) => E(e.name)));

    // topics
    const specsOf = new Map();
    for (const phrase of phrases) {
      const specs = [{ kind: 'name', text: phrase, label: phrase }];
      let source = 'name only';
      const lex = o.lexicon ? lexiconEntryFor(phrase, removed.lexicon) : null;
      if (lex) { source = `lexicon:${lex.entry.names[0]}`; for (const t of lex.entry.terms) specs.push({ kind: 'term', text: t, label: t }); }
      else if (o.kb) {
        const m = kbEntryFor(phrase, kb, removed.kb);
        if (m) {
          source = `kb:${m.entry.name}`;
          const seen = new Set([norm(phrase)]);
          for (const t of m.entry.terms.slice(0, o.maxTerms)) {
            if (seen.has(norm(t))) continue;
            seen.add(norm(t));
            specs.push({ kind: 'term', text: o.kbTermForm === 'ctx' ? `${phrase}: ${t}` : t, label: t });
          }
        }
      }
      specsOf.set(phrase, { specs, source });
    }
    await embedAll([...specsOf.values()].flatMap((s) => s.specs.map((x) => x.text)));

    // videos
    const F = new Map(videos.map((v) => [v.videoId, fieldsFor(v, tier, channels)]));
    const V = new Map();
    const all = [];
    for (const v of videos) {
      const f = F.get(v.videoId);
      const rec = { card: cardText(f), watch: watchTexts(f, o), uploads: o.channel && f.channelRecent !== undefined ? uploadTitles(f, o) : [], chunks: o.transcript && typeof f.transcript === 'string' ? transcriptChunks(f, o) : [] };
      V.set(v.videoId, rec);
      all.push(rec.card, ...rec.watch.map((t) => t.text), ...rec.uploads, ...rec.chunks);
    }
    await embedAll(all);
    for (const rec of V.values()) rec.centroid = unitMean(rec.chunks.map((c) => E(c)));

    // calibration
    const rawCrowd = (vec) => topMean(simsTo(vec, cohort), o.Kv);
    let floor = o.crowdFloor;
    if (o.crowdFloorQ !== null) { const rc = Float64Array.from(reference.map(rawCrowd)).sort(); const pos = o.crowdFloorQ * (rc.length - 1); const lo = Math.floor(pos), hi = Math.ceil(pos); floor = rc[lo] + (rc[hi] - rc[lo]) * (pos - lo); }
    const crowdCache = new Map();
    const crowd = (vec) => {
      if (!o.Wv) return 0;
      let c = crowdCache.get(vec);
      if (c === undefined) { c = Math.min(o.crowdCeil, Math.max(floor, rawCrowd(vec))); crowdCache.set(vec, c); }
      return c;
    };
    const models = new Map();
    for (const [phrase, { specs, source }] of specsOf) {
      const anchors = specs.map((s) => {
        const vec = E(s.text);
        const sims = simsTo(vec, refPack);
        let mu = 0; for (const x of sims) mu += x; mu /= sims.length;
        let sd = 0; for (const x of sims) sd += (x - mu) ** 2; sd = Math.max(Math.sqrt(sd / sims.length), 0.03);
        return { ...s, vec, ceiling: topMean(sims, o.Kc), mu, sd, sims };
      });
      const model = { phrase, source, anchors, drift: 0 };
      if (o.calib === 'z') {
        const onTopic = new Array(reference.length).fill(false);
        for (const a of anchors) a.sims.forEach((x, i) => { if ((x - a.mu) / a.sd >= 2) onTopic[i] = true; });
        model.background = reference.filter((_, i) => !onTopic[i]);
      } else if (o.drift && anchors.length > 1) {
        // topic-level drift: how much higher the term branch lifts the best reference titles than the name alone
        const nameA = anchors[0];
        const nameOnly = [], blended = [];
        for (let i = 0; i < reference.length; i++) {
          const n = nameA.sims[i] - o.Wc * nameA.ceiling;
          let t = -Infinity;
          for (const a of anchors) if (a.kind === 'term') t = Math.max(t, a.sims[i] - o.Wc * a.ceiling);
          nameOnly.push(n); blended.push(Math.max(n, o.hint * t + (1 - o.hint) * n));
        }
        model.drift = Math.max(0, topMean(blended, o.Kc) - topMean(nameOnly, o.Kc));
      }
      models.set(phrase, model);
    }

    const memo = new Map();
    /** Score of one vector against one topic: { score, via } */
    const scoreVec = (vec, model) => {
      let byModel = memo.get(model);
      if (!byModel) memo.set(model, (byModel = new Map()));
      let r = byModel.get(vec);
      if (r) return r;
      let name = -Infinity, term = -Infinity, via = null;
      if (o.calib === 'z') {
        let nearest = -1;
        for (const b of model.background) { const s = dot(vec, b); if (s > nearest) nearest = s; }
        for (const a of model.anchors) {
          const sim = dot(vec, a.vec);
          const z = (sim - a.mu) / a.sd - (0.5 * Math.max(0, nearest - sim)) / a.sd;
          if (a.kind === 'name') name = Math.max(name, z); else if (z > term) { term = z; via = a.label; }
        }
        const blended = Number.isFinite(term) ? o.hint * term + (1 - o.hint) * name : -Infinity;
        r = blended > name ? { score: blended, via } : { score: name, via: null };
      } else {
        for (const a of model.anchors) {
          const local = dot(vec, a.vec) - o.Wc * a.ceiling;
          if (a.kind === 'name') name = Math.max(name, local); else if (local > term) { term = local; via = a.label; }
        }
        const blended = Number.isFinite(term) ? o.hint * term + (1 - o.hint) * name : -Infinity;
        const useTerm = blended > name;
        const topic = (useTerm ? blended : name) - o.drift * model.drift - (model.anchors.length > 1 ? (o.termOffset + o.termLog * Math.log2(model.anchors.length)) * o.unit : 0) - o.Wv * crowd(vec);
        r = { score: o.offset + topic / o.unit, via: useTerm ? via : null };
      }
      byModel.set(vec, r);
      return r;
    };

    const explain = (video, phrase, tau = o.tau) => {
      const rec = V.get(video.videoId), model = models.get(phrase);
      const out = { phrase, source: model.source, steps: [] };
      const c = scoreVec(E(rec.card), model);
      out.card = c.score; out.score = c.score; out.via = 'title'; out.anchor = c.via;
      // watch fields
      for (const t of rec.watch) {
        const s = scoreVec(E(t.text), model);
        if (s.score - o.handicap > out.score) { out.score = s.score - o.handicap; out.via = t.via; out.anchor = s.via; }
      }
      out.page = out.score;
      // channel lift: card tiers only (unless chOnWatch), inside the band
      const isWatchTier = rec.watch.length > 0 || tier.startsWith('watch');
      if (rec.uploads.length && (!isWatchTier || o.chOnWatch)) {
        out.channelBand = out.score >= tau - o.chBelow && out.score < tau + o.chAbove;
        if (out.channelBand) {
          const ups = rec.uploads.map((t) => ({ title: t, score: scoreVec(E(t), model).score })).sort((a, b) => b.score - a.score).slice(0, o.chTopK);
          const profile = ups.reduce((a, b) => a + b.score, 0) / ups.length - o.chBias;
          out.profile = profile; out.uploads = ups;
          const lifted = Math.max(out.score, out.score + o.chWeight * (profile - out.score));
          if (lifted > out.score) { out.score = lifted; out.lifted = true; }
        }
      }
      // transcript second opinion: watch tiers, inside the band
      if (isWatchTier && o.transcript && typeof F.get(video.videoId).transcript === 'string') {
        const w = out.score;
        const inBand = o.trSide === 'above' ? w >= tau && w < tau + o.trBand : o.trSide === 'below' ? w < tau && w > tau - o.trBand : Math.abs(w - tau) < o.trBand;
        out.transcriptBand = inBand;
        if (inBand && rec.centroid) {
          const t = scoreVec(rec.centroid, model).score;
          out.transcript = t;
          out.score = w + o.trBeta * (Math.min(t, o.trCap) - o.trNeutral);
        }
      }
      return out;
    };
    const score = (video, phrase) => explain(video, phrase).score;
    score.explain = explain;
    score.models = models;
    score.records = V;
    score.scoreVec = scoreVec;
    score.crowd = crowd;
    score.config = o;
    score.crowdFloor = floor;
    return score;
  };
}
