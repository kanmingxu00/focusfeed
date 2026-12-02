// Verifier: does the same lift transfer to a different base scorer (raw cosine, no calibration)?
import { fieldsFor } from '../../../lib/data.mjs';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { loadSplit } from '../../../lib/run.mjs';
import { summary, line, topKMean, clean } from './kit.mjs';

const data = loadSplit('dev');
const { videos, topics, channels } = data;
const phrases = [...new Set(topics.flatMap((t) => t.phrasings))];
const f = new Map(videos.map((v) => [v.videoId, fieldsFor(v, 'card+channel', channels)]));
const cardText = (v) => `${f.get(v.videoId).title} — ${f.get(v.videoId).channel}`;
const ups = (v) => (f.get(v.videoId).channelRecent ?? []).map((r) => clean(r.title)).filter(Boolean);
await embedAll([...phrases, ...videos.map(cardText), ...videos.flatMap(ups)]);
const base = (v, p) => dot(E(cardText(v)), E(p));
const lift = (k, w) => (v, p) => { const b = base(v, p); const c = topKMean(ups(v).map((t) => dot(E(t), E(p))), k); return c === null ? b : Math.max(b, b + w * (c - b)); };
const show = (name, s) => { const r = summary(s, data); console.log(line(name, r).replace(/tau .*/, `tau ${r.tau.toFixed(3)}`)); };
show('raw cosine', base);
for (const [k, w] of [[3, 0.5], [1, 0.5], [5, 0.5], [3, 0.25], [3, 0.75]]) show(`raw cosine + lift k${k} w${w}`, lift(k, w));
