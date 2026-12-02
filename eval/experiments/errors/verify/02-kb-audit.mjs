// Which KB topic does each development phrasing land on, how (which alias, what cosine), and is the alias a literal
// copy of the phrasing? Also: do KB terms name channels that appear in the dev corpus (a sign the KB was written
// with these topics in view)?
import { embedAll } from '../../../lib/embed.mjs';
import { kbRank, lexiconTerms, LEXICON, REFERENCE_CORPUS, loadKB, loadSplit } from './lib.mjs';

const data = loadSplit('dev');
const kb = loadKB();
const phrases = data.topics.flatMap((t) => t.phrasings);
await embedAll([...phrases, ...LEXICON.flatMap((e) => [...e.names, ...e.terms]), ...kb.flatMap((k) => [k.name, ...k.aliases]), ...REFERENCE_CORPUS]);
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/s\b/g, '').trim();
console.log('phrase | lexicon? | best KB topic (via alias, cos) | literal? | 2nd | 3rd');
let nLex = 0, nKb = 0, nLiteral = 0, nNone = 0;
for (const t of data.topics) for (const p of t.phrasings) {
  const lex = lexiconTerms(p);
  const [a, b, c] = kbRank(p, kb, 3);
  const literal = norm(a.via) === norm(p);
  if (lex) nLex++; else if (a.sim >= 0.8) { nKb++; if (literal) nLiteral++; } else nNone++;
  console.log(`${t.key.padEnd(18)} ${p.padEnd(28)} ${lex ? `LEX ${lex.sim.toFixed(2)}` : 'no lex  '} | ${a.topic.name} (via "${a.via}", ${a.sim.toFixed(2)})${literal ? ' LITERAL' : ''} | ${b.topic.name} ${b.sim.toFixed(2)} | ${c.topic.name} ${c.sim.toFixed(2)}`);
}
console.log({ nLex, nKb, nKbLiteralOrPlural: nLiteral, nNone });

// channels of dev videos that are named verbatim in KB terms or examples
const channelNames = [...new Set(data.videos.map((v) => v.channel))].filter((c) => c && c.length >= 5);
const hits = [];
for (const k of kb) for (const field of ['terms', 'examples', 'aliases']) for (const s of k[field]) for (const c of channelNames) if (s.toLowerCase().includes(c.toLowerCase())) hits.push(`${k.name} [${field}] "${s}" ~ channel "${c}"`);
console.log(`dev channel names found verbatim in the KB: ${hits.length}`);
for (const h of hits.slice(0, 40)) console.log('  ' + h);

// channel structure of the corpus (matters for the channel prior's effective sample size)
const byChannel = new Map();
for (const v of data.videos) byChannel.set(v.channelId, (byChannel.get(v.channelId) ?? 0) + 1);
const counts = [...byChannel.values()].sort((a, b) => b - a);
const recentCounts = data.videos.map((v) => (data.channels[v.channelId]?.recent ?? []).filter((r) => r.videoId !== v.videoId).length);
console.log(`videos ${data.videos.length}, channels ${byChannel.size}, top channel sizes ${counts.slice(0, 15).join(',')}; videos in channels with >=3 corpus videos: ${counts.filter((c) => c >= 3).reduce((a, b) => a + b, 0)}`);
console.log(`videos with >=5 other recent uploads: ${recentCounts.filter((n) => n >= 5).length}; with 0: ${recentCounts.filter((n) => n === 0).length}`);
// how often are a video's "recent uploads" themselves evaluation videos?
const ids = new Set(data.videos.map((v) => v.videoId));
let overlap = 0, total = 0;
for (const v of data.videos) for (const r of data.channels[v.channelId]?.recent ?? []) { if (r.videoId === v.videoId) continue; total++; if (ids.has(r.videoId)) overlap++; }
console.log(`recent-upload entries that are themselves evaluation videos: ${overlap} of ${total}`);
const selfIn = data.videos.filter((v) => (data.channels[v.channelId]?.recent ?? []).some((r) => r.videoId === v.videoId)).length;
console.log(`evaluation videos present in their own channel feed: ${selfIn}`);
