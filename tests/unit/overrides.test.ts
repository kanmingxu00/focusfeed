import { describe, expect, it } from 'vitest';
import { channelOverrideFor, findChannelOverride, normalizeChannelKey, resolveOverride } from '@/engine/overrides';
import type { ChannelOverride, VideoMeta } from '@/engine/types';

const video: VideoMeta = { videoId: 'abcdefghijk', title: 't', channel: 'ByteByteGo', channelId: '@ByteByteGo' };

describe('overrides', () => {
  it('normalises handles, names and URLs to the same key', () => {
    expect(normalizeChannelKey('@ByteByteGo')).toBe('bytebytego');
    expect(normalizeChannelKey(' bytebytego ')).toBe('bytebytego');
    expect(normalizeChannelKey('https://www.youtube.com/@ByteByteGo/videos')).toBe('bytebytego');
    expect(normalizeChannelKey('https://youtube.com/channel/UCabc123?x=1')).toBe('ucabc123');
    expect(normalizeChannelKey(undefined)).toBe('');
  });

  it('matches a channel by handle or display name', () => {
    const byHandle: ChannelOverride[] = [{ key: '@bytebytego', label: 'B', mode: 'allow' }];
    const byName: ChannelOverride[] = [{ key: 'ByteByteGo', label: 'B', mode: 'block' }];
    expect(findChannelOverride(video, byHandle)?.mode).toBe('allow');
    expect(findChannelOverride({ channel: 'ByteByteGo' }, byName)?.mode).toBe('block');
    expect(findChannelOverride({ channel: 'Someone else' }, byName)).toBeUndefined();
    expect(findChannelOverride({}, byName)).toBeUndefined();
  });

  it('video overrides beat channel overrides', () => {
    const decision = resolveOverride(video, {
      channelOverrides: [{ key: '@bytebytego', label: 'B', mode: 'allow' }],
      videoOverrides: [{ videoId: 'abcdefghijk', label: 'v', mode: 'block' }],
    });
    expect(decision).toEqual({ mode: 'block', reason: 'video-override' });
  });

  it('returns undefined without a matching override', () => {
    expect(resolveOverride(video, { channelOverrides: [], videoOverrides: [] })).toBeUndefined();
  });

  describe('one channel on the watch page and on feed cards', () => {
    const UC = 'UCsBjURrPoezykLs9EqgamOA';
    // The watch page knows the channel id, the handle and the name; a card the handle and the name.
    const watch: VideoMeta = { videoId: 'aaaaaaaaaaa', title: 't', channel: 'Fireship', channelId: UC, handle: '@Fireship' };
    const card: VideoMeta = { videoId: 'bbbbbbbbbbb', title: 't', channel: 'Fireship', channelId: '@Fireship' };
    const lookAlike: VideoMeta = { videoId: 'ccccccccccc', title: 't', channel: 'Fireship', channelId: '@fireship-fan' };

    it('an override saved from the block screen applies on both, but not to a look-alike', () => {
      const saved = channelOverrideFor(watch, 'allow')!;
      expect(saved).toEqual({ key: UC, aliases: ['@Fireship'], label: 'Fireship', mode: 'allow' });
      expect(findChannelOverride(watch, [saved])).toBe(saved);
      expect(findChannelOverride(card, [saved])).toBe(saved);
      expect(findChannelOverride(lookAlike, [saved])).toBeUndefined();
    });

    it('a typed handle applies on the watch page too', () => {
      const typed = { key: '@fireship', label: '@fireship', mode: 'block' as const };
      expect(findChannelOverride(watch, [typed])).toBe(typed);
      expect(findChannelOverride(card, [typed])).toBe(typed);
      expect(findChannelOverride(lookAlike, [typed])).toBeUndefined();
    });

    it('an older block-screen override (channel id only) reaches cards by its saved name', () => {
      const older = { key: UC, label: 'Fireship', mode: 'allow' as const };
      expect(findChannelOverride(card, [older])).toBe(older);
      // A channel id of another channel is a different channel, whatever its name.
      expect(findChannelOverride({ ...watch, channelId: 'UCxxxxxxxxxxxxxxxxxxxxxx', handle: undefined }, [older])).toBeUndefined();
    });

    it('a typed display name still matches by name, as documented', () => {
      const byName = { key: 'Fireship', label: 'Fireship', mode: 'block' as const };
      expect(findChannelOverride(watch, [byName])).toBe(byName);
      expect(findChannelOverride(card, [byName])).toBe(byName);
    });

    it('takes a typed handle that starts with "UC" for a handle, not a channel id', () => {
      const ucla: VideoMeta = { videoId: 'ddddddddddd', title: 't', channel: 'UCLA Athletics', channelId: '@UCLAAthletics' };
      const typed = { key: 'UCLAAthletics', label: 'UCLAAthletics', mode: 'block' as const };
      expect(findChannelOverride(ucla, [typed])).toBe(typed);
    });

    it('ignores malformed stored aliases and needs a channel to save one', () => {
      const odd = { key: UC, aliases: 'nope' as unknown as string[], label: 'Fireship', mode: 'allow' as const };
      expect(findChannelOverride(watch, [odd])).toBe(odd);
      expect(channelOverrideFor({}, 'allow')).toBeNull();
      expect(channelOverrideFor({ channel: 'Name only' }, 'block')).toEqual({ key: 'Name only', label: 'Name only', mode: 'block' });
    });
  });
});
