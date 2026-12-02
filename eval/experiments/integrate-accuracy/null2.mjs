// Label-free: the term-branch penalty that puts topics WITH terms on the null tail of name-only topics.
import { LEXICON } from '../../../src/engine/lexicon.ts';
import { buildParts } from './core.mjs';
import { loadKB } from '../../lib/run.mjs';

const kb = loadKB();
let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = (xs, n) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
const kbTopics = pick(kb, 250).map((e) => e.name);
const lexTopics = LEXICON.map((e) => e.names[0]);
const titles = kb.flatMap((e) => e.examples.slice(0, 2).map((t) => ({ videoId: `kb:${e.name}:${t}`, title: t, channel: '', owner: e.name })));
const q = (xs, p) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))];
const QS = [0.95, 0.98, 0.99, 0.995, 0.998];
async function tails(phrases, structure) {
  const parts = await buildParts({ videos: titles, phrases, tier: 'card', channels: {}, kb }, structure);
  const all = [];
  for (const p of phrases) for (const v of titles) if (v.owner !== p) all.push(parts(v, p).card);
  all.sort((a, b) => a - b);
  return QS.map((p) => q(all, p));
}
console.log('quantile'.padEnd(40) + QS.map((p) => String(p).padStart(6)).join(' '));
const show = (name, xs, ref) => console.log(name.padEnd(40) + xs.map((x, i) => (ref ? x - ref[i] : x).toFixed(2).padStart(6)).join(' '));
const kn = await tails(kbTopics, { useLexicon: false, useKb: false }); show('kb topics name-only', kn);
for (const pen of [0, 0.02, 0.03, 0.04, 0.05, 0.06, 0.08]) show(`kb ctx terms, penalty ${pen} (minus name)`, await tails(kbTopics, { useLexicon: false, kbTermPenalty: pen }), kn);
const ln = await tails(lexTopics, { useLexicon: false, useKb: false }); show('lexicon topics name-only', ln);
for (const pen of [0, 0.02, 0.03, 0.04, 0.05, 0.06]) show(`lexicon terms, penalty ${pen} (minus name)`, await tails(lexTopics, { useKb: false, lexiconTermPenalty: pen }), ln);
