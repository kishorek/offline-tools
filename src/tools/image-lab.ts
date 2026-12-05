import { centeredCropNorm, clampCrop, isRightAngle, rotatedSize, type Anchor, type FitMode, type ScaleMode } from "../lib/geometry";
import { formatBytes, stemName } from "../lib/format";
import type { NormRect } from "../lib/regions";
import { renderStill, stillOutputSize, type SmoothMode, type WatermarkStyle } from "../lib/still";
import { NEUTRAL_ADJUST, type AdjustParams, type FilterPreset } from "../lib/tone";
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

const ADJUST: [keyof AdjustParams, string, number, number, number, string][] = [
  ["exposure", "Exposure", -100, 100, 1, "0"],
  ["brightness", "Brightness", -100, 100, 1, "0"],
  ["contrast", "Contrast", -100, 100, 1, "0"],
  ["highlights", "Highlights", -100, 100, 1, "0"],
  ["shadows", "Shadows", -100, 100, 1, "0"],
  ["gamma", "Gamma", 0.2, 3, 0.01, "1"],
  ["saturation", "Saturation", -100, 100, 1, "0"],
  ["vibrance", "Vibrance", -100, 100, 1, "0"],
  ["temperature", "Temperature", -100, 100, 1, "0"],
  ["tint", "Tint", -100, 100, 1, "0"],
];

const ANCHORS: readonly Anchor[] = [
  "top-left",
  "top-center",
  "top-right",
  "center-left",
  "center",
  "center-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
];

const FILTERS: readonly FilterPreset[] = [
  "none",
  "grayscale",
  "sepia",
  "invert",
  "blur",
  "sharpen",
  "emboss",
  "edge",
  "posterize",
  "vignette",
];

function anchorOptions(): string {
  const labels: Record<Anchor, string> = {
    "top-left": "Top left",
    "top-center": "Top centre",
    "top-right": "Top right",
    "center-left": "Middle left",
    center: "Centre",
    "center-right": "Middle right",
    "bottom-left": "Bottom left",
    "bottom-center": "Bottom centre",
    "bottom-right": "Bottom right",
  };
  return ANCHORS.map((anchor) => `<option value="${anchor}"${anchor === "bottom-right" ? " selected" : ""}>${labels[anchor]}</option>`).join("");
}

