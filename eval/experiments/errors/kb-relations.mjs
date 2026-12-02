// Exploration: can parent/child be told apart from sibling using only KB embeddings?
import { E, dot, embedAll, centroid, mean } from '../../lib/embed.mjs';
import { loadKB } from '../../lib/run.mjs';
const kb = loadKB();
await embedAll(kb.flatMap((k) => [k.name, ...k.aliases, ...k.terms, ...k.examples]));
const by = new Map(kb.map((k) => [k.name.toLowerCase(), k]));
const cen = (k) => centroid([k.name, ...k.aliases, ...k.terms, ...k.examples].map(E));
const nameC = (k) => centroid([k.name, ...k.aliases].map(E));
const body = (k) => [...k.terms, ...k.examples].map(E);
// how well T's name-side explains R's content, relative to how well it explains its own content
const cover = (T, R) => mean(body(R).map((v) => dot(v, nameC(T)))) / mean(body(T).map((v) => dot(v, nameC(T))));
const pairs = [
  ['programming', 'Python', 'child'], ['programming', 'Rust', 'child'], ['programming', 'learn to code', 'child'], ['programming', 'React', 'child'], ['programming', 'tech news', 'sib'], ['programming', 'programming drama', 'sib'], ['programming', 'system design', 'sib/child'],
  ['learn Chinese', 'learn Spanish', 'sib'], ['learn Chinese', 'learn Cantonese', 'sib'], ['learn Chinese', 'language learning', 'parent'], ['learn Spanish', 'learn Portuguese', 'sib'], ['learn Chinese', 'HSK', '?'],
  ['investing', 'cryptocurrency', 'sib'], ['investing', 'stock market', 'child'], ['investing', 'dividend investing', 'child'], ['personal finance', 'budgeting', 'child'], ['personal finance', 'cryptocurrency', 'sib'], ['personal finance', 'investing', 'child'], ['personal finance', 'retirement planning', 'child'],
  ['cryptocurrency', 'Bitcoin', 'child'], ['cryptocurrency', 'investing', 'sib'], ['cryptocurrency', 'stock market', 'sib'], ['Bitcoin', 'cryptocurrency', 'parent'],
  ['cooking', 'mukbang', 'sib'], ['cooking', 'baking', 'child'], ['cooking', 'easy recipes', 'child'], ['cooking', 'eating challenges', 'sib'], ['mukbang', 'eating challenges', 'near'], ['mukbang', 'ASMR eating', 'near'], ['mukbang', 'cooking', 'sib'],
  ['basketball', 'NBA', 'child'], ['basketball', 'basketball training', 'child'], ['basketball', 'American football', 'sib'], ['guitar lessons', 'piano tutorials', 'sib'], ['guitar lessons', 'acoustic guitar', 'near'], ['piano', 'acoustic guitar', 'sib'], ['piano', 'classical music', 'parent'], ['piano', 'piano tutorials', 'sib?'],
  ['tech news', 'programming drama', 'near'], ['tech news', 'tech reviews', 'sib'], ['tech news', 'programming', 'sib'], ['system design', 'distributed systems', 'child'], ['system design', 'programming', 'parent'], ['system design', 'databases', 'child'],
];
for (const [a, b, rel] of pairs) {
  const A = by.get(a.toLowerCase()), B = by.get(b.toLowerCase());
  if (!A || !B) { console.log(`missing ${!A ? a : b}`); continue; }
  console.log(`${a.padEnd(18)} ${b.padEnd(20)} ${rel.padEnd(9)} cen ${dot(cen(A), cen(B)).toFixed(2)}  name ${dot(nameC(A), nameC(B)).toFixed(2)}  cover(T→R) ${cover(A, B).toFixed(2)}  cover(R→T) ${cover(B, A).toFixed(2)}`);
}
