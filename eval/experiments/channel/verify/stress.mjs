// Verifier stress tests for the channel lift.  node eval/experiments/channel/verify/stress.mjs [card+channel|watch+channel]
import { fieldsFor } from '../../../lib/data.mjs';
import { prf } from '../../../lib/metrics.mjs';
import { loadSplit } from '../../../lib/run.mjs';
import { makeScorer as theirScorer } from '../best.mjs';
import { build, liftScorer, summary, line, tasksOf, bestTau, f1At, loto, meanOf, pc, mulberry32, candidateTaus } from './kit.mjs';

const tier = process.argv[2] ?? 'card+channel';
const data = loadSplit('dev');
const { videos, topics, channels } = data;
const phrases = [...new Set(topics.flatMap((t) => t.phrasings))];
const F = await build({ videos, phrases, tier, channels });
const base = F.b;
const rec = liftScorer(F, {});

console.log(`\n##### tier ${tier} #####`);
// --- 0. my implementation equals theirs
const theirs = await theirScorer({ videos, phrases, tier, channels });
let maxDiff = 0;
for (const v of videos) for (const p of phrases) maxDiff = Math.max(maxDiff, Math.abs(theirs(v, p) - rec(v, p)));
console.log(`max |their score − my re-implementation| = ${maxDiff.toExponential(2)}`);

// --- 1. headline, with extra cross-validation views
console.log('\n[1] headline');
const B = summary(base, data), R = summary(rec, data);
console.log(line('baseline', B));
console.log(line('lift k3 w0.5 n15', R));

// --- 2. per phrasing index
console.log('\n[2] per phrasing index');
for (const i of [0, 1, 2]) {
  console.log(line(`  phrasing ${i} baseline`, summary(base, data, [i])));
  console.log(line(`  phrasing ${i} lift`, summary(rec, data, [i])));
}

// --- 3. perturbations
console.log('\n[3] perturbations (one constant at a time)');
for (const w of [0.25, 0.375, 0.5, 0.625, 0.75, 1]) console.log(line(`  weight ${w}`, summary(liftScorer(F, { w }), data)));
for (const k of [1, 2, 3, 4, 5, 8]) console.log(line(`  topK ${k}`, summary(liftScorer(F, { k }), data)));
for (const n of [3, 5, 8, 10, 12, 15]) console.log(line(`  uploads ${n}`, summary(liftScorer(F, { n }), data)));

// --- 4. fixed thresholds: is the gain there without re-tuning tau?
console.log('\n[4] macroF1 at fixed thresholds (baseline | lift)');
for (const tau of [2.2, 2.4, 2.67, 2.8, 3.0, 3.06, 3.2, 3.4, 3.6, 3.8]) console.log(`  tau ${tau.toFixed(2)}  base ${pc(f1At(B.tasks, tau))}  lift ${pc(f1At(R.tasks, tau))}`);
const lb = loto(B.tasks), lr = loto(R.tasks);
console.log('  LOTO taus baseline:', lb.rows.map((r) => r.tau.toFixed(2)).join(' '));
console.log('  LOTO taus lift    :', lr.rows.map((r) => r.tau.toFixed(2)).join(' '));
console.log('  LOTO per-topic F1 (base → lift):', lb.rows.map((r, i) => `${r.topic} ${pc(r.f1).trim()}→${pc(lr.rows[i].f1).trim()}`).join(' | '));

