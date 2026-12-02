/**
 * Verifier: where the pipeline wins and loses against today's scorer, at fixed constants.
 *   node eval/experiments/integrate-robustness/verify/v4-baseline.mjs
 * Baseline thresholds are its own best global threshold per tier (chosen with dev labels: optimistic for the baseline),
 * with today's resolution rule (block reaches tau and is within 0.5 of the best allow score).
 */
import { makeBaselineScorer, resolve as baseResolve } from '../../../lib/baseline.mjs';
import { prf, averagePrecision } from '../../../lib/metrics.mjs';
import { KB, PARAMS, PHRASES, bestTau, build, data, f1At, mapOf, mean, p1, personas, rng, sliceOf, tasksOf } from './vkit.mjs';

const memo = (raw) => { const m = new Map(); return (v, p) => { const k = `${v.videoId}\u0000${p}`; let s = m.get(k); if (s === undefined) { s = raw(v, p); m.set(k, s); } return s; }; };
const baseline = async (tier) => memo(await makeBaselineScorer({ videos: data.videos, phrases: PHRASES, tier, channels: data.channels, kb: KB }));

const PAIRS = [['card', 'card'], ['card', 'card+channel'], ['watch', 'watch'], ['watch', 'watch+transcript']];
const B = { card: await baseline('card'), watch: await baseline('watch') };
const Bt = { card: tasksOf(B.card), watch: tasksOf(B.watch) };
const Btau = { card: bestTau(Bt.card, 0, 6, 0.01).tau, watch: bestTau(Bt.watch, 0, 6, 0.01).tau };
console.log(`baseline best global thresholds: card ${Btau.card.toFixed(2)} (F1 ${p1(f1At(Bt.card, Btau.card))}), watch ${Btau.watch.toFixed(2)} (F1 ${p1(f1At(Bt.watch, Btau.watch))})`);
const sibling = (v, topicKey) => Object.entries(v.labels ?? {}).some(([k, x]) => k !== topicKey && x === 'yes');

