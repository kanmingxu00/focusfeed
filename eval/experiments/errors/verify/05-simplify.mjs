// Simpler candidates, incremental paired bootstraps, and what the channel lift actually moves across the threshold.
import { resolve } from '../../../lib/baseline.mjs';
import { evaluatePersonas, evaluateScorer } from '../../../lib/metrics.mjs';
import { loadSplit, makeScorerWith, measure, prepare, row } from './lib.mjs';

const data = loadSplit('dev');
const N = Number(process.argv[2] ?? 200);
let s = 4242; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
const samples = Array.from({ length: N }, () => data.videos.map(() => data.videos[Math.floor(rnd() * data.videos.length)]));

const variants = {
  'card: baseline': [{ kbFallback: false, channelPrior: false }, 'card'],
  'card: KB only': [{ channelPrior: false }, 'card'],
  'card: channel only (title+desc)': [{ kbFallback: false }, 'card+channel'],
  'card: channel only, title-only uploads': [{ kbFallback: false, uploadText: 'title' }, 'card+channel'],
  'card: both (best.mjs)': [{}, 'card+channel'],
  'card: both, title-only uploads': [{ uploadText: 'title' }, 'card+channel'],
  'card: both, title-only, gated 1.5': [{ uploadText: 'title', gateBelow: { tau: 3.03, band: 1.5 } }, 'card+channel'],
  'watch: baseline': [{ kbFallback: false, channelPrior: false }, 'watch'],
  'watch: KB only': [{ channelPrior: false }, 'watch'],
  'watch: both (best.mjs)': [{}, 'watch+channel'],
  'watch: both, title-only uploads': [{ uploadText: 'title' }, 'watch+channel'],
};
const out = {};
for (const [name, [o, tier]] of Object.entries(variants)) {
  const cached = await prepare(makeScorerWith(o), tier, data);
  const full = measure(cached, tier, data, { multi: true });
  console.log(row(name, full));
  for (const phr of [[0], [1], [2]]) { const r = measure(cached, tier, data, { phrasings: phr }); console.log(`      phrasing ${phr[0]}: cv ${(100 * r.scorer.cvMacroF1).toFixed(1)} pAcc ${(100 * r.persona.accuracy).toFixed(1)} shown ${(100 * r.persona.wronglyShown).toFixed(1)} hidden ${(100 * r.persona.wronglyHidden).toFixed(1)}`); }
  const personaAcc = (videos) => {
    let sum = 0;
    for (const f of full.persona.folds) sum += evaluatePersonas((video, persona) => resolve({ allow: persona.allowPhrases.map((p) => cached(video, p)), block: persona.blockPhrases.map((p) => cached(video, p)) }, f.params), { videos, topics: data.topics, personas: data.personas.filter((p) => p.half === f.half) }).accuracy;
    return sum / full.persona.folds.length;
  };
  out[name] = { full, cached, stats: samples.map((videos) => { const r = evaluateScorer(cached, { videos, topics: data.topics }); return { mAP: r.mAP, macroF1: r.macroF1, cv: r.cvMacroF1, pAcc: personaAcc(videos) }; }) };
}
const diff = (a, b) => {
  const line = ['mAP', 'macroF1', 'cv', 'pAcc'].map((k) => {
    const d = out[a].stats.map((x, i) => (x[k] - out[b].stats[i][k]) * 100).sort((x, y) => x - y);
    const mean = d.reduce((x, y) => x + y, 0) / d.length;
    return `${k} ${mean >= 0 ? '+' : ''}${mean.toFixed(1)} [${d[Math.floor(0.05 * d.length)].toFixed(1)}, ${d[Math.floor(0.95 * d.length)].toFixed(1)}] P ${(d.filter((x) => x > 0).length / d.length).toFixed(2)}`;
  }).join(' | ');
  console.log(`${a}  minus  ${b}\n      ${line}`);
};
console.log(`\npaired bootstrap over videos, ${N} resamples`);
diff('card: both (best.mjs)', 'card: KB only');
diff('card: both (best.mjs)', 'card: channel only (title+desc)');
diff('card: both, title-only uploads', 'card: both (best.mjs)');
diff('card: both, title-only, gated 1.5', 'card: both (best.mjs)');
diff('card: both, title-only, gated 1.5', 'card: baseline');
diff('card: channel only, title-only uploads', 'card: baseline');
diff('watch: both (best.mjs)', 'watch: KB only');
diff('watch: KB only', 'watch: baseline');

// What the channel lift moves across the (best.mjs) threshold, by label.
for (const [name, tau] of [['card: both (best.mjs)', out['card: both (best.mjs)'].full.scorer.tau], ['watch: both (best.mjs)', out['watch: both (best.mjs)'].full.scorer.tau]]) {
  const raw = out[name].cached.raw; let pos = 0, neg = 0, lifted = 0, n = 0;
  for (const t of data.topics) for (const p of t.phrasings) for (const v of data.videos) {
    const label = v.labels?.[t.key] ?? 'no'; if (label === 'borderline') continue;
    const { own, final } = raw.parts(v, p); n++;
    if (final > own) lifted++;
    if (own < tau && final >= tau) { if (label === 'yes') pos++; else neg++; }
  }
  console.log(`${name} @ tau ${tau.toFixed(2)}: channel lift carries ${pos} positives and ${neg} negatives across the threshold (of ${n} pairs, ${lifted} lifted at all)`);
}
