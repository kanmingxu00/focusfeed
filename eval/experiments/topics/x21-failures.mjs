// Diagnostic: real failure cases of the recommended scorer at the global threshold, with its own debug labels.
// (Labels are read here to find the errors; the scorer never sees them.)
import { loadKB } from '../../lib/run.mjs';
import { evaluateScorer } from '../../lib/metrics.mjs';
import { makeScorerWith as best } from './best.mjs';
import { devData } from './lab.mjs';
const tier = process.argv.includes('--watch') ? 'watch' : 'card';
const only = process.argv.find((a) => a.startsWith('--topic='))?.slice(8);
const data = devData();
const phrases = data.topics.flatMap((t) => t.phrasings);
const score = await best()({ videos: data.videos, phrases, tier, channels: data.channels, kb: loadKB() });
const { tau } = evaluateScorer(score, { videos: data.videos, topics: data.topics });
console.log(`tier ${tier}, global threshold ${tau.toFixed(2)}`);
for (const t of data.topics) {
  if (only && t.key !== only) continue;
  for (const phrase of t.phrasings) {
    const m = score.topics.get(phrase).match;
    console.log(`\n## "${phrase}" (${t.key}) → ${m ? `${m.entry.name} (${m.how}${m.how === 'nearest' ? ` ${m.similarity.toFixed(2)}` : ''})` : 'no entry'}`);
    const rows = data.videos.map((v) => { const ex = score.explain(v, phrase); return { v, truth: v.labels?.[t.key] ?? 'no', score: ex.score, label: ex.label }; });
    const shown = rows.filter((r) => r.truth === 'no' && r.score >= tau).sort((a, b) => b.score - a.score);
    const hidden = rows.filter((r) => r.truth === 'yes' && r.score < tau).sort((a, b) => a.score - b.score);
    for (const r of shown.slice(0, 6)) console.log(`   wrongly shown  ${r.score.toFixed(2)}  ${r.v.title.slice(0, 68)} — ${r.v.channel.slice(0, 20)}  [${r.label.replace(`matched ${phrase}`, '').trim()}]`);
    if (shown.length > 6) console.log(`   … and ${shown.length - 6} more wrongly shown`);
    for (const r of hidden.slice(0, 5)) console.log(`   wrongly hidden ${r.score.toFixed(2)}  ${r.v.title.slice(0, 68)} — ${r.v.channel.slice(0, 20)}  [${r.label.replace(`matched ${phrase}`, '').trim()}]`);
    if (hidden.length > 5) console.log(`   … and ${hidden.length - 5} more wrongly hidden`);
  }
}
