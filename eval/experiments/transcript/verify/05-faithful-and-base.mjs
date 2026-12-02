// (1) Persona evaluation with the gate centred on the threshold that is actually applied (as the product would do).
// (2) Does the gain survive a better-calibrated watch score? Independent S-norm proxy against knowledge-base names,
//     with and without the KB entries that match the evaluated topics.
import { LEXICON } from '../../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../../src/engine/reference-corpus.ts';
import { baselineTexts, calibratedAnchors, resolve } from '../../../lib/baseline.mjs';
import { E, centroid, dot, embedAll, mean, stddev } from '../../../lib/embed.mjs';
import { evaluatePersonas } from '../../../lib/metrics.mjs';
import { defaultGrid, loadKB } from '../../../lib/run.mjs';
import { DATA, PHRASES, buildTables, rule, evalScore, row, HEADER, meanOf } from './lib.mjs';

const { videos, topics, personas } = DATA;
const tb = await buildTables({ rec: {} });
const t = tb.t('rec');
const P = (x) => (x * 100).toFixed(1);

console.log('== (1) personas, gate centred on the applied threshold (tau for allow topics, tauBlock for block topics); params tuned on the other persona half');
function personaCV(scoreAt /* (v, phrase, centre) => number */, grid) {
  const decideWith = (params) => (video, persona) => resolve({ allow: persona.allowPhrases.map((p) => scoreAt(video, p, params.tau)), block: persona.blockPhrases.map((p) => scoreAt(video, p, params.tauBlock ?? params.tau)) }, params);
  const run = (subset, params) => evaluatePersonas(decideWith(params), { videos, topics, personas: subset });
  const tune = (subset) => grid.map((params) => ({ params, accuracy: run(subset, params).accuracy })).sort((a, b) => b.accuracy - a.accuracy)[0].params;
  const folds = ['A', 'B'].map((h) => { const params = tune(personas.filter((p) => p.half !== h)); return { h, params, r: run(personas.filter((p) => p.half === h), params) }; });
  const avg = (f) => meanOf(folds.map((x) => f(x.r)));
  return `acc ${P(avg((r) => r.accuracy))} shown ${P(avg((r) => r.wronglyShown))} hidden ${P(avg((r) => r.wronglyHidden))} | A ${P(folds[0].r.accuracy)} B ${P(folds[1].r.accuracy)} | params ${folds.map((x) => `${x.params.tau.toFixed(2)}/${x.params.tauBlock.toFixed(2)}/${x.params.margin}`).join('  ')}`;
}
const grid = defaultGrid(2.8); // same grid for every variant, centred on the baseline's default operating point
console.log(`  watch                                   ${personaCV((v, p) => tb.w(v, p), grid)}`);
console.log(`  rec, gate fixed at 2.8                  ${personaCV((v, p) => rule(tb.w(v, p), t(v, p)), grid)}`);
console.log(`  rec, gate centred on applied threshold  ${personaCV((v, p, c) => rule(tb.w(v, p), t(v, p), { centre: c }), grid)}`);
console.log(`  above-only, centred on applied          ${personaCV((v, p, c) => rule(tb.w(v, p), t(v, p), { centre: c, side: 'above' }), grid)}`);
console.log(`  always on                               ${personaCV((v, p) => rule(tb.w(v, p), t(v, p), { band: Infinity }), grid)}`);
for (const tau of [2.4, 2.8, 3.2, 3.6]) {
  const fixed = (scoreAt) => { const r = evaluatePersonas((video, persona) => resolve({ allow: persona.allowPhrases.map((p) => scoreAt(video, p)), block: persona.blockPhrases.map((p) => scoreAt(video, p)) }, { tau }), { videos, topics, personas }); return `acc ${P(r.accuracy)} shown ${P(r.wronglyShown)} hidden ${P(r.wronglyHidden)}`; };
  console.log(`  no tuning, tau=tauBlock=${tau}, margin 0:  watch ${fixed((v, p) => tb.w(v, p))}   rec ${fixed((v, p) => rule(tb.w(v, p), t(v, p), { centre: tau }))}`);
}

