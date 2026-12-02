/**
 * Verifier's library.
 *
 * 1. specScorer: an independent implementation of the pipeline written from PIPELINE.md (sections 3 to 8),
 *    not from final.mjs. Every constant, the lexicon and the knowledge base are parameters so that it can also be
 *    used for stress tests final.mjs has no switch for.
 * 2. measurement helpers (labels are used only here).
 */
import { LEXICON } from '../../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../../src/engine/reference-corpus.ts';
import { TIERS, fieldsFor } from '../../../lib/data.mjs';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { evaluatePersonas, prf } from '../../../lib/metrics.mjs';
import { withPhrasings } from '../../../lib/personas.mjs';

export { LEXICON, REFERENCE_CORPUS };

// ───────── PIPELINE.md section 3 ─────────
export const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
export const norm = (s) => clean(s).toLowerCase().replace(/’/g, "'").replace(/&/g, 'and');
export const fold = (s) => norm(s).split(' ').map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ');
export const topMean = (values, k) => {
  const sorted = [...values].sort((a, b) => b - a).slice(0, k);
  return sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;
};

export const SPEC = Object.freeze({
  tau: 3.5, lexMin: 0.85, maxTerms: 6, ceilK: 3, crowdK: 10, half: 0.5, termW: 0.6,
  descChars: 600, chanBand: 1.0, chanMax: 15, chanTop: 3, chanW: 0.5, trBand: 0.5, trChars: 600, trW: 1 / 3,
});

// ───────── PIPELINE.md section 4 ─────────
export function specTerms(p, lexicon, kb, P) {
  const lower = clean(p).toLowerCase();
  let entry = lexicon.find((e) => e.names.some((n) => n.toLowerCase() === lower));
  if (!entry) {
    let best = -Infinity, owner = null;
    for (const e of lexicon) for (const n of e.names) { const c = dot(E(p), E(n)); if (c > best) { best = c; owner = e; } }
    if (best >= P.lexMin) entry = owner;
  }
  if (entry) return { source: 'lexicon', terms: entry.terms };
  const labels = (e) => [e.name, ...(e.aliases ?? [])];
  let hit = kb.find((e) => labels(e).some((l) => norm(l) === norm(p)));
  if (!hit) hit = kb.find((e) => labels(e).some((l) => fold(l) === fold(p)));
  if (hit) return { source: `kb:${hit.name}`, terms: hit.terms.slice(0, P.maxTerms) };
  return { source: 'none', terms: [] };
}

export function specAnchors(p, lexicon, kb, P) {
  const { source, terms } = specTerms(p, lexicon, kb, P);
  const anchors = [{ kind: 'name', text: p }];
  const seen = new Set([norm(p)]);
  for (const t of terms) { if (seen.has(norm(t))) continue; seen.add(norm(t)); anchors.push({ kind: 'term', text: t }); }
  return { source, anchors };
}

// ───────── PIPELINE.md section 6 ─────────
export const cardOf = (f) => (clean(f.channel) ? `${clean(f.title)} — ${clean(f.channel)}` : clean(f.title));
export function detailOf(f, P) {
  const tags = (f.tags ?? []).map(clean).filter((t) => t.length > 0);
  if (tags.length) return `${cardOf(f)}. ${tags.join(', ')}`;
  const d = clean(f.description).slice(0, P.descChars).trim();
  return d ? `${cardOf(f)}. ${d}` : null;
}
export const transcriptOf = (f, P) => clean(f.transcript).slice(0, P.trChars).trim() || null;
export const uploadsOf = (f, P) => [...new Set((f.channelRecent ?? []).slice(0, P.chanMax).map((u) => clean(u.title)))].filter(Boolean);

/**
 * options: P (constants), lexicon, kbFilter (entry → keep?), close ('spec' | 'off' | 'always'),
 *          fieldsHook(fields, video) → fields (stress tests only: blank out or swap evidence AFTER fieldsFor).
 */
