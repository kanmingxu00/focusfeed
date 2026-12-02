// Default-threshold check on final.mjs itself: F1 and persona metrics at each fixed tau (bands centred on it), known and unknown topics.
import { evaluatePersonas, prf } from '../../../lib/metrics.mjs';
import { loadKB, loadSplit } from '../../../lib/run.mjs';
import { makeScorerWith, resolve } from '../final.mjs';
const data = loadSplit('dev'), kb = loadKB();
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const TIERS = ['card', 'card+channel', 'watch', 'watch+transcript'];
const taus = [3.3, 3.4, 3.5, 3.6, 3.7, 3.8];
const extra = process.argv[2] ? JSON.parse(process.argv[2]) : {};
const p = (x) => (x * 100).toFixed(1).padStart(6);
for (const unknown of [false, true]) {
  const rows = { f: [], acc: [], shown: [], hidden: [] };
  for (const tier of TIERS) {
    const f = [], acc = [], shown = [], hidden = [];
    for (const tau of taus) {
      const raw = await makeScorerWith({ ...extra, unknown, tau })({ videos: data.videos, phrases, tier, channels: data.channels, kb });
      const memo = new Map(); const score = (v, ph) => { const k = v.videoId + '|' + ph; if (!memo.has(k)) memo.set(k, raw(v, ph)); return memo.get(k); };
      const fs = [];
      for (const topic of data.topics) { const usable = data.videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline'); const labels = usable.map((v) => v.labels?.[topic.key] === 'yes'); for (const ph of topic.phrasings) fs.push(prf(usable.map((v) => score(v, ph)), labels, tau).f1); }
      const pe = evaluatePersonas((video, persona) => resolve({ allow: persona.allowPhrases.map((x) => score(video, x)), block: persona.blockPhrases.map((x) => score(video, x)) }, { tau }), { videos: data.videos, topics: data.topics, personas: data.personas });
      f.push(mean(fs)); acc.push(pe.accuracy); shown.push(pe.wronglyShown); hidden.push(pe.wronglyHidden);
    }
    console.log(`${unknown ? 'unknown' : 'known  '} ${tier.padEnd(17)} F1 ${f.map(p).join('')} | acc ${acc.map(p).join('')} | shown ${shown.map(p).join('')} | hidden ${hidden.map(p).join('')}`);
    rows.f.push(f); rows.acc.push(acc); rows.shown.push(shown); rows.hidden.push(hidden);
  }
  const avg = (m) => taus.map((_, j) => mean(m.map((r) => r[j])));
  console.log(`${unknown ? 'unknown' : 'known  '} ${'MEAN'.padEnd(17)} F1 ${avg(rows.f).map(p).join('')} | acc ${avg(rows.acc).map(p).join('')} | shown ${avg(rows.shown).map(p).join('')} | hidden ${avg(rows.hidden).map(p).join('')}   (tau ${taus.join(', ')})`);
}
