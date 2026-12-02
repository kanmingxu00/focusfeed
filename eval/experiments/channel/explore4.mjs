// Exploration 4: inside the "lift" family  s = max(b, (1−a)·b + a·c):
//   which channel profile c, how many uploads, titles vs titles+descriptions, and how sensitive is `a`.
// EXPLORATION ONLY: to score a true vector centroid we need the topic models, so this file (and only this file)
// reads the shipping lexicon and reference corpus directly, exactly as eval/lib/baseline.mjs does.
// node eval/experiments/channel/explore4.mjs [--watch]
import { LEXICON } from '../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../src/engine/reference-corpus.ts';
import { calibratedAnchors, scoreAgainst } from '../../lib/baseline.mjs';
import { E, centroid, dot, embedAll } from '../../lib/embed.mjs';
import { loadKB, loadSplit } from '../../lib/run.mjs';
import { line, quick } from './evalkit.mjs';
import { buildFeatures, clean, maxOf, meanOf, medianOf, topK, uploadText } from './features.mjs';

const data = loadSplit('dev');
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const tier = process.argv.includes('--watch') ? 'watch+channel' : 'card+channel';
const F = await buildFeatures({ ...data, phrases, tier, kb: loadKB() });

// topic models, as in the baseline (exploration only, see header)
const lexiconTerms = (phrase) => {
  const name = clean(phrase).toLowerCase();
  const exact = LEXICON.find((e) => e.names.some((n) => n.toLowerCase() === name));
  if (exact) return exact.terms;
  let best = { sim: -1, terms: [] };
  for (const entry of LEXICON) for (const n of entry.names) { const sim = dot(E(phrase), E(n)); if (sim > best.sim) best = { sim, terms: entry.terms }; }
  return best.sim >= 0.85 ? best.terms : [];
};
await embedAll([...REFERENCE_CORPUS, ...phrases, ...LEXICON.flatMap((e) => [...e.names, ...e.terms])]);
const reference = REFERENCE_CORPUS.map((t) => E(t));
const models = new Map(phrases.map((p) => [p, calibratedAnchors([{ text: p, kind: 'name' }, ...lexiconTerms(p).map((t) => ({ text: t, kind: 'term' }))], reference)]));
const centroids = new Map(data.videos.map((v) => {
  const vecs = (F.fields.get(v.videoId).channelRecent ?? []).map((r) => E(uploadText(r, false))).filter(Boolean);
  return [v.videoId, centroid(vecs)];
}));
const centroidScore = (v, p) => { const c = centroids.get(v.videoId); return c ? scoreAgainst(c, models.get(p)) : null; };

const lift = (prof, a = 0.5) => (v, p) => { const b = F.base(v, p), c = prof(v, p); return c === null ? b : Math.max(b, (1 - a) * b + a * c); };
const run = (name, score) => { const r = quick(score, data); console.log(line(name, r)); return r; };
const up = (v, p, n = 15, d = false) => F.uploads(v, p, d).slice(0, n);

console.log(`##### ${tier}  —  s = max(b, (b + c)/2) unless stated`);
run('baseline', F.base);
console.log('\n-- which profile (15 uploads, titles only) --');
run('c = max (top1)', lift((v, p) => maxOf(up(v, p))));
for (const k of [2, 3, 4, 5, 8]) run(`c = top${k} mean`, lift((v, p) => topK(up(v, p), k)));
run('c = mean of all', lift((v, p) => meanOf(up(v, p))));
run('c = median', lift((v, p) => medianOf(up(v, p))));
run('c = true centroid of title vectors', lift(centroidScore));
run('c = concat of 15 titles (1 embedding)', lift((v, p) => F.concat(v, p, 15)));
run('c = concat of 8 titles (1 embedding)', lift((v, p) => F.concat(v, p, 8)));
run('c = max(top3, concat15)', lift((v, p) => { const a = topK(up(v, p), 3), b = F.concat(v, p, 15); return a === null ? b : Math.max(a, b ?? -9); }));

console.log('\n-- titles vs titles + descriptions (top3) --');
run('c = top3, title + description[0..300]', lift((v, p) => topK(up(v, p, 15, true), 3)));
run('c = top3 over max(title, title+desc)', lift((v, p) => { const a = up(v, p, 15, false), b = up(v, p, 15, true); return a.length ? topK(a.map((x, i) => Math.max(x, b[i] ?? -9)), 3) : null; }));
run('c = mean, title + description', lift((v, p) => meanOf(up(v, p, 15, true))));

console.log('\n-- how many uploads (top3 of the n most recent; top-k of fewer than k = their mean) --');
for (const n of [1, 2, 3, 5, 8, 10, 12, 15]) run(`n = ${n}`, lift((v, p) => topK(up(v, p, n), 3)));
console.log('\n-- how many uploads, top-quintile rule k = ceil(n/5) --');
for (const n of [5, 10, 15]) run(`n = ${n}, k = ${Math.ceil(n / 5)}`, lift((v, p) => topK(up(v, p, n), Math.ceil(n / 5))));

console.log('\n-- sensitivity to a (top3, 15 uploads): s = max(b, (1−a)·b + a·c) --');
for (const a of [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.85, 1]) run(`a = ${a}`, lift((v, p) => topK(up(v, p), 3), a));
