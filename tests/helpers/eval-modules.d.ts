// Type declarations for the plain-JavaScript evaluation harness (eval/lib), so tests can reuse it.
declare module '*/eval/lib/embed.mjs' {
  export const ROOT: string;
  export function embedAll(texts: string[]): Promise<void>;
  export function E(text: string): Float32Array | null;
}

declare module '*/eval/lib/data.mjs' {
  export interface CorpusVideo {
    videoId: string;
    title: string;
    channel: string;
    channelId: string;
    category: string;
    tags: string[];
    description: string;
    chapters: string[];
    hashtags: string[];
    comments: { text: string; likes: string }[];
    transcript: string;
    search?: { snippet: string };
    labels: Record<string, 'yes' | 'borderline'>;
    split: string;
  }
  export interface CorpusTopic {
    key: string;
    split: string;
    phrasings: string[];
    definition: string;
  }
  export function loadTopics(split?: string): CorpusTopic[];
  export function loadVideos(split?: string): CorpusVideo[];
  export function loadChannels(split?: string): Record<string, { title: string; recent: { videoId: string; title: string; description: string }[] }>;
  export function fieldsFor(video: CorpusVideo, tier: string, channels?: object): Record<string, any>;
  export const TIERS: Record<string, string[]>;
}

declare module '*/eval/lib/metrics.mjs' {
  export function evaluateScorer(
    score: (video: any, phrase: string) => number,
    options: { videos: any[]; topics: any[]; phrasings?: number[] },
  ): { mAP: number; macroF1: number; tau: number; cvMacroF1: number; oracleMacroF1: number; perTopic: any[] };
  export function evaluatePersonas(
    decide: (video: any, persona: any) => boolean,
    options: { videos: any[]; topics: any[]; personas: any[]; phrasings?: number[] },
  ): { accuracy: number; wronglyShown: number; wronglyHidden: number; perPersona: any[] };
  export function pct(x: number): string;
}

declare module '*/eval/lib/personas.mjs' {
  export const DEV_PERSONAS: { name: string; half: string; allow: string[]; block: string[] }[];
  export const HOLDOUT_PERSONAS: { name: string; half: string; allow: string[]; block: string[] }[];
  export function expected(video: any, persona: any): 'show' | 'hide' | 'borderline';
  export function withPhrasings(personas: any[], topics: any[], phrasingIndexes?: number[]): any[];
}