// --- 5. per-topic AP delta and topic bootstrap
console.log('\n[5] per-topic AP (mean over phrasings) and bootstrap over TOPICS');
const keys = [...new Set(B.tasks.map((t) => t.topic))];
const apOf = (tasks, k) => meanOf(tasks.filter((t) => t.topic === k).map((t) => t.ap));
console.log('  ' + keys.map((k) => `${k} ${pc(apOf(B.tasks, k)).trim()}→${pc(apOf(R.tasks, k)).trim()}`).join(' | '));
{
  const rand = mulberry32(11);
  const tausB = candidateTaus(B.tasks).filter((_, i) => i % 2 === 0), tausR = candidateTaus(R.tasks).filter((_, i) => i % 2 === 0);
  const curve = (tasks, taus) => new Map(keys.map((k) => [k, taus.map((tau) => f1At(tasks.filter((t) => t.topic === k), tau))]));
  const cB = curve(B.tasks, tausB), cR = curve(R.tasks, tausR);
  const best = (c, sample, n) => { let bv = -1; for (let i = 0; i < n; i++) { const m = meanOf(sample.map((k) => c.get(k)[i])); if (m > bv) bv = m; } return bv; };
  const dF = [], dM = [];
  for (let r = 0; r < 2000; r++) {
    const sample = keys.map(() => keys[Math.floor(rand() * keys.length)]);
    dF.push(best(cR, sample, tausR.length) - best(cB, sample, tausB.length));
    dM.push(meanOf(sample.map((k) => apOf(R.tasks, k) - apOf(B.tasks, k))));
  }
  const q = (d, p) => [...d].sort((a, b) => a - b)[Math.floor(p * d.length)];
  console.log(`  topic bootstrap macroF1 diff: mean ${pc(meanOf(dF))} [5% ${pc(q(dF, 0.05))}, 95% ${pc(q(dF, 0.95))}] wins ${pc(dF.filter((x) => x > 0).length / dF.length)}%`);
  console.log(`  topic bootstrap mAP diff    : mean ${pc(meanOf(dM))} [5% ${pc(q(dM, 0.05))}, 95% ${pc(q(dM, 0.95))}] wins ${pc(dM.filter((x) => x > 0).length / dM.length)}%`);
}

// --- 6. corpus-composition stress (measurement-only use of sourceKind)
console.log('\n[6] corpus composition');
const sub = (name, keep) => {
  const d = { ...data, videos: videos.filter(keep) };
  console.log(line(`  ${name} (${d.videos.length}) baseline`, summary(base, d)));
  console.log(line(`  ${name} (${d.videos.length}) lift`, summary(rec, d)));
};
sub('query+distractor', (v) => v.sourceKind !== 'creator');
sub('creator+distractor', (v) => v.sourceKind !== 'query');
const perChannel = new Map();
for (const v of videos) perChannel.set(v.channelId, (perChannel.get(v.channelId) ?? 0) + 1);
sub('channels with ONE dev video', (v) => perChannel.get(v.channelId) === 1);
sub('channels with 2+ dev videos + distractors', (v) => perChannel.get(v.channelId) > 1 || v.sourceKind === 'distractor');

// profile without any upload that is itself an evaluation video (title match through fieldsFor)
const devTitles = new Set(videos.map((v) => fieldsFor(v, 'card', channels).title.replace(/\s+/g, ' ').trim()));
let removed = 0;
const noSiblings = (v) => { const all = F.uploadTitles(v); const kept = all.filter((t) => !devTitles.has(t)); removed += all.length - kept.length; return kept; };
const recNoSib = liftScorer(F, { titlesOf: noSiblings });
console.log(line('  lift, dev-sibling uploads removed', summary(recNoSib, data)), ` (removed ${removed} upload slots incl. repeats)`);

