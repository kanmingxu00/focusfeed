// Lab 10: transcript side across slider positions (band recentred on the slider's tau, neutral fixed at 3.5).
import { evalTier, merge } from './pipe.mjs';
import { FINAL_P, FINAL_ST } from './cmp.mjs';
import { f1 } from './evalkit.mjs';
console.log('tau   ' + ['off', 'both', 'above only', 'below only', 'above; below needs t≥tau+1'].map((x) => x.padEnd(22)).join(' | ') + '  [F1@τ acc errs shown hidden]');
for (const tau of [3.0, 3.2, 3.4, 3.5, 3.6, 3.8, 4.0, 4.2, 4.5]) {
  const cells = [];
  for (const patch of [{ transcript: { on: false } }, {}, { transcript: { below: 0 } }, { transcript: { above: 0 } }]) {
    const r = await evalTier('watch+transcript', FINAL_ST, merge(merge(FINAL_P, { tau }), patch));
    cells.push(`${f1(r.fixedF1)} ${f1(r.persona.accuracy)} ${String(r.persona.errors).padStart(3)} ${f1(r.persona.wronglyShown, 4)} ${f1(r.persona.wronglyHidden, 4)}`.padEnd(22));
  }
  console.log(`${tau.toFixed(1)}  ` + cells.join(' | '));
}
