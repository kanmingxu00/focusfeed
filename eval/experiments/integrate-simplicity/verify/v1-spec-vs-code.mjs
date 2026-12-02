/**
 * Step 3: the specification against the code.
 * Scores every development video × phrasing in every tier with (a) final.mjs and (b) the verifier's implementation
 * written from PIPELINE.md, and reports the largest difference, plus a few facts the specification states.
 */
import { loadKB, loadSplit } from '../../../lib/run.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { PARAMS, makeScorer, resolve } from '../final.mjs';
import { LEXICON, SPEC, allPhrases, specAnchors, specResolve, specScorer } from './vlib.mjs';

const data = loadSplit('dev');
const kb = loadKB();
const phrases = allPhrases(data.topics);
console.log(`videos ${data.videos.length}, phrases ${phrases.length}, pairs per tier ${data.videos.length * phrases.length}`);

for (const tier of ['card', 'card+snippet', 'card+channel', 'watch', 'watch+comments', 'watch+channel', 'watch+transcript', 'watch+all']) {
  const args = { videos: data.videos, phrases, tier, channels: data.channels, kb };
  const theirs = await makeScorer(args);
  const mine = await specScorer()(args);
  let max = 0, worst = null, n = 0, inBand = 0, changed = 0, baseDiff = 0, flips = 0;
  for (const v of data.videos) for (const p of phrases) {
    const a = theirs.explain(v, p), b = mine.explain(v, p);
    const d = a.score === b.score ? 0 : Math.abs(a.score - b.score);
    if (d > max) { max = d; worst = `${v.videoId} / ${p}: ${a.score} vs ${b.score}`; }
    baseDiff = Math.max(baseDiff, a.base === b.base ? 0 : Math.abs(a.base - b.base));
    if ((a.score >= PARAMS.tau) !== (b.score >= SPEC.tau)) flips++;
    n++; if (a.inBand) inBand++; if (a.score !== a.base) changed++;
    if (Boolean(a.inBand) !== Boolean(b.inBand)) console.log('  band disagreement', tier, v.videoId, p, a.base, b.base);
  }
  console.log(`${tier.padEnd(17)} pairs ${n}  max |final − spec| ${max.toExponential(2)}  (base ${baseDiff.toExponential(2)})  threshold disagreements ${flips}  in band ${inBand}  score changed by close call ${changed}${max > 1e-4 ? `  WORST ${worst}` : ''}`);
}

// resolution rule: exhaustive small grid
let bad = 0, cases = 0;
const vals = [-Infinity, 3.0, 3.49999, 3.5, 3.50001, 4, 4.2];
for (const a1 of [null, ...vals]) for (const a2 of [null, ...vals]) for (const b1 of [null, ...vals]) {
  const allow = [a1, a2].filter((x) => x !== null), block = [b1].filter((x) => x !== null);
  cases++; if (resolve({ allow, block }, PARAMS) !== specResolve({ allow, block }, { tau: 3.5 })) bad++;
}
console.log(`resolution rule: ${bad} disagreements in ${cases} cases`);

// facts stated in the specification
await embedAll([...phrases, ...LEXICON.flatMap((e) => e.names)]);
const src = phrases.map((p) => specAnchors(p, LEXICON, kb, SPEC));
const count = (k) => src.filter((s) => s.source.startsWith(k)).length;
console.log(`topic sources over ${phrases.length} phrasings: lexicon ${count('lexicon')}, kb ${count('kb')}, none ${count('none')}; mean anchors ${(src.reduce((a, s) => a + s.anchors.length, 0) / src.length).toFixed(2)}, max ${Math.max(...src.map((s) => s.anchors.length))}`);
for (const [i, p] of phrases.entries()) console.log(`  ${p.padEnd(28)} ${src[i].source.padEnd(28)} ${src[i].anchors.length - 1} terms`);
// lexicon matches that are NOT exact (nearest-name route) and how close the 0.85 gate is
for (const p of phrases) {
  const lower = p.toLowerCase();
  if (LEXICON.some((e) => e.names.some((n) => n.toLowerCase() === lower))) continue;
  let best = { c: -1, n: '' };
  for (const e of LEXICON) for (const n of e.names) { const c = dot(E(p), E(n)); if (c > best.c) best = { c, n }; }
  console.log(`  nearest lexicon name for "${p}": "${best.n}" at ${best.c.toFixed(3)}${best.c >= 0.85 ? '  (accepted)' : ''}`);
}
let tagsForm = 0, descForm = 0, neither = 0, noTranscript = 0, noUploads = 0, dupTitles = 0, maxWords = 0;
for (const v of data.videos) {
  const w = fieldsFor(v, 'watch+all', data.channels);
  const tags = (w.tags ?? []).map((t) => String(t).replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (tags.length) { tagsForm++; maxWords = Math.max(maxWords, `${w.title} — ${w.channel}. ${tags.join(', ')}`.split(/\s+/).length); }
  else if (String(w.description ?? '').trim()) descForm++; else neither++;
  if (!String(w.transcript ?? '').trim()) noTranscript++;
  if (!w.channelRecent.length) noUploads++;
  const titles = w.channelRecent.map((u) => u.title.replace(/\s+/g, ' ').trim());
  if (new Set(titles).size < titles.length) dupTitles++;
}
console.log(`detail form: tags ${tagsForm}, description ${descForm}, neither ${neither}; longest tags-form detail ${maxWords} words; no transcript ${noTranscript}; no other uploads ${noUploads}; videos whose channel feed repeats a title ${dupTitles}`);
console.log(`knowledge base: ${kb.length} entries, ${kb.reduce((a, e) => a + 1 + (e.aliases?.length ?? 0), 0)} labels, topic table (name, aliases, 6 terms) ${(JSON.stringify(kb.map((e) => ({ name: e.name, aliases: e.aliases, terms: e.terms.slice(0, 6) }))).length / 1024).toFixed(0)} KB`);
