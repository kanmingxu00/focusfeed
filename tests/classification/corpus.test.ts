/**
 * The engine, exactly as shipped, measured on real YouTube videos.
 *
 * Needs the evaluation corpus (eval/corpus, collected by `npm run collect-corpus` and labelled; it is
 * not part of the repository) — every test is skipped when it is absent. Embeddings come from the
 * harness's on-disk cache, so repeated runs are fast.
 *
 * What is simulated is the product's own flow:
 *   card            a feed card: title and channel only
 *   card + closer   close calls get the channel's recent uploads, as "Look closer when unsure" does
 *   watch           the watch page's own fields
 *   watch + closer  close calls get the channel's uploads and/or the start of the transcript, in up to
 *                   two rounds (the channel can lift a page into the transcript's band), as the watch
 *                   guard does
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { Classifier } from '@/engine/classifier';
import { EmbeddingService } from '@/engine/embedding-service';
import { knowledgeBaseFromFiles } from '@/engine/kb';
import { MemoryVectorCache } from '@/engine/memory-cache';
import { DEFAULT_THRESHOLD } from '@/engine/params';
import type { ClassifierConfig, EvidenceKind, Verdict, VideoMeta } from '@/engine/types';
import { loadChannels, loadTopics, loadVideos, type CorpusVideo } from '../../eval/lib/data.mjs';
import { ROOT } from '../../eval/lib/embed.mjs';
import { evaluatePersonas, pct } from '../../eval/lib/metrics.mjs';
import { DEV_PERSONAS, HOLDOUT_PERSONAS, withPhrasings } from '../../eval/lib/personas.mjs';
import { CachedNodeEmbedder } from '../helpers/cached-embedder';

const hasCorpus = existsSync(join(ROOT, 'eval/corpus/dev.jsonl')) && existsSync(join(ROOT, 'public/kb/topics.json'));
const hasHoldout = Boolean(process.env.FOCUSFEED_HOLDOUT_DIR) && existsSync(join(process.env.FOCUSFEED_HOLDOUT_DIR ?? '', 'all.jsonl'));

type Flow = 'card' | 'card + closer' | 'watch' | 'watch + closer';
const FLOWS: Flow[] = ['card', 'card + closer', 'watch', 'watch + closer'];

interface Result {
  accuracy: number;
  wronglyShown: number;
  wronglyHidden: number;
  /** Share of decisions that asked for more evidence. */
  lookups: number;
}

interface Measured {
  flows: Record<Flow, Result>;
  /** Of the videos the feed shows (after looking closer), the share the watch page then hides. */
  hiddenOnClick: number;
}

function loadClassifier(): Classifier {
  const topics = JSON.parse(readFileSync(join(ROOT, 'public/kb/topics.json'), 'utf8'));
  const names = readFileSync(join(ROOT, 'public/kb/names.i8'));
  const kb = knowledgeBaseFromFiles(topics, new Int8Array(names.buffer, names.byteOffset, names.byteLength));
  return new Classifier(new EmbeddingService(new CachedNodeEmbedder(), new MemoryVectorCache(), { memoryLimit: 200_000 }), async () => kb);
}

async function measure(split: 'dev' | 'holdout', threshold = DEFAULT_THRESHOLD): Promise<Measured> {
  const classifier = loadClassifier();
  const videos = loadVideos(split === 'dev' ? 'dev' : 'all');
  const channels = loadChannels(split === 'dev' ? 'dev' : 'all');
  const topics = loadTopics(split);
  const personas = split === 'dev' ? DEV_PERSONAS : HOLDOUT_PERSONAS;

  const card = (v: CorpusVideo): VideoMeta => ({ videoId: v.videoId, title: v.title, channel: v.channel, surface: 'card' });
  const watch = (v: CorpusVideo): VideoMeta => ({ ...card(v), surface: 'watch', description: v.description, tags: v.tags, category: v.category, hashtags: v.hashtags });
  const uploads = (v: CorpusVideo) => (channels[v.channelId]?.recent ?? []).filter((r) => r.videoId !== v.videoId).map((r) => ({ title: r.title }));
  const supply = (meta: VideoMeta, v: CorpusVideo, kinds: EvidenceKind[]): VideoMeta => ({
    ...meta,
    ...(kinds.includes('channel') ? { channelRecent: uploads(v) } : {}),
    ...(kinds.includes('transcript') ? { transcript: v.transcript ?? '' } : {}),
  });

  const flows = {} as Record<Flow, Result>;
  const decisions = {} as Record<Flow, Map<string, boolean>>;
  for (const flow of FLOWS) {
    decisions[flow] = new Map();
    let asked = 0, total = 0;
    for (const persona of withPhrasings(personas, topics)) {
      const config: ClassifierConfig = { allow: persona.allowPhrases, block: persona.blockPhrases, threshold, channelOverrides: [], videoOverrides: [] };
      const metas = videos.map(flow.startsWith('card') ? card : watch);
      const verdicts: Verdict[] = await classifier.classify(metas, config);
      if (flow.endsWith('closer')) {
        // what the extension does: fetch what a close call asks for, classify again, at most twice,
        // never asking twice for the same kind of evidence
        const tried = metas.map(() => new Set<EvidenceKind>());
        for (let round = 0; round < 2; round++) {
          const pending = verdicts.map((verdict, i) => (verdict.wants ?? []).filter((kind) => !tried[i]!.has(kind)));
          const asking = pending.flatMap((kinds, i) => (kinds.length > 0 ? [i] : []));
          if (asking.length === 0) break;
          if (round === 0) asked += asking.length;
          for (const i of asking) {
            pending[i]!.forEach((kind) => tried[i]!.add(kind));
            metas[i] = supply(metas[i]!, videos[i]!, pending[i]!);
          }
          const again = await classifier.classify(asking.map((i) => metas[i]!), config);
          asking.forEach((i, k) => (verdicts[i] = again[k]!));
        }
      }
      total += videos.length;
      verdicts.forEach((verdict, i) => decisions[flow].set(`${persona.name}|${persona.phrasing}|${videos[i]!.videoId}`, verdict.allowed));
    }
    const r = evaluatePersonas((video, persona) => decisions[flow].get(`${persona.name}|${persona.phrasing}|${video.videoId}`) ?? false, { videos, topics, personas });
    flows[flow] = { accuracy: r.accuracy, wronglyShown: r.wronglyShown, wronglyHidden: r.wronglyHidden, lookups: flow.endsWith('closer') ? asked / total : 0 };
  }

  let shownOnFeed = 0, hiddenOnClick = 0;
  for (const [key, shown] of decisions['card + closer']) {
    if (!shown) continue;
    shownOnFeed++;
    if (!decisions['watch + closer'].get(key)) hiddenOnClick++;
  }
  return { flows, hiddenOnClick: hiddenOnClick / Math.max(1, shownOnFeed) };
}

