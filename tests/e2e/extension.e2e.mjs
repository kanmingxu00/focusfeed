/**
 * End-to-end check of the *built* extension in a real Chrome:
 *   1. the service worker starts and creates the offscreen inference runtime
 *   2. the bundled model loads under the extension CSP; extension pages, the offscreen document and
 *      its inference worker make no external request (the service worker itself is not watched)
 *   3. classification through background → offscreen → worker returns sane verdicts
 *   4. embeddings are persisted to IndexedDB
 *   5. everything still works after the service worker has been stopped and started again
 *   6. the UI works: only the disclosure is shown until the user agrees; topics typed with commas land in
 *      settings, playground judges a title
 *   7. (optional, --youtube) the content script on live youtube.com: nothing read, hidden or held before
 *      consent; whitelist, never-show list, blocklist-only mode; a blocked direct link stays paused, an
 *      allowed one plays; videos opened without a page load are checked; Shorts off; sponsored cards stay visible
 *      (YouTube serves them when it likes: tests/unit/feed-filter-wiring.test.ts covers them on every run)
 *
 * Usage: npm run build && npm run test:e2e [-- --youtube] [-- --webgpu] [-- --headed]
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import { DEFAULT_THRESHOLD, SCORING, THRESHOLD_MAX, THRESHOLD_MIN, THRESHOLD_STEP } from '../../src/engine/params.ts';
import { AD_SELECTOR, ITEM_SELECTOR } from '../../src/youtube/selectors.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const extensionPath = join(root, '.output/chrome-mv3');
if (!existsSync(join(extensionPath, 'manifest.json'))) {
  console.error('No built extension in .output/chrome-mv3: run `npm run build` first.');
  process.exit(1);
}
const withYouTube = process.argv.includes('--youtube');
const headed = process.argv.includes('--headed');
const shots = join(root, '.output/e2e');

const step = (name) => console.log(`\n▸ ${name}`);
const ok = (msg) => console.log(`  ✓ ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  headless: !headed,
  pipe: true,
  enableExtensions: [extensionPath],
  // Autoplay without a gesture makes "the video plays" and "the video is held" checkable on a fresh profile.
  // The cost: Chrome rejecting the guard's own play() under the normal policy is not exercised here.
  args: ['--no-first-run', '--window-size=1400,1000', '--mute-audio', '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 1400, height: 1000 },
});

// Every extension context but the service worker is watched for requests to the network: its pages, the
// offscreen document and the inference worker that document starts (a dedicated worker, which is a target
// of its own). The service worker is not: attaching a debugger would keep it from stopping and restarting
// normally, so the claim printed below leaves it out.
const external = [];
const watched = [];
const watch = async (target) => {
  if (target.type() === 'service_worker') return;
  try {
    const session = await target.createCDPSession();
    await session.send('Network.enable');
    watched.push(target.url());
    session.on('Network.requestWillBeSent', ({ request }) => {
      if (target.url().startsWith('chrome-extension://') && /^https?:/.test(request.url)) external.push(request.url);
    });
  } catch {
    /* target went away, or cannot be attached to (the browser itself) */
  }
};
browser.on('targetcreated', watch);
await Promise.all(browser.targets().map(watch)); // targets created during launch, before the listener

