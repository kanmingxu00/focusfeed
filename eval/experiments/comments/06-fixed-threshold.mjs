// Step 6: the cleanest fix/break count. Keep the user's threshold τ FIXED (strictness unchanged) and let
// comments change decisions. Rescue can only turn hide→show (a fixed miss or a new false alarm);
// veto can only turn show→hide (a removed false alarm or a new miss). Counts are over
// video × topic × phrasing; "videos" counts distinct video × topic pairs.
// Run: node eval/experiments/comments/06-fixed-threshold.mjs [--examples]
import { prf } from '../../lib/metrics.mjs';
import { AGG, prepare, select } from './common.mjs';
import { data, pct } from './evalkit.mjs';
import { tasksFor } from './taukit.mjs';

const { videos, topics, channels } = data;
const phrases = [...new Set(topics.flatMap((t) => t.phrasings))];
const ctx = await prepare({ videos, phrases, tier: 'watch+comments', channels });
const tasks = tasksFor();
const showExamples = process.argv.includes('--examples');
const meanOf = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const ev = (agg, sel) => (v, p) => AGG[agg](ctx, select(ctx.comments(v), sel), p);

function tally(decide, tau) {
  let fix = 0, brk = 0; const pairsFix = new Set(), pairsBrk = new Set(), ex = [];
  const f1 = meanOf(tasks.map((t) => {
    const scores = t.usable.map((v, i) => {
      const s = ctx.base(v, t.phrase), shown0 = s >= tau, shown1 = decide(v, t.phrase, s, tau);
      if (shown0 !== shown1) {
        const ok = shown1 === t.labels[i];
        if (ok) { fix++; pairsFix.add(`${v.videoId}|${t.topic}`); } else { brk++; pairsBrk.add(`${v.videoId}|${t.topic}`); }
        ex.push(`${ok ? 'FIX  ' : 'BREAK'} ${shown1 ? 'show' : 'hide'} [${t.phrase}] watch ${s.toFixed(2)} :: ${v.title.slice(0, 70)} — ${v.channel}`);
      }
      return shown1 ? 1 : 0;
    });
    return prf(scores, t.labels, 0.5).f1;
  }));
  return { f1, fix, brk, pf: pairsFix.size, pb: pairsBrk.size, ex };
}

const rescue = (C, m, delta, floor = -Infinity) => (v, p, s, tau) => { if (s >= tau) return true; if (tau - s > delta) return false; const c = C(v, p); return c !== null && c - m >= tau && c >= floor; };
const veto = (C, w, delta) => (v, p, s, tau) => { if (s < tau) return false; if (s - tau > delta) return true; const c = C(v, p); return c === null || (1 - w) * s + w * c >= tau; };

const top3 = ev('top3');
const variants = [
  ['rescue top3 m=0   δ=1', rescue(top3, 0, 1)], ['rescue top3 m=0.5 δ=1', rescue(top3, 0.5, 1)], ['rescue top3 m=1   δ=1', rescue(top3, 1, 1)],
  ['rescue top3 m=0   δ=1.5', rescue(top3, 0, 1.5)], ['rescue top3 m=0.5 δ=1.5', rescue(top3, 0.5, 1.5)], ['rescue top3 m=1   δ=1.5', rescue(top3, 1, 1.5)],
  ['rescue top3 m=0   δ=∞', rescue(top3, 0, Infinity)], ['rescue top3 m=0.5 δ=∞', rescue(top3, 0.5, Infinity)], ['rescue top3 m=1   δ=∞', rescue(top3, 1, Infinity)],
  ['rescue max  m=1   δ=1.5', rescue(ev('max'), 1, 1.5)], ['rescue max  m=2   δ=1.5', rescue(ev('max'), 2, 1.5)],
  ['rescue top5 m=0   δ=1.5', rescue(ev('top5'), 0, 1.5)],
  ['rescue centroid m=0.5 δ=1.5', rescue(ev('centroid'), 0.5, 1.5)], ['rescue centroid m=1 δ=1.5', rescue(ev('centroid'), 1, 1.5)],
  ['rescue likeTop3 m=0.5 δ=1.5', rescue(ev('likeTop3'), 0.5, 1.5)],
  ['rescue top3≥8w m=0.5 δ=1.5', rescue(ev('top3', { minWords: 8 }), 0.5, 1.5)],
  ['rescue top3 first10 m=0.5 δ=1.5', rescue(ev('top3', { take: 10 }), 0.5, 1.5)],
  ['rescue top3 m=0 floor 3.0 δ=1.5', rescue(top3, 0, 1.5, 3.0)], ['rescue top3 m=0 floor 3.5 δ=1.5', rescue(top3, 0, 1.5, 3.5)], ['rescue top3 m=0 floor 4.0 δ=1.5', rescue(top3, 0, 1.5, 4.0)],
  ['rescue top3 m=0.5 floor 3.5 δ=1.5', rescue(top3, 0.5, 1.5, 3.5)], ['rescue top3 m=0.5 floor 4.0 δ=1.5', rescue(top3, 0.5, 1.5, 4.0)],
  ['rescue top3 m=0 floor 3.5 δ=1', rescue(top3, 0, 1, 3.5)], ['rescue top3 m=0.5 floor 3.5 δ=1', rescue(top3, 0.5, 1, 3.5)], ['rescue top3 m=0.5 floor 3.5 δ=2', rescue(top3, 0.5, 2, 3.5)],
  ['rescue top3 first12 m=0.5 δ=1.5', rescue(ev('top3', { take: 12 }), 0.5, 1.5)],
  ['rescue top3 first12≥8w m=0.5 δ=1.5', rescue(ev('top3', { take: 12, minWords: 8 }), 0.5, 1.5)],
  ['rescue top3 first12≥5w m=0.5 δ=1.5', rescue(ev('top3', { take: 12, minWords: 5 }), 0.5, 1.5)],
  ['rescue top2 first12≥8w m=0.5 δ=1.5', rescue(ev('top2', { take: 12, minWords: 8 }), 0.5, 1.5)],
  ['veto top3 w=0.3 δ=1', veto(top3, 0.3, 1)], ['veto top3 w=0.5 δ=1', veto(top3, 0.5, 1)], ['veto top3 w=0.5 δ=∞', veto(top3, 0.5, Infinity)],
  ['veto centroid w=0.5 δ=1', veto(ev('centroid'), 0.5, 1)],
];
const TAUS = [2.0, 2.5, 3.0, 3.5];
console.log(`${'fixed τ →'.padEnd(34)}` + TAUS.map((t) => `τ=${t.toFixed(1)}: F1  fix/break (pairs)`.padEnd(34)).join(''));
console.log('baseline watch'.padEnd(34) + TAUS.map((t) => `${pct(tally((v, p, s, tau) => s >= tau, t).f1).padStart(6)}`.padEnd(34)).join(''));
for (const [name, d] of variants) {
  const rs = TAUS.map((t) => tally(d, t));
  console.log(name.padEnd(34) + rs.map((r) => `${pct(r.f1).padStart(6)}  ${String(r.fix).padStart(3)}/${String(r.brk).padEnd(3)} (${r.pf}/${r.pb})`.padEnd(34)).join(''));
  if (showExamples && (name === 'rescue top3 m=0.5 δ=1.5' || name === 'veto top3 w=0.5 δ=1')) console.log(tally(d, 3.0).ex.sort().map((e) => '      ' + e).join('\n'));
}
