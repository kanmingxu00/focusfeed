/**
 * Step 5: the pipeline at its fixed constants against today's shipping scorer.
 *
 * The baseline has no fixed threshold on this scale, so it is given two: its own best global threshold on the
 * development labels (favours the baseline) and thresholds chosen on the other half of the topics (cvAll).
 * Baseline persona decisions use the harness rule at that threshold (tauBlock = tau, margin 0.5 = shipping rule).
 */
import { makeBaselineScorer, resolve as shippingResolve } from '../../../lib/baseline.mjs';
import { averagePrecision, prf } from '../../../lib/metrics.mjs';
import { expected } from '../../../lib/personas.mjs';
import { loadKB, loadSplit } from '../../../lib/run.mjs';
import { PARAMS, makeScorer, resolve } from '../final.mjs';
import { allPhrases, bestTauOf, cvAll, f, f1At, mean, personasAt, sg, tasksOf, withPhrasings } from './vlib.mjs';

const data = loadSplit('dev');
const kb = loadKB();
const phrases = allPhrases(data.topics);
const build = (make, tier) => make({ videos: data.videos, phrases, tier, channels: data.channels, kb });

const sys = {};
for (const tier of ['card', 'watch']) {
  const score = await build(makeBaselineScorer, tier);
  const tasks = tasksOf(score, data); const best = bestTauOf(tasks, 0, 6, 0.01);
  sys[`baseline ${tier}`] = { score, tasks, tau: best.tau, rule: (s, p) => shippingResolve(s, { tau: p.tau, tauBlock: p.tau, margin: 0.5 }) };
}
for (const tier of ['card', 'card+channel', 'watch', 'watch+transcript']) {
  const score = await build(makeScorer, tier);
  sys[`final ${tier}`] = { score, tasks: tasksOf(score, data), tau: PARAMS.tau, rule: resolve };
}
for (const s of Object.values(sys)) s.personas = personasAt(s.score, data, s.rule, s.tau);

console.log('=== overall (baseline at its own best development threshold; final at the fixed 3.5) ===');
for (const [name, s] of Object.entries(sys)) {
  const counts = s.tasks.map((t) => prf(t.scores, t.labels, s.tau));
  console.log(`${name.padEnd(24)} tau ${s.tau.toFixed(2)}  mAP ${f(mean(s.tasks.map((t) => averagePrecision(t.scores, t.labels))))}  F1@tau ${f(f1At(s.tasks, s.tau))}  cvAll ${f(cvAll(s.tasks, 0, 8, 0.05))}  topic errors: false positives ${counts.reduce((a, c) => a + c.fp, 0)}, misses ${counts.reduce((a, c) => a + c.fn, 0)}  | persona ${f(s.personas.accuracy)} / shown ${f(s.personas.wronglyShown)} / hidden ${f(s.personas.wronglyHidden)}`);
}

