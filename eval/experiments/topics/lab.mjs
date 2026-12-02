/**
 * Shared machinery for the "topics" track: how a typed phrase is turned into anchors using the
 * knowledge base, and how anchor scores are combined. Everything is driven by one config object so
 * that experiments differ only in data, not in code.
 *
 * Calibration (z-score against the reference titles, contrast penalty) is kept exactly as the
 * shipping baseline so that differences are attributable to the topic representation alone.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { baselineTexts } from '../../lib/baseline.mjs';
import { fieldsFor, loadTopics } from '../../lib/data.mjs';
import { E, centroid, dot, embedAll, mean, stddev } from '../../lib/embed.mjs';
import { evaluateScorer, pct } from '../../lib/metrics.mjs';
import { evaluateTier, loadSplit } from '../../lib/run.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
/** Verbatim copy of src/engine/reference-corpus.ts (the baseline's background titles). */
export const REFERENCE = JSON.parse(readFileSync(join(HERE, 'reference-corpus.json'), 'utf8'));

export const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
/** Same normalisation the knowledge-base build uses for names and aliases. */
export const norm = (s) => clean(s).toLowerCase().replace(/[’']/g, "'").replace(/&/g, 'and');

/** norm() plus a light plural fold ("eating shows" = "eating show"): drop one trailing "s" per word unless it ends in "ss". */
export const stem = (s) => norm(s).split(' ').map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ');

// ───────────────────────────── knowledge-base index ─────────────────────────────

export async function buildIndex(kb, { withContent = true } = {}) {
  await embedAll(kb.flatMap((e) => [e.name, ...e.aliases, ...(withContent ? [...e.terms, ...e.examples] : [])]));
  const exact = new Map();
  const exactStem = new Map();
  const entries = kb.map((e, id) => {
    const labels = [e.name, ...e.aliases];
    for (const l of labels) if (!exact.has(norm(l))) exact.set(norm(l), id);
    for (const l of labels) if (!exactStem.has(stem(l))) exactStem.set(stem(l), id);
    const entry = { ...e, id, labels, labelVecs: labels.map((l) => E(l)), labelCentroid: centroid(labels.map((l) => E(l))) };
    if (withContent) entry.fullCentroid = centroid([...labels, ...e.terms, ...e.examples].map((l) => E(l)));
    return entry;
  });
  return { entries, exact, exactStem };
}

/** Similarity between a phrase vector and an entry under a matching signal. Returns { sim, via }. */
export function entrySim(v, entry, signal, skipLabel = null) {
  if (signal === 'centroid') return { sim: dot(v, entry.labelCentroid), via: entry.name };
  if (signal === 'full') return { sim: dot(v, entry.fullCentroid), via: entry.name };
  if (signal === 'cc') return { sim: 0.5 * dot(v, entry.labelCentroid) + 0.5 * dot(v, entry.fullCentroid), via: entry.name }; // label centroid averaged with whole-entry centroid
  if (signal === 'name') return { sim: dot(v, entry.labelVecs[0]), via: entry.name };
  let best = { sim: -1, via: entry.name };
  entry.labels.forEach((l, i) => {
    if (skipLabel !== null && norm(l) === skipLabel) return;
    const s = dot(v, entry.labelVecs[i]);
    if (s > best.sim) best = { sim: s, via: l };
  });
  if (signal === 'alias') return best;
  if (signal === 'mixfull') return { sim: 0.5 * best.sim + 0.5 * dot(v, entry.fullCentroid), via: best.via }; // best label averaged with whole-entry centroid
  if (signal === 'mix') return { sim: 0.5 * best.sim + 0.5 * dot(v, entry.labelCentroid), via: best.via }; // label max averaged with label centroid
  throw new Error(`unknown signal ${signal}`);
}

/**
 * Maps a typed phrase to knowledge-base entries.
 *   exact     normalised name/alias equality wins outright (sim 1) and, unless expandExact, is the only match
 *   signal    'alias' = max cosine over name and aliases; 'centroid' = cosine to the centroid of name+aliases; 'mix' = their mean
 *   cutoff    minimum similarity of the best non-exact match
 *   topK      at most this many entries
 *   delta     further entries must be within delta of the best one
 *   excluded  Set of entry ids treated as absent (unknown-topic simulation)
 */
export function matchEntries(phrase, index, { signal = 'alias', cutoff = 0.8, topK = 1, delta = 0.05, exact = true, expandExact = false, excluded = null, plural = false } = {}) {
  if (cutoff > 1 && !exact) return [];
  const v = E(phrase);
  const out = [];
  const exactId = exact ? index.exact.get(norm(phrase)) ?? (plural ? index.exactStem?.get(stem(phrase)) : undefined) : undefined;
  if (exactId !== undefined && !excluded?.has(exactId)) {
    out.push({ entry: index.entries[exactId], sim: 1, exact: true, via: phrase });
    if (!expandExact || topK <= 1) return out;
  }
  const scored = [];
  for (const entry of index.entries) {
    if (excluded?.has(entry.id) || entry.id === out[0]?.entry.id) continue;
    const { sim, via } = entrySim(v, entry, signal);
    if (sim >= cutoff) scored.push({ entry, sim, exact: false, via });
  }
  scored.sort((a, b) => b.sim - a.sim);
  const top = out.length ? Infinity : scored[0]?.sim ?? 0;
  for (const m of scored) {
    if (out.length >= topK) break;
    if (out.length && !out[0].exact && m.sim < top - delta) break;
    out.push(m);
  }
  return out;
}

/**
 * Turns matches into anchor specs [{ text, kind: 'name' | 'term', source }].
 *   aliasKind      how the matched entry's aliases are used: 'name' (paraphrases of the phrase), 'term', or null
 *   entryNameKind  how the entry's own name is used when the match was not exact
 *   nTerms / nExamples   how many of each to take (split across entries when several match)
 *   select         'first' (knowledge-base order) or 'near' (closest to the typed phrase first)
 *   maxAnchors     hard cap, the product budget
 */
export function buildAnchors(phrase, matches, { aliasKind = null, entryNameKind = 'term', nTerms = 12, nExamples = 0, select = 'first', maxAnchors = 40, exampleKind = 'term', template = 'plain', exampleTemplate = 'plain', perEntry = true } = {}) {
  const TEMPLATES = { plain: (t) => t, ctx: (t) => `${phrase}: ${t}`, ctxAfter: (t) => `${t} (${phrase})`, ctxSpace: (t) => `${phrase} ${t}` };
  const anchors = [{ text: phrase, kind: 'name', source: 'typed' }];
  const seen = new Set([norm(phrase)]);
  const add = (raw, kind, source, tpl = 'plain') => { if (kind && raw && !seen.has(norm(raw)) && anchors.length < maxAnchors) { seen.add(norm(raw)); anchors.push({ text: TEMPLATES[tpl](raw), raw, kind, source, sim: simOf.get(source) ?? 1 }); } };
  const simOf = new Map(matches.map((m) => [m.entry.name, m.sim]));
  const v = E(phrase);
  const pick = (list, n) => {
    const per = perEntry ? n : Math.max(1, Math.floor(n / Math.max(1, matches.length)));
    const sorted = select === 'near' ? [...list].sort((a, b) => dot(v, E(b)) - dot(v, E(a))) : select === 'far' ? [...list].sort((a, b) => dot(v, E(a)) - dot(v, E(b))) : list;
    return n > 0 ? sorted.slice(0, per) : [];
  };
  for (const m of matches) {
    if (norm(m.entry.name) !== norm(phrase)) add(m.entry.name, m.exact ? aliasKind : entryNameKind, m.entry.name);
    if (aliasKind) for (const a of m.entry.aliases) add(a, aliasKind, m.entry.name);
  }
  for (const m of matches) for (const t of pick(m.entry.terms, nTerms)) add(t, 'term', m.entry.name, template);
  for (const m of matches) for (const t of pick(m.entry.examples, nExamples)) add(t, exampleKind, m.entry.name, exampleTemplate);
  return anchors;
}

// ───────────────────────────── scoring ─────────────────────────────

const AGG = {
  max: (zs) => Math.max(...zs),
  top2: (zs) => topMean(zs, 2),
  top3: (zs) => topMean(zs, 3),
  mean: (zs) => mean(zs),
};
function topMean(zs, m) { const s = [...zs].sort((a, b) => b - a).slice(0, m); return mean(s); }

/** Builds the per-topic model: calibrated anchors plus the off-topic background mask (as the baseline does). */
export function buildModel(anchorSpecs, refVecs, cfg) {
  const onTopic = new Array(refVecs.length).fill(false);
  let specs = anchorSpecs;
  if (cfg.prototype) {
    // replace all term anchors (or each kind) by a single centroid prototype
    const terms = specs.filter((a) => a.kind !== 'name');
    const names = specs.filter((a) => a.kind === 'name');
    specs = [];
    if (cfg.prototype === 'terms' || cfg.prototype === 'both') {
      if (cfg.prototype === 'both') specs.push({ text: names.map((n) => n.text).join(' + '), kind: 'name', vector: centroid(names.map((n) => E(n.text))), source: 'centroid' });
      else specs.push(...names);
      if (terms.length) specs.push({ text: `centroid of ${terms.length} anchors`, kind: 'term', vector: centroid(terms.map((n) => E(n.text))), source: 'centroid' });
    } else if (cfg.prototype === 'all') {
      specs.push({ text: 'centroid of all anchors', kind: 'name', vector: centroid(anchorSpecs.map((n) => E(n.text))), source: 'centroid' });
    } else if (cfg.prototype === 'add') {
      specs.push(...anchorSpecs);
      if (terms.length) specs.push({ text: `centroid of ${terms.length} anchors`, kind: 'term', vector: centroid(terms.map((n) => E(n.text))), source: 'centroid' });
    }
  }
  const anchors = specs.map((a) => {
    const vector = a.vector ?? E(a.text);
    const sims = refVecs.map((r) => dot(vector, r));
    const mu = mean(sims);
    const sigma = Math.max(stddev(sims, mu), 0.03);
    sims.forEach((s, i) => { if ((s - mu) / sigma >= 2) onTopic[i] = true; });
    return { ...a, vector, mean: mu, std: sigma, refSims: sims };
  });
  const model = { anchors, bgMask: onTopic.map((x) => !x) };
  if (cfg.recal) {
    // Re-standardise the aggregated term score against the reference titles, so that "best of N anchors"
    // means the same thing whatever N is.
    const terms = anchors.filter((a) => a.kind !== 'name');
    if (terms.length) {
      const agg = AGG[cfg.termAgg ?? 'max'];
      const vals = refVecs.map((_, i) => agg(terms.map((a) => (a.refSims[i] - a.mean) / a.std)));
      const mu = mean(vals);
      model.termRecal = { mean: mu, std: Math.max(stddev(vals, mu), 1e-6) };
    }
    const names = anchors.filter((a) => a.kind === 'name');
    if (names.length > 1) {
      const vals = refVecs.map((_, i) => Math.max(...names.map((a) => (a.refSims[i] - a.mean) / a.std)));
      const mu = mean(vals);
      model.nameRecal = { mean: mu, std: Math.max(stddev(vals, mu), 1e-6) };
    }
  }
  return model;
}

/** Scores one text vector against a topic model. `refSims` = the text's similarities to every reference title. */
export function scoreVector(vector, refSims, model, cfg, explain = null) {
  const cw = cfg.contrastWeight ?? 0.5;
  const w = cfg.hintWeight ?? 0.6;
  let nearest = -1;
  for (let i = 0; i < refSims.length; i++) if (model.bgMask[i] && refSims[i] > nearest) nearest = refSims[i];
  let name = -Infinity, bestName = null, bestTerm = null;
  const terms = [];
  const groups = cfg.confidence ? new Map() : null;
  for (const a of model.anchors) {
    const sim = dot(vector, a.vector);
    const z = (sim - a.mean) / a.std - (cw * Math.max(0, nearest - sim)) / a.std;
    if (a.kind === 'name') { if (z > name) { name = z; bestName = a; } }
    else {
      terms.push(z); if (!bestTerm || z > bestTerm.z) bestTerm = { a, z };
      if (groups) { const g = groups.get(a.source); if (!g || z > g.z) groups.set(a.source, { z, a }); }
    }
  }
  if (groups && terms.length) {
    // every matched entry is one group; its say is scaled by how confidently the phrase matched it
    const { lo, hi } = cfg.confidence;
    let best = name, via = bestName?.text;
    for (const g of groups.values()) {
      const conf = Math.min(1, Math.max(0, ((g.a.sim ?? 1) - lo) / (hi - lo)));
      const wg = w * conf;
      const s = wg * g.z + (1 - wg) * name;
      if (s > best) { best = s; via = g.a.text; }
    }
    if (explain) explain.via = via;
    return best;
  }
  if (model.nameRecal) name = (name - model.nameRecal.mean) / model.nameRecal.std;
  if (!terms.length) { if (explain) explain.via = bestName?.text; return name; }
  let term = AGG[cfg.termAgg ?? 'max'](terms);
  if (model.termRecal) term = (term - model.termRecal.mean) / model.termRecal.std;
  const blended = cfg.combine === 'max' ? term : cfg.combine === 'mean' ? (term + name) / 2 : w * term + (1 - w) * name;
  if (explain) explain.via = blended > name ? bestTerm.a.text : bestName?.text;
  return Math.max(name, blended);
}

/**
 * The scorer factory used by every experiment.
 * cfg = { match: {...matchEntries options} | null, anchors: {...buildAnchors options}, ...scoring options,
 *         unknown: Set<phrase> | 'all' | null   (phrases whose matched entries are removed first),
 *         unknownMode: 'rematch' (default: fall through to the next-nearest entries) | 'nothing' }
 */
export const LAST = { resolved: null };
export const describeResolved = (resolved = LAST.resolved) => [...resolved].map(([p, r]) => `   ${p.padEnd(28)} → ${r.matches.map((m) => `${m.entry.name}${m.exact ? ' (exact)' : ` ${m.sim.toFixed(2)}`}`).join(', ') || '—'}  [${r.specs.length} anchors]`).join('\n');
export function makeScorerWith(cfg = {}) {
  return async function makeScorer({ videos, phrases, tier, channels, kb }) {
    const textsOf = new Map(videos.map((v) => [v.videoId, baselineTexts(fieldsFor(v, tier, channels))]));
    await embedAll([...REFERENCE, ...phrases, ...[...textsOf.values()].flat()]);
    const index = cfg.match ? await buildIndex(kb) : null;
    const refVecs = REFERENCE.map((t) => E(t));
    const models = new Map();
    const resolved = new Map();
    for (const phrase of phrases) {
      let matches = [];
      if (index) {
        matches = cfg.customMatches ? cfg.customMatches(phrase, index) : matchEntries(phrase, index, cfg.match);
        const unknown = cfg.unknown === 'all' || cfg.unknown?.has?.(phrase);
        if (unknown) {
          if (cfg.unknownMode === 'nothing') matches = [];
          else {
            // everything this phrase could have matched (exactly, or as its nearest entries) is treated as absent
            const excluded = new Set(matches.map((m) => m.entry.id));
            matches = matchEntries(phrase, index, { ...cfg.match, excluded });
          }
        }
      }
      const specs = cfg.customAnchors ? cfg.customAnchors(phrase, matches, index) : buildAnchors(phrase, matches, cfg.anchors);
      await embedAll(specs.map((s) => s.text));
      resolved.set(phrase, { matches, specs });
      models.set(phrase, buildModel(specs, refVecs, cfg));
    }
    const vecCache = new Map();
    const prep = (text) => {
      if (!vecCache.has(text)) { const vector = E(text); vecCache.set(text, { vector, refSims: refVecs.map((r) => dot(vector, r)) }); }
      return vecCache.get(text);
    };
    const score = (video, phrase) => {
      let best = -Infinity;
      for (const t of textsOf.get(video.videoId)) { const p = prep(t); const s = scoreVector(p.vector, p.refSims, models.get(phrase), cfg); if (s > best) best = s; }
      return best;
    };
    score.resolved = resolved;
    LAST.resolved = resolved;
    score.explain = (video, phrase) => {
      let best = { score: -Infinity, via: null };
      for (const t of textsOf.get(video.videoId)) { const p = prep(t); const ex = {}; const s = scoreVector(p.vector, p.refSims, models.get(phrase), cfg, ex); if (s > best.score) best = { score: s, via: ex.via }; }
      return best;
    };
    return score;
  };
}

// ───────────────────────────── evaluation helpers ─────────────────────────────

let DATA = null;
export const devData = () => (DATA ??= loadSplit('dev'));

/** Runs one config on the given tiers; returns compact rows including per-phrasing-index numbers. */
export async function runVariant(name, cfg, { tiers = ['card', 'watch'], makeScorer = null } = {}) {
  const data = devData();
  const rows = [];
  for (const tier of tiers) {
    const r = await evaluateTier(makeScorer ?? makeScorerWith(cfg), tier, data);
    const perIndex = [0, 1, 2].map((i) => {
      const rowsI = r.scorer.perTopic.filter((row) => data.topics.some((t) => t.phrasings[i] === row.phrase && t.key === row.topic));
      const cv = evaluateScorer(r.score, { videos: data.videos, topics: data.topics, phrasings: [i] });
      return { f1AtGlobalTau: mean(rowsI.map((x) => x.f1)), mAP: mean(rowsI.map((x) => x.ap)), cvMacroF1: cv.cvMacroF1 };
    });
    const halves = Object.fromEntries(['A', 'B'].map((h) => { const pp = r.personas.perPersona.filter((p) => p.half === h); return [h, mean(pp.map((p) => p.accuracy))]; }));
    rows.push({ name, tier, mAP: r.scorer.mAP, macroF1: r.scorer.macroF1, cvMacroF1: r.scorer.cvMacroF1, oracleF1: r.scorer.oracleMacroF1, tau: r.scorer.tau, acc: r.personas.accuracy, shown: r.personas.wronglyShown, hidden: r.personas.wronglyHidden, halves, perIndex, result: r });
  }
  return rows;
}

export function printRows(rows, { header = true } = {}) {
  if (header) console.log(`${'variant'.padEnd(44)} tier   mAP    mF1    cvF1   orcF1 | acc    shown  hidden | accA   accB  | F1@tau by phrasing 0/1/2   | mAP by phrasing 0/1/2`);
  for (const r of rows) {
    const p = (x) => pct(x).padStart(6);
    console.log(`${r.name.slice(0, 44).padEnd(44)} ${r.tier.padEnd(5)} ${p(r.mAP)} ${p(r.macroF1)} ${p(r.cvMacroF1)} ${p(r.oracleF1)} | ${p(r.acc)} ${p(r.shown)} ${p(r.hidden)} | ${p(r.halves.A)} ${p(r.halves.B)} | ${r.perIndex.map((x) => p(x.f1AtGlobalTau)).join(' ')} | ${r.perIndex.map((x) => p(x.mAP)).join(' ')}`);
  }
}

export function perTopicTable(row) {
  const by = new Map();
  for (const x of row.result.scorer.perTopic) { const c = by.get(x.topic) ?? []; c.push(x); by.set(x.topic, c); }
  return [...by].map(([topic, xs]) => `${topic.padEnd(18)} AP ${xs.map((x) => pct(x.ap).padStart(6)).join(' ')}  F1 ${xs.map((x) => pct(x.f1).padStart(6)).join(' ')}`).join('\n');
}

export const devPhrases = () => loadTopics('dev').flatMap((t) => t.phrasings);
/** Phrases of every other topic (even or odd position): used to simulate a mix of known and unknown topics. */
export const phrasesOfTopics = (parity) => new Set(loadTopics('dev').filter((_, i) => i % 2 === parity).flatMap((t) => t.phrasings));

/** Averages the numeric columns of several runVariant() results (same tiers, same order). */
export function averageRows(name, runs) {
  return runs[0].map((_, i) => {
    const rs = runs.map((r) => r[i]);
    const avg = (f) => mean(rs.map(f));
    return { name, tier: rs[0].tier, mAP: avg((r) => r.mAP), macroF1: avg((r) => r.macroF1), cvMacroF1: avg((r) => r.cvMacroF1), oracleF1: avg((r) => r.oracleF1), acc: avg((r) => r.acc), shown: avg((r) => r.shown), hidden: avg((r) => r.hidden),
      halves: { A: avg((r) => r.halves.A), B: avg((r) => r.halves.B) }, perIndex: [0, 1, 2].map((k) => ({ f1AtGlobalTau: avg((r) => r.perIndex[k].f1AtGlobalTau), mAP: avg((r) => r.perIndex[k].mAP), cvMacroF1: avg((r) => r.perIndex[k].cvMacroF1) })) };
  });
}

/**
 * The unknown-topic protocol used throughout:
 *   known        every phrase may use the whole knowledge base
 *   all unknown  for every phrase, the entries it matched are removed, then it is matched again (it may now inherit
 *                from a sibling or parent entry, exactly what happens when a user types something we do not have)
 *   half unknown the same, but only for every other topic (both parities, averaged): tests that one global threshold
 *                still works when some of a user's topics are in the knowledge base and some are not
 */
export async function unknownProtocol(name, cfg, opts = {}) {
  const known = await runVariant(`${name}`, cfg, opts);
  const all = await runVariant(`${name} | all unknown`, { ...cfg, unknown: 'all' }, opts);
  const half = averageRows(`${name} | half unknown`, [await runVariant('', { ...cfg, unknown: phrasesOfTopics(0) }, opts), await runVariant('', { ...cfg, unknown: phrasesOfTopics(1) }, opts)]);
  return { known, all, half, allResolved: null };
}
