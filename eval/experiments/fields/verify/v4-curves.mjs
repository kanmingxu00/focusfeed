// Threshold sensitivity, drift on unrelated videos, tags/no-tags subgroups, broad pseudo-topics, programming AP drop.
// sourceKind and labels are used here for MEASUREMENT ONLY (grouping the evaluation rows); no scorer sees them.
import { build, recipe, REC, data, tasksOf, bestTau, f1At, p1 } from './vlib.mjs';
import { averagePrecision, prf } from '../../../lib/metrics.mjs';
const BROAD = { music: ['piano-performance', 'guitar'], sports: ['basketball'], food: ['cooking', 'mukbang'], technology: ['system-design', 'programming', 'tech-news'], 'language learning': ['learn-chinese', 'learn-spanish'], education: ['learn-chinese', 'learn-spanish', 'programming', 'system-design'], finance: ['personal-finance', 'crypto'], 'software engineering': ['system-design', 'programming'] };
const W = await build('watch', Object.keys(BROAD));
const C = await build('card');
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const V = {
  card: recipe(C, []), baseline: recipe(W, ['base2']), 'REC h=0': recipe(W, REC, 0), 'REC h=0.5': recipe(W, REC, 0.5), 'nocat h=0.5': recipe(W, ['tags40', 'desc600'], 0.5), 'nocat h=0.25': recipe(W, ['tags40', 'desc600'], 0.25),
};
const T = Object.fromEntries(Object.entries(V).map(([k, sc]) => [k, tasksOf(sc)]));

console.log('macroF1 as a function of the global threshold');
const taus = [2.0, 2.2, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 3.0, 3.1, 3.2, 3.4, 3.6];
console.log(' '.repeat(16) + taus.map((t) => t.toFixed(1).padStart(6)).join(''));
for (const [k, tasks] of Object.entries(T)) console.log(k.padEnd(16) + taus.map((t) => p1(f1At(tasks, t)).padStart(6)).join(''));
console.log('\nmacro precision / recall at tau = 2.67 (the card optimum)');
for (const [k, tasks] of Object.entries(T)) { const rs = tasks.map((t) => prf(t.scores, t.labels, 2.67)); console.log(`${k.padEnd(16)} P ${p1(mean(rs.map((r) => r.precision)))} R ${p1(mean(rs.map((r) => r.recall)))}  FP total ${rs.reduce((a, r) => a + r.fp, 0)}  FN total ${rs.reduce((a, r) => a + r.fn, 0)}  TP total ${rs.reduce((a, r) => a + r.tp, 0)}`); }

console.log('\nshare of (video, phrase) pairs at or above 2.67, by how the video was collected (measurement only)');
const phrases = data.topics.flatMap((t) => t.phrasings.map((p) => ({ p, key: t.key })));
for (const kind of ['distractor', 'creator', 'query']) {
  const vids = data.videos.filter((v) => v.sourceKind === kind);
  const row = Object.entries(V).map(([k, sc]) => { let n = 0, hit = 0; for (const v of vids) for (const { p, key } of phrases) { if ((v.labels?.[key] ?? 'no') !== 'no') continue; n++; if (sc(v, p) >= 2.67) hit++; } return `${k} ${(hit / n * 100).toFixed(2)}% (${hit}/${n})`; });
  console.log(`  ${kind.padEnd(10)} negatives: ${row.join(' | ')}`);
}

console.log('\nrecall at 2.67 on positives, split by whether the video has tags (measurement only)');
for (const has of [true, false]) {
  const row = Object.entries(V).map(([k, sc]) => { let n = 0, hit = 0; for (const v of data.videos) { if (((v.tags ?? []).length > 0) !== has) continue; for (const { p, key } of phrases) { if (v.labels?.[key] !== 'yes') continue; n++; if (sc(v, p) >= 2.67) hit++; } } return `${k} ${(hit / n * 100).toFixed(1)}% (n=${n})`; });
  console.log(`  tags ${has ? 'present' : 'absent '}: ${row.join(' | ')}`);
}

console.log('\nbroad pseudo-topics (union of dev labels as positives; AP)');
console.log(' '.repeat(22) + ['card', 'baseline', 'nocat h=.5', 'REC h=.5', 'nocat h=0', 'REC h=0'].map((s) => s.padStart(11)).join(''));
const BV = [recipe(C2(), []), recipe(W, ['base2']), recipe(W, ['tags40', 'desc600'], 0.5), recipe(W, REC, 0.5), recipe(W, ['tags40', 'desc600'], 0), recipe(W, REC, 0)];
function C2() { return { s: (v, p, n) => W.s(v, p, n) }; }
const sums = BV.map(() => 0);
for (const [p, keys] of Object.entries(BROAD)) {
  const labels = data.videos.map((v) => keys.some((k) => v.labels?.[k] === 'yes'));
  const aps = BV.map((sc) => averagePrecision(data.videos.map((v) => sc(v, p)), labels));
  aps.forEach((a, i) => { sums[i] += a; });
  console.log(`${p.padEnd(22)}${aps.map((a) => p1(a).padStart(11)).join('')}   positives ${labels.filter(Boolean).length}`);
}
console.log(`${'mean'.padEnd(22)}${sums.map((a) => p1(a / Object.keys(BROAD).length).padStart(11)).join('')}`);

console.log('\nprogramming: why does AP fall from the baseline (92.0) to REC (83.8)? top-12 per phrasing, REC h=0.5');
const prog = data.topics.find((t) => t.key === 'programming');
for (const phrase of prog.phrasings) {
  const rows = data.videos.map((v) => { const parts = ['card', ...REC].map((n) => [n, W.s(v, phrase, n)]).filter((x) => x[1] !== null); const b = W.s(v, phrase, 'base2'); return { v, s: V['REC h=0.5'](v, phrase), base: V.baseline(v, phrase), parts, b }; }).sort((a, b) => b.s - a.s).slice(0, 12);
  console.log(`  "${phrase}"`);
  for (const r of rows) console.log(`    ${r.s.toFixed(2)} (baseline ${r.base.toFixed(2)}) [${r.v.labels?.programming ?? 'no'}] ${r.v.title.slice(0, 60)} — ${r.v.channel}  {${r.parts.map(([n, x]) => `${n} ${x.toFixed(2)}`).join(', ')}}`);
}
