// Exploration 2: how do profile scores distribute, and which topics move? Robust cv (all splits).
// node eval/experiments/channel/explore2.mjs [--watch]
import { loadKB, loadSplit } from '../../lib/run.mjs';
import { line, perTopic, quick, pc } from './evalkit.mjs';
import { buildFeatures, maxOf, meanOf, medianOf, topK } from './features.mjs';

const data = loadSplit('dev');
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const tier = process.argv.includes('--watch') ? 'watch+channel' : 'card+channel';
const F = await buildFeatures({ ...data, phrases, tier, kb: loadKB() });

// --- distributions of the channel profile for labelled positives and negatives (measurement only) ---
const dist = (name, prof) => {
  const pos = [], neg = [];
  for (const t of data.topics) for (const v of data.videos) {
    const lab = v.labels?.[t.key] ?? 'no';
    if (lab === 'borderline') continue;
    const c = prof(v, t.phrasings[0]);
    if (c === null) continue;
    (lab === 'yes' ? pos : neg).push(c);
  }
  const q = (xs, p) => [...xs].sort((a, b) => a - b)[Math.floor(p * (xs.length - 1))].toFixed(2);
  console.log(`${name.padEnd(12)} positives q10/q25/q50/q75/q90: ${[0.1, 0.25, 0.5, 0.75, 0.9].map((p) => q(pos, p)).join(' / ')}   negatives q50/q90/q95/q99: ${[0.5, 0.9, 0.95, 0.99].map((p) => q(neg, p)).join(' / ')}`);
};
const P = {
  mean: (v, p) => meanOf(F.uploads(v, p)),
  median: (v, p) => medianOf(F.uploads(v, p)),
  top3: (v, p) => topK(F.uploads(v, p), 3),
  max: (v, p) => maxOf(F.uploads(v, p)),
  concat15: (v, p) => F.concat(v, p, 15),
};
dist('base', F.base);
for (const [n, f] of Object.entries(P)) dist(n, f);

const rows = [];
const run = (name, score) => { const r = quick(score, data); console.log(line(name, r)); rows.push([name, r]); return r; };
console.log(`\n##### ${tier}`);
run('baseline', F.base);
const add = (prof, w) => (v, p) => { const c = prof(v, p); return F.base(v, p) + (c === null ? 0 : w * c); };
for (const [n, f] of Object.entries(P)) for (const w of [0.25, 0.5, 0.75, 1]) run(`base + ${w}·${n}`, add(f, w));
for (const n of ['mean', 'top3', 'concat15']) run(`max(base, ${n})`, (v, p) => Math.max(F.base(v, p), P[n](v, p) ?? -9));

console.log('\nper-topic F1 (precision/recall) at each variant\'s own best global threshold');
const pick = ['baseline', 'base + 0.5·mean', 'base + 0.5·top3', 'base + 0.5·concat15', 'max(base, top3)'];
const tables = pick.map((n) => perTopic(rows.find((r) => r[0] === n)[1]));
console.log('topic'.padEnd(20) + pick.map((n) => n.padStart(24)).join(''));
for (const t of data.topics) console.log(t.key.padEnd(20) + tables.map((tb) => { const x = tb.get(t.key); return `${pc(x.f1)} (${pc(x.precision).trim()}/${pc(x.recall).trim()})`.padStart(24); }).join(''));
console.log('per-topic AP');
for (const t of data.topics) console.log(t.key.padEnd(20) + tables.map((tb) => pc(tb.get(t.key).ap).padStart(24)).join(''));
