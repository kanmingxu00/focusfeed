// Unknown topics: a knowledge base and a lexicon with every entry removed that any phrasing of the given topics matches.
// The lookups are passed in so that the removal uses exactly the matching rules of the scorer under test.
import { LEXICON } from '../../../src/engine/lexicon.ts';
import { embedAll } from '../../lib/embed.mjs';

const cache = new Map();
/**
 * topics: [{ key, phrasings }] to make unknown.
 * lookups: { lexicon(phrase, lexicon) → entry | null, kb(phrase, kb) → entry | null }
 * Returns { kb, lexicon, removed: { kb: string[], lexicon: string[] } }.
 */
export async function withoutTopics(kb, topics, lookups) {
  const key = topics.map((t) => t.key).sort().join(',');
  if (cache.has(key)) return cache.get(key);
  const phrases = topics.flatMap((t) => t.phrasings);
  await embedAll([...phrases, ...LEXICON.flatMap((e) => e.names)]);
  let curKb = kb, curLex = [...LEXICON];
  const removed = { kb: [], lexicon: [] };
  for (;;) { // repeat: removing one entry can expose another that matches (a second entry with the same alias, a near lexicon name)
    const kbHits = new Set(), lexHits = new Set();
    for (const p of phrases) {
      const l = lookups.lexicon(p, curLex); if (l) lexHits.add(l);
      const k = lookups.kb(p, curKb); if (k) kbHits.add(k);
    }
    if (!kbHits.size && !lexHits.size) break;
    removed.kb.push(...[...kbHits].map((e) => e.name)); removed.lexicon.push(...[...lexHits].map((e) => e.names[0]));
    curKb = curKb.filter((e) => !kbHits.has(e)); curLex = curLex.filter((e) => !lexHits.has(e));
  }
  const out = { kb: curKb, lexicon: curLex, removed };
  cache.set(key, out);
  return out;
}
