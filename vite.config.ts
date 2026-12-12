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

/** tesseract.js points createWorker at its Node worker. Use the browser one. */
function tesseractBrowserWorker(): Plugin {
  const nodeWorker = resolve("node_modules/tesseract.js/src/worker/node/index.js");
  const browserWorker = resolve("node_modules/tesseract.js/src/worker/browser/index.js");
  return {
    name: "tesseract-browser-worker",
    enforce: "pre",
    resolveId(source, importer) {
      if (!importer?.includes(`${resolve("node_modules/tesseract.js")}`)) return null;
      const normalized = source.replace(/\\/g, "/");
      if (normalized === "./worker/node" || normalized.endsWith("/worker/node") || normalized.endsWith("/worker/node/index.js")) {
        return browserWorker;
      }
      if (source === nodeWorker) return browserWorker;
      return null;
    },
  };
}

const pages = [
  "index.html",
  "image/lab/index.html",
  "image/collage/index.html",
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
  plugins: [tesseractBrowserWorker(), emitVtracerWasm()],
  build: {
    rollupOptions: {
      input: Object.fromEntries(pages.map((page) => [page.replace(/[/.]/g, "-"), resolve(page)])),
    },
  },
  optimizeDeps: {
    exclude: [
      "@huggingface/transformers",
      "@mediapipe/tasks-vision",
      "vtracer-browser",
      "@shiguredo/rnnoise-wasm",
      "onnxruntime-web",
      "retinaface",
    ],
  },
  worker: {
    format: "es",
  },
});
