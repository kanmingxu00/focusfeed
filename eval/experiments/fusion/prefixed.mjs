// Design check: should supporting fields be embedded bare, or with the title prepended ("title. tags")?
import { summarize, tasksFor, p1, data, phrases } from './evalx.mjs';
import { buildEvidence } from './lib.mjs';
import { rule } from './fuse.mjs';
const B = await buildEvidence({ videos: data.videos, phrases, tier: 'watch', channels: data.channels });
const W3 = [1 / 3, 1 / 3, 1 / 3];
const show = (label, r) => { const s = summarize(tasksFor((v, p) => r(B.evidence(v, p)))); console.log(`${label.padEnd(58)} mAP ${p1(s.mAP)} macroF1 ${p1(s.macroF1)} cvAll ${p1(s.cvAll)}`); };
show('bare pieces, K=3, raw', rule({ fields: { desc: 'max', tags: 'first', chapters: 'first', hashtags: 'first' }, weights: W3, norm: 'none' }));
show('title-prefixed pieces, K=3, raw', rule({ fields: { tdesc: 'max', ttags: 'first', tchapters: 'first', hashtags: 'first' }, weights: W3, norm: 'none' }));
show('bare + prefixed together (7 voters), K=3, raw', rule({ fields: { desc: 'max', tags: 'first', chapters: 'first', hashtags: 'first', tdesc: 'max', ttags: 'first', tchapters: 'first' }, weights: W3, norm: 'none' }));
