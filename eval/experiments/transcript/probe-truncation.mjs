// Where does the shipped model actually truncate? Embed prefixes of one long transcript and see where the vector stops changing.
import { loadVideos, fieldsFor } from '../../lib/data.mjs';
import { E, dot, embedAll } from '../../lib/embed.mjs';
const v = loadVideos('dev').find((x) => (x.transcript ?? '').length >= 6000);
const tr = fieldsFor(v, 'watch+transcript').transcript.replace(/\s+/g, ' ').trim();
const lens = [600, 1000, 1200, 1400, 1600, 2000, 2400, 2800, 3000, 4000, 6000];
const texts = lens.map((n) => tr.slice(0, n));
await embedAll(texts);
const full = E(texts.at(-1));
for (let i = 0; i < lens.length; i++) console.log(lens[i], dot(E(texts[i]), full).toFixed(4), 'words', texts[i].split(' ').length);
