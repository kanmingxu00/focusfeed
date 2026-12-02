/**
 * A stand-in for loadSplit/report of eval/lib/run.mjs that serves a SYNTHETIC "holdout-shaped" split built from the
 * development data only (no holdout file, topic or phrasing is read):
 *   - an odd number of scored topics (11), one extra topic with a single phrasing and no positive video
 *   - every persona in ONE half ("H"), one persona whose allow topic has no positive video, one blocklist-only persona
 *   - a few degenerate videos (empty title, unknown channel, missing optional fields)
 * It exercises the code paths of tables.mjs that the development split cannot.
 */
import { evaluateTier, loadSplit as realLoadSplit } from '../../../lib/run.mjs';
import { pct } from '../../../lib/metrics.mjs';
import { DEV_PERSONAS, withPhrasings } from '../../../lib/personas.mjs';

let cached = null;
export function loadSplit(split = 'dev') {
  if (split !== 'holdout') return realLoadSplit(split);
  if (cached) return cached;
  const dev = realLoadSplit('dev');
  const drop = 'basketball';
  const topics = [...dev.topics.filter((t) => t.key !== drop), { key: 'zero', split: 'holdout', phrasings: ['2D animation'] }];
  const personas = [
    ...DEV_PERSONAS.filter((p) => ![...p.allow, ...p.block].includes(drop)).map((p) => ({ ...p, half: 'H' })),
    { name: 'no positives', half: 'H', allow: ['zero'], block: [] },
    { name: 'blocks nothing real', half: 'H', allow: [], block: ['zero'] },
  ];
  const a = dev.videos[0], b = dev.videos[1], c = dev.videos[2];
  const videos = [
    ...dev.videos,
    { videoId: 'sim-empty-title', title: '', channel: '', channelId: 'nope', labels: {} },
    { videoId: 'sim-unknown-channel', title: a.title, channel: a.channel, channelId: undefined, labels: {} },
    { videoId: 'sim-bare', title: b.title, channel: b.channel, labels: {} },
    { videoId: 'sim-nulls', title: c.title, channel: c.channel, channelId: c.channelId, tags: null, description: null, transcript: null, comments: null, labels: {} },
  ];
  cached = { split, videos, channels: dev.channels, topics, personas };
  return cached;
}

export async function report(name, makeScorer, options = {}) {
  const data = loadSplit(options.split ?? 'dev');
  const tiers = options.tiers ?? ['card', 'watch'];
  const out = [];
  console.log(`\n=== ${name} — ${data.split}: ${data.videos.length} videos, ${data.topics.length} topics, ${withPhrasings(data.personas, data.topics).length} persona variants ===`);
  console.log('tier             mAP     macroF1  cvMacroF1  oracleF1  | persona acc  wrongly shown  wrongly hidden');
  for (const tier of tiers) {
    const r = await evaluateTier(makeScorer, tier, data, options);
    out.push(r);
    console.log(`${tier.padEnd(16)} ${pct(r.scorer.mAP).padStart(6)}  ${pct(r.scorer.macroF1).padStart(7)}  ${pct(r.scorer.cvMacroF1).padStart(9)}  ${pct(r.scorer.oracleMacroF1).padStart(8)}  | ${pct(r.personas.accuracy).padStart(11)}  ${pct(r.personas.wronglyShown).padStart(13)}  ${pct(r.personas.wronglyHidden).padStart(14)}`);
  }
  return out;
}
