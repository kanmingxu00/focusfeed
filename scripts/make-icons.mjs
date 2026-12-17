// Renders the extension icons from one SVG. Run manually: `node scripts/make-icons.mjs`.
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
// sharp is installed as a dependency of @huggingface/transformers; it is only needed to re-render the icons.
import sharp from 'sharp';

const out = join(dirname(fileURLToPath(import.meta.url)), '../public/icon');
const FUNNEL = '<path d="M26 34h76L72 70.5V96l-16 6V70.5z" fill="none" stroke="#6ee7a8" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>';
const toolbar = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <rect width="128" height="128" rx="28" fill="#0d1512"/>
  <rect x="1.5" y="1.5" width="125" height="125" rx="26.5" fill="none" stroke="#1f3a2d" stroke-width="3"/>
  ${FUNNEL}
</svg>`;
// The Chrome Web Store asks for 96x96 artwork with 16 px of transparent padding in the 128x128 icon, no edge drawn
// around it, and a faint light glow when the artwork is dark: https://developer.chrome.com/docs/webstore/images
const store = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <defs><filter id="glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2"/></filter></defs>
  <rect x="16" y="16" width="96" height="96" rx="21" fill="#fff" opacity=".45" filter="url(#glow)"/>
  <rect x="16" y="16" width="96" height="96" rx="21" fill="#0d1512"/>
  <g transform="translate(16 16) scale(.75)">${FUNNEL}</g>
</svg>`;

await mkdir(out, { recursive: true });
for (const [size, svg] of [[16, toolbar], [32, toolbar], [48, toolbar], [128, store]]) {
  await sharp(Buffer.from(svg), { density: 384 }).resize(size, size).png().toFile(join(out, `${size}.png`));
}
console.log('icons written to public/icon');
