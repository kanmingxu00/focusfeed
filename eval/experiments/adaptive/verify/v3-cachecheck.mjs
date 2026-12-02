// Which candidate "bigger memory" texts are already embedded? (read-only look at the harness cache keys)
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../../lib/embed.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { loadSplit, loadKB } from '../../../lib/run.mjs';
const keys = new Set();
for (const file of readdirSync(join(ROOT, 'eval/cache')).filter((x) => x.endsWith('.keys'))) for (const k of readFileSync(join(ROOT, 'eval/cache', file), 'utf8').split('\n')) if (k) keys.add(k);
const has = (t) => keys.has(createHash('sha1').update(t).digest('hex'));
const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
const { videos, channels } = loadSplit('dev');
const seen = new Set(); const recent = [];
for (const v of videos) { const f = fieldsFor(v, 'card+channel', channels); for (const r of f.channelRecent) { const key = `${clean(r.title)}|${clean(f.channel)}`; if (!seen.has(key)) { seen.add(key); recent.push({ title: clean(r.title), channel: clean(f.channel) }); } } }
const share = (xs) => `${xs.filter(has).length}/${xs.length}`;
console.log('cache keys', keys.size);
console.log('channel uploads as "title — channel":', share(recent.map((r) => `${r.title} — ${r.channel}`)));
console.log('channel uploads as bare title:', share(recent.map((r) => r.title)));
const kb = loadKB();
console.log('kb entries', kb.length, Object.keys(kb[0]), 'examples/entry', kb[0].examples?.length);
const ex = kb.flatMap((e) => e.examples ?? []);
console.log('kb examples cached:', share(ex.map((x) => (typeof x === 'string' ? x : x.title ?? JSON.stringify(x)))));
console.log('sample', JSON.stringify(kb[5]).slice(0, 400));
