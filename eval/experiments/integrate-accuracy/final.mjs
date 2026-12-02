/**
 * integrate-accuracy — the combined scoring pipeline (reference implementation; PIPELINE.md is the porting spec).
 *
 *   text score   S(text, topic) = OFFSET + ( max(name, HINT·term + (1−HINT)·name − termPenalty) − W·crowd(text) ) / UNIT
 *                name / term    = cos(text, anchor) − W·ceiling(anchor)          (best name anchor / best term anchor)
 *                ceiling(a)     = mean of a's 3 largest cosines to the 123 shipped reference titles
 *                crowd(text)    = mean of the text's 10 largest cosines to the knowledge-base topic names
 *   anchors      the phrase; terms from the lexicon, else from the knowledge-base entry whose name or alias equals
 *                the phrase (embedded as "<phrase>: <term>", term branch penalised by KB_TERM_PENALTY); else none
 *   card         c = S("title — channel")
 *   card close call (τ − CHANNEL_BAND ≤ c < τ): fetch the channel feed;
 *                c' = max(c, c + CHANNEL_WEIGHT·(profile − CHANNEL_OFFSET − c)), profile = mean of the 3 best S(upload title)
 *   watch        w = max(c, max(S("Category: card"), S("card. tags, hashtags"), S("card. description[0..600]")) − WATCH_HANDICAP)
 *   watch close call (|w − τ| < TRANSCRIPT_BAND): fetch the transcript;
 *                w' = w + TRANSCRIPT_WEIGHT·(S(centroid of its first two 600-character chunks) − TRANSCRIPT_NEUTRAL)
 *   decision     whitelist: show iff a ≥ τ and a − b > MARGIN (a, b = best allow / block score); blocklist only: hide iff b ≥ τ
 *
 * Run from the project root:   node eval/experiments/integrate-accuracy/final.mjs [--split holdout] [--quick]
 * Nothing in the scorer reads labels, sourceKind or split; videos are read only through fieldsFor(video, tier, channels).
 */
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { LEXICON } from '../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../src/engine/reference-corpus.ts';
import { fieldsFor } from '../../lib/data.mjs';
import { DIMS, E, dot, embedAll } from '../../lib/embed.mjs';

/** Every constant of the pipeline. `tau` is the single default strictness threshold shared by cards and watch pages. */
export const PARAMS = {
  tau: 3.5,                 // default threshold (score units; 1 unit = 0.1 cosine)
  margin: 0,                // whitelist mode: show iff a ≥ tau and a − b > margin (the never-show list wins ties)
  // text score
  W: 0.5,                   // weight of each local-scaling term
  K_CEILING: 3,             // anchor ceiling: top-3 mean over the 123 reference titles
  K_CROWD: 10,              // text crowd: top-10 mean over the knowledge-base topic names
  HINT: 0.6,                // weight of the best term in the term branch
  UNIT: 0.1, OFFSET: 4,     // display scale
  LEXICON_MIN_SIM: 0.85,    // lexicon lookup: exact name, else nearest lexicon name with at least this cosine
  KB_MAX_TERMS: 16,         // knowledge-base terms used (entries have 10–16)
  KB_TERM_PENALTY: 0.03,    // cosine units, subtracted from the term branch of knowledge-base topics
  // watch page
  DESCRIPTION_CHARS: 600, MAX_TAGS: 40,
  WATCH_HANDICAP: 0.3,      // the three watch-only texts must beat the card text by this much
  // card close call: channel lift
  CHANNEL_UPLOADS: 15, CHANNEL_TOP: 3, CHANNEL_WEIGHT: 0.5,
  CHANNEL_OFFSET: 0.5,      // subtracted from the channel profile (selection bias of a top-3 of 15)
  CHANNEL_BAND: 1.25,       // lift only when tau − band ≤ card score < tau
  // watch close call: transcript
  TRANSCRIPT_CHARS: 1200, TRANSCRIPT_CHUNK: 600, TRANSCRIPT_MIN_WORDS: 50,
  TRANSCRIPT_WEIGHT: 0.5,
  TRANSCRIPT_NEUTRAL: 3.2,  // transcript score that is neutral evidence (does not follow the slider)
  TRANSCRIPT_BAND: 0.5,     // second opinion only when |watch score − tau| < band
};

