// The development corpus is ~80% videos that are positive for SOME development topic (siblings). A real feed is mostly
// unrelated videos. How often does each scorer show a video that is unrelated to every development topic (labels used
// for measuring only), and how often a sibling (positive for another dev topic)? Each scorer at its own global threshold.
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { argsFor, data, makeCsls, memo, tasksOf, summarize, f1 } from './vlib.mjs';

const keys = data.topics.map((t) => t.key);
const unrelated = data.videos.filter((v) => !keys.some((k) => v.labels?.[k]));
console.log(`videos: ${data.videos.length}; unrelated to every dev topic (no yes/borderline label): ${unrelated.length}`);
for (const tier of ['card', 'watch']) {
  const scorers = { baseline: memo(await makeBaselineScorer(argsFor(tier))), 'best.mjs': memo(await makeCsls()(argsFor(tier))), 'S2 ref-K3 ceiling': memo(await makeCsls({ background: 'ref', Kc: 3 })(argsFor(tier))), 'S2 ref-K10': memo(await makeCsls({ background: 'ref', Kc: 10 })(argsFor(tier))) };
  console.log(`\n== ${tier}`);
  for (const [name, sc] of Object.entries(scorers)) {
    const s = summarize(tasksOf(sc));
    let fpU = 0, nU = 0, fpS = 0, nS = 0, tp = 0, nP = 0;
    for (const t of data.topics) for (const p of t.phrasings) for (const v of data.videos) {
      const lab = v.labels?.[t.key] ?? 'no';
      if (lab === 'borderline') continue;
      const shown = sc(v, p) >= s.tau;
      if (lab === 'yes') { nP++; if (shown) tp++; }
      else if (unrelated.includes(v)) { nU++; if (shown) fpU++; }
      else { nS++; if (shown) fpS++; }
    }
    console.log(`  ${name.padEnd(20)} tau ${s.tau.toFixed(2)} split ${f1(s.splitF1)} | recall ${f1(tp / nP)} | shown: unrelated ${fpU}/${nU} (${(fpU / nU * 100).toFixed(2)}%)  siblings ${fpS}/${nS} (${(fpS / nS * 100).toFixed(2)}%)`);
  }
}
