import { env, LogLevel, pipeline, type FeatureExtractionPipeline, type ProgressInfo } from '@huggingface/transformers';
import type { Embedder } from '@/engine/types';
import type { EngineStatus } from '@/shared/messages';
import type { Device } from '@/shared/settings';

export const MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
/** Identifies the vector space; used to namespace the persistent cache. */
export const MODEL_CACHE_TAG = 'all-MiniLM-L6-v2-q8';

/**
 * Everything is loaded from inside the extension package: the model from
 * /models, the ONNX Runtime WebAssembly binary from /ort. No network access.
 */
function configureRuntime(origin: string): void {
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = `${origin}/models/`;
  // The Cache API rejects chrome-extension:// requests, and the files are local anyway.
  env.useBrowserCache = false;
  env.useWasmCache = false;
  // Extension files come without a content length, which the library warns about at every start. Chrome lists
  // warnings under "Errors" for an extension loaded by hand, where they look like a fault.
  env.logLevel = LogLevel.ERROR;

  const wasm = env.backends.onnx.wasm!;
  wasm.wasmPaths = {
    mjs: `${origin}/ort/ort-wasm-simd-threaded.asyncify.mjs`,
    wasm: `${origin}/ort/ort-wasm-simd-threaded.asyncify.wasm`,
  };
  // Multi-threading needs cross-origin isolation; one thread is plenty for a 22M-parameter model.
  wasm.numThreads = 1;
}

/**
 * Lazily loads the model once per runtime and embeds batches of text.
 * If WebGPU is requested but unavailable or fails, falls back to WASM.
 */
export class TransformersEmbedder implements Embedder {
  private extractor: Promise<FeatureExtractionPipeline> | null = null;
  private requested: Device = 'wasm';
  private status: EngineStatus = { state: 'idle', progress: 0, device: null };

  constructor(
    origin: string,
    private readonly onStatus: (status: EngineStatus) => void,
  ) {
    configureRuntime(origin);
  }

  getStatus(): EngineStatus {
    return this.status;
  }

  /** Selects the preferred backend; reloads the model if the preference changed. */
  setDevice(device: Device): void {
    if (device === this.requested) return;
    this.requested = device;
    const previous = this.extractor;
    this.extractor = null;
    void previous?.then((p) => p.dispose()).catch(() => {});
  }

  async ensureLoaded(): Promise<void> {
    await this.load();
  }

  async embed(texts: string[]): Promise<Float32Array[]> {
    if (texts.length === 0) return [];
    const extractor = await this.load();
    const output = await extractor(texts, { pooling: 'mean', normalize: true });
    const [count, dims] = output.dims as [number, number];
    const data = output.data as Float32Array;
    const vectors: Float32Array[] = [];
    for (let i = 0; i < count; i++) vectors.push(data.slice(i * dims, (i + 1) * dims));
    return vectors;
  }

  private load(): Promise<FeatureExtractionPipeline> {
    if (this.extractor) return this.extractor;
    const requested = this.requested;
    const promise = this.create(requested);
    this.extractor = promise;
    promise.catch((error: unknown) => {
      if (this.extractor === promise) this.extractor = null;
      this.setStatus({ state: 'error', progress: 0, device: null, detail: errorMessage(error) });
    });
    return promise;
  }

  private async create(requested: Device): Promise<FeatureExtractionPipeline> {
    this.setStatus({ state: 'loading', progress: 0, device: null });
    const progress_callback = (info: ProgressInfo) => {
      if (info.status === 'progress_total') {
        this.setStatus({ state: 'loading', progress: Math.min(0.99, info.progress / 100), device: null });
      }
    };
    const build = (device: Device) =>
      pipeline('feature-extraction', MODEL_ID, { device, dtype: 'q8', progress_callback });

    let device = requested;
    let detail: string | undefined;
    let extractor: FeatureExtractionPipeline;
    if (requested === 'webgpu') {
      try {
        if (!('gpu' in navigator)) throw new Error('WebGPU is not available in this browser');
        extractor = await build('webgpu');
        await extractor('warm-up', { pooling: 'mean', normalize: true });
      } catch (error) {
        device = 'wasm';
        detail = `WebGPU unavailable, using WebAssembly (${errorMessage(error)})`;
        extractor = await build('wasm');
      }
    } else {
      extractor = await build('wasm');
    }
    this.setStatus({ state: 'ready', progress: 1, device, detail });
    return extractor;
  }

  private setStatus(status: EngineStatus): void {
    this.status = status;
    this.onStatus(status);
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
