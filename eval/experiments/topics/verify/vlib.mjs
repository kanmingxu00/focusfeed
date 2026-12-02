/**
 * Verifier's INDEPENDENT re-implementation of the "topics" recommendation, written from the report's prose
 * (not by importing best.mjs), plus the stress-test helpers. Scorers never touch labels, sourceKind or split.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fieldsFor } from '../../../lib/data.mjs';
import { E, dot, embedAll, mean, stddev } from '../../../lib/embed.mjs';
import { averagePrecision, evaluateScorer, prf } from '../../../lib/metrics.mjs';
import { evaluateTier, loadSplit } from '../../../lib/run.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REFERENCE = JSON.parse(readFileSync(join(HERE, '../reference-corpus.json'), 'utf8'));

const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
export const norm = (s) => clean(s).toLowerCase().replace(/[’']/g, "'").replace(/&/g, 'and');
export const fold = (s) => norm(s).split(' ').map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ');

function unitMean(vectors) {
  const out = new Float32Array(384);
  for (const v of vectors) for (let i = 0; i < 384; i++) out[i] += v[i];
  let n = 0; for (let i = 0; i < 384; i++) n += out[i] * out[i];
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < 384; i++) out[i] /= n;
  return out;
}

let INDEX = null;
export async function kbIndex(kb) {
  if (INDEX) return INDEX;
  await embedAll(kb.flatMap((e) => [e.name, ...e.aliases, ...e.terms, ...e.examples]));
  const entries = kb.map((e, id) => {
    const labels = [e.name, ...e.aliases];
    return { id, name: e.name, labels, terms: e.terms, examples: e.examples, L: unitMean(labels.map(E)), C: unitMean([...labels, ...e.terms, ...e.examples].map(E)) };
  });
  const exact = new Map(), folded = new Map();
  for (const x of entries) for (const l of x.labels) if (!exact.has(norm(l))) exact.set(norm(l), x.id);
  for (const x of entries) for (const l of x.labels) if (!folded.has(fold(l))) folded.set(fold(l), x.id);
  return (INDEX = { entries, exact, folded });
}

/** phrase → { entry, how, sim } | null.   mix = weight of the label centroid in the signature (report: 0.5). */
export function resolvePhrase(phrase, index, { cutoff = 0.58, mix = 0.5, useFold = true, nearest = true, absent = null } = {}) {
  let id = index.exact.get(norm(phrase));
  if (id === undefined && useFold) id = index.folded.get(fold(phrase));
  if (id !== undefined && !absent?.has(id)) return { entry: index.entries[id], how: 'exact', sim: 1 };
  if (!nearest) return null;
  const v = E(phrase);
  let best = null, second = null;
  for (const x of index.entries) {
    if (absent?.has(x.id)) continue;
    const sim = mix * dot(v, x.L) + (1 - mix) * dot(v, x.C);
    if (!best || sim > best.sim) { second = best; best = { entry: x, how: 'nearest', sim }; } else if (!second || sim > second.sim) second = { entry: x, how: 'nearest', sim };
  }
  if (best) best.runnerUp = second;
  return best && best.sim >= cutoff ? best : null;
}

export function videoTexts(f) {
  const title = clean(f.title);
  const texts = [f.channel ? `${title} — ${clean(f.channel)}` : title];
  const tags = (f.tags ?? []).map(clean).filter(Boolean).slice(0, 12).join(', ');
  const description = clean(f.description).slice(0, 300);
  const extra = [tags, description].filter(Boolean).join('. ');
  if (extra) texts.push(`${title}. ${extra}`);
  return texts;
}

/**
 * cfg:
 *   cutoff, mix, useFold, nearest         matching
 *   terms (count), form 'ctx'|'plain'     anchors
 *   termWeight, contrastWeight, stdFloor  scoring
 *   absentFor(phrase, index, firstMatch) → Set<id> | null     entries removed from the KB for this phrase
 *   nameOnly(phrase) → boolean                                 force "no entry" for this phrase
 */
