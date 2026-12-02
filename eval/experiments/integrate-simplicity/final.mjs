/**
 * integrate-simplicity — the smallest scoring pipeline that stays within noise of the best combination we could build.
 *
 *   topic model (once per topic, at most 7 anchors)
 *     name anchor  = the phrase the user typed
 *     term anchors = the shipping lexicon's terms for it (exact name, else nearest name with cosine ≥ 0.85);
 *                    else the first 6 terms of the knowledge-base entry whose name or alias equals the phrase; else none
 *     ceiling(a)   = mean of the 3 largest cosines between anchor a and the 123 shipped reference titles
 *
 *   text score (the only scoring function; used for every piece of text)
 *     local(a) = cos(text, a) − ½·ceiling(a)
 *     S(text)  = 4 + 10·( max(name, 0.6·bestTerm + 0.4·name) − ½·crowd(text) )
 *     crowd(text) = mean of the 10 largest cosines between the text and the 1,530 knowledge-base topic names
 *
 *   feed card        s = S("title — channel")
 *   card close call  if τ − 1 ≤ s < τ:      s = max(s, (s + c)/2),  c = mean of the 3 best S(upload title) of the channel
 *   watch page       w = max(S(card), S(detail)),  detail = card + ". " + all tags  (no tags: + first 600 chars of the description)
 *   watch close call if |w − τ| < 0.5:      w = (2·w + t)/3,  t = S(first 600 characters of the transcript)
 *   decision         "Show me" list empty: hide iff best "Never" score ≥ τ;  else show iff best "Show" score ≥ τ and > best "Never" score
 *   default τ = 3.5
 *
 * Run from the project root:
 *   node eval/experiments/integrate-simplicity/final.mjs                 every table (development split)
 *   node eval/experiments/integrate-simplicity/final.mjs --quick         the main table only
 *   node eval/experiments/integrate-simplicity/final.mjs --split holdout   the held-out exam (needs FOCUSFEED_HOLDOUT_DIR)
 *
 * Nothing in the scorer reads labels, sourceKind or split; videos are read only through fieldsFor(); no statistic of the
 * evaluated videos is computed; no topic name is hard-coded. PIPELINE.md is the porting specification.
 */
import { fileURLToPath } from 'node:url';
import { LEXICON } from '../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../src/engine/reference-corpus.ts';
import { TIERS, fieldsFor } from '../../lib/data.mjs';
import { DIMS, E, dot, embedAll } from '../../lib/embed.mjs';

/** Every constant of the pipeline. PIPELINE.md says where each one comes from. */
export const PARAMS = Object.freeze({
  /** THE default threshold (one strictness setting for feed cards and watch pages). */
  tau: 3.5,
  // calibration (local scaling)
  localWeight: 0.5, // half the anchor's ceiling and half the text's crowd are subtracted
  ceilingK: 3, // reference titles averaged for an anchor's ceiling
  crowdK: 10, // knowledge-base topic names averaged for a text's crowd
  unit: 0.1, offset: 4, // display scale only: score = offset + cosine-units / unit
  // topic model
  lexiconMinSim: 0.85, // shipping value: nearest lexicon name accepted at this cosine
  maxTerms: 6, // term anchors per topic
  termWeight: 0.6, // shipping value: max(name, 0.6·bestTerm + 0.4·name)
  // watch page
  descriptionChars: 600, // description prefix, used only when the video has no tags
  // card close call: channel feed consulted when tau − channelBand ≤ card score < tau
  channelBand: 1.0, channelUploads: 15, channelTopK: 3,
  channelWeight: 1 / 2, // s = max(s, s + ½·(c − s)): the creator counts as much as the title, upwards only
  // watch close call: transcript consulted when |watch score − tau| < transcriptBand
  transcriptBand: 0.5, transcriptChars: 600,
  transcriptWeight: 1 / 3, // w = w + ⅓·(t − w): the page counts twice as much as the transcript
});

// ───────────────────────── text recipes ─────────────────────────

