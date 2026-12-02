import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { scoreTier, expected, withPhrasings, kindOf, p1 } from './common.mjs';
const tierArg = process.argv[2] ?? 'card';
const T = await scoreTier(makeBaselineScorer, tierArg);
const tau = T.scorer.tau;
console.log(`##### ${tierArg} tau=${tau.toFixed(2)}`);
const personas = withPhrasings(T.personas, T.topics).filter((p) => kindOf(p) === 'carve');
for (const p of personas) {
  console.log(`\n--- ${p.name} [${p.phrasing}] allow=${p.allowPhrases.join(' | ')}  block=${p.blockPhrases.join(' | ')}`);
  const rows = T.videos.map((v) => {
    const a = Math.max(...p.allowPhrases.map((x) => T.score(v, x))), b = Math.max(...p.blockPhrases.map((x) => T.score(v, x)));
    const blockLabel = p.block.some((k) => v.labels?.[k] === 'yes') ? 'B' : p.block.some((k) => v.labels?.[k] === 'borderline') ? 'b' : '-';
    const allowLabel = p.allow.some((k) => v.labels?.[k] === 'yes') ? 'A' : p.allow.some((k) => v.labels?.[k] === 'borderline') ? 'a' : '-';
    return { v, a, b, want: expected(v, p), lab: allowLabel + blockLabel };
  });
  // interesting rows: a >= tau - 1 and (b >= 0 or block label)
  const show = rows.filter((r) => (r.a >= tau - 0.8 && (r.b >= 0.5 || r.lab[1] !== '-')) ).sort((x, y) => y.b - x.b);
  for (const r of show) console.log(`  ${r.want.padEnd(10)} ${r.lab} a=${r.a.toFixed(2).padStart(6)} b=${r.b.toFixed(2).padStart(6)} a-b=${(r.a - r.b).toFixed(2).padStart(6)}  ${r.v.title.slice(0, 80)}  [${r.v.channel}]`);
}
