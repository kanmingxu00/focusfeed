// Label-free: how much do term anchors inflate a topic's scores on texts that are NOT about it?
// Topics = random knowledge-base entries (KB terms) and lexicon entries (lexicon terms); texts = knowledge-base example
// titles of OTHER entries. No evaluation videos, no labels.
import { LEXICON } from '../../../src/engine/lexicon.ts';
import { buildParts } from './core.mjs';
import { loadKB } from '../../lib/run.mjs';

const kb = loadKB();
let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = (xs, n) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
const kbTopics = pick(kb, 250).map((e) => e.name);
const lexTopics = LEXICON.map((e) => e.names[0]);
const titles = kb.flatMap((e) => e.examples.slice(0, 2).map((t) => ({ videoId: `kb:${e.name}:${t}`, title: t, channel: '', owner: e.name, domain: e.domain })));
const q = (xs, p) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))];
const QS = [0.9, 0.95, 0.98, 0.99, 0.995, 0.998, 0.999];
async function tails(name, phrases, structure, sameDomainExcluded) {
  const parts = await buildParts({ videos: titles, phrases, tier: 'card', channels: {}, kb }, structure);
  const domainOf = new Map(kb.map((e) => [e.name, e.domain]));
  const all = [];
  for (const p of phrases) for (const v of titles) {
    if (v.owner === p) continue;
    if (sameDomainExcluded && domainOf.get(p) && domainOf.get(p) === v.domain) continue;
    all.push(parts(v, p).card);
  }
  all.sort((a, b) => a - b);
  console.log(name.padEnd(46) + QS.map((p) => q(all, p).toFixed(2).padStart(6)).join(' '));
  return QS.map((p) => q(all, p));
}
console.log('quantile'.padEnd(46) + QS.map((p) => String(p).padStart(6)).join(' '));
for (const excl of [false, true]) {
  console.log(excl ? '-- same-domain titles excluded' : '-- all other entries\' titles');
  const a = await tails('kb topics, name only', kbTopics, { useLexicon: false, useKb: false }, excl);
  const b = await tails('kb topics, 12 ctx terms', kbTopics, { useLexicon: false }, excl);
  const b2 = await tails('kb topics, 12 plain terms', kbTopics, { useLexicon: false, ctxTerms: false }, excl);
  const b6 = await tails('kb topics, first 6 ctx terms', kbTopics, { useLexicon: false, maxTerms: 6 }, excl);
  const bp = await tails('kb topics, 12 ctx terms, penalty 0.03 (FINAL)', kbTopics, { useLexicon: false, kbTermPenalty: 0.03 }, excl);
  console.log('   shift FINAL − name'.padEnd(46) + bp.map((x, i) => (x - a[i]).toFixed(2).padStart(6)).join(' '));
  console.log('   shift ctx − name'.padEnd(46) + b.map((x, i) => (x - a[i]).toFixed(2).padStart(6)).join(' '));
  console.log('   shift plain − name'.padEnd(46) + b2.map((x, i) => (x - a[i]).toFixed(2).padStart(6)).join(' '));
  console.log('   shift 6 ctx − name'.padEnd(46) + b6.map((x, i) => (x - a[i]).toFixed(2).padStart(6)).join(' '));
  if (!excl) {
    const c = await tails('lexicon topics, name only', lexTopics, { useLexicon: false, useKb: false }, excl);
    const d = await tails('lexicon topics, lexicon terms', lexTopics, { useKb: false }, excl);
    console.log('   shift lexicon − name'.padEnd(46) + d.map((x, i) => (x - c[i]).toFixed(2).padStart(6)).join(' '));
  }
}
