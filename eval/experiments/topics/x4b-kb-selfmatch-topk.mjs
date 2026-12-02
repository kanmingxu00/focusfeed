// Experiment 4b (no videos, no labels): the whole-entry centroid matcher with the top-K-within-delta rule.
// Query = one alias of an entry; the alias is hidden from that entry (its centroid is recomputed without it).
//   known   : is the right entry among the selected ones? how many wrong entries ride along?
//   unknown : the right entry is removed entirely; how many (sibling) entries get selected?
import { E, centroid, dot, embedAll, mean, stddev } from '../../lib/embed.mjs';
import { loadKB } from '../../lib/run.mjs';

const kb = loadKB();
await embedAll(kb.flatMap((e) => [e.name, ...e.aliases, ...e.terms, ...e.examples]));
const entries = kb.map((e, id) => ({ id, e, labels: [e.name, ...e.aliases], full: centroid([e.name, ...e.aliases, ...e.terms, ...e.examples].map(E)) }));
const queries = [];
for (const x of entries) {
  const n = x.e.aliases.length;
  if (n < 2) continue;
  for (const k of new Set([x.id % n, (x.id + 1) % n])) queries.push({ x, alias: x.e.aliases[k] });
}
const sims = queries.map((q) => {
  const v = E(q.alias);
  const own = centroid([q.x.e.name, ...q.x.e.aliases.filter((a) => a !== q.alias), ...q.x.e.terms, ...q.x.e.examples].map(E));
  const others = entries.filter((x) => x !== q.x).map((x) => dot(v, x.full)).sort((a, b) => b - a);
  return { right: dot(v, own), others, mu: mean(others), sd: stddev(others) };
});
const pct = (x) => `${(100 * x).toFixed(0)}%`.padStart(4);
console.log(`${queries.length} alias queries. Whole-entry centroid, leak-free.`);
console.log(`top-1 accuracy: ${pct(mean(sims.map((s) => (s.right > s.others[0] ? 1 : 0))))}`);
for (const [label, K, delta] of [['top-1', 1, 0], ['top-3 within 0.05', 3, 0.05], ['top-3 within 0.10', 3, 0.1]]) {
  console.log(`\n${label}\n cut-off | known: right entry selected | wrong entries riding along (avg) | unknown: any entry selected | entries selected (avg)`);
  for (const c of [0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75]) {
    let found = 0, wrong = 0, anyUnknown = 0, nUnknown = 0;
    for (const s of sims) {
      const all = [{ s: s.right, right: true }, ...s.others.slice(0, 4).map((o) => ({ s: o, right: false }))].sort((a, b) => b.s - a.s);
      const sel = all.filter((a, i) => i < K && a.s >= c && a.s >= all[0].s - delta);
      if (sel.some((a) => a.right)) found++;
      wrong += sel.filter((a) => !a.right).length;
      const selU = s.others.filter((o, i) => i < K && o >= c && o >= s.others[0] - delta);
      if (selU.length) anyUnknown++;
      nUnknown += selU.length;
    }
    console.log(`  ${c.toFixed(2)}   | ${pct(found / sims.length)}                        | ${(wrong / sims.length).toFixed(2)}                             | ${pct(anyUnknown / sims.length)}                        | ${(nUnknown / sims.length).toFixed(2)}`);
  }
}
// Does a per-phrase standardised similarity separate better than the raw one? (AUC of "right entry" vs "best other entry when unknown")
const auc = (pos, neg) => { let w = 0; for (const p of pos) for (const n of neg) w += p > n ? 1 : p === n ? 0.5 : 0; return w / (pos.length * neg.length); };
const sub = sims.filter((_, i) => i % 3 === 0);
console.log(`\nseparating "right entry" from "best sibling when unknown": AUC raw ${auc(sub.map((s) => s.right), sub.map((s) => s.others[0])).toFixed(3)}, per-phrase z-score ${auc(sub.map((s) => (s.right - s.mu) / s.sd), sub.map((s) => (s.others[0] - s.mu) / s.sd)).toFixed(3)}, gap to runner-up ${auc(sub.map((s) => s.right - s.others[0]), sub.map((s) => s.others[0] - s.others[1])).toFixed(3)}`);
