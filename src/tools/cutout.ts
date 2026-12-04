import { fitLongestEdge } from "../lib/image";
import { formatBytes, stemName } from "../lib/format";
import { firstImageBlob, loadTransformers, progressLabel, progressValue } from "../ml";
import { bindDrop, bindFileInput, canvasToBlob, downloadBlob, qs, setProgress, setStatus, yieldToPaint } from "../ui";

const MAX_EDGE = 1280;

export function mountCutout(host: HTMLElement) {
  host.innerHTML = `
    <div class="bench">
      <div>
        <div class="stage checker" id="stage">
          <div class="drop" id="drop">
            <p>Drop a portrait. The subject is kept; the background becomes transparent.</p>
            <button class="ghost" type="button" id="pick">Choose image</button>
          </div>
          <img id="preview" alt="" hidden />
        </div>
        <p class="meta" id="meta"></p>
      </div>
      <form class="controls" id="form">
        <div class="actions">
          <button class="primary" id="run" type="submit" disabled>Remove background</button>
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

  const take = async (next: File) => {
    file = next;
    result = null;
    download.hidden = true;
    run.disabled = false;
    show(next, `Original ${next.name}`);
    meta.textContent = `Original ${formatBytes(next.size)}`;
    setStatus(status, "idle", "Ready. Photos wider than 1280 pixels are reduced before the model runs.");
    setProgress(progress, null);
  };

  bindFileInput(fileInput, (next) => void take(next), (next) => next.type.startsWith("image/"), (message) => setStatus(status, "error", message));
  bindDrop(stage, (next) => void take(next), (next) => next.type.startsWith("image/"), (message) => setStatus(status, "error", message));
  qs<HTMLButtonElement>(host, "#pick").addEventListener("click", () => fileInput.click());
  replace.addEventListener("click", () => fileInput.click());

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!file || busy) return;
    const current = file;
    busy = true;
    run.disabled = true;
    setStatus(status, "busy", "Loading the cutout model…");
    setProgress(progress, 0);
    void runCutout(current, (info) => {
      const label = progressLabel(info);
      if (label) setStatus(status, "busy", label);
      const value = progressValue(info);
      if (value !== null) setProgress(progress, value);
    })
      .then((output) => {
        result = output.blob;
        show(output.blob, `Cutout of ${current.name}`);
        const note = output.scaled ? ` Scaled from ${output.sourceWidth} × ${output.sourceHeight} to ${output.width} × ${output.height} before the model.` : "";
        meta.textContent = `PNG ${formatBytes(output.blob.size)} · ${output.width} × ${output.height}`;
        download.hidden = false;
        setStatus(status, "ok", `Background removed.${note}`);
        setProgress(progress, null);
      })
      .catch((error: unknown) => {
        setStatus(status, "error", error instanceof Error ? error.message : "Background removal failed.");
        setProgress(progress, null);
      })
      .finally(() => {
        busy = false;
        run.disabled = !file;
      });
  });

  download.addEventListener("click", () => {
    if (!result || !file) return;
    downloadBlob(result, `${stemName(file.name)}-cutout.png`);
  });
}

async function runCutout(
  file: File,
  onProgress: (info: import("@huggingface/transformers").ProgressInfo) => void,
) {
  const bitmap = await createImageBitmap(file);
  const sourceWidth = bitmap.width;
  const sourceHeight = bitmap.height;
  const size = fitLongestEdge(sourceWidth, sourceHeight, MAX_EDGE);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not prepare a canvas.");
  ctx.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();
  const input = await canvasToBlob(canvas, "image/png");
  const url = URL.createObjectURL(input);
  try {
    const { pipeline } = await loadTransformers();
    const remover = await pipeline("background-removal", "Xenova/modnet", {
      device: "wasm",
      progress_callback: onProgress,
    });
    await yieldToPaint();
    const output = await remover(url);
    const image = await firstImageBlob(output);
    return { ...image, sourceWidth, sourceHeight, scaled: size.width !== sourceWidth || size.height !== sourceHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}
