/**
 * Makes the Chrome Web Store pictures in docs/store: four 1280×800 screenshots and the 440×280 tile.
 * The screenshots are the built extension itself, used the way a person uses it, set next to a headline;
 * the block screen is an untouched picture of YouTube.
 *
 * Usage: npm run build && node scripts/store-pictures.mjs   (needs the network: it opens YouTube)
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'docs/store');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- what the extension looks like

async function capture() {
  const browser = await puppeteer.launch({
    headless: true,
    pipe: true,
    enableExtensions: [join(root, '.output/chrome-mv3')],
    args: ['--no-first-run', '--mute-audio', '--lang=en-US'],
  });
  try {
    const worker = await browser.waitForTarget((t) => t.type() === 'service_worker', { timeout: 15000 });
    const popup = await browser.newPage();
    const button = (label) => popup.evaluate((l) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(l)).click(), label);
    const picture = async () => {
      await popup.evaluate(() => document.activeElement?.blur());
      await sleep(500);
      return popup.screenshot({ encoding: 'base64' });
    };
    await popup.setViewport({ width: 384, height: 560, deviceScaleFactor: 3 });
    await popup.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
    await popup.waitForFunction(() => document.body.innerText.includes('Before Guestlist starts') && document.body.innerText.includes('model ready'), { timeout: 30000 });
    const firstRun = await picture();

    await button('Start filtering');
    await popup.waitForSelector('input[aria-label="Show me"]', { timeout: 15000 });
    await popup.type('input[aria-label="Show me"]', 'system design, piano performances, learn Mandarin,');
    await popup.type('input[aria-label="Never show me"]', 'crypto, mukbang,');
    const topics = await picture();

    await button('Advanced settings');
    await popup.waitForFunction(() => document.body.innerText.includes('model ready'), { timeout: 20000 });
    await popup.type('input[aria-label="Title to test"]', 'How load balancers handle a million requests');
    await popup.waitForFunction(() => document.body.innerText.includes('Would be shown'), { timeout: 15000 });
    const advanced = await picture();

    // Blender's own open film (Creative Commons), so the picture shows nobody else's material.
    const youtube = await browser.newPage();
    await youtube.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
    await youtube.goto('https://www.youtube.com/watch?v=aqz-KE-bpKQ', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await youtube.waitForFunction(() => document.documentElement.getAttribute('data-ff-watch') === 'blocked' && document.getElementById('focusfeed-overlay'), { timeout: 40000 });
    await sleep(5000);
    await youtube.screenshot({ path: join(out, 'screenshot-2-block-screen.png') });
    return { firstRun, topics, advanced };
  } finally {
    await browser.close();
  }
}

// ---- how it is presented

const funnel = (size, stroke, width) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h18l-7 8.5V19l-4 1.5v-7z"/></svg>`;
const check = '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#6ee7a8" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.6 4.5L19 7.5"/></svg>';
const BASE = '*{box-sizing:border-box;margin:0}body{font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased;overflow:hidden}';

/** A headline on the left, a picture of the popup on the right; `from` and `height` show only a part of the popup. */
const screenshot = ({ headline, text, picture, top, from = 0, width = 610, height }) => `<style>${BASE}
  body{width:1280px;height:800px;color:#f4f5f4;background:radial-gradient(900px 700px at 88% 30%,#1b4433 0%,rgba(27,68,51,0) 70%),radial-gradient(700px 500px at 0% 100%,#10261d 0%,rgba(16,38,29,0) 70%),#0a0f0d}
  .copy{position:absolute;left:76px;top:0;height:800px;width:486px;display:flex;flex-direction:column;justify-content:center}
  .brand{display:flex;align-items:center;gap:16px;font-size:28px;font-weight:600;letter-spacing:-.01em;margin-bottom:36px}
  .mark{width:56px;height:56px;border-radius:15px;background:#14231c;border:1px solid #1f3a2d;display:grid;place-items:center}
  h1{font-size:66px;line-height:1.04;font-weight:650;letter-spacing:-.035em;text-wrap:balance}
  p{margin-top:26px;font-size:27px;line-height:1.42;color:#b3bdb7;text-wrap:pretty}
  .frame{position:absolute;left:${1280 - 76 - width}px;top:${top}px;width:${width}px;${height ? `height:${height}px;` : ''}border-radius:26px;overflow:hidden;border:1px solid #2d3a34;box-shadow:0 40px 120px rgba(0,0,0,.65),0 0 0 8px rgba(110,231,168,.05)}
  .frame img{display:block;width:100%;margin-top:${-from}px}</style>
  <div class="copy"><div class="brand"><div class="mark">${funnel(30, '#6ee7a8', 2)}</div>Guestlist</div><h1>${headline}</h1><p>${text}</p></div>
  <div class="frame"><img src="data:image/png;base64,${picture}"></div>`;

/** No text: Google advises against it, and the tile is shown at half this size. */
const tile = `<style>${BASE}
  body{width:440px;height:280px;background:linear-gradient(135deg,#7af0b3 0%,#2fc98a 100%);position:relative}
  .row{position:absolute;display:flex;gap:14px;left:50%;transform:translateX(-50%)}
  .card{width:74px;height:46px;border-radius:9px;background:rgba(6,32,21,.16)}
  .card.on{background:#0b1a13;display:grid;place-items:center}
  .funnel{position:absolute;left:50%;top:88px;transform:translateX(-50%)}</style>
  <div class="row" style="top:30px"><i class="card"></i><i class="card"></i><i class="card on">${check}</i><i class="card"></i><i class="card"></i></div>
  <div class="funnel">${funnel(118, '#0b1a13', 2.4)}</div>
  <div class="row" style="top:212px"><i class="card on">${check}</i></div>`;

await mkdir(out, { recursive: true });
const { firstRun, topics, advanced } = await capture();
const pages = {
  'screenshot-1-topics.png': screenshot({
    headline: 'Only the topics you invite',
    text: 'Type what you want to see. The rest is hidden from your YouTube feed, search and sidebar.',
    picture: topics,
    top: 188,
  }),
  'screenshot-3-meaning.png': screenshot({
    headline: 'It goes by meaning, not keywords',
    text: 'A title about load balancers counts as system design, though it never says so.',
    picture: advanced,
    top: 146,
    from: 300,
    height: 506,
  }),
  'screenshot-4-private.png': screenshot({
    headline: 'It runs on your device',
    text: 'No account, no server, no tracking.<br>It reads nothing on YouTube<br>until you say so.',
    picture: firstRun,
    top: 33,
    width: 540,
    height: 734,
  }),
  'tile-440x280.png': tile,
};
const browser = await puppeteer.launch({ headless: true });
const page = await browser.newPage();
for (const [name, html] of Object.entries(pages)) {
  const [width, height] = name.startsWith('tile') ? [440, 280] : [1280, 800];
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><meta charset="utf-8">${html}`, { waitUntil: 'load' });
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  await page.screenshot({ path: join(out, name) });
}
await browser.close();
console.log(`store pictures written to docs/store: screenshot-2-block-screen.png, ${Object.keys(pages).join(', ')}`);