export const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
/** Key for exact matching: lower case, single spaces, straight apostrophes, "&" → "and". */
export const norm = (s) => clean(s).toLowerCase().replace(/[’']/g, "'").replace(/&/g, 'and');
/** Plural-insensitive key: drop one trailing "s" from every word longer than 3 letters that does not end in "ss". */
export const fold = (s) => norm(s).split(' ').map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ');

export const cardText = (f) => (clean(f.channel) ? `${clean(f.title)} — ${clean(f.channel)}` : clean(f.title));

/** The one extra watch-page text: the card followed by every tag, or (only when there are no tags) by the start of the description. */
export function detailText(f, P = PARAMS) {
  const tags = (f.tags ?? []).map(clean).filter(Boolean).join(', ');
  if (tags) return { via: 'tags', text: `${cardText(f)}. ${tags}` };
  const description = clean(f.description).slice(0, P.descriptionChars).trim();
  return description ? { via: 'description', text: `${cardText(f)}. ${description}` } : null;
}

export const transcriptText = (f, P = PARAMS) => clean(f.transcript).slice(0, P.transcriptChars).trim();

/** Titles of the channel's latest uploads (the video itself is already excluded by fieldsFor), de-duplicated. */
export const uploadTitles = (f, P = PARAMS) => [...new Set((f.channelRecent ?? []).slice(0, P.channelUploads).map((r) => clean(r.title)).filter(Boolean))];

// ───────────────────────── small numeric helpers ─────────────────────────

/** Mean of the k largest values. */
export function topMean(values, k) {
  const sorted = Float32Array.from(values).sort();
  const n = Math.min(k, sorted.length);
  let sum = 0;
  for (let i = 1; i <= n; i++) sum += sorted[sorted.length - i];
  return n ? sum / n : 0;
}
const pack = (vectors) => { const flat = new Float32Array(vectors.length * DIMS); vectors.forEach((v, i) => flat.set(v, i * DIMS)); return { flat, n: vectors.length }; };
function cosinesTo(vector, { flat, n }) {
  const out = new Float32Array(n);
  for (let i = 0, o = 0; i < n; i++, o += DIMS) { let s = 0; for (let d = 0; d < DIMS; d++) s += vector[d] * flat[o + d]; out[i] = s; }
  return out;
}

// ───────────────────────── topic lookup ─────────────────────────

function indexKnowledgeBase(kb) {
  const exact = new Map(), folded = new Map();
  for (const e of kb) for (const label of [e.name, ...(e.aliases ?? [])]) if (!exact.has(norm(label))) exact.set(norm(label), e);
  for (const e of kb) for (const label of [e.name, ...(e.aliases ?? [])]) if (!folded.has(fold(label))) folded.set(fold(label), e);
  return { exact, folded };
}

/** phrase → { lexicon entry | null, knowledge-base entry | null }. Needs the phrase and the lexicon names embedded. */
function lookup(phrase, lexicon, kbIndex, O) {
  let lex = null;
  if (O.lexicon) {
    const name = clean(phrase).toLowerCase();
    lex = lexicon.find((e) => e.names.some((n) => n.toLowerCase() === name)) ?? null;
    if (!lex) {
      let best = { sim: -1, entry: null };
      for (const entry of lexicon) for (const n of entry.names) { const sim = dot(E(phrase), E(n)); if (sim > best.sim) best = { sim, entry }; }
      if (best.sim >= O.lexiconMinSim) lex = best.entry;
    }
  }
  let kb = null;
  if (O.knowledgeBase) kb = kbIndex.exact.get(norm(phrase)) ?? (O.fold ? kbIndex.folded.get(fold(phrase)) : undefined) ?? null;
  return { lex, kb };
}

// ───────────────────────── the scorer ─────────────────────────

/** Switches used only by the ablation table and the unknown-topic check. The defaults ARE the pipeline. */
const SWITCHES = {
  ceiling: true, crowd: true, // the two halves of the calibration
  lexicon: true, knowledgeBase: true, fold: true, termsInContext: false, // topic model
  detail: 'tags-else-description', // 'none' | 'tags' | 'description' | 'tags+description' (one merged text) | 'fields' (the fields track's 4 texts)
  fieldsHandicap: 0.25, // only for detail: 'fields'
  channel: true, transcript: true, // close calls
  unknown: false, // drop every lexicon / knowledge-base entry that any evaluated phrasing matches
};

export function makeScorerWith(options = {}) {
  const O = { ...PARAMS, ...SWITCHES, ...options };
  return async function makeScorer({ videos, phrases, tier, channels, kb }) {
    let lexicon = [...LEXICON];
    let knowledge = (kb ?? []).filter((e) => e.name);
    await embedAll([...phrases, ...LEXICON.flatMap((e) => [...e.names, ...e.terms]), ...REFERENCE_CORPUS, ...knowledge.map((e) => e.name)]);

    if (O.unknown) {
      const index = indexKnowledgeBase(knowledge);
      const all = { ...O, lexicon: true, knowledgeBase: true, fold: true };
      const hits = phrases.map((p) => lookup(p, lexicon, index, all));
      const dropLexicon = new Set(hits.map((h) => h.lex)), dropKb = new Set(hits.map((h) => h.kb));
      lexicon = lexicon.filter((e) => !dropLexicon.has(e));
      knowledge = knowledge.filter((e) => !dropKb.has(e));
    }
    const kbIndex = indexKnowledgeBase(knowledge);

    // 1. what this tier may read, turned into texts
    const has = (field) => TIERS[tier].includes(field);
    const isWatch = has('description');
    const useChannel = O.channel && !isWatch && has('channelRecent');
    const useTranscript = O.transcript && isWatch && has('transcript');
    const seen = new Map(videos.map((video) => {
      const f = fieldsFor(video, tier, channels);
      const out = { card: cardText(f), details: [], uploads: [], transcript: '' };
      if (isWatch) out.details = detailTexts(f, O);
      if (useChannel) out.uploads = uploadTitles(f, O);
      if (useTranscript) out.transcript = transcriptText(f, O);
      return [video.videoId, out];
    }));

    // 2. topic models
    const reference = pack(REFERENCE_CORPUS.map((t) => E(t)));
    const specs = new Map(phrases.map((phrase) => {
      const { lex, kb: entry } = lookup(phrase, lexicon, kbIndex, O);
      const anchors = [{ kind: 'name', text: phrase, label: phrase }];
      const terms = lex ? lex.terms : entry ? entry.terms : [];
      const source = lex ? 'lexicon' : entry ? `kb:${entry.name}` : 'none';
      const used = new Set([norm(phrase)]);
      for (const term of terms.slice(0, O.maxTerms)) {
        if (used.has(norm(term))) continue;
        used.add(norm(term));
        anchors.push({ kind: 'term', text: O.termsInContext && !lex ? `${phrase}: ${term}` : term, label: term });
      }
      return [phrase, { anchors, source }];
    }));
    await embedAll([...[...specs.values()].flatMap((s) => s.anchors.map((a) => a.text)), ...[...seen.values()].flatMap((s) => [s.card, ...s.details.map((d) => d.text), ...s.uploads, s.transcript])]);
    const models = new Map([...specs].map(([phrase, { anchors, source }]) => [phrase, {
      source,
      anchors: anchors.map((a) => { const vector = E(a.text); return { ...a, vector, ceiling: O.ceiling ? topMean(cosinesTo(vector, reference), O.ceilingK) : 0 }; }),
    }]));

    // 3. the single scoring function S(text, topic)
    const cohort = pack(knowledge.map((e) => E(e.name)));
    const crowds = new Map();
    const crowd = (text) => {
      if (!crowds.has(text)) crowds.set(text, O.crowd ? topMean(cosinesTo(E(text), cohort), O.crowdK) : 0);
      return crowds.get(text);
    };
    const memo = new Map();
    const S = (text, phrase) => {
      const key = `${phrase}\u0000${text}`;
      if (memo.has(key)) return memo.get(key);
      const vector = E(text);
      let name = -Infinity, term = -Infinity, via = null;
      for (const a of models.get(phrase).anchors) {
        const local = dot(vector, a.vector) - O.localWeight * a.ceiling;
        if (a.kind === 'name') name = Math.max(name, local);
        else if (local > term) { term = local; via = a.label; }
      }
      const blended = O.termWeight * term + (1 - O.termWeight) * name;
      const useTerm = Number.isFinite(term) && blended > name;
      const out = { score: O.offset + ((useTerm ? blended : name) - O.localWeight * crowd(text)) / O.unit, via: useTerm ? via : null };
      memo.set(key, out);
      return out;
    };

    // 4. tiers
    const explain = (video, phrase) => {
      const s = seen.get(video.videoId);
      const card = s.card ? S(s.card, phrase) : { score: -Infinity, via: null }; // a video without a title cannot match
      let best = { score: card.score, via: card.via, field: 'title' };
      for (const d of s.details) {
        const r = S(d.text, phrase);
        if (r.score - d.handicap > best.score) best = { score: r.score - d.handicap, via: r.via, field: d.via };
      }
      const out = { phrase, source: models.get(phrase).source, base: best.score, score: best.score, via: best.via, field: best.field, closeCall: null, asked: false };
      // card close call: the channel can only raise the score
      if (useChannel && best.score >= O.tau - O.channelBand && best.score < O.tau) {
        out.asked = s.uploads.length > 0;
        if (s.uploads.length) {
          const scored = s.uploads.map((title) => ({ title, score: S(title, phrase).score })).sort((a, b) => b.score - a.score).slice(0, O.channelTopK);
          const profile = scored.reduce((a, u) => a + u.score, 0) / scored.length;
          out.closeCall = { kind: 'channel', evidence: profile, example: scored[0].title };
          out.score = Math.max(best.score, best.score + O.channelWeight * (profile - best.score));
        }
      }
      // watch close call: the transcript is averaged in, it can raise or lower the score
      if (useTranscript && Math.abs(best.score - O.tau) < O.transcriptBand) {
        out.asked = Boolean(s.transcript);
        if (s.transcript) {
          const t = S(s.transcript, phrase).score;
          out.closeCall = { kind: 'transcript', evidence: t };
          out.score = best.score + O.transcriptWeight * (t - best.score);
        }
      }
      out.inBand = (useChannel && best.score >= O.tau - O.channelBand && best.score < O.tau) || (useTranscript && Math.abs(best.score - O.tau) < O.transcriptBand);
      out.label = debugLabel(out);
      return out;
    };
    const score = (video, phrase) => explain(video, phrase).score;
    score.explain = explain;
    score.models = models;
    return score;
  };
}

/** The watch-only texts as [{ via, text, handicap }]. The pipeline uses 'tags-else-description' (one text); the other recipes exist for the ablation table. */
function detailTexts(f, O) {
  if (O.detail === 'none') return [];
  const card = cardText(f);
  const tags = (f.tags ?? []).map(clean).filter(Boolean).join(', ');
  const description = clean(f.description).slice(0, O.descriptionChars).trim();
  if (O.detail === 'tags-else-description') { const d = detailText(f, O); return d ? [{ ...d, handicap: 0 }] : []; }
  if (O.detail === 'tags') return tags ? [{ via: 'tags', text: `${card}. ${tags}`, handicap: 0 }] : [];
  if (O.detail === 'description') return description ? [{ via: 'description', text: `${card}. ${description}`, handicap: 0 }] : [];
  if (O.detail === 'tags+description') { const both = [tags, description].filter(Boolean).join('. '); return both ? [{ via: 'tags+description', text: `${card}. ${both}`, handicap: 0 }] : []; }
  if (O.detail === 'fields') {
    // the fields track's recipe: category, tags + hashtags (first 40 tags), description; each handicapped
    const out = [];
    const category = clean(f.category);
    if (category) out.push({ via: 'category', text: `${category}: ${card}`, handicap: O.fieldsHandicap });
    const hashtags = (f.hashtags ?? []).map((h) => clean(String(h).replace(/^#/, '').replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2'))).filter(Boolean);
    const list = [...(f.tags ?? []).map(clean).filter(Boolean).slice(0, 40), ...hashtags].join(', ');
    if (list) out.push({ via: 'tags', text: `${card}. ${list}`, handicap: O.fieldsHandicap });
    if (description) out.push({ via: 'description', text: `${card}. ${description}`, handicap: O.fieldsHandicap });
    return out;
  }
  throw new Error(`unknown detail recipe ${O.detail}`);
}

/**
 * Debug label, e.g.
 *   system design 4.12 [tags] via "load balancing and caching"
 *   guitar 3.71 [title] · channel: 3.02 → 3.71 (uploads 4.40, e.g. "Fingerstyle lesson 12")
 *   cooking 3.32 [description] · transcript: 3.61 → 3.32 (transcript 2.75)
 */
export function debugLabel(x) {
  const n = (v) => v.toFixed(2);
  let label = `${x.phrase} ${n(x.score)} [${x.field}]${x.via ? ` via "${x.via}"` : ''}`;
  if (x.closeCall?.kind === 'channel') label += ` · channel: ${n(x.base)} → ${n(x.score)} (uploads ${n(x.closeCall.evidence)}, e.g. "${x.closeCall.example}")`;
  if (x.closeCall?.kind === 'transcript') label += ` · transcript: ${n(x.base)} → ${n(x.score)} (transcript ${n(x.closeCall.evidence)})`;
  return label;
}

/** The harness contract: the pipeline with its fixed constants. */
export const makeScorer = makeScorerWith();

/**
 * Whitelist / blacklist resolution: best match wins, the "Never show me" list wins ties. true = show.
 *   no "Show me" topics:  hide iff the best "Never" score reaches tau
 *   otherwise:            show iff the best "Show" score reaches tau and is strictly above the best "Never" score
 * Only `tau` is read from the parameters.
 */
export function resolve({ allow, block }, { tau }) {
  const a = allow.length ? Math.max(...allow) : null;
  const b = block.length ? Math.max(...block) : -Infinity;
  if (a === null) return b < tau;
  return a >= tau && a > b;
}

/** The same rule with its reason, for the debug label. */
export function decide({ allow, block }, { tau }) {
  const show = resolve({ allow, block }, { tau });
  const a = allow.length ? Math.max(...allow) : null;
  const b = block.length ? Math.max(...block) : -Infinity;
  const reason = a === null ? (show ? 'not-blocked' : 'blocked-topic') : show ? 'match' : a < tau ? 'no-match' : 'blocked-topic';
  return { show, reason };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
  const { runTables } = await import('./tables.mjs');
  await runTables({ PARAMS, makeScorer, makeScorerWith, resolve, split: arg('--split') ?? 'dev', quick: process.argv.includes('--quick') });
}
