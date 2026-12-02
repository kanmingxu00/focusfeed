/**
 * Verifier's independent implementation, written from PIPELINE.md alone (sections 3-9).
 * Deliberately structured differently from final.mjs: one function per spec section, no shared helpers.
 * Every constant is a parameter so that it can be perturbed.
 */
import { LEXICON } from '../../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../../src/engine/reference-corpus.ts';
import { fieldsFor } from '../../../lib/data.mjs';
import { E, embedAll } from '../../../lib/embed.mjs';

export const C = {
  tau: 3.5, margin: 0,
  W: 0.5, kCeil: 3, kCrowd: 10, hint: 0.6, unit: 0.1, offset: 4,
  lexMin: 0.85, kbTerms: 16, kbPenalty: 0.03,
  descChars: 600, maxTags: 40, handicap: 0.3,
  uploads: 15, top: 3, chWeight: 0.5, chOffset: 0.5, chBand: 1.25,
  trChars: 1200, trChunk: 600, trMinWords: 50, trWeight: 0.5, trNeutral: 3.2, trBand: 0.5,
};

const cos = (a, b) => { let s = 0; for (let i = 0; i < 384; i++) s += a[i] * b[i]; return s; };
const ws = (x) => String(x ?? '').replace(/\s+/g, ' ').trim(); // spec: clean()
const topK = (xs, k) => { const s = [...xs].sort((a, b) => b - a).slice(0, k); return s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0; };