export function makeScorerV(cfg = {}) {
  const P = { cutoff: 0.58, mix: 0.5, useFold: true, nearest: true, terms: 12, form: 'ctx', termWeight: 0.7, contrastWeight: 0.5, stdFloor: 0.03, absentFor: null, nameOnly: null, renorm: null, lexicon: null, ...cfg };
  return async function makeScorer({ videos, phrases, tier, channels, kb }) {
    const textsOf = new Map(videos.map((v) => [v.videoId, videoTexts(fieldsFor(v, tier, channels))]));
    await embedAll([...REFERENCE, ...phrases, ...[...textsOf.values()].flat()]);
    const index = await kbIndex(kb);
    const ref = REFERENCE.map(E);
    const models = new Map();
    for (const phrase of phrases) {
      let match = P.nameOnly?.(phrase) ? null : resolvePhrase(phrase, index, P);
      if (P.absentFor && !P.nameOnly?.(phrase)) {
        const absent = P.absentFor(phrase, index, match);
        if (absent) match = resolvePhrase(phrase, index, { ...P, absent });
      }
      const specs = [{ text: phrase, kind: 'name', label: phrase }];
      const seen = new Set([norm(phrase)]);
      // optional: the shipping lexicon's hand-written terms win when the lexicon knows the phrase (plain form, as today)
      const lex = P.lexicon ? P.lexicon(phrase) : [];
      if (lex.length) { match = null; for (const t of lex) specs.push({ text: t, kind: 'term', label: `${t} [lexicon]` }); }
      for (const t of match?.entry.terms.slice(0, P.terms) ?? []) {
        if (seen.has(norm(t))) continue;
        seen.add(norm(t));
        specs.push({ text: P.form === 'ctx' ? `${phrase}: ${t}` : t, kind: 'term', label: t });
      }
      await embedAll(specs.map((s) => s.text));
      const onTopic = new Array(ref.length).fill(false);
      const anchors = specs.map((s) => {
        const vector = E(s.text);
        const sims = ref.map((r) => dot(vector, r));
        const mu = mean(sims);
        const sd = Math.max(stddev(sims, mu), P.stdFloor);
        sims.forEach((x, i) => { if ((x - mu) / sd >= 2) onTopic[i] = true; });
        return { ...s, vector, mu, sd };
      });
      const model = { match, anchors, background: ref.filter((_, i) => !onTopic[i]), shift: 0, scale: 1 };
      if (P.renorm) {
        // distribution of the topic score (without the contrast penalty) over the off-topic reference titles
        const raw = model.background.map((v) => {
          let name = -Infinity, term = -Infinity;
          for (const a of anchors) { const z = (dot(v, a.vector) - a.mu) / a.sd; if (a.kind === 'name') name = Math.max(name, z); else term = Math.max(term, z); }
          return Number.isFinite(term) ? Math.max(name, P.termWeight * term + (1 - P.termWeight) * name) : name;
        });
        const sorted = [...raw].sort((a, b) => a - b);
        if (P.renorm === 'std') { model.shift = mean(raw); model.scale = Math.max(stddev(raw, model.shift), 0.3); }
        if (P.renorm === 'center') model.shift = mean(raw);
        if (P.renorm === 'q90') model.shift = sorted[Math.floor(0.9 * (sorted.length - 1))];
      }
      models.set(phrase, model);
    }
    const detail = (v, model) => {
      let nearest = -1;
      for (const b of model.background) nearest = Math.max(nearest, dot(v, b));
      let name = -Infinity, term = -Infinity, via = null;
      for (const a of model.anchors) {
        const sim = dot(v, a.vector);
        const z = (sim - a.mu) / a.sd - (P.contrastWeight * Math.max(0, nearest - sim)) / a.sd;
        if (a.kind === 'name') name = Math.max(name, z);
        else if (z > term) { term = z; via = a.label; }
      }
      const blended = Number.isFinite(term) ? P.termWeight * term + (1 - P.termWeight) * name : -Infinity;
      const out = blended > name ? { score: blended, name, term, via } : { score: name, name, term, via: null };
      out.score = (out.score - model.shift) / model.scale;
      return out;
    };
    const score = (video, phrase) => Math.max(...textsOf.get(video.videoId).map((t) => detail(E(t), models.get(phrase)).score));
    score.explain = (video, phrase) => {
      const m = models.get(phrase);
      const best = textsOf.get(video.videoId).map((t) => detail(E(t), m)).sort((a, b) => b.score - a.score)[0];
      return { ...best, entry: m.match ? `${m.match.entry.name} (${m.match.how}${m.match.how === 'nearest' ? ' ' + m.match.sim.toFixed(2) : ''})` : 'none' };
    };
    score.models = models;
    return score;
  };
}

// ───────────────────────── evaluation helpers ─────────────────────────

let DATA = null;
export const dev = () => (DATA ??= loadSplit('dev'));
const p1 = (x) => (Number.isFinite(x) ? (x * 100).toFixed(1) : ' n/a').padStart(5);

