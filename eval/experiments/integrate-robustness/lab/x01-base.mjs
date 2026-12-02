// Stage 1: the static base (topics × calibration × fields), no close-call evidence. Tuned-threshold views only.
import { makeScorerWith } from './engine.mjs';
import { build, tasksOf, summarize, personas, p1, phrases } from './kit.mjs';

const off = { channel: false, transcript: false };
const variants = [
  ['z  lexicon            (baseline card)', { ...off, calib: 'z', kb: false, handicap: 0.5 }],
  ['z  lexicon+KB', { ...off, calib: 'z', handicap: 0.5 }],
  ['csls lexicon', { ...off, kb: false }],
  ['csls lexicon+KB', { ...off }],
  ['csls name only', { ...off, kb: false, lexicon: false }],
  ['csls KB only', { ...off, lexicon: false }],
];
for (const tier of ['card', 'watch']) {
  console.log(`\n== ${tier}`);
  for (const [name, cfg] of variants) {
    for (const h of tier === 'watch' ? [0, 0.25, 0.5, 0.75] : [0.5]) {
      const sc = await build(makeScorerWith({ ...cfg, handicap: h }), tier);
      const tasks = tasksOf(sc);
      const s = summarize(tasks);
      const P = personas(sc, { tau: s.tau, margin: 0 });
      const ph = [0, 1, 2].map((i) => summarize(tasks.filter((t) => t.phrasing === i)).macroF1);
      console.log(`${name.padEnd(40)} h=${h} mAP ${p1(s.mAP)} F1* ${p1(s.macroF1)} tau* ${s.tau.toFixed(2)} cv ${p1(s.cv)} cvAll ${p1(s.splitF1)} loto ${p1(s.loto)} tauLOTO ${s.lotoTauRange.map((x) => x.toFixed(2)).join('..')} | ownF1 ph ${ph.map(p1).join(' ')} | acc@tau* ${p1(P.acc)} sh ${p1(P.shown)} hid ${p1(P.hidden)} A ${p1(P.A.acc)} B ${p1(P.B.acc)}`);
    }
  }
}
