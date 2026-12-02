// Dumps every baseline error (wrongly hidden / wrongly shown) per topic x phrasing at the
// baseline's best global threshold, with enough diagnostics to assign a cause.
// Labels are used here for MEASUREMENT only (this file is analysis, not a scorer).
//   node eval/experiments/errors/dump-errors.mjs [card|watch] [--json out.json]
import { writeFileSync } from 'node:fs';
import { LEXICON } from '../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../src/engine/reference-corpus.ts';
import { baselineTexts, calibratedAnchors, makeBaselineScorer } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { E, dot, embedAll } from '../../lib/embed.mjs';
import { evaluateTier, loadSplit } from '../../lib/run.mjs';

const tier = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'card';
const data = loadSplit('dev');
const r = await evaluateTier(makeBaselineScorer, tier, data);
const tau = r.scorer.tau;
const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
const reference = REFERENCE_CORPUS.map((t) => E(t));
function lexiconTerms(phrase) {
  const name = clean(phrase).toLowerCase();
  const exact = LEXICON.find((e) => e.names.some((n) => n.toLowerCase() === name));
  if (exact) return { terms: exact.terms, how: 'exact' };
  let best = { sim: -1, terms: [], n: '' };
  for (const entry of LEXICON) for (const n of entry.names) { const sim = dot(E(phrase), E(n)); if (sim > best.sim) best = { sim, terms: entry.terms, n }; }
  return best.sim >= 0.85 ? { terms: best.terms, how: `near ${best.n} ${best.sim.toFixed(2)}` } : { terms: [], how: `none (nearest ${best.n} ${best.sim.toFixed(2)})` };
}
function explain(video, phrase) {
  const texts = baselineTexts(fieldsFor(video, tier, data.channels));
  const lt = lexiconTerms(phrase);
  const model = calibratedAnchors([{ text: phrase, kind: 'name' }, ...lt.terms.map((t) => ({ text: t, kind: 'term' }))], reference);
  let out = null;
  texts.forEach((t, ti) => {
    const v = E(t);
    let nearest = -1, ni = -1;
    model.background.forEach((b, i) => { const s = dot(v, b); if (s > nearest) { nearest = s; ni = i; } });
    for (const a of model.anchors) {
      const sim = dot(v, a.vector);
      const z = (sim - a.mean) / a.std;
      const pen = (0.5 * Math.max(0, nearest - sim)) / a.std;
      if (a.kind === 'name' && (!out || ti === 0)) out = { ...(out ?? {}), [`name${ti}`]: { sim, z, pen, mean: a.mean, std: a.std } };
      else if (a.kind === 'name') out[`name${ti}`] = { sim, z, pen, mean: a.mean, std: a.std };
      else { const k = `term${ti}`; if (!out[k] || z - pen > out[k].z - out[k].pen) out[k] = { sim, z, pen, text: a.text }; }
    }
    out[`nearest${ti}`] = nearest;
  });
  out.lex = lt.how;
  return out;
}
const f = (x) => (x === undefined ? '' : x.toFixed(2));
const rows = [];
for (const topic of data.topics) {
  topic.phrasings.forEach((phrase, pi) => {
    for (const v of data.videos) {
      const label = v.labels?.[topic.key] ?? 'no';
      if (label === 'borderline') continue;
      const s = r.score(v, phrase);
      const shown = s >= tau;
      if (shown === (label === 'yes')) continue;
      const ex = explain(v, phrase);
      rows.push({ tier, topic: topic.key, phrase, pi, kind: shown ? 'FP' : 'FN', videoId: v.videoId, title: v.title, channel: v.channel, category: v.category, labels: v.labels, score: s, tau, ex });
    }
  });
}
const tasks = r.scorer.perTopic;
console.log(`tier=${tier} tau=${tau.toFixed(3)} errors=${rows.length} FN=${rows.filter((x) => x.kind === 'FN').length} FP=${rows.filter((x) => x.kind === 'FP').length}`);
for (const t of tasks) console.log(`${t.topic.padEnd(18)} ${t.phrase.padEnd(28)} pos ${String(t.positives).padStart(2)} tp ${String(t.tp).padStart(2)} fn ${String(t.fn).padStart(2)} fp ${String(t.fp).padStart(2)} F1 ${(t.f1 * 100).toFixed(0)}`);
if (process.argv.includes('--list')) {
  for (const x of rows) {
    const e = x.ex;
    console.log(`${x.kind} ${x.topic}/${x.phrase} | s=${f(x.score)} | name sim ${f(e.name0.sim)} z ${f(e.name0.z)} pen ${f(e.name0.pen)}${e.term0 ? ` | term "${e.term0.text}" z ${f(e.term0.z)} pen ${f(e.term0.pen)}` : ''}${e.name1 ? ` | W: name z ${f(e.name1.z)} pen ${f(e.name1.pen)}${e.term1 ? ` term "${e.term1.text}" z ${f(e.term1.z)}` : ''}` : ''} | lex ${e.lex} | ${x.videoId} | ${x.title} — ${x.channel} [${x.category}] ${JSON.stringify(x.labels)}`);
  }
}
const ji = process.argv.indexOf('--json');
if (ji > 0) writeFileSync(process.argv[ji + 1], JSON.stringify(rows));
