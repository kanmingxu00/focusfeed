import tailwindcss from '@tailwindcss/vite';
import type { Plugin } from 'vite';
import { defineConfig } from 'wxt';

/**
 * Transformers.js defaults to fetching the ONNX Runtime wasm from a CDN. We always
 * override that with files inside the package, so remove the CDN URL from the
 * bundle entirely: the shipped code then contains no remote code location at all.
 */
function stripRemoteRuntimeUrl(): Plugin {
  const cdn = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@';
  return {
    name: 'focusfeed:strip-remote-runtime-url',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('@huggingface/transformers') || !code.includes(cdn)) return null;
      return { code: code.replaceAll(cdn, '/ort/unused@'), map: null };
    },
  };
}

export default defineConfig({
  srcDir: 'src',
  publicDir: 'public',
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    plugins: [tailwindcss(), stripRemoteRuntimeUrl()],
    // Use the ONNX Runtime build that loads its WebAssembly from a URL we control
    // (public/ort) instead of inlining a second copy into the bundle.
    resolve: { conditions: ['onnxruntime-web-use-extern-wasm'] },
    worker: { format: 'es' as const, plugins: () => [stripRemoteRuntimeUrl()] },
  }),
  manifest: {
    name: 'Guestlist — Topic Filter for YouTube™',
    short_name: 'Guestlist',
    description:
      // Chrome rejects descriptions longer than 132 characters.
      'Topic filter for YouTube™. List the topics you want to see and the ones you don’t. A model on your device hides what doesn’t fit.',
    minimum_chrome_version: '116',
    permissions: ['storage', 'offscreen'],
    content_security_policy: {
      // 'wasm-unsafe-eval' is required to instantiate the ONNX Runtime WebAssembly module.
      // No remote origins: every script, the wasm binary and the model ship in the package.
      extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
    },
    icons: { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 128: 'icon/128.png' },
    action: { default_title: 'Guestlist' },
  },
  zip: { name: 'guestlist' },
});
