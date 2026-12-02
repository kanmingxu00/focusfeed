/**
 * Verifier's own re-implementation of errors/best.mjs with every constant exposed, plus evaluation helpers
 * (per phrasing index, per persona half, alternative topic splits). Labels are only used in the measuring code.
 */
import { readFileSync } from 'node:fs';
import { baselineTexts, calibratedAnchors, scoreAgainst, resolve } from '../../../lib/baseline.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { averagePrecision, evaluatePersonas, evaluateScorer, prf } from '../../../lib/metrics.mjs';
import { defaultGrid, loadKB, loadSplit } from '../../../lib/run.mjs';

const { LEXICON, REFERENCE_CORPUS } = JSON.parse(readFileSync(new URL('../shipping-snapshot.json', import.meta.url), 'utf8'));
export { LEXICON, REFERENCE_CORPUS };
const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();

export function lexiconTerms(phrase, minSim = 0.85) {
  const name = clean(phrase).toLowerCase();
  const exact = LEXICON.find((e) => e.names.some((n) => n.toLowerCase() === name));
  if (exact) return { terms: exact.terms, source: 'lexicon', sim: 1 };
  let best = { sim: -1, terms: [] };
  for (const entry of LEXICON) for (const n of entry.names) {
    const sim = dot(E(phrase), E(n));
    if (sim > best.sim) best = { sim, terms: entry.terms };
  }
  return best.sim >= minSim ? { terms: best.terms, source: 'lexicon', sim: best.sim } : null;
}

/** Ranked KB matches for a phrase: best cosine over name + aliases per topic. */
export function kbRank(phrase, kb, top = 3) {
  const v = E(phrase);
  const rows = kb.map((topic) => {
    let sim = -1, via = null;
    for (const alias of [topic.name, ...topic.aliases]) { const s = dot(v, E(alias)); if (s > sim) { sim = s; via = alias; } }
    return { topic, sim, via };
  });
  return rows.sort((a, b) => b.sim - a.sim).slice(0, top);
}

export const DEFAULTS = {
  kbFallback: true, kbMinSim: 0.8, kbFilter: null, kbMaxTerms: 12,
  channelPrior: true, channelWeight: 0.5, channelMinUploads: 5, quantile: 0.5, uploadText: 'title+description',
  gateBelow: null, // { tau, band }: apply the prior only when tau - band <= own < tau  (close calls)
  lexicon: true,
  termGuard: null, // exploratory: KB terms may lift a score only when the name anchor's own z-score is >= termGuard
  guardScope: 'kb', // 'kb' = guard only KB-sourced terms, 'all' = lexicon terms too
};

/** Same as the shipping scoreAgainst, except that terms are ignored when the name score is below `guard`. */
function scoreGuarded(vector, model, o) {
  const full = scoreAgainst(vector, model);
  if (o.termGuard === null) return full;
  if (o.guardScope === 'kb' && !model.source?.startsWith('kb:')) return full;
  const name = scoreAgainst(vector, { ...model, anchors: model.nameAnchors });
  return name >= o.termGuard ? full : name;
}

