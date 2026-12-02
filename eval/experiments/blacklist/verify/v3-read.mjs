// V3: (a) cross-fitted tau (threshold picked on the OTHER persona half's topics, so nothing is fitted on the tested topics),
// (b) individual decisions to read by hand, (c) close-call flag statistics.
// node eval/experiments/blacklist/verify/v3-read.mjs
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { isCloseCall, decide } from '../best.mjs';
import { RULES, CARVE, scoreTier, run, rows, fmt, evaluateScorer } from './vlib.mjs';

for (const tier of ['card', 'watch']) {
  const T = await scoreTier(makeBaselineScorer, tier);
  const tau0 = T.tau0;
  const carve = T.personas.filter((p) => CARVE.includes(p.name));
  console.log(`\n################ ${tier} tau0=${tau0.toFixed(3)}`);

  // (a) cross-fitted tau
  const topicsOf = (h) => { const keys = new Set(T.personas.filter((p) => p.half === h).flatMap((p) => [...p.allow, ...p.block])); return T.topics.filter((t) => keys.has(t.key)); };
  const tauOf = { A: evaluateScorer(T.score, { videos: T.videos, topics: topicsOf('A') }).tau, B: evaluateScorer(T.score, { videos: T.videos, topics: topicsOf('B') }).tau };
  console.log(`(a) topic-level tau fitted on half-A topics ${tauOf.A.toFixed(2)}, on half-B topics ${tauOf.B.toFixed(2)}; each half is tested with the OTHER half's tau. acc / shown! / hidden!  [all personas] | [carve-outs]`);
  for (const [name, rule, params] of [['none', RULES.none, {}], ['veto', RULES.veto, {}], ['ship m=0.5', RULES.ship, { margin: 0.5 }], ['diff m=0', RULES.diff, { margin: 0 }], ['diff m=0.25', RULES.diff, { margin: 0.25 }], ['diff m=0.5', RULES.diff, { margin: 0.5 }]]) {
    const agg = (ps) => { const rs = ['A', 'B'].map((h) => run(T, rule, { tau: tauOf[h === 'A' ? 'B' : 'A'], ...params }, ps.filter((p) => p.half === h))); return { accuracy: (rs[0].accuracy + rs[1].accuracy) / 2, wronglyShown: (rs[0].wronglyShown + rs[1].wronglyShown) / 2, wronglyHidden: (rs[0].wronglyHidden + rs[1].wronglyHidden) / 2 }; };
    console.log(`   ${name.padEnd(13)} ${fmt(agg(T.personas))} | ${fmt(agg(carve))}`);
  }

  // (b) decisions to read
  const R = rows(T, carve).filter((r) => r.a >= tau0);
  const uniq = (xs) => { const seen = new Set(); return xs.filter((r) => { const k = r.videoId; if (seen.has(k)) return false; seen.add(k); return true; }); };
  const show = (r) => `a=${r.a.toFixed(2)} (${r.allowPhrase}) b=${r.b.toFixed(2)} (${r.blockPhrase}) want=${r.want} labels=${JSON.stringify(r.labels)} "${r.title.slice(0, 70)}" [${r.channel}]`;
  const rec = (r) => r.b >= r.a - 0.25;
  console.log('(b1) false vetoes of the recommended rule (unique videos):');
  for (const r of uniq(R.filter((r) => r.want === 'show' && rec(r)))) console.log('     ' + show(r));
  console.log('(b2) useful vetoes of the recommended rule (unique videos):');
  for (const r of uniq(R.filter((r) => r.want === 'hide' && rec(r)))) console.log('     ' + show(r));
  console.log('(b3) false vetoes that only the absolute veto makes (unique videos):');
  for (const r of uniq(R.filter((r) => r.want === 'show' && r.b >= tau0 && !rec(r)))) console.log('     ' + show(r));
  console.log('(b4) should-hide videos still shown by the recommended rule, highest block score first (unique videos, top 8):');
  for (const r of uniq(R.filter((r) => r.want === 'hide' && !rec(r)).sort((x, y) => y.b - x.b)).slice(0, 8)) console.log('     ' + show(r));

  // decide() reason sanity on three synthetic inputs
  if (tier === 'card') console.log('(b5) decide() sanity:', JSON.stringify([decide({ allow: [3, 5], block: [4.9] }, { tau: 2.67 }), decide({ allow: [3, 5], block: [1] }, { tau: 2.67 }), decide({ allow: [], block: [3] }, { tau: 2.67 }), decide({ allow: [2], block: [3] }, { tau: 2.67 }), decide({ allow: [2], block: [] }, { tau: 2.67 })]));

  // (c) close-call flag
  const flagged = R.filter((r) => isCloseCall({ allow: [r.a], block: [r.b] }, { tau: tau0 }));
  const wrong = (xs) => xs.filter((r) => rec(r) !== (r.want === 'hide')).length;
  const rest = R.filter((r) => !flagged.includes(r));
  console.log(`(c) close-call flag: ${flagged.length} of ${R.length} passing decisions (${(100 * flagged.length / R.length).toFixed(1)}%), wrong ${wrong(flagged)} (${(100 * wrong(flagged) / Math.max(1, flagged.length)).toFixed(0)}%); not flagged: wrong ${wrong(rest)} of ${rest.length} (${(100 * wrong(rest) / rest.length).toFixed(0)}%)`);
  for (const band of [0.25, 0.375, 0.75]) { const f = R.filter((r) => Math.abs(r.a - r.b - 0.25) < band); console.log(`     band ${band}: flagged ${f.length} (${(100 * f.length / R.length).toFixed(1)}%), wrong ${wrong(f)} (${(100 * wrong(f) / Math.max(1, f.length)).toFixed(0)}%)`); }
}
