/**
 * Verifier: independent implementation of PIPELINE.md (sections 2-6), compared with final.mjs on every
 * (video, phrasing) pair of the development split, per tier.
 *
 *   node eval/experiments/integrate-robustness/verify/v1-spec.mjs
 *
 * Deliberately literal: every constant is the number printed in the specification (CROWD_FLOOR = 0.3725 as shipped),
 * float64 arithmetic, no helper shared with final.mjs. Texts whose embedding is not already in the cache are reported
 * as recipe mismatches instead of being embedded (so nothing is written to eval/cache).
 */
import { LEXICON } from '../../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../../src/engine/reference-corpus.ts';
import { fieldsFor } from '../../../lib/data.mjs';
import { E, embedAll } from '../../../lib/embed.mjs';
import { loadKB, loadSplit } from '../../../lib/run.mjs';
import { makeScorer } from '../final.mjs';

await embedAll([]); // loads the cache shards, embeds nothing
const missing = [];
const vec = (text) => { try { return E(text); } catch { missing.push(text); return null; } };
const cos = (a, b) => { let s = 0; for (let i = 0; i < 384; i++) s += a[i] * b[i]; return s; };
const topKMean = (values, k) => { const s = values.slice().sort((a, b) => b - a).slice(0, k); return s.reduce((a, b) => a + b, 0) / s.length; };

const data = loadSplit('dev');
const kb = loadKB();
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];

