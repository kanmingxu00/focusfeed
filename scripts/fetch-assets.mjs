// Prepares the third-party assets the extension ships with:
//   1. The ONNX Runtime WebAssembly binary + loader (copied from node_modules), with its licence and the
//      notices for the libraries compiled into it (downloaded once from its repository, at the same commit).
//   2. The quantized all-MiniLM-L6-v2 model (downloaded once from Hugging Face, pinned to an exact
//      revision, every file verified by SHA-256), with its licence.
//   3. THIRD_PARTY_NOTICES.txt: the licence of every package bundled into the extension's code.
// Nothing is fetched from Hugging Face, GitHub or a CDN at runtime: the model and the runtime ship in the
// package. The only requests the extension makes are to www.youtube.com, described in PRIVACY.md.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
const MODEL_REVISION = '751bff37182d3f1213fa05d7196b954e230abad9';
const MODEL_FILES = {
  'config.json': '7135149f7cffa1a573466c6e4d8423ed73b62fd2332c575bf738a0d033f70df7',
  'tokenizer.json': 'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0',
  'tokenizer_config.json': '9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3',
  'onnx/model_quantized.onnx': 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
};

const ORT_FILES = ['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm'];
/** ThirdPartyNotices.txt at the commit onnxruntime-web was built from. Update it together with that package. */
const ORT_NOTICES_SHA256 = '143764b952fdb1a7c69ce653bfba74a7744d6a8a573bfb73e235fba356c83de3';

/** The packages whose code ends up in the extension's bundles, with everything they depend on. */
const BUNDLED_ROOTS = ['react', 'react-dom', '@huggingface/transformers'];
/** Build tools that leave a little code of their own in the bundles; what they depend on stays out. */
const BUNDLED_ALONE = ['wxt', '@wxt-dev/browser', 'tailwindcss', 'vite', 'rolldown'];
/** Vite's licence file goes on with the licences of everything Vite itself bundles, none of which reaches the extension. */
const OWN_LICENCE_ENDS = '\n# Licenses of bundled dependencies';
/** Dependencies used only under Node.js: never bundled into the extension, so not listed. */
const NODE_ONLY = new Set(['sharp', 'onnxruntime-node']);

/** The MIT licence's permission notice. Some packages state "MIT" but ship no licence file. */
const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;
/** The ISC licence's permission notice, for packages that state "ISC" but ship no licence file. */
const ISC = `Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`;
/** ONNX Runtime's licence (https://github.com/microsoft/onnxruntime/blob/main/LICENSE); its npm packages ship none. */
const ORT_LICENSE = `MIT License\n\nCopyright (c) Microsoft Corporation\n\n${MIT}\n`;

const exists = (p) => stat(p).then(() => true, () => false);
const sha256 = async (p) => createHash('sha256').update(await readFile(p)).digest('hex');

/** Downloads a pinned file once. A file left by an interrupted download fails the check and is fetched again. */
async function download(url, dest, expected) {
  if ((await exists(dest)) && (await sha256(dest)) === expected) return;
  console.log(`[assets] downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to download ${url}: ${res.status}`);
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, Buffer.from(await res.arrayBuffer()));
  const actual = await sha256(dest);
  if (actual !== expected) throw new Error(`[assets] checksum mismatch for ${url}\n  expected ${expected}\n  actual   ${actual}`);
}

async function copyOrt() {
  const from = join(root, 'node_modules/onnxruntime-web');
  const to = join(root, 'public/ort');
  await mkdir(to, { recursive: true });
  for (const f of ORT_FILES) await copyFile(join(from, 'dist', f), join(to, f));
  await writeFile(join(to, 'LICENSE'), ORT_LICENSE);
  const commit = (await readFile(join(from, '__commit.txt'), 'utf8')).trim();
  await download(`https://raw.githubusercontent.com/microsoft/onnxruntime/${commit}/ThirdPartyNotices.txt`, join(to, 'ThirdPartyNotices.txt'), ORT_NOTICES_SHA256);
  console.log(`[assets] ONNX Runtime wasm copied -> public/ort`);
}

