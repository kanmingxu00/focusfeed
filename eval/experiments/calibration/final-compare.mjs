// Final comparison of baseline, static CSLS (best.mjs) and the online ceiling: leave-one-topic-out F1 per topic,
// an "honest" oracle gap, and real failure cases. Usage: node eval/experiments/calibration/final-compare.mjs [card|watch]
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { prf } from '../../lib/metrics.mjs';
import { makeOnlineScorer, makeScorer } from './best.mjs';
import { HEADER, data, evaluate, makeArgs, paired, row } from './evalkit.mjs';

const tier = process.argv[2] ?? 'card';
const meanOf = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const scorers = { baseline: await makeBaselineScorer(makeArgs(tier)), 'static CSLS': await makeScorer(makeArgs(tier)), 'online ceiling': await makeOnlineScorer(makeArgs(tier)) };
const R = Object.fromEntries(Object.entries(scorers).map(([k, s]) => [k, evaluate(s)]));
console.log(`--- ${tier} ---\n${HEADER}   | vs baseline: Δsplit  win%`);
for (const [k, r] of Object.entries(R)) { const p = paired(r, R.baseline); console.log(`${row(k, r)}   |  ${(p.diff * 100).toFixed(1).padStart(5)}  ${(p.winShare * 100).toFixed(0).padStart(3)}%`); }

// (a) leave-one-topic-out: threshold tuned on the other 11 topics
const bestTau = (tasks) => { const all = tasks.flatMap((t) => t.scores).sort((a, b) => a - b); let best = { f: -1, tau: 0 }; for (let q = 0.5; q <= 0.999; q += 0.0025) { const tau = all[Math.min(all.length - 1, Math.floor(q * all.length))]; const f = meanOf(tasks.map((t) => prf(t.scores, t.labels, tau).f1)); if (f > best.f) best = { f, tau }; } return best.tau; };
const keys = data.topics.map((t) => t.key);
const loto = Object.fromEntries(Object.entries(R).map(([k, r]) => [k, keys.map((key) => { const tau = bestTau(r.tasks.filter((t) => t.topic !== key)); return meanOf(r.tasks.filter((t) => t.topic === key).map((t) => prf(t.scores, t.labels, tau).f1)); })]));
console.log('\nleave-one-topic-out F1 (threshold tuned on the other 11 topics)');
console.log(`topic               ${Object.keys(R).map((k) => k.padStart(15)).join('')}`);
keys.forEach((key, i) => console.log(`${key.padEnd(20)}${Object.keys(R).map((k) => (loto[k][i] * 100).toFixed(1).padStart(15)).join('')}`));
console.log(`${'MEAN'.padEnd(20)}${Object.keys(R).map((k) => (meanOf(loto[k]) * 100).toFixed(1).padStart(15)).join('')}`);
for (const k of Object.keys(R).slice(1)) console.log(`${k}: better than baseline on ${loto[k].filter((x, i) => x > loto.baseline[i] + 0.005).length} topics, worse on ${loto[k].filter((x, i) => x < loto.baseline[i] - 0.005).length}`);

// (b) honest oracle: per-topic threshold chosen on half of the videos, applied to the other half (vs the global threshold on the same halves)
console.log('\nhonest gap: per-topic threshold from one half of the videos, tested on the other half');
for (const [k, r] of Object.entries(R)) {
  const own = [], glob = [];
  for (const t of r.tasks) for (const h of [0, 1]) {
    const tr = { scores: t.scores.filter((_, i) => i % 2 !== h), labels: t.labels.filter((_, i) => i % 2 !== h) }, te = { scores: t.scores.filter((_, i) => i % 2 === h), labels: t.labels.filter((_, i) => i % 2 === h) };
    let best = { f: -1, tau: 0 };
    for (const tau of [...new Set(tr.scores)].sort((a, b) => a - b)) { const f = prf(tr.scores, tr.labels, tau).f1; if (f >= best.f) best = { f, tau: best.f === f ? best.tau : tau }; }
    // midpoint of the flat optimum, to avoid sitting on a training score
    const flat = [...new Set(tr.scores)].sort((a, b) => a - b).filter((tau) => prf(tr.scores, tr.labels, tau).f1 >= best.f - 1e-9);
    const below = Math.max(...tr.scores.filter((s) => s < flat[0]), -Infinity);
    const tau = Number.isFinite(below) ? (flat[0] + below) / 2 : flat[0];
    own.push(prf(te.scores, te.labels, tau).f1); glob.push(prf(te.scores, te.labels, r.tau).f1);
  }
  console.log(`${k.padEnd(16)} per-topic threshold ${(meanOf(own) * 100).toFixed(1)}   global threshold ${(meanOf(glob) * 100).toFixed(1)}   honest gap ${((meanOf(own) - meanOf(glob)) * 100).toFixed(1)}   (in-sample oracle gap ${(r.gap * 100).toFixed(1)})`);
}

// (c) failure cases at each scorer's own global threshold, first phrasing of each topic
if (process.argv.includes('--cases')) {
  const explain = scorers['static CSLS'].explain;
  for (const topic of data.topics) {
    const phrase = topic.phrasings[0];
    const usable = data.videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const lines = [];
    for (const v of usable) {
      const yes = v.labels?.[topic.key] === 'yes';
      const b = R.baseline.score(v, phrase) >= R.baseline.tau, s = R['static CSLS'].score(v, phrase) >= R['static CSLS'].tau, o = R['online ceiling'].score(v, phrase) >= R['online ceiling'].tau;
      if (b === yes && s === yes && o === yes) continue;
      lines.push(`   ${yes ? 'POS' : 'neg'}  base ${b === yes ? 'ok ' : (yes ? 'HID' : 'SHO')}  static ${s === yes ? 'ok ' : (yes ? 'HID' : 'SHO')}  online ${o === yes ? 'ok ' : (yes ? 'HID' : 'SHO')}  [${explain(v, phrase).label}]  ${v.title.slice(0, 90)} — ${v.channel}`);
    }
    console.log(`\n"${phrase}" (${topic.key}): ${lines.length} videos where at least one scorer errs  (static tau ${R['static CSLS'].tau.toFixed(2)})`);
    lines.forEach((l) => console.log(l));
  }
}
