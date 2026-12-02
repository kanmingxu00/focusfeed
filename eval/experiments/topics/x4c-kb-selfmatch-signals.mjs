// Experiment 4c (no videos, no labels): leak-free comparison of matching signals, each with top-1 and top-3-within-0.05.
// For every signal the cut-off is swept; rows are aligned on "share of unknown topics that inherit a sibling" so that
// signals can be compared at equal risk.
import { E, centroid, dot, embedAll, mean } from '../../lib/embed.mjs';
import { loadKB } from '../../lib/run.mjs';

const kb = loadKB();
await embedAll(kb.flatMap((e) => [e.name, ...e.aliases, ...e.terms, ...e.examples]));
const entries = kb.map((e, id) => ({ id, e, labelVecs: [e.name, ...e.aliases].map(E), content: [...e.terms, ...e.examples].map(E) }));
for (const x of entries) { x.full = centroid([...x.labelVecs, ...x.content]); x.label = centroid(x.labelVecs); }
const queries = [];
for (const x of entries) { const n = x.e.aliases.length; if (n < 2) continue; for (const k of new Set([x.id % n, (x.id + 1) % n])) queries.push({ x, hide: 1 + k }); }

const aliasMax = (v, vecs) => { let b = -1; for (const l of vecs) b = Math.max(b, dot(v, l)); return b; };
const SIGNALS = {
  'alias max': (v, lab, full, labc) => aliasMax(v, lab),
  'label centroid': (v, lab, full, labc) => dot(v, labc),
  'entry centroid': (v, lab, full) => dot(v, full),
  'mean(alias max, entry centroid)': (v, lab, full) => 0.5 * aliasMax(v, lab) + 0.5 * dot(v, full),
  'mean(label centroid, entry centroid)': (v, lab, full, labc) => 0.5 * dot(v, labc) + 0.5 * dot(v, full),
};
const pct = (x) => `${(100 * x).toFixed(0)}%`.padStart(4);
for (const [name, f] of Object.entries(SIGNALS)) {
  const sims = queries.map((q) => {
    const v = q.x.labelVecs[q.hide];
    const lab = q.x.labelVecs.filter((_, i) => i !== q.hide);
    const right = f(v, lab, centroid([...lab, ...q.x.content]), centroid(lab));
    const others = entries.filter((x) => x !== q.x).map((x) => f(v, x.labelVecs, x.full, x.label)).sort((a, b) => b - a).slice(0, 4);
    return { right, others };
  });
  console.log(`\n${name}: top-1 accuracy ${pct(mean(sims.map((s) => (s.right > s.others[0] ? 1 : 0))))}`);
  const unknownBest = sims.map((s) => s.others[0]).sort((a, b) => a - b);
  for (const risk of [0.75, 0.5, 0.3, 0.15]) {
    const c = unknownBest[Math.floor((1 - risk) * (unknownBest.length - 1))];
    const out = [];
    for (const [K, delta] of [[1, 0], [3, 0.05]]) {
      let found = 0, wrong = 0;
      for (const s of sims) {
        const all = [{ s: s.right, right: true }, ...s.others.map((o) => ({ s: o, right: false }))].sort((a, b) => b.s - a.s);
        const sel = all.filter((a, i) => i < K && a.s >= c && a.s >= all[0].s - delta);
        if (sel.some((a) => a.right)) found++;
        wrong += sel.filter((a) => !a.right).length;
      }
      out.push(`top-${K}: right entry found ${pct(found / sims.length)}, wrong riders ${(wrong / sims.length).toFixed(2)}`);
    }
    console.log(`  sibling inherited by ${pct(risk)} of unknown topics (cut-off ${c.toFixed(2)}) → ${out.join(' | ')}`);
  }
}
