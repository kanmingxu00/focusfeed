import { describeResolved, perTopicTable, printRows, runVariant } from './lab.mjs';
const A = { nTerms: 12, template: 'ctx' };
for (const c of [0.65, 0.55]) {
  const rows = await runVariant(`entry centroid >=${c}, top-3 within .05`, { match: { signal: 'full', cutoff: c, topK: 3, delta: 0.05 }, anchors: A }, { tiers: ['card'] });
  printRows(rows);
  console.log(perTopicTable(rows[0]));
  console.log(describeResolved());
}
