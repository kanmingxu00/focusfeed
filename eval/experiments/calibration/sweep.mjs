// Runs the comparison table. Usage: node eval/experiments/calibration/sweep.mjs [regex filter on variant names] [--tiers card,watch] [--per-topic]
import { buildContext } from './common.mjs';
import { HEADER, evaluate, makeArgs, perTopic, row } from './evalkit.mjs';
import { VARIANTS } from './variants.mjs';

const args = process.argv.slice(2);
const tiers = args.includes('--tiers') ? args[args.indexOf('--tiers') + 1].split(',') : ['card', 'watch'];
const filter = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--tiers');
const names = Object.keys(VARIANTS).filter((n) => !filter || new RegExp(filter).test(n));

for (const tier of tiers) {
  const ctx = await buildContext(makeArgs(tier));
  console.log(`\n--- ${tier} ---\n${HEADER}`);
  for (const name of names) {
    const r = evaluate(VARIANTS[name](ctx));
    console.log(row(name, r));
    if (args.includes('--per-topic')) {
      for (const { topic, rows } of perTopic(r)) console.log(`      ${topic.padEnd(18)} ${rows.map((x) => `${x.phrase.slice(0, 22).padEnd(22)} F1 ${(x.f1 * 100).toFixed(0).padStart(3)} / oracle ${(x.oracle * 100).toFixed(0).padStart(3)} @ ${x.oracleTau.toFixed(2)}`).join('  |  ')}`);
      console.log(`      global tau ${r.tau.toFixed(3)}`);
    }
  }
}
