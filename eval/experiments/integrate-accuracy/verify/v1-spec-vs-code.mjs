// Spec check: verifier's implementation (from PIPELINE.md) against final.mjs on every video x phrase pair of every tier,
// plus the band-faithfulness audit on final.mjs itself.
import { makeScorer, makeScorerWith, resolve, PARAMS } from '../final.mjs';
import { loadSplit, loadKB } from '../../../lib/run.mjs';
import { build, decide, C } from './vimpl.mjs';

const data = loadSplit('dev'); const kb = loadKB();
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const ctx = (tier) => ({ videos: data.videos, phrases, tier, channels: data.channels, kb });

console.log('== 1. spec implementation vs final.mjs ==');
const fin = {};
for (const tier of ['card', 'card+snippet', 'card+channel', 'watch', 'watch+comments', 'watch+channel', 'watch+transcript', 'watch+all']) {
  const a = await makeScorer(ctx(tier)), b = await build(ctx(tier));
  fin[tier] = a;
  let max = 0, n = 0, over = 0, worst = null;
  for (const v of data.videos) for (const p of phrases) {
    const d = Math.abs(a(v, p) - b(v, p)); n++;
    if (d > 1e-4) over++;
    if (d > max) { max = d; worst = [v.title.slice(0, 50), p, a(v, p), b(v, p)]; }
  }
  // source labels
  let srcDiff = 0;
  for (const p of phrases) { const sa = a.models.get(p).source === 'name' ? 'name only' : a.models.get(p).source; if (sa !== b.topics.get(p).source) srcDiff++; }
  console.log(`${tier.padEnd(18)} ${n} pairs, largest |diff| ${max.toExponential(2)}, pairs over 1e-4: ${over}, topic sources differing: ${srcDiff}${over ? ' worst ' + JSON.stringify(worst) : ''}`);
}
console.log('topic sources:'); for (const p of phrases) { const m = fin.card.models.get(p); console.log(`  ${p.padEnd(28)} ${m.source.padEnd(22)} anchors ${m.anchors.length} penalty ${m.termPenalty}`); }

console.log('\n== 2. decision rule agreement (random score vectors incl. ties) ==');
{
  let diff = 0, n = 0; let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < 200000; i++) {
    const allow = Array.from({ length: Math.floor(rnd() * 3) }, () => Math.round(rnd() * 20) / 4 + 1);
    const block = Array.from({ length: Math.floor(rnd() * 3) }, () => Math.round(rnd() * 20) / 4 + 1);
    n++; if (resolve({ allow, block }, PARAMS) !== decide({ allow, block }, C)) diff++;
  }
  console.log(`resolve() vs spec rule: ${diff} differences in ${n}`);
}

console.log('\n== 3. band faithfulness in final.mjs ==');
{
  const card = fin.card, cc = fin['card+channel'], w = fin.watch, wt = fin['watch+transcript'], wa = fin['watch+all'], wch = fin['watch+channel'], wco = fin['watch+comments'], cs = fin['card+snippet'];
  let chIn = 0, chOutChanged = 0, chInChanged = 0, chLowered = 0, trIn = 0, trOutChanged = 0, trInChanged = 0, n = 0, other = 0;
  for (const v of data.videos) for (const p of phrases) {
    n++;
    const c0 = card(v, p), c1 = cc(v, p);
    const inCh = c0 >= PARAMS.tau - PARAMS.CHANNEL_BAND && c0 < PARAMS.tau;
    if (inCh) { chIn++; if (c1 !== c0) chInChanged++; } else if (c1 !== c0) chOutChanged++;
    if (c1 < c0) chLowered++;
    const w0 = w(v, p), w1 = wt(v, p);
    const inTr = w0 >= PARAMS.tau - PARAMS.TRANSCRIPT_BAND && w0 < PARAMS.tau + PARAMS.TRANSCRIPT_BAND;
    if (inTr) { trIn++; if (w1 !== w0) trInChanged++; } else if (w1 !== w0) trOutChanged++;
    if (wa(v, p) !== w1 || wch(v, p) !== w0 || wco(v, p) !== w0 || cs(v, p) !== c0) other++;
    if (w0 < c0) other++;
    // the request flags must be functions of the pre-evidence score only
    if (Boolean(cc.explain(v, p).channelRequested) !== inCh) other++;
    if (Boolean(wt.explain(v, p).transcriptRequested) !== inTr) other++;
  }
  console.log(`pairs ${n}`);
  console.log(`channel: in band ${chIn} (changed ${chInChanged}); OUTSIDE band changed: ${chOutChanged}; lowered: ${chLowered}`);
  console.log(`transcript: in band ${trIn} (changed ${trInChanged}); OUTSIDE band changed: ${trOutChanged}`);
  console.log(`other inconsistencies (watch+all != watch+transcript, watch+channel/comments != watch, snippet != card, watch < card, request flag != band test): ${other}`);

  // evidence swap: give every video another video's channel feed / transcript; outside the band nothing may move
  const shifted = data.videos.map((v, i) => { const o = data.videos[(i + 37) % data.videos.length]; return { ...v, transcript: o.transcript, channelId: o.channelId, videoId: v.videoId }; });
  const swapCtx = (tier) => ({ ...ctx(tier), videos: shifted });
  const cc2 = await makeScorer(swapCtx('card+channel')), wt2 = await makeScorer(swapCtx('watch+transcript'));
  let chBad = 0, trBad = 0, chMoved = 0, trMoved = 0;
  data.videos.forEach((v, i) => { for (const p of phrases) {
    const c0 = card(v, p), w0 = w(v, p);
    const inCh = c0 >= PARAMS.tau - PARAMS.CHANNEL_BAND && c0 < PARAMS.tau, inTr = w0 >= PARAMS.tau - PARAMS.TRANSCRIPT_BAND && w0 < PARAMS.tau + PARAMS.TRANSCRIPT_BAND;
    const a = cc2(shifted[i], p), b = wt2(shifted[i], p);
    if (!inCh && a !== c0) chBad++; if (inCh && a !== cc(v, p)) chMoved++;
    if (!inTr && b !== w0) trBad++; if (inTr && b !== wt(v, p)) trMoved++;
  } });
  console.log(`evidence swapped with another video: outside-band scores changed: channel ${chBad}, transcript ${trBad}; inside-band scores that reacted: channel ${chMoved}, transcript ${trMoved}`);
}

console.log('\n== 4. bands follow tau? (scorer built with tau override) ==');
for (const tau of [3.0, 4.0]) {
  const cc = await makeScorerWith({ tau })(ctx('card+channel')), card = fin.card; let bad = 0, inb = 0;
  for (const v of data.videos) for (const p of phrases) { const c0 = card(v, p); const inCh = c0 >= tau - PARAMS.CHANNEL_BAND && c0 < tau; if (inCh) inb++; else if (cc(v, p) !== c0) bad++; }
  console.log(`tau ${tau}: channel band holds ${inb} pairs, outside-band changes ${bad}`);
}
