/**
 * The slider problem found in v3 (channel lift hurts at loose thresholds, transcript hurts at strict ones) and
 * candidate fixes, with the verifier's implementation (bands centred on the threshold in force).
 *   chanOff: subtracted from the channel profile c;  trOff: added to the transcript score t.
 * Also: skipping the channel request in blocklist-only mode.
 */
import { loadKB, loadSplit } from '../../../lib/run.mjs';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { resolve } from '../final.mjs';
import { LEXICON, allPhrases, f, f1At, fold, mean, norm, personasAt, sg, specScorer, tasksOf } from './vlib.mjs';

const data = loadSplit('dev');
const kb = loadKB();
const phrases = allPhrases(data.topics);
await embedAll([...phrases, ...LEXICON.flatMap((e) => e.names)]);
const P = phrases.map((p) => ({ p, v: E(p), n: norm(p), fo: fold(p) }));
const kbExact = (e) => [e.name, ...(e.aliases ?? [])].some((l) => P.some((x) => norm(l) === x.n || fold(l) === x.fo));
const lexHit = (e) => e.names.some((n) => P.some((x) => n.toLowerCase() === x.p.toLowerCase() || dot(E(n), x.v) >= 0.85));
const REGIMES = { known: {}, 'unknown (strict)': { kbFilter: (e) => !kbExact(e), lexicon: (e) => !lexHit(e) } };
const TAUS = [3.0, 3.2, 3.4, 3.5, 3.6, 3.8, 4.0];

async function tier(options, name, tau) {
  const score = await specScorer({ ...options, P: { ...(options.P ?? {}), tau } })({ videos: data.videos, phrases, tier: name, channels: data.channels, kb });
  const p = personasAt(score, data, resolve, tau);
  return { f1: f1At(tasksOf(score, data), tau), acc: p.accuracy, rows: p.perPersona };
}

for (const [regime, ro] of Object.entries(REGIMES)) {
  console.log(`\n=== ${regime}: gain of each close call over not fetching, by threshold (F1 at tau / persona accuracy) ===`);
  console.log(`${'variant'.padEnd(34)} ${TAUS.map((t) => `tau ${t.toFixed(1)}`.padEnd(13)).join(' ')}`);
  const base = {};
  for (const tau of TAUS) base[tau] = { card: await tier(ro, 'card', tau), watch: await tier(ro, 'watch', tau) };
  console.log(`${'card (no fetch), F1 / acc'.padEnd(34)} ${TAUS.map((t) => `${f(base[t].card.f1)} /${f(base[t].card.acc)}`.padEnd(13)).join(' ')}`);
  for (const [name, P2] of [['channel, as specified', {}], ['channel, c − 0.2', { chanOff: 0.2 }], ['channel, c − 0.4', { chanOff: 0.4 }], ['channel, c − 0.6', { chanOff: 0.6 }], ['channel, c − 0.8', { chanOff: 0.8 }]]) {
    const cells = []; for (const tau of TAUS) { const r = await tier({ ...ro, P: P2 }, 'card+channel', tau); cells.push(`${sg(r.f1 - base[tau].card.f1)} /${sg(r.acc - base[tau].card.acc)}`.padEnd(13)); }
    console.log(`${name.padEnd(34)} ${cells.join(' ')}`);
  }
  console.log(`${'watch (no fetch), F1 / acc'.padEnd(34)} ${TAUS.map((t) => `${f(base[t].watch.f1)} /${f(base[t].watch.acc)}`.padEnd(13)).join(' ')}`);
  for (const [name, P2] of [['transcript, as specified', {}], ['transcript, t + 0.15', { trOff: 0.15 }], ['transcript, t + 0.3', { trOff: 0.3 }], ['transcript, t + 0.45', { trOff: 0.45 }], ['transcript, t + 0.6', { trOff: 0.6 }]]) {
    const cells = []; for (const tau of TAUS) { const r = await tier({ ...ro, P: P2 }, 'watch+transcript', tau); cells.push(`${sg(r.f1 - base[tau].watch.f1)} /${sg(r.acc - base[tau].watch.acc)}`.padEnd(13)); }
    console.log(`${name.padEnd(34)} ${cells.join(' ')}`);
  }
}

console.log('\n=== skipping the channel request when the "Show me" list is empty (tau 3.5, known topics) ===');
{
  const card = await tier({}, 'card', 3.5), chan = await tier({}, 'card+channel', 3.5);
  const mix = chan.rows.map((r, i) => (r.allow.length ? r : card.rows[i]));
  const acc = (rows) => mean(rows.map((r) => r.accuracy)), hid = (rows) => mean(rows.filter((r) => r.shouldShow > 0).map((r) => r.wronglyHidden)), sh = (rows) => mean(rows.map((r) => r.wronglyShown));
  for (const [name, rows] of [['card', card.rows], ['card+channel, as specified', chan.rows], ['card+channel, no fetch in blocklist-only mode', mix]]) console.log(`  ${name.padEnd(46)} persona ${f(acc(rows))} / shown ${f(sh(rows))} / hidden ${f(hid(rows))}   blocklist-only personas: ${f(acc(rows.filter((r) => !r.allow.length)))}`);
}
