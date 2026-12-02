import { fieldsFor } from '../../lib/data.mjs';
import { descProse, descRaw, devData, chaptersText } from './lab.mjs';
const fs = devData.videos.map((v) => fieldsFor(v, 'watch', devData.channels));
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(p * (s.length - 1))]; };
const stat = (name, xs) => console.log(name.padEnd(28), 'nonzero', xs.filter((x) => x > 0).length, '/', xs.length, 'p10', q(xs, .1), 'p25', q(xs, .25), 'p50', q(xs, .5), 'p75', q(xs, .75), 'p90', q(xs, .9));
stat('prose strict chars', fs.map((f) => descProse(f, 5000).length));
stat('prose lenient chars', fs.map((f) => descProse(f, 5000, { dropPromo: false }).length));
stat('prose minWords 4', fs.map((f) => descProse(f, 5000, { minWords: 4, dropPromo: false }).length));
// where does the first prose line start in the raw description?
const firstUrl = fs.map((f) => { const m = /(https?:\/\/|www\.)/.exec(descRaw(f, 5000)); return m ? m.index : 9999; });
stat('first URL position', firstUrl);
console.log('URL in first 100 chars:', firstUrl.filter((x) => x < 100).length, ' in first 300:', firstUrl.filter((x) => x < 300).length);
stat('chapters chars joined', fs.map((f) => (f.chapters ?? []).join(', ').length));
for (const i of [3, 43, 60, 88, 100, 130, 170, 190, 210]) { const f = fs[i]; console.log('---', i, f.title); console.log('RAW  :', descRaw(f, 300)); console.log('PROSE:', descProse(f, 300)); console.log('LEN  :', descProse(f, 300, { dropPromo: false })); }
