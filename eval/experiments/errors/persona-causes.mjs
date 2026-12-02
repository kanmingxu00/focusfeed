// Why does a persona see a wrong decision? Splits persona-level errors (cross-validated thresholds)
// into: the allow topic missed the video, the block topic wrongly fired on it, the allow topic
// wrongly fired, or the block topic missed. (Labels are used for measurement only.)
import { fileURLToPath } from 'node:url';
import { makeBaselineScorer, resolve } from '../../lib/baseline.mjs';
import { expected, withPhrasings } from '../../lib/personas.mjs';
import { evaluateTier, loadSplit } from '../../lib/run.mjs';

export async function personaCauses(name, make, tier, options = {}) {
  const data = loadSplit('dev');
  const r = await evaluateTier(make, tier, data, options);
  const resolver = options.resolve ?? resolve;
  const paramsFor = Object.fromEntries((r.personas.folds ?? []).map((f) => [f.testedOn, f.params]));
  const c = { hidden_allowMiss: 0, hidden_blockOverreach: 0, hidden_blocklistOnly: 0, shown_allowFalse: 0, shown_blockMiss: 0, shown_blocklistOnlyMiss: 0, total: 0 };
  const pairs = {};
  for (const persona of withPhrasings(data.personas, data.topics)) {
    const params = options.params ?? paramsFor[persona.half];
    for (const v of data.videos) {
      const want = expected(v, persona);
      if (want === 'borderline') continue;
      c.total++;
      const allow = persona.allowPhrases.map((p) => r.score(v, p)), block = persona.blockPhrases.map((p) => r.score(v, p));
      const shown = resolver({ allow, block }, params);
      if (shown === (want === 'show')) continue;
      if (!shown) {
        if (persona.allow.length === 0) c.hidden_blocklistOnly++;
        else if (resolver({ allow, block: [] }, params)) { c.hidden_blockOverreach++; const k = `${persona.allowPhrases.join('+')} ✗ ${persona.blockPhrases.join('+')}`; pairs[k] = (pairs[k] ?? 0) + 1; }
        else c.hidden_allowMiss++;
      } else if (persona.allow.length === 0) c.shown_blocklistOnlyMiss++;
      else if (persona.block.some((k) => v.labels?.[k] === 'yes')) c.shown_blockMiss++;
      else c.shown_allowFalse++;
    }
  }
  console.log(`${name} @${tier}: decisions ${c.total} | wrongly hidden: allow topic missed ${c.hidden_allowMiss}, block topic over-reached ${c.hidden_blockOverreach}, blocklist-only false block ${c.hidden_blocklistOnly} | wrongly shown: allow topic false match ${c.shown_allowFalse}, block topic missed (with allow) ${c.shown_blockMiss}, blocklist-only miss ${c.shown_blocklistOnlyMiss}`);
  if (options.pairs) for (const [k, n] of Object.entries(pairs).sort((a, b) => b[1] - a[1])) console.log(`     ${n}  ${k}`);
  return c;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) for (const tier of ['card', 'watch']) await personaCauses('baseline', makeBaselineScorer, tier, { pairs: true });
