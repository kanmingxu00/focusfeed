// Exploration: does "a rival KB topic beats the user's topic by a margin" separate sibling false
// positives from true positives? (Labels used for measurement only.)
import { fieldsFor } from '../../lib/data.mjs';
import { E, dot, embedAll, centroid } from '../../lib/embed.mjs';
import { loadKB, loadSplit } from '../../lib/run.mjs';
import { matchKB } from './scorer.mjs';

const tier = process.argv[2] ?? 'card';
const data = loadSplit('dev');
const kb = loadKB();
const textOf = (v) => { const f = fieldsFor(v, tier, data.channels); return `${f.title.replace(/\s+/g, ' ').trim()} — ${f.channel.replace(/\s+/g, ' ').trim()}`; };
await embedAll([...kb.flatMap((k) => [k.name, ...k.aliases, ...k.terms, ...k.examples]), ...data.videos.map(textOf), ...data.topics.flatMap((t) => t.phrasings)]);
const anchorsOf = (k) => [k.name, ...k.aliases, ...k.terms, ...k.examples].map(E);
const kbA = kb.map(anchorsOf);
const kbC = kbA.map(centroid);
// per video: max-anchor similarity and centroid similarity to every KB topic
const perVideo = new Map(data.videos.map((v) => {
  const x = E(textOf(v));
  return [v.videoId, { max: kbA.map((as) => Math.max(...as.map((a) => dot(x, a)))), cen: kbC.map((c) => dot(x, c)), x }];
}));
const rows = [];
for (const topic of data.topics) for (const phrase of topic.phrasings) {
  const own = matchKB(phrase, kb, { minSim: 0.7, maxTopics: 1 });
  const ownIdx = new Set(own.map((m) => kb.indexOf(m.topic)));
  for (const v of data.videos) {
    const label = v.labels?.[topic.key] ?? 'no';
    if (label === 'borderline') continue;
    const pv = perVideo.get(v.videoId);
    const nameSim = dot(pv.x, E(phrase));
    let ownMax = nameSim, ownCen = nameSim;
    for (const i of ownIdx) { ownMax = Math.max(ownMax, pv.max[i]); ownCen = Math.max(ownCen, pv.cen[i]); }
    let rMax = { s: -1, i: -1 }, rCen = { s: -1, i: -1 };
    kb.forEach((_, i) => { if (ownIdx.has(i)) return; if (pv.max[i] > rMax.s) rMax = { s: pv.max[i], i }; if (pv.cen[i] > rCen.s) rCen = { s: pv.cen[i], i }; });
    rows.push({ topic: topic.key, phrase, label, v, nameSim, ownMax, ownCen, dMax: rMax.s - ownMax, dCen: rCen.s - ownCen, rMax: kb[rMax.i].name, rCen: kb[rCen.i].name });
  }
}
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
const show = (name, xs) => console.log(`${name.padEnd(34)} n=${String(xs.length).padStart(5)}  q10 ${q(xs, 0.1).toFixed(2)} q25 ${q(xs, 0.25).toFixed(2)} q50 ${q(xs, 0.5).toFixed(2)} q75 ${q(xs, 0.75).toFixed(2)} q90 ${q(xs, 0.9).toFixed(2)}`);
const pos = rows.filter((r) => r.label === 'yes');
const sibs = rows.filter((r) => r.label === 'no' && r.ownMax >= 0.45); // negatives that look similar
show('positives  dMax (rival − own)', pos.map((r) => r.dMax));
show('look-alike negatives dMax', sibs.map((r) => r.dMax));
show('positives  dCen', pos.map((r) => r.dCen));
show('look-alike negatives dCen', sibs.map((r) => r.dCen));
for (const t of data.topics) { show(`  pos ${t.key} dMax`, pos.filter((r) => r.topic === t.key).map((r) => r.dMax)); show(`  neg ${t.key} dMax`, sibs.filter((r) => r.topic === t.key).map((r) => r.dMax)); }
console.log('\npositives with the largest rival margin (would be falsely rejected):');
for (const r of [...pos].sort((a, b) => b.dMax - a.dMax).slice(0, 45)) console.log(`  d=${r.dMax.toFixed(2)} own ${r.ownMax.toFixed(2)} | ${r.phrase} ← rival "${r.rMax}" | ${r.v.title.slice(0, 60)}`);
console.log('\nlook-alike negatives with the smallest rival margin (would survive):');
for (const r of [...sibs].sort((a, b) => a.dMax - b.dMax).slice(0, 30)) console.log(`  d=${r.dMax.toFixed(2)} own ${r.ownMax.toFixed(2)} | ${r.phrase} ← rival "${r.rMax}" | ${r.v.title.slice(0, 60)} ${JSON.stringify(r.v.labels)}`);
