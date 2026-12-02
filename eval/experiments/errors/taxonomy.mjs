// Error taxonomy of the shipping baseline at its best global threshold, card and watch tiers.
// Mechanical rules first (reproducible), then a few hand tags for what rules cannot see.
// Labels are used for MEASUREMENT only; this file contains no scorer.
//   node eval/experiments/errors/taxonomy.mjs [--list]
import { readFileSync } from 'node:fs';
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { E, dot } from '../../lib/embed.mjs';
import { evaluateTier, loadSplit } from '../../lib/run.mjs';

const { LEXICON } = JSON.parse(readFileSync(new URL('./shipping-snapshot.json', import.meta.url), 'utf8'));
const data = loadSplit('dev');
const res = { card: await evaluateTier(makeBaselineScorer, 'card', data), watch: await evaluateTier(makeBaselineScorer, 'watch', data) };
const hasLexicon = (phrase) => LEXICON.some((e) => e.names.some((n) => n.toLowerCase() === phrase.toLowerCase() || dot(E(phrase), E(n)) >= 0.85));
const shown = (tier, v, phrase) => res[tier].score(v, phrase) >= res[tier].scorer.tau;
const label = (v, key) => v.labels?.[key] ?? 'no';

// --- hand tags -------------------------------------------------------------------------------------------------
// the phrasing is narrower than the labelling definition, so a "miss" is arguably what the user asked for
const NARROW = { 'index fund investing': ['OdYxJBuglhs', 'pN8ofg8AwPk', '4Eh8QLcB1UQ', 'CuOzEX_Nck8', 'l9TMesiI7SE', '3u-mP3C26mg', 'bR2sb-QinFg', 'FF1VFVeCzo0'], bitcoin: ['gTOZgaXH0n8', 'ztZ3-6Ssz8E', 'Qlsr1DlB05Q'], NBA: ['csCp0LB1oWg', 'aGL5Yv5LYHs'], 'guitar lessons': ['hGMqrAZw_Mw', 'Mt_C1kcVWp0'] };
// the title names an entity (language, product, person) the model does not connect to the topic
const ENTITY = new Set(['5C_HPTJg5ek', '0y6RKiIk6cs', 'G6D9cBaLViA', 'TtPXvEcE11E', 'fWjsdhR3z3c', 'Js05B8Z1ivE', 'y14fAxhQhq0', 'q9jixKv4h2I', 'fyTxwIa-1U0', 'g8ZJTfvTFn4', 'gTOZgaXH0n8', 'ztZ3-6Ssz8E']);
const SIBLINGS = [['learn-chinese', 'learn-spanish'], ['personal-finance', 'crypto'], ['cooking', 'mukbang'], ['system-design', 'programming', 'tech-news'], ['piano-performance', 'guitar']];
const siblingOf = (a, b) => SIBLINGS.some((g) => g.includes(a) && g.includes(b));
// unrelated topics that only share a format word (learn / lesson / tutorial / beginners / course)
const FORMAT = [['programming', 'guitar'], ['programming', 'learn-chinese'], ['programming', 'learn-spanish'], ['guitar', 'learn-spanish'], ['guitar', 'learn-chinese']];
const formatPair = (a, b) => FORMAT.some((g) => g.includes(a) && g.includes(b));

