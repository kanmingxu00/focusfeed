// Pipeline (fixed constants) against the shipping scorer: topics, personas, error types, decisions fixed and broken.
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { makeScorer, makeScorerWith, resolve, PARAMS } from '../final.mjs';
import { expected, withPhrasings } from '../../../lib/personas.mjs';
import { ctx, tasksOf, f1At, perTopicAt, cv, personas, memo, p1, data, mean } from './vkit.mjs';

const shipping = ({ allow, block }, { tau }) => { const a = allow.length ? Math.max(...allow) : null, b = block.length ? Math.max(...block) : -Infinity; if (a === null) return !(b >= tau); if (a < tau) return false; return !(b >= tau && b >= a - 0.5); };
const B = {}, F = {};
for (const tier of ['card', 'watch']) { const s = memo(await makeBaselineScorer(ctx(tier))); const tasks = tasksOf(s); const c = cv(tasks, -3); B[tier] = { s, tasks, c, tau: c.bestTau }; }
for (const tier of ['card', 'card+channel', 'watch', 'watch+transcript']) { const s = memo(await makeScorer(ctx(tier))); F[tier] = { s, tasks: tasksOf(s) }; F[tier].c = cv(F[tier].tasks); }

console.log('== scorer level ==');
for (const tier of ['card', 'watch']) { const b = B[tier]; const per = personas(b.s, shipping, { tau: b.tau });
  console.log(`baseline ${tier.padEnd(18)} mAP ${p1(b.c.mAP)} cvAll ${p1(b.c.cvAll)} loo ${p1(b.c.loo)} F1@own best tau ${b.tau.toFixed(2)} ${p1(b.c.bestF1)} | acc ${p1(per.acc)} shown ${p1(per.shown)} hidden ${p1(per.hidden)} errs ${per.errs} (fp ${per.fp}, fn ${per.fn})`); b.per = per; }
for (const tier of Object.keys(F)) { const f = F[tier]; const per = personas(f.s, resolve, PARAMS); f.per = per;
  console.log(`pipeline ${tier.padEnd(18)} mAP ${p1(f.c.mAP)} cvAll ${p1(f.c.cvAll)} loo ${p1(f.c.loo)} F1@3.5 ${p1(f1At(f.tasks, 3.5))} | acc ${p1(per.acc)} shown ${p1(per.shown)} hidden ${p1(per.hidden)} errs ${per.errs} (fp ${per.fp}, fn ${per.fn})`); }

// baseline at thresholds NOT tuned on all labels: leave-one-topic-out for F1; threshold from the other persona half for personas
for (const tier of ['card', 'watch']) {
  const b = B[tier]; const out = [];
  for (const h of ['A', 'B']) { const train = data.personas.filter((p) => p.half !== h), test = data.personas.filter((p) => p.half === h);
    let best = null; for (let t = b.tau - 0.6; t <= b.tau + 0.6001; t += 0.1) { const a = personas(b.s, shipping, { tau: t }, train).acc; if (!best || a > best.a) best = { a, t }; }
    out.push(personas(b.s, shipping, { tau: best.t }, test)); }
  console.log(`baseline ${tier}: threshold from the other persona half -> acc ${p1(mean(out.map((o) => o.acc)))} shown ${p1(mean(out.map((o) => o.shown)))} hidden ${p1(mean(out.map((o) => o.hidden)))} errs ${out.reduce((a, o) => a + o.errs, 0)}`);
}