for (const [bt, pt] of PAIRS) {
  const P = await build({}, pt);
  const Pt = tasksOf(P), BT = Bt[bt], tb = Btau[bt], tp = PARAMS.tau;
  console.log(`\n=== baseline ${bt} @ ${tb.toFixed(2)}  versus  pipeline ${pt} @ ${tp} ===`);
  console.log(`overall: mAP ${p1(mapOf(BT))} → ${p1(mapOf(Pt))}; macro F1 at the fixed thresholds ${p1(f1At(BT, tb))} → ${p1(f1At(Pt, tp))}`);
  console.log(`${'topic'.padEnd(19)} AP base→pipe     F1 base→pipe    Δ     FP base→pipe (sibling-topic FPs)   FN base→pipe   positives`);
  let wins = 0, losses = 0;
  const tot = { fpB: 0, fpP: 0, fnB: 0, fnP: 0, sibB: 0, sibP: 0 };
  for (const topic of data.topics) {
    const b = BT.filter((t) => t.topic === topic.key), p = Pt.filter((t) => t.topic === topic.key);
    const agg = (ts, tau) => { let fp = 0, fn = 0, sib = 0; for (const t of ts) t.scores.forEach((s, i) => { if (s >= tau && !t.labels[i]) { fp++; if (sibling(t.usable[i], topic.key)) sib++; } if (s < tau && t.labels[i]) fn++; }); return { fp, fn, sib }; };
    const eb = agg(b, tb), ep = agg(p, tp);
    tot.fpB += eb.fp; tot.fpP += ep.fp; tot.fnB += eb.fn; tot.fnP += ep.fn; tot.sibB += eb.sib; tot.sibP += ep.sib;
    const fb = f1At(b, tb), fp = f1At(p, tp);
    console.log(`${topic.key.padEnd(19)} ${p1(mapOf(b))} → ${p1(mapOf(p))}   ${p1(fb)} → ${p1(fp)}  ${((fp - fb) * 100).toFixed(1).padStart(6)}    ${String(eb.fp).padStart(3)} → ${String(ep.fp).padStart(3)} (${eb.sib} → ${ep.sib})`.padEnd(98) + `${String(eb.fn).padStart(3)} → ${String(ep.fn).padStart(3)}      ${b[0].labels.filter(Boolean).length}`);
    b.forEach((t, i) => { const d = prf(p[i].scores, p[i].labels, tp).f1 - prf(t.scores, t.labels, tb).f1; if (d > 0.015) wins++; else if (d < -0.015) losses++; });
  }
  console.log(`errors over the 36 topic phrasings: false positives ${tot.fpB} → ${tot.fpP} (of which positives of a sibling dev topic ${tot.sibB} → ${tot.sibP}); false negatives ${tot.fnB} → ${tot.fnP}`);
  console.log(`topic phrasings better by > 1.5 F1: ${wins}, worse by > 1.5: ${losses}, within: ${36 - wins - losses}`);
  const worstRows = BT.map((t, i) => ({ phrase: t.phrase, b: prf(t.scores, t.labels, tb).f1, p: prf(Pt[i].scores, Pt[i].labels, tp).f1 })).sort((x, y) => (x.p - x.b) - (y.p - y.b));
  console.log(`largest losses: ${worstRows.slice(0, 5).map((r) => `${r.phrase} ${p1(r.b)}→${p1(r.p)}`).join('; ')}`);
  console.log(`largest gains:  ${worstRows.slice(-5).reverse().map((r) => `${r.phrase} ${p1(r.b)}→${p1(r.p)}`).join('; ')}`);
  console.log(`weakest pipeline phrasings: ${worstRows.slice().sort((x, y) => x.p - y.p).slice(0, 6).map((r) => `${r.phrase} ${p1(r.p)}`).join('; ')}`);
  // per phrasing index
  console.log(`per phrasing index F1: ${[0, 1, 2].map((i) => `ph${i} ${p1(f1At(BT.filter((t) => t.phrasing === i), tb))} → ${p1(f1At(Pt.filter((t) => t.phrasing === i), tp))}`).join(' | ')}`);
  // paired bootstrap over videos of the macro-F1 difference at the fixed thresholds
  {
    const r = rng(77), diffs = [];
    const idxOf = new Map(data.videos.map((v, i) => [v.videoId, i]));
    for (let k = 0; k < 400; k++) {
      const w = new Float64Array(data.videos.length);
      for (let i = 0; i < data.videos.length; i++) w[Math.floor(r() * data.videos.length)]++;
      const f = (ts, tau) => mean(ts.map((t) => { let tp_ = 0, fp = 0, fn = 0; t.scores.forEach((s, i) => { const c = w[idxOf.get(t.usable[i].videoId)]; if (s >= tau) { if (t.labels[i]) tp_ += c; else fp += c; } else if (t.labels[i]) fn += c; }); const pr = tp_ + fp ? tp_ / (tp_ + fp) : 1, rc = tp_ + fn ? tp_ / (tp_ + fn) : 1; return pr + rc ? (2 * pr * rc) / (pr + rc) : 0; }));
      diffs.push(f(Pt, tp) - f(BT, tb));
    }
    diffs.sort((a, b) => a - b);
    console.log(`paired bootstrap over videos, Δ macro F1: median ${(100 * diffs[200]).toFixed(1)}, 90 % interval [${(100 * diffs[20]).toFixed(1)}, ${(100 * diffs[380]).toFixed(1)}], positive in ${(100 * diffs.filter((d) => d > 0).length / 400).toFixed(0)} %`);
  }
  // topic bootstrap (resample the 12 topics)
  {
    const r = rng(78), diffs = [], keys = data.topics.map((t) => t.key);
    const perTopic = keys.map((k) => f1At(Pt.filter((t) => t.topic === k), tp) - f1At(BT.filter((t) => t.topic === k), tb));
    for (let k = 0; k < 2000; k++) { let s = 0; for (let i = 0; i < keys.length; i++) s += perTopic[Math.floor(r() * keys.length)]; diffs.push(s / keys.length); }
    diffs.sort((a, b) => a - b);
    console.log(`bootstrap over topics, Δ macro F1: median ${(100 * diffs[1000]).toFixed(1)}, 90 % interval [${(100 * diffs[100]).toFixed(1)}, ${(100 * diffs[1900]).toFixed(1)}]; topics better ${perTopic.filter((d) => d > 0.015).length}, worse ${perTopic.filter((d) => d < -0.015).length}`);
  }
  // personas
  const pb = personas(B[bt], { tau: tb, tauBlock: tb, margin: 0.5 }, data.videos, baseResolve), pp = personas(P, PARAMS);
  console.log(`personas: accuracy ${p1(pb.accuracy)} → ${p1(pp.accuracy)}; wrongly shown ${p1(pb.wronglyShown)} → ${p1(pp.wronglyShown)}; wrongly hidden ${p1(pb.wronglyHidden)} → ${p1(pp.wronglyHidden)}`);
  const lines = [];
  for (const per of data.personas) {
    const xb = sliceOf(pb.perPersona, (x) => x.persona === per.name), xp = sliceOf(pp.perPersona, (x) => x.persona === per.name);
    lines.push({ name: per.name, d: xp.acc - xb.acc, text: `${per.name.padEnd(24)} acc ${p1(xb.acc)} → ${p1(xp.acc)} (${((xp.acc - xb.acc) * 100).toFixed(1).padStart(5)})  shown ${p1(xb.shown)} → ${p1(xp.shown)}  hidden ${p1(xb.hidden)} → ${p1(xp.hidden)}` });
  }
  for (const l of lines) console.log(`  ${l.text}`);
  console.log(`  personas better by > 0.3: ${lines.filter((l) => l.d > 0.003).length}, worse by > 0.3: ${lines.filter((l) => l.d < -0.003).length}`);
  for (const i of [0, 1, 2]) { const xb = sliceOf(pb.perPersona, (x) => x.phrasing === i), xp = sliceOf(pp.perPersona, (x) => x.phrasing === i); console.log(`  phrasing ${i}: acc ${p1(xb.acc)} → ${p1(xp.acc)}  shown ${p1(xb.shown)} → ${p1(xp.shown)}  hidden ${p1(xb.hidden)} → ${p1(xp.hidden)}`); }
  for (const h of ['A', 'B']) { const xb = sliceOf(pb.perPersona, (x) => x.half === h), xp = sliceOf(pp.perPersona, (x) => x.half === h); console.log(`  half ${h}: acc ${p1(xb.acc)} → ${p1(xp.acc)}  shown ${p1(xb.shown)} → ${p1(xp.shown)}  hidden ${p1(xb.hidden)} → ${p1(xp.hidden)}`); }
}
