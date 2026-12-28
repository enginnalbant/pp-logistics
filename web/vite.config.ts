import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import fs from 'node:fs';
import path from 'node:path';

const isSingleFile = process.env.SINGLE_FILE === 'true';

function inlineWasmPlugin(): Plugin {
  const virtualId = 'virtual:sim-wasm-base64';
  const resolvedId = '\0' + virtualId;
  return {
    name: 'inline-sim-wasm-base64',
    resolveId(id) {
      if (id === virtualId) return resolvedId;
      return null;
    },
    load(id) {
      if (id !== resolvedId) return null;
      if (!isSingleFile) {
        return 'export const WASM_BASE64 = null;';
      }
      const wasmPath = path.resolve(import.meta.dirname, 'src/wasm/sim_wasm_mvp.wasm');
      const base64 = fs.readFileSync(wasmPath).toString('base64');
      return `export const WASM_BASE64 = ${JSON.stringify(base64)};`;
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [
    inlineWasmPlugin(),
    ...(isSingleFile ? [viteSingleFile()] : []),
  ],
  build: {
    target: 'esnext',
    emptyOutDir: true,
    assetsInlineLimit: isSingleFile ? 100_000_000 : 4096,
  },
  optimizeDeps: {
    exclude: ['sim_wasm'],
  },
});
