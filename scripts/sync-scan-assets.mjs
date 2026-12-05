import { access, constants, copyFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

async function exists(path) {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function copy(from, to) {
  await mkdir(dirname(to), { recursive: true });
  await copyFile(resolve(root, from), resolve(root, to));
}

async function download(url, to) {
  const target = resolve(root, to);
  if (await exists(target)) return;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not download ${url} (${response.status})`);
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length < 1000) throw new Error(`Download looked empty: ${url}`);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, data);
}

const wasmFiles = [
  "vision_wasm_internal.js",
  "vision_wasm_internal.wasm",
  "vision_wasm_module_internal.js",
  "vision_wasm_module_internal.wasm",
];

await Promise.all(
  wasmFiles.map((name) =>
    copy(`node_modules/@mediapipe/tasks-vision/wasm/${name}`, `public/wasm/${name}`),
  ),
);

await copy("node_modules/retinaface/mnet.25_v2.onnx", "public/models/retinaface_mnet.25_v2.onnx");
await copy("node_modules/tesseract.js/dist/worker.min.js", "public/tesseract/worker.min.js");
await copy(
  "node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm",
  "public/tesseract/tesseract-core-simd-lstm.wasm",
);
await copy(
  "node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
  "public/tesseract/tesseract-core-simd-lstm.wasm.js",
);

await download(
  "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_full_range/float16/latest/blaze_face_full_range.tflite",
  "public/models/blaze_face_full_range.tflite",
);
await download(
  "https://github.com/naptha/tessdata/raw/gh-pages/4.0.0/eng.traineddata.gz",
  "public/tesseract/eng.traineddata.gz",
);
