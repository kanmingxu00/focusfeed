/**
 * Label-free derivation of every scale-dependent constant of ../final.mjs.
 *
 *   node eval/experiments/integrate-robustness/lab/derive.mjs [seed=7] [topics=300]
 *
 * Uses only the NULL COHORT: the unlabeled development videos × knowledge-base topic names typed as if by a user
 * (a random sample, so almost every pair is unrelated). No label, sourceKind or split is read anywhere in this file.
 * "Tail" = the 95th, 98th, 99th and 99.5th percentiles, where thresholds live.
 */
import { E } from '../../../lib/embed.mjs';
import { loadKB, loadSplit } from '../../../lib/run.mjs';
import { makeScorerWith, PARAMS } from '../final.mjs';

const seed = Number(process.argv[2] ?? 7), n = Number(process.argv[3] ?? 300);
const data = loadSplit('dev'), KB = loadKB();
function rng(s0) { let s = s0 >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const r = rng(seed);
const idx = KB.map((_, i) => i);
for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
const NP = idx.slice(0, n).map((i) => KB[i].name);

const sorted = (xs) => Float64Array.from(xs).sort();
const q = (s, p) => s[Math.min(s.length - 1, Math.max(0, Math.floor(p * s.length)))];
const TAIL = [0.95, 0.98, 0.99, 0.995];
const gap = (a, b) => TAIL.reduce((s, p) => s + q(a, p) - q(b, p), 0) / TAIL.length;
const gaps = (a, b) => TAIL.map((p) => (q(a, p) - q(b, p)).toFixed(2)).join(' / ');
const above = (s, x) => { let i = 0; while (i < s.length && s[i] < x) i++; return 1 - i / s.length; };
const build = (cfg, tier, phrases = NP) => makeScorerWith(cfg)({ videos: data.videos, phrases, tier, channels: data.channels, kb: KB });
const all = (sc, f) => { const out = []; for (const v of data.videos) for (const p of NP) { const x = f(v, p); if (x !== undefined && x !== null) out.push(x); } return sorted(out); };

console.log(`null cohort: ${data.videos.length} unlabeled videos × ${NP.length} knowledge-base topic names (seed ${seed})`);

// 1. TERM_LOG: how much term anchors inflate the score of unrelated pairs, per log2(1 + number of terms)
const nameOnly = await build({ useKb: false, useLexicon: false, TERM_LOG: 0 }, 'card');
const sName = all(nameOnly, (v, p) => nameOnly(v, p));
const coef = [];
for (const k of [3, 6, 16]) {
  const sc = await build({ useLexicon: false, KB_MAX_TERMS: k, TERM_LOG: 0 }, 'card');
  const s = all(sc, (v, p) => sc(v, p));
  const nTerms = NP.reduce((a, p) => a + sc.models.get(p).nTerms, 0) / NP.length;
  coef.push(gap(s, sName) / Math.log2(1 + nTerms));
  console.log(`1. terms − name only, first ${String(k).padStart(2)} terms (mean ${nTerms.toFixed(1)}): tail gap ${gaps(s, sName)} → ${(gap(s, sName) / Math.log2(1 + nTerms)).toFixed(3)} per log2(1 + n)`);
}
console.log(`   TERM_LOG = ${(coef.reduce((a, b) => a + b, 0) / coef.length).toFixed(3)}   (final.mjs: ${PARAMS.TERM_LOG})`);

// 2. HANDICAP: upward drift of "best of the watch-only texts" over the card text
const w0 = await build({ HANDICAP: 0, useTranscript: false }, 'watch');
const sCard = all(w0, (v, p) => w0.explain(v, p).card);
const sBest = all(w0, (v, p) => { const rec = w0.records.get(v.videoId), m = w0.models.get(p); return rec.watch.length ? Math.max(...rec.watch.map((t) => w0.S(E(t.text), m).score)) : undefined; });
console.log(`2. best watch-only text − card text: tail gap ${gaps(sBest, sCard)} → HANDICAP = ${gap(sBest, sCard).toFixed(2)}   (final.mjs: ${PARAMS.HANDICAP})`);

// 3. CH_BIAS: upward bias of "mean of the best 3 upload titles" over one card text
const ch = await build({ CH_BIAS: 0, CH_BAND: 1e9, tau: 1e9 }, 'card+channel');
const sProf = all(ch, (v, p) => ch.explain(v, p).profile);
console.log(`3. channel profile − card text: tail gap ${gaps(sProf, sCard)} → CH_BIAS = ${gap(sProf, sCard).toFixed(2)}   (final.mjs: ${PARAMS.CH_BIAS})`);

// 4. tau: 99th percentile of the card score of unrelated pairs; and what follows from it
const card = await build({}, 'card');
const sC = all(card, (v, p) => card(v, p));
console.log(`4. card score of unrelated pairs: p98 ${q(sC, 0.98).toFixed(2)}  p99 ${q(sC, 0.99).toFixed(2)}  p99.5 ${q(sC, 0.995).toFixed(2)} → tau = p99 = ${q(sC, 0.99).toFixed(2)}   (final.mjs: ${PARAMS.tau}; name-only topics p99 ${q(sName, 0.99).toFixed(2)})`);
const wt = await build({ TR_BAND: 0 }, 'watch+transcript');
const pairs = []; for (const v of data.videos) { const rec = wt.records.get(v.videoId); if (!rec.centroid) continue; for (const p of NP) pairs.push([wt.explain(v, p).base, wt.S(rec.centroid, wt.models.get(p)).score]); }
const sPage = sorted(pairs.map((x) => x[0])), sTr = sorted(pairs.map((x) => x[1]));
const rank = 1 - above(sPage, PARAMS.tau);
console.log(`   transcript score with the same rank among unrelated pairs as tau has among page scores: ${q(sTr, rank).toFixed(2)} (tau ${(q(sTr, rank) - PARAMS.tau).toFixed(2)}): the upper anchor for TR_NEUTRAL`);
const fin = { card, cc: await build({}, 'card+channel'), w: await build({ useTranscript: false }, 'watch'), wt2: await build({}, 'watch+transcript') };
const rate = (sc) => { let a = 0, b = 0, t = 0; for (const v of data.videos) for (const p of NP) { t++; const e = sc.explain(v, p); if (e.score >= PARAMS.tau) a++; if (e.channelBand || e.transcriptBand) b++; } return `${(100 * a / t).toFixed(2)}% at or above tau, ${(100 * b / t).toFixed(1)}% inside the band`; };
console.log(`   unrelated pairs per tier: card ${rate(fin.card)} | card+channel ${rate(fin.cc)} | watch ${rate(fin.w)} | watch+transcript ${rate(fin.wt2)}`);
console.log(`   channel band: a card below tau − CH_BAND would need a profile ≥ tau + CH_BAND + CH_BIAS = ${(PARAMS.tau + PARAMS.CH_BAND + PARAMS.CH_BIAS).toFixed(2)} to cross; share of unrelated profiles that high: ${(100 * above(sProf, PARAMS.tau + PARAMS.CH_BAND + PARAMS.CH_BIAS)).toFixed(2)}%`);

// 5. TR_NEUTRAL: the offset below tau at which the second opinion promotes as many unlabeled pairs as it demotes
//    (development videos × the development phrasings as typed topics; still no labels)
const devPhrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
console.log('5. second opinion on the unlabeled development pairs (videos × typed topics): promoted across tau / demoted across tau');
for (const off of [0.1, 0.2, 0.3, 0.35, 0.4, 0.5, 0.6, 0.8]) {
  const sc = await build({ TR_NEUTRAL: PARAMS.tau - off }, 'watch+transcript', devPhrases);
  let up = 0, down = 0;
  for (const v of data.videos) for (const p of devPhrases) { const e = sc.explain(v, p); if (e.base < PARAMS.tau && e.score >= PARAMS.tau) up++; if (e.base >= PARAMS.tau && e.score < PARAMS.tau) down++; }
  console.log(`   TR_NEUTRAL = tau − ${off.toFixed(2)}: +${up} / −${down}${Math.abs(PARAMS.tau - off - PARAMS.TR_NEUTRAL) < 1e-9 ? '   ← final.mjs' : ''}`);
}
console.log(`reference constants: crowd floor ${card.crowdFloor.toFixed(4)} (quantile ${PARAMS.CROWD_FLOOR_Q} of the crowd of the 123 reference titles)`);