function table(title: string, { flows, hiddenOnClick }: Measured): string {
  return [
    title,
    'flow             accuracy  wrongly shown  wrongly hidden  lookups',
    ...FLOWS.map((f) => `${f.padEnd(16)} ${pct(flows[f].accuracy).padStart(8)}  ${pct(flows[f].wronglyShown).padStart(13)}  ${pct(flows[f].wronglyHidden).padStart(14)}  ${pct(flows[f].lookups).padStart(7)}`),
    `shown on the feed, then hidden when opened: ${pct(hiddenOnClick)}`,
  ].join('\n');
}

/**
 * What must hold on any set of topics: looking closer never costs accuracy, and stays rare. A
 * transcript can move a page either way, so its error rates may trade a little (half a point).
 */
function expectSoundFlows({ flows }: Measured): void {
  const eps = 0.002;
  const trade = 0.005;
  expect(flows['card + closer'].accuracy).toBeGreaterThanOrEqual(flows.card.accuracy - eps);
  expect(flows['card + closer'].wronglyHidden).toBeLessThanOrEqual(flows.card.wronglyHidden + eps);
  expect(flows.watch.accuracy).toBeGreaterThanOrEqual(flows.card.accuracy - eps);
  expect(flows.watch.wronglyHidden).toBeLessThan(flows.card.wronglyHidden);
  expect(flows['watch + closer'].accuracy).toBeGreaterThanOrEqual(flows.watch.accuracy - eps);
  expect(flows['watch + closer'].wronglyShown).toBeLessThanOrEqual(flows.watch.wronglyShown + trade);
  expect(flows['watch + closer'].wronglyHidden).toBeLessThanOrEqual(flows.watch.wronglyHidden + trade);
  for (const flow of ['card + closer', 'watch + closer'] as const) {
    expect(flows[flow].lookups).toBeGreaterThan(0);
    expect(flows[flow].lookups).toBeLessThan(0.2);
  }
}

describe.skipIf(!hasCorpus)('the shipped engine on real videos (development topics)', () => {
  let results: Measured;
  beforeAll(async () => {
    results = await measure('dev');
    console.log(table(`Development topics, default strictness ${DEFAULT_THRESHOLD}`, results));
  }, 600_000);

  it('decisions are mostly right on feed cards and better on watch pages', () => {
    expect(results.flows.card.accuracy).toBeGreaterThanOrEqual(0.965);
    expect(results.flows['watch + closer'].accuracy).toBeGreaterThanOrEqual(0.975);
  });

  it('looking closer helps, never costs accuracy, and stays rare', () => {
    expectSoundFlows(results);
  });
});

describe.skipIf(!hasCorpus || !hasHoldout)('the shipped engine on topics it was never tuned on', () => {
  it('holds up at the same default strictness', async () => {
    const results = await measure('holdout');
    console.log(table(`Held-out topics, default strictness ${DEFAULT_THRESHOLD}`, results));
    expect(results.flows.card.accuracy).toBeGreaterThanOrEqual(0.955);
    expect(results.flows['watch + closer'].accuracy).toBeGreaterThanOrEqual(0.965);
    expectSoundFlows(results);
  }, 600_000);
});
