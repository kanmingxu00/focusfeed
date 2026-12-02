/**
 * Step 2 (band logic) and step 4 (missing fields, placebo evidence), all on final.mjs itself.
 *
 *  A. band invariants: the band is computed from the score WITHOUT the fetched evidence, and outside the band the
 *     evidence cannot change the score, whatever the evidence is (real, swapped with another video's, or missing).
 *  B. missing fields: no tags / no description / neither / no transcript / no channel feed / no channel name.
 *  C. placebo evidence: every video given another video's transcript or another channel's feed.
 */
import { loadKB, loadSplit } from '../../../lib/run.mjs';
import { PARAMS, makeScorer, resolve } from '../final.mjs';
import { allPhrases, cvAll, f, f1At, personasAt, sg, tasksOf } from './vlib.mjs';

const data = loadSplit('dev');
const kb = loadKB();
const phrases = allPhrases(data.topics);
const TAU = PARAMS.tau;
const build = (tier, videos = data.videos, channels = data.channels) => makeScorer({ videos, phrases, tier, channels, kb });
const row = (name, score, d = data, ref = null) => {
  const t = tasksOf(score, d); const p = personasAt(score, d, resolve, TAU);
  const cells = { f1: f1At(t, TAU), cv: cvAll(t), acc: p.accuracy, shown: p.wronglyShown, hidden: p.wronglyHidden };
  console.log(`  ${name.padEnd(46)} F1@tau ${f(cells.f1)}${ref ? ` (${sg(cells.f1 - ref.f1)})` : '        '}  cvAll ${f(cells.cv)}  persona ${f(cells.acc)} / shown ${f(cells.shown)} / hidden ${f(cells.hidden)}`);
  return cells;
};

// ── evidence variants ──
const withT = data.videos.filter((v) => (v.transcript ?? '').trim());
const swapTranscript = (shift) => { const m = new Map(withT.map((v, i) => [v.videoId, withT[(i + shift) % withT.length].transcript])); return data.videos.map((v) => ({ ...v, transcript: m.get(v.videoId) ?? v.transcript })); };
const ids = [...new Set(data.videos.map((v) => v.channelId))];
const swapChannel = (shift) => { const m = new Map(ids.map((id, i) => [id, ids[(i + shift) % ids.length]])); return data.videos.map((v) => ({ ...v, channelId: m.get(v.channelId) })); };

console.log('=== A. band invariants (final.mjs, all 7,740 pairs per variant) ===');
{
  const card = await build('card');
  const variants = [['real feeds', data.videos, data.channels], ['feeds swapped (+7)', swapChannel(7), data.channels], ['feeds swapped (+41)', swapChannel(41), data.channels], ['no feeds', data.videos, {}]];
  for (const [name, videos, channels] of variants) {
    const s = await build('card+channel', videos, channels);
    let baseNotCard = 0, bandWrong = 0, movedOutside = 0, lowered = 0, inBand = 0, moved = 0, crossed = 0;
    for (const v of videos) for (const p of phrases) {
      const e = s.explain(v, p), c = card(v, p);
      if (e.base !== c) baseNotCard++;
      const should = c >= TAU - PARAMS.channelBand && c < TAU;
      if (Boolean(e.inBand) !== should) bandWrong++;
      if (should) inBand++;
      if (!should && e.score !== c) movedOutside++;
      if (e.score < c) lowered++;
      if (e.score !== c) moved++;
      if (c < TAU && e.score >= TAU) crossed++;
    }
    console.log(`  channel, ${name.padEnd(20)} base≠card score: ${baseNotCard}  band≠[tau−1,tau) of card score: ${bandWrong}  moved outside band: ${movedOutside}  lowered: ${lowered}  | in band ${inBand}, moved ${moved}, lifted over tau ${crossed}`);
  }
  const watch = await build('watch');
  const blank = data.videos.map((v) => ({ ...v, transcript: '' }));
  for (const tier of ['watch+transcript', 'watch+all']) for (const [name, videos] of [['real transcripts', data.videos], ['transcripts swapped (+13)', swapTranscript(13)], ['transcripts swapped (+77)', swapTranscript(77)], ['no transcripts', blank]]) {
    const s = await build(tier, videos);
    let baseNotWatch = 0, bandWrong = 0, movedOutside = 0, inBand = 0, moved = 0, up = 0, down = 0;
    for (const v of videos) for (const p of phrases) {
      const e = s.explain(v, p), w = watch(v, p);
      if (e.base !== w) baseNotWatch++;
      const should = Math.abs(w - TAU) < PARAMS.transcriptBand;
      if (Boolean(e.inBand) !== should) bandWrong++;
      if (should) inBand++;
      if (!should && e.score !== w) movedOutside++;
      if (e.score !== w) moved++;
      if (w < TAU && e.score >= TAU) up++;
      if (w >= TAU && e.score < TAU) down++;
    }
    console.log(`  ${tier}, ${name.padEnd(26)} base≠watch score: ${baseNotWatch}  band≠|w−tau|<0.5: ${bandWrong}  moved outside band: ${movedOutside}  | in band ${inBand}, moved ${moved}, crossed up ${up}, down ${down}`);
  }
}

