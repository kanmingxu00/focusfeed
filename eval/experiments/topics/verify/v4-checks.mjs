// (a) Is "<phrase>: <term>" just a lower term weight in disguise?   (b) Label-free check of the 0.58 cut-off on
// knowledge-base self-retrieval (hide one alias, query with it).   (c) Individual decisions read by hand.
import { E, dot } from '../../../lib/embed.mjs';
import { loadKB } from '../../../lib/run.mjs';
import { HEADER, dev, kbIndex, makeScorerV, mean, measure, norm } from './vlib.mjs';

const data = dev();
const kb = loadKB();
const section = (s) => process.argv.length <= 2 || process.argv.includes(s);

if (section('a')) {
  console.log(HEADER);
  for (const w of [0.3, 0.45, 0.6]) for (const tier of ['card', 'watch']) await measure(`plain terms, w ${w}`, makeScorerV({ form: 'plain', termWeight: w }), tier);
  for (const tier of ['card', 'watch']) await measure('ctx terms, w 0.6', makeScorerV({ termWeight: 0.6 }), tier);
}

if (section('b')) {
  const index = await kbIndex(kb);
  const unit = (vs) => { const o = new Float32Array(384); for (const v of vs) for (let i = 0; i < 384; i++) o[i] += v[i]; let n = 0; for (let i = 0; i < 384; i++) n += o[i] * o[i]; n = Math.sqrt(n) || 1; for (let i = 0; i < 384; i++) o[i] /= n; return o; };
  const rows = []; // { right: sim to own entry (alias hidden), rightIsTop, bestOther }
  for (const x of index.entries) {
    const e = kb[x.id];
    for (const alias of e.aliases) {
      const labels = x.labels.filter((l) => l !== alias);
      const L = unit(labels.map(E)), C = unit([...labels, ...e.terms, ...e.examples].map(E));
      const v = E(alias);
      const own = 0.5 * dot(v, L) + 0.5 * dot(v, C);
      let other = -1, otherName = '';
      for (const y of index.entries) { if (y.id === x.id) continue; const s = 0.5 * dot(v, y.L) + 0.5 * dot(v, y.C); if (s > other) { other = s; otherName = y.name; } }
      rows.push({ alias, name: x.name, own, other, otherName });
    }
  }
  console.log(`\nself-retrieval over ${rows.length} hidden aliases: right entry is top-1 for ${(100 * mean(rows.map((r) => (r.own > r.other ? 1 : 0)))).toFixed(1)}%`);
  console.log('cutoff | known under another wording: right entry adopted / wrong entry adopted / none | entry absent: a neighbour is inherited');
  for (const c of [0.4, 0.5, 0.58, 0.66, 0.72, 0.8]) {
    const right = mean(rows.map((r) => (r.own > r.other && r.own >= c ? 1 : 0)));
    const wrong = mean(rows.map((r) => (r.other >= r.own && r.other >= c ? 1 : 0)));
    const inherit = mean(rows.map((r) => (r.other >= c ? 1 : 0)));
    console.log(`  ${c.toFixed(2)} | ${(100 * right).toFixed(1).padStart(5)}% / ${(100 * wrong).toFixed(1).padStart(5)}% / ${(100 * (1 - right - wrong)).toFixed(1).padStart(5)}% | ${(100 * inherit).toFixed(1)}%`);
  }
  // can similarity tell "right entry" from "best neighbour of an absent entry"? (AUC)
  const pos = rows.filter((r) => r.own > r.other).map((r) => r.own), neg = rows.map((r) => r.other);
  let wins = 0, n = 0; for (let i = 0; i < pos.length; i += 3) for (let j = 0; j < neg.length; j += 7) { n++; wins += pos[i] > neg[j] ? 1 : pos[i] === neg[j] ? 0.5 : 0; }
  console.log(`AUC of similarity for right entry vs. best neighbour when absent: ${(wins / n).toFixed(2)}`);
}

if (section('c')) {
  const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
  const score = await makeScorerV()({ videos: data.videos, phrases, tier: 'card', channels: data.channels, kb });
  const tau = 3.12; // the recommended scorer's own best global threshold on dev cards (measurement, not part of the scorer)
  const show = (phrase, key, pick) => {
    const rows = data.videos.map((v) => ({ v, truth: v.labels?.[key] ?? 'no', ...score.explain(v, phrase) })).filter((r) => r.truth !== 'borderline');
    console.log(`\n"${phrase}"  → entry ${rows[0].entry}`);
    for (const r of pick(rows)) console.log(`   ${r.score >= tau ? 'SHOW' : 'hide'} ${r.score.toFixed(2).padStart(6)} (name ${r.name.toFixed(2)}, best term ${Number.isFinite(r.term) ? r.term.toFixed(2) : '—'}) truth=${r.truth.padEnd(3)} ${r.v.title.slice(0, 62).padEnd(62)} — ${r.v.channel.slice(0, 16).padEnd(16)} ${r.via ? `via "${r.via}"` : 'via the name'}`);
  };
  const errors = (rows) => [...rows.filter((r) => r.truth === 'no' && r.score >= tau).sort((a, b) => b.score - a.score).slice(0, 4), ...rows.filter((r) => r.truth === 'yes' && r.score < tau).sort((a, b) => a.score - b.score).slice(0, 4)];
  const nearTau = (rows) => rows.sort((a, b) => Math.abs(a.score - tau) - Math.abs(b.score - tau)).slice(0, 6);
  const top = (rows) => rows.sort((a, b) => b.score - a.score).slice(0, 5);
  show('system design', 'system-design', nearTau);
  show('NBA', 'basketball', errors);
  show('learn Mandarin', 'learn-chinese', errors);
  show('tech commentary', 'tech-news', top);
  show('tech commentary', 'tech-news', errors);
  show('personal finance', 'personal-finance', errors);
  show('mukbang', 'mukbang', nearTau);
  show('programming tutorials', 'programming', errors);
  show('guitar', 'guitar', nearTau);
  // error counts by cause at tau: wrongly shown via a term whose name score alone would have hidden the video
  let fpTerm = 0, fpName = 0, tpTerm = 0, tpName = 0, fn = 0;
  for (const t of data.topics) for (const p of t.phrasings) for (const v of data.videos) {
    const truth = v.labels?.[t.key] ?? 'no'; if (truth === 'borderline') continue;
    const x = score.explain(v, p); const shown = x.score >= tau; const byName = x.name >= tau;
    if (shown && truth === 'no') (byName ? fpName++ : fpTerm++);
    if (shown && truth === 'yes') (byName ? tpName++ : tpTerm++);
    if (!shown && truth === 'yes') fn++;
  }
  console.log(`\nat tau ${tau} on cards (36 phrases × videos): shown correctly ${tpName + tpTerm} (${tpTerm} only thanks to a term), shown wrongly ${fpName + fpTerm} (${fpTerm} only because of a term), missed ${fn}`);
}
