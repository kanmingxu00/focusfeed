// Experiment 4 (no videos, no labels): how reliably does each matching signal find the right entry, and where should
// the cut-off sit? Self-supervised on the knowledge base:
//   known topic   : query = one alias of an entry, that alias hidden from the entry. Right answer = that entry.
//   unknown topic : query = the same alias, the whole entry removed. Any match is a sibling/parent (a false match).
import { E, centroid, dot, embedAll } from '../../lib/embed.mjs';
import { loadKB } from '../../lib/run.mjs';
import { norm } from './lab.mjs';

const kb = loadKB();
await embedAll(kb.flatMap((e) => [e.name, ...e.aliases, ...e.terms, ...e.examples]));
const entries = kb.map((e, id) => ({ id, name: e.name, labels: [e.name, ...e.aliases], labelVecs: [e.name, ...e.aliases].map(E), termC: centroid(e.terms.map(E)), fullC: centroid([e.name, ...e.aliases, ...e.terms, ...e.examples].map(E)) }));
for (const e of entries) e.labelC = centroid(e.labelVecs);

const queries = [];
for (const e of entries) {
  const n = e.labels.length - 1; // aliases
  if (n < 2) continue; // need at least one alias left after hiding one
  for (const k of new Set([e.id % n, (e.id + 1) % n])) queries.push({ entry: e, hide: 1 + k });
}
const SIGNALS = {
  'alias max': (v, e, hide) => { let b = -1; e.labelVecs.forEach((l, i) => { if (i !== hide) b = Math.max(b, dot(v, l)); }); return b; },
  'label centroid': (v, e, hide) => dot(v, hide === null ? e.labelC : centroid(e.labelVecs.filter((_, i) => i !== hide))),
  'name only': (v, e) => dot(v, e.labelVecs[0]),
  'terms centroid': (v, e) => dot(v, e.termC),
  'whole-entry centroid': (v, e) => dot(v, e.fullC),
};
SIGNALS['mix (alias max + label centroid)/2'] = (v, e, hide) => 0.5 * SIGNALS['alias max'](v, e, hide) + 0.5 * SIGNALS['label centroid'](v, e, hide);
SIGNALS['(alias max + terms centroid)/2'] = (v, e, hide) => 0.5 * SIGNALS['alias max'](v, e, hide) + 0.5 * SIGNALS['terms centroid'](v, e, hide);

console.log(`${queries.length} alias queries over ${entries.length} entries`);
for (const [name, f] of Object.entries(SIGNALS)) {
  const known = [], unknown = [];
  for (const q of queries) {
    const v = q.entry.labelVecs[q.hide];
    let best = { s: -1, id: -1 }, bestOther = -1;
    for (const e of entries) {
      const s = f(v, e, e === q.entry ? q.hide : null);
      if (s > best.s) best = { s, id: e.id };
      if (e !== q.entry && s > bestOther) bestOther = s;
    }
    known.push({ sim: best.s, right: best.id === q.entry.id });
    unknown.push(bestOther);
  }
  const top1 = known.filter((k) => k.right).length / known.length;
  const q = (xs, p) => [...xs].sort((a, b) => a - b)[Math.floor(p * (xs.length - 1))];
  console.log(`\n${name}: top-1 accuracy ${(100 * top1).toFixed(1)}%   right-match sim quartiles ${[0.1, 0.25, 0.5, 0.75].map((p) => q(known.filter((k) => k.right).map((k) => k.sim), p).toFixed(2)).join('/')}   unknown-topic best sim quartiles (25/50/75/90) ${[0.25, 0.5, 0.75, 0.9].map((p) => q(unknown, p).toFixed(2)).join('/')}`);
  const lo = q(unknown, 0.05), hi = q(known.map((k) => k.sim), 0.95);
  const rows = [];
  for (let i = 0; i <= 8; i++) {
    const c = lo + ((hi - lo) * i) / 8;
    const found = known.filter((k) => k.right && k.sim >= c).length / known.length;
    const wrong = known.filter((k) => !k.right && k.sim >= c).length / known.length;
    const falseUnknown = unknown.filter((s) => s >= c).length / unknown.length;
    rows.push(`c=${c.toFixed(2)} found ${(100 * found).toFixed(0)}% wrong ${(100 * wrong).toFixed(0)}% sibling-when-unknown ${(100 * falseUnknown).toFixed(0)}%`);
  }
  console.log('  ' + rows.join('\n  '));
}
