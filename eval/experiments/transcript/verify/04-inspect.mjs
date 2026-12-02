// Per-persona effect, request rate per watch page, hand-readable flips, token counts of chunks, music / non-English / no-transcript populations.
import { join } from 'node:path';
import { ROOT } from '../../../lib/embed.mjs';
import { expected, withPhrasings } from '../../../lib/personas.mjs';
import { DATA, buildTables, rule, evalScore, cleanTranscript, distinctWords, meanOf } from './lib.mjs';

const tb = await buildTables({ rec: {} });
const t = tb.t('rec');
const rec = (v, p) => rule(tb.w(v, p), t(v, p));
const { videos, topics, personas } = DATA;
const P = (x) => (x * 100).toFixed(1);

console.log('== per persona accuracy (cross-validated params), watch -> recommended, averaged over 3 phrasings');
const a = await evalScore(tb.w), b = await evalScore(rec);
for (const p of personas) {
  const f = (m, field) => meanOf(m.raw.personas.perPersona.filter((x) => x.persona === p.name).map((x) => x[field]));
  console.log(`  ${p.name.padEnd(24)} ${p.half}  acc ${P(f(a, 'accuracy'))} -> ${P(f(b, 'accuracy'))}   shown ${P(f(a, 'wronglyShown'))} -> ${P(f(b, 'wronglyShown'))}   hidden ${P(f(a, 'wronglyHidden'))} -> ${P(f(b, 'wronglyHidden'))}`);
}
const nErr = (m) => m.raw.personas.perPersona.reduce((s, x) => s + x.errors.length, 0);
console.log(`  persona errors total: ${nErr(a)} -> ${nErr(b)};  persona folds: ${JSON.stringify(b.raw.personas.folds)}`);

console.log('== request rate: share of watch pages where some allow/block topic has |w - 2.8| < 1 (and above-only), per persona variant');
const variants = withPhrasings(personas, topics);
const rate = (lo, hi) => variants.map((pv) => videos.filter((v) => [...pv.allowPhrases, ...pv.blockPhrases].some((ph) => { const w = tb.w(v, ph); return w >= lo && w < hi; })).length / videos.length);
const r1 = rate(1.8, 3.8), r2 = rate(2.8, 3.8);
console.log(`  both sides: mean ${P(meanOf(r1))}% (min ${P(Math.min(...r1))}, max ${P(Math.max(...r1))});  above only: mean ${P(meanOf(r2))}% (max ${P(Math.max(...r2))})`);

console.log('== flips at fixed threshold 2.8 (video x topic-phrasing decisions, borderline excluded)');
const flips = { fixed: [], rescued: [], broken: [], lost: [] }; let total = 0, consulted = 0;
for (const topic of topics) for (const ph of topic.phrasings) for (const v of videos) {
  const lab = v.labels?.[topic.key] ?? 'no'; if (lab === 'borderline') continue; total++;
  const w = tb.w(v, ph), x = t(v, ph), s = rec(v, ph); if (s !== w) consulted++;
  if ((w >= 2.8) === (s >= 2.8)) continue;
  const rowx = { v, ph, topic: topic.key, w, t: x, s };
  if (w >= 2.8 && lab === 'no') flips.fixed.push(rowx); else if (w >= 2.8) flips.lost.push(rowx); else if (lab === 'yes') flips.rescued.push(rowx); else flips.broken.push(rowx);
}
console.log(`  decisions ${total}, score changed ${consulted} (${P(consulted / total)}%), fixed ${flips.fixed.length}, rescued ${flips.rescued.length}, broken ${flips.broken.length}, lost ${flips.lost.length}`);
const bestAnchor = (v, ph) => { const texts = tb.texts('rec', v); return texts.length; };
for (const kind of ['fixed', 'rescued', 'broken', 'lost']) {
  console.log(`  -- ${kind}`);
  const seen = new Set();
  for (const f of flips[kind]) {
    const key = `${f.v.videoId}|${f.topic}`; if (seen.has(key)) continue; seen.add(key); if (seen.size > 7) break;
    const fields = tb.fieldsOf.get(f.v.videoId);
    console.log(`     [${f.topic} / "${f.ph}"] w ${f.w.toFixed(2)} t ${f.t.toFixed(2)} -> ${f.s.toFixed(2)} | "${fields.title.slice(0, 70)}" (${fields.channel}) | labels ${JSON.stringify(f.v.labels ?? {})}`);
    console.log(`         transcript: ${cleanTranscript(fields.transcript).slice(0, 170)}`);
  }
}

