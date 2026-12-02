// Which baseline errors does errors/best.mjs fix, by cause group, and what does it break?
// Every scorer is judged at its own best global threshold. (Labels for measurement only.)
import { readFileSync } from 'node:fs';
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { E, dot } from '../../lib/embed.mjs';
import { evaluateTier, loadSplit } from '../../lib/run.mjs';
import { makeScorer } from './best.mjs';

const { LEXICON } = JSON.parse(readFileSync(new URL('./shipping-snapshot.json', import.meta.url), 'utf8'));
const data = loadSplit('dev');
const base = { card: await evaluateTier(makeBaselineScorer, 'card', data), watch: await evaluateTier(makeBaselineScorer, 'watch', data) };
const best = {};
for (const tier of ['card', 'card+channel', 'watch', 'watch+channel']) best[tier] = await evaluateTier(makeScorer, tier, data);
const hasLexicon = (phrase) => LEXICON.some((e) => e.names.some((n) => n.toLowerCase() === phrase.toLowerCase() || dot(E(phrase), E(n)) >= 0.85));
const on = (r, v, p) => r.score(v, p) >= r.scorer.tau;

for (const [tier, fixes] of [['card', ['card', 'card+channel']], ['watch', ['watch', 'watch+channel']]]) {
  const groups = {};
  const add = (g, e) => { (groups[g] ??= []).push(e); };
  let total = { FN: 0, FP: 0 };
  const newErr = Object.fromEntries(fixes.map((f) => [f, { FN: 0, FP: 0 }]));
  for (const topic of data.topics) for (const phrase of topic.phrasings) for (const v of data.videos) {
    const l = v.labels?.[topic.key] ?? 'no';
    if (l === 'borderline') continue;
    const s = on(base[tier], v, phrase);
    const wrong = (l === 'yes') !== s;
    for (const f of fixes) if (!wrong && (l === 'yes') !== on(best[f], v, phrase)) newErr[f][l === 'yes' ? 'FN' : 'FP']++;
    if (!wrong) continue;
    const e = { topic, phrase, v, fixed: Object.fromEntries(fixes.map((f) => [f, (l === 'yes') === on(best[f], v, phrase)])) };
    if (l === 'yes') {
      total.FN++;
      const other = topic.phrasings.some((p) => p !== phrase && on(base[tier], v, p));
      if (other) add(hasLexicon(phrase) ? 'hidden A2 phrasing-specific, has lexicon terms' : 'hidden A1 phrasing-specific, no lexicon terms', e);
      else if (tier === 'card') add(topic.phrasings.some((p) => on(base.watch, v, p)) ? 'hidden B  title has no topical words (watch page finds it)' : 'hidden C  missed at both tiers', e);
      else add('hidden B/C missed under every phrasing', e);
    } else { total.FP++; add('shown  (all causes)', e); }
  }
  console.log(`\n${tier}: baseline wrongly hidden ${total.FN}, wrongly shown ${total.FP}`);
  console.log(`  ${'cause group'.padEnd(62)} n    ${fixes.map((f) => `fixed @${f}`.padEnd(22)).join('')}`);
  for (const [g, rows] of Object.entries(groups).sort()) console.log(`  ${g.padEnd(62)} ${String(rows.length).padStart(3)}  ${fixes.map((f) => `${rows.filter((r) => r.fixed[f]).length}`.padEnd(22)).join('')}`);
  for (const f of fixes) console.log(`  newly broken @${f}: hidden ${newErr[f].FN}, shown ${newErr[f].FP}`);
}