const pairs = [['baseline card', 'final card'], ['baseline card', 'final card+channel'], ['baseline watch', 'final watch'], ['baseline watch', 'final watch+transcript']];
for (const [a, b] of pairs) {
  const A = sys[a], B = sys[b];
  console.log(`\n=== ${a}  →  ${b} ===`);
  console.log('topic                 F1 (mean of 3 phrasings)      by phrasing index (final − baseline)   false positives   misses');
  const keys = [...new Set(A.tasks.map((t) => t.topic))];
  const deltas = [];
  for (const k of keys) {
    const ta = A.tasks.filter((t) => t.topic === k), tb = B.tasks.filter((t) => t.topic === k);
    const ca = ta.map((t) => prf(t.scores, t.labels, A.tau)), cb = tb.map((t) => prf(t.scores, t.labels, B.tau));
    const d = mean(cb.map((c) => c.f1)) - mean(ca.map((c) => c.f1)); deltas.push(d);
    console.log(`${k.padEnd(20)} ${f(mean(ca.map((c) => c.f1)))} → ${f(mean(cb.map((c) => c.f1)))} (${sg(d)})   ${cb.map((c, i) => sg(c.f1 - ca[i].f1, 6)).join(' ')}        ${String(ca.reduce((x, c) => x + c.fp, 0)).padStart(3)} → ${String(cb.reduce((x, c) => x + c.fp, 0)).padStart(3)}      ${String(ca.reduce((x, c) => x + c.fn, 0)).padStart(3)} → ${String(cb.reduce((x, c) => x + c.fn, 0)).padStart(3)}`);
  }
  console.log(`topics better / equal / worse: ${deltas.filter((d) => d > 0.005).length} / ${deltas.filter((d) => Math.abs(d) <= 0.005).length} / ${deltas.filter((d) => d < -0.005).length};  mean ${sg(mean(deltas))};  by phrasing index ${[0, 1, 2].map((i) => sg(f1At(B.tasks.filter((t) => t.index === i), B.tau) - f1At(A.tasks.filter((t) => t.index === i), A.tau))).join(' ')}`);
  // topic bootstrap of the macro-F1 difference
  let seed = 12345; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const boots = []; for (let i = 0; i < 4000; i++) boots.push(mean(keys.map(() => deltas[Math.floor(rnd() * keys.length)])));
  boots.sort((x, y) => x - y);
  console.log(`topic bootstrap of the F1 difference: ${sg(mean(deltas))} [${sg(boots[Math.floor(0.05 * boots.length)])}, ${sg(boots[Math.floor(0.95 * boots.length)])}], above zero in ${f(boots.filter((x) => x > 0).length / boots.length)}%`);
  // worst phrasings
  const rows = A.tasks.map((t, i) => ({ phrase: t.phrase, a: prf(t.scores, t.labels, A.tau).f1, b: prf(B.tasks[i].scores, B.tasks[i].labels, B.tau).f1 })).sort((x, y) => (x.b - x.a) - (y.b - y.a));
  console.log(`largest losses: ${rows.slice(0, 5).map((r) => `${r.phrase} ${f(r.a, 0)}→${f(r.b, 0)}`).join('; ')}`);
  console.log(`largest gains:  ${rows.slice(-5).reverse().map((r) => `${r.phrase} ${f(r.a, 0)}→${f(r.b, 0)}`).join('; ')}`);
  console.log(`final phrasings with F1 below 60: ${rows.filter((r) => r.b < 0.6).map((r) => `${r.phrase} ${f(r.b, 0)}`).join('; ') || 'none'}`);

  console.log('persona (mean of 3 phrasings)   accuracy                wrongly shown (count)   wrongly hidden (count)');
  const names = [...new Set(A.personas.perPersona.map((r) => r.persona))];
  let better = 0, worse = 0; const total = { as: 0, bs: 0, ah: 0, bh: 0 };
  for (const n of names) {
    const ra = A.personas.perPersona.filter((r) => r.persona === n), rb = B.personas.perPersona.filter((r) => r.persona === n);
    const acc = (rs) => mean(rs.map((r) => r.accuracy)); const cnt = (rs, kind) => rs.reduce((x, r) => x + r.errors.filter((e) => e.kind === kind).length, 0);
    const d = acc(rb) - acc(ra); if (d > 0.0005) better++; else if (d < -0.0005) worse++;
    total.as += cnt(ra, 'wrongly shown'); total.bs += cnt(rb, 'wrongly shown'); total.ah += cnt(ra, 'wrongly hidden'); total.bh += cnt(rb, 'wrongly hidden');
    console.log(`${n.padEnd(24)} ${ra[0].half}  ${f(acc(ra))} → ${f(acc(rb))} (${sg(d)})     ${String(cnt(ra, 'wrongly shown')).padStart(3)} → ${String(cnt(rb, 'wrongly shown')).padStart(3)}            ${String(cnt(ra, 'wrongly hidden')).padStart(3)} → ${String(cnt(rb, 'wrongly hidden')).padStart(3)}`);
  }
  console.log(`personas better / worse: ${better} / ${worse} of ${names.length};  wrongly shown ${total.as} → ${total.bs};  wrongly hidden ${total.ah} → ${total.bh}  (decisions over 48 persona variants)`);
  for (const h of ['A', 'B']) console.log(`  half ${h}: accuracy ${f(mean(A.personas.perPersona.filter((r) => r.half === h).map((r) => r.accuracy)))} → ${f(mean(B.personas.perPersona.filter((r) => r.half === h).map((r) => r.accuracy)))}`);
  for (const i of [0, 1, 2]) console.log(`  phrasing ${i}: accuracy ${f(mean(A.personas.perPersona.filter((r) => r.phrasing === i).map((r) => r.accuracy)))} → ${f(mean(B.personas.perPersona.filter((r) => r.phrasing === i).map((r) => r.accuracy)))}`);
}

// what kind of video is wrongly shown by the final pipeline: a positive of a sibling development topic, or unrelated?
console.log('\n=== what the final pipeline still gets wrong (persona decisions, fixed tau) ===');
for (const name of ['final card+channel', 'final watch+transcript']) {
  const s = sys[name]; const variants = withPhrasings(data.personas, data.topics);
  let sibling = 0, unrelated = 0, blockedMissed = 0, hiddenByBlock = 0, hiddenLow = 0;
  for (const persona of variants) for (const v of data.videos) {
    const want = expected(v, persona); if (want === 'borderline') continue;
    const allow = persona.allowPhrases.map((p) => s.score(v, p)), block = persona.blockPhrases.map((p) => s.score(v, p));
    const shown = resolve({ allow, block }, { tau: s.tau });
    if (shown && want === 'hide') {
      if (persona.block.some((k) => v.labels?.[k] === 'yes')) blockedMissed++;
      else if (Object.values(v.labels ?? {}).some((l) => l === 'yes')) sibling++; else unrelated++;
    }
    if (!shown && want === 'show') { if (allow.length && Math.max(...allow) >= s.tau) hiddenByBlock++; else hiddenLow++; }
  }
  console.log(`${name}: wrongly shown ${sibling + unrelated + blockedMissed} = ${blockedMissed} block-topic videos not caught + ${sibling} videos of another development topic + ${unrelated} videos of no development topic;  wrongly hidden ${hiddenByBlock + hiddenLow} = ${hiddenLow} below the threshold + ${hiddenByBlock} wrongly vetoed by the block list`);
}