try {
  step('Service worker');
  const swTarget = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().endsWith('background.js'), { timeout: 15000 });
  const extensionId = new URL(swTarget.url()).host;
  ok(`extension loaded: ${extensionId}`);

  // Use the options page as a client, exactly like the popup or a content script would.
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  const send = (message) =>
    page.evaluate(async (m) => {
      const r = await chrome.runtime.sendMessage(m);
      if (!r?.ok) throw new Error(r?.error ?? 'no response');
      return r.value;
    }, message);

  step('First run: the disclosure comes first');
  for (const file of ['popup.html', 'options.html']) {
    await page.goto(`chrome-extension://${extensionId}/${file}`);
    await page.waitForFunction(() => document.body.innerText.includes('you agree to this data being read'), { timeout: 15000 });
    assert.equal(await page.$('input'), null, `${file} offers something to type into before the user has agreed`);
  }
  const consent = () => page.evaluate(async () => Boolean((await chrome.storage.local.get('settings')).settings?.consent));
  assert.equal(await consent(), false);
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Start filtering').click());
  await page.waitForSelector('input[aria-label="Show me"]', { timeout: 5000 });
  assert.equal(await consent(), true);
  ok('popup and options page show only the disclosure until "Start filtering" is chosen; then the topics appear');

  step('Model load inside the packaged extension');
  let t0 = Date.now();
  const status = await send({ type: 'warmup' });
  assert.equal(status.state, 'ready', `engine not ready: ${JSON.stringify(status)}`);
  ok(`model ready on ${status.device} in ${Date.now() - t0} ms`);

  const offscreen = browser.targets().find((t) => t.url().endsWith('/offscreen.html'));
  assert.ok(offscreen, 'offscreen document was not created');
  ok('offscreen document is running');
  // Without this the "zero external requests" check below would say nothing about where the model is loaded.
  const isInferenceWorker = (url) => url.startsWith(`chrome-extension://${extensionId}/`) && /worker[^/]*\.js$/.test(url);
  for (let i = 0; i < 50 && !watched.some(isInferenceWorker); i++) await sleep(100);
  assert.ok(watched.some(isInferenceWorker), `the inference worker is not watched for network requests; watched: ${watched.join(', ')}`);
  ok('the inference worker is watched for network requests');

  const baseSettings = { consent: true, enabled: true, threshold: DEFAULT_THRESHOLD, disableShorts: true, debug: true, device: 'wasm', deepCheck: true, videoOverrides: [] };
  const setSettings = (patch) =>
    page.evaluate(async (settings) => {
      await chrome.storage.local.set({ settings });
      await new Promise((r) => setTimeout(r, 150)); // let the background pick up the change
    }, { ...baseSettings, channelOverrides: [], allow: [], block: [], ...patch });

  step('Topics are understood, not just matched');
  const explained = await send({ type: 'explain-topic', topic: 'system design' });
  assert.ok(explained.related.length > 0, 'a well-known topic should come with related terms');
  ok(`"system design" also matches: ${explained.related.slice(0, 6).join(', ')}`);
  await setSettings({
    allow: ['system design', 'piano performances', 'Chinese language learning'],
    block: ['crypto'],
    channelOverrides: [{ key: '@blockedchannel', label: 'Blocked', mode: 'block' }],
  });

  step('Classification through background → offscreen → worker');
  const videos = [
    { videoId: 'aaaaaaaaaa1', title: 'How Netflix handles millions of concurrent requests', channel: 'ByteByteGo' },
    { videoId: 'aaaaaaaaaa2', title: 'Yuja Wang plays Rachmaninoff Piano Concerto No. 3', channel: 'Carnegie Hall' },
    { videoId: 'aaaaaaaaaa3', title: 'Learn Mandarin tones in 15 minutes', channel: 'Mandarin Corner' },
    { videoId: 'aaaaaaaaaa4', title: 'I spent 50 hours buried alive', channel: 'MrBeast' },
    { videoId: 'aaaaaaaaaa5', title: 'GTA 6 trailer reaction', channel: 'penguinz0' },
    { videoId: 'aaaaaaaaaa6', title: 'Load balancers, reverse proxies and API gateways', channel: 'Blocked', channelId: '@BlockedChannel' },
    { videoId: 'aaaaaaaaaa7', title: 'Bitcoin price prediction: 5 altcoins set to explode', channel: 'Crypto Daily' },
  ];
  const EXPECTED = [true, true, true, false, false, false, false];
  t0 = Date.now();
  const { verdicts } = await send({ type: 'classify', videos });
  const cold = Date.now() - t0;
  const line = (v, title) => {
    const m = v.reason === 'blocked-topic' ? v.block : (v.allow ?? v.block);
    return `    ${v.allowed ? 'show' : 'hide'}  ${String(m && Number.isFinite(m.score) ? m.score.toFixed(2) : '').padStart(6)}  ${title}  [${v.reason}${m ? ` · ${m.topic}` : ''}]`;
  };
  verdicts.forEach((v, i) => console.log(line(v, videos[i].title)));
  assert.deepEqual(verdicts.map((v) => v.allowed), EXPECTED);
  assert.equal(verdicts[0].allow.topic, 'system design');
  assert.equal(verdicts[5].reason, 'channel-override');
  assert.equal(verdicts[6].reason, 'blocked-topic');
  assert.equal(verdicts[6].block.topic, 'crypto');
  ok(`verdicts correct (first batch incl. topic preparation: ${cold} ms)`);

  t0 = Date.now();
  await send({ type: 'classify', videos });
  ok(`same batch again, served from cache: ${Date.now() - t0} ms`);

  t0 = Date.now();
  const fresh = Array.from({ length: 32 }, (_, i) => ({ videoId: `bbbbbbbbb${String(i).padStart(2, '0')}`, title: `Fresh uncached title number ${i} about gardening tomatoes` }));
  await send({ type: 'classify', videos: fresh });
  ok(`32 uncached titles embedded in one batch: ${Date.now() - t0} ms`);

  step('Persistent cache');
  const cached = await page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    const name = dbs.find((d) => d.name?.startsWith('focusfeed-vectors'))?.name;
    if (!name) return 0;
    const db = await new Promise((res, rej) => { const r = indexedDB.open(name); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    return new Promise((res) => { const r = db.transaction('vectors').objectStore('vectors').count(); r.onsuccess = () => res(r.result); });
  });
  assert.ok(cached > 150, `expected cached vectors, found ${cached}`);
  ok(`${cached} vectors in IndexedDB`);

  step('Service worker restart');
  const cdp = await page.createCDPSession();
  await cdp.send('ServiceWorker.enable');
  await cdp.send('ServiceWorker.stopAllWorkers');
  // Proved by identity rather than by counting: the worker that has answered so far must go away, and
  // the next request must be answered by a newly started one (even if something woke it meanwhile).
  for (let i = 0; i < 50 && browser.targets().includes(swTarget); i++) await sleep(100);
  assert.ok(!browser.targets().includes(swTarget), 'the service worker did not stop within 5 s');
  t0 = Date.now();
  const again = await Promise.race([
    send({ type: 'classify', videos }),
    new Promise((_, rej) => setTimeout(() => rej(new Error('no answer within 20 s after service worker stop')), 20000)),
  ]);
  assert.deepEqual(again.verdicts.map((v) => v.allowed), EXPECTED);
  const restarted = browser.targets().find((t) => t.type() === 'service_worker' && t.url() === swTarget.url());
  assert.ok(restarted && restarted !== swTarget, 'the request was not answered by a newly started service worker');
  ok(`service worker was stopped; next request started it again and was answered in ${Date.now() - t0} ms (model stayed loaded offscreen)`);

  step('Stats and playground');
  await send({ type: 'stats-reset' });
  await send({ type: 'stats-add', allowed: 3, blocked: 7 });
  const stats = await send({ type: 'stats-get' });
  assert.equal(stats.blocked, 7);
  const judged = await send({ type: 'score-text', text: 'Database sharding and replication strategies explained' });
  console.log(`    playground: ${judged.allow.map((m) => `${m.topic} ${m.score.toFixed(2)}`).join(', ')} | never: ${judged.block.map((m) => `${m.topic} ${m.score.toFixed(2)}`).join(', ')}`);
  assert.equal(judged.allowed, true);
  assert.equal(judged.allow[0].topic, 'system design');
  assert.equal(judged.block[0].topic, 'crypto');
  ok('stats and score-text work');

  step('Blocklist-only mode');
  await setSettings({ allow: [], block: ['crypto', 'celebrity gossip'] });
  const blockOnly = await send({ type: 'classify', videos });
  blockOnly.verdicts.forEach((v, i) => console.log(line(v, videos[i].title)));
  assert.deepEqual(blockOnly.verdicts.map((v) => v.allowed), [true, true, true, true, true, true, false]);
  assert.equal(blockOnly.verdicts[0].reason, 'not-blocked');
  ok('only never-show topics are hidden; everything else stays visible');
  await setSettings({ allow: ['system design', 'piano performances', 'Chinese language learning'], block: ['crypto'] });

  if (process.argv.includes('--webgpu')) {
    step('WebGPU (optional acceleration)');
    await page.evaluate(async () => {
      const { settings } = await chrome.storage.local.get('settings');
      await chrome.storage.local.set({ settings: { ...settings, device: 'webgpu' } });
    });
    await sleep(300);
    const gpu = await send({ type: 'warmup' });
    console.log(`    status: ${JSON.stringify(gpu)}`);
    assert.equal(gpu.state, 'ready');
    await send({ type: 'clear-cache' });
    const viaGpu = await send({ type: 'classify', videos });
    console.log(`    scores: ${viaGpu.verdicts.map((v) => v.allow?.score?.toFixed(2)).join(', ')}`);
    assert.deepEqual(viaGpu.verdicts.map((v) => v.allowed), [true, true, true, false, false, true, false]);
    ok(gpu.device === 'webgpu' ? 'inference ran on WebGPU' : 'WebGPU unavailable here; fell back to WebAssembly cleanly');
    await page.evaluate(async () => {
      const { settings } = await chrome.storage.local.get('settings');
      await chrome.storage.local.set({ settings: { ...settings, device: 'wasm' } });
    });
    await sleep(300);
    await send({ type: 'warmup' });
  }

  step('Popup UI renders');
  await mkdir(shots, { recursive: true });
  const popup = await browser.newPage();
  await popup.setViewport({ width: 384, height: 560, deviceScaleFactor: 2 });
  await popup.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.waitForSelector('input[aria-label="Show me"]', { timeout: 15000 });
  // The main screen is only about topics: nothing about the model once it is ready, no strictness, no overrides.
  assert.ok(!(await popup.evaluate(() => /model ready|Strictness|Overrides/.test(document.body.innerText))), 'the main screen should show topics only');
  await popup.screenshot({ path: join(shots, 'popup-topics.png') });
  await popup.type('input[aria-label="Show me"]', 'chess openings, woodworking,');
  await popup.type('input[aria-label="Never show me"]', 'celebrity gossip');
  await popup.keyboard.press('Enter');
  await popup.waitForFunction(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    return settings.allow.includes('chess openings') && settings.allow.includes('woodworking') && settings.block.includes('celebrity gossip');
  }, { timeout: 5000 });
  ok('topics typed with commas are stored in the two lists');
  await setSettings({ allow: ['system design', 'piano performances', 'Chinese language learning'], block: ['crypto'] });
  await popup.reload();
  await popup.waitForSelector('input[aria-label="Show me"]', { timeout: 15000 });
  const openAdvanced = () => popup.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Advanced settings')).click());
  // Strictness, the title tester, the switches and overrides are all under "Advanced settings".
  await openAdvanced();
  await popup.waitForFunction(() => document.body.innerText.includes('model ready') && document.body.innerText.includes('Overrides'), { timeout: 15000 });
  await popup.type('input[aria-label="Title to test"]', 'How Netflix handles millions of concurrent requests');
  await popup.waitForFunction(() => document.body.innerText.includes('Would be shown'), { timeout: 10000 });
  await popup.screenshot({ path: join(shots, 'popup-advanced.png') });
  await popup.click('button[aria-label="Back to topics"]');
  await popup.waitForSelector('input[aria-label="Show me"]', { timeout: 5000 });
  ok('the main screen shows topics only; "Advanced settings" holds the rest');
  await popup.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
  await popup.setViewport({ width: 900, height: 1200, deviceScaleFactor: 1 });
  await popup.goto(`chrome-extension://${extensionId}/options.html`);
  await popup.waitForSelector('input[aria-label="Show me"]', { timeout: 15000 });
  await popup.screenshot({ path: join(shots, 'options.png'), fullPage: true });
  await openAdvanced();
  await popup.waitForFunction(() => document.body.innerText.includes('model ready'), { timeout: 15000 });
  await popup.screenshot({ path: join(shots, 'options-advanced.png'), fullPage: true });
  ok(`screenshots in .output/e2e`);

  step('Network');
  assert.deepEqual(pageErrors, [], `page errors: ${pageErrors.join('\n')}`);
  assert.deepEqual(external, [], `extension contexts made external requests:\n${external.join('\n')}`);
  ok('extension pages, the offscreen document and the inference worker made zero external network requests (service worker not watched)');

  if (withYouTube) {
    const yt = await browser.newPage();
    // Count the extra lookups "Look closer when unsure" makes (anonymous requests to YouTube itself).
    const lookups = { channel: 0, transcript: 0 };
    yt.on('request', (request) => {
      const url = request.url();
      if (url.includes('/feeds/videos.xml')) lookups.channel++;
      if (url.includes('/youtubei/v1/get_panel')) lookups.transcript++;
    });
    const cards = () =>
      yt.evaluate(({ threshold, band, ad }) => {
        // Sponsored cards are always shown, so they say nothing about the filter; assertSponsoredShown looks at them.
        const all = [...document.querySelectorAll('[data-ff-state]')].filter((el) => !el.parentElement.closest('[data-ff-state]') && !el.closest(ad) && !el.querySelector(ad));
        const videos = all.filter((c) => c.querySelector('a[href^="/watch"]'));
        // Labels exist in debug mode only: "✓ 4.12 · system design (tags)".
        const allowed = videos
          .filter((c) => c.getAttribute('data-ff-state') === 'allow')
          .map((c) => {
            const label = c.getAttribute('data-ff-label') ?? '';
            return { label, href: c.querySelector('a[href^="/watch"]').href, score: Number(/^✓ (-?\d+\.\d+)/.exec(label)?.[1]) };
          })
          .filter((c) => Number.isFinite(c.score));
        // The video the watch-page steps open: its watch page must be allowed too, where it is judged on other
        // evidence. So clear of the transcript's close-call band, and not shown only thanks to the channel.
        const safe = allowed.find((c) => c.score >= threshold + band && !c.label.includes('channel uploads'));
        const best = [...allowed].sort((a, b) => b.score - a.score)[0];
        return {
          root: document.documentElement.getAttribute('data-ff'),
          mode: document.documentElement.getAttribute('data-ff-mode'),
          allow: videos.filter((c) => c.getAttribute('data-ff-state') === 'allow').length,
          block: videos.filter((c) => c.getAttribute('data-ff-state') === 'block').length,
          sample: videos.slice(0, 12).map((c) => `${(c.getAttribute('data-ff-label') ?? '').padEnd(46).slice(0, 46)} | ${(c.querySelector('#video-title, h3')?.textContent ?? '').trim().slice(0, 64)}`),
          pick: safe ?? (best && { ...best, fallback: true }),
        };
      }, { threshold: DEFAULT_THRESHOLD, band: SCORING.transcriptBand, ad: AD_SELECTOR });
    const open = async (url, minCards = 5) => {
      await yt.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      if (minCards > 0) await yt.waitForFunction((n) => document.querySelectorAll('[data-ff-state]').length >= n, { timeout: 30000 }, minCards);
      await sleep(3000);
    };
    /** Waits until a video in `selector` is playing: not paused, and its time has moved on. */
    const playing = (selector, timeout = 30000) =>
      yt.waitForFunction((s) => [...document.querySelectorAll(s)].some((v) => !v.paused && v.currentTime > 1), { timeout }, selector);
    /** Asserts that no video plays: every one is paused and none moves on over two seconds. */
    const assertHeld = async (what) => {
      const times = () => yt.evaluate(() => [...document.querySelectorAll('video')].map((v) => ({ paused: v.paused, time: v.currentTime })));
      const before = await times();
      await sleep(2000);
      const after = await times();
      assert.ok(after.every((v) => v.paused), `${what}: a video is playing`);
      assert.ok(after.every((v, i) => !before[i] || v.time - before[i].time < 0.5), `${what}: playback moved on: ${JSON.stringify({ before, after })}`);
    };
    /** Asserts that every sponsored card on the page is as visible as YouTube made it, and says how many there were. */
    const assertSponsoredShown = async () => {
      const sponsored = await yt.evaluate(({ ad, item }) => {
        const slots = [...document.querySelectorAll(ad)].filter((el) => !el.parentElement.closest(ad));
        const cards = new Set(slots.flatMap((el) => [...el.querySelectorAll(item), ...(el.closest(item) ? [el.closest(item)] : [])]));
        return [...cards].map((el) => {
          const { display, visibility } = getComputedStyle(el);
          return { text: el.textContent.replace(/\s+/g, ' ').trim().slice(0, 60), hidden: display === 'none' || visibility !== 'visible' };
        });
      }, { ad: AD_SELECTOR, item: ITEM_SELECTOR });
      assert.deepEqual(sponsored.filter((card) => card.hidden), [], 'sponsored cards were hidden');
      ok(sponsored.length > 0 ? `all ${sponsored.length} sponsored cards are still visible` : 'YouTube served no sponsored cards here');
    };
    const mainTopics = { allow: ['system design', 'piano performances', 'Chinese language learning'], block: ['crypto'] };

    // First of the YouTube steps on purpose: no YouTube page has seen Guestlist switched on in this
    // profile yet, so nothing may be hidden ahead of the settings either.
    step('Live YouTube: nothing is read, hidden or held before consent');
    await setSettings({ ...mainTopics, consent: false });
    // From before any page script runs: every Guestlist attribute set anywhere in the document, and every
    // message between Guestlist's content script and its page bridge.
    const recorder = await yt.evaluateOnNewDocument(() => {
      const seen = { attributes: [], messages: 0 };
      window.__focusfeedSeen = seen;
      new MutationObserver((records) => {
        for (const { attributeName } of records) if (attributeName?.startsWith('data-ff') && !seen.attributes.includes(attributeName)) seen.attributes.push(attributeName);
      }).observe(document, { subtree: true, attributes: true });
      window.addEventListener('message', (e) => typeof e.data?.source === 'string' && e.data.source.startsWith('focusfeed:') && seen.messages++, true);
    });
    for (const url of ['https://www.youtube.com/results?search_query=system+design+interview', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/shorts/']) {
      await yt.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      if (url.includes('/results')) {
        await yt.waitForFunction(() => document.querySelectorAll('ytd-video-renderer').length >= 5, { timeout: 30000 });
        await sleep(3000);
      } else {
        // Shorts are turned off in these settings, yet without consent the setting does nothing either.
        await playing('video'); // also shows that videos do play in this browser, which the "held" checks rely on
      }
      const seen = await yt.evaluate(() => ({
        ...window.__focusfeedSeen,
        present: [...new Set([...document.querySelectorAll('*')].flatMap((el) => el.getAttributeNames().filter((n) => n.startsWith('data-ff'))))],
        ui: ['focusfeed-overlay', 'focusfeed-pill', 'focusfeed-notice'].filter((id) => document.getElementById(id)),
      }));
      assert.deepEqual({ set: seen.attributes, present: seen.present, ui: seen.ui }, { set: [], present: [], ui: [] }, `Guestlist touched ${url} before consent`);
      assert.equal(seen.messages, 0, `Guestlist talked to the page bridge on ${url} before consent`);
    }
    assert.deepEqual(lookups, { channel: 0, transcript: 0 }, 'lookups were made before consent');
    await yt.removeScriptToEvaluateOnNewDocument(recorder.identifier);
    ok('search, watch page and Short left exactly as YouTube made them; videos played; nothing asked of the page; no lookups');
    await setSettings(mainTopics);

    step('Live YouTube: search results for an on-topic query');
    await open('https://www.youtube.com/results?search_query=system+design+interview');
    const onTopic = await cards();
    console.log(onTopic.sample.map((line) => `    ${line}`).join('\n'));
    assert.equal(onTopic.root, 'on');
    assert.equal(onTopic.mode, 'whitelist');
    assert.ok(onTopic.allow >= 5, `expected on-topic results to be shown: ${JSON.stringify({ allow: onTopic.allow, block: onTopic.block })}`);
    ok(`${onTopic.allow} shown, ${onTopic.block} hidden`);
    await assertSponsoredShown();
    await yt.screenshot({ path: join(shots, 'youtube-search-debug.png') });

    step('Live YouTube: an off-topic query is hidden, and endless loading is paused');
    // Outside debug mode hidden cards are removed from the page, so YouTube keeps loading more.
    await setSettings({ ...mainTopics, debug: false });
    await open('https://www.youtube.com/results?search_query=funny+cat+compilation');
    // Do what a person facing an empty page does: scroll down looking for something.
    for (let i = 0; i < 20; i++) {
      if (await yt.evaluate(() => document.documentElement.hasAttribute('data-ff-paused'))) break;
      await yt.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await sleep(1500);
    }
    await yt.waitForFunction(() => document.documentElement.hasAttribute('data-ff-paused') && document.getElementById('focusfeed-notice'), { timeout: 15000 });
    await sleep(6000); // let requests already under way land and close calls settle
    const offTopic = await cards();
    // The pause counts every hidden item (Shorts shelves and other non-video items too), so it can engage
    // before 30 video cards have been judged.
    assert.ok(offTopic.block >= 10 && offTopic.block > offTopic.allow * 5, `off-topic search should be hidden: ${JSON.stringify({ allow: offTopic.allow, block: offTopic.block })}`);
    ok(`${offTopic.allow} shown, ${offTopic.block} hidden`);
    await assertSponsoredShown();
    const loaded = () => yt.evaluate(() => document.querySelectorAll('ytd-video-renderer').length);
    const loadedBefore = await loaded();
    for (let i = 0; i < 4; i++) {
      await yt.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await sleep(1500);
    }
    assert.equal(await loaded(), loadedBefore, 'YouTube kept loading more results after the pause');
    ok(`after ${offTopic.block} hidden videos YouTube stopped loading more; the "Keep looking" notice is shown`);
    // "Keep looking" resumes loading.
    await yt.evaluate(() => window.scrollTo(0, 0));
    await yt.screenshot({ path: join(shots, 'youtube-paused.png') });
    await setSettings(mainTopics);

    step('Live YouTube: direct link to a video that is not on the whitelist');
    await yt.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await yt.waitForFunction(() => document.documentElement.getAttribute('data-ff-watch') === 'blocked' && document.getElementById('focusfeed-overlay'), { timeout: 30000 });
    await assertHeld('blocked direct link'); // the consent step showed this same video playing when unguarded
    await yt.screenshot({ path: join(shots, 'youtube-blocked.png') });
    ok('block screen shown and playback held');

    step('Live YouTube: with suggestions on, the block screen offers topics, and one tap adds it');
    // Off by default: the block screen above had no offer. Switched on, the open block screen gains one.
    const OFFER = '::-p-aria([name="Add a topic to show videos like this"][role="group"])';
    assert.equal(await yt.$(OFFER), null, 'no topics are offered while suggestions are off');
    await setSettings({ ...mainTopics, suggestTopics: true });
    const offer = await yt.waitForSelector(OFFER, { timeout: 20000 });
    const chips = await offer.$$('button');
    assert.ok(chips.length >= 1 && chips.length <= 3, `expected one to three topics, got ${chips.length}`);
    const labels = await Promise.all(chips.map((chip) => chip.evaluate((el) => el.textContent.replace(/^\+ /, ''))));
    await yt.screenshot({ path: join(shots, 'youtube-blocked-suggestions.png') });
    await sleep(600); // offered topics ignore pointer clicks for half a second after they appear
    await chips[0].click();
    // On a timer: this page is behind the YouTube tab, where the default (animation frames) never fires again.
    await page.waitForFunction(async (topic) => (await chrome.storage.local.get('settings')).settings.allow.includes(topic), { timeout: 5000, polling: 100 }, labels[0]);
    // Every suggestion is checked first: once added, the video it was offered for plays.
    await yt.waitForFunction(() => !document.documentElement.hasAttribute('data-ff-watch') && !document.getElementById('focusfeed-overlay'), { timeout: 30000 });
    ok(`offered: ${labels.join(' · ')}; adding "${labels[0]}" released the video`);
    await setSettings(mainTopics);

    step('Live YouTube: messages about the sidebar stay off the block screen');
    // Outside debug mode a sidebar whose videos are all hidden pauses like any feed, with a message about it.
    await setSettings({ ...mainTopics, debug: false });
    await yt.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await yt.waitForFunction(() => document.documentElement.getAttribute('data-ff-watch') === 'blocked', { timeout: 30000 });
    const messageShown = () => yt.evaluate(() => getComputedStyle(document.getElementById('focusfeed-notice')).display !== 'none');
    const paused = await yt.waitForFunction(() => document.documentElement.hasAttribute('data-ff-paused'), { timeout: 20000 }).then(() => true, () => false);
    if (paused) {
      assert.equal(await messageShown(), false, 'the paused-feed message covers the block screen');
      await yt.evaluate(() => document.documentElement.removeAttribute('data-ff-watch')); // what releasing the video does
      assert.equal(await messageShown(), true, 'the paused-feed message does not come back with the sidebar');
      ok('the sidebar paused behind the block screen; its message waits until the video is released');
    } else {
      console.log('    the sidebar did not fill up with hidden videos this time, so there was no message to check');
    }
    await setSettings(mainTopics);

    const allowedVideo = onTopic.pick;
    assert.ok(allowedVideo, 'need an allowed, labelled search result to continue');
    if (allowedVideo.fallback) console.log(`    no result scored clear of the close-call band; using the best one: ${allowedVideo.label}`);
    step('Live YouTube: direct link to an allowed video');
    await yt.goto(allowedVideo.href, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await yt.waitForFunction(() => !document.documentElement.hasAttribute('data-ff-watch') && document.getElementById('focusfeed-pill'), { timeout: 30000 });
    assert.equal(await yt.evaluate(() => Boolean(document.getElementById('focusfeed-overlay'))), false);
    await playing('#movie_player video', 20000);
    await sleep(3500);
    /** The sidebar's cards, outermost only, with the video each links to and its score in debug mode. */
    const sidebar = () =>
      yt.evaluate(() => {
        const current = new URLSearchParams(location.search).get('v');
        return [...document.querySelectorAll('#secondary [data-ff-state]')]
          .filter((el) => !el.parentElement.closest('[data-ff-state]'))
          .map((c) => {
            const href = c.querySelector('a[href^="/watch"]')?.href;
            const label = c.getAttribute('data-ff-label') ?? '';
            return { state: c.getAttribute('data-ff-state'), id: href && new URL(href).searchParams.get('v'), label, score: Number(/^[✓✕] (-?\d+\.\d+)/.exec(label)?.[1]) };
          })
          .filter((c) => c.id && c.id !== current);
      });
    const side = await sidebar();
    await yt.screenshot({ path: join(shots, 'youtube-watch-allowed.png') });
    ok(`allowed video plays; sidebar: ${side.filter((c) => c.state === 'allow').length} shown, ${side.filter((c) => c.state === 'block').length} hidden`);

    /**
     * Opens a sidebar video the way a person does, without a page load, and waits for the guard's decision
     * on it. overlay.ts replaces its element on every show, so marking the current ones tells a fresh
     * decision from one left over from the video before, however quickly it comes.
     */
    const openInPage = async (videoId) => {
      await yt.evaluate(() => ['focusfeed-pill', 'focusfeed-overlay'].forEach((id) => document.getElementById(id)?.setAttribute('data-e2e-before', '')));
      const clicked = await yt.evaluate((id) => {
        const link = document.querySelector(`#secondary a[href*="${id}"]`);
        link?.click();
        return Boolean(link);
      }, videoId);
      assert.ok(clicked, `no sidebar link to ${videoId}`);
      await yt.waitForFunction((id) => location.href.includes(id), { timeout: 20000 }, videoId);
      await yt.waitForFunction(() => {
        const fresh = (id) => document.getElementById(id) && !document.getElementById(id).hasAttribute('data-e2e-before');
        return fresh('focusfeed-overlay') || (fresh('focusfeed-pill') && !document.documentElement.hasAttribute('data-ff-watch'));
      }, { timeout: 30000 });
      return yt.evaluate(() => ({ watch: document.documentElement.getAttribute('data-ff-watch'), overlay: Boolean(document.getElementById('focusfeed-overlay')) }));
    };

    step('Live YouTube: in-page navigation to another video');
    const next = side.find((c) => c.state === 'allow');
    assert.ok(next, 'the sidebar of an allowed video should offer another allowed video');
    const after = await openInPage(next.id);
    assert.ok(after.watch === null ? !after.overlay : after.watch === 'blocked' && after.overlay, `the new video must be either released or blocked: ${JSON.stringify(after)}`);
    ok(`the video opened without a page load was ${after.watch === null ? 'checked and released' : 'checked and blocked'}`);

    step('Live YouTube: in-page navigation to an off-topic video');
    await sleep(3500); // the sidebar of the new video is classified
    // The lowest-scoring hidden card, so that the more its watch page tells cannot lift it over the threshold.
    const offTopicNext = (await sidebar()).filter((c) => c.state === 'block' && Number.isFinite(c.score)).sort((a, b) => a.score - b.score)[0];
    if (!offTopicNext) {
      console.log('    skipped: the sidebar holds no hidden, scored video to open');
    } else {
      const blocked = await openInPage(offTopicNext.id);
      assert.deepEqual(blocked, { watch: 'blocked', overlay: true }, `an off-topic video (${offTopicNext.label}) opened in-page should be blocked`);
      await assertHeld('off-topic video opened in-page');
      ok(`checked and blocked: ${offTopicNext.label}`);
    }

    step('Live YouTube: a close call on the watch page fetches the transcript');
    // Debug mode publishes the open video's verdict. Probed with "look closer" off, the score is the page's
    // own; the strictness is then put just above it, inside the transcript's close-call band.
    const verdictOf = async () => {
      await yt.waitForFunction(() => document.documentElement.hasAttribute('data-ff-verdict'), { timeout: 30000 });
      const text = await yt.evaluate(() => document.documentElement.getAttribute('data-ff-verdict'));
      return { text, score: Number(/-?\d+\.\d+/.exec(text)?.[0]) };
    };
    const band = SCORING.transcriptBand;
    const watchUrl = allowedVideo.href;
    let probe = null;
    for (const topic of ['software engineering', 'job interviews', 'computer science', 'databases', 'technology careers', 'system design']) {
      await setSettings({ allow: [topic], block: [], deepCheck: false });
      await yt.goto(watchUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
      const v = await verdictOf();
      console.log(`    "${topic}": ${v.text}`);
      // Any score whose close-call threshold is one the user could set.
      if (v.score >= THRESHOLD_MIN - band / 2 && v.score <= THRESHOLD_MAX - band / 2) { probe = { topic, score: v.score }; break; }
    }
    assert.ok(probe, 'no probe topic gave this video a score a threshold could be placed next to');
    const closeThreshold = Number((Math.round((probe.score + band / 2) / THRESHOLD_STEP) * THRESHOLD_STEP).toFixed(2));
    // Away from the video first, so the old page cannot re-check under the new settings and make the counted request.
    await yt.goto('about:blank');
    await setSettings({ allow: [probe.topic], block: [], threshold: closeThreshold });
    lookups.transcript = 0;
    await yt.goto(watchUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    const close = await verdictOf();
    assert.ok(lookups.transcript >= 1, `a watch page scoring ${probe.score} against a threshold of ${closeThreshold} should fetch the transcript`);
    assert.ok(close.text.includes('transcript'), `the verdict should say the transcript was used: ${close.text}`);
    ok(`transcript fetched for the close call: ${close.text} (page alone: ${probe.score.toFixed(2)}, threshold ${closeThreshold})`);

    step('Live YouTube: with "Look closer" off there are no lookups');
    const before = { ...lookups };
    await setSettings({ ...mainTopics, deepCheck: false });
    await open('https://www.youtube.com/results?search_query=distributed+systems+lecture');
    assert.deepEqual(lookups, before, 'no extra requests may be made when the option is off');
    ok('no channel or transcript requests');

    step('Live YouTube: blocklist-only mode');
    await setSettings({ allow: [], block: ['cats', 'funny animal videos'] });
    await open('https://www.youtube.com/results?search_query=funny+cat+compilation');
    const blockedCats = await cards();
    assert.equal(blockedCats.mode, 'blocklist');
    assert.ok(blockedCats.block > blockedCats.allow, `cat videos should be hidden: ${JSON.stringify({ allow: blockedCats.allow, block: blockedCats.block })}`);
    await open('https://www.youtube.com/results?search_query=system+design+interview');
    const untouched = await cards();
    assert.ok(untouched.allow > untouched.block * 3, `everything else should stay visible: ${JSON.stringify({ allow: untouched.allow, block: untouched.block })}`);
    assert.equal(await yt.evaluate(() => document.documentElement.hasAttribute('data-ff-paused')), false);
    ok(`cat search: ${blockedCats.allow} shown / ${blockedCats.block} hidden; system design search: ${untouched.allow} shown / ${untouched.block} hidden`);

    step('Live YouTube: Shorts turned off');
    // No topics, so filtering itself is off: only the Shorts setting can stop the Short.
    await setSettings({ allow: [], block: [], disableShorts: true });
    await yt.goto('https://www.youtube.com/shorts/', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await yt.waitForFunction(() => /^\/shorts\/[\w-]{11}/.test(location.pathname), { timeout: 20000 }).catch(() => {});
    assert.match(new URL(yt.url()).pathname, /^\/shorts\/[\w-]{11}/, 'youtube.com/shorts/ did not open a Short');
    await yt.waitForFunction(() => document.documentElement.getAttribute('data-ff-watch') === 'blocked', { timeout: 30000 });
    // The block screen lives in a closed shadow root; the accessibility tree still reaches its name.
    assert.ok(await yt.$('::-p-aria([name="Shorts are turned off"][role="dialog"])'), 'the block screen should say that Shorts are turned off');
    assert.equal(await yt.evaluate(() => document.documentElement.hasAttribute('data-ff-noshorts')), true);
    await assertHeld('Short with Shorts off');
    ok('Shorts player blocked by the setting alone');
    await setSettings({ allow: [], block: [], disableShorts: false });
    await yt.waitForFunction(() => !document.documentElement.hasAttribute('data-ff-watch') && !document.getElementById('focusfeed-overlay'), { timeout: 10000 });
    ok('turning Shorts back on lets the Short go');

    console.log(`\n    lookups made during the live run: ${lookups.channel} channel feeds, ${lookups.transcript} transcripts`);
  }

  console.log('\nAll end-to-end checks passed.');
} finally {
  await browser.close();
}
