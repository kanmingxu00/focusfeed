// V2: paired bootstrap, extra synthetic carve-out personas (other topic pairs), wide block lists,
// blocklist-only threshold, raw-cosine and KB-scorer checks (with and without the KB entries of the evaluated topics).
// node eval/experiments/blacklist/verify/v2-stress.mjs [baseline|kb|kb-removed|raw]
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { E, dot } from '../../../lib/embed.mjs';
import { makeScorer as makeKb, kbEntryFor } from '../scorer.mjs';
import { RULES, CARVE, BLOCK_ONLY, scoreTier, run, rows, makeRaw, fmt, p1, withPhrasings } from './vlib.mjs';

const which = process.argv[2] ?? 'baseline';
const mk = { baseline: makeBaselineScorer, kb: makeKb, 'kb-removed': makeKb, raw: makeRaw }[which];
// kb-removed: drop every KB entry that any evaluated phrase resolves to (exact or nearest >= 0.8), repeatedly, until none resolves.
const removed = [];
const kbFilter = which !== 'kb-removed' ? undefined : (kb, phrases) => {
  let cur = kb;
  for (let round = 0; round < 6; round++) {
    let hit;
    try { hit = new Set(phrases.map((p) => kbEntryFor(p, cur).entry).filter(Boolean)); } catch { return cur; } // names not embedded yet on the first call: handled below
    if (!hit.size) break;
    removed.push(...[...hit].map((k) => k.name));
    cur = cur.filter((k) => !hit.has(k));
  }
  return cur;
};

