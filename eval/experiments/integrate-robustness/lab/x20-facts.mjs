// Facts for PIPELINE.md: asset sizes, embedding counts, and a sanity check that TR_CHARS takes effect.
import { loadKB, loadSplit } from '../../../lib/run.mjs';
import { makeScorerWith, PARAMS } from '../final.mjs';
const KB = loadKB(), data = loadSplit('dev');
const slim = KB.map((e) => ({ name: e.name, aliases: e.aliases, terms: e.terms }));
console.log(`kb entries ${KB.length}; labels (names + aliases) ${KB.reduce((a, e) => a + 1 + e.aliases.length, 0)}; terms per entry min ${Math.min(...KB.map((e) => e.terms.length))} max ${Math.max(...KB.map((e) => e.terms.length))} mean ${(KB.reduce((a, e) => a + e.terms.length, 0) / KB.length).toFixed(1)}`);
console.log(`slim kb.json (name, aliases, terms): ${(JSON.stringify(slim).length / 1024).toFixed(0)} KB; name vectors int8: ${(KB.length * 384 / 1024).toFixed(0)} KB (+ ${KB.length * 4 / 1024 | 0} KB of per-vector scales); reference titles float32: ${(123 * 384 * 4 / 1024).toFixed(0)} KB`);
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const a = await makeScorerWith({})({ videos: data.videos, phrases, tier: 'watch+all', channels: data.channels, kb: KB });
const b = await makeScorerWith({ TR_CHARS: 1200 })({ videos: data.videos, phrases, tier: 'watch+all', channels: data.channels, kb: KB });
let diff = 0, n = 0, w = 0, chunks = 0, withTr = 0, flips = 0;
for (const v of data.videos) { const r = a.records.get(v.videoId); w += r.watch.length + 1; if (r.chunks?.length) { withTr++; chunks += r.chunks.length; } for (const p of phrases) { const x = a.explain(v, p), y = b.explain(v, p); if (x.transcript !== undefined) { n++; if (Math.abs(x.score - y.score) > 1e-6) diff++; if ((x.score >= PARAMS.tau) !== (y.score >= PARAMS.tau)) flips++; } } }
console.log(`texts embedded per watch page: mean ${(w / data.videos.length).toFixed(2)} (max 4); usable transcript for ${withTr}/${data.videos.length} videos, chunks per usable transcript ${(chunks / withTr).toFixed(2)}`);
console.log(`TR_CHARS 1800 vs 1200: ${diff}/${n} second opinions differ, ${flips} end on the other side of tau`);
const c = await makeScorerWith({})({ videos: data.videos, phrases, tier: 'card+channel', channels: data.channels, kb: KB });
let up = 0, nv = 0; for (const v of data.videos) { const r = c.records.get(v.videoId); if (r.uploads) { nv++; up += r.uploads.length; } }
console.log(`upload titles per channel feed (after de-duplication, video itself excluded): mean ${(up / nv).toFixed(1)}`);
const anchors = [...a.models.values()].map((m) => m.anchors.length);
console.log(`anchor texts per typed topic: min ${Math.min(...anchors)} max ${Math.max(...anchors)} mean ${(anchors.reduce((x, y) => x + y, 0) / anchors.length).toFixed(1)}`);
