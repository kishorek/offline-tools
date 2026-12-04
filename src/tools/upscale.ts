import { fitLongestEdge } from "../lib/image";
import { formatBytes, stemName } from "../lib/format";
import { firstImageBlob, loadTransformers, progressLabel, progressValue } from "../ml";
import { bindDrop, bindFileInput, canvasToBlob, downloadBlob, qs, setProgress, setStatus, yieldToPaint } from "../ui";

const MAX_EDGE = 512;

export function mountUpscale(host: HTMLElement) {
  host.innerHTML = `
    <div class="bench">
      <div>
        <div class="stage" id="stage">
          <div class="drop" id="drop">
            <p>Drop a still. Swin2SR doubles whatever is 512 pixels or smaller on the long edge.</p>
            <button class="ghost" type="button" id="pick">Choose image</button>
          </div>
          <img id="preview" alt="" hidden />
        </div>
        <p class="meta" id="meta"></p>
      </div>
      <form class="controls" id="form">
        <div class="actions">
          <button class="primary" id="run" type="submit" disabled>Upscale 2×</button>
          <button class="ghost" id="replace" type="button" hidden>Choose another image</button>
          <button class="ghost" id="download" type="button" hidden>Download PNG</button>
        </div>
        <p class="status" id="status" role="status"></p>
        <div class="progress" id="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="Model download" hidden><span></span></div>
        <input id="file" type="file" accept="image/*" hidden />
      </form>
    </div>
  `;

  const stage = qs<HTMLElement>(host, "#stage");
  const drop = qs<HTMLElement>(host, "#drop");
  const preview = qs<HTMLImageElement>(host, "#preview");
  const meta = qs<HTMLElement>(host, "#meta");
  const run = qs<HTMLButtonElement>(host, "#run");
  const replace = qs<HTMLButtonElement>(host, "#replace");
  const download = qs<HTMLButtonElement>(host, "#download");
  const status = qs<HTMLElement>(host, "#status");
  const progress = qs<HTMLElement>(host, "#progress");
  const fileInput = qs<HTMLInputElement>(host, "#file");
  const form = qs<HTMLFormElement>(host, "#form");

  let file: File | null = null;
  let result: Blob | null = null;
  let previewUrl: string | null = null;
  let busy = false;

  const show = (blob: Blob, alt: string) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(blob);
    preview.src = previewUrl;
    preview.alt = alt;
    preview.hidden = false;
    drop.hidden = true;
    replace.hidden = false;
  };

  const take = (next: File) => {
    file = next;
    result = null;
    download.hidden = true;
    run.disabled = false;
    show(next, `Original ${next.name}`);
    meta.textContent = `Original ${formatBytes(next.size)}`;
    setStatus(status, "idle", "Ready.");
    setProgress(progress, null);
  };

  bindFileInput(fileInput, take, (next) => next.type.startsWith("image/"), (message) => setStatus(status, "error", message));
  bindDrop(stage, take, (next) => next.type.startsWith("image/"), (message) => setStatus(status, "error", message));
  qs<HTMLButtonElement>(host, "#pick").addEventListener("click", () => fileInput.click());
  replace.addEventListener("click", () => fileInput.click());

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!file || busy) return;
    const current = file;
    busy = true;
    run.disabled = true;
    setStatus(status, "busy", "Loading the upscale model…");
    setProgress(progress, 0);
    void runUpscale(current, (info) => {
      const label = progressLabel(info);
      if (label) setStatus(status, "busy", label);
      const value = progressValue(info);
      if (value !== null) setProgress(progress, value);
    })
      .then((output) => {
        result = output.blob;
        show(output.blob, `Upscaled ${current.name}`);
        meta.textContent = `PNG ${formatBytes(output.blob.size)} · ${output.width} × ${output.height}`;
        download.hidden = false;
        const scaled = output.prepared
          ? ` The model saw a ${output.prepared.width} × ${output.prepared.height} copy of the original.`
          : "";
        setStatus(status, "ok", `Upscaled.${scaled}`);
        setProgress(progress, null);
      })
      .catch((error: unknown) => {
        setStatus(status, "error", error instanceof Error ? error.message : "Upscale failed.");
        setProgress(progress, null);
      })
      .finally(() => {
        busy = false;
        run.disabled = !file;
      });
  });

  download.addEventListener("click", () => {
    if (!result || !file) return;
    downloadBlob(result, `${stemName(file.name)}-2x.png`);
  });
}

async function runUpscale(file: File, onProgress: (info: import("@huggingface/transformers").ProgressInfo) => void) {
  const bitmap = await createImageBitmap(file);
  const size = fitLongestEdge(bitmap.width, bitmap.height, MAX_EDGE);
  const prepared = size.width !== bitmap.width || size.height !== bitmap.height;
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not prepare a canvas.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();
  const input = await canvasToBlob(canvas, "image/png");
  const url = URL.createObjectURL(input);
  try {
    const { pipeline } = await loadTransformers();
    const upscaler = await pipeline("image-to-image", "Xenova/swin2SR-classical-sr-x2-64", {
      device: "wasm",
      progress_callback: onProgress,
    });
    await yieldToPaint();
    const output = await upscaler(url);
    const image = await firstImageBlob(output);
    return { ...image, prepared: prepared ? size : null };
  } finally {
    URL.revokeObjectURL(url);
  }
}