// ───────────────────────────── text recipes ─────────────────────────────
export const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
/** "#PythonForBeginners" → "Python For Beginners" */
export const hashtagWords = (h) => clean(String(h).replace(/^#/, '').replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2'));
export const cardText = (f) => (clean(f.channel) ? `${clean(f.title)} — ${clean(f.channel)}` : clean(f.title));

/** The watch-only texts { category?, tags?, description? }; a text is omitted when its field is empty. */
export function watchTexts(f, P = PARAMS) {
  const card = cardText(f), out = {};
  const category = clean(f.category);
  if (category) out.category = `${category}: ${card}`;
  const tagList = [...(f.tags ?? []).map(clean).filter(Boolean).slice(0, P.MAX_TAGS), ...(f.hashtags ?? []).map(hashtagWords).filter(Boolean)].join(', ');
  if (tagList) out.tags = `${card}. ${tagList}`;
  const description = clean(f.description).slice(0, P.DESCRIPTION_CHARS).trim();
  if (description) out.description = `${card}. ${description}`;
  return out;
}

/** Channel uploads: cleaned titles (title only), de-duplicated case-insensitively, first CHANNEL_UPLOADS. fieldsFor already excludes the video itself. */
export function uploadTitles(f, P = PARAMS) {
  const seen = new Set(), out = [];
  for (const r of f.channelRecent ?? []) {
    const title = clean(r.title), key = title.toLowerCase();
    if (!title || seen.has(key)) continue;
    seen.add(key); out.push(title);
    if (out.length >= P.CHANNEL_UPLOADS) break;
  }
  return out;
}

const distinctWords = (text) => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)).size;
function chunksOf(text, size) {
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
/** Transcript chunks: whitespace collapsed, first 1,200 characters, 600-character chunks cut at the last space, a trailing piece under 200 characters dropped; [] = no usable speech. */
export function transcriptChunks(f, P = PARAMS) {
  const start = clean(f.transcript).slice(0, P.TRANSCRIPT_CHARS);
  if (!start || distinctWords(start) < P.TRANSCRIPT_MIN_WORDS) return [];
  return chunksOf(start, P.TRANSCRIPT_CHUNK).filter((piece, i) => i === 0 || piece.length >= 200);
}

// ───────────────────────────── topic lookup ─────────────────────────────
export const norm = (s) => clean(s).toLowerCase().replace(/[’']/g, "'").replace(/&/g, 'and');
/** norm + drop one trailing "s" from every word longer than 3 characters that does not end in "ss". */
export const fold = (s) => norm(s).split(' ').map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ');

export function lexiconLookup(phrase, lexicon, minSim) {
  const name = clean(phrase).toLowerCase();
  const exact = lexicon.find((e) => e.names.some((n) => n.toLowerCase() === name));
  if (exact) return exact;
  let best = { sim: -1, entry: null };
  for (const entry of lexicon) for (const n of entry.names) { const sim = dot(E(phrase), E(n)); if (sim > best.sim) best = { sim, entry }; }
  return best.sim >= minSim ? best.entry : null;
}
export function kbLookup(phrase, kb) {
  const key = norm(phrase), folded = fold(phrase);
  const labels = (e) => [e.name, ...(e.aliases ?? [])];
  return kb.find((e) => labels(e).some((l) => norm(l) === key)) ?? kb.find((e) => labels(e).some((l) => fold(l) === folded)) ?? null;
}

/** phrase → { anchors: [{ kind, text, label }], source, termPenalty }. First hit wins: lexicon, knowledge base, name alone. */
export function topicAnchors(phrase, { lexicon, kb, P, sw }) {
  const anchors = [{ kind: 'name', text: phrase, label: phrase }];
  const lex = sw.noLexicon ? null : lexiconLookup(phrase, lexicon, P.LEXICON_MIN_SIM);
  if (lex) return { anchors: [...anchors, ...lex.terms.map((t) => ({ kind: 'term', text: t, label: t }))], source: 'lexicon', termPenalty: 0 };
  const entry = sw.noKb ? null : kbLookup(phrase, kb);
  if (!entry) return { anchors, source: 'name', termPenalty: 0 };
  const seen = new Set([norm(phrase)]);
  for (const t of entry.terms.slice(0, P.KB_MAX_TERMS)) {
    if (seen.has(norm(t))) continue;
    seen.add(norm(t));
    anchors.push({ kind: 'term', text: sw.plainTerms ? t : `${phrase}: ${t}`, label: t });
  }
  return { anchors, source: `kb:${entry.name}`, termPenalty: P.KB_TERM_PENALTY };
}

// ───────────────────────────── vectors ─────────────────────────────
function topMean(values, k) {
  const sorted = Float32Array.from(values).sort();
  const n = Math.min(k, sorted.length);
  let sum = 0;
  for (let i = 1; i <= n; i++) sum += sorted[sorted.length - i];
  return n ? sum / n : 0;
}
const pack = (vectors) => { const flat = new Float32Array(vectors.length * DIMS); vectors.forEach((v, i) => flat.set(v, i * DIMS)); return { flat, n: vectors.length }; };
function simsTo(vector, { flat, n }) {
  const out = new Float32Array(n);
  for (let i = 0, o = 0; i < n; i++, o += DIMS) { let s = 0; for (let d = 0; d < DIMS; d++) s += vector[d] * flat[o + d]; out[i] = s; }
  return out;
}
function unitMean(vectors) {
  const out = new Float32Array(DIMS);
  for (const v of vectors) for (let i = 0; i < DIMS; i++) out[i] += v[i];
  let n = 0;
  for (let i = 0; i < DIMS; i++) n += out[i] * out[i];
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < DIMS; i++) out[i] /= n;
  return out;
}
const meanTop = (sortedDesc, k) => { const n = Math.min(k, sortedDesc.length); let s = 0; for (let i = 0; i < n; i++) s += sortedDesc[i]; return n ? s / n : null; };

// crowd(text) depends only on the knowledge-base names and K_CROWD: cache it across tiers (the harness reloads kb.json per tier)
const crowdCaches = new Map();
/** int8 = true stores the cohort the way the extension ships it: round(x · 127 / maxAbs) per component, one global scale. */
function crowdCacheFor(names, k, int8 = false) {
  const key = `${k}|${int8}|${createHash('sha1').update(names.join('\n')).digest('hex')}`;
  if (!crowdCaches.has(key)) {
    const cohort = pack(names.map((n) => E(n)));
    if (int8) { let m = 0; for (const x of cohort.flat) m = Math.max(m, Math.abs(x)); for (let i = 0; i < cohort.flat.length; i++) cohort.flat[i] = Math.round((cohort.flat[i] / m) * 127) * (m / 127); }
    crowdCaches.set(key, { cohort, memo: new Map() });
  }
  return crowdCaches.get(key);
}

// ───────────────────────────── the scorer ─────────────────────────────
/**
 * makeScorerWith(overrides, switches) → makeScorer for the harness.
 *   overrides  replace constants of PARAMS (ablations, sensitivity)
 *   switches   { lexicon, noLexicon, noKb, plainTerms, noCeiling, noCrowd, drop: ['category' | 'tags' | 'description'],
 *                noChannel, noTranscript, channelOnWatch, comments: { floor, band }, int8 }   — ablations and checks only
 * The returned scorer is (video, phrase) → number and carries .explain(video, phrase) → { score, label, ... }.
 */
export function makeScorerWith(overrides = {}, sw = {}) {
  const P = { ...PARAMS, ...overrides };
  return async function makeScorer({ videos, phrases, tier, channels, kb }) {
    const lexicon = sw.lexicon ?? LEXICON;
    const fieldsOf = new Map(videos.map((v) => [v.videoId, fieldsFor(v, tier, channels)]));

    // 1. texts of every video (only what the tier provides)
    const textsOf = new Map();
    for (const [id, f] of fieldsOf) {
      const t = { card: cardText(f) };
      if ('description' in f) Object.assign(t, watchTexts(f, P));
      if ('channelRecent' in f) t.uploads = uploadTitles(f, P);
      if ('transcript' in f) t.chunks = transcriptChunks(f, P);
      if ('comments' in f && sw.comments) t.comments = (f.comments ?? []).map((c) => clean(c.text)).filter(Boolean).slice(0, 12);
      textsOf.set(id, t);
    }
    const names = kb.map((e) => e.name).filter(Boolean);
    await embedAll([...REFERENCE_CORPUS, ...phrases, ...lexicon.flatMap((e) => e.names), ...names,
      ...[...textsOf.values()].flatMap((t) => [t.card, t.category, t.tags, t.description, ...(t.uploads ?? []), ...(t.chunks ?? []), ...(t.comments ?? [])]).filter(Boolean)]);

    // 2. topic models (once per topic): anchors and their ceilings
    const specs = new Map(phrases.map((p) => [p, topicAnchors(p, { lexicon, kb, P, sw })]));
    await embedAll([...specs.values()].flatMap((s) => s.anchors.map((a) => a.text)));
    const reference = pack(REFERENCE_CORPUS.map((t) => E(t)));
    const models = new Map([...specs].map(([phrase, s]) => [phrase, {
      ...s,
      anchors: s.anchors.map((a) => { const vector = E(a.text); return { ...a, vector, ceiling: sw.noCeiling ? 0 : topMean(simsTo(vector, reference), P.K_CEILING) }; }),
    }]));

    // 3. per text (once): vector and crowd
    const { cohort, memo: crowdMemo } = crowdCacheFor(names, P.K_CROWD, Boolean(sw.int8));
    const crowdOf = (key, vector) => {
      if (sw.noCrowd) return 0;
      if (!crowdMemo.has(key)) crowdMemo.set(key, topMean(simsTo(vector, cohort), P.K_CROWD));
      return crowdMemo.get(key);
    };
    const item = (text) => ({ vector: E(text), crowd: crowdOf(`t:${text}`, E(text)) });
    const itemsOf = new Map();
    for (const [id, t] of textsOf) {
      const it = { card: item(t.card) };
      for (const k of ['category', 'tags', 'description']) if (t[k] && !sw.drop?.includes(k)) it[k] = item(t[k]);
      if (t.uploads) it.uploads = t.uploads.map((title) => ({ ...item(title), title }));
      if (t.chunks?.length) { const c = unitMean(t.chunks.map((x) => E(x))); it.transcript = { vector: c, crowd: crowdOf(`c:${t.chunks.join('\u0001')}`, c) }; }
      if (t.comments) it.comments = t.comments.map((text) => item(text));
      itemsOf.set(id, it);
    }
    const probe = fieldsOf.values().next().value ?? {};
    const tierHas = { watch: 'description' in probe, channel: 'channelRecent' in probe, transcript: 'transcript' in probe };

    /** S(text, topic) and the term that carried it (null when the name alone did). */
    const S = (it, model) => {
      let name = -Infinity, term = -Infinity, via = null;
      for (const a of model.anchors) {
        const local = dot(it.vector, a.vector) - P.W * a.ceiling;
        if (a.kind === 'name') { if (local > name) name = local; } else if (local > term) { term = local; via = a.label; }
      }
      const branch = P.HINT * term + (1 - P.HINT) * name - model.termPenalty;
      const useTerm = Number.isFinite(term) && branch > name;
      return { score: P.OFFSET + ((useTerm ? branch : name) - P.W * it.crowd) / P.UNIT, via: useTerm ? via : null };
    };

    const cache = new Map();
    const explain = (video, phrase) => {
      const key = `${video.videoId}\u0000${phrase}`;
      if (cache.has(key)) return cache.get(key);
      const it = itemsOf.get(video.videoId), model = models.get(phrase);
      const card = S(it.card, model);
      const x = { topic: phrase, source: model.source, card: card.score, field: 'title', via: card.via };
      let s = card.score;

      // watch page: the free fields, handicapped against the card text
      for (const k of ['category', 'tags', 'description']) {
        if (!it[k]) continue;
        const r = S(it[k], model);
        if (r.score - P.WATCH_HANDICAP > s) { s = r.score - P.WATCH_HANDICAP; x.field = k; x.via = r.via; }
      }
      x.page = s;

      // card close call: one-sided lift towards the channel profile (feed cards only)
      if (tierHas.channel && !sw.noChannel && (!tierHas.watch || sw.channelOnWatch) && s >= P.tau - P.CHANNEL_BAND && s < P.tau) {
        x.channelRequested = true;
        if (it.uploads.length) {
          const scored = it.uploads.map((u) => ({ title: u.title, score: S(u, model).score })).sort((a, b) => b.score - a.score);
          x.profile = meanTop(scored.map((u) => u.score), P.CHANNEL_TOP) - P.CHANNEL_OFFSET;
          x.bestUpload = scored[0].title;
          const lifted = s + P.CHANNEL_WEIGHT * (x.profile - s);
          if (lifted > s) { s = lifted; x.lifted = true; }
        }
      }

      // watch close call: the transcript as a second opinion, averaged in
      if (tierHas.transcript && !sw.noTranscript && s >= P.tau - P.TRANSCRIPT_BAND && s < P.tau + P.TRANSCRIPT_BAND) {
        x.transcriptRequested = true;
        if (it.transcript) { // no usable transcript = exactly neutral
          x.beforeTranscript = s;
          x.transcript = S(it.transcript, model).score;
          s += P.TRANSCRIPT_WEIGHT * (x.transcript - P.TRANSCRIPT_NEUTRAL);
        }
      }

      // NOT SHIPPED (measured for the record): comment rescue for near misses
      if (sw.comments && it.comments && s >= P.tau - sw.comments.band && s < P.tau && it.comments.length >= 3) {
        const c = meanTop(it.comments.map((cm) => S(cm, model).score).sort((a, b) => b - a), 3);
        if (c >= Math.max(P.tau, sw.comments.floor)) s = Math.max(s, c);
      }

      x.score = s;
      x.label = debugLabel(x, P);
      cache.set(key, x);
      return x;
    };
    const score = (video, phrase) => explain(video, phrase).score;
    score.explain = explain;
    score.models = models;
    return score;
  };
}

/** "3.92 ≥ 3.5 system design [lexicon]: watch page 3.92 (tags, via load balancing and caching; card 3.10)" … */
export function debugLabel(x, P = PARAMS) {
  const n = (v) => v.toFixed(2);
  const src = x.source === 'name' ? 'name only' : x.source;
  let how = x.field === 'title' ? `card ${n(x.card)}${x.via ? ` (via ${x.via})` : ''}` : `watch page ${n(x.page)} (${x.field}${x.via ? `, via ${x.via}` : ''}; card ${n(x.card)})`;
  if (x.lifted) how += ` → channel lift ${n(x.beforeTranscript ?? x.score)} (profile ${n(x.profile)}, e.g. "${x.bestUpload}")`;
  else if (x.channelRequested) how += ` → channel checked, no lift (profile ${x.profile === undefined ? 'n/a' : n(x.profile)})`;
  if (x.transcript !== undefined) how += ` → transcript ${n(x.transcript)} → ${n(x.score)}`;
  else if (x.transcriptRequested) how += ' → transcript unusable, unchanged';
  return `${n(x.score)} ${x.score >= P.tau ? '≥' : '<'} ${P.tau} ${x.topic} [${src}]: ${how}`;
}

/** Harness contract. */
export const makeScorer = makeScorerWith();

/**
 * Whitelist/blacklist resolution (harness contract: ({ allow, block }, params) → show?).
 *   blocklist only:  hide iff the best block score reaches tau
 *   otherwise:       show iff best allow score ≥ tau AND it beats the best block score by more than `margin` (0: block wins ties)
 */
export function resolve({ allow, block }, { tau = PARAMS.tau, margin = PARAMS.margin } = PARAMS) {
  const a = allow.length ? Math.max(...allow) : null;
  const b = block.length ? Math.max(...block) : -Infinity;
  if (a === null) return !(b >= tau);
  if (a < tau) return false;
  return a - b > margin;
}

// ───────────────────────────── measurement (runs only when executed) ─────────────────────────────
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { report, loadSplit, loadKB } = await import('../../lib/run.mjs');
  const { withPhrasings } = await import('../../lib/personas.mjs');
  const { summarize, tasksOf, personasAt, memoize, f1, prf, meanOf } = await import('./evalkit.mjs');
  const { withoutTopics } = await import('./unknown.mjs');
  const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
  const split = arg('--split') ?? 'dev';
  const quick = process.argv.includes('--quick');
  const TIERS = ['card', 'card+channel', 'watch', 'watch+transcript', 'watch+all'];
  const data = { ...loadSplit(split), kb: loadKB() };
  data.phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
  const ctx = (tier, kb = data.kb) => ({ videos: data.videos, phrases: data.phrases, tier, channels: data.channels, kb });
  const nPhr = Math.max(...data.topics.map((t) => t.phrasings.length));
  const idxs = [...Array(nPhr).keys()];

  // 1. fixed constants, harness report
  console.log(`\nPARAMS ${JSON.stringify(PARAMS)}`);
  const fixed = await report('integrate-accuracy FINAL — fixed constants', makeScorer, { params: PARAMS, resolve, tiers: TIERS, split });

  // 2. the same scores in detail: split-averaged cvMacroF1, F1 at the fixed threshold, per phrasing and persona half
  const detail = (score) => {
    const tasks = tasksOf(score, data, idxs);
    const sum = summarize(tasks, PARAMS.tau);
    const per = personasAt(score, resolve, PARAMS, data, idxs);
    const keys = [...new Set(tasks.map((t) => t.topic))];
    const f1At = idxs.map((i) => meanOf(keys.map((k) => meanOf(tasks.filter((t) => t.topic === k && t.idx === i).map((t) => prf(t.scores, t.labels, PARAMS.tau).f1)))));
    return { sum, per, f1At, tasks };
  };
  const rowOf = (name, d) => `${name.padEnd(44)} ${f1(d.sum.mAP)} ${f1(d.sum.cvAll, 6)} ${f1(d.sum.fixedF1, 6)} | ${f1(d.per.accuracy)} ${f1(d.per.wronglyShown, 6)} ${f1(d.per.wronglyHidden, 6)} ${String(d.per.errors).padStart(5)}`;
  const HEAD = `${''.padEnd(44)}   mAP  cvAll  F1@tau |   acc  shown hidden  errs`;
  console.log(`\n=== fixed constants in detail (cvAll = cvMacroF1 averaged over every balanced halving of the topics; F1@tau = macro-F1 at tau ${PARAMS.tau}; errs = wrong persona decisions) ===`);
  console.log(`${HEAD} | acc per half ${Object.keys(personasAt(fixed[0].score, resolve, PARAMS, data, idxs).perHalf).sort().join('/')} | acc per phrasing ${idxs.join('/')} | F1@tau per phrasing | shown/hidden per phrasing`);
  const details = {};
  for (const r of fixed) {
    const d = (details[r.tier] = detail(r.score));
    const halves = Object.keys(d.per.perHalf).sort();
    console.log(`${rowOf(r.tier, d)} | ${halves.map((h) => f1(d.per.perHalf[h].accuracy)).join(' ')} | ${idxs.map((i) => f1(d.per.perPhrasing[i].accuracy)).join(' ')} | ${d.f1At.map((x) => f1(x)).join(' ')} | ${idxs.map((i) => `${f1(d.per.perPhrasing[i].wronglyShown, 4)}/${f1(d.per.perPhrasing[i].wronglyHidden, 4)}`).join(' ')}`);
  }
  console.log('per persona half: accuracy / wrongly shown / wrongly hidden');
  for (const r of fixed) { const p = details[r.tier].per.perHalf; console.log(`  ${r.tier.padEnd(18)} ${Object.keys(p).sort().map((h) => `${h}: ${f1(p[h].accuracy)} / ${f1(p[h].wronglyShown, 4)} / ${f1(p[h].wronglyHidden, 4)}`).join('    ')}`); }

  // 3. how often each request would be made at the default threshold
  console.log('\n=== requests at the default threshold ===');
  {
    const personas = withPhrasings(data.personas, data.topics, idxs);
    for (const [what, tier, flag] of [['channel feed (card close call)', 'card+channel', 'channelRequested'], ['transcript (watch close call)', 'watch+transcript', 'transcriptRequested']]) {
      const score = await makeScorer(ctx(tier));
      let decisions = 0, hit = 0, pairs = 0, pairHit = 0;
      const channelsHit = new Set(), channelsSeen = new Set();
      for (const persona of personas) for (const video of data.videos) {
        decisions++;
        const asked = [...persona.allowPhrases, ...persona.blockPhrases].some((p) => score.explain(video, p)[flag]);
        if (asked) hit++;
        channelsSeen.add(`${persona.name}|${persona.phrasing}|${video.channelId}`); if (asked) channelsHit.add(`${persona.name}|${persona.phrasing}|${video.channelId}`);
      }
      for (const video of data.videos) for (const p of data.phrases) { pairs++; if (score.explain(video, p)[flag]) pairHit++; }
      console.log(`${what.padEnd(34)} ${f1(hit / decisions)}% of video × persona decisions, ${f1(pairHit / pairs)}% of video × topic pairs${flag === 'channelRequested' ? `, ${f1(channelsHit.size / channelsSeen.size)}% of distinct channels per persona (requests after caching)` : ''}`);
    }
  }
  // 3b. debug labels (first example of each kind, picked without labels)
  console.log('\n=== debug-label examples ===');
  {
    const want = { 'card': (x) => x.field === 'title' && x.score >= PARAMS.tau && x.via, 'watch': (x) => x.field !== 'title' && x.score >= PARAMS.tau, 'card+channel': (x) => x.lifted && x.score >= PARAMS.tau, 'watch+transcript': (x) => x.transcript !== undefined && (x.beforeTranscript >= PARAMS.tau) !== (x.score >= PARAMS.tau) };
    for (const [tier, test] of Object.entries(want)) {
      const score = await makeScorer(ctx(tier));
      let shown = 0;
      outer: for (const video of data.videos) for (const p of data.phrases) { const x = score.explain(video, p); if (test(x)) { console.log(`  [${tier}] "${clean(video.title).slice(0, 60)}" → ${x.label}`); if (++shown >= 2) break outer; break; } }
    }
  }
  if (quick) process.exit(0);

  // 4. harness cross-validated numbers, for reference (thresholds tuned on the other persona half; bands stay centred on PARAMS.tau)
  const grid = [-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6].flatMap((dt) => [0, 0.25].map((margin) => ({ tau: PARAMS.tau + dt, margin })));
  await report('integrate-accuracy FINAL — harness cross-validation across persona halves (reference only)', makeScorer, { resolve, grid, tiers: TIERS, split });

  // 5. unknown topics: every lexicon and knowledge-base entry that any phrasing of the evaluated topics matches is removed
  const unknown = await withoutTopics(data.kb, data.topics, { lexicon: (p, lex) => lexiconLookup(p, lex, PARAMS.LEXICON_MIN_SIM), kb: kbLookup });
  console.log(`\n=== unknown topics: removed ${unknown.removed.kb.length} knowledge-base entries (${unknown.removed.kb.join(', ')}) and ${unknown.removed.lexicon.length} lexicon entries (${unknown.removed.lexicon.join(', ')}) ===`);
  const makeUnknown = (c) => makeScorerWith({}, { lexicon: unknown.lexicon })({ ...c, kb: unknown.kb });
  const unk = await report('integrate-accuracy FINAL — unknown topics, same fixed constants', makeUnknown, { params: PARAMS, resolve, tiers: TIERS, split });
  console.log(HEAD);
  for (const r of unk) console.log(rowOf(`${r.tier} [unknown]`, detail(r.score)));

  // 6. ablations: one component removed (or one rejected component added) at a time, same fixed constants
  console.log(`\n=== ablations (fixed constants; Δ = difference to the final pipeline on the same tier) ===`);
  console.log(`${HEAD} |  ΔcvAll  ΔF1@tau   Δacc  Δerrs`);
  const measure = async (make, tier) => detail(memoize(await make(ctx(tier))));
  const ablate = async (name, make, tiers) => {
    for (const tier of tiers) {
      const d = await measure(make, tier), ref = details[tier];
      console.log(`${rowOf(`${name} · ${tier}`, d)} | ${f1(d.sum.cvAll - ref.sum.cvAll, 7)} ${f1(d.sum.fixedF1 - ref.sum.fixedF1, 8)} ${f1(d.per.accuracy - ref.per.accuracy, 6)} ${String(d.per.errors - ref.per.errors).padStart(6)}`);
    }
  };
  for (const tier of TIERS) console.log(rowOf(`FINAL · ${tier}`, details[tier]));
  const CW = ['card', 'watch'], ALL4 = ['card', 'card+channel', 'watch', 'watch+transcript'];
  await ablate('no knowledge-base terms (lexicon only)', makeScorerWith({}, { noKb: true }), ALL4);
  await ablate('no lexicon (knowledge base only)', makeScorerWith({}, { noLexicon: true }), ALL4);
  await ablate('no terms at all (name only)', makeScorerWith({}, { noKb: true, noLexicon: true }), ALL4);
  await ablate('KB terms plain, not "<phrase>: <term>"', makeScorerWith({}, { plainTerms: true }), ALL4);
  await ablate('KB term penalty 0', makeScorerWith({ KB_TERM_PENALTY: 0 }), ALL4);
  await ablate('watch: no category text', makeScorerWith({}, { drop: ['category'] }), ['watch', 'watch+transcript']);
  await ablate('watch: no tags text', makeScorerWith({}, { drop: ['tags'] }), ['watch', 'watch+transcript']);
  await ablate('watch: no description text', makeScorerWith({}, { drop: ['description'] }), ['watch', 'watch+transcript']);
  await ablate('watch: handicap 0', makeScorerWith({ WATCH_HANDICAP: 0 }), ['watch', 'watch+transcript']);
  await ablate('channel lift off', makeScorerWith({}, { noChannel: true }), ['card+channel']);
  await ablate('channel lift: profile offset 0', makeScorerWith({ CHANNEL_OFFSET: 0 }), ['card+channel']);
  await ablate('channel lift: no band (always fetch)', makeScorerWith({ CHANNEL_BAND: 1e9 }), ['card+channel']);
  await ablate('transcript off', makeScorerWith({}, { noTranscript: true }), ['watch+transcript']);
  await ablate('transcript: no band (always fetch)', makeScorerWith({ TRANSCRIPT_BAND: 1e9 }), ['watch+transcript']);
  await ablate('knowledge-base name vectors as int8', makeScorerWith({}, { int8: true }), ALL4);
  await ablate('ADDED channel lift on the watch page', makeScorerWith({}, { channelOnWatch: true }), ['watch+all']);
  await ablate('ADDED comment rescue (floor 4.0, band 0.5)', makeScorerWith({}, { comments: { floor: 4.0, band: 0.5 } }), ['watch+all']);
  await ablate('ADDED comment rescue (floor 3.8, band 1.0)', makeScorerWith({}, { comments: { floor: 3.8, band: 1.0 } }), ['watch+all']);

  // resolution rule (same scores)
  console.log('\nresolution rule on the final scores: accuracy / wrongly shown / wrongly hidden / wrong decisions');
  const shipping = ({ allow, block }, { tau, margin }) => { const a = allow.length ? Math.max(...allow) : null, b = block.length ? Math.max(...block) : -Infinity; if (a === null) return !(b >= tau); if (a < tau) return false; return !(b >= tau && b >= a - margin); };
  const veto = ({ allow, block }, { tau }) => { const a = allow.length ? Math.max(...allow) : null, b = block.length ? Math.max(...block) : -Infinity; if (a === null) return !(b >= tau); return a >= tau && !(b >= tau); };
  const ignore = ({ allow, block }, { tau }) => { const a = allow.length ? Math.max(...allow) : null, b = block.length ? Math.max(...block) : -Infinity; if (a === null) return !(b >= tau); return a >= tau; };
  for (const [name, rule, params] of [['FINAL: a ≥ tau and a − b > 0', resolve, PARAMS], ['margin 0.25', resolve, { ...PARAMS, margin: 0.25 }], ['margin 0.5', resolve, { ...PARAMS, margin: 0.5 }], ['shipping rule (b ≥ tau and b ≥ a − 0.5)', shipping, { tau: PARAMS.tau, margin: 0.5 }], ['absolute veto (b ≥ tau)', veto, PARAMS], ['block list ignored in whitelist mode', ignore, PARAMS]]) {
    console.log(`  ${name.padEnd(40)} ` + fixed.filter((r) => r.tier !== 'watch+all').map((r) => { const p = personasAt(r.score, rule, params, data, idxs); return `${r.tier}: ${f1(p.accuracy)} ${f1(p.wronglyShown, 4)} ${f1(p.wronglyHidden, 4)} ${String(p.errors).padStart(4)}`; }).join(' | '));
  }

  // calibration ablations change the score scale, so each is shown at its own best threshold (card and watch only: no bands involved)
  console.log('\ncalibration ablations at each variant\'s OWN best threshold (card, watch): mAP / macroF1@best (tau) / cvAll / persona accuracy at that tau');
  for (const [name, make] of [['FINAL', makeScorer], ['no ceiling term', makeScorerWith({}, { noCeiling: true })], ['no crowd term', makeScorerWith({}, { noCrowd: true })], ['raw cosine (neither)', makeScorerWith({}, { noCeiling: true, noCrowd: true })]]) {
    const cells = [];
    for (const tier of CW) {
      const score = memoize(await make(ctx(tier)));
      const sum = summarize(tasksOf(score, data, idxs));
      const per = personasAt(score, resolve, { tau: sum.tau, margin: 0 }, data, idxs);
      cells.push(`${tier}: ${f1(sum.mAP)} / ${f1(sum.macroF1)} (${sum.tau.toFixed(2)}) / ${f1(sum.cvAll)} / ${f1(per.accuracy)}`);
    }
    console.log(`  ${name.padEnd(24)} ${cells.join('   |   ')}`);
  }
}
