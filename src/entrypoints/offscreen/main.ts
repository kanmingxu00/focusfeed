/**
 * Offscreen document: hosts the inference Web Worker and relays RPC between it
 * and the background service worker. It outlives service-worker suspension, so
 * the model stays loaded while the service worker comes and goes.
 */
import type { EngineStatusBroadcast, OffscreenRequest } from '@/shared/messages';
import { WorkerSupervisor } from './worker-supervisor';

const supervisor = new WorkerSupervisor(
  () => new Worker(new URL('../../inference/worker.ts', import.meta.url), { type: 'module' }),
  (status) => {
    const broadcast: EngineStatusBroadcast = { type: 'engine-status-changed', status };
    // Nobody may be listening (popup closed, service worker asleep) — that is fine.
    chrome.runtime.sendMessage(broadcast).catch(() => {});
  },
);

chrome.runtime.onMessage.addListener((message: OffscreenRequest, _sender, sendResponse) => {
  if (message?.target !== 'offscreen') return;
  void supervisor.request(message.method, message.params).then(sendResponse);
  return true; // respond asynchronously
});
