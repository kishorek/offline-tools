import type { ProgressInfo } from "@huggingface/transformers";

type OnnxEnv = {
  wasm?: { numThreads?: number };
};

let configured = false;

export async function loadTransformers() {
  const transformers = await import("@huggingface/transformers");
  if (!configured) {
    transformers.env.allowLocalModels = false;
    transformers.env.useBrowserCache = true;
    const onnx = transformers.env.backends.onnx as OnnxEnv;
    onnx.wasm ??= {};
    // GitHub Pages cannot send the headers multithreaded WASM requires.
    onnx.wasm.numThreads = 1;
    configured = true;
  }
  return transformers;
}

export function progressLabel(info: ProgressInfo): string | null {
  if (info.status === "progress") return `Downloading ${info.file}: ${Math.round(info.progress)}%`;
  if (info.status === "initiate" || info.status === "download") return `Fetching ${info.file}`;
  if (info.status === "done") return `${info.file} ready`;
  return null;
}

export function progressValue(info: ProgressInfo): number | null {
  if (info.status === "progress") return info.progress;
  if (info.status === "done") return 100;
  return null;
}

export async function firstImageBlob(value: unknown): Promise<{ blob: Blob; width: number; height: number }> {
  const list = Array.isArray(value) ? value : [value];
  const image = list.find((item) => item && typeof item === "object" && "toBlob" in item) as
    | { width: number; height: number; toBlob: (type?: string) => Promise<Blob> }
    | undefined;
  if (!image) throw new Error("The model did not return an image.");
  const blob = await image.toBlob("image/png");
  if (!(blob instanceof Blob)) throw new Error("The model image could not be saved.");
  return { blob, width: image.width, height: image.height };
}