// §3 text recipes
function cardOf(f) { const t = ws(f.title), ch = ws(f.channel); return ch ? `${t} — ${ch}` : t; }
function hashtagText(h) { return ws(String(h).replace(/^#/, '').replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2')); }
function watchOnly(f, c) {
  const card = cardOf(f), out = {};
  if (ws(f.category)) out.category = `${ws(f.category)}: ${card}`;
  const tags = (f.tags ?? []).map(ws).filter((x) => x).slice(0, c.maxTags);
  const hts = (f.hashtags ?? []).map(hashtagText).filter((x) => x);
  const tagList = [...tags, ...hts].join(', ');
  if (tagList) out.tags = `${card}. ${tagList}`;
  const d = ws(f.description).slice(0, c.descChars).trim();
  if (d) out.description = `${card}. ${d}`;
  return out;
}
function uploadsOf(f, c) {
  const seen = new Set(), out = [];
  for (const r of (f.channelRecent ?? []).slice(0, c.uploads)) { // "the up to 15 entries of the feed"
    const t = ws(r.title);
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase()); out.push(t);
  }
  return out;
}
function chunksOfTranscript(f, c) {
  const start = ws(f.transcript).slice(0, c.trChars);
  if (!start) return [];
  const words = new Set(start.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((x) => x));
  if (words.size < c.trMinWords) return [];
  const pieces = [];
  let rest = start;
  while (rest.length > c.trChunk) {
    let at = rest.lastIndexOf(' ', c.trChunk);
    if (at < 0.6 * c.trChunk) at = c.trChunk;
    pieces.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) pieces.push(rest);
  return pieces.filter((p, i) => i === 0 || p.length >= 200);
}

// §4 topic preparation
const norm = (s) => ws(s).toLowerCase().replace(/’/g, "'").replace(/&/g, 'and');
const fold = (s) => norm(s).split(' ').map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ');
function prepareTopic(p, lexicon, kb, c) {
  // lexicon
  const lower = ws(p).toLowerCase();
  let entry = lexicon.find((e) => e.names.some((n) => n.toLowerCase() === lower)) ?? null;
  if (!entry) {
    let best = -2, bestEntry = null;
    for (const e of lexicon) for (const n of e.names) { const s = cos(E(p), E(n)); if (s > best) { best = s; bestEntry = e; } }
    if (best >= c.lexMin) entry = bestEntry;
  }
  if (entry) return { name: p, terms: entry.terms.map((t) => ({ text: t, label: t })), penalty: 0, source: 'lexicon' };
  // knowledge base, exact only
  const labelsOf = (e) => [e.name, ...(e.aliases ?? [])];
  const kbEntry = kb.find((e) => labelsOf(e).some((l) => norm(l) === norm(p))) ?? kb.find((e) => labelsOf(e).some((l) => fold(l) === fold(p)));
  if (kbEntry) {
    const seen = new Set([norm(p)]), terms = [];
    for (const t of kbEntry.terms.slice(0, c.kbTerms)) { if (seen.has(norm(t))) continue; seen.add(norm(t)); terms.push({ text: `${p}: ${t}`, label: t }); }
    return { name: p, terms, penalty: c.kbPenalty, source: `kb:${kbEntry.name}` };
  }
  return { name: p, terms: [], penalty: 0, source: 'name only' };
}

/**
 * build({ videos, phrases, tier, channels, kb }, constants, opts) → score(video, phrase) with .detail(video, phrase)
 * opts.lexicon replaces the lexicon (unknown-topic tests); opts.mutate(fields) edits what fieldsFor returned (missing-field tests);
 * opts.jitter(vector, key) perturbs text vectors (noise tests).
 */
export async function build({ videos, phrases, tier, channels, kb }, constants = {}, opts = {}) {
  const c = { ...C, ...constants };
  const lexicon = opts.lexicon ?? LEXICON;
  const F = new Map(videos.map((v) => { let f = fieldsFor(v, tier, channels); if (opts.mutate) f = opts.mutate({ ...f }); return [v.videoId, f]; }));
  const names = kb.map((e) => e.name);
  const texts = [...REFERENCE_CORPUS, ...phrases, ...names, ...lexicon.flatMap((e) => [...e.names, ...e.terms])];
  const T = new Map();
  for (const [id, f] of F) {
    const t = { card: cardOf(f) };
    if ('description' in f) t.watch = watchOnly(f, c);
    if ('channelRecent' in f) t.uploads = uploadsOf(f, c);
    if ('transcript' in f) t.chunks = chunksOfTranscript(f, c);
    T.set(id, t);
    texts.push(t.card, ...Object.values(t.watch ?? {}), ...(t.uploads ?? []), ...(t.chunks ?? []));
  }
  await embedAll(texts);
  const topics = new Map(phrases.map((p) => [p, prepareTopic(p, lexicon, kb, c)]));
  await embedAll([...topics.values()].flatMap((t) => t.terms.map((x) => x.text)));
  const refs = REFERENCE_CORPUS.map((t) => E(t));
  const nameVecs = names.map((n) => E(n));
  const ceiling = (vec) => topK(refs.map((r) => cos(vec, r)), c.kCeil);
  for (const t of topics.values()) {
    t.nameVec = E(t.name); t.nameCeil = ceiling(t.nameVec);
    for (const x of t.terms) { x.vec = E(x.text); x.ceil = ceiling(x.vec); }
  }
  const crowdMemo = opts.crowdCache ?? new Map(); // caller must not share it across different kCrowd / knowledge bases
  const withCrowd = (key, vec) => {
    if (!crowdMemo.has(key)) crowdMemo.set(key, topK(nameVecs.map((n) => cos(vec, n)), c.kCrowd));
    return { vec, crowd: crowdMemo.get(key) };
  };
  const textItem = (text) => { let v = E(text); if (opts.jitter) v = opts.jitter(v, text); return withCrowd(opts.jitter ? `j:${text}` : text, v); };

  // §5
  const S = (item, topic) => {
    const name = cos(item.vec, topic.nameVec) - c.W * topic.nameCeil;
    let best = name, via = null;
    if (topic.terms.length) {
      let term = -Infinity, label = null;
      for (const x of topic.terms) { const l = cos(item.vec, x.vec) - c.W * x.ceil; if (l > term) { term = l; label = x.label; } }
      const branch = c.hint * term + (1 - c.hint) * name - topic.penalty;
      if (branch > name) { best = branch; via = label; }
    }
    return { s: c.offset + (best - c.W * item.crowd) / c.unit, via };
  };

  const hasWatch = (f) => 'description' in f, hasChannel = (f) => 'channelRecent' in f, hasTranscript = (f) => 'transcript' in f;
  const memo = new Map();
  const detail = (video, phrase) => {
    const key = `${video.videoId}\u0000${phrase}`;
    if (memo.has(key)) return memo.get(key);
    const f = F.get(video.videoId), t = T.get(video.videoId), topic = topics.get(phrase);
    const out = { source: topic.source };
    // §6 card
    const cardItem = textItem(t.card);
    const card = S(cardItem, topic);
    out.card = card.s;
    let score = card.s;
    if (hasWatch(f)) {
      // §7 watch score; channel lift is not applied on the watch page
      let bestOther = -Infinity;
      for (const text of Object.values(t.watch)) bestOther = Math.max(bestOther, S(textItem(text), topic).s);
      score = Math.max(card.s, bestOther - c.handicap);
      out.watch = score;
      // §8 transcript second opinion
      if (hasTranscript(f) && score >= c.tau - c.trBand && score < c.tau + c.trBand) {
        out.transcriptAsked = true;
        if (t.chunks.length) {
          const sum = new Float64Array(384);
          for (const ch of t.chunks) { const v = E(ch); for (let i = 0; i < 384; i++) sum[i] += v[i]; }
          let n = 0; for (let i = 0; i < 384; i++) n += sum[i] * sum[i]; n = Math.sqrt(n);
          const centroid = Float32Array.from(sum, (x) => x / n);
          out.transcript = S(withCrowd(`centroid:${t.chunks.join('\u0002')}`, centroid), topic).s;
          score = score + c.trWeight * (out.transcript - c.trNeutral);
        }
      }
    } else if (hasChannel(f) && card.s >= c.tau - c.chBand && card.s < c.tau) {
      // §6 card close call
      out.channelAsked = true;
      if (t.uploads.length) {
        const u = t.uploads.map((title) => S(textItem(title), topic).s);
        out.profile = topK(u, c.top) - c.chOffset;
        score = Math.max(card.s, card.s + c.chWeight * (out.profile - card.s));
      }
    }
    out.score = score;
    memo.set(key, out);
    return out;
  };
  const score = (video, phrase) => detail(video, phrase).score;
  score.detail = detail;
  score.topics = topics;
  return score;
}

// §9
export function decide({ allow, block }, { tau = C.tau } = {}) {
  const b = block.length ? Math.max(...block) : -Infinity;
  if (!allow.length) return !(b >= tau);
  const a = Math.max(...allow);
  return a >= tau && a > b;
}
