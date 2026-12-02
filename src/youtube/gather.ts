import type { EvidenceKind, VideoMeta } from '@/engine/types';
import { fetchChannel, fetchTranscript } from './evidence';
import type { PageBridge } from './page-bridge';

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([promise, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);

const isChannelId = (value: string | undefined): value is string => /^UC[\w-]{10,}$/.test(value ?? '');

export interface GatherOptions {
  bridge: PageBridge;
  /** A transcript is only ever fetched for the video the user has opened. */
  surface: 'watch' | 'card';
  timeoutMs: number;
  /** Channel ids already resolved for a batch of cards. */
  channelIds?: Record<string, string>;
}

/**
 * Collects the evidence a close call asks for and returns the video with it attached.
 * Whatever cannot be obtained in time is simply left out; the same object comes back
 * when nothing could be added.
 */
export async function gatherEvidence(meta: VideoMeta, wants: EvidenceKind[], options: GatherOptions): Promise<VideoMeta> {
  const { bridge, surface, timeoutMs } = options;
  const additions: Partial<VideoMeta> = {};
  const tasks: Promise<unknown>[] = [];

  if (surface === 'watch' && wants.includes('transcript') && !meta.transcript) {
    tasks.push(fetchTranscript(meta.videoId, bridge.client).then((transcript) => transcript && (additions.transcript = transcript)));
  }
  if (wants.includes('channel') && !meta.channelRecent) {
    tasks.push(
      (async () => {
        const channelId = isChannelId(meta.channelId)
          ? meta.channelId
          : (options.channelIds?.[meta.videoId] ?? (await bridge.channelIds([meta.videoId]))[meta.videoId]);
        if (!isChannelId(channelId)) return;
        // The open video's own lookup goes ahead of any queued for feed cards.
        const uploads = await fetchChannel(channelId, meta.videoId, surface === 'watch');
        if (uploads) additions.channelRecent = uploads;
      })(),
    );
  }

  if (tasks.length === 0) return meta;
  await withTimeout(Promise.allSettled(tasks), timeoutMs);
  return Object.keys(additions).length > 0 ? { ...meta, ...additions } : meta;
}
