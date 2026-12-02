// Exploration 5: channelSelf (the video's own feed description), upload text format, and "needs some title evidence" guards.
// node eval/experiments/channel/explore5.mjs
import { evaluateScorer } from '../../lib/metrics.mjs';
import { loadKB, loadSplit } from '../../lib/run.mjs';
import { line, pc, quick } from './evalkit.mjs';
import { buildFeatures, clean, makeTextScorer, topK } from './features.mjs';

const data = loadSplit('dev');
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const kb = loadKB();
const C = await buildFeatures({ ...data, phrases, tier: 'card+channel', kb });
const W = await buildFeatures({ ...data, phrases, tier: 'watch', kb });
const run = (name, score, d = data) => { const r = quick(score, d); console.log(line(name, r)); return r; };

const top3 = (v, p) => topK(C.uploads(v, p), 3);
const lift = (b, c, a = 0.5) => (c === null ? b : Math.max(b, (1 - a) * b + a * c));
const withSelf = (v, p) => Math.max(C.base(v, p), C.self(v, p) ?? -Infinity);

console.log('##### full development set (215 videos; 101 have channelSelf)');
run('card baseline', C.base);
run('card + self description', withSelf);
run('card + lift(top3)', (v, p) => lift(C.base(v, p), top3(v, p)));
run('card + self + lift(top3)', (v, p) => lift(withSelf(v, p), top3(v, p)));
run('watch baseline', W.base);
run('watch + lift(top3)', (v, p) => lift(W.base(v, p), top3(v, p)));

// --- uploads scored as "title — channel" (same format as the card text) ---
const uploadsWithName = [];
for (const v of data.videos) { const f = C.fields.get(v.videoId); for (const r of f.channelRecent) uploadsWithName.push(`${clean(r.title)} — ${clean(f.channel)}`); }
const nameScore = await makeTextScorer(uploadsWithName, phrases);
const top3Named = (v, p) => { const f = C.fields.get(v.videoId); return topK(f.channelRecent.map((r) => nameScore(`${clean(r.title)} — ${clean(f.channel)}`, p)), 3); };
run('card + lift(top3 of "title — channel")', (v, p) => lift(C.base(v, p), top3Named(v, p)));

console.log('\n-- guards: the channel may only lift a title that is not clearly off-topic (b ≥ floor) --');
for (const floor of [-1, 0, 1]) run(`lift only if b ≥ ${floor}`, (v, p) => { const b = C.base(v, p); return b >= floor ? lift(b, top3(v, p)) : b; });
console.log('-- cap on the lift: s = max(b, min((b + c)/2, b + cap)) --');
for (const cap of [1, 1.5, 2, 3]) run(`lift capped at +${cap}`, (v, p) => { const b = C.base(v, p), c = top3(v, p); return c === null ? b : Math.max(b, Math.min((b + c) / 2, b + cap)); });

// --- channelSelf versus the watch page, on the videos that have channelSelf ---
const subset = { ...data, videos: data.videos.filter((v) => C.fields.get(v.videoId).channelSelf) };
console.log(`\n##### videos whose own entry is in the channel feed (${subset.videos.length})`);
const sub = (name, score) => { const r = evaluateScorer(score, subset); console.log(`${name.padEnd(48)} mAP ${pc(r.mAP)}  macroF1 ${pc(r.macroF1)}  cv ${pc(r.cvMacroF1)}  oracle ${pc(r.oracleMacroF1)}`); };
sub('card baseline', C.base);
sub('card + self description (title. desc300)', withSelf);
sub('watch baseline (title. tags. desc300)', W.base);
sub('card + lift(top3)', (v, p) => lift(C.base(v, p), top3(v, p)));
sub('card + self + lift(top3)', (v, p) => lift(withSelf(v, p), top3(v, p)));
sub('watch + lift(top3)', (v, p) => lift(W.base(v, p), top3(v, p)));
const rest = { ...data, videos: data.videos.filter((v) => !C.fields.get(v.videoId).channelSelf) };
console.log(`\n##### videos NOT in their channel feed (${rest.videos.length})`);
const rs = (name, score) => { const r = evaluateScorer(score, rest); console.log(`${name.padEnd(48)} mAP ${pc(r.mAP)}  macroF1 ${pc(r.macroF1)}  cv ${pc(r.cvMacroF1)}  oracle ${pc(r.oracleMacroF1)}`); };
rs('card baseline', C.base);
rs('card + lift(top3)', (v, p) => lift(C.base(v, p), top3(v, p)));
rs('watch baseline', W.base);
rs('watch + lift(top3)', (v, p) => lift(W.base(v, p), top3(v, p)));
