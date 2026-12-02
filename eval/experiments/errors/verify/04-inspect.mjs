// Per-phrasing view (grouped by where the related terms come from) and hand-readable decisions.
import { prf } from '../../../lib/metrics.mjs';
import { makeScorerWith as theirs } from '../best.mjs';
import { loadSplit, makeScorerWith, measure, p1, prepare } from './lib.mjs';

const data = loadSplit('dev');
const BASE = { kbFallback: false, channelPrior: false };
const fam = process.argv[2] === 'watch' ? ['watch', 'watch+channel'] : ['card', 'card+channel'];
const sys = {
  base: measure(await prepare(makeScorerWith(BASE), fam[0], data), fam[0], data),
  kb: measure(await prepare(makeScorerWith({ channelPrior: false }), fam[0], data), fam[0], data),
  chan: measure(await prepare(makeScorerWith({ kbFallback: false }), fam[1], data), fam[1], data),
  both: measure(await prepare(makeScorerWith(), fam[1], data), fam[1], data),
};
const models = sys.both.cached.raw.models;
console.log(`taus: ${Object.entries(sys).map(([k, r]) => `${k} ${r.scorer.tau.toFixed(2)}`).join(', ')}`);
console.log('phrase'.padEnd(28) + 'source'.padEnd(24) + 'AP base/kb/chan/both'.padEnd(30) + 'F1@global tau base/kb/chan/both   errors(fn+fp) base/kb/chan/both');
const groups = {};
for (const t of sys.base.tasks.map((x, i) => i)) {
  const b = sys.base.tasks[t];
  const src = models.get(b.phrase).source;
  const g = src.startsWith('kb:') ? 'kb' : src;
  const cells = Object.entries(sys).map(([k, r]) => ({ k, ap: r.tasks[t].ap, ...prf(r.tasks[t].scores, r.tasks[t].labels, r.scorer.tau) }));
  (groups[g] ??= []).push(cells);
  console.log(`${b.phrase.padEnd(28)}${src.padEnd(24)}${cells.map((c) => p1(c.ap)).join(' ').padEnd(30)}${cells.map((c) => p1(c.f1)).join(' ')}      ${cells.map((c) => String(c.fn + c.fp).padStart(3)).join(' ')}`);
}
const m = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
for (const [g, rows] of Object.entries(groups)) {
  console.log(`GROUP ${g.padEnd(8)} n=${rows.length}  mean AP ${[0, 1, 2, 3].map((i) => p1(m(rows.map((r) => r[i].ap)))).join(' ')}   mean F1 ${[0, 1, 2, 3].map((i) => p1(m(rows.map((r) => r[i].f1)))).join(' ')}   errors ${[0, 1, 2, 3].map((i) => rows.reduce((a, r) => a + r[i].fn + r[i].fp, 0)).join(' ')}   fn ${[0, 1, 2, 3].map((i) => rows.reduce((a, r) => a + r[i].fn, 0)).join(' ')}  fp ${[0, 1, 2, 3].map((i) => rows.reduce((a, r) => a + r[i].fp, 0)).join(' ')}`);
}

// Hand-readable decisions: every 11th decision that flips between baseline and best.mjs (each at its own best threshold).
const explainer = await theirs()({ videos: data.videos, phrases: [...new Set(data.topics.flatMap((t) => t.phrasings))], tier: fam[1], channels: data.channels, kb: (await import('../../../lib/run.mjs')).loadKB() });
const flips = [];
sys.base.tasks.forEach((b, t) => b.videos.forEach((v, i) => {
  const was = b.scores[i] >= sys.base.scorer.tau, now = sys.both.tasks[t].scores[i] >= sys.both.scorer.tau;
  if (was !== now) flips.push({ phrase: b.phrase, v, label: b.labels[i], was, now, s0: b.scores[i], s1: sys.both.tasks[t].scores[i] });
}));
const good = flips.filter((f) => f.now === f.label).length;
console.log(`\nflips baseline -> best.mjs: ${flips.length} (${good} corrected, ${flips.length - good} newly wrong)`);
const byKind = {};
for (const f of flips) { const k = `${f.label ? 'positive' : 'negative'} ${f.was ? 'shown->hidden' : 'hidden->shown'}`; byKind[k] = (byKind[k] ?? 0) + 1; }
console.log(byKind);
flips.filter((_, i) => i % 11 === 0).forEach((f) => {
  const e = explainer.explain(f.v, f.phrase);
  console.log(`  [${f.label ? 'YES' : 'no '}] ${f.was ? 'shown->hidden' : 'hidden->shown'} ${f.now === f.label ? 'FIXED ' : 'BROKEN'} "${f.phrase}" | ${f.v.title.slice(0, 70)} — ${f.v.channel} | ${f.s0.toFixed(2)} -> ${f.s1.toFixed(2)} | ${e.label}`);
});
// The specific cases the report cites.
const cite = [['Is it finally over', 'software development'], ['Learn Spanish in 10 Minutes', 'learn Mandarin'], ['This Comeback Should Have Been Impossible', 'basketball'], ['Rust in 100 Seconds', 'coding'], ['Spaghetti Cacio e Pepe', 'cooking'], ['How to Use a Talk Box', 'guitar'], ['Index Fund Investing 101', 'bitcoin'], ['Why Xbox is Dying', 'tech commentary'], ['The EASY Fix for 90% of Strumming', 'software development']];
console.log('\ncited cases (score under best.mjs, threshold ' + sys.both.scorer.tau.toFixed(2) + ')');
for (const [needle, phrase] of cite) {
  const v = data.videos.find((x) => x.title.includes(needle));
  if (!v) { console.log(`  not found: ${needle}`); continue; }
  const e = explainer.explain(v, phrase);
  console.log(`  "${phrase}" | ${v.title.slice(0, 60)} — ${v.channel} | base ${sys.base.cached(v, phrase).toFixed(2)} own ${e.own.toFixed(2)} typical ${e.channelTypical?.toFixed(2)} final ${e.score.toFixed(2)} | ${e.label}`);
}
