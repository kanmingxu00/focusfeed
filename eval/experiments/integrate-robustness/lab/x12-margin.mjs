// Blacklist rule on the final scale: vetoes by margin (useful = the video really is a blocked topic; false = it should be shown).
import { makeScorerWith } from './engine.mjs';
import { build, data, personas, p1, resolve } from './kit.mjs';
import { expected, withPhrasings } from '../../../lib/personas.mjs';

const TAU = 3.3875; // lab units (= 2.75 in final units)
const PV = withPhrasings(data.personas, data.topics).filter((p) => p.allow.length && p.block.length);
// extra synthetic carve-outs: every ordered pair of development topics that share at least one borderline/sibling relation is too few; use all pairs
const extra = [];
for (const a of data.topics) for (const b of data.topics) if (a !== b) for (const i of [0, 1, 2]) extra.push({ name: `${a.key}−${b.key}`, allow: [a.key], block: [b.key], phrasing: i, allowPhrases: [a.phrasings[i]], blockPhrases: [b.phrasings[i]] });
for (const tier of ['card', 'card+channel', 'watch', 'watch+transcript']) {
  const sc = await build(makeScorerWith({}), tier);
  console.log(`== ${tier}`);
  for (const [setName, set] of [['dev personas with both lists', PV], ['all 132 ordered topic pairs × 3 phrasings', extra]]) {
    for (const margin of [-0.25, 0, 0.1, 0.25, 0.5, 1]) {
      let useful = 0, falseV = 0, missed = 0, uv = new Set(), fv = new Set();
      for (const p of set) for (const v of data.videos) {
        const a = Math.max(...p.allowPhrases.map((x) => sc(v, x))), b = Math.max(...p.blockPhrases.map((x) => sc(v, x)));
        if (a < TAU) continue;
        const want = expected(v, p);
        const veto = b >= a - margin;
        if (veto && want === 'hide') { useful++; uv.add(v.videoId + p.name); }
        else if (veto && want === 'show') { falseV++; fv.add(v.videoId + p.name); }
        else if (!veto && want === 'hide' && p.block.some((k) => v.labels?.[k] === 'yes')) missed++;
      }
      console.log(`  ${setName.padEnd(44)} margin ${String(margin).padStart(5)}: useful vetoes ${String(useful).padStart(4)} (${uv.size} video×persona)  false ${String(falseV).padStart(4)} (${fv.size})  blocked-but-shown ${missed}`);
    }
  }
  for (const margin of [0, 0.1, 0.25, 0.5]) { const P = personas(sc, { tau: TAU, margin }); console.log(`  all personas, margin ${margin}: acc ${p1(P.acc)} shown ${p1(P.shown)} hidden ${p1(P.hidden)} | A ${p1(P.A.acc)} B ${p1(P.B.acc)}`); }
}
