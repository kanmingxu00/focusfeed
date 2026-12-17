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

    it('a typed handle finds a card that shows only id and name, when it is the name without its spaces', () => {
      const typed = { key: '@TaylorSwift', label: '@TaylorSwift', mode: 'block' as const };
      const artistCard = { channel: 'Taylor Swift', channelId: 'UCqECaJ8Gagnn7YCbPEzWH6g' };
      expect(findChannelOverride(artistCard, [typed])).toBe(typed);
      expect(findChannelOverride({ ...artistCard, channel: 'Taylor Swift Fans' }, [typed])).toBeUndefined();
      // A card that shows a handle is told by that.
      expect(findChannelOverride({ channel: 'Taylor Swift', channelId: '@taylor-swift' }, [typed])).toBeUndefined();
    });

    it('a typed name counts with or without its spaces', () => {
      const typed = (key: string) => ({ key, label: key, mode: 'allow' as const });
      const spaced = typed('Imagine Dragons');
      expect(findChannelOverride({ channel: 'ImagineDragons', channelId: 'UCT9zcQNlyht7fRlcjmflRSA' }, [spaced])).toBe(spaced);
      expect(findChannelOverride({ channel: 'Playlist', channelId: '@imagine.dragons' }, [spaced])).toBe(spaced);
      expect(findChannelOverride({ channel: 'Imagine Dragons Live', channelId: '@IDlive' }, [spaced])).toBeUndefined();
      expect(findChannelOverride({ channel: '...' }, [typed('-')])).toBeUndefined();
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

  describe("a music video on the label's channel, shown under the artist's", () => {
    const ARTIST = 'UCcgqSM4YEo5vVQpqwN-MaNw';
    const LABEL = 'UC2xskkQVFEpLcGFnNSLQY0A';
    const watch: VideoMeta = {
      ...{ videoId: 'lWA2pjMjpBs', title: 'Rihanna - Diamonds' },
      ...{ channel: 'RihannaVEVO', channelId: LABEL, handle: '@RihannaVEVO', shownAs: { channelId: ARTIST, channel: 'Rihanna' } },
    };
    const card: VideoMeta = { videoId: 'lWA2pjMjpBs', title: 'Rihanna - Diamonds', channel: 'Rihanna', channelId: ARTIST };
    const onHerPage: VideoMeta = { ...card, handle: '@rihanna' };

    it('a choice saved from the block screen is about the artist, and holds on the cards as well', () => {
      const saved = channelOverrideFor(watch, 'allow')!;
      expect(saved).toEqual({ key: ARTIST, aliases: [LABEL], label: 'Rihanna', mode: 'allow' });
      for (const meta of [watch, { ...watch, shownAs: undefined }, card, onHerPage, { channel: 'Rihanna', channelId: '@rihanna' }]) {
        expect(findChannelOverride(meta, [saved]), JSON.stringify(meta)).toBe(saved);
      }
    });

    it('a typed choice about the artist holds for the opened video', () => {
      for (const key of ['@rihanna', 'Rihanna', ARTIST]) {
        const typed = { key, label: key, mode: 'block' as const };
        expect(findChannelOverride(watch, [typed]), key).toBe(typed);
        expect(findChannelOverride(card, [typed]), key).toBe(typed);
      }
    });

    it("one about the label's channel still counts, after one about the artist", () => {
      const label = { key: '@RihannaVEVO', label: '@RihannaVEVO', mode: 'allow' as const };
      const artist = { key: ARTIST, label: 'Rihanna', mode: 'block' as const };
      expect(findChannelOverride(watch, [label])).toBe(label);
      expect(findChannelOverride(watch, [label, artist])).toBe(artist);
    });
  });
});
