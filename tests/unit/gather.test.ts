import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VideoMeta } from '@/engine/types';
import { fetchChannel, fetchTranscript } from '@/youtube/evidence';
import { gatherEvidence, type GatherOptions } from '@/youtube/gather';
import type { PageBridge } from '@/youtube/page-bridge';
import { fakeBridge } from '../helpers/watch-fakes';

/**
 * Which lookups a close call leads to (src/youtube/gather.ts). How each lookup is sent is tested in
 * evidence-lookups.test.ts; here the lookups themselves are stand-ins.
 */

vi.mock('@/youtube/evidence', () => ({ fetchChannel: vi.fn(), fetchTranscript: vi.fn() }));

const UC = `UC${'x'.repeat(22)}`;
const UPLOADS = [{ title: 'An upload' }];
const META: VideoMeta = { videoId: 'aaaaaaaaaaa', title: 'A close call', channel: 'Someone' };

function options(surface: GatherOptions['surface'], extra: Partial<GatherOptions> = {}) {
  const { bridge } = fakeBridge();
  return { bridge, options: { bridge: bridge as unknown as PageBridge, surface, timeoutMs: 1000, ...extra } };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(fetchTranscript).mockReset().mockResolvedValue('what the video says');
  vi.mocked(fetchChannel).mockReset().mockResolvedValue(UPLOADS);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the transcript', () => {
  it('is looked up only for the video the user has opened', async () => {
    const card = options('card');
    expect(await gatherEvidence(META, ['transcript'], card.options)).toBe(META);
    expect(fetchTranscript).not.toHaveBeenCalled();

    const watch = options('watch');
    expect(await gatherEvidence(META, ['transcript'], watch.options)).toEqual({ ...META, transcript: 'what the video says' });
    expect(fetchTranscript).toHaveBeenCalledExactlyOnceWith(META.videoId, null);
  });

  it('is not looked up again when the video already has it', async () => {
    const meta = { ...META, transcript: 'already here' };
    expect(await gatherEvidence(meta, ['transcript'], options('watch').options)).toBe(meta);
    expect(fetchTranscript).not.toHaveBeenCalled();
  });
});

describe("the channel's recent uploads", () => {
  it('use the channel id the video carries, ahead of feed cards on the watch page only', async () => {
    const meta = { ...META, channelId: UC };
    expect(await gatherEvidence(meta, ['channel'], options('watch').options)).toEqual({ ...meta, channelRecent: UPLOADS });
    expect(fetchChannel).toHaveBeenLastCalledWith(UC, META.videoId, true);

    await gatherEvidence(meta, ['channel'], options('card').options);
    expect(fetchChannel).toHaveBeenLastCalledWith(UC, META.videoId, false);
  });

  it('take the channel id resolved for the batch, else ask the page, and give up without one', async () => {
    const batch = options('card', { channelIds: { [META.videoId]: UC } });
    await gatherEvidence({ ...META, channelId: '@someone' }, ['channel'], batch.options);
    expect(batch.bridge.channelIds).not.toHaveBeenCalled();
    expect(fetchChannel).toHaveBeenLastCalledWith(UC, META.videoId, false);

    const asking = options('card');
    asking.bridge.channelIds.mockResolvedValue({ [META.videoId]: UC });
    await gatherEvidence(META, ['channel'], asking.options);
    expect(asking.bridge.channelIds).toHaveBeenCalledWith([META.videoId]);
    expect(fetchChannel).toHaveBeenCalledTimes(2);

    vi.mocked(fetchChannel).mockClear();
    expect(await gatherEvidence(META, ['channel'], options('card').options)).toBe(META);
    expect(fetchChannel).not.toHaveBeenCalled();
  });
});

describe('time and failure', () => {
  it('returns what arrived in time and leaves out the rest', async () => {
    vi.mocked(fetchTranscript).mockReturnValue(new Promise(() => {}));
    const pending = gatherEvidence({ ...META, channelId: UC }, ['transcript', 'channel'], options('watch').options);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await pending).toEqual({ ...META, channelId: UC, channelRecent: UPLOADS });
  });

  it('returns the very same video when nothing could be added', async () => {
    vi.mocked(fetchTranscript).mockResolvedValue(null);
    vi.mocked(fetchChannel).mockRejectedValue(new Error('offline'));
    const meta = { ...META, channelId: UC };
    expect(await gatherEvidence(meta, ['transcript', 'channel'], options('watch').options)).toBe(meta);
  });
});