async function fetchModel() {
  const base = join(root, 'public/models', MODEL_ID);
  for (const [file, expected] of Object.entries(MODEL_FILES)) {
    await download(`https://huggingface.co/${MODEL_ID}/resolve/${MODEL_REVISION}/${file}`, join(base, file), expected);
  }
  const apache = await readFile(join(root, 'node_modules/@huggingface/transformers/LICENSE'), 'utf8');
  await writeFile(
    join(base, 'LICENSE'),
    `all-MiniLM-L6-v2 (https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2), licensed under the Apache License 2.0.\n` +
      `ONNX export and quantization: https://huggingface.co/${MODEL_ID} at revision ${MODEL_REVISION}.\n\n${apache}`,
  );
  console.log(`[assets] model ready -> public/models/${MODEL_ID}`);
}

/** Resolves a dependency the way Node does: the nearest node_modules folder up from the dependent. */
function resolve(packages, from, name) {
  for (let dir = from; ; dir = dir.slice(0, Math.max(0, dir.lastIndexOf('/node_modules/')))) {
    const candidate = `${dir ? `${dir}/` : ''}node_modules/${name}`;
    if (packages[candidate]) return candidate;
    if (!dir) return null;
  }
}

async function writeNotices() {
  const { packages } = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'));
  const seen = new Map();
  const visit = (path) => {
    if (!path || seen.has(path)) return;
    const entry = packages[path];
    seen.set(path, entry);
    for (const name of Object.keys({ ...entry.dependencies, ...entry.optionalDependencies, ...entry.peerDependencies })) {
      // Type declarations are never part of the bundle.
      if (!NODE_ONLY.has(name) && !name.startsWith('@types/')) visit(resolve(packages, path, name));
    }
  };
  for (const name of BUNDLED_ROOTS) visit(resolve(packages, '', name));
  for (const name of BUNDLED_ALONE) {
    const path = resolve(packages, '', name);
    if (!path) throw new Error(`[assets] ${name} is not in package-lock.json: update BUNDLED_ALONE`);
    seen.set(path, packages[path]);
  }

  const sections = [];
  for (const [path, entry] of [...seen].sort(([a], [b]) => a.localeCompare(b))) {
    const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
    const dir = join(root, path);
    const files = (await readdir(dir).catch(() => [])).filter((f) => /^(licen[cs]e|copying|notice)(\.[a-z]+)?$/i.test(f)).sort();
    const texts = await Promise.all(files.map(async (f) => (await readFile(join(dir, f), 'utf8')).split(OWN_LICENCE_ENDS)[0]));
    const stated = { MIT, ISC }[entry.license];
    const fallback = name.startsWith('onnxruntime-')
      ? ORT_LICENSE
      : stated
        ? `The package ships no licence file. Copyright its authors (see the package's repository); licensed under the ${entry.license} licence:\n\n${stated}`
        : 'The package ships no licence file; see its npm page.';
    sections.push(`${name} ${entry.version} (${entry.license ?? 'licence not stated'})\n${texts.length > 0 ? texts.join('\n\n').trim() : fallback.trim()}`);
  }
  const header =
    'Guestlist bundles the following open-source packages. Their licences follow.\n' +
    'The on-device model and the ONNX Runtime WebAssembly binary carry their own licence files in models/ and ort/.\n';
  await writeFile(join(root, 'public/THIRD_PARTY_NOTICES.txt'), `${header}\n${sections.join(`\n\n${'-'.repeat(78)}\n\n`)}\n`);
  console.log(`[assets] licences of ${sections.length} bundled packages -> public/THIRD_PARTY_NOTICES.txt`);
}

await copyOrt();
await fetchModel();
await writeNotices();