function mulberry(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const SIBLINGS = [
  { name: 'x: chinese not spanish', half: 'A', allow: ['learn-chinese'], block: ['learn-spanish'] },
  { name: 'x: spanish not chinese', half: 'B', allow: ['learn-spanish'], block: ['learn-chinese'] },
  { name: 'x: piano not guitar', half: 'A', allow: ['piano-performance'], block: ['guitar'] },
  { name: 'x: guitar not piano', half: 'B', allow: ['guitar'], block: ['piano-performance'] },
  { name: 'x: sysdesign not programming', half: 'A', allow: ['system-design'], block: ['programming'] },
  { name: 'x: programming not sysdesign', half: 'B', allow: ['programming'], block: ['system-design'] },
  { name: 'x: crypto not finance', half: 'A', allow: ['crypto'], block: ['personal-finance'] },
  { name: 'x: mukbang not cooking', half: 'B', allow: ['mukbang'], block: ['cooking'] },
  { name: 'x: technews not programming', half: 'A', allow: ['tech-news'], block: ['programming'] },
  { name: 'x: sysdesign not technews', half: 'B', allow: ['system-design'], block: ['tech-news'] },
];

for (const tier of ['card', 'watch']) {
  if (which === 'kb-removed') { await scoreTier(makeKb, tier); } // warms the embedding cache so kbEntryFor works inside the filter
  const T = await scoreTier(mk, tier, { kbFilter });
  const tau0 = T.tau0;
  const scale = which === 'raw' ? tau0 / 2.7 : 1; // express margins relative to the baseline scale for raw cosine
  const M = (m) => m * scale;
  const carve = T.personas.filter((p) => CARVE.includes(p.name));
  console.log(`\n################ ${which} / ${tier}  tau0=${tau0.toFixed(3)}  scorer: mAP ${p1(T.scorer.mAP)} cvMacroF1 ${p1(T.scorer.cvMacroF1)}${removed.length ? '  removed KB entries: ' + [...new Set(removed)].join(', ') : ''}`);
  const variants = [['none', RULES.none, {}], ['veto', RULES.veto, {}], ['ship m=0.5', RULES.ship, { margin: M(0.5) }], ['diff m=0', RULES.diff, { margin: 0 }], ['diff m=0.125', RULES.diff, { margin: M(0.125) }], ['diff m=0.25', RULES.diff, { margin: M(0.25) }], ['diff m=0.375', RULES.diff, { margin: M(0.375) }], ['diff m=0.5', RULES.diff, { margin: M(0.5) }], ['diff m=1', RULES.diff, { margin: M(1) }]];

  // 1. carve-out personas at fixed tau0, plus vetoes (pooled / unique)
  console.log('1. dev carve-out personas, fixed tau0: acc / shown! / hidden!  | vetoes among a>=tau0: pooled useful/false, unique videos useful/false');
  const pass = rows(T, carve).filter((r) => r.a >= tau0);
  const preds = { none: () => false, veto: (r) => r.b >= tau0, 'ship m=0.5': (r) => r.b >= tau0 && r.b >= r.a - M(0.5) };
  for (const [name, rule, params] of variants) {
    const pred = preds[name] ?? ((r) => r.b >= r.a - params.margin);
    const u = pass.filter((r) => r.want === 'hide' && pred(r)), f = pass.filter((r) => r.want === 'show' && pred(r));
    console.log(`   ${name.padEnd(13)} ${fmt(run(T, rule, { tau: tau0, ...params }, carve))} | ${String(u.length).padStart(3)}/${String(f.length).padStart(3)} net ${String(u.length - f.length).padStart(3)} | unique ${new Set(u.map((r) => r.videoId)).size}/${new Set(f.map((r) => r.videoId)).size}`);
  }

  // 2. paired bootstrap over videos: mean carve-out accuracy difference (diff 0.25 minus alternative)
  if (which === 'baseline') {
    const rnd = mulberry(tier === 'card' ? 11 : 12);
    const n = T.videos.length;
    const alts = variants.filter(([nm]) => nm !== 'diff m=0.25');
    const rec = variants.find(([nm]) => nm === 'diff m=0.25');
    const acc = (rule, params, vids) => run(T, rule, { tau: tau0, ...params }, carve, [0, 1, 2], vids).accuracy;
    const diffs = new Map(alts.map(([nm]) => [nm, []]));
    for (let it = 0; it < 400; it++) {
      const vids = Array.from({ length: n }, () => T.videos[Math.floor(rnd() * n)]);
      const base = acc(rec[1], rec[2], vids);
      for (const [nm, rule, params] of alts) diffs.get(nm).push(base - acc(rule, params, vids));
    }
    console.log('2. paired bootstrap over videos (400 resamples), carve-out accuracy: diff m=0.25 minus alternative, points; [2.5%, 97.5%], share of resamples > 0');
    for (const [nm, xs] of diffs) { xs.sort((a, b) => a - b); console.log(`   vs ${nm.padEnd(13)} mean ${(100 * xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2)}  [${(100 * xs[10]).toFixed(2)}, ${(100 * xs[389]).toFixed(2)}]  P(>0) ${(xs.filter((x) => x > 0).length / 4).toFixed(0)}%  P(<0) ${(xs.filter((x) => x < 0).length / 4).toFixed(0)}%`); }
  }

  // 3. extra carve-out personas built from other dev topic pairs (siblings, reversed carve-outs)
  console.log('3. extra synthetic carve-outs (10 personas x 3 phrasings): acc / shown! / hidden! | vetoes among a>=tau0 pooled useful/false, unique');
  const xr = rows(T, SIBLINGS).filter((r) => r.a >= tau0);
  for (const [name, rule, params] of variants) {
    const pred = preds[name] ?? ((r) => r.b >= r.a - params.margin);
    const u = xr.filter((r) => r.want === 'hide' && pred(r)), f = xr.filter((r) => r.want === 'show' && pred(r));
    console.log(`   ${name.padEnd(13)} ${fmt(run(T, rule, { tau: tau0, ...params }, SIBLINGS))} | ${String(u.length).padStart(3)}/${String(f.length).padStart(3)} net ${String(u.length - f.length).padStart(3)} | unique ${new Set(u.map((r) => r.videoId)).size}/${new Set(f.map((r) => r.videoId)).size}`);
  }
  if (which === 'baseline') {
    const rec = (r) => r.b >= r.a - 0.25;
    const perP = new Map();
    for (const r of xr) { const o = perP.get(r.persona) ?? { u: 0, f: 0, vu: 0, vf: 0, miss: 0 }; if (r.want === 'hide') { rec(r) ? o.u++ : o.miss++; if (r.b >= tau0) o.vu++; } else { if (rec(r)) o.f++; if (r.b >= tau0) o.vf++; } perP.set(r.persona, o); }
    for (const [nm, o] of perP) console.log(`      ${nm.padEnd(30)} diff0.25 useful ${o.u} false ${o.f} still-shown ${o.miss} | veto useful ${o.vu} false ${o.vf}`);
    const seen = new Set();
    for (const r of xr.filter((x) => x.want === 'show' && rec(x))) { const k = r.videoId + r.persona; if (seen.has(k)) continue; seen.add(k); console.log(`      false veto: ${r.persona}[${r.phrasing}] a=${r.a.toFixed(2)} (${r.allowPhrase}) b=${r.b.toFixed(2)} (${r.blockPhrase}) "${r.title.slice(0, 60)}" [${r.channel}]`); }
  }

  // 4. wide block lists: allow one topic, block the 11 others
  const WIDE = T.topics.map((t, i) => ({ name: `only ${t.key}`, half: i % 2 ? 'B' : 'A', allow: [t.key], block: T.topics.filter((o) => o.key !== t.key).map((o) => o.key) }));
  console.log('4. wide block list (allow 1 topic, block the other 11; 12 personas x 3 phrasings): acc / shown! / hidden!');
  for (const [name, rule, params] of variants) console.log(`   ${name.padEnd(13)} ${fmt(run(T, rule, { tau: tau0, ...params }, WIDE))}`);

  // 5. blocklist-only threshold
  const only = T.personas.filter((p) => BLOCK_ONLY.includes(p.name));
  const single = T.topics.map((t, i) => ({ name: `block ${t.key}`, half: i % 2 ? 'B' : 'A', allow: [], block: [t.key] }));
  console.log('5. blocklist-only, hide iff b >= tau0 + dOnly: [2 personas] acc / missed / over-hidden | [12 single-topic lists] acc / missed / over-hidden | single-topic by phrasing: missed/over-hidden');
  for (const d of [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5]) {
    const a = run(T, RULES.veto, { tau: tau0, dOnly: M(d) }, only), b = run(T, RULES.veto, { tau: tau0, dOnly: M(d) }, single);
    const ph = [0, 1, 2].map((i) => { const r = run(T, RULES.veto, { tau: tau0, dOnly: M(d) }, single, [i]); return `${p1(r.wronglyShown)}/${p1(r.wronglyHidden)}`; });
    console.log(`   dOnly ${String(d).padStart(5)}  ${fmt(a)} | ${fmt(b)} | ${ph.join('  ')}`);
  }
}