for (const tier of ['card', 'watch']) {
  const fn = [], fp = [];
  for (const topic of data.topics) for (const phrase of topic.phrasings) for (const v of data.videos) {
    const l = label(v, topic.key);
    if (l === 'borderline') continue;
    const s = shown(tier, v, phrase);
    if (l === 'yes' && !s) fn.push({ topic, phrase, v });
    if (l === 'no' && s) fp.push({ topic, phrase, v });
  }
  console.log(`\n================ ${tier}: tau ${res[tier].scorer.tau.toFixed(2)} — wrongly hidden ${fn.length}, wrongly shown ${fp.length} (video × phrasing) ================`);

  // wrongly hidden
  const groups = { 'A1 phrasing-specific, phrasing has NO lexicon terms': [], 'A2 phrasing-specific, phrasing has lexicon terms': [], 'B  every phrasing misses on the card, the watch page finds it (title has no topical words)': [], 'C  every phrasing misses at both tiers (neither title nor description says it)': [], 'B/C every phrasing misses at this tier': [] };
  for (const e of fn) {
    const other = e.topic.phrasings.some((p) => p !== e.phrase && shown(tier, e.v, p));
    if (other) groups[hasLexicon(e.phrase) ? 'A2 phrasing-specific, phrasing has lexicon terms' : 'A1 phrasing-specific, phrasing has NO lexicon terms'].push(e);
    else if (tier === 'card') groups[e.topic.phrasings.some((p) => shown('watch', e.v, p)) ? 'B  every phrasing misses on the card, the watch page finds it (title has no topical words)' : 'C  every phrasing misses at both tiers (neither title nor description says it)'].push(e);
    else groups['B/C every phrasing misses at this tier'].push(e);
  }
  console.log('WRONGLY HIDDEN by cause');
  for (const [name, rows] of Object.entries(groups)) if (rows.length) {
    const vids = new Set(rows.map((r) => `${r.topic.key}|${r.v.videoId}`));
    console.log(`  ${String(rows.length).padStart(3)} (${(rows.length / fn.length * 100).toFixed(0).padStart(2)}%)  ${name}  [${vids.size} distinct videos]`);
    if (process.argv.includes('--list')) for (const k of vids) { const r = rows.find((x) => `${x.topic.key}|${x.v.videoId}` === k); console.log(`          ${r.topic.key.padEnd(17)} ${r.v.videoId} ${r.v.title.slice(0, 70)} — ${r.v.channel.slice(0, 20)}  [${rows.filter((x) => x.v.videoId === r.v.videoId && x.topic === r.topic).map((x) => x.phrase).join(' | ')}]`); }
  }
  const noLex = fn.filter((e) => !hasLexicon(e.phrase)).length;
  const narrow = fn.filter((e) => NARROW[e.phrase]?.includes(e.v.videoId)).length;
  const entity = fn.filter((e) => ENTITY.has(e.v.videoId)).length;
  const genre = fn.filter((e) => e.topic.key === 'tech-news').length;
  console.log(`  overlapping views: ${noLex} (${(noLex / fn.length * 100).toFixed(0)}%) under a phrasing with no lexicon terms | ${genre} (${(genre / fn.length * 100).toFixed(0)}%) in the genre topic tech-news | ${entity} (${(entity / fn.length * 100).toFixed(0)}%) title names an entity the model cannot link | ${narrow} (${(narrow / fn.length * 100).toFixed(0)}%) phrasing narrower than the label (debatable)`);
  const byPhrase = {};
  for (const e of fn) byPhrase[e.phrase] = (byPhrase[e.phrase] ?? 0) + 1;
  console.log('  by phrasing: ' + Object.entries(byPhrase).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', '));

  // wrongly shown
  const g2 = { 'S sibling topic (video belongs to a neighbouring topic)': [], 'F unrelated topic sharing a format word (learn / lesson / tutorial / beginners)': [], 'X other (lexical coincidence, misleading channel or person name, distractor)': [] };
  for (const e of fp) {
    const others = Object.entries(e.v.labels ?? {}).filter(([k]) => k !== e.topic.key).map(([k]) => k);
    if (others.some((k) => siblingOf(k, e.topic.key))) g2['S sibling topic (video belongs to a neighbouring topic)'].push(e);
    else if (others.some((k) => formatPair(k, e.topic.key))) g2['F unrelated topic sharing a format word (learn / lesson / tutorial / beginners)'].push(e);
    else g2['X other (lexical coincidence, misleading channel or person name, distractor)'].push(e);
  }
  console.log('WRONGLY SHOWN by cause');
  for (const [name, rows] of Object.entries(g2)) {
    console.log(`  ${String(rows.length).padStart(3)} (${(rows.length / fp.length * 100).toFixed(0).padStart(2)}%)  ${name}`);
    if (name.startsWith('S')) { const pair = {}; for (const r of rows) { const o = Object.keys(r.v.labels).filter((k) => siblingOf(k, r.topic.key) && k !== r.topic.key)[0]; const k = [r.topic.key, o].sort().join(' ↔ '); pair[k] = (pair[k] ?? 0) + 1; } console.log('          ' + Object.entries(pair).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')); }
    if (process.argv.includes('--list') || name.startsWith('X')) for (const r of rows) if (!name.startsWith('S')) console.log(`          ${r.phrase.padEnd(26)} ← ${r.v.title.slice(0, 62)} — ${r.v.channel.slice(0, 18)} ${JSON.stringify(r.v.labels)}`);
  }
  const nearTau = fp.filter((e) => res[tier].score(e.v, e.phrase) < res[tier].scorer.tau + 0.5).length;
  console.log(`  ${nearTau} (${(nearTau / fp.length * 100).toFixed(0)}%) of the wrongly shown are within 0.5 of the threshold; the topic's own best threshold would remove most of them (see dist.mjs)`);
}
