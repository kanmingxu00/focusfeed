// Diagnostic: top-ranked videos for a phrase under a config, with the anchor that produced the score.
// (Labels are read here for display only; the scorer never sees them.)
import { devData, makeScorerWith } from './lab.mjs';
import { loadKB } from '../../lib/run.mjs';
export async function show(cfg, phrase, topicKey, { tier = 'card', top = 30 } = {}) {
  const data = devData();
  const score = await makeScorerWith(cfg)({ videos: data.videos, phrases: data.topics.flatMap((t) => t.phrasings), tier, channels: data.channels, kb: loadKB() });
  const res = score.resolved.get(phrase);
  console.log(`\n### "${phrase}" (${topicKey}, ${tier}) matched: ${res.matches.map((m) => `${m.entry.name} ${m.sim.toFixed(2)}`).join(', ') || 'nothing'}; ${res.specs.length} anchors`);
  const rows = data.videos.map((v) => ({ v, ...score.explain(v, phrase), label: v.labels?.[topicKey] ?? 'no' })).sort((a, b) => b.score - a.score);
  rows.slice(0, top).forEach((r, i) => console.log(`${String(i + 1).padStart(3)} ${r.score.toFixed(2).padStart(6)} ${r.label.padEnd(10)} ${r.v.title.slice(0, 70).padEnd(70)} — ${r.v.channel.slice(0, 18).padEnd(18)} via ${r.via}`));
  const missed = rows.map((r, i) => ({ ...r, rank: i + 1 })).filter((r) => r.label === 'yes' && r.rank > top);
  for (const r of missed) console.log(`  missed rank ${r.rank} ${r.score.toFixed(2)} ${r.v.title.slice(0, 70)} — ${r.v.channel} via ${r.via}`);
}
if (process.argv[1].endsWith('x-errors.mjs')) {
  const M = { signal: 'alias', cutoff: 0.8, topK: 1 };
  const cfg = { match: M, anchors: { nTerms: 12 } };
  await show(cfg, 'personal finance', 'personal-finance', { top: 22 });
  await show(cfg, 'coding', 'programming', { top: 22 });
  await show(cfg, 'tech news', 'tech-news', { top: 26 });
  await show(cfg, 'mukbang', 'mukbang', { top: 22 });
}
