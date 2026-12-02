// Null gap (terms − name only) as a function of the number and form of term anchors; label-free.
import { LEXICON } from '../../../../src/engine/lexicon.ts';
import { makeScorerWith } from './engine.mjs';
import { data } from './kit.mjs';
import { nullCtx, nullPhrases, quantile, sortNum } from './null.mjs';

const off = { channel: false, transcript: false };
const QS = [0.5, 0.9, 0.95, 0.98, 0.99, 0.995, 0.999];
async function gap(name, NP, cfg) {
  const nameOnly = await makeScorerWith({ ...off, kb: false, lexicon: false })(nullCtx('card', NP));
  const sc = await makeScorerWith({ ...off, ...cfg })(nullCtx('card', NP));
  const withTerms = NP.filter((p) => sc.models.get(p).anchors.length > 1);
  const base = sortNum(data.videos.flatMap((v) => withTerms.map((p) => nameOnly(v, p))));
  const s = sortNum(data.videos.flatMap((v) => withTerms.map((p) => sc(v, p))));
  console.log(`${name.padEnd(34)} topics ${String(withTerms.length).padStart(3)}  ${QS.map((q) => `p${(q * 100).toFixed(1)} ${(quantile(s, q) - quantile(base, q)).toFixed(2)}`).join('  ')}`);
}
const NP = nullPhrases(300, 7);
for (const n of [1, 2, 3, 6, 9, 12, 16]) await gap(`KB ctx terms, first ${n}`, NP, { lexicon: false, maxTerms: n });
for (const n of [3, 6, 12]) await gap(`KB plain terms, first ${n}`, NP, { lexicon: false, maxTerms: n, kbTermForm: 'plain' });
const LEX = LEXICON.map((e) => e.names[0]);
await gap('lexicon topics (5-6 plain terms)', LEX, { kb: false });
await gap('second seed: KB ctx all terms', nullPhrases(300, 99), { lexicon: false });
for (const hint of [0.4, 0.6, 0.8]) await gap(`KB ctx all terms, hint ${hint}`, NP, { lexicon: false, hint });