export function mountImageLab(host: HTMLElement) {
  const adjustHtml = ADJUST.map(
    ([key, label, min, max, step, value]) => `
      <label class="field">
        <span class="lbl slider-label"><span>${label}</span><span class="val" id="adj-${key}-val">${value}</span></span>
        <input id="adj-${key}" type="range" min="${min}" max="${max}" step="${step}" value="${value}" />
      </label>`,
  ).join("");

  host.innerHTML = `
    <div class="bench">
      <div>
        <div class="stage" id="stage">
          <div class="drop" id="drop">
            <p>Drop a still. Crop, resize, rotate, or adjust it, then save a new file.</p>
            <button class="ghost" type="button" id="pick">Choose image</button>
          </div>
          <canvas id="preview" hidden></canvas>
        </div>
        <p class="meta" id="meta"></p>
      </div>
      <form class="controls" id="form">
        <label class="field">
          <span class="lbl">Scale by</span>
          <select id="scale-mode" name="scale-mode">
            <option value="edge" selected>Longest edge</option>
            <option value="percent">Percentage</option>
            <option value="box">Width and height</option>
          </select>
        </label>
        <label class="field" id="edge-field">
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
        <label class="field" id="percent-field" hidden>
          <span class="lbl slider-label"><span>Scale</span><span class="val" id="percent-val">100%</span></span>
          <input id="percent" type="range" min="1" max="400" value="100" />
        </label>
        <div id="box-field" hidden>
          <div class="percent-grid">
            <label class="field"><span class="lbl">Width</span><input id="box-w" type="number" min="1" max="20000" step="1" /></label>
            <label class="field"><span class="lbl">Height</span><input id="box-h" type="number" min="1" max="20000" step="1" /></label>
          </div>
          <label class="check"><input id="lock" type="checkbox" checked /> Lock aspect ratio</label>
          <label class="field">
            <span class="lbl">Fit</span>
            <select id="fit" name="fit">
              <option value="contain" selected>Contain</option>
              <option value="cover">Cover</option>
              <option value="stretch">Stretch</option>
            </select>
          </label>
        </div>
        <label class="field">
          <span class="lbl">Resampling</span>
          <select id="smooth" name="smooth">
            <option value="smooth" selected>Smooth</option>
            <option value="crisp">Crisp</option>
            <option value="nearest">Nearest</option>
          </select>
        </label>
        <p class="note">Smooth, crisp, and nearest use this browser's canvas scaler.</p>
        <label class="field">
          <span class="lbl">Format</span>
          <select id="format" name="format"></select>
        </label>
        <label class="field" id="quality-field">
          <span class="lbl slider-label"><span>Quality</span><span class="val" id="quality-val">80%</span></span>
          <input id="quality" name="quality" type="range" min="40" max="95" value="80" />
        </label>
        <label class="field">
          <span class="lbl">Crop</span>
          <select id="aspect" name="aspect">
            <option value="free" selected>Freeform</option>
            <option value="1">Square 1:1</option>
            <option value="1.333333">Landscape 4:3</option>
            <option value="0.75">Portrait 3:4</option>
            <option value="1.777778">Wide 16:9</option>
            <option value="0.5625">Story 9:16</option>
            <option value="1.5">Photo 3:2</option>
            <option value="0.666667">Portrait 2:3</option>
          </select>
        </label>
        <details class="fold">
          <summary>Crop box</summary>
          <div class="percent-grid">
            <label class="field"><span class="lbl">X</span><input id="crop-x" type="number" min="0" max="100" step="0.1" value="0" /></label>
            <label class="field"><span class="lbl">Y</span><input id="crop-y" type="number" min="0" max="100" step="0.1" value="0" /></label>
            <label class="field"><span class="lbl">Width</span><input id="crop-w" type="number" min="1" max="100" step="0.1" value="100" /></label>
            <label class="field"><span class="lbl">Height</span><input id="crop-h" type="number" min="1" max="100" step="0.1" value="100" /></label>
          </div>
        </details>
        <label class="field">
          <span class="lbl">Rotate</span>
          <select id="rotate" name="rotate">
            <option value="0" selected>0°</option>
            <option value="90">90°</option>
            <option value="180">180°</option>
            <option value="270">270°</option>
          </select>
        </label>
        <label class="field">
          <span class="lbl">Angle</span>
          <input id="angle" type="number" min="-360" max="360" step="1" value="0" />
        </label>
        <label class="field" id="matte-field" hidden>
          <span class="lbl">Background</span>
          <input id="matte" type="color" value="#e6e0d4" />
        </label>
        <div class="check-row">
          <label class="check"><input id="flip-h" type="checkbox" /> Horizontal</label>
          <label class="check"><input id="flip-v" type="checkbox" /> Vertical</label>
        </div>
        <details class="fold">
          <summary>Adjust</summary>
          ${adjustHtml}
          <button class="ghost" id="reset-adjust" type="button">Reset adjustments</button>
          <p class="note">Exposure, colour, and gamma run on the canvas in this tab.</p>
        </details>
        <details class="fold">
          <summary>Filter</summary>
          <label class="field">
            <span class="lbl">Preset</span>
            <select id="filter" name="filter">
              <option value="none" selected>None</option>
              <option value="grayscale">Grayscale</option>
              <option value="sepia">Sepia</option>
              <option value="invert">Invert</option>
              <option value="blur">Blur</option>
              <option value="sharpen">Sharpen</option>
              <option value="emboss">Emboss</option>
              <option value="edge">Edge detect</option>
              <option value="posterize">Posterize</option>
              <option value="vignette">Vignette</option>
            </select>
          </label>
          <label class="field">
            <span class="lbl slider-label"><span>Strength</span><span class="val" id="filter-val">100%</span></span>
            <input id="filter-amount" type="range" min="0" max="100" value="100" />
          </label>
        </details>
        <details class="fold">
          <summary>Watermark</summary>
          <label class="field"><span class="lbl">Text</span><input id="mark-text" type="text" maxlength="80" placeholder="Watermark" /></label>
          <label class="field">
            <span class="lbl">Font</span>
            <select id="mark-font">
              <option value="system-ui, sans-serif" selected>System sans</option>
              <option value="Georgia, 'Times New Roman', serif">Georgia serif</option>
              <option value="ui-monospace, Menlo, Consolas, monospace">Monospace</option>
            </select>
          </label>
          <label class="field">
            <span class="lbl">Weight</span>
            <select id="mark-weight">
              <option value="400">Regular</option>
              <option value="600" selected>Semibold</option>
              <option value="700">Bold</option>
              <option value="800">Heavy</option>
            </select>
          </label>
          <label class="check"><input id="mark-italic" type="checkbox" /> Italic</label>
          <label class="field">
            <span class="lbl slider-label"><span>Size</span><span class="val" id="mark-size-val">6%</span></span>
            <input id="mark-size" type="range" min="2" max="30" value="6" />
          </label>
          <label class="field"><span class="lbl">Text colour</span><input id="mark-color" type="color" value="#ffffff" /></label>
          <label class="field">
            <span class="lbl slider-label"><span>Opacity</span><span class="val" id="mark-opacity-val">80%</span></span>
            <input id="mark-opacity" type="range" min="0" max="100" value="80" />
          </label>
          <label class="field"><span class="lbl">Position</span><select id="mark-anchor">${anchorOptions()}</select></label>
          <label class="field">
            <span class="lbl slider-label"><span>Margin</span><span class="val" id="mark-margin-val">4%</span></span>
            <input id="mark-margin" type="range" min="0" max="20" value="4" />
          </label>
          <label class="check"><input id="mark-tile" type="checkbox" /> Tile across image</label>
          <label class="check"><input id="mark-plate" type="checkbox" /> Caption plate</label>
          <div id="plate-field" hidden>
            <label class="field"><span class="lbl">Plate colour</span><input id="plate-color" type="color" value="#1b1916" /></label>
            <label class="field">
              <span class="lbl slider-label"><span>Plate padding</span><span class="val" id="plate-pad-val">2%</span></span>
              <input id="plate-pad" type="range" min="0" max="20" value="2" />
            </label>
          </div>
          <label class="field"><span class="lbl">Logo image</span><input id="logo" type="file" accept="image/*" /></label>
          <label class="field">
            <span class="lbl slider-label"><span>Logo width</span><span class="val" id="logo-scale-val">20%</span></span>
            <input id="logo-scale" type="range" min="5" max="80" value="20" />
          </label>
          <label class="field">
            <span class="lbl slider-label"><span>Logo opacity</span><span class="val" id="logo-opacity-val">80%</span></span>
            <input id="logo-opacity" type="range" min="0" max="100" value="80" />
          </label>
          <label class="field"><span class="lbl">Logo position</span><select id="logo-anchor">${anchorOptions()}</select></label>
        </details>
        <details class="fold">
          <summary>Border</summary>
          <label class="field">
            <span class="lbl slider-label"><span>Width</span><span class="val" id="border-val">0%</span></span>
            <input id="border-width" type="range" min="0" max="25" value="0" />
          </label>
          <label class="field"><span class="lbl">Colour</span><input id="border-color" type="color" value="#1b1916" /></label>
          <label class="field">
            <span class="lbl slider-label"><span>Opacity</span><span class="val" id="border-opacity-val">100%</span></span>
            <input id="border-opacity" type="range" min="0" max="100" value="100" />
          </label>
          <label class="check"><input id="border-inset" type="checkbox" checked /> Inset</label>
        </details>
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
  const preview = qs<HTMLCanvasElement>(host, "#preview");
  const meta = qs<HTMLElement>(host, "#meta");
  const format = qs<HTMLSelectElement>(host, "#format");
  const edge = qs<HTMLSelectElement>(host, "#edge");
  const scaleMode = qs<HTMLSelectElement>(host, "#scale-mode");
  const edgeField = qs<HTMLElement>(host, "#edge-field");
  const percentField = qs<HTMLElement>(host, "#percent-field");
  const percent = qs<HTMLInputElement>(host, "#percent");
  const boxField = qs<HTMLElement>(host, "#box-field");
  const boxW = qs<HTMLInputElement>(host, "#box-w");
  const boxH = qs<HTMLInputElement>(host, "#box-h");
  const lock = qs<HTMLInputElement>(host, "#lock");
  const fit = qs<HTMLSelectElement>(host, "#fit");
  const smooth = qs<HTMLSelectElement>(host, "#smooth");
  const aspect = qs<HTMLSelectElement>(host, "#aspect");
  const cropX = qs<HTMLInputElement>(host, "#crop-x");
  const cropY = qs<HTMLInputElement>(host, "#crop-y");
  const cropW = qs<HTMLInputElement>(host, "#crop-w");
  const cropH = qs<HTMLInputElement>(host, "#crop-h");
  const rotate = qs<HTMLSelectElement>(host, "#rotate");
  const angle = qs<HTMLInputElement>(host, "#angle");
  const matteField = qs<HTMLElement>(host, "#matte-field");
  const matte = qs<HTMLInputElement>(host, "#matte");
  const flipH = qs<HTMLInputElement>(host, "#flip-h");
  const flipV = qs<HTMLInputElement>(host, "#flip-v");
  const filter = qs<HTMLSelectElement>(host, "#filter");
  const quality = qs<HTMLInputElement>(host, "#quality");
  const qualityField = qs<HTMLElement>(host, "#quality-field");
  const plate = qs<HTMLInputElement>(host, "#mark-plate");
  const plateField = qs<HTMLElement>(host, "#plate-field");
  const run = qs<HTMLButtonElement>(host, "#run");
  const replace = qs<HTMLButtonElement>(host, "#replace");
  const download = qs<HTMLButtonElement>(host, "#download");
  const status = qs<HTMLElement>(host, "#status");
  const fileInput = qs<HTMLInputElement>(host, "#file");
  const form = qs<HTMLFormElement>(host, "#form");

  let source: { file: File; bitmap: ImageBitmap } | null = null;
  let logo: ImageBitmap | null = null;
  let resultBlob: Blob | null = null;
  let previewToken = 0;
  let suppress = false;
  let linking = false;

  const clearResult = () => {
    resultBlob = null;
    download.hidden = true;
  };

  const currentAngle = () => {
    const value = Number(angle.value);
    if (!Number.isFinite(value)) return 0;
    return Math.max(-360, Math.min(360, value));
  };

  const readCrop = (): NormRect =>
    clampCrop(
      {
        x: Number(cropX.value) / 100,
        y: Number(cropY.value) / 100,
        w: Number(cropW.value) / 100,
        h: Number(cropH.value) / 100,
      },
      0.01,
    );

  const writeCrop = (rect: NormRect) => {
    cropX.value = (rect.x * 100).toFixed(1);
    cropY.value = (rect.y * 100).toFixed(1);
    cropW.value = (rect.w * 100).toFixed(1);
    cropH.value = (rect.h * 100).toFixed(1);
  };

  const croppedPixels = () => {
    if (!source) return { width: 1280, height: 720 };
    const oriented = rotatedSize(source.bitmap.width, source.bitmap.height, currentAngle());
    const crop = readCrop();
    return {
      width: Math.max(1, Math.round(oriented.width * crop.w)),
      height: Math.max(1, Math.round(oriented.height * crop.h)),
    };
  };

  const syncMatte = () => {
    const letterbox = scaleMode.value === "box" && fit.value === "contain";
    matteField.hidden = isRightAngle(currentAngle()) && !letterbox;
  };

  const syncScale = () => {
    const mode = scaleMode.value;
    edgeField.hidden = mode !== "edge";
    percentField.hidden = mode !== "percent";
    boxField.hidden = mode !== "box";
    if (mode === "box" && boxW.value === "") {
      const size = croppedPixels();
      boxW.value = String(size.width);
      boxH.value = String(size.height);
    }
    syncMatte();
  };

  const syncLabels = () => {
    qs<HTMLElement>(host, "#percent-val").textContent = `${percent.value}%`;
    qs<HTMLElement>(host, "#quality-val").textContent = `${quality.value}%`;
    qs<HTMLElement>(host, "#filter-val").textContent = `${qs<HTMLInputElement>(host, "#filter-amount").value}%`;
    qs<HTMLElement>(host, "#mark-size-val").textContent = `${qs<HTMLInputElement>(host, "#mark-size").value}%`;
    qs<HTMLElement>(host, "#mark-opacity-val").textContent = `${qs<HTMLInputElement>(host, "#mark-opacity").value}%`;
    qs<HTMLElement>(host, "#mark-margin-val").textContent = `${qs<HTMLInputElement>(host, "#mark-margin").value}%`;
    qs<HTMLElement>(host, "#plate-pad-val").textContent = `${qs<HTMLInputElement>(host, "#plate-pad").value}%`;
    qs<HTMLElement>(host, "#logo-scale-val").textContent = `${qs<HTMLInputElement>(host, "#logo-scale").value}%`;
    qs<HTMLElement>(host, "#logo-opacity-val").textContent = `${qs<HTMLInputElement>(host, "#logo-opacity").value}%`;
    qs<HTMLElement>(host, "#border-val").textContent = `${qs<HTMLInputElement>(host, "#border-width").value}%`;
    qs<HTMLElement>(host, "#border-opacity-val").textContent = `${qs<HTMLInputElement>(host, "#border-opacity").value}%`;
    for (const [key] of ADJUST) {
      const input = qs<HTMLInputElement>(host, `#adj-${key}`);
      qs<HTMLElement>(host, `#adj-${key}-val`).textContent = key === "gamma" ? Number(input.value).toFixed(2) : input.value;
    }
    const lossless = format.value === "image/png";
    quality.disabled = lossless;
    qualityField.hidden = lossless;
    plateField.hidden = !plate.checked;
  };

  const readAnchor = (value: string): Anchor => (ANCHORS.includes(value as Anchor) ? (value as Anchor) : "bottom-right");

  const readOptions = (bitmap: ImageBitmap, maxEdge: number | null) => {
    const mode: ScaleMode = scaleMode.value === "percent" || scaleMode.value === "box" ? scaleMode.value : "edge";
    const fitMode: FitMode = fit.value === "cover" || fit.value === "stretch" ? fit.value : "contain";
    const smoothMode: SmoothMode = smooth.value === "crisp" || smooth.value === "nearest" ? smooth.value : "smooth";
    const preset = FILTERS.includes(filter.value as FilterPreset) ? (filter.value as FilterPreset) : "none";
    const adjust = { ...NEUTRAL_ADJUST };
    for (const [key] of ADJUST) {
      const value = Number(qs<HTMLInputElement>(host, `#adj-${key}`).value);
      if (Number.isFinite(value)) adjust[key] = value;
    }
    const text = qs<HTMLInputElement>(host, "#mark-text").value;
    const watermark: WatermarkStyle | null = text.trim()
      ? {
          text,
          fontFamily: qs<HTMLSelectElement>(host, "#mark-font").value,
          fontWeight: Number(qs<HTMLSelectElement>(host, "#mark-weight").value) || 600,
          italic: qs<HTMLInputElement>(host, "#mark-italic").checked,
          sizeRatio: Number(qs<HTMLInputElement>(host, "#mark-size").value) / 100,
          color: qs<HTMLInputElement>(host, "#mark-color").value,
          opacity: Number(qs<HTMLInputElement>(host, "#mark-opacity").value) / 100,
          anchor: readAnchor(qs<HTMLSelectElement>(host, "#mark-anchor").value),
          marginRatio: Number(qs<HTMLInputElement>(host, "#mark-margin").value) / 100,
          tile: qs<HTMLInputElement>(host, "#mark-tile").checked,
          background: plate.checked ? qs<HTMLInputElement>(host, "#plate-color").value : null,
          paddingRatio: plate.checked ? Number(qs<HTMLInputElement>(host, "#plate-pad").value) / 100 : 0,
        }
      : null;
    const pixels = croppedPixels();
    return {
      source: bitmap,
      sourceWidth: bitmap.width,
      sourceHeight: bitmap.height,
      angle: currentAngle(),
      flipH: flipH.checked,
      flipV: flipV.checked,
      background: matte.value,
      crop: readCrop(),
      mode,
      longest: edge.value ? Number(edge.value) : null,
      percent: Number(percent.value) || 100,
      boxWidth: Number(boxW.value) || pixels.width,
      boxHeight: Number(boxH.value) || pixels.height,
      fit: fitMode,
      smooth: smoothMode,
      adjust,
      filter: preset,
      filterIntensity: Number(qs<HTMLInputElement>(host, "#filter-amount").value) / 100,
      watermark,
      logo,
      logoWidth: logo?.width ?? 0,
      logoHeight: logo?.height ?? 0,
      logoScale: Number(qs<HTMLInputElement>(host, "#logo-scale").value) / 100,
      logoOpacity: Number(qs<HTMLInputElement>(host, "#logo-opacity").value) / 100,
      logoAnchor: readAnchor(qs<HTMLSelectElement>(host, "#logo-anchor").value),
      logoMargin: Number(qs<HTMLInputElement>(host, "#mark-margin").value) / 100,
      borderWidth: Number(qs<HTMLInputElement>(host, "#border-width").value) / 100,
      borderColor: qs<HTMLInputElement>(host, "#border-color").value,
      borderOpacity: Number(qs<HTMLInputElement>(host, "#border-opacity").value) / 100,
      borderInset: qs<HTMLInputElement>(host, "#border-inset").checked,
      maxEdge,
    };
  };

  const blit = (canvas: CanvasImageSource, width: number, height: number) => {
    preview.width = width;
    preview.height = height;
    const ctx = preview.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(canvas, 0, 0, width, height);
    preview.hidden = false;
  };

  const schedulePreview = () => {
    syncLabels();
    if (!source) return;
    const token = ++previewToken;
    const current = source;
    requestAnimationFrame(() => {
      if (token !== previewToken || source !== current) return;
      try {
        const previewOptions = readOptions(current.bitmap, 1600);
        const canvas = renderStill(previewOptions);
        blit(canvas, canvas.width, canvas.height);
        const full = stillOutputSize(readOptions(current.bitmap, null));
        const previewNote =
          canvas.width === full.width && canvas.height === full.height ? "" : ` · Preview ${canvas.width} × ${canvas.height}`;
        const encoded = resultBlob ? `   Encoded ${formatBytes(resultBlob.size)}` : "";
        meta.textContent = `Original ${formatBytes(current.file.size)} · ${current.bitmap.width} × ${current.bitmap.height} · Export ${full.width} × ${full.height}${previewNote}${encoded}`;
        preview.setAttribute("aria-label", `Preview ${canvas.width} by ${canvas.height}`);
      } catch (error) {
        setStatus(status, "error", error instanceof Error ? error.message : "Could not draw that image.");
      }
    });
  };

  const applyAspect = () => {
    if (!source || aspect.value === "free") return;
    const oriented = rotatedSize(source.bitmap.width, source.bitmap.height, currentAngle());
    writeCrop(centeredCropNorm(oriented.width, oriented.height, Number(aspect.value)));
  };

  const syncAngleSelect = () => {
    const value = String(currentAngle());
    const known = [...rotate.options].some((option) => option.value === value);
    if (!known && ![...rotate.options].some((option) => option.value === "custom")) {
      const option = document.createElement("option");
      option.value = "custom";
      option.textContent = "Custom";
      rotate.append(option);
    }
    const next = known ? value : "custom";
    if (rotate.value === next) return;
    suppress = true;
    rotate.value = next;
    rotate.dispatchEvent(new Event("change", { bubbles: true }));
    suppress = false;
  };

  quality.addEventListener("input", syncLabels);
  format.addEventListener("change", syncLabels);
  scaleMode.addEventListener("change", syncScale);
  fit.addEventListener("change", syncMatte);
  aspect.addEventListener("change", () => {
    if (suppress) return;
    applyAspect();
  });
  for (const input of [cropX, cropY, cropW, cropH]) {
    input.addEventListener("input", () => {
      if (aspect.value === "free") return;
      suppress = true;
      aspect.value = "free";
      aspect.dispatchEvent(new Event("change", { bubbles: true }));
      suppress = false;
    });
  }
  rotate.addEventListener("change", () => {
    if (suppress || rotate.value === "custom") return;
    angle.value = rotate.value;
    syncMatte();
    applyAspect();
  });
  angle.addEventListener("input", () => {
    syncAngleSelect();
    syncMatte();
    applyAspect();
  });
  const linkBox = (edited: HTMLInputElement, other: HTMLInputElement, widthEdited: boolean) => {
    edited.addEventListener("input", () => {
      if (!lock.checked || linking) return;
      const size = croppedPixels();
      if (size.width <= 0 || size.height <= 0) return;
      linking = true;
      const ratio = size.width / size.height;
      const value = Number(edited.value);
      other.value = String(Math.max(1, Math.round(widthEdited ? value / ratio : value * ratio)));
      linking = false;
    });
  };
  linkBox(boxW, boxH, true);
  linkBox(boxH, boxW, false);
  plate.addEventListener("change", syncLabels);
  qs<HTMLButtonElement>(host, "#reset-adjust").addEventListener("click", () => {
    for (const [key, , , , , value] of ADJUST) qs<HTMLInputElement>(host, `#adj-${key}`).value = value;
    clearResult();
    schedulePreview();
  });

  const takeLogo = async (file: File | null) => {
    logo?.close();
    logo = null;
    clearResult();
    if (!file) {
      schedulePreview();
      return;
    }
    try {
      logo = await createImageBitmap(file);
      schedulePreview();
    } catch {
      setStatus(status, "error", "This browser could not read that logo.");
    }
  };

  const take = async (file: File) => {
    clearResult();
    source?.bitmap.close();
    setStatus(status, "busy", "Reading the image…");
    try {
      const bitmap = await createImageBitmap(file);
      source = { file, bitmap };
      drop.hidden = true;
      replace.hidden = false;
      run.disabled = false;
      syncScale();
      applyAspect();
      schedulePreview();
      setStatus(status, "idle", "Set the size, crop, and adjustments, then encode.");
    } catch {
      source = null;
      run.disabled = true;
      preview.hidden = true;
      setStatus(status, "error", "This browser could not read that image.");
    }
  };

  bindFileInput(fileInput, (file) => void take(file), (file) => file.type.startsWith("image/"), (message) => setStatus(status, "error", message));
  bindDrop(stage, (file) => void take(file), (file) => file.type.startsWith("image/"), (message) => setStatus(status, "error", message));
  qs<HTMLButtonElement>(host, "#pick").addEventListener("click", () => fileInput.click());
  replace.addEventListener("click", () => fileInput.click());
  for (const select of [scaleMode, edge, fit, smooth, aspect, rotate, format, filter]) presentSelect(select);
  presentSelect(qs(host, "#mark-font"));
  presentSelect(qs(host, "#mark-weight"));
  presentSelect(qs(host, "#mark-anchor"));
  presentSelect(qs(host, "#logo-anchor"));

  const onEdit = (event: Event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.id === "file") return;
    if (target.id === "logo" && target instanceof HTMLInputElement) {
      void takeLogo(target.files?.[0] ?? null);
      return;
    }
    clearResult();
    schedulePreview();
  };
  form.addEventListener("input", onEdit);
  form.addEventListener("change", onEdit);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!source) return;
    const bitmap = source.bitmap;
    const file = source.file;
    const type = format.value;
    let canvas: HTMLCanvasElement;
    try {
      canvas = renderStill(readOptions(bitmap, null));
    } catch (error) {
      setStatus(status, "error", error instanceof Error ? error.message : "Could not prepare a canvas.");
      return;
    }
    const q = type === "image/png" ? undefined : Number(quality.value) / 100;
    setStatus(status, "busy", "Encoding…");
    run.disabled = true;
    void canvasToBlob(canvas, type, q)
      .then(async (blob) => {
        clearResult();
        resultBlob = blob;
        const encoded = await createImageBitmap(blob);
        blit(encoded, encoded.width, encoded.height);
        encoded.close();
        meta.textContent = `Original ${formatBytes(file.size)} · ${bitmap.width} × ${bitmap.height}   Encoded ${formatBytes(blob.size)} · ${canvas.width} × ${canvas.height}`;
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

  syncScale();
  syncMatte();
  syncLabels();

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
    syncLabels();
  });
}