console.log('== populations');
const raw = (v) => tb.fieldsOf.get(v.videoId).transcript ?? '';
const none = videos.filter((v) => !raw(v).trim()), unusable = videos.filter((v) => raw(v).trim() && !tb.texts('rec', v).length);
console.log(`  no transcript ${none.length}, captions but unusable ${unusable.length}, usable ${videos.length - none.length - unusable.length}`);
for (const v of unusable) console.log(`     unusable: "${v.title.slice(0, 60)}" distinct ${distinctWords(cleanTranscript(raw(v)).slice(0, 1800))} raw ${raw(v).length} chars: ${cleanTranscript(raw(v)).slice(0, 80)}`);
const dw = videos.filter((v) => tb.texts('rec', v).length).map((v) => distinctWords(cleanTranscript(raw(v)).slice(0, 1800))).sort((x, y) => x - y);
console.log(`  distinct words among usable: min ${dw[0]}, 5th pct ${dw[Math.floor(dw.length * 0.05)]}, median ${dw[dw.length >> 1]}; lowest ten ${dw.slice(0, 10).join(',')}`);
const nonAscii = (s) => (s.match(/[^\x00-\x7F]/g) ?? []).length / Math.max(1, s.length);
const foreign = videos.filter((v) => tb.texts('rec', v).length && nonAscii(tb.texts('rec', v).join(' ')) > 0.05);
console.log(`  usable transcripts with >5% non-ASCII characters: ${foreign.length}`);
for (const v of foreign) { const best = topics.map((tp) => ({ k: tp.key, w: Math.max(...tp.phrasings.map((ph) => tb.w(v, ph))), t: Math.max(...tp.phrasings.map((ph) => t(v, ph))) })).sort((x, y) => y.t - x.t)[0]; console.log(`     "${v.title.slice(0, 55)}" labels ${JSON.stringify(v.labels ?? {})} best transcript topic ${best.k} t ${best.t.toFixed(2)} (w ${best.w.toFixed(2)}): ${tb.texts('rec', v)[0].slice(0, 60)}`); }
const music = videos.filter((v) => tb.fieldsOf.get(v.videoId).category === 'Music');
console.log(`  category Music: ${music.length}, with captions ${music.filter((v) => raw(v).trim()).length}, usable ${music.filter((v) => tb.texts('rec', v).length).length}`);
let musicFlips = 0; for (const v of music) for (const tp of topics) for (const ph of tp.phrasings) { const w = tb.w(v, ph), s = rec(v, ph); if ((w >= 2.8) !== (s >= 2.8)) { musicFlips++; console.log(`     music flip: "${v.title.slice(0, 50)}" ${ph} w ${w.toFixed(2)} -> ${s.toFixed(2)} label ${v.labels?.[tp.key] ?? 'no'}`); } }
console.log(`  flips among Music videos at 2.8: ${musicFlips}`);

console.log('== word pieces per chunk (model limit: brief says 256, harness tokenizer_config says 512)');
const { AutoTokenizer, env } = await import('@huggingface/transformers');
env.allowRemoteModels = false; env.localModelPath = join(ROOT, 'public/models/');
const tok = await AutoTokenizer.from_pretrained('Xenova/all-MiniLM-L6-v2');
const counts = [];
for (const v of videos) for (const c of tb.texts('rec', v)) counts.push({ n: tok.encode(c).length, v });
counts.sort((x, y) => x.n - y.n);
console.log(`  chunks ${counts.length}: median ${counts[counts.length >> 1].n}, 95th ${counts[Math.floor(counts.length * 0.95)].n}, max ${counts.at(-1).n}; over 256: ${counts.filter((x) => x.n > 256).length} chunks in ${new Set(counts.filter((x) => x.n > 256).map((x) => x.v.videoId)).size} videos`);
