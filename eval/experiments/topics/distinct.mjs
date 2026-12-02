/**
 * Offline term distinctiveness, computed from the knowledge base alone (so it can be shipped as a term ORDER):
 *   own(t)    = mean cosine between term t and the example titles of its own entry
 *   other(t)  = the same mean for every other entry; take the most confusable one (the maximum)
 *   margin(t) = own(t) − other(t)
 * A term with a small or negative margin describes a neighbouring topic as well as its own ("listening practice").
 */
import { E, dot, embedAll } from '../../lib/embed.mjs';

const cache = new WeakMap();
function exampleVectors(index) {
  if (!cache.has(index)) cache.set(index, index.entries.map((e) => e.examples.map((x) => E(x))));
  return cache.get(index);
}
export async function prepareDistinctiveness(kb) { await embedAll(kb.flatMap((e) => [...e.terms, ...e.examples, ...e.terms.map((t) => `${e.name}: ${t}`)])); }

/** Returns the entry's terms with their margins, most distinctive first. `form(term)` gives the text to embed. */
export function rankedTerms(entry, index, form = (t) => t) {
  const ex = exampleVectors(index);
  const meanSim = (v, vecs) => { let s = 0; for (const x of vecs) s += dot(v, x); return vecs.length ? s / vecs.length : 0; };
  return entry.terms.map((term) => {
    const v = E(form(term));
    const own = meanSim(v, ex[entry.id]);
    let other = -1, rival = null;
    index.entries.forEach((y, j) => { if (y.id === entry.id) return; const m = meanSim(v, ex[j]); if (m > other) { other = m; rival = y.name; } });
    return { term, own, other, rival, margin: own - other };
  }).sort((a, b) => b.margin - a.margin);
}
