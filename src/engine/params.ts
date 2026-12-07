/**
 * Every constant of the scoring pipeline in one place.
 *
 * The pipeline and its constants came out of a bake-off on real YouTube videos (eval/; summarised in
 * the README): ten research questions answered independently, each checked by a skeptic, then combined
 * by three independent integrators and examined on topics that played no part in the design. Where a
 * constant depends on the score scale it was derived without labels, from how unrelated topic-video
 * pairs score ("null" pairs), and only then checked against the labelled videos.
 *
 * Scores are "relevance units": one unit is 0.1 of cosine similarity after local scaling. An unrelated
 * video sits around 0 to 1; DEFAULT_THRESHOLD is passed by about 1% of unrelated pairs.
 */
export const SCORING = {
  // ---- local scaling: what makes one threshold work for every topic
  /** How much of each local correction (the anchor's ceiling, the text's crowd) is subtracted from a cosine. */
  localWeight: 0.5,
  /** An anchor's "ceiling" is the mean of its this-many best cosines to the reference titles. */
  ceilingK: 3,
  /** The ceiling of a typical topic name. Centring on it means a typical topic gets no correction at all. */
  ceilingReference: 0.3,
  /** A text's "crowd" is the mean of its this-many best cosines to the knowledge-base topic names. */
  crowdK: 10,
  /**
   * Only crowding above this quantile of the reference titles' own crowd counts. Without a floor, text the
   * knowledge base does not recognise would get a bonus for every topic.
   */
  crowdFloorQuantile: 0.25,
  /** One relevance unit is this much scaled cosine. */
  unit: 0.1,

  // ---- topic representation
  /** A related term counts this much, the typed words the rest, when the term matches better. */
  termWeight: 0.6,
  /**
   * More anchors mean more chances to match by accident: n related terms raise a topic's scores on
   * unrelated videos by about this much per log2(1 + n). Subtracting it puts topics with and without
   * related terms on one scale.
   */
  termPenaltyPerLog2: 0.105,
  maxTerms: 16,
  /** A typed topic uses a curated lexicon entry only when it is essentially the same phrase. */
  lexiconMinSimilarity: 0.85,

  // ---- watch page
  descriptionChars: 600,
  maxTags: 40,
  /** The best watch-only text must beat the title by this much: three more texts are three more chances to match by accident. */
  watchHandicap: 0.3,

  // ---- channel's recent uploads (feed cards, close calls only)
  channelUploads: 15,
  channelTopK: 3,
  /** The lifted score moves this share of the way from the card's own score to the channel's profile. */
  channelWeight: 0.5,
  /** "The best 3 of 15 titles" is biased upwards by about this much compared with one title. */
  channelBias: 0.5,
  /** A card is a close call when its score is less than this far below the threshold. */
  channelBand: 1,

  // ---- transcript (watch page, close calls only)
  transcriptChars: 1800,
  transcriptChunk: 600,
  transcriptMaxChunks: 3,
  /** A chunk after the first that is shorter than this says too little to count as much as a full one. */
  transcriptMinChunk: 200,
  /** Fewer distinct words than this is not speech worth judging (music, noise captions). */
  transcriptMinDistinctWords: 50,
  /** The transcript's opinion counts half as much as the page's. */
  transcriptWeight: 0.5,
  /** A transcript scoring exactly this neither helps nor hurts. Speech wanders more than titles, so it sits below the default threshold. */
  transcriptNeutral: 2.4,
  /** A watch page is a close call when its score is within this distance of the threshold. */
  transcriptBand: 0.5,
} as const;

/**
 * One-tap topic suggestions on the block screen (an opt-in setting). They come from the fixed knowledge base,
 * never from words picked out of a video, and each is checked by scoring it exactly as a typed topic.
 */
export const SUGGESTIONS = {
  /** At most this many knowledge-base topics nearest the video are tried. */
  candidates: 8,
  /**
   * Only topics whose names are within this cosine of the nearest one are tried. Further down the names are
   * less and less about the video: trying them mostly added unrelated offers.
   */
  window: 0.05,
  /** At most this many are offered, nearest first. */
  count: 3,
  /**
   * A topic is never suggested when a never-show topic scores its name, read as a title, at least this high:
   * then it is the same thing under another name ("Bitcoin" when "crypto" is never shown, about 5). Merely
   * neighbouring topics ("investing", "stock market") score up to about 4 and stay possible.
   */
  sameAsNeverShow: 4.5,
  /**
   * A one-word name can belong to something else that the video is about ("Tesla" the cars for a film on
   * Nikola Tesla, "Netflix" the shows for a talk on Netflix's servers). Its related terms, embedded without
   * the name and leaving out any that contain a word of it, must then score the video at least this high, on
   * the usual scale. On the development videos this takes out the "Netflix" offers (1.0 to 1.7) and
   * "cryptids" for a crypto coin list (1.98), and no offer of the right meaning (the lowest scored 2.15). It
   * is fooled when the terms themselves look like the video, often through a shared word: "cleaning" (4.2,
   * through "clean with me") for a clean-tone guitar video, "wildfires" (4.4) for a Fireship video,
   * "anthropology" (3.4) for one on Anthropic, "Rust" (2.5, through "rustc compiler") on a rust-removal page.
   * Longer names say what they mean and are not checked, nor is a name whose every term repeats it ("TOPIK").
   */
  senseSupport: 2,
} as const;

/** The default strictness: about 1% of unrelated topic-video pairs score this high. */
export const DEFAULT_THRESHOLD = 2.75;
export const THRESHOLD_MIN = 1.25;
export const THRESHOLD_MAX = 4.25;
export const THRESHOLD_STEP = 0.05;
