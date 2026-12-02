// One threshold for cards and watch pages: fixed-tau curves by handicap and term offset (no close-call evidence).
import { makeScorerWith } from './engine.mjs';
import { build, tasksOf, summarize, personas, p1, f1At } from './kit.mjs';

const off = { channel: false, transcript: false };
const TAUS = [3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 4.0, 4.1, 4.2];
for (const termLog of [0.065, 0.105]) {
  const card = await build(makeScorerWith({ ...off, termLog }), 'card');
  const tc = tasksOf(card), sc = summarize(tc);
  console.log(`\n=== termLog ${termLog}: card tau* ${sc.tau.toFixed(2)} F1* ${p1(sc.macroF1)} cvAll ${p1(sc.splitF1)} mAP ${p1(sc.mAP)} | split taus p10/50/90 ${sc.splitTauQ.map((x) => x.toFixed(2)).join('/')}`);
  console.log(`  tau              ${TAUS.map((t) => t.toFixed(1).padStart(5)).join(' ')}`);
  console.log(`  card F1          ${TAUS.map((t) => p1(f1At(tc, t))).join(' ')}`);
  console.log(`  card acc         ${TAUS.map((t) => p1(personas(card, { tau: t, margin: 0 }).acc)).join(' ')}`);
  console.log(`  card hid         ${TAUS.map((t) => p1(personas(card, { tau: t, margin: 0 }).hidden)).join(' ')}`);
  console.log(`  card shown       ${TAUS.map((t) => p1(personas(card, { tau: t, margin: 0 }).shown)).join(' ')}`);
  for (const h of [0.15, 0.28, 0.4]) {
    const w = await build(makeScorerWith({ ...off, termLog, handicap: h }), 'watch');
    const tw = tasksOf(w), sw = summarize(tw);
    console.log(`  h=${h} watch tau* ${sw.tau.toFixed(2)} F1* ${p1(sw.macroF1)} cvAll ${p1(sw.splitF1)} mAP ${p1(sw.mAP)} split taus ${sw.splitTauQ.map((x) => x.toFixed(2)).join('/')}`);
    console.log(`    watch F1       ${TAUS.map((t) => p1(f1At(tw, t))).join(' ')}`);
    console.log(`    watch acc      ${TAUS.map((t) => p1(personas(w, { tau: t, margin: 0 }).acc)).join(' ')}`);
    console.log(`    card+watch F1  ${TAUS.map((t) => p1((f1At(tw, t) + f1At(tc, t)) / 2)).join(' ')}`);
  }
}
