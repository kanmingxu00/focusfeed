// V1: reproduce + equivalence + margin perturbation + per phrasing / per half.
// node eval/experiments/blacklist/verify/v1-repro.mjs
import { makeBaselineScorer, resolve as shipResolve } from '../../../lib/baseline.mjs';
import { defaultGrid } from '../../../lib/run.mjs';
import { resolve as theirResolve, grid as theirGrid, MARGIN } from '../best.mjs';
import { RULES, CARVE, scoreTier, run, cv, rows, fmt, p1, withPhrasings } from './vlib.mjs';

const DT = [-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6];
const MARGINS = [0, 0.125, 0.1875, 0.25, 0.3125, 0.375, 0.5, 0.75, 1];

for (const tier of ['card', 'watch']) {
  const T = await scoreTier(makeBaselineScorer, tier);
  const tau0 = T.tau0;
  const carve = T.personas.filter((p) => CARVE.includes(p.name));
  console.log(`\n################ ${tier}  tau0=${tau0.toFixed(3)}  (carve-out persona variants: ${withPhrasings(carve, T.topics).length})`);

  // --- A. equivalence of their resolve with my diff, and decisions that differ from the shipping rule
  const all = rows(T, T.personas);
  let neq = 0;
  for (const dt of DT) for (const r of all) {
    const s = { allow: Number.isFinite(r.a) ? [r.a] : [], block: Number.isFinite(r.b) ? [r.b] : [] };
    if (theirResolve(s, { tau: tau0 + dt }) !== RULES.diff(s, { tau: tau0 + dt, margin: MARGIN })) neq++;
  }
  console.log(`A. their resolve vs my diff(0.25): ${neq} disagreements over ${all.length * DT.length} decisions`);
  for (const dt of [-0.4, 0, 0.4]) {
    const d = all.filter((r) => { const s = { allow: Number.isFinite(r.a) ? [r.a] : [], block: Number.isFinite(r.b) ? [r.b] : [] }; return theirResolve(s, { tau: tau0 + dt }) !== shipResolve(s, { tau: tau0 + dt, margin: 0.5 }); });
    console.log(`   tau0${dt >= 0 ? '+' : ''}${dt}: ${d.length} of ${all.length} decisions differ between recommended and shipping(b>=tau, m 0.5); unique videos ${new Set(d.map((r) => r.videoId)).size}`);
    if (dt === 0) for (const r of d) console.log(`      ${r.persona}[${r.phrasing}] want=${r.want} a=${r.a.toFixed(2)} (${r.allowPhrase}) b=${r.b.toFixed(2)} (${r.blockPhrase})  "${r.title.slice(0, 60)}" -> rec ${theirResolve({ allow: [r.a], block: [r.b] }, { tau: tau0 }) ? 'show' : 'hide'}`);
  }

  // --- B. harness-identical CV
  console.log('B. harness-style CV over persona halves (acc / wrongly shown / wrongly hidden), all personas | carve-outs only (macro over carve variants in the test folds)');
  const carveAgg = (r) => { const xs = r.perPersona.filter((x) => CARVE.includes(x.persona)); const m = (f) => xs.reduce((a, x) => a + f(x), 0) / xs.length; return `${p1(m((x) => x.accuracy))} / ${p1(m((x) => x.wronglyShown))} / ${p1(m((x) => x.wronglyHidden))}`; };
  const line = (name, r) => console.log(`   ${name.padEnd(40)} ${fmt(r)} | ${carveAgg(r)} | params ${r.folds.map((f) => `${f.half}:dt=${(f.params.tau - tau0).toFixed(1)}${f.params.margin !== undefined ? ',m=' + f.params.margin : ''}${f.params.tauBlock !== undefined ? ',db=' + (f.params.tauBlock - f.params.tau).toFixed(1) : ''}`).join(' ')}`);
  line('shipping, harness default grid', cv(T, shipResolve, defaultGrid(tau0)));
  line('their resolve + their grid', cv(T, theirResolve, theirGrid(tau0)));
  line('none (tau only)', cv(T, RULES.none, DT.map((d) => ({ tau: tau0 + d }))));
  line('veto (tau only)', cv(T, RULES.veto, DT.map((d) => ({ tau: tau0 + d }))));
  line('ship m=0.5 (tau only)', cv(T, RULES.ship, DT.map((d) => ({ tau: tau0 + d, margin: 0.5 }))));
  for (const m of MARGINS) line(`diff m=${m} (tau only)`, cv(T, RULES.diff, DT.map((d) => ({ tau: tau0 + d, margin: m }))));

  // --- C. fixed tau (tau0, and tau picked on the OTHER half of topics so it is not fitted on the tested personas' topics)
  console.log('C. fixed tau0, carve-out personas only: acc / shown! / hidden!   [by phrasing 0,1,2] [half A, half B]');
  const variants = [['none', RULES.none, {}], ['veto', RULES.veto, {}], ['ship m=0.5', RULES.ship, { margin: 0.5 }], ...MARGINS.map((m) => [`diff m=${m}`, RULES.diff, { margin: m }])];
  for (const [name, rule, params] of variants) {
    const whole = run(T, rule, { tau: tau0, ...params }, carve);
    const byPh = [0, 1, 2].map((i) => fmt(run(T, rule, { tau: tau0, ...params }, carve, [i])));
    const byHalf = ['A', 'B'].map((h) => fmt(run(T, rule, { tau: tau0, ...params }, carve.filter((p) => p.half === h))));
    console.log(`   ${name.padEnd(14)} ${fmt(whole)}  | ph0 ${byPh[0]} | ph1 ${byPh[1]} | ph2 ${byPh[2]} | A ${byHalf[0]} | B ${byHalf[1]}`);
  }
  console.log('C2. fixed tau0, ALL personas: acc / shown! / hidden!');
  for (const [name, rule, params] of variants.filter(([n]) => ['none', 'veto', 'ship m=0.5', 'diff m=0', 'diff m=0.25', 'diff m=0.5'].includes(n))) console.log(`   ${name.padEnd(14)} ${fmt(run(T, rule, { tau: tau0, ...params }))}`);

  // --- D. veto events among videos passing the allow threshold: pooled AND unique videos
  console.log('D. vetoes among decisions with a >= tau0 (carve-outs): pooled useful/false, and unique (video) useful/false');
  const pass = rows(T, carve).filter((r) => r.a >= tau0);
  console.log(`   pass: ${pass.filter((r) => r.want === 'show').length} should-show, ${pass.filter((r) => r.want === 'hide').length} should-hide decisions; unique videos show ${new Set(pass.filter((r) => r.want === 'show').map((r) => r.videoId)).size}, hide ${new Set(pass.filter((r) => r.want === 'hide').map((r) => r.videoId)).size}`);
  const ev = (name, pred) => {
    const u = pass.filter((r) => r.want === 'hide' && pred(r)), f = pass.filter((r) => r.want === 'show' && pred(r));
    const per = (xs, h) => xs.filter((r) => r.half === h).length;
    console.log(`   ${name.padEnd(14)} pooled ${String(u.length).padStart(3)} useful / ${String(f.length).padStart(3)} false (net ${u.length - f.length}) | unique videos ${new Set(u.map((r) => r.videoId)).size} / ${new Set(f.map((r) => r.videoId)).size} | half A ${per(u, 'A')}/${per(f, 'A')}  half B ${per(u, 'B')}/${per(f, 'B')} | by phrasing ${[0, 1, 2].map((i) => `${u.filter((r) => r.phrasing === i).length}/${f.filter((r) => r.phrasing === i).length}`).join(' ')}`);
  };
  ev('veto', (r) => r.b >= tau0);
  ev('veto tau+1', (r) => r.b >= tau0 + 1);
  ev('ship m=0.5', (r) => r.b >= tau0 && r.b >= r.a - 0.5);
  for (const m of MARGINS) ev(`diff m=${m}`, (r) => r.b >= r.a - m);

  // --- E. slider positions: does the margin ranking move with tau?
  console.log('E. net useful-false vetoes (pooled) by slider offset, margins ' + MARGINS.join(' '));
  for (const dt of [-0.8, -0.4, 0, 0.4, 0.8]) {
    const ps = rows(T, carve).filter((r) => r.a >= tau0 + dt);
    const net = (pred) => ps.filter((r) => r.want === 'hide' && pred(r)).length - ps.filter((r) => r.want === 'show' && pred(r)).length;
    console.log(`   tau0${dt >= 0 ? '+' : ''}${dt}: veto ${String(net((r) => r.b >= tau0 + dt)).padStart(4)} | ship ${String(net((r) => r.b >= tau0 + dt && r.b >= r.a - 0.5)).padStart(4)} | diff ${MARGINS.map((m) => String(net((r) => r.b >= r.a - m)).padStart(4)).join(' ')}`);
  }
}
