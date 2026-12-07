/**
 * Inference worker. Runs inside the offscreen document, off every page's main
 * thread, and owns the single model instance for the whole extension.
 */
import { Classifier } from '@/engine/classifier';
import { EmbeddingService } from '@/engine/embedding-service';
import { IdbVectorCache } from '@/engine/idb-cache';
import { knowledgeBaseFromFiles } from '@/engine/kb';
import type { EngineApi, EngineMethod, EngineStatus, RpcResult } from '@/shared/messages';
import { MODEL_CACHE_TAG, TransformersEmbedder } from './transformers-embedder';

export type WorkerRequest = { id: number; method: EngineMethod; params: unknown };
export type WorkerMessage =
  | { kind: 'result'; id: number; result: RpcResult<unknown> }
  | { kind: 'status'; status: EngineStatus };

const post = (message: WorkerMessage) => self.postMessage(message);

const embedder = new TransformersEmbedder(self.location.origin, (status) => post({ kind: 'status', status }));
const embeddings = new EmbeddingService(embedder, new IdbVectorCache(`focusfeed-vectors-${MODEL_CACHE_TAG}`));
/** The knowledge base ships inside the extension package (public/kb). */
async function loadKnowledgeBase() {
  const [topics, names] = await Promise.all([
    fetch(`${self.location.origin}/kb/topics.json`).then((r) => r.json()),
    fetch(`${self.location.origin}/kb/names.i8`).then((r) => r.arrayBuffer()),
  ]);
  return knowledgeBaseFromFiles(topics, names);
}

const classifier = new Classifier(embeddings, loadKnowledgeBase);

const api: EngineApi = {
  async classify({ videos, config, device, alwaysScore }) {
    embedder.setDevice(device);
    return classifier.classify(videos, config, { alwaysScore });
  },
  async scoreText({ text, config, device }) {
    embedder.setDevice(device);
    return classifier.scoreText(text, config);
  },
  async explainTopic({ topic, device }) {
    embedder.setDevice(device);
    return classifier.explainTopic(topic);
  },
  async suggestTopics({ video, config, deepCheck, device }) {
    embedder.setDevice(device);
    return classifier.suggestTopics(video, config, { deepCheck });
  },
  async warmup({ device }) {
    embedder.setDevice(device);
    await embedder.ensureLoaded();
    return embedder.getStatus();
  },
  async status() {
    return embedder.getStatus();
  },
  async clearCache() {
    await embeddings.clear();
    return true;
  },
};

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, method, params } = event.data;
  try {
    const handler = api[method] as (p: unknown) => Promise<unknown>;
    post({ kind: 'result', id, result: { ok: true, value: await handler(params) } });
  } catch (error) {
    post({ kind: 'result', id, result: { ok: false, error: error instanceof Error ? error.message : String(error) } });
  }
};