console.log('\n=== B. missing fields (final.mjs, fixed tau) ===');
{
  const refs = {};
  for (const tier of ['card', 'card+channel', 'watch', 'watch+transcript']) refs[tier] = row(`${tier} (all fields)`, await build(tier));
  const same = async (name, tierA, videosA, channelsA, tierB) => {
    const a = await build(tierA, videosA, channelsA), b = await build(tierB);
    let diff = 0; for (let i = 0; i < data.videos.length; i++) for (const p of phrases) if (a(videosA[i], p) !== b(data.videos[i], p)) diff++;
    console.log(`  ${name}: ${diff} of ${data.videos.length * phrases.length} scores differ from the ${tierB} tier`);
  };
  const noTags = data.videos.map((v) => ({ ...v, tags: [] }));
  const noDesc = data.videos.map((v) => ({ ...v, description: '' }));
  const neither = data.videos.map((v) => ({ ...v, tags: [], description: '', hashtags: [], chapters: [], category: '' }));
  const noTr = data.videos.map((v) => ({ ...v, transcript: '' }));
  const nulls = data.videos.map((v) => ({ ...v, tags: null, description: null, transcript: null, hashtags: null, chapters: null, category: null, comments: null, richMetadata: null }));
  const noChannelName = data.videos.map((v) => ({ ...v, channel: '' }));
  const d = (videos, channels = data.channels) => ({ ...data, videos, channels });
  row('watch, no tags (description fallback for all)', await build('watch', noTags), d(noTags), refs.watch);
  row('watch+transcript, no tags', await build('watch+transcript', noTags), d(noTags), refs['watch+transcript']);
  row('watch, no description', await build('watch', noDesc), d(noDesc), refs.watch);
  row('watch, neither tags nor description', await build('watch', neither), d(neither), refs.watch);
  row('watch+transcript, neither', await build('watch+transcript', neither), d(neither), refs['watch+transcript']);
  row('watch+transcript, no transcript', await build('watch+transcript', noTr), d(noTr), refs['watch+transcript']);
  row('card+channel, no channel feeds', await build('card+channel', data.videos, {}), d(data.videos, {}), refs['card+channel']);
  await same('watch with neither tags nor description', 'watch', neither, data.channels, 'card');
  await same('watch+transcript with no transcript', 'watch+transcript', noTr, data.channels, 'watch');
  await same('card+channel with no channel feeds', 'card+channel', data.videos, {}, 'card');
  await same('watch+all with null fields', 'watch+all', nulls, data.channels, 'card');
  // degenerate inputs: must not throw or produce NaN
  for (const [name, videos] of [['empty channel name', noChannelName]]) {
    for (const tier of ['card', 'card+channel', 'watch+all']) {
      try { const s = await build(tier, videos); let nan = 0; for (const v of videos) for (const p of phrases) if (Number.isNaN(s(v, p))) nan++; console.log(`  ${name}, ${tier}: ok, NaN scores ${nan}`); }
      catch (e) { console.log(`  ${name}, ${tier}: THROWS ${String(e.message).slice(0, 100)}`); }
    }
  }
  // an empty title: the scorer says "cannot match" for the card, but what does the watch tier do?
  const noTitle = data.videos.slice(0, 40).map((v) => ({ ...v, title: '', channel: '' }));
  for (const tier of ['card', 'card+channel', 'watch', 'watch+all']) {
    try { const s = await makeScorer({ videos: noTitle, phrases, tier, channels: data.channels, kb }); const xs = noTitle.flatMap((v) => phrases.map((p) => s(v, p))); console.log(`  empty title and channel, ${tier}: finite ${xs.filter(Number.isFinite).length}/${xs.length}, −Infinity ${xs.filter((x) => x === -Infinity).length}, NaN ${xs.filter(Number.isNaN).length}, ≥ tau ${xs.filter((x) => x >= TAU).length}`); }
    catch (e) { console.log(`  empty title and channel, ${tier}: THROWS ${String(e.message).slice(0, 120)}`); }
  }
}

console.log('\n=== C. placebo evidence (final.mjs, fixed tau): the gain must vanish ===');
{
  const card = row('card', await build('card'));
  const real = row('card+channel, real feeds', await build('card+channel'), data, card);
  for (const shift of [7, 41, 89]) { const videos = swapChannel(shift); row(`card+channel, another channel's feed (+${shift})`, await build('card+channel', videos), { ...data, videos }, card); }
  const watch = row('watch', await build('watch'));
  row('watch+transcript, real', await build('watch+transcript'), data, watch);
  for (const shift of [13, 77, 131]) { const videos = swapTranscript(shift); row(`watch+transcript, another video's (+${shift})`, await build('watch+transcript', videos), { ...data, videos }, watch); }
  void real;
}
