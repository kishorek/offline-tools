import { fitLongestEdge } from "../lib/image";
import { formatBytes, stemName } from "../lib/format";
import { bindDrop, bindFileInput, canvasToBlob, downloadBlob, presentSelect, qs, setStatus, supportedImageTypes } from "../ui";

const LABELS: Record<string, string> = {
  "image/jpeg": "JPEG",
  "image/webp": "WebP",
  "image/png": "PNG",
  "image/avif": "AVIF",
};

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/png": "png",
  "image/avif": "avif",
};

export function mountImageLab(host: HTMLElement) {
  host.innerHTML = `
    <div class="bench">
      <div>
        <div class="stage" id="stage">
          <div class="drop" id="drop">
            <p>Drop a JPEG, PNG, WebP, or another still this browser can read.</p>
            <button class="ghost" type="button" id="pick">Choose image</button>
          </div>
          <img id="preview" alt="" hidden />
        </div>
        <p class="meta" id="meta"></p>
      </div>
      <form class="controls" id="form">
        <label class="field">
          <span class="lbl">Longest edge</span>
          <select id="edge" name="edge">
            <option value="">Original</option>
            <option value="2560">2560</option>
            <option value="1920">1920</option>
            <option value="1280" selected>1280</option>
            <option value="800">800</option>
            <option value="480">480</option>
          </select>
        </label>
        <label class="field">
          <span class="lbl">Format</span>
          <select id="format" name="format"></select>
        </label>
        <label class="field" id="quality-field">
          <span class="lbl" id="quality-label">Quality 80%</span>
          <input id="quality" name="quality" type="range" min="40" max="95" value="80" />
        </label>
        <div class="actions">
          <button class="primary" id="run" type="submit" disabled>Encode</button>
          <button class="ghost" id="replace" type="button" hidden>Choose another image</button>
          <button class="ghost" id="download" type="button" hidden>Download</button>
        </div>
        <p class="status" id="status" role="status"></p>
        <input id="file" type="file" accept="image/*" hidden />
      </form>
    </div>
  `;

  const stage = qs<HTMLElement>(host, "#stage");
  const drop = qs<HTMLElement>(host, "#drop");
  const preview = qs<HTMLImageElement>(host, "#preview");
  const meta = qs<HTMLElement>(host, "#meta");
  const format = qs<HTMLSelectElement>(host, "#format");
  const edge = qs<HTMLSelectElement>(host, "#edge");
  const quality = qs<HTMLInputElement>(host, "#quality");
  const qualityLabel = qs<HTMLElement>(host, "#quality-label");
  const qualityField = qs<HTMLElement>(host, "#quality-field");
  const run = qs<HTMLButtonElement>(host, "#run");
  const replace = qs<HTMLButtonElement>(host, "#replace");
  const download = qs<HTMLButtonElement>(host, "#download");
  const status = qs<HTMLElement>(host, "#status");
  const fileInput = qs<HTMLInputElement>(host, "#file");
  const form = qs<HTMLFormElement>(host, "#form");

  let source: { file: File; bitmap: ImageBitmap } | null = null;
  let resultUrl: string | null = null;
  let resultBlob: Blob | null = null;
  let previewUrl: string | null = null;

  const clearResult = () => {
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    resultUrl = null;
    resultBlob = null;
    download.hidden = true;
  };

  const syncQuality = () => {
    const lossless = format.value === "image/png";
    quality.disabled = lossless;
    qualityField.hidden = lossless;
    qualityLabel.textContent = `Quality ${quality.value}%`;
  };

  quality.addEventListener("input", syncQuality);
  format.addEventListener("change", syncQuality);

  const take = async (file: File) => {
    clearResult();
    source?.bitmap.close();
    setStatus(status, "busy", "Reading the image…");
    try {
      const bitmap = await createImageBitmap(file);
      source = { file, bitmap };
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = URL.createObjectURL(file);
      preview.src = previewUrl;
      preview.alt = `Original ${file.name}`;
      preview.hidden = false;
      drop.hidden = true;
      replace.hidden = false;
      run.disabled = false;
      meta.textContent = `Original ${formatBytes(file.size)} · ${bitmap.width} × ${bitmap.height}`;
      setStatus(status, "idle", "Choose a size and format, then encode.");
    } catch {
      source = null;
      run.disabled = true;
      setStatus(status, "error", "This browser could not read that image.");
    }
  };

  bindFileInput(fileInput, (file) => void take(file), (file) => file.type.startsWith("image/"), (message) => setStatus(status, "error", message));
  bindDrop(stage, (file) => void take(file), (file) => file.type.startsWith("image/"), (message) => setStatus(status, "error", message));
  qs<HTMLButtonElement>(host, "#pick").addEventListener("click", () => fileInput.click());
  replace.addEventListener("click", () => fileInput.click());
  presentSelect(edge);
  presentSelect(format);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!source) return;
    const bitmap = source.bitmap;
    const file = source.file;
    const type = format.value;
    const longest = edge.value ? Number(edge.value) : null;
    const size = fitLongestEdge(bitmap.width, bitmap.height, longest);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setStatus(status, "error", "Could not prepare a canvas.");
      return;
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    const q = type === "image/png" ? undefined : Number(quality.value) / 100;
    setStatus(status, "busy", "Encoding…");
    run.disabled = true;
    void canvasToBlob(canvas, type, q)
      .then((blob) => {
        clearResult();
        resultBlob = blob;
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        resultUrl = URL.createObjectURL(blob);
        previewUrl = resultUrl;
        preview.src = resultUrl;
        preview.alt = `Encoded ${LABELS[type] ?? type}`;
        meta.textContent = `Original ${formatBytes(file.size)} · ${bitmap.width} × ${bitmap.height}   Encoded ${formatBytes(blob.size)} · ${size.width} × ${size.height}`;
        download.hidden = false;
        setStatus(status, "ok", "Encoded. The new file has no embedded camera or location metadata.");
      })
      .catch((error: unknown) => {
        setStatus(status, "error", error instanceof Error ? error.message : "Encoding failed.");
      })
      .finally(() => {
        run.disabled = !source;
      });
  });

  download.addEventListener("click", () => {
    if (!resultBlob || !source) return;
    const ext = EXTENSIONS[resultBlob.type] ?? "img";
    downloadBlob(resultBlob, `${stemName(source.file.name)}.${ext}`);
  });

  void supportedImageTypes().then((types) => {
    format.replaceChildren(
      ...types.map((type) => {
        const option = document.createElement("option");
        option.value = type;
        option.textContent = LABELS[type] ?? type;
        if (type === "image/webp" || (type === "image/jpeg" && !types.includes("image/webp"))) option.selected = true;
        return option;
      }),
    );
    syncQuality();
  });
}
