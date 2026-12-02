// How many word pieces do the candidate texts use? (The model reads at most its max length; the rest is cut.)
import { join as pjoin } from 'node:path';
import { fieldsFor } from '../../lib/data.mjs';
import { ROOT } from '../../lib/embed.mjs';
import { cardText, chaptersText, descRaw, devData, hashtagsText, join, tagsText, titleOf } from './lab.mjs';
const { env, AutoTokenizer } = await import('@huggingface/transformers');
env.allowRemoteModels = false; env.localModelPath = pjoin(ROOT, 'public/models/');
const tok = await AutoTokenizer.from_pretrained('Xenova/all-MiniLM-L6-v2');
console.log('model_max_length', tok.model_max_length);
const n = (t) => (t ? tok.encode(t, { truncation: false }).length : 0);
const fs = devData.videos.map((v) => fieldsFor(v, 'watch', devData.channels));
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(p * (s.length - 1))]; };
const stat = (name, fn) => { const xs = fs.map((f) => n(fn(f))).filter((x) => x > 2); console.log(name.padEnd(34), 'p50', q(xs, .5), 'p90', q(xs, .9), 'max', q(xs, 1), ' >256:', xs.filter((x) => x > 256).length, ' >128:', xs.filter((x) => x > 128).length, 'of', xs.length); };
stat('card', cardText);
stat('tags(12)', (f) => tagsText(f, 12));
stat('tags(all)', (f) => tagsText(f, 40));
stat('hashtags', hashtagsText);
stat('chapters ≤150', (f) => chaptersText(f, { maxChars: 150 }));
stat('chapters ≤300', (f) => chaptersText(f, { maxChars: 300 }));
for (const k of [300, 600, 1000]) stat(`desc raw[0..${k}]`, (f) => descRaw(f, k));
stat('card. tags(all)+hash', (f) => join(cardText(f), tagsText(f, 40), hashtagsText(f)));
stat('card. desc600', (f) => join(cardText(f), descRaw(f, 600)));
stat('card. desc1000', (f) => join(cardText(f), descRaw(f, 1000)));
stat('title. tags(all). desc600', (f) => join(titleOf(f), tagsText(f, 40), descRaw(f, 600)));
stat('baseline composite', (f) => join(titleOf(f), tagsText(f, 12), descRaw(f, 300)));
// chars per token in raw descriptions
const ratios = fs.map((f) => { const d = descRaw(f, 600); return d.length > 100 ? d.length / n(d) : NaN; }).filter(Number.isFinite);
console.log('description chars per word piece: p10', q(ratios, .1).toFixed(2), 'p50', q(ratios, .5).toFixed(2), 'p90', q(ratios, .9).toFixed(2));
