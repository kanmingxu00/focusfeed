// Label-free band widths: which share of the decision flips of the UNBANDED rule does a band of a given half-width keep?
// Pairs: 300 random knowledge-base topics × development videos (labels never read), final scorer and constants.
import { makeScorerWith, PARAMS } from './final.mjs';
import { devData } from './evalkit.mjs';

const data = devData();
let seed = 4242; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = (xs, n) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
const topics = pick(data.kb, 300).map((e) => e.name);
const tau = PARAMS.tau;
for (const [what, tier, wide, widths] of [['channel', 'card+channel', { CHANNEL_BAND: 1e9 }, [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]], ['transcript', 'watch+transcript', { TRANSCRIPT_BAND: 1e9 }, [0.1, 0.2, 0.25, 0.35, 0.5, 0.75, 1]]]) {
  const score = await makeScorerWith(wide)({ videos: data.videos, phrases: topics, tier, channels: data.channels, kb: data.kb });
  const dist = [];
  let n = 0;
  for (const v of data.videos) for (const t of topics) {
    n++;
    const x = score.explain(v, t);
    if ((x.page >= tau) !== (x.score >= tau)) dist.push(Math.abs(x.page - tau));
  }
  dist.sort((a, b) => a - b);
  const q = (p) => dist[Math.min(dist.length - 1, Math.floor(dist.length * p))];
  console.log(`${what}: ${dist.length} flips in ${n} pairs (${(100 * dist.length / n).toFixed(2)}%) with no band; distance of the pre-evidence score from tau: median ${q(0.5).toFixed(2)}, p90 ${q(0.9).toFixed(2)}, p95 ${q(0.95).toFixed(2)}, max ${dist[dist.length - 1].toFixed(2)}`);
  console.log('   kept by a band of half-width: ' + widths.map((w) => `${w}: ${(100 * dist.filter((d) => d <= w).length / dist.length).toFixed(0)}%`).join('  '));
}
