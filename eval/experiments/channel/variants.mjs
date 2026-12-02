// Results table: the recommended lift next to the alternatives, with persona metrics, through the harness report().
// node eval/experiments/channel/variants.mjs
import { report } from '../../lib/run.mjs';
import { makeChannelModel } from './best.mjs';
import { buildFeatures, meanOf, topK } from './features.mjs';

const tiers = ['card+channel', 'watch+channel'];
const viaModel = (options) => async (ctx) => (await makeChannelModel(ctx, options)).score;
const viaFeatures = (combine) => async (ctx) => { const F = await buildFeatures(ctx); return (v, p) => combine(F, v, p); };

await report('RECOMMENDED lift: max(b, (b + top3)/2), 15 uploads', viaModel({}), { tiers });
await report('lift + channelSelf description as a second text', viaModel({ useSelf: true }), { tiers: ['card+channel'] });
await report('lift with top1 (max upload)', viaModel({ topK: 1 }), { tiers });
await report('lift with 5 uploads only (top3)', viaModel({ uploads: 5 }), { tiers });
await report('lift weight 0.3', viaModel({ weight: 0.3 }), { tiers });
await report('lift weight 0.7', viaModel({ weight: 0.7 }), { tiers });
await report('channel as proof: max(b, top3)', viaModel({ weight: 1 }), { tiers });
await report('lift with mean of all uploads', viaModel({ topK: 99 }), { tiers });
await report('linear blend: b + 0.5·mean(uploads)', viaFeatures((F, v, p) => F.base(v, p) + 0.5 * (meanOf(F.uploads(v, p)) ?? 0)), { tiers });
await report('linear blend: b + 0.5·top3', viaFeatures((F, v, p) => F.base(v, p) + 0.5 * (topK(F.uploads(v, p), 3) ?? 0)), { tiers });
await report('lift with one-embedding profile (15 titles concatenated)', viaFeatures((F, v, p) => { const b = F.base(v, p), c = F.concat(v, p, 15); return c === null ? b : Math.max(b, (b + c) / 2); }), { tiers });
await report('lift, uploads as title + description', viaFeatures((F, v, p) => { const b = F.base(v, p), c = topK(F.uploads(v, p, true), 3); return c === null ? b : Math.max(b, (b + c) / 2); }), { tiers });
await report('channelSelf only (no profile): max(b, score(title. own feed description))', viaFeatures((F, v, p) => Math.max(F.base(v, p), F.self(v, p) ?? -Infinity)), { tiers: ['card+channel'] });
