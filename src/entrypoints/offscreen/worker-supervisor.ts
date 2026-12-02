import type { WorkerMessage, WorkerRequest } from '@/inference/worker';
import type { EngineMethod, EngineStatus, RpcResult } from '@/shared/messages';

/** The part of a Web Worker used here, so that tests can stand in a fake. */
export interface InferenceWorker {
  onmessage: ((event: MessageEvent<WorkerMessage>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(request: WorkerRequest): void;
  terminate(): void;
}

/**
 * A worker that has requests waiting and has posted nothing for this long is taken to be stuck.
 * It is a limit on silence, not on a request's duration: loading the model reports progress all
 * the way, so a slow first load is never mistaken for a hang.
 */
export const SILENCE_LIMIT_MS = 90_000;

/** A worker is started at most this often, so a failure that repeats on every start cannot loop model loads. */
export const RESTART_INTERVAL_MS = 30_000;

/**
 * Owns the inference worker and guarantees every request an answer. A worker that crashes or
 * stops responding is discarded, its waiting requests are answered with an error (callers retry),
 * and the next request starts a fresh one.
 */
export class WorkerSupervisor {
  private worker: InferenceWorker | null = null;
  private startedAt = Number.NEGATIVE_INFINITY;
  private failure = '';
  private nextId = 1;
  private readonly waiting = new Map<number, (result: RpcResult<unknown>) => void>();
  private silence: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly create: () => InferenceWorker,
    private readonly onStatus: (status: EngineStatus) => void,
  ) {}

  request(method: EngineMethod, params: unknown): Promise<RpcResult<unknown>> {
    const worker = this.worker ?? this.start();
    if (!worker) return Promise.resolve({ ok: false, error: this.failure });
    return new Promise((resolve) => {
      const id = this.nextId++;
      this.waiting.set(id, resolve);
      worker.postMessage({ id, method, params });
      // A further request is no sign of life: the countdown only starts with the first one waiting.
      if (this.waiting.size === 1) this.listenForSilence();
    });
  }

  /** Starts a worker, unless the last one was started too recently to try again yet. */
  private start(): InferenceWorker | null {
    if (Date.now() - this.startedAt < RESTART_INTERVAL_MS) return null;
    this.startedAt = Date.now();
    try {
      const worker = this.create();
      worker.onmessage = (event) => this.receive(event.data);
      // A module script that cannot be fetched or parsed fires a plain error event with no message.
      worker.onerror = (event) => this.discard(`Inference worker crashed: ${event.message || 'its script did not load'}`);
      this.worker = worker;
    } catch (error) {
      this.failure = `Inference worker could not start: ${error instanceof Error ? error.message : String(error)}`;
    }
    return this.worker;
  }

  private receive(message: WorkerMessage): void {
    if (message.kind === 'status') {
      this.onStatus(message.status);
    } else {
      this.waiting.get(message.id)?.(message.result);
      this.waiting.delete(message.id);
    }
    this.listenForSilence();
  }

  /** Restarts the countdown while requests are waiting, and stops it when none are. */
  private listenForSilence(): void {
    if (this.silence) clearTimeout(this.silence);
    this.silence =
      this.waiting.size > 0 ? setTimeout(() => this.discard('Inference worker stopped responding'), SILENCE_LIMIT_MS) : null;
  }

  private discard(reason: string): void {
    this.failure = reason;
    this.worker?.terminate();
    this.worker = null;
    const abandoned = [...this.waiting.values()];
    this.waiting.clear();
    this.listenForSilence();
    for (const resolve of abandoned) resolve({ ok: false, error: reason });
  }
}
