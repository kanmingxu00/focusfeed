// Official harness report() numbers for the variants quoted in the verification verdict.
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { report } from '../../../lib/run.mjs';
import { data, KB, makeCsls } from './vlib.mjs';

await embedAll([...data.topics.flatMap((t) => t.phrasings), ...KB.flatMap((e) => [e.name, ...e.aliases])]);
// affinity by entry NAME: the harness passes a freshly loaded KB, so object identity cannot be used
const aff = new Map(KB.map((e) => [e.name, Math.max(...data.topics.flatMap((t) => t.phrasings).flatMap((p) => [e.name, ...e.aliases].map((a) => dot(E(p), E(a)))))]));
const dropKb = (rho) => (make) => (args) => { const kb = args.kb.filter((e) => aff.get(e.name) < rho); if (kb.length < 1000) throw new Error('KB filter removed too much'); return make({ ...args, kb }); };
const tiers = ['card', 'watch'];
if (!process.argv.includes('--kb-only')) {
await report('verify: independent re-implementation of best.mjs', makeCsls(), { tiers });
await report('verify: S2 ceiling from the 123 shipped reference titles (K=3) + crowd from KB names (K=10)', makeCsls({ background: 'ref', Kc: 3 }), { tiers });
await report('verify: crowd only (no ceiling)', makeCsls({ Wc: 0 }), { tiers });
}
await report('verify: best.mjs, KB without the 15 entries that exactly match a dev topic (rho .95)', dropKb(0.95)(makeCsls()), { tiers });
await report('verify: best.mjs, KB without entries within cosine .7 of any dev phrasing (77 entries)', dropKb(0.7)(makeCsls()), { tiers });
await report('verify: S2, KB without entries within cosine .7 of any dev phrasing', dropKb(0.7)(makeCsls({ background: 'ref', Kc: 3 })), { tiers });
for (const i of [0, 1, 2]) {
  // per phrasing index through the harness is done in 02-stress.mjs (evaluateScorer with phrasings [i])
}
