// Independent re-implementation written from PIPELINE.md only (no code shared with final.mjs beyond the embedding cache),
// compared with final.mjs on every (video, phrasing) pair and every tier. Reads no labels.
import { LEXICON } from '../../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../../src/engine/reference-corpus.ts';
import { fieldsFor } from '../../../lib/data.mjs';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { loadKB, loadSplit } from '../../../lib/run.mjs';
import { makeScorer } from '../final.mjs';

const TAU = 2.75, FLOOR_Q = 0.25;
const data = loadSplit('dev'), kb = loadKB();
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
const norm = (s) => clean(s).toLowerCase().replace(/[’']/g, "'").replace(/&/g, 'and');
const fold = (s) => norm(s).split(' ').map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ');
const top = (xs, k) => { const s = [...xs].sort((a, b) => b - a).slice(0, k); return s.reduce((a, b) => a + b, 0) / s.length; };
await embedAll([...REFERENCE_CORPUS, ...kb.map((e) => e.name), ...phrases, ...LEXICON.flatMap((e) => [...e.names, ...e.terms])]);
const REF = REFERENCE_CORPUS.map(E), NAMES = kb.map((e) => E(e.name));
const crowdOf = (x) => top(NAMES.map((n) => dot(x, n)), 10);
const refCrowd = REF.map(crowdOf).sort((a, b) => a - b);
const pos = FLOOR_Q * (refCrowd.length - 1);
const CROWD_FLOOR = refCrowd[Math.floor(pos)] + (refCrowd[Math.ceil(pos)] - refCrowd[Math.floor(pos)]) * (pos - Math.floor(pos));

function topic(p) {
  let terms = [];
  const lower = clean(p).toLowerCase();
  let lex = LEXICON.find((e) => e.names.some((n) => n.toLowerCase() === lower));
  if (!lex) { let best = -1; for (const e of LEXICON) for (const n of e.names) { const c = dot(E(p), E(n)); if (c > best) { best = c; lex = c >= 0.85 ? e : null; } } }
  if (lex) terms = lex.terms;
  else {
    const entry = kb.find((e) => [e.name, ...e.aliases].some((l) => norm(l) === norm(p))) ?? kb.find((e) => [e.name, ...e.aliases].some((l) => fold(l) === fold(p)));
    if (entry) { const seen = new Set([norm(p)]); for (const t of entry.terms.slice(0, 16)) { if (seen.has(norm(t))) continue; seen.add(norm(t)); terms.push(`${p}: ${t}`); } }
  }
  return { p, terms };
}
const topics = new Map(phrases.map((p) => [p, topic(p)]));
await embedAll([...topics.values()].flatMap((t) => t.terms));
const ceiling = (text) => top(REF.map((r) => dot(E(text), r)), 3);
for (const t of topics.values()) { t.name = { v: E(t.p), c: ceiling(t.p) }; t.anchors = t.terms.map((x) => ({ v: E(x), c: ceiling(x) })); t.penalty = 0.105 * Math.log2(1 + t.terms.length); }
const crowdMemo = new Map();
function S(x, t) {
  const local = (a) => dot(x, a.v) - 0.5 * (a.c - 0.3);
  const name = local(t.name);
  const raw = t.anchors.length ? Math.max(name, 0.6 * Math.max(...t.anchors.map(local)) + 0.4 * name) : name;
  if (!crowdMemo.has(x)) crowdMemo.set(x, Math.max(0, crowdOf(x) - CROWD_FLOOR));
  return (raw - 0.5 * crowdMemo.get(x)) / 0.1 - t.penalty;
}
const hashtag = (h) => clean(String(h).replace(/^#/, '').replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2'));
function chunks(transcript) {
  const tr = clean(transcript).slice(0, 1800);
  if (!tr || new Set(tr.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)).size < 50) return [];
  const out = []; let rest = tr;
  while (rest.length > 600) { let cut = rest.lastIndexOf(' ', 600); if (cut < 360) cut = 600; out.push(rest.slice(0, cut).trim()); rest = rest.slice(cut).trim(); }
  if (rest) out.push(rest);
  return out.slice(0, 3).filter((c, i) => i === 0 || c.length >= 200);
}
let worst = 0, n = 0;
for (const tier of ['card', 'card+channel', 'watch', 'watch+transcript', 'watch+all']) {
  const ref = await makeScorer({ videos: data.videos, phrases, tier, channels: data.channels, kb });
  const prep = [];
  for (const v of data.videos) {
    const f = fieldsFor(v, tier, data.channels);
    const T0 = f.channel ? `${clean(f.title)} — ${clean(f.channel)}` : clean(f.title);
    const watch = [];
    if (f.description !== undefined) {
      if (clean(f.category)) watch.push(`${clean(f.category)}: ${T0}`);
      const tagList = [...(f.tags ?? []).map(clean).filter(Boolean).slice(0, 40), ...(f.hashtags ?? []).map(hashtag).filter(Boolean)].join(', ');
      if (tagList) watch.push(`${T0}. ${tagList}`);
      const d = clean(f.description).slice(0, 600).trim();
      if (d) watch.push(`${T0}. ${d}`);
    }
    const uploads = f.description === undefined && f.channelRecent ? [...new Set(f.channelRecent.map((r) => clean(r.title)).filter(Boolean))].slice(0, 15) : [];
    const ch = f.description !== undefined && typeof f.transcript === 'string' ? chunks(f.transcript) : [];
    prep.push({ v, T0, watch, uploads, ch, isWatch: f.description !== undefined });
  }
  await embedAll(prep.flatMap((x) => [x.T0, ...x.watch, ...x.uploads, ...x.ch]));
  for (const x of prep) {
    let centroid = null;
    if (x.ch.length) { centroid = new Float32Array(384); for (const c of x.ch) { const e = E(c); for (let i = 0; i < 384; i++) centroid[i] += e[i]; } let s = 0; for (const y of centroid) s += y * y; s = Math.sqrt(s); for (let i = 0; i < 384; i++) centroid[i] /= s; }
    for (const p of phrases) {
      const t = topics.get(p);
      let score = S(E(x.T0), t);
      if (x.watch.length) score = Math.max(score, Math.max(...x.watch.map((w) => S(E(w), t))) - 0.3);
      if (!x.isWatch) {
        if (score >= TAU - 1 && score < TAU && x.uploads.length) { const profile = top(x.uploads.map((u) => S(E(u), t)), 3) - 0.5; score = Math.max(score, score + 0.5 * (profile - score)); }
      } else if (Math.abs(score - TAU) < 0.5 && centroid) score = score + 0.5 * (S(centroid, t) - 2.4);
      worst = Math.max(worst, Math.abs(score - ref(x.v, p))); n++;
    }
  }
  console.log(`${tier.padEnd(18)} compared, largest absolute difference so far ${worst.toExponential(2)}`);
}
console.log(`${n} scores compared; crowd floor ${CROWD_FLOOR.toFixed(4)}`);
