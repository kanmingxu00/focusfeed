/**
 * Personas: a whitelist ("allow") and a blacklist ("block") of topic keys.
 * `half` splits the development personas into two disjoint topic groups so that a
 * threshold or weight tuned on one half can be checked on the other.
 */
export const DEV_PERSONAS = [
  { name: 'backend engineer', half: 'A', allow: ['system-design', 'programming'], block: ['tech-news'] },
  { name: 'system design only', half: 'A', allow: ['system-design'], block: [] },
  { name: 'pianist', half: 'A', allow: ['piano-performance'], block: [] },
  { name: 'musician', half: 'A', allow: ['piano-performance', 'guitar'], block: [] },
  { name: 'Chinese learner', half: 'A', allow: ['learn-chinese'], block: [] },
  { name: 'coder, no drama', half: 'A', allow: ['programming'], block: ['tech-news'] },
  { name: 'blocklist only A', half: 'A', allow: [], block: ['tech-news', 'guitar'] },
  { name: 'mixed A', half: 'A', allow: ['learn-chinese', 'guitar', 'system-design'], block: [] },
  { name: 'investor, no crypto', half: 'B', allow: ['personal-finance'], block: ['crypto'] },
  { name: 'home cook, no mukbang', half: 'B', allow: ['cooking'], block: ['mukbang'] },
  { name: 'Spanish learner', half: 'B', allow: ['learn-spanish'], block: [] },
  { name: 'basketball', half: 'B', allow: ['basketball'], block: [] },
  { name: 'mixed B', half: 'B', allow: ['cooking', 'basketball', 'personal-finance'], block: ['mukbang', 'crypto'] },
  { name: 'crypto fan', half: 'B', allow: ['crypto'], block: [] },
  { name: 'blocklist only B', half: 'B', allow: [], block: ['crypto', 'mukbang'] },
  { name: 'mukbang fan', half: 'B', allow: ['mukbang'], block: [] },
];

export const HOLDOUT_PERSONAS = [
  { name: 'maker', half: 'H', allow: ['woodworking', 'home-renovation'], block: [] },
  { name: 'woodworker only', half: 'H', allow: ['woodworking'], block: [] },
  { name: 'science, no nonsense', half: 'H', allow: ['physics', 'machine-learning'], block: ['conspiracy', 'ai-news'] },
  { name: 'gamer, no Fortnite', half: 'H', allow: ['gaming'], block: ['fortnite'] },
  { name: 'chess and lifting', half: 'H', allow: ['chess', 'strength-training'], block: [] },
  { name: 'classical listener', half: 'H', allow: ['classical-music'], block: [] },
  { name: 'ML researcher, no hype', half: 'H', allow: ['machine-learning'], block: ['ai-news'] },
  { name: 'blocklist only H', half: 'H', allow: [], block: ['gaming', 'conspiracy', 'ai-news'] },
  { name: 'physics, no conspiracy', half: 'H', allow: ['physics'], block: ['conspiracy'] },
  { name: 'mixed H', half: 'H', allow: ['chess', 'physics', 'woodworking', 'classical-music'], block: ['fortnite', 'conspiracy'] },
];

/**
 * What a reasonable user with this persona expects for a video:
 * 'show', 'hide', or 'borderline' (either outcome is acceptable; excluded from accuracy).
 */
export function expected(video, persona) {
  const label = (key) => video.labels?.[key] ?? 'no';
  const best = (keys) => (keys.some((k) => label(k) === 'yes') ? 'yes' : keys.some((k) => label(k) === 'borderline') ? 'borderline' : 'no');
  const blocked = best(persona.block);
  if (persona.allow.length === 0) return blocked === 'yes' ? 'hide' : blocked === 'borderline' ? 'borderline' : 'show';
  const allowed = best(persona.allow);
  if (allowed === 'no') return 'hide';
  if (blocked === 'yes') return 'hide';
  if (allowed === 'borderline' || blocked === 'borderline') return 'borderline';
  return 'show';
}

/** Expands personas into one variant per phrasing index, mapping topic keys to what the user would type. */
export function withPhrasings(personas, topics, phrasingIndexes = [0, 1, 2]) {
  const byKey = new Map(topics.map((t) => [t.key, t]));
  const phrase = (key, i) => {
    const t = byKey.get(key);
    if (!t) throw new Error(`Unknown topic key ${key}`);
    return t.phrasings[i % t.phrasings.length];
  };
  return personas.flatMap((p) =>
    phrasingIndexes.map((i) => ({ ...p, phrasing: i, allowPhrases: p.allow.map((k) => phrase(k, i)), blockPhrases: p.block.map((k) => phrase(k, i)) })),
  );
}
