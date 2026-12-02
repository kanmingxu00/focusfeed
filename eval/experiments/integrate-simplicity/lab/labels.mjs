// Sample debug labels and cost statistics for PIPELINE.md.
import { fieldsFor } from '../../../lib/data.mjs';
import { loadKB, loadSplit } from '../../../lib/run.mjs';
import { PARAMS, detailText, makeScorer, transcriptText, uploadTitles } from '../final.mjs';
const data = loadSplit('dev'), kb = loadKB();
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
for (const tier of ['card+channel', 'watch+transcript']) {
  const score = await makeScorer({ videos: data.videos, phrases, tier, channels: data.channels, kb });
  if (tier === 'card+channel') { const n = phrases.map((p) => score.models.get(p).anchors.length); console.log(`anchors per topic: mean ${mean(n).toFixed(1)}, max ${Math.max(...n)}; sources: ${['lexicon', 'kb', 'none'].map((s) => `${s} ${phrases.filter((p) => score.models.get(p).source.startsWith(s)).length}`).join(', ')}`); }
  const all = data.videos.flatMap((v) => phrases.map((p) => score.explain(v, p)));
  const pick = (test, k = 3) => all.filter(test).slice(0, 400).filter((_, i) => i % 37 === 0).slice(0, k).map((x) => x.label);
  console.log(`\n${tier}`);
  for (const l of pick((x) => !x.closeCall && x.score >= PARAMS.tau)) console.log('  ', l);
  for (const l of pick((x) => x.closeCall && x.score >= PARAMS.tau && x.base < PARAMS.tau)) console.log('  ', l);
  for (const l of pick((x) => x.closeCall && x.score < PARAMS.tau && x.base >= PARAMS.tau)) console.log('  ', l);
}
const F = data.videos.map((v) => fieldsFor(v, 'watch+all', data.channels));
const d = F.map((f) => detailText(f));
const words = (t) => t.split(/\s+/).length;
console.log(`\nvideos ${F.length}: detail via tags ${d.filter((x) => x?.via === 'tags').length}, via description ${d.filter((x) => x?.via === 'description').length}, none ${d.filter((x) => !x).length}`);
console.log(`detail text length: median ${[...d.filter(Boolean).map((x) => x.text.length)].sort((a, b) => a - b)[Math.floor(d.filter(Boolean).length / 2)]} chars, max ${Math.max(...d.filter(Boolean).map((x) => x.text.length))} chars, max words ${Math.max(...d.filter(Boolean).map((x) => words(x.text)))}`);
console.log(`transcripts: usable ${F.filter((f) => transcriptText(f)).length}; uploads per video: mean ${mean(F.map((f) => uploadTitles(f).length)).toFixed(1)}, min ${Math.min(...F.map((f) => uploadTitles(f).length))}`);
const names = kb.flatMap((e) => [e.name, ...e.aliases]);
console.log(`KB: ${kb.length} entries, ${names.length} names+aliases; lookup table (names, aliases, first 6 terms) ≈ ${(JSON.stringify(kb.map((e) => ({ n: e.name, a: e.aliases, t: e.terms.slice(0, 6) }))).length / 1024).toFixed(0)} KB of JSON`);