// §2
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const T0 = (f) => (clean(f.channel) ? `${clean(f.title)} — ${clean(f.channel)}` : clean(f.title));
function hashtagText(h) {
  // "#" removed, "_" → " ", a space at every [a-z0-9][A-Z] boundary
  return clean(String(h).replace(/#/g, '').replace(/_/g, ' ').replace(/([a-z0-9])(?=[A-Z])/g, '$1 '));
}
function watchOnly(f) {
  const out = [];
  const t0 = T0(f);
  if (clean(f.category)) out.push(`${clean(f.category)}: ${t0}`);
  const tags = (f.tags ?? []).map(clean).filter((t) => t !== '').slice(0, 40);
  const hashtags = (f.hashtags ?? []).map(hashtagText).filter((t) => t !== '');
  const tagList = tags.concat(hashtags).join(', ');
  if (tagList) out.push(`${t0}. ${tagList}`);
  const d = clean(f.description).slice(0, 600).trim();
  if (d) out.push(`${t0}. ${d}`);
  return out;
}
function uploadTitles(f) {
  const seen = new Set(), out = [];
  for (const r of f.channelRecent ?? []) { const t = clean(r.title); if (!t || seen.has(t)) continue; seen.add(t); out.push(t); }
  return out.slice(0, 15);
}
function transcriptChunks(f) {
  const tr = clean(f.transcript).slice(0, 1800);
  if (!tr) return [];
  const words = new Set(tr.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 0));
  if (words.size < 50) return [];
  const chunks = [];
  let rest = tr;
  while (rest.length > 600) {
    let cut = rest.lastIndexOf(' ', 600);
    if (cut < 360) cut = 600;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return chunks.slice(0, 3).filter((c, i) => i === 0 || c.length >= 200);
}

// §3
const norm = (s) => clean(s).toLowerCase().replace(/’/g, "'").replace(/&/g, 'and');
const fold = (s) => norm(s).split(' ').map((w) => (w.length > 3 && /s$/.test(w) && !/ss$/.test(w) ? w.slice(0, w.length - 1) : w)).join(' ');
const REF = REFERENCE_CORPUS.map((t) => vec(t));
const KBN = kb.map((e) => vec(e.name));
const ceilingOf = (v) => topKMean(REF.map((r) => cos(v, r)), 3);
function topicModel(p) {
  const pv = vec(p);
  let termTexts = null, source = 'name only';
  const lower = clean(p).toLowerCase();
  let entry = LEXICON.find((e) => e.names.some((n) => n.toLowerCase() === lower));
  if (!entry) {
    let best = -Infinity, owner = null;
    for (const e of LEXICON) for (const n of e.names) { const c = cos(pv, vec(n)); if (c > best) { best = c; owner = e; } }
    if (best >= 0.85) entry = owner;
  }
  if (entry) { termTexts = entry.terms.slice(); source = 'lexicon'; }
  else {
    const labelsOf = (e) => [e.name, ...(e.aliases ?? [])];
    let hit = kb.find((e) => labelsOf(e).some((l) => norm(l) === norm(p)));
    if (!hit) hit = kb.find((e) => labelsOf(e).some((l) => fold(l) === fold(p)));
    if (hit) {
      source = 'kb';
      termTexts = [];
      const seen = new Set([norm(p)]);
      for (const t of hit.terms.slice(0, 16)) { if (seen.has(norm(t))) continue; seen.add(norm(t)); termTexts.push(`${p}: ${t}`); }
    }
  }
  const terms = (termTexts ?? []).map((t) => { const v = vec(t); return v ? { v, ceiling: ceilingOf(v) } : null; }).filter(Boolean);
  return { p, source, name: { v: pv, ceiling: ceilingOf(pv) }, terms, penalty: 0.105 * Math.log2(1 + terms.length) };
}
const MODELS = new Map(phrases.map((p) => [p, topicModel(p)]));

// §4
const CROWD_FLOOR = 0.3725;
const crowdMemo = new Map();
const crowd = (x) => { if (!crowdMemo.has(x)) crowdMemo.set(x, topKMean(KBN.map((n) => cos(x, n)), 10)); return crowdMemo.get(x); };
function S(x, m, floor = CROWD_FLOOR) {
  const local = (a) => cos(x, a.v) - 0.5 * (a.ceiling - 0.30);
  const name = local(m.name);
  let raw = name;
  if (m.terms.length) { const term = Math.max(...m.terms.map(local)); raw = Math.max(name, 0.6 * term + 0.4 * name); }
  const excess = Math.max(0, crowd(x) - floor);
  return (raw - 0.5 * excess) / 0.1 - m.penalty;
}

// §5
const TAU = 2.75;
function scoreCard(f, m, floor) {
  const t0 = vec(T0(f));
  const card = S(t0, m, floor);
  if (f.channelRecent === undefined) return { card, score: card };
  if (!(card >= TAU - 1.0 && card < TAU)) return { card, score: card };
  const u = uploadTitles(f).map((t) => vec(t)).filter(Boolean).map((v) => S(v, m, floor));
  if (!u.length) return { card, score: card };
  const profile = topKMean(u, 3) - 0.5;
  return { card, profile, score: Math.max(card, card + 0.5 * (profile - card)) };
}
function scoreWatch(f, m, floor) {
  const card = S(vec(T0(f)), m, floor);
  const others = watchOnly(f).map((t) => vec(t)).filter(Boolean).map((v) => S(v, m, floor));
  const page = others.length ? Math.max(card, Math.max(...others) - 0.30) : card;
  if (typeof f.transcript !== 'string' || !(Math.abs(page - TAU) < 0.5)) return { card, page, score: page };
  const chunks = transcriptChunks(f).map((c) => vec(c)).filter(Boolean);
  if (!chunks.length) return { card, page, score: page };
  const c = new Float64Array(384);
  for (const v of chunks) for (let i = 0; i < 384; i++) c[i] += v[i] / chunks.length;
  let n = 0; for (let i = 0; i < 384; i++) n += c[i] * c[i];
  n = Math.sqrt(n); for (let i = 0; i < 384; i++) c[i] /= n;
  const t = S(c, m, floor);
  return { card, page, t, score: page + 0.5 * (t - 2.40) };
}

// the floor recomputed as §1 describes (25th percentile, linear interpolation, of crowd over the 123 reference titles)
const refCrowd = REF.map((r) => crowd(r)).sort((a, b) => a - b);
const pos = 0.25 * (refCrowd.length - 1);
const floorComputed = refCrowd[Math.floor(pos)] + (refCrowd[Math.ceil(pos)] - refCrowd[Math.floor(pos)]) * (pos - Math.floor(pos));
console.log(`crowd floor recomputed from §1: ${floorComputed.toFixed(6)} (shipped constant in the specification: 0.3725)`);
const cRef = kb.map((e) => ceilingOf(vec(e.name))).sort((a, b) => a - b);
console.log(`median ceiling of the ${kb.length} knowledge-base names: ${((cRef[764] + cRef[765]) / 2).toFixed(4)} (CEILING_REF 0.30)`);

for (const tier of ['card', 'card+channel', 'watch', 'watch+transcript', 'watch+all', 'watch+comments', 'watch+channel']) {
  const ref = await makeScorer({ videos: data.videos, phrases, tier, channels: data.channels, kb });
  let worstLit = 0, worstComp = 0, n = 0, flipsLit = 0, closeCalls = 0, worstPair = null;
  for (const v of data.videos) {
    const f = fieldsFor(v, tier, data.channels);
    for (const p of phrases) {
      const m = MODELS.get(p);
      const isWatch = f.description !== undefined;
      const mine = isWatch ? scoreWatch(f, m, CROWD_FLOOR) : scoreCard(f, m, CROWD_FLOOR);
      const mineC = isWatch ? scoreWatch(f, m, floorComputed) : scoreCard(f, m, floorComputed);
      const theirs = ref(v, p);
      const d = Math.abs(mine.score - theirs), dc = Math.abs(mineC.score - theirs);
      if (d > worstLit) { worstLit = d; worstPair = `${v.videoId} / ${p}: spec ${mine.score.toFixed(5)} final.mjs ${theirs.toFixed(5)}`; }
      worstComp = Math.max(worstComp, dc);
      if ((mine.score >= TAU) !== (theirs >= TAU)) flipsLit++;
      if (mine.profile !== undefined || mine.t !== undefined) closeCalls++;
      n++;
    }
  }
  console.log(`${tier.padEnd(17)} ${n} pairs, ${closeCalls} through a close-call path | max |spec − final.mjs|: ${worstLit.toExponential(2)} with CROWD_FLOOR 0.3725 literal (${flipsLit} decisions differ), ${worstComp.toExponential(2)} with the floor recomputed | worst: ${worstPair}`);
}
console.log(`texts my recipes produced that final.mjs never embedded (recipe mismatches): ${new Set(missing).size}`);
for (const t of [...new Set(missing)].slice(0, 10)) console.log(`   ${JSON.stringify(t.slice(0, 160))}`);
// topic sources
const count = {}; for (const m of MODELS.values()) count[m.source] = (count[m.source] ?? 0) + 1;
console.log(`topic sources: ${JSON.stringify(count)}; terms per phrasing mean ${(phrases.reduce((a, p) => a + MODELS.get(p).terms.length, 0) / phrases.length).toFixed(2)}, anchors mean ${(1 + phrases.reduce((a, p) => a + MODELS.get(p).terms.length, 0) / phrases.length).toFixed(2)}`);
