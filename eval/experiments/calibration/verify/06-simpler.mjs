// Step 5: can something with fewer parts / fewer shipped assets get within noise of best.mjs?
import { LEXICON } from '../../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../../src/engine/reference-corpus.ts';
import { baselineTexts, calibratedAnchors, makeBaselineScorer } from '../../../lib/baseline.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { argsFor, makeCsls, memo, tasksOf, summarize, personaEval, line, topMean } from './vlib.mjs';

const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
function lexiconTerms(phrase) {
  const name = clean(phrase).toLowerCase();
  const exact = LEXICON.find((e) => e.names.some((n) => n.toLowerCase() === name));
  if (exact) return exact.terms;
  let best = { sim: -1, terms: [] };
  for (const entry of LEXICON) for (const n of entry.names) { const sim = dot(E(phrase), E(n)); if (sim > best.sim) best = { sim, terms: entry.terms }; }
  return best.sim >= 0.85 ? best.terms : [];
}

/**
 * Baseline scorer with ONE added term: the video-side crowd (mean of the text's K nearest KB topic names).
 *   mode 'z'    : baseline z-score and contrast penalty untouched, minus Wv·crowd/std(anchor)
 *   mode 'cos'  : (cos − Wc·ceiling_ref3 − cw·max(0, nearest − cos)) − Wv·crowd, in cosine units ×10
 */
function makeHybrid({ mode = 'z', K = 10, Wv = 0.5, Wc = 0.5, cw = 0.5, hint = 0.6, quant = false } = {}) {
  return async ({ videos, phrases, tier, channels, kb }) => {
    const textsOf = new Map(videos.map((v) => [v.videoId, baselineTexts(fieldsFor(v, tier, channels))]));
    const usable = kb.filter((e) => e.name && e.examples?.[0]);
    await embedAll([...REFERENCE_CORPUS, ...phrases, ...LEXICON.flatMap((e) => [...e.names, ...e.terms]), ...[...textsOf.values()].flat(), ...usable.map((e) => e.name)]);
    const q8 = (v) => { if (!quant) return v; let m = 0; for (const x of v) m = Math.max(m, Math.abs(x)); const out = new Float32Array(v.length); for (let i = 0; i < v.length; i++) out[i] = Math.round((v[i] / m) * 127) * (m / 127); return out; };
    const names = usable.map((e) => q8(E(e.name)));
    const reference = REFERENCE_CORPUS.map((t) => E(t));
    const models = new Map(phrases.map((p) => {
      const m = calibratedAnchors([{ text: p, kind: 'name' }, ...lexiconTerms(p).map((t) => ({ text: t, kind: 'term' }))], reference);
      for (const a of m.anchors) a.ceiling = topMean(reference.map((r) => dot(a.vector, r)), 3);
      return [p, m];
    }));
    const crowdCache = new Map();
    const crowd = (text) => { if (!crowdCache.has(text)) crowdCache.set(text, topMean(names.map((n) => dot(E(text), n)), K)); return crowdCache.get(text); };
    return (video, phrase) => {
      const model = models.get(phrase);
      let best = -Infinity;
      for (const text of textsOf.get(video.videoId)) {
        const vec = E(text), c = crowd(text);
        let nearest = -1;
        if (cw) for (const b of model.background) { const s = dot(vec, b); if (s > nearest) nearest = s; }
        let name = -Infinity, term = -Infinity;
        for (const a of model.anchors) {
          const sim = dot(vec, a.vector);
          const s = mode === 'z'
            ? (sim - a.mean) / a.std - (cw * Math.max(0, nearest - sim)) / a.std - (Wv * c) / a.std
            : 4 + (sim - Wc * a.ceiling - cw * Math.max(0, nearest - sim) - Wv * c) / 0.1;
          if (a.kind === 'name') name = Math.max(name, s); else term = Math.max(term, s);
        }
        const s = Number.isFinite(term) ? Math.max(name, hint * term + (1 - hint) * name) : name;
        if (s > best) best = s;
      }
      return best;
    };
  };
}

for (const tier of ['card', 'watch']) {
  console.log(`\n================ ${tier} ================`);
  const ev = async (name, make, sb) => { const sc = memo(await make(argsFor(tier))); const s = summarize(tasksOf(sc)); console.log(line(name, s, sb, personaEval(sc, s.tau))); return s; };
  const sb = await ev('baseline', makeBaselineScorer, null);
  await ev('best.mjs (KB titles K=10 + KB names K=10)', makeCsls(), sb);
  await ev('S1 crowd only: cos − .5·crowd', makeCsls({ Wc: 0 }), sb);
  await ev('S2 ceiling from 123 ref titles K=3 + crowd', makeCsls({ background: 'ref', Kc: 3 }), sb);
  await ev('S2 with ref K=5', makeCsls({ background: 'ref', Kc: 5 }), sb);
  await ev('S2 with ref K=2', makeCsls({ background: 'ref', Kc: 2 }), sb);
  await ev('S2 with ref K=1', makeCsls({ background: 'ref', Kc: 1 }), sb);
  await ev('S3 S2 + contrast penalty 0.5 (cos units)', makeHybrid({ mode: 'cos' }), sb);
  await ev('S3 with int8 KB names', makeHybrid({ mode: 'cos', quant: true }), sb);
  await ev('S3 without ceiling (Wc=0)', makeHybrid({ mode: 'cos', Wc: 0 }), sb);
  await ev('S4 baseline z+contrast − .5·crowd/std', makeHybrid({ mode: 'z' }), sb);
  await ev('S4 with Wv=0.25', makeHybrid({ mode: 'z', Wv: 0.25 }), sb);
  await ev('S4 with Wv=0.75', makeHybrid({ mode: 'z', Wv: 0.75 }), sb);
  await ev('S4 without contrast', makeHybrid({ mode: 'z', cw: 0 }), sb);
  console.log('-- persona grid sensitivity to the display UNIT (best.mjs chose 0.1 so the default grid applies)');
  await ev('best.mjs UNIT=0.05', makeCsls({ unit: 0.05 }), sb);
  await ev('best.mjs UNIT=0.2', makeCsls({ unit: 0.2 }), sb);
}