console.log('\n== per topic: F1 (mean over 3 phrasings), baseline at its own label-tuned threshold vs pipeline at 3.5; fp/fn summed over phrasings ==');
for (const [bt, ft] of [['card', 'card'], ['card', 'card+channel'], ['watch', 'watch'], ['watch', 'watch+transcript']]) {
  const b = perTopicAt(B[bt].tasks, B[bt].tau), f = perTopicAt(F[ft].tasks, 3.5);
  console.log(`-- baseline ${bt} (tau ${B[bt].tau.toFixed(2)}) vs pipeline ${ft}`);
  let up = 0, down = 0;
  for (const k of Object.keys(b)) { const d = f[k].f1 - b[k].f1; if (d > 0.015) up++; else if (d < -0.015) down++; console.log(`   ${k.padEnd(18)} F1 ${p1(b[k].f1)} -> ${p1(f[k].f1)} (${d >= 0 ? '+' : ''}${(d * 100).toFixed(1)})  precision ${p1(b[k].p)} -> ${p1(f[k].p)}  recall ${p1(b[k].r)} -> ${p1(f[k].r)}  fp ${String(b[k].fp).padStart(3)} -> ${String(f[k].fp).padStart(3)}  fn ${String(b[k].fn).padStart(3)} -> ${String(f[k].fn).padStart(3)}`); }
  console.log(`   topics better by >1.5: ${up}, worse by >1.5: ${down}`);
}
console.log('\n== per phrase F1 where the pipeline loses more than 3 points (watch vs watch) ==');
for (const t of F.watch.tasks) { const bt = B.watch.tasks.find((x) => x.phrase === t.phrase && x.topic === t.topic); const f = f1At([t], 3.5), b = f1At([bt], B.watch.tau); if (f - b < -0.03) console.log(`   ${t.topic} / "${t.phrase}": ${p1(b)} -> ${p1(f)}`); }
for (const t of F.card.tasks) { const bt = B.card.tasks.find((x) => x.phrase === t.phrase && x.topic === t.topic); const f = f1At([t], 3.5), b = f1At([bt], B.card.tau); if (f - b < -0.03) console.log(`   [card] ${t.topic} / "${t.phrase}": ${p1(b)} -> ${p1(f)}`); }

console.log('\n== per persona (mean over 3 phrasings): accuracy / wrongly shown / wrongly hidden ==');
for (const [bt, ft] of [['card', 'card'], ['card', 'card+channel'], ['watch', 'watch'], ['watch', 'watch+transcript']]) {
  console.log(`-- baseline ${bt} vs pipeline ${ft}`);
  let worse = 0, better = 0;
  for (const p of data.personas) { const b = B[bt].per.byName[p.name], f = F[ft].per.byName[p.name]; if (f.errs > b.errs) worse++; else if (f.errs < b.errs) better++;
    console.log(`   ${p.name.padEnd(22)} ${p.half}  acc ${p1(b.acc)} -> ${p1(f.acc)}  shown ${p1(b.shown)} -> ${p1(f.shown)}  hidden ${p1(b.hidden)} -> ${p1(f.hidden)}  errs ${String(b.errs).padStart(3)} -> ${String(f.errs).padStart(3)} (fp ${b.fp}->${f.fp}, fn ${b.fn}->${f.fn})`); }
  console.log(`   personas with fewer errors: ${better}, more errors: ${worse}`);
  // decisions fixed / broken
  const key = (r, e) => `${r.persona}|${r.phrasing}|${e.videoId}`;
  const setOf = (per) => { const m = new Map(); for (const r of per.rows) for (const e of r.errors) m.set(key(r, e), e.kind); return m; };
  const eb = setOf(B[bt].per), ef = setOf(F[ft].per);
  let fixedFp = 0, fixedFn = 0, brokeFp = 0, brokeFn = 0;
  for (const [k, kind] of eb) if (!ef.has(k)) (kind === 'wrongly shown' ? fixedFp++ : fixedFn++);
  for (const [k, kind] of ef) if (!eb.has(k)) (kind === 'wrongly shown' ? brokeFp++ : brokeFn++);
  console.log(`   decisions fixed: ${fixedFp + fixedFn} (no longer wrongly shown ${fixedFp}, no longer wrongly hidden ${fixedFn}); broken: ${brokeFp + brokeFn} (newly wrongly shown ${brokeFp}, newly wrongly hidden ${brokeFn})`);
}

