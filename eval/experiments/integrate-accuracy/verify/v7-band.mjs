// Accuracy against the width of the channel band (card+channel), and the transcript band (watch+transcript).
import { makeScorerWith, resolve, PARAMS } from '../final.mjs';
import { ctx, tasksOf, f1At, cv, personas, memo, p1, data } from './vkit.mjs';
for (const band of [0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 1e9]) {
  const s = memo(await makeScorerWith({ CHANNEL_BAND: band })(ctx('card+channel'))); const t = tasksOf(s), per = personas(s, resolve, PARAMS);
  console.log(`channel band ${String(band).padEnd(10)} F1@3.5 ${p1(f1At(t, 3.5))} cvAll ${p1(cv(t).cvAll)} acc ${p1(per.acc)} shown ${p1(per.shown)} hidden ${p1(per.hidden)} errs ${per.errs} | half A ${per.half.A.errs} B ${per.half.B.errs} | phrasing ${[0, 1, 2].map((i) => per.phr[i].errs).join('/')}`);
}
for (const band of [0, 0.15, 0.25, 0.35, 0.5, 0.75, 1e9]) {
  const s = memo(await makeScorerWith({ TRANSCRIPT_BAND: band })(ctx('watch+transcript'))); const t = tasksOf(s), per = personas(s, resolve, PARAMS);
  console.log(`transcript band ${String(band).padEnd(7)} F1@3.5 ${p1(f1At(t, 3.5))} cvAll ${p1(cv(t).cvAll)} acc ${p1(per.acc)} shown ${p1(per.shown)} hidden ${p1(per.hidden)} errs ${per.errs} | half A ${per.half.A.errs} B ${per.half.B.errs} | phrasing ${[0, 1, 2].map((i) => per.phr[i].errs).join('/')}`);
}
// feed length actually seen, duplicates, tags/hashtags counts (text recipe corner cases)
const lens = Object.values(data.channels).map((c) => c.recent.length); console.log(`channel feeds: ${lens.length}, entries min/median/max ${Math.min(...lens)}/${lens.sort((a, b) => a - b)[lens.length >> 1]}/${Math.max(...lens)}`);
const ht = data.videos.map((v) => (v.hashtags ?? []).length), tg = data.videos.map((v) => (v.tags ?? []).length);
console.log(`hashtags per video max ${Math.max(...ht)}; tags per video max ${Math.max(...tg)}; videos with > 40 tags ${tg.filter((x) => x > 40).length}; no tags and no hashtags ${data.videos.filter((v) => !(v.tags ?? []).length && !(v.hashtags ?? []).length).length}; no description ${data.videos.filter((v) => !(v.description ?? '').trim()).length}; no transcript ${data.videos.filter((v) => !(v.transcript ?? '').trim()).length}; no channel feed ${data.videos.filter((v) => !(data.channels[v.channelId]?.recent ?? []).length).length} of ${data.videos.length}`);
