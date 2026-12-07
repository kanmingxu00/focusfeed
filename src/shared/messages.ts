import type { ClassifierConfig, TextVerdict, TopicExplanation, Verdict, VideoMeta } from '@/engine/types';
import type { Device } from './settings';
import type { Stats } from './stats';

export interface EngineStatus {
  state: 'idle' | 'loading' | 'ready' | 'error';
  /** 0–1 while loading. */
  progress: number;
  /** The backend actually in use once ready. */
  device: Device | null;
  /** Human-readable note, e.g. a WebGPU → WASM fallback explanation or an error. */
  detail?: string;
}

/** Messages any extension context (content script, popup, options) may send to the background. */
export type ClientMessage =
  | { type: 'classify'; videos: VideoMeta[] }
  | { type: 'score-text'; text: string }
  | { type: 'explain-topic'; topic: string }
  /** Knowledge-base topics that would get this hidden video shown, for the block screen (see Classifier.suggestTopics). */
  | { type: 'suggest-topics'; video: VideoMeta }
  | { type: 'engine-status' }
  /** `device` is the backend the sender wants loaded; without it the stored setting is used. */
  | { type: 'warmup'; device?: Device }
  | { type: 'clear-cache' }
  | { type: 'stats-add'; allowed: number; blocked: number }
  | { type: 'stats-get' }
  | { type: 'stats-reset' };

export interface ClientResponses {
  classify: { verdicts: Verdict[] };
  'score-text': TextVerdict;
  'explain-topic': TopicExplanation;
  'suggest-topics': { topics: string[] };
  'engine-status': EngineStatus;
  warmup: EngineStatus;
  'clear-cache': { ok: true };
  'stats-add': { ok: true };
  'stats-get': Stats;
  'stats-reset': Stats;
}

/** Calls the background makes into the inference runtime (offscreen document → worker). */
export interface EngineApi {
  classify(params: { videos: VideoMeta[]; config: ClassifierConfig; device: Device; alwaysScore: boolean }): Promise<Verdict[]>;
  scoreText(params: { text: string; config: ClassifierConfig; device: Device }): Promise<TextVerdict>;
  explainTopic(params: { topic: string; device: Device }): Promise<TopicExplanation>;
  /** `deepCheck`: whether the watch guard looks closer (it then fetches what a close call asks for). */
  suggestTopics(params: { video: VideoMeta; config: ClassifierConfig; deepCheck: boolean; device: Device }): Promise<string[]>;
  warmup(params: { device: Device }): Promise<EngineStatus>;
  status(params: Record<string, never>): Promise<EngineStatus>;
  clearCache(params: Record<string, never>): Promise<true>;
}

export type EngineMethod = keyof EngineApi;

export interface OffscreenRequest {
  target: 'offscreen';
  method: EngineMethod;
  params: unknown;
}

export type RpcResult<T> = { ok: true; value: T } | { ok: false; error: string };

/** Broadcast by the offscreen document whenever the model status changes. */
export interface EngineStatusBroadcast {
  type: 'engine-status-changed';
  status: EngineStatus;
}

/**
 * A long-lived connection from the popup or options page, held while one of its topic fields contains
 * text that is not committed yet. It carries no text: that lives in the draft store (see drafts.ts).
 * When the port closes the page is gone, and the background finishes what it left in the store.
 */
export const DRAFT_PORT = 'focusfeed:drafts';

/**
 * How often such a page posts on the port. An open port alone does not keep the service worker
 * running; a message does, and this is comfortably inside the 30 seconds of quiet after which
 * Chrome suspends it. Without it the worker would be gone before it could see the port close.
 */
export const DRAFT_HEARTBEAT_MS = 20_000;

export async function send<M extends ClientMessage>(message: M): Promise<ClientResponses[M['type']]> {
  const response = (await chrome.runtime.sendMessage(message)) as RpcResult<ClientResponses[M['type']]> | undefined;
  if (!response) throw new Error('No response from FocusFeed background');
  if (!response.ok) throw new Error(response.error);
  return response.value;
}
