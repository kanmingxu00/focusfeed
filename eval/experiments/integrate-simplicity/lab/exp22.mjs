// Transcript: does a bonus d on the transcript score ((w + t + d)/2) help, especially for unknown (bare-name) topics?
import { data, fx, mean, p1, personaEval, resolveMargin, summarize, tasksOf } from './kit.mjs';
const FO = { maxTerms: 6, kbCtx: false, hashtags: false, maxTags: 999, trChars: 600, trMinDistinct: 0 };
const half = (k) => data.topics.filter((_, i) => i % 2 === k).flatMap((t) => t.phrasings);
console.log('F1@tau / acc@tau (wrongly shown, hidden) at tau 3.4 | 3.5 | 3.6');
for (const [regime, unknown] of [['known', false], ['half A unknown', half(0)], ['half B unknown', half(1)], ['all unknown', true]]) {
  const f = await fx('watch+transcript', { ...FO, ...(unknown ? { unknown } : {}) });
  for (const [name, rule] of [
    ['no transcript', (w) => w],
    ['tied (w+t)/2, band .5', (w, t, tau) => (t !== null && Math.abs(w - tau) < 0.5 ? (w + t) / 2 : w)],
    ['(w+t+0.25)/2, band .5', (w, t, tau) => (t !== null && Math.abs(w - tau) < 0.5 ? (w + t + 0.25) / 2 : w)],
    ['(w+t+0.5)/2, band .5', (w, t, tau) => (t !== null && Math.abs(w - tau) < 0.5 ? (w + t + 0.5) / 2 : w)],
    ['(w+t+1)/2, band .5', (w, t, tau) => (t !== null && Math.abs(w - tau) < 0.5 ? (w + t + 1) / 2 : w)],
    ['veto only: tau<=w<tau+.5, (w+t)/2', (w, t, tau) => (t !== null && w >= tau && w < tau + 0.5 ? (w + t) / 2 : w)],
    ['w + (t-w)/3, band .5', (w, t, tau) => (t !== null && Math.abs(w - tau) < 0.5 ? w + (t - w) / 3 : w)],
  ]) {
    const cells = [];
    for (const tau of [3.4, 3.5, 3.6]) {
      const sc = (v, ph) => { const x = f.feat(v, ph); return rule(Math.max(x.card, x.tagsElseDesc ?? -Infinity), x.tr, tau); };
      const memo = new Map(); const m = (v, ph) => { const k = v.videoId + '|' + ph; if (!memo.has(k)) memo.set(k, sc(v, ph)); return memo.get(k); };
      const s = summarize(tasksOf(m), tau), p = personaEval(m, resolveMargin, { tau });
      cells.push(`${p1(s.fixedF1)} /${p1(p.accuracy)} (${p1(p.wronglyShown, 4)},${p1(p.wronglyHidden, 5)})`);
    }
    console.log(`${regime.padEnd(15)} ${name.padEnd(36)} ${cells.join(' | ')}`);
  }
}
