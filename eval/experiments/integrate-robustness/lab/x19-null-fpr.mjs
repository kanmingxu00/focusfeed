// Label-free check: share of (video, unrelated knowledge-base topic) pairs at or above the default threshold, per tier.
// Optional evidence should not inflate it.
import { makeScorerWith, PARAMS } from '../final.mjs';
import { data, KB } from './kit.mjs';
import { nullPhrases } from './null.mjs';

for (const seed of [7, 99]) {
  const NP = nullPhrases(300, seed);
  const rate = async (cfg, tier) => { const sc = await makeScorerWith(cfg)({ videos: data.videos, phrases: NP, tier, channels: data.channels, kb: KB }); let n = 0, t = 0, band = 0; for (const v of data.videos) for (const p of NP) { t++; const e = sc.explain(v, p); if (e.score >= PARAMS.tau) n++; if (e.channelBand || e.transcriptBand) band++; } return `${(100 * n / t).toFixed(2)}% (in band ${(100 * band / t).toFixed(1)}%)`; };
  console.log(`seed ${seed}`);
  console.log('  card                         ' + await rate({}, 'card'));
  console.log('  card+channel final           ' + await rate({}, 'card+channel'));
  console.log('  card+channel bias 0          ' + await rate({ CH_BIAS: 0 }, 'card+channel'));
  console.log('  card+channel bias 0 no band  ' + await rate({ CH_BIAS: 0, CH_BAND: 1e9 }, 'card+channel'));
  console.log('  card+channel bias .4 no band ' + await rate({ CH_BAND: 1e9 }, 'card+channel'));
  console.log('  watch final                  ' + await rate({}, 'watch'));
  console.log('  watch handicap 0             ' + await rate({ HANDICAP: 0 }, 'watch'));
  console.log('  watch+transcript final       ' + await rate({}, 'watch+transcript'));
  console.log('  watch+transcript neutral 2.6 ' + await rate({ TR_NEUTRAL: 2.6 }, 'watch+transcript'));
  console.log('  card, no crowd floor         ' + await rate({ CROWD_FLOOR_Q: null }, 'card'));
  console.log('  card, no term offset         ' + await rate({ TERM_LOG: 0 }, 'card'));
}