// placebo: each channel gets the upload list of another (deterministically shuffled) channel
{
  const ids = [...perChannel.keys()].sort();
  const rand = mulberry32(3);
  const perm = [...ids];
  for (let i = perm.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  const donorOf = new Map(ids.map((id, i) => [id, perm[i] === id ? perm[(i + 1) % perm.length] : perm[i]]));
  const firstVideoOf = new Map();
  for (const v of videos) if (!firstVideoOf.has(v.channelId)) firstVideoOf.set(v.channelId, v);
  const placeboTitles = (v) => F.uploadTitles(firstVideoOf.get(donorOf.get(v.channelId)));
  console.log(line('  PLACEBO: profile of a random other channel', summary(liftScorer(F, { titlesOf: placeboTitles }), data)));
}

// --- 7. fetch gating as it would run in the product (tau fixed in advance)
console.log('\n[7] fetch gate: lift applied only when tau − delta ≤ b < tau');
for (const tau of [2.67, 3.06, 3.4]) for (const delta of [1.5, 2, 2.5, 3]) {
  const g = liftScorer(F, { gate: { tau, delta } });
  const t = tasksOf(g, data);
  let inBand = 0, total = 0;
  for (const v of videos) for (const p of phrases) { total++; const b = base(v, p); if (b >= tau - delta && b < tau) inBand++; }
  console.log(`  tau ${tau} delta ${delta}: macroF1@tau ${pc(f1At(t, tau))} (ungated lift ${pc(f1At(R.tasks, tau))}, baseline ${pc(f1At(B.tasks, tau))}) | (card, phrase) pairs in band ${pc(inBand / total)}%`);
}

// --- 8. direction of topic-level flips at each scorer's own best threshold and at a common one
console.log('\n[8] topic-level flips');
const flips = (tauB, tauR) => {
  let rescued = 0, pulled = 0, removedFp = 0, lost = 0, n = 0;
  B.tasks.forEach((t, ti) => t.videos.forEach((v, i) => {
    n++;
    const a = t.scores[i] >= tauB, b2 = R.tasks[ti].scores[i] >= tauR, y = t.labels[i];
    if (!a && b2) (y ? rescued++ : pulled++);
    if (a && !b2) (y ? lost++ : removedFp++);
  }));
  return `of ${n}: rescued ${rescued}, wrongly pulled in ${pulled}, false shows removed ${removedFp}, on-topic lost ${lost}`;
};
console.log(`  own thresholds (${B.tau.toFixed(2)} → ${R.tau.toFixed(2)}): ${flips(B.tau, R.tau)}`);
console.log(`  same threshold ${B.tau.toFixed(2)}: ${flips(B.tau, B.tau)}`);
console.log(`  same threshold ${R.tau.toFixed(2)}: ${flips(R.tau, R.tau)}`);

// --- 9. upward bias
{
  let up = 0, n = 0, sum = 0;
  for (const v of videos) for (const p of phrases) { n++; const d = rec(v, p) - base(v, p); if (d > 0) { up++; sum += d; } }
  console.log(`\n[9] scores raised: ${pc(up / n)}% of pairs, mean raise ${(sum / up).toFixed(2)}`);
}

// --- 10. hand-readable decisions (first phrasing), at the lift's own threshold
console.log(`\n[10] sample decisions, first phrasing, tau ${R.tau.toFixed(2)} (base tau ${B.tau.toFixed(2)})`);
const rows = [];
for (const topic of topics) {
  const p = topic.phrasings[0];
  for (const v of videos) {
    const lab = v.labels?.[topic.key] ?? 'no';
    const b = base(v, p), s = rec(v, p);
    const ups = F.u(v, p).sort((x, y) => y.score - x.score).slice(0, 3);
    rows.push({ topic: p, lab, b, s, title: fieldsFor(v, 'card', channels).title, channel: fieldsFor(v, 'card', channels).channel, ups, was: b >= B.tau, now: s >= R.tau });
  }
}
const show = (r) => console.log(`  [${r.topic}] label=${r.lab} b=${r.b.toFixed(2)} s=${r.s.toFixed(2)} ${r.was ? 'shown' : 'hidden'}→${r.now ? 'shown' : 'hidden'} | "${r.title.slice(0, 70)}" — ${r.channel}\n      via: ${r.ups.map((u) => `${u.score.toFixed(2)} "${u.title.slice(0, 45)}"`).join(' ; ')}`);
const pick = (f, n) => rows.filter(f).sort((x, y) => (y.s - y.b) - (x.s - x.b)).slice(0, n);
console.log(' hidden→shown, label no (wrongly pulled in):'); pick((r) => !r.was && r.now && r.lab === 'no', 8).forEach(show);
console.log(' hidden→shown, label yes (rescued):'); pick((r) => !r.was && r.now && r.lab === 'yes', 5).forEach(show);
console.log(' biggest lifts on label=no that stayed hidden (near misses):'); rows.filter((r) => r.lab === 'no' && !r.now).sort((x, y) => y.s - x.s).slice(0, 6).forEach(show);
console.log(' shown→hidden, label yes (lost to the higher threshold):'); pick((r) => r.was && !r.now && r.lab === 'yes', 6).forEach(show);
