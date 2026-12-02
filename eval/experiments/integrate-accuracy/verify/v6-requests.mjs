// How often would the close-call requests fire for a user whose topics are NOT what the feed is about?
// Random knowledge-base topics as the user's list, development videos as the feed (labels never read).
import { makeScorer, PARAMS } from '../final.mjs';
import { ctx, data, kb, p1 } from './vkit.mjs';
let seed = 99; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const names = kb.map((e) => e.name); const pool = []; while (pool.length < 300) { const n = names[Math.floor(rnd() * names.length)]; if (!pool.includes(n)) pool.push(n); }
const card = await makeScorer({ ...ctx('card'), phrases: pool }), watch = await makeScorer({ ...ctx('watch'), phrases: pool });
const C = data.videos.map((v) => pool.map((p) => card(v, p))), W = data.videos.map((v) => pool.map((p) => watch(v, p)));
const inCh = (c, band) => c >= PARAMS.tau - band && c < PARAMS.tau, inTr = (w, band) => w >= PARAMS.tau - band && w < PARAMS.tau + band;
let n = 0, ch = 0, tr = 0, over = 0, overW = 0; for (let i = 0; i < C.length; i++) for (let j = 0; j < pool.length; j++) { n++; if (inCh(C[i][j], 1.25)) ch++; if (inTr(W[i][j], 0.5)) tr++; if (C[i][j] >= 3.5) over++; if (W[i][j] >= 3.5) overW++; }
console.log(`random topic x video pairs: ${n}; card score >= 3.5: ${p1(over / n)}%, watch score >= 3.5: ${p1(overW / n)}%; in channel band: ${p1(ch / n)}%; in transcript band: ${p1(tr / n)}%`);
for (const k of [1, 3, 5, 10]) {
  const out = {};
  for (const band of [0.5, 0.75, 1.0, 1.25]) { let dec = 0, hit = 0, chSeen = 0, chHit = 0, trHit = 0;
    for (let r = 0; r < 400; r++) { const idx = Array.from({ length: k }, () => Math.floor(rnd() * pool.length)); const seen = new Set(), hitCh = new Set();
      data.videos.forEach((v, i) => { dec++; const asked = idx.some((j) => inCh(C[i][j], band)); if (asked) { hit++; hitCh.add(v.channelId); } seen.add(v.channelId); if (idx.some((j) => inTr(W[i][j], 0.5))) trHit++; });
      chSeen += seen.size; chHit += hitCh.size; }
    out[band] = `band ${band}: ${p1(hit / dec)}% of cards, ${p1(chHit / chSeen)}% of channels`; out.tr = `transcript (band 0.5): ${p1(trHit / dec)}% of watch pages`; }
  console.log(`user with ${String(k).padStart(2)} random topics -> channel feed wanted for: ${[0.5, 0.75, 1.0, 1.25].map((b) => out[b]).join(' | ')} | ${out.tr}`);
}
