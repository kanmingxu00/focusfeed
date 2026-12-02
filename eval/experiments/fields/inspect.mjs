import { loadVideos, loadChannels, fieldsFor } from '../../lib/data.mjs';
const videos = loadVideos('dev'); const channels = loadChannels('dev');
const fs = videos.map((v) => fieldsFor(v, 'watch', channels));
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(p * (s.length - 1))]; };
const stat = (name, xs) => console.log(name.padEnd(22), 'nonzero', xs.filter((x) => x > 0).length, '/', xs.length, 'p25', q(xs, .25), 'p50', q(xs, .5), 'p75', q(xs, .75), 'p90', q(xs, .9), 'max', q(xs, 1));
stat('description chars', fs.map((f) => f.description.length));
stat('tags count', fs.map((f) => f.tags.length));
stat('tags chars', fs.map((f) => f.tags.join(', ').length));
stat('chapters count', fs.map((f) => f.chapters.length));
stat('hashtags count', fs.map((f) => f.hashtags.length));
stat('rich count', fs.map((f) => f.rich.length));
stat('category', fs.map((f) => f.category ? 1 : 0));
const cats = {}; for (const f of fs) cats[f.category] = (cats[f.category] || 0) + 1; console.log(cats);
for (const i of [0, 17, 43, 88, 120, 150, 199]) { const f = fs[i]; console.log('-----', i); console.log(JSON.stringify({ ...f, description: f.description.slice(0, 700) }, null, 1)); }
