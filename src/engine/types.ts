/** Core domain types. Nothing in `src/engine` knows about YouTube's DOM or Chrome APIs. */

/** Everything known about a video at the moment it is classified. Only `videoId` and `title` are required. */
export interface VideoMeta {
  videoId: string;
  title: string;
  channel?: string;
  /** Stable channel identifier when known: an "@handle" or a "UC…" id. */
  channelId?: string;
  /**
   * The channel's "@handle" when `channelId` is its "UC…" id (the watch page knows both; cards only the
   * handle). Used to match channel overrides only, never scored.
   */
  handle?: string;
  /**
   * The channel YouTube shows an opened video under, when that is not the one it was uploaded to: the artist's, for a
   * video on the label's channel ("RihannaVEVO"). Cards name this one. Null when there is no such channel; left out
   * while that is not known yet. Used to match channel overrides only, never scored.
   */
  shownAs?: { channelId: string; channel?: string } | null;
  /** The list a card's link opens its video in. The card of a playlist stands for that playlist, not for the video. */
  playlistId?: string;
  isShort?: boolean;
  /**
   * Where the decision is being made. A 'card' is judged on its title and channel (and, for a close
   * call, the channel's recent uploads). A 'watch' page also has the fields below (and, for a close
   * call, the transcript). Defaults to 'card'.
   */
  surface?: 'card' | 'watch';

  // ---- available on the watch page
  description?: string;
  tags?: string[];
  /** YouTube's own category, e.g. "Education" or "Gaming". */
  category?: string;
  hashtags?: string[];

  // ---- extra evidence a caller may supply for a close call
  /** The start of the transcript. */
  transcript?: string;
  /** The channel's recent uploads. */
  channelRecent?: ChannelUpload[];
}

export interface ChannelUpload {
  title: string;
  description?: string;
}

export type OverrideMode = 'allow' | 'block';

export interface ChannelOverride {
  /** "@handle", "UC…" id, or a channel display name. Compared case-insensitively. */
  key: string;
  /** The channel's other identifiers ("@handle", "UC…" id), saved where both were known, e.g. from the block screen. */
  aliases?: string[];
  label: string;
  mode: OverrideMode;
}

export interface VideoOverride {
  videoId: string;
  label: string;
  mode: OverrideMode;
}

export interface ClassifierConfig {
  /** "Show me" topics, as typed by the user. */
  allow: string[];
  /** "Never show me" topics, as typed by the user. */
  block: string[];
  /** Minimum calibrated relevance score for a topic to count as matched. */
  threshold: number;
  channelOverrides: ChannelOverride[];
  videoOverrides: VideoOverride[];
}

/**
 * Why a video is shown or hidden.
 *  video-override / channel-override  the user decided explicitly
 *  match          it matches a "show me" topic
 *  no-match       whitelist mode and it matches no "show me" topic
 *  blocked-topic  it matches a "never show me" topic (which won over any "show me" match)
 *  not-blocked    blocklist-only mode and it matches no "never show me" topic
 */
export type VerdictReason = 'video-override' | 'channel-override' | 'match' | 'no-match' | 'blocked-topic' | 'not-blocked';

export interface TopicMatch {
  /** The topic exactly as the user typed it. */
  topic: string;
  /** Relevance; compared against the threshold. */
  score: number;
  /** Raw cosine similarity of the strongest piece of evidence. */
  similarity: number;
  /** What produced the score, for people: e.g. "load balancing · tags" or "channel uploads". Empty when it was the title itself. */
  via: string;
}

/** Extra evidence that could still change a close call, if the caller is able to provide it. */
export type EvidenceKind = 'channel' | 'transcript';

export interface Verdict {
  videoId: string;
  allowed: boolean;
  reason: VerdictReason;
  /** Best-matching "show me" topic; null when not scored or there are none. */
  allow: TopicMatch | null;
  /** Best-matching "never show me" topic; null when not scored or there are none. */
  block: TopicMatch | null;
  /** Present only for close calls: evidence the classifier does not have yet. */
  wants?: EvidenceKind[];
}

/** The outcome for a piece of free text (the "try a title" playground). */
export interface TextVerdict {
  allowed: boolean;
  reason: VerdictReason;
  /** Every "show me" topic, best first. */
  allow: TopicMatch[];
  /** Every "never show me" topic, best first. */
  block: TopicMatch[];
}

/** How a typed topic was understood. */
export interface TopicExplanation {
  topic: string;
  /** The known topic it was recognised as, if any. */
  matched: string | null;
  /** Related terms that are matched alongside the topic itself. */
  related: string[];
}

/** Turns text into L2-normalised embedding vectors. */
export interface Embedder {
  embed(texts: string[]): Promise<Float32Array[]>;
}

/** Persistent key → vector store. */
export interface VectorCache {
  getMany(keys: string[]): Promise<(Float32Array | undefined)[]>;
  putMany(entries: { key: string; vector: Float32Array }[]): Promise<void>;
  clear(): Promise<void>;
}