console.log('\n== paired bootstrap over videos (400 resamples): macro-F1 at fixed thresholds, pipeline@3.5 minus baseline@own best ==');
{
  let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const N = data.videos.length; const idx = new Map(data.videos.map((v, i) => [v.videoId, i]));
  const f1w = (tasks, tau, w) => { const keys = [...new Set(tasks.map((t) => t.topic))]; return mean(keys.map((k) => mean(tasks.filter((t) => t.topic === k).map((t) => { let tp = 0, fp = 0, fn = 0; t.videos.forEach((v, j) => { const c = w[idx.get(v.videoId)]; if (!c) return; const sh = t.scores[j] >= tau; if (sh && t.labels[j]) tp += c; else if (sh) fp += c; else if (t.labels[j]) fn += c; }); const p = tp + fp ? tp / (tp + fp) : 1, r = tp + fn ? tp / (tp + fn) : 1; return p + r ? 2 * p * r / (p + r) : 0; })))); };
  for (const [bt, ft] of [['card', 'card'], ['card', 'card+channel'], ['watch', 'watch'], ['watch', 'watch+transcript']]) {
    const d = [];
    for (let r = 0; r < 400; r++) { const w = new Array(N).fill(0); for (let i = 0; i < N; i++) w[Math.floor(rnd() * N)]++; d.push(f1w(F[ft].tasks, 3.5, w) - f1w(B[bt].tasks, B[bt].tau, w)); }
    d.sort((a, b) => a - b);
    console.log(`   ${ft.padEnd(18)} vs baseline ${bt}: mean ${p1(mean(d))}  90% interval [${p1(d[20])}, ${p1(d[379])}]  share > 0: ${p1(d.filter((x) => x > 0).length / d.length)}`);
  }
  // topic bootstrap
  for (const [bt, ft] of [['card', 'card'], ['watch', 'watch']]) {
    const b = perTopicAt(B[bt].tasks, B[bt].tau), f = perTopicAt(F[ft].tasks, 3.5); const keys = Object.keys(b); const d = [];
    for (let r = 0; r < 2000; r++) { let s = 0; for (let i = 0; i < keys.length; i++) { const k = keys[Math.floor(rnd() * keys.length)]; s += f[k].f1 - b[k].f1; } d.push(s / keys.length); }
    d.sort((a, b) => a - b); console.log(`   topic bootstrap ${ft}: mean ${p1(mean(d))} 90% interval [${p1(d[100])}, ${p1(d[1899])}]`);
  }
}

console.log('\n== blacklist rule on the final scores: hides among videos that pass the allow threshold ==');
{
  const personasV = withPhrasings(data.personas, data.topics).filter((p) => p.allowPhrases.length && p.blockPhrases.length);
  for (const tier of Object.keys(F)) {
    let good = 0, bad = 0, vetoGood = 0, vetoBad = 0, missed = 0;
    for (const p of personasV) for (const v of data.videos) {
      const want = expected(v, p); if (want === 'borderline') continue;
      const a = Math.max(...p.allowPhrases.map((x) => F[tier].s(v, x))), b = Math.max(...p.blockPhrases.map((x) => F[tier].s(v, x)));
      if (a < 3.5) continue;
      if (b >= a) (want === 'hide' ? good++ : bad++); else if (want === 'hide' && v.labels && p.block.some((k) => v.labels[k] === 'yes')) missed++;
      if (b >= 3.5) (want === 'hide' ? vetoGood++ : vetoBad++);
    }
    console.log(`   ${tier.padEnd(18)} comparative rule: ${good} correct hides, ${bad} wrong; absolute veto would be ${vetoGood} correct, ${vetoBad} wrong; blocked-topic videos still shown ${missed}`);
  }
}

console.log('\n== unknown-topic regime: baseline without its lexicon entries for these topics (name only) ==');
{
  const { LEXICON } = await import('../../../../src/engine/lexicon.ts');
  // the baseline scorer cannot take a lexicon; a name-only baseline is its unknown-topic behaviour. Emulate via final.mjs switches is not possible, so re-score with phrases the lexicon cannot match is not possible either:
  // report instead the pipeline's own name-only variant against the baseline's published name-only numbers (topics track: card 95.7 acc, watch 96.5).
  for (const tier of ['card', 'watch']) { const s = memo(await makeScorerWith({}, { noKb: true, noLexicon: true })(ctx(tier))); const per = personas(s, resolve, PARAMS); console.log(`   pipeline name-only ${tier}: F1@3.5 ${p1(f1At(tasksOf(s), 3.5))} cvAll ${p1(cv(tasksOf(s)).cvAll)} acc ${p1(per.acc)} shown ${p1(per.shown)} hidden ${p1(per.hidden)} errs ${per.errs}`); }
}