export function specScorer(options = {}) {
  const P = { ...SPEC, ...(options.P ?? {}) };
  const lexicon = options.lexicon ?? LEXICON;
  const close = options.close ?? 'spec';
  return async function makeScorer({ videos, phrases, tier, channels, kb }) {
    const table = (kb ?? []).filter(options.kbFilter ?? (() => true));
    const lex = typeof lexicon === 'function' ? LEXICON.filter(lexicon) : lexicon;
    const allowed = TIERS[tier];
    const isWatch = allowed.includes('description');
    const withChannel = !isWatch && allowed.includes('channelRecent');
    const withTranscript = isWatch && allowed.includes('transcript');

    const texts = new Map(videos.map((v) => {
      let f = fieldsFor(v, tier, channels);
      if (options.fieldsHook) f = options.fieldsHook(f, v);
      return [v.videoId, { card: cardOf(f), detail: isWatch ? detailOf(f, P) : null, transcript: withTranscript ? transcriptOf(f, P) : null, uploads: withChannel ? uploadsOf(f, P) : [] }];
    }));

    await embedAll([...phrases, ...LEXICON.flatMap((e) => e.names), ...REFERENCE_CORPUS, ...(kb ?? []).map((e) => e.name)]);
    const topics = new Map(phrases.map((p) => [p, specAnchors(p, lex, table, P)]));
    await embedAll([...topics.values()].flatMap((t) => t.anchors.map((a) => a.text)));
    await embedAll([...texts.values()].flatMap((t) => [t.card, t.detail, t.transcript, ...t.uploads].filter(Boolean)));

    const reference = REFERENCE_CORPUS.map((r) => E(r));
    const crowdVectors = (options.crowdFilter ? (kb ?? []).filter(options.crowdFilter) : table).map((e) => E(e.name));
    for (const t of topics.values()) for (const a of t.anchors) {
      a.vector = E(a.text);
      a.ceiling = topMean(reference.map((r) => dot(a.vector, r)), P.ceilK);
    }
    const crowdMemo = new Map();
    const crowd = (text) => { if (!crowdMemo.has(text)) crowdMemo.set(text, topMean(crowdVectors.map((n) => dot(E(text), n)), P.crowdK)); return crowdMemo.get(text); };
    const memo = new Map();
    const S = (text, p) => {
      const key = `${p}\u0000${text}`;
      if (memo.has(key)) return memo.get(key);
      const v = E(text);
      let name = null, term = null;
      for (const a of topics.get(p).anchors) {
        const local = dot(v, a.vector) - P.half * a.ceiling;
        if (a.kind === 'name') name = local; else term = term === null ? local : Math.max(term, local);
      }
      const blend = term === null ? name : Math.max(name, P.termW * term + (1 - P.termW) * name);
      const s = 4 + 10 * (blend - P.half * crowd(text));
      memo.set(key, s);
      return s;
    };

    const explain = (video, p) => {
      const t = texts.get(video.videoId);
      let base = t.card ? S(t.card, p) : -Infinity;
      if (isWatch && t.detail) base = Math.max(base, S(t.detail, p));
      let score = base, inBand = false, evidence = null;
      if (withChannel && close !== 'off') {
        inBand = close === 'always' || (base >= P.tau - P.chanBand && base < P.tau);
        if (inBand && t.uploads.length) { evidence = topMean(t.uploads.map((u) => S(u, p)), P.chanTop) - (P.chanOff ?? 0); score = Math.max(base, base + P.chanW * (evidence - base)); }
      }
      if (withTranscript && close !== 'off') {
        inBand = close === 'always' || Math.abs(base - P.tau) < P.trBand;
        if (inBand && t.transcript) { evidence = S(t.transcript, p) + (P.trOff ?? 0); score = base + P.trW * (evidence - base); }
      }
      return { base, score, inBand, evidence, source: topics.get(p).source };
    };
    const score = (video, p) => explain(video, p).score;
    score.explain = explain;
    score.topics = topics;
    score.texts = texts;
    return score;
  };
}

/** PIPELINE.md section 8. */
export function specResolve({ allow, block }, { tau }) {
  const b = block.length ? Math.max(...block) : -Infinity;
  if (!allow.length) return !(b >= tau);
  const a = Math.max(...allow);
  return a >= tau && a > b;
}

// ───────── measurement (labels only here) ─────────
export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
export const f = (x, w = 5) => (Number.isFinite(x) ? (x * 100).toFixed(1) : 'n/a').padStart(w);
export const sg = (x, w = 5) => (Number.isFinite(x) ? `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}` : 'n/a').padStart(w);

export function tasksOf(score, data, phrasings = [0, 1, 2], topics = data.topics) {
  const out = [];
  for (const topic of topics) {
    const usable = data.videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const i of phrasings) { const phrase = topic.phrasings[i % topic.phrasings.length]; out.push({ topic: topic.key, phrase, index: i, videos: usable, scores: usable.map((v) => score(v, phrase)), labels }); }
  }
  return out;
}
export const f1At = (tasks, tau) => mean(tasks.map((t) => prf(t.scores, t.labels, tau).f1));
export function bestTauOf(tasks, lo = 0, hi = 10, step = 0.05) {
  let best = { tau: NaN, f1: -1 };
  for (let tau = lo; tau <= hi + 1e-9; tau += step) { const v = f1At(tasks, tau); if (v > best.f1) best = { tau: Math.round(tau * 100) / 100, f1: v }; }
  return best;
}
/** Mean over every balanced split of the topics: threshold (0.05 grid) chosen on one half, F1 measured on the other, both ways. */
export function cvAll(tasks, lo = 1, hi = 9, step = 0.05) {
  const keys = [...new Set(tasks.map((t) => t.topic))];
  const taus = []; for (let t = lo; t <= hi + 1e-9; t += step) taus.push(t);
  const F = keys.map((k) => { const mine = tasks.filter((t) => t.topic === k); return taus.map((tau) => f1At(mine, tau)); });
  const n = keys.length, half = Math.floor(n / 2), values = [];
  const arg = (set) => { let bi = 0, bv = -1; for (let j = 0; j < taus.length; j++) { const m = mean(set.map((s) => F[s][j])); if (m > bv) { bv = m; bi = j; } } return bi; };
  for (let mask = 0; mask < 1 << n; mask++) {
    let c = 0; for (let b = 0; b < n; b++) c += (mask >> b) & 1;
    if (c !== half) continue;
    const A = [], B = []; for (let b = 0; b < n; b++) ((mask >> b) & 1 ? A : B).push(b);
    values.push(mean(B.map((s) => F[s][arg(A)])));
    if (n % 2) values.push(mean(A.map((s) => F[s][arg(B)])));
  }
  return mean(values);
}
export function personasAt(score, data, resolve, tau, personas = data.personas, phrasings = [0, 1, 2]) {
  const memo = new Map();
  const c = (v, p) => { const k = `${v.videoId}\u0000${p}`; if (!memo.has(k)) memo.set(k, score(v, p)); return memo.get(k); };
  const decide = (video, persona) => resolve({ allow: persona.allowPhrases.map((p) => c(video, p)), block: persona.blockPhrases.map((p) => c(video, p)) }, { tau });
  return evaluatePersonas(decide, { videos: data.videos, topics: data.topics, personas, phrasings });
}
export const allPhrases = (topics) => [...new Set(topics.flatMap((t) => t.phrasings))];
export { withPhrasings };
