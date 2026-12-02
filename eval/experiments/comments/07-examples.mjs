// Step 7: what exactly does the recommended rule change at a fixed threshold? Real titles, with the comment
// that caused it, then totals per topic and per threshold.
// Run: node eval/experiments/comments/07-examples.mjs [tau=3.0]
import { makeScorer, needsComments } from './best.mjs';
import { data } from './evalkit.mjs';

const tau = Number(process.argv[2] ?? 3.0);
const { videos, topics, channels } = data;
const phrases = [...new Set(topics.flatMap((t) => t.phrasings))];
const score = await makeScorer({ videos, phrases, tier: 'watch+comments', channels });

function changes(tau, print) {
  const perTopic = new Map(), pairs = { fix: new Set(), brk: new Set() };
  let fetched = 0, total = 0;
  for (const t of topics) for (const p of t.phrasings) for (const v of videos) {
    const l = v.labels?.[t.key] ?? 'no';
    const e = score.explain(v, p);
    total++; if (needsComments(e.watch, tau)) fetched++;
    if (e.watch >= tau || e.score < tau) continue;
    const row = perTopic.get(t.key) ?? { fix: 0, brk: 0, bord: 0 };
    if (l === 'yes') { row.fix++; pairs.fix.add(v.videoId + t.key); } else if (l === 'no') { row.brk++; pairs.brk.add(v.videoId + t.key); } else row.bord++;
    perTopic.set(t.key, row);
    if (print) console.log(`${l === 'yes' ? 'FIX       ' : l === 'no' ? 'BREAK     ' : 'borderline'} [${p}] watch ${e.watch.toFixed(2)}, comments ${e.comments.toFixed(2)} :: "${v.title.slice(0, 78)}" — ${v.channel}\n             via "${e.via.slice(0, 110)}"  (labelled ${Object.keys(v.labels ?? {}).join(', ') || 'none'})`);
  }
  return { perTopic, pairs, fetched, total };
}
const r = changes(tau, true);
console.log(`\nτ = ${tau}: decisions over 3 phrasings per topic (fixed / broken / borderline)`);
for (const [k, x] of r.perTopic) console.log(`  ${k.padEnd(20)} ${x.fix} / ${x.brk} / ${x.bord}`);
console.log('\nthreshold   fixed  broken  (distinct video × topic)   close calls that would fetch comments');
for (const t of [1.5, 2.0, 2.5, 3.0, 3.5]) {
  const x = changes(t, false);
  const fix = [...x.perTopic.values()].reduce((a, y) => a + y.fix, 0), brk = [...x.perTopic.values()].reduce((a, y) => a + y.brk, 0);
  console.log(`  τ=${t.toFixed(1)}     ${String(fix).padStart(3)}    ${String(brk).padStart(3)}     (${x.pairs.fix.size} / ${x.pairs.brk.size})                 ${(100 * x.fetched / x.total).toFixed(1)}% of video × topic decisions`);
}
