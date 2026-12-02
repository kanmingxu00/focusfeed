/**
 * Shared machinery for the fusion track.
 *
 * The topic model is held fixed (the shipping one: phrase + lexicon terms, z-scored against the
 * reference titles, contrast penalty — calibratedAnchors/scoreAgainst from eval/lib/baseline.mjs).
 * What varies is (a) which pieces of text are embedded per video and (b) the rule that combines
 * the per-piece topic scores into one score.
 *
 * buildEvidence() returns, for a (video, phrase), a plain object { field: number[] } holding the
 * calibrated topic score of every piece of that field ([] when the video lacks the field).
 */
import { LEXICON } from '../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../src/engine/reference-corpus.ts';
import { baselineTexts, calibratedAnchors, scoreAgainst } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { E, dot, embedAll } from '../../lib/embed.mjs';

export const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
const CHUNK = 300; // characters per description chunk (~60-75 word pieces, well inside the 256 limit)

/** Every piece of text we may embed for one video, grouped by field. */
export function piecesOf(f) {
  const title = clean(f.title);
  const out = {};
  const put = (field, ...texts) => { const xs = texts.map(clean).filter(Boolean); if (xs.length) out[field] = xs; };
  put('title', f.channel ? `${title} — ${clean(f.channel)}` : title);
  const base = baselineTexts(f);
  if (base[1]) put('comp', base[1]); // the baseline's early-fusion text "title. tags. description[0..300]"
  const d = clean(f.description);
  if (d) {
    put('desc', d.slice(0, CHUNK), d.slice(CHUNK, 2 * CHUNK), d.slice(2 * CHUNK, 3 * CHUNK)); // bare chunks
    put('tdesc', ...[0, 1, 2].map((i) => d.slice(i * CHUNK, (i + 1) * CHUNK)).filter((c) => c.trim()).map((c) => `${title}. ${c}`));
  }
  const tags = (f.tags ?? []).map(clean).filter(Boolean).slice(0, 12).join(', ');
  if (tags) { put('tags', tags); put('ttags', `${title}. ${tags}`); }
  const chapters = (f.chapters ?? []).map(clean).filter(Boolean);
  if (chapters.length) { put('chapters', chapters.join('. ')); put('tchapters', `${title}. ${chapters.join('. ')}`); }
  const hashtags = (f.hashtags ?? []).map((h) => clean(h).replace(/^#/, '')).filter(Boolean);
  if (hashtags.length) put('hashtags', hashtags.slice(0, 8).join(', '));
  if (f.category) put('category', f.category);
  if (f.comments?.length) put('comments', ...f.comments.map((c) => c.text));
  if (f.channelRecent?.length) put('channel', ...f.channelRecent.map((r) => r.title));
  const tr = clean(f.transcript);
  if (tr) put('transcript', ...[0, 1, 2, 3, 4].map((i) => tr.slice(i * 600, (i + 1) * 600)));
  return out;
}

function lexiconTerms(phrase) {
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

const memo = new Map();

/**
 * Embeds everything and returns { evidence(video, phrase) → { field: number[] }, pieces(video) → { field: string[] }, models }.
 * Scores are identical to scoreAgainst(E(text), model) but computed with shared reference similarities.
 */
export async function buildEvidence({ videos, phrases, tier, channels }) {
  const key = `${tier}|${videos.length}|${phrases.join('|')}`;
  if (memo.has(key)) return memo.get(key);
  const piecesById = new Map(videos.map((v) => [v.videoId, piecesOf(fieldsFor(v, tier, channels))]));
  const flat = [];
  for (const [id, fields] of piecesById) for (const [field, texts] of Object.entries(fields)) texts.forEach((text, i) => flat.push({ id, field, i, text }));
  await embedAll([...REFERENCE_CORPUS, ...phrases, ...LEXICON.flatMap((e) => [...e.names, ...e.terms]), ...flat.map((p) => p.text)]);
  const reference = REFERENCE_CORPUS.map((t) => E(t));
  const refIndex = new Map(reference.map((r, i) => [r, i]));
  const models = new Map(phrases.map((p) => [p, calibratedAnchors([{ text: p, kind: 'name' }, ...lexiconTerms(p).map((t) => ({ text: t, kind: 'term' }))], reference)]));

  // unique texts → similarities to every reference title (shared by all phrases)
  const uniq = [...new Set(flat.map((p) => p.text))];
  const R = reference.length;
  const refSims = new Map(uniq.map((text) => { const v = E(text); const row = new Float32Array(R); for (let r = 0; r < R; r++) row[r] = dot(v, reference[r]); return [text, row]; }));
  const scoreOf = new Map(); // phrase → Map(text → score)
  for (const [phrase, model] of models) {
    const keep = model.background.map((b) => refIndex.get(b));
    const m = new Map();
    for (const text of uniq) {
      const v = E(text), row = refSims.get(text);
      let nearest = -1;
      for (const r of keep) if (row[r] > nearest) nearest = row[r];
      let name = -Infinity, term = -Infinity;
      for (const a of model.anchors) {
        const sim = dot(v, a.vector);
        const s = (sim - a.mean) / a.std - (0.5 * Math.max(0, nearest - sim)) / a.std;
        if (a.kind === 'name') name = Math.max(name, s); else term = Math.max(term, s);
      }
      m.set(text, Number.isFinite(term) ? Math.max(name, 0.6 * term + 0.4 * name) : name);
    }
    scoreOf.set(phrase, m);
  }
  const evMemo = new Map();
  const evidence = (video, phrase) => {
    const k = `${video.videoId}\u0000${phrase}`;
    let ev = evMemo.get(k);
    if (!ev) {
      const m = scoreOf.get(phrase);
      ev = Object.fromEntries(Object.entries(piecesById.get(video.videoId)).map(([field, texts]) => [field, texts.map((t) => m.get(t))]));
      evMemo.set(k, ev);
    }
    return ev;
  };
  const out = { evidence, pieces: (video) => piecesById.get(video.videoId), models, selfCheck: (video, phrase) => scoreAgainst(E(piecesById.get(video.videoId).title[0]), models.get(phrase)) };
  memo.set(key, out);
  return out;
}

// ───────────────────────── small helpers for fusion rules ─────────────────────────
export const max = (xs) => (xs.length ? Math.max(...xs) : -Infinity);
export const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
export const topk = (xs, k) => [...xs].sort((a, b) => b - a).slice(0, k);
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** Wraps a fusion rule (ev → number) into the harness's makeScorer contract. */
export const scorerFor = (rule) => async (ctx) => {
  const { evidence } = await buildEvidence(ctx);
  return (video, phrase) => rule(evidence(video, phrase));
};