console.log('== (2) S-norm proxy base: 0.5 * topic-side z + 0.5 * video-side z against KB names');
const kb = loadKB();
const lexiconTerms = (phrase) => { const name = phrase.replace(/\s+/g, ' ').trim().toLowerCase(); const exact = LEXICON.find((e) => e.names.some((n) => n.toLowerCase() === name)); if (exact) return exact.terms; let best = { sim: -1, terms: [] }; for (const entry of LEXICON) for (const n of entry.names) { const sim = dot(E(phrase), E(n)); if (sim > best.sim) best = { sim, terms: entry.terms }; } return best.sim >= 0.85 ? best.terms : []; };
await embedAll(kb.map((e) => e.name));
const reference = REFERENCE_CORPUS.map((x) => E(x));
const models = new Map(PHRASES.map((p) => [p, calibratedAnchors([{ text: p, kind: 'name' }, ...lexiconTerms(p).map((x) => ({ text: x, kind: 'term' }))], reference)]));
const lower = new Set(PHRASES.map((p) => p.toLowerCase()));
const matches = (e) => [e.name, ...(e.aliases ?? [])].some((n) => lower.has(n.toLowerCase())) || PHRASES.some((p) => dot(E(e.name), E(p)) >= 0.7);
const kbFull = kb, kbCut = kb.filter((e) => !matches(e));
console.log(`  KB entries: ${kbFull.length}; after removing entries matching the 36 evaluated phrasings (exact name/alias or cosine >= 0.7): ${kbCut.length}`);
const watchVecs = new Map(videos.map((v) => [v.videoId, baselineTexts(tb.fieldsOf.get(v.videoId)).map((x) => E(x))]));
const trVec = new Map(videos.map((v) => { const texts = tb.texts('rec', v); return [v.videoId, texts.length ? centroid(texts.map((x) => E(x))) : null]; }));
function snormTables(entries) {
  const cohort = entries.map((e) => E(e.name));
  const st = new Map();
  const side = (vec) => { if (!st.has(vec)) { const sims = cohort.map((c) => dot(vec, c)); const mu = mean(sims); st.set(vec, { mu, sd: Math.max(stddev(sims, mu), 0.03) }); } return st.get(vec); };
  const score = (vec, model) => { const { mu, sd } = side(vec); let name = -Infinity, term = -Infinity; for (const a of model.anchors) { const sim = dot(vec, a.vector); const s = 0.5 * ((sim - a.mean) / a.std) + 0.5 * ((sim - mu) / sd); if (a.kind === 'name') name = Math.max(name, s); else term = Math.max(term, s); } return Number.isFinite(term) ? Math.max(name, 0.6 * term + 0.4 * name) : name; };
  const W = new Map(), T = new Map();
  for (const v of videos) for (const p of PHRASES) { const k = `${v.videoId}\u0000${p}`; W.set(k, Math.max(...watchVecs.get(v.videoId).map((x) => score(x, models.get(p))))); const c = trVec.get(v.videoId); T.set(k, c ? score(c, models.get(p)) : null); }
  return { w: (v, p) => W.get(`${v.videoId}\u0000${p}`), t: (v, p) => T.get(`${v.videoId}\u0000${p}`) };
}
console.log(HEADER);
for (const [name, entries] of [['full KB', kbFull], ['KB minus evaluated topics', kbCut]]) {
  const s = snormTables(entries);
  const base = await evalScore(s.w);
  console.log(row(`S-norm watch [${name}]`, base));
  const tau = base.tau;
  console.log(row(`  + weighted mean (2w+t)/3, always on`, await evalScore((v, p) => { const w = s.w(v, p), x = s.t(v, p); return x === null ? w : (2 * w + x) / 3; })));
  console.log(row(`  + rule w+0.5(t-(tau-0.8)), |w-tau|<1, tau=${tau.toFixed(2)}`, await evalScore((v, p) => rule(s.w(v, p), s.t(v, p), { centre: tau, neutral: tau - 0.8 }))));
  console.log(row(`  + same, above only`, await evalScore((v, p) => rule(s.w(v, p), s.t(v, p), { centre: tau, neutral: tau - 0.8, side: 'above' }))));
  // transcript scored on the BASELINE scale added to the S-norm page score is not meaningful; skipped
}
