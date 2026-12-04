import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

/** The worker asks for `vtracer_bg.wasm` beside itself. Vite does not emit that
 * file, because the URL has no `./` prefix for the asset plugin to rewrite. */
function emitVtracerWasm(): Plugin {
  return {
    name: "emit-vtracer-wasm",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "assets/vtracer_bg.wasm",
        source: readFileSync(resolve("node_modules/vtracer-browser/dist/vtracer_bg.wasm")),
      });
    },
  };
}

const pages = [
  "index.html",
  "image/lab/index.html",
  "image/cutout/index.html",
  "image/upscale/index.html",
  "image/trace/index.html",
  "video/clip/index.html",
  "video/redact/index.html",
  "audio/transcribe/index.html",
  "audio/denoise/index.html",
];

export default defineConfig({
  base: "/offline-tools/",
  plugins: [emitVtracerWasm()],
  build: {
    rollupOptions: {
      input: Object.fromEntries(pages.map((page) => [page.replace(/[/.]/g, "-"), resolve(page)])),
    },
  },
  optimizeDeps: {
    exclude: ["@huggingface/transformers", "vtracer-browser", "@shiguredo/rnnoise-wasm"],
  },
  worker: {
    format: "es",
  },
});