/** Mean cvMacroF1 over ALL 462 balanced splits of the 12 topics (the harness uses one fixed even/odd split). */
export function allSplitCv(score, { videos, topics, phrasings = [0, 1, 2] }) {
  const tasks = [];
  for (const topic of topics) {
    const usable = videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    for (const i of phrasings) tasks.push({ topic: topic.key, scores: usable.map((v) => score(v, topic.phrasings[i])), labels });
  }
  const all = tasks.flatMap((t) => t.scores).sort((a, b) => a - b);
  const taus = [...new Set(Array.from({ length: 200 }, (_, k) => all[Math.min(all.length - 1, Math.floor((0.5 + k * 0.0025) * all.length))]))];
  const keys = [...new Set(tasks.map((t) => t.topic))];
  // per topic: mean F1 over its phrasings at each tau
  const F = keys.map((k) => taus.map((tau) => mean(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau).f1))));
  const n = keys.length, half = n / 2, out = [];
  for (let mask = 0; mask < 1 << n; mask++) {
    if (!(mask & 1)) continue; // each unordered split once
    let c = 0; for (let b = 0; b < n; b++) if (mask >> b & 1) c++;
    if (c !== half) continue;
    const A = [], B = [];
    for (let b = 0; b < n; b++) (mask >> b & 1 ? A : B).push(b);
    const best = (S) => { let bi = 0, bv = -1; taus.forEach((_, j) => { const m = mean(S.map((s) => F[s][j])); if (m > bv) { bv = m; bi = j; } }); return bi; };
    const ja = best(A), jb = best(B);
    out.push((mean(B.map((s) => F[s][ja])) + mean(A.map((s) => F[s][jb]))) / 2);
  }
  return out; // one value per split, in a fixed order (pairable across scorers)
}

/** Full row for one scorer factory on one tier. */
export async function measure(name, mk, tier, { quiet = false, splits = true } = {}) {
  const data = dev();
  const r = await evaluateTier(mk, tier, data);
  const perIdx = [0, 1, 2].map((i) => {
    const s = evaluateScorer(r.score, { videos: data.videos, topics: data.topics, phrasings: [i] });
    const pp = r.personas.perPersona.filter((p) => p.phrasing === i);
    return { mAP: s.mAP, cv: s.cvMacroF1, macroF1: s.macroF1, acc: mean(pp.map((p) => p.accuracy)) };
  });
  const halves = Object.fromEntries(['A', 'B'].map((h) => { const pp = r.personas.perPersona.filter((p) => p.half === h); return [h, { acc: mean(pp.map((p) => p.accuracy)), shown: mean(pp.map((p) => p.wronglyShown)), hidden: mean(pp.filter((p) => p.shouldShow > 0).map((p) => p.wronglyHidden)) }]; }));
  const cvAll = splits ? allSplitCv(r.score, data) : [];
  const row = { name, tier, mAP: r.scorer.mAP, macroF1: r.scorer.macroF1, cv: r.scorer.cvMacroF1, oracle: r.scorer.oracleMacroF1, tau: r.scorer.tau, acc: r.personas.accuracy, shown: r.personas.wronglyShown, hidden: r.personas.wronglyHidden, halves, perIdx, cvAll, cvAllMean: mean(cvAll), result: r };
  if (!quiet) printRow(row);
  return row;
}

export const HEADER = `${'variant'.padEnd(46)} tier    mAP   mF1  cvF1 cvAll   tau |   acc shown hidden |  accA  accB | mAP p0/p1/p2       | cvF1 p0/p1/p2     | acc p0/p1/p2`;
export function printRow(r) {
  console.log(`${r.name.slice(0, 46).padEnd(46)} ${r.tier.padEnd(5)} ${p1(r.mAP)} ${p1(r.macroF1)} ${p1(r.cv)} ${p1(r.cvAllMean)} ${r.tau.toFixed(2).padStart(5)} | ${p1(r.acc)} ${p1(r.shown)} ${p1(r.hidden)}  | ${p1(r.halves.A.acc)} ${p1(r.halves.B.acc)} | ${r.perIdx.map((x) => p1(x.mAP)).join(' ')} | ${r.perIdx.map((x) => p1(x.cv)).join(' ')} | ${r.perIdx.map((x) => p1(x.acc)).join(' ')}`);
}

export function perTopicAP(row) {
  const by = new Map();
  for (const x of row.result.scorer.perTopic) { const c = by.get(x.topic) ?? []; c.push(x); by.set(x.topic, c); }
  return new Map([...by].map(([k, xs]) => [k, { ap: mean(xs.map((x) => x.ap)), f1: mean(xs.map((x) => x.f1)), aps: xs.map((x) => x.ap), f1s: xs.map((x) => x.f1) }]));
}

export { averagePrecision, prf, mean };