export const makeScorerWith = (options = {}) => async function makeScorer({ videos, phrases, tier, channels, kb }) {
  const o = { ...DEFAULTS, ...options };
  const kbUsed = o.kbFilter ? kb.filter(o.kbFilter) : kb;
  const seen = new Map(videos.map((v) => {
    const f = fieldsFor(v, tier, channels);
    const recent = (o.channelPrior ? f.channelRecent ?? [] : []).map((r) => baselineTexts({ title: r.title, channel: f.channel, description: o.uploadText === 'title+description' ? r.description : '' }));
    return [v.videoId, { texts: baselineTexts(f), recent }];
  }));
  await embedAll([
    ...REFERENCE_CORPUS, ...phrases,
    ...LEXICON.flatMap((e) => [...e.names, ...e.terms]),
    ...kb.flatMap((k) => [k.name, ...k.aliases, ...k.terms]),
    ...[...seen.values()].flatMap((s) => [...s.texts, ...s.recent.flat()]),
  ]);
  const reference = REFERENCE_CORPUS.map((t) => E(t));
  const models = new Map(phrases.map((phrase) => {
    let related = o.lexicon ? lexiconTerms(phrase) : null;
    if (!related && o.kbFallback) {
      const [best] = kbRank(phrase, kbUsed, 1);
      if (best && best.sim >= o.kbMinSim) related = { terms: best.topic.terms.filter((t) => t.toLowerCase() !== clean(phrase).toLowerCase()).slice(0, o.kbMaxTerms), source: `kb:${best.topic.name}`, sim: best.sim };
    }
    related ??= { terms: [], source: 'none', sim: 0 };
    const model = calibratedAnchors([{ text: phrase, kind: 'name' }, ...related.terms.map((t) => ({ text: t, kind: 'term' }))], reference);
    return [phrase, { ...model, nameAnchors: model.anchors.filter((a) => a.kind === 'name'), source: related.source, sim: related.sim }];
  }));
  const memo = new Map();
  function channelTypical(recent, phrase) {
    if (recent.length < o.channelMinUploads) return null;
    const key = `${recent.map((r) => r[0]).join('\u0001')}\u0000${phrase}`;
    if (!memo.has(key)) {
      const scores = recent.map((texts) => Math.max(...texts.map((t) => scoreGuarded(E(t), models.get(phrase), o)))).sort((a, b) => a - b);
      memo.set(key, scores[Math.min(scores.length - 1, Math.floor(scores.length * o.quantile))]);
    }
    return memo.get(key);
  }
  const parts = (video, phrase) => {
    const { texts, recent } = seen.get(video.videoId);
    const own = Math.max(...texts.map((t) => scoreGuarded(E(t), models.get(phrase), o)));
    const typical = channelTypical(recent, phrase);
    let final = own;
    if (typical !== null) {
      const gated = o.gateBelow && !(own >= o.gateBelow.tau - o.gateBelow.band && own < o.gateBelow.tau);
      if (!gated) final = Math.max(own, (1 - o.channelWeight) * own + o.channelWeight * typical);
    }
    return { own, typical, final, nRecent: recent.length };
  };
  const score = (video, phrase) => parts(video, phrase).final;
  score.parts = parts;
  score.models = models;
  score.via = (video, phrase) => {
    const { texts } = seen.get(video.videoId);
    const model = models.get(phrase);
    let best = { z: -Infinity, text: null };
    for (const t of texts) for (const a of model.anchors) { const z = (dot(E(t), a.vector) - a.mean) / a.std; if (z > best.z) best = { z, text: a.text, kind: a.kind }; }
    return best;
  };
  return score;
};

const meanOf = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

export function buildTasks(score, { videos, topics }, phrasings = [0, 1, 2]) {
  const tasks = [];
  for (const topic of topics) {
    const usable = videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const i of phrasings) {
      const phrase = topic.phrasings[i];
      const scores = usable.map((v) => score(v, phrase));
      tasks.push({ topic: topic.key, phrase, idx: i, videos: usable, scores, labels, ap: averagePrecision(scores, labels) });
    }
  }
  return tasks;
}

function candidateTaus(tasks) {
  const all = tasks.flatMap((t) => t.scores).filter(Number.isFinite).sort((a, b) => a - b);
  const taus = new Set();
  for (let q = 0.5; q <= 0.999; q += 0.0025) taus.add(all[Math.min(all.length - 1, Math.floor(q * all.length))]);
  return [...taus];
}
export function bestTau(tasks) {
  let best = { tau: 0, macroF1: -1 };
  for (const tau of candidateTaus(tasks)) {
    const macroF1 = meanOf(tasks.map((t) => prf(t.scores, t.labels, tau).f1));
    if (macroF1 > best.macroF1) best = { tau, macroF1 };
  }
  return best;
}
export const f1At = (tasks, tau) => meanOf(tasks.map((t) => prf(t.scores, t.labels, tau).f1));

