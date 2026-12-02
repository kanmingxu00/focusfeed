// Step 4: per phrasing index, per persona half, constants perturbed, bootstrap over videos.
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { argsFor, data, makeCsls, memo, tasksOf, summarize, personaEval, line, paired, evaluateScorer, f1, meanOf, sdOf } from './vlib.mjs';

const what = process.argv[2] ?? 'all';
for (const tier of ['card', 'watch']) {
  console.log(`\n================ ${tier} ================`);
  const base = memo(await makeBaselineScorer(argsFor(tier)));
  const csls = memo(await makeCsls()(argsFor(tier)));
  const sb = summarize(tasksOf(base)), sc = summarize(tasksOf(csls));

  if (what === 'all' || what === 'phrasing') {
    console.log('-- per phrasing index (harness evaluateScorer; split = my 924-split average)');
    for (const i of [0, 1, 2]) {
      const hb = evaluateScorer(base, { videos: data.videos, topics: data.topics, phrasings: [i] });
      const hc = evaluateScorer(csls, { videos: data.videos, topics: data.topics, phrasings: [i] });
      const mb = summarize(tasksOf(base, { phrasings: [i] })), mc = summarize(tasksOf(csls, { phrasings: [i] }));
      const d = paired(mc, mb);
      const pb = personaEval(base, hb.tau, { phrasings: [i] }), pc = personaEval(csls, hc.tau, { phrasings: [i] });
      console.log(`  phrasing ${i}: baseline macro ${f1(hb.macroF1)} cv ${f1(hb.cvMacroF1)} split ${f1(mb.splitF1)} loto ${f1(mb.loto)} gap ${f1(hb.oracleMacroF1 - hb.macroF1)} pers ${f1(pb.acc)} | CSLS macro ${f1(hc.macroF1)} cv ${f1(hc.cvMacroF1)} split ${f1(mc.splitF1)} loto ${f1(mc.loto)} gap ${f1(hc.oracleMacroF1 - hc.macroF1)} pers ${f1(pc.acc)} | Δsplit ${(d.diff * 100).toFixed(1)} win ${(d.win * 100).toFixed(0)}% tau ${hc.tau.toFixed(2)}`);
    }
    console.log('-- per persona half (tested half; params tuned on the other half)');
    const pb = personaEval(base, sb.tau), pc = personaEval(csls, sc.tau);
    for (const h of ['A', 'B']) console.log(`  half ${h}: baseline acc ${f1(pb[h].accuracy)} shown ${f1(pb[h].wronglyShown)} hidden ${f1(pb[h].wronglyHidden)} | CSLS acc ${f1(pc[h].accuracy)} shown ${f1(pc[h].wronglyShown)} hidden ${f1(pc[h].wronglyHidden)}`);
    // threshold transfer: tune tau on topics of persona half A, apply to half B topics, and vice versa
    console.log('-- per-topic F1 at own global tau / LOTO');
    for (const k of Object.keys(sb.perTopicAtTau)) console.log(`    ${k.padEnd(18)} base ${f1(sb.perTopicAtTau[k])} loto ${f1(sb.lotoPer[k])} | CSLS ${f1(sc.perTopicAtTau[k])} loto ${f1(sc.lotoPer[k])}`);
  }

  if (what === 'all' || what === 'perturb') {
    console.log('-- constants perturbed (paired vs baseline over 924 splits)');
    console.log(line('baseline', sb));
    console.log(line('CSLS default K=10 W=.5 hint=.6', sc, sb));
    const variants = [
      ['K=5', { K: 5 }], ['K=7', { K: 7 }], ['K=15', { K: 15 }], ['K=20', { K: 20 }],
      ['W=0.25', { W: 0.25 }], ['W=0.375', { W: 0.375 }], ['W=0.625', { W: 0.625 }], ['W=0.75', { W: 0.75 }],
      ['Wc=0 (crowd only)', { Wc: 0 }], ['Wv=0 (ceiling only)', { Wv: 0 }],
      ['Wc=0.25 Wv=0.5', { Wc: 0.25 }], ['Wc=0.75 Wv=0.5', { Wc: 0.75 }], ['Wc=0.5 Wv=0.25', { Wv: 0.25 }], ['Wc=0.5 Wv=0.75', { Wv: 0.75 }],
      ['hint=0.3', { hint: 0.3 }], ['hint=0.45', { hint: 0.45 }], ['hint=0.75', { hint: 0.75 }], ['hint=0.9', { hint: 0.9 }], ['hint=0 (name only)', { hint: 0 }],
    ];
    for (const [name, o] of variants) { const s = summarize(tasksOf(memo(await makeCsls(o)(argsFor(tier))))); console.log(line(name, s, sb)); }
  }

  if (what === 'all' || what === 'boot') {
    console.log('-- bootstrap over videos (300 resamples): Δ splitF1 and Δ macroF1, CSLS − baseline');
    let seed = 12345; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const dSplit = [], dMacro = [], dLoto = [];
    for (let b = 0; b < 300; b++) {
      const idx = Array.from({ length: data.videos.length }, () => Math.floor(rnd() * data.videos.length));
      const xb = summarize(tasksOf(base, { videoIdx: idx })), xc = summarize(tasksOf(csls, { videoIdx: idx }));
      dSplit.push(xc.splitF1 - xb.splitF1); dMacro.push(xc.macroF1 - xb.macroF1); dLoto.push(xc.loto - xb.loto);
    }
    const q = (xs, p) => [...xs].sort((a, b) => a - b)[Math.floor(p * (xs.length - 1))];
    const rep = (n, xs) => console.log(`  ${n}: mean ${(meanOf(xs) * 100).toFixed(1)} sd ${(sdOf(xs) * 100).toFixed(1)}  90% interval [${(q(xs, 0.05) * 100).toFixed(1)}, ${(q(xs, 0.95) * 100).toFixed(1)}]  P(Δ>0) ${(xs.filter((x) => x > 0).length / xs.length * 100).toFixed(0)}%`);
    rep('Δ splitF1', dSplit); rep('Δ macroF1', dMacro); rep('Δ LOTO   ', dLoto);
  }
}
