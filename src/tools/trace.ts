import { formatBytes, stemName } from "../lib/format";
import { bindDrop, bindFileInput, downloadBlob, presentSelect, qs, setStatus } from "../ui";
import { createVTracer, type VTracerPreset } from "vtracer-browser";

export function mountTrace(host: HTMLElement) {
  host.innerHTML = `
    <div class="bench">
      <div>
        <div class="stage" id="stage">
          <div class="drop" id="drop">
            <p>Drop flat artwork, a logo, or a simple photo.</p>
            <button class="ghost" type="button" id="pick">Choose image</button>
          </div>
          <img id="preview" alt="" hidden />
        </div>
        <p class="meta" id="meta"></p>
      </div>
      <form class="controls" id="form">
        <label class="field">
          <span class="lbl">Preset</span>
          <select id="preset" name="preset">
            <option value="poster" selected>Poster</option>
            <option value="photo">Photo</option>
            <option value="bw">B&W</option>
          </select>
        </label>
        <label class="field">
          <span class="lbl" id="colors-label">Colors 16</span>
          <input id="colors" name="colors" type="range" min="2" max="32" value="16" />
        </label>
        <div class="actions">
          <button class="primary" id="run" type="submit" disabled>Trace SVG</button>
          <button class="ghost" id="replace" type="button" hidden>Choose another image</button>
          <button class="ghost" id="download" type="button" hidden>Download SVG</button>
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
  const preset = qs<HTMLSelectElement>(host, "#preset");
  const colors = qs<HTMLInputElement>(host, "#colors");
  const colorsLabel = qs<HTMLElement>(host, "#colors-label");
  const run = qs<HTMLButtonElement>(host, "#run");
  const replace = qs<HTMLButtonElement>(host, "#replace");
  const download = qs<HTMLButtonElement>(host, "#download");
  const status = qs<HTMLElement>(host, "#status");
  const fileInput = qs<HTMLInputElement>(host, "#file");
  const form = qs<HTMLFormElement>(host, "#form");
  presentSelect(preset);

  const tracer = createVTracer();
  let file: File | null = null;
  let svg = "";
  let previewUrl: string | null = null;
  let busy = false;

  const syncColors = () => {
    const bw = preset.value === "bw";
    colors.disabled = bw;
    colorsLabel.textContent = bw ? "Colors, set by the black and white preset" : `Colors ${colors.value}`;
  };
  colors.addEventListener("input", syncColors);
  preset.addEventListener("change", syncColors);
  syncColors();

  const take = (next: File) => {
    file = next;
    svg = "";
    download.hidden = true;
    run.disabled = false;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(next);
    preview.src = previewUrl;
    preview.alt = `Original ${next.name}`;
    preview.hidden = false;
    drop.hidden = true;
    replace.hidden = false;
    meta.textContent = `Original ${formatBytes(next.size)}`;
    setStatus(status, "idle", "Ready. Large images are traced at most 1600 pixels wide.");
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
    setStatus(status, "busy", "Tracing…");
    const chosen = preset.value;
    const presetValue: VTracerPreset = chosen === "photo" || chosen === "bw" ? chosen : "poster";
    void tracer
      .convert(current, {
        preset: presetValue,
        maxColors: presetValue === "bw" ? null : Number(colors.value),
        width: 1600,
        onProgress: ({ phase, fraction }) => {
          const label = phase === "segment" ? "Finding shapes" : phase === "compose" ? "Drawing paths" : "Cleaning up";
          setStatus(status, "busy", `${label}: ${Math.round(fraction * 100)}%`);
        },
      })
      .then((document) => {
        svg = document;
        const blob = new Blob([document], { type: "image/svg+xml" });
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = URL.createObjectURL(blob);
        preview.src = previewUrl;
        preview.alt = `Traced ${current.name}`;
        meta.textContent = `SVG ${formatBytes(blob.size)}`;
        download.hidden = false;
        setStatus(status, "ok", "Traced.");
      })
      .catch((error: unknown) => {
        setStatus(status, "error", error instanceof Error ? error.message : "Tracing failed.");
      })
      .finally(() => {
        busy = false;
        run.disabled = !file;
      });
  });

  download.addEventListener("click", () => {
    if (!svg || !file) return;
    downloadBlob(new Blob([svg], { type: "image/svg+xml" }), `${stemName(file.name)}.svg`);
  });
}