/** cvMacroF1 averaged over many random balanced topic splits (less split-luck than the single official split). */
export function multiSplitCv(tasks, nSplits = 30, seed = 7) {
  const keys = [...new Set(tasks.map((t) => t.topic))];
  let s = seed; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const out = [];
  for (let k = 0; k < nSplits; k++) {
    const shuffled = [...keys].map((x) => [rnd(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    const halfA = new Set(shuffled.slice(0, Math.floor(keys.length / 2)));
    const A = tasks.filter((t) => halfA.has(t.topic)), B = tasks.filter((t) => !halfA.has(t.topic));
    out.push((f1At(B, bestTau(A).tau) + f1At(A, bestTau(B).tau)) / 2);
  }
  return meanOf(out);
}

/** Builds the scorer once for a tier and returns a memoised score function. */
export async function prepare(makeScorer, tier, data) {
  const { videos, channels, topics } = data;
  const allPhrases = [...new Set(topics.flatMap((t) => t.phrasings))];
  const score = await makeScorer({ videos, phrases: allPhrases, tier, channels, kb: loadKB() });
  const memo = new Map();
  const cached = (video, phrase) => { const key = `${video.videoId}\u0000${phrase}`; if (!memo.has(key)) memo.set(key, score(video, phrase)); return memo.get(key); };
  cached.raw = score;
  return cached;
}

/** Mirrors run.mjs evaluateTier (same metrics, same grid, same persona cross-validation) for a chosen set of phrasing indexes and topics. */
export function measure(cached, tier, data, { phrasings = [0, 1, 2], multi = false, topics = data.topics, personas = data.personas } = {}) {
  const { videos } = data;
  const scorer = evaluateScorer(cached, { videos, topics, phrasings });
  const grid = defaultGrid(scorer.tau);
  const decideWith = (params) => (video, persona) => resolve({ allow: persona.allowPhrases.map((p) => cached(video, p)), block: persona.blockPhrases.map((p) => cached(video, p)) }, params);
  const run = (subset, params) => evaluatePersonas(decideWith(params), { videos, topics: data.topics, personas: subset, phrasings });
  const tune = (subset) => grid.map((params) => ({ params, accuracy: run(subset, params).accuracy })).sort((a, b) => b.accuracy - a.accuracy)[0].params;
  const halves = [...new Set(personas.map((p) => p.half))];
  const folds = halves.map((h) => { const params = tune(personas.filter((p) => p.half !== h)); return { half: h, params, result: run(personas.filter((p) => p.half === h), params) }; });
  const avg = (f) => folds.reduce((a, x) => a + f(x.result), 0) / folds.length;
  const persona = { accuracy: avg((r) => r.accuracy), wronglyShown: avg((r) => r.wronglyShown), wronglyHidden: avg((r) => r.wronglyHidden), byHalf: Object.fromEntries(folds.map((f) => [f.half, f.result.accuracy])), folds, perPersona: folds.flatMap((f) => f.result.perPersona) };
  const tasks = buildTasks(cached, { videos, topics }, phrasings);
  return { tier, scorer, persona, tasks, cached, multiCv: multi ? multiSplitCv(tasks) : NaN };
}

export async function evaluate(makeScorer, tier, data, options = {}) {
  return measure(await prepare(makeScorer, tier, data), tier, data, options);
}

export const p1 = (x) => (Number.isFinite(x) ? (x * 100).toFixed(1) : ' n/a').padStart(5);
export function row(name, r) {
  const s = r.scorer, p = r.persona;
  return `${name.padEnd(46)} ${r.tier.padEnd(14)} mAP ${p1(s.mAP)} mF1 ${p1(s.macroF1)} cv ${p1(s.cvMacroF1)} cvMulti ${p1(r.multiCv)} | pAcc ${p1(p.accuracy)} (A ${p1(p.byHalf.A)} B ${p1(p.byHalf.B)}) shown ${p1(p.wronglyShown)} hidden ${p1(p.wronglyHidden)} tau ${s.tau.toFixed(2)}`;
}
export { loadSplit, loadKB };
