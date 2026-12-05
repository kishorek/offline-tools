import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  CanvasSink,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  Quality,
} from "mediabunny";
import { centeredCropNorm, clampCrop, evenSize, intersectRects, toOutputRect } from "../lib/geometry";
import { stemName } from "../lib/format";
import { paintMasked, type MaskEffect, type MaskRegion, type MaskShape } from "../lib/mask";
import { audioOptions } from "../lib/mix";
import { normalizeRect, rectFromPercent, type NormRect } from "../lib/regions";
import { bindDrop, bindFileInput, downloadBlob, presentSelect, qs, setProgress, setStatus } from "../ui";

type FaceBox = { boundingBox: DOMRectReadOnly };
type FaceDetectorLike = { detect: (source: CanvasImageSource) => Promise<FaceBox[]> };

function faceDetector(maxFaces: number): FaceDetectorLike | null {
  const ctor = (window as unknown as {
    FaceDetector?: new (options?: { fastMode?: boolean; maxDetectedFaces?: number }) => FaceDetectorLike;
  }).FaceDetector;
  if (!ctor) return null;
  try {
    return new ctor({ fastMode: true, maxDetectedFaces: maxFaces });
  } catch {
    return null;
  }
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function mountRedact(host: HTMLElement) {
  const detectorAvailable = faceDetector(1) !== null;
  host.innerHTML = `
    <div class="bench">
      <div>
        <div class="stage" id="stage">
          <div class="drop" id="drop">
            <p>Drop a still or a video. Draw a box or an ellipse over anything that should be hidden.</p>
            <button class="ghost" type="button" id="pick">Choose file</button>
          </div>
          <canvas id="view" class="draw" hidden></canvas>
        </div>
        <p class="meta" id="meta"></p>
      </div>
      <form class="controls" id="form">
        <p class="note" id="face-note"></p>
        <label class="field">
          <span class="lbl">Effect</span>
          <select id="effect">
            <option value="blur" selected>Gaussian blur</option>
            <option value="pixelate">Pixelate</option>
          </select>
        </label>
        <label class="field">
          <span class="lbl slider-label"><span id="strength-name">Blur strength</span><span class="val" id="strength-val">26 px</span></span>
          <input id="strength" type="range" min="2" max="80" step="1" value="26" />
        </label>
        <p class="note">Strength is defined at 720p and scales with the frame height.</p>
        <label class="field">
          <span class="lbl">Shape</span>
          <select id="shape">
            <option value="rect" selected>Rounded box</option>
            <option value="ellipse">Ellipse</option>
          </select>
        </label>
        <label class="field">
          <span class="lbl">Frame crop</span>
          <select id="crop-aspect">
            <option value="free" selected>Free</option>
            <option value="1.777778">16:9</option>
            <option value="0.5625">9:16</option>
            <option value="1">1:1</option>
            <option value="0.8">4:5</option>
          </select>
        </label>
        <details class="fold">
          <summary>Crop box</summary>
          <div class="percent-grid">
            <label class="field"><span class="lbl">X</span><input id="cx" type="number" min="0" max="100" step="0.1" value="0" /></label>
            <label class="field"><span class="lbl">Y</span><input id="cy" type="number" min="0" max="100" step="0.1" value="0" /></label>
            <label class="field"><span class="lbl">Width</span><input id="cw" type="number" min="5" max="100" step="0.1" value="100" /></label>
            <label class="field"><span class="lbl">Height</span><input id="ch" type="number" min="5" max="100" step="0.1" value="100" /></label>
          </div>
        </details>
        <div id="face-fields" hidden>
          <label class="field">
            <span class="lbl slider-label"><span>Edge padding</span><span class="val" id="pad-val">18%</span></span>
            <input id="pad" type="range" min="0" max="50" step="1" value="18" />
          </label>
          <label class="field">
            <span class="lbl">Max faces</span>
            <select id="max-faces">
              <option value="1">1</option>
              <option value="2">2</option>
              <option value="3">3</option>
              <option value="4">4</option>
              <option value="12" selected>12</option>
            </select>
          </label>
          <button class="ghost" id="faces" type="button">Find faces</button>
        </div>
        <fieldset class="props">
          <legend>Region, percent</legend>
          <div class="percent-grid">
            <label class="field"><span class="lbl">X</span><input id="rx" type="number" min="0" max="100" value="10" /></label>
            <label class="field"><span class="lbl">Y</span><input id="ry" type="number" min="0" max="100" value="10" /></label>
            <label class="field"><span class="lbl">Width</span><input id="rw" type="number" min="1" max="100" value="20" /></label>
            <label class="field"><span class="lbl">Height</span><input id="rh" type="number" min="1" max="100" value="20" /></label>
          </div>
          <div id="timing" hidden>
            <div class="percent-grid">
              <label class="field"><span class="lbl">In</span><input id="in" type="number" min="0" step="0.1" value="0" /></label>
              <label class="field"><span class="lbl">Out</span><input id="out" type="number" min="0" step="0.1" value="0" /></label>
            </div>
          </div>
          <button class="ghost" id="add" type="button">Add region</button>
        </fieldset>
        <ul class="rect-list" id="rects"></ul>
        <fieldset class="props" id="audio-fields" hidden>
          <legend>Audio</legend>
          <label class="check"><input id="audio" type="checkbox" checked /> Include audio</label>
          <label class="field">
            <span class="lbl slider-label"><span>Volume</span><span class="val" id="volume-val">100%</span></span>
            <input id="volume" type="range" min="0" max="200" value="100" />
          </label>
          <div class="percent-grid">
            <label class="field">
              <span class="lbl slider-label"><span>Fade in</span><span class="val" id="fade-in-val">0.00s</span></span>
              <input id="fade-in" type="range" min="0" max="5" step="0.05" value="0" />
            </label>
            <label class="field">
              <span class="lbl slider-label"><span>Fade out</span><span class="val" id="fade-out-val">0.00s</span></span>
              <input id="fade-out" type="range" min="0" max="5" step="0.05" value="0" />
            </label>
          </div>
          <label class="field">
            <span class="lbl">Quality</span>
            <select id="vquality">
              <option value="high" selected>High</option>
              <option value="medium">Balanced</option>
              <option value="low">Small</option>
            </select>
          </label>
          <p class="note">Fades are applied on export.</p>
        </fieldset>
        <div class="actions">
          <button class="primary" id="run" type="submit" disabled>Export</button>
          <button class="ghost" id="replace" type="button" hidden>Choose another file</button>
        </div>
        <p class="status" id="status" role="status"></p>
        <div class="progress" id="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="Export" hidden><span></span></div>
        <input id="file" type="file" accept="image/*,video/*" hidden />
      </form>
    </div>
  `;

  const stage = qs<HTMLElement>(host, "#stage");
  const drop = qs<HTMLElement>(host, "#drop");
  const view = qs<HTMLCanvasElement>(host, "#view");
  const meta = qs<HTMLElement>(host, "#meta");
  const faceNote = qs<HTMLElement>(host, "#face-note");
  const faceFields = qs<HTMLElement>(host, "#face-fields");
  const faces = qs<HTMLButtonElement>(host, "#faces");
  const effect = qs<HTMLSelectElement>(host, "#effect");
  const shape = qs<HTMLSelectElement>(host, "#shape");
  const strength = qs<HTMLInputElement>(host, "#strength");
  const aspect = qs<HTMLSelectElement>(host, "#crop-aspect");
  const add = qs<HTMLButtonElement>(host, "#add");
  const list = qs<HTMLUListElement>(host, "#rects");
  const timing = qs<HTMLElement>(host, "#timing");
  const audioFields = qs<HTMLElement>(host, "#audio-fields");
  const run = qs<HTMLButtonElement>(host, "#run");
  const replace = qs<HTMLButtonElement>(host, "#replace");
  const status = qs<HTMLElement>(host, "#status");
  const progress = qs<HTMLElement>(host, "#progress");
  const fileInput = qs<HTMLInputElement>(host, "#file");
  const form = qs<HTMLFormElement>(host, "#form");
  const viewCtx = view.getContext("2d");
  if (!viewCtx) throw new Error("Could not prepare a canvas.");

  faceNote.textContent = detectorAvailable
    ? "Find faces uses this browser's built-in detector on the current frame."
    : "This browser has no built-in face detector. Draw regions, or type them as percentages.";
  faceFields.hidden = !detectorAvailable;

  let file: File | null = null;
  let kind: "image" | "video" | null = null;
  let duration = 0;
  let clean: HTMLCanvasElement | null = null;
  const regions: MaskRegion[] = [];
  let selected: number | null = null;
  let draft: { x: number; y: number } | null = null;
  let pointer: { x: number; y: number } | null = null;
  let busy = false;
  let suppress = false;

  const num = (id: string) => Number(qs<HTMLInputElement>(host, id).value);

  const readCrop = (): NormRect =>
    clampCrop({ x: num("#cx") / 100, y: num("#cy") / 100, w: num("#cw") / 100, h: num("#ch") / 100 }, 0.05);

  const writeCrop = (rect: NormRect) => {
    qs<HTMLInputElement>(host, "#cx").value = (rect.x * 100).toFixed(1);
    qs<HTMLInputElement>(host, "#cy").value = (rect.y * 100).toFixed(1);
    qs<HTMLInputElement>(host, "#cw").value = (rect.w * 100).toFixed(1);
    qs<HTMLInputElement>(host, "#ch").value = (rect.h * 100).toFixed(1);
  };

  const readLook = () => {
    const effectValue: MaskEffect = effect.value === "pixelate" ? "pixelate" : "blur";
    const shapeValue: MaskShape = shape.value === "ellipse" ? "ellipse" : "rect";
    const end = kind === "video" ? num("#out") : 1;
    return {
      effect: effectValue,
      shape: shapeValue,
      strength: Math.max(2, num("#strength") || 26),
      start: kind === "video" ? Math.max(0, num("#in")) : 0,
      end: Number.isFinite(end) ? end : duration || 1,
    };
  };

  const syncStrengthLabel = () => {
    qs<HTMLElement>(host, "#strength-name").textContent = effect.value === "pixelate" ? "Block size" : "Blur strength";
    qs<HTMLElement>(host, "#strength-val").textContent = `${strength.value} px`;
    qs<HTMLElement>(host, "#pad-val").textContent = `${qs<HTMLInputElement>(host, "#pad").value}%`;
    qs<HTMLElement>(host, "#volume-val").textContent = `${qs<HTMLInputElement>(host, "#volume").value}%`;
    qs<HTMLElement>(host, "#fade-in-val").textContent = `${Number(qs<HTMLInputElement>(host, "#fade-in").value).toFixed(2)}s`;
    qs<HTMLElement>(host, "#fade-out-val").textContent = `${Number(qs<HTMLInputElement>(host, "#fade-out").value).toFixed(2)}s`;
  };

  const writeLook = (region: MaskRegion) => {
    suppress = true;
    effect.value = region.effect;
    shape.value = region.shape;
    strength.value = String(region.strength);
    qs<HTMLInputElement>(host, "#in").value = region.start.toFixed(1);
    qs<HTMLInputElement>(host, "#out").value = region.end.toFixed(1);
    effect.dispatchEvent(new Event("change"));
    shape.dispatchEvent(new Event("change"));
    suppress = false;
    syncStrengthLabel();
  };

  const applyLook = () => {
    if (suppress) return;
    syncStrengthLabel();
    if (selected === null || !regions[selected]) return;
    const look = readLook();
    const region = regions[selected];
    if (!region) return;
    region.effect = look.effect;
    region.shape = look.shape;
    region.strength = look.strength;
    region.start = look.start;
    region.end = Math.max(look.start, look.end);
    renderList();
    paint();
  };

  const paint = () => {
    if (!clean || !viewCtx || !kind) return;
    const crop = readCrop();
    view.width = Math.max(2, Math.round(clean.width * crop.w));
    view.height = Math.max(2, Math.round(clean.height * crop.h));
    const look = readLook();
    const drawn = [...regions];
    if (pointer && draft) {
      const extra = box(draft, pointer);
      if (extra) drawn.push({ ...extra, ...look });
    }
    paintMasked(viewCtx, clean, clean.width, clean.height, drawn, 0, crop, kind);
    viewCtx.save();
    viewCtx.strokeStyle = "#6e221b";
    viewCtx.lineWidth = Math.max(2, view.width / 400);
    for (const region of drawn) {
      const visible = intersectRects(region, crop);
      if (!visible) continue;
      const rect = toOutputRect(visible, crop);
      const x = rect.x * view.width;
      const y = rect.y * view.height;
      const w = rect.w * view.width;
      const h = rect.h * view.height;
      if (region.shape === "ellipse") {
        viewCtx.beginPath();
        viewCtx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      } else {
        roundedRect(viewCtx, x, y, w, h, Math.min(w, h) * 0.14);
      }
      viewCtx.stroke();
    }
    viewCtx.restore();
  };

  const renderList = () => {
    list.replaceChildren();
    regions.forEach((region, index) => {
      const item = document.createElement("li");
      if (index === selected) item.setAttribute("aria-current", "true");
      const label = document.createElement("button");
      label.type = "button";
      label.className = "ghost";
      const effectName = region.effect === "pixelate" ? "Pixelate" : "Blur";
      const timingText = kind === "video" ? ` · ${region.start.toFixed(1)}–${region.end.toFixed(1)}s` : "";
      label.textContent = `${index + 1}. ${effectName} · ${Math.round(region.x * 100)}%, ${Math.round(region.y * 100)}% · ${Math.round(region.w * 100)} × ${Math.round(region.h * 100)}${timingText}`;
      label.addEventListener("click", () => {
        selected = index;
        writeLook(region);
        renderList();
        paint();
      });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "ghost";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", `Remove region ${index + 1}`);
      remove.addEventListener("click", () => {
        regions.splice(index, 1);
        if (selected === index) selected = null;
        else if (selected !== null && selected > index) selected -= 1;
        renderList();
        paint();
      });
      item.append(label, remove);
      list.append(item);
    });
    run.disabled = !file || regions.length === 0 || (kind === "video" && typeof VideoEncoder === "undefined");
    run.textContent = kind === "video" ? "Export MP4" : "Download PNG";
  };

  const useCanvas = (source: CanvasImageSource, width: number, height: number, nextKind: "image" | "video", note: string) => {
    clean = document.createElement("canvas");
    clean.width = width;
    clean.height = height;
    const ctx = clean.getContext("2d");
    if (!ctx) throw new Error("Could not prepare a canvas.");
    ctx.drawImage(source, 0, 0, width, height);
    view.hidden = false;
    drop.hidden = true;
    replace.hidden = false;
    regions.splice(0, regions.length);
    selected = null;
    kind = nextKind;
    timing.hidden = nextKind !== "video";
    audioFields.hidden = nextKind !== "video";
    if (nextKind === "video") qs<HTMLInputElement>(host, "#out").value = duration.toFixed(2);
    meta.textContent = note;
    if (aspect.value !== "free") {
      writeCrop(centeredCropNorm(width, height, Number(aspect.value)));
    }
    renderList();
    paint();
    setStatus(status, "idle", nextKind === "video" ? "Regions can cover the whole clip, or a start and end." : "Draw or add at least one region.");
  };

  const take = async (next: File) => {
    file = next;
    setStatus(status, "busy", "Reading the file…");
    try {
      if (next.type.startsWith("image/")) {
        const bitmap = await createImageBitmap(next);
        duration = 0;
        useCanvas(bitmap, bitmap.width, bitmap.height, "image", `${bitmap.width} × ${bitmap.height}`);
        bitmap.close();
        return;
      }
      if (next.type.startsWith("video/")) {
        const frame = await firstFrame(next);
        duration = frame.duration;
        useCanvas(frame.canvas, frame.canvas.width, frame.canvas.height, "video", `Frame for placing blur · ${frame.canvas.width} × ${frame.canvas.height}`);
        if (typeof VideoEncoder === "undefined") {
          setStatus(status, "error", "This browser can show the frame, but it cannot encode a new video.");
        }
        return;
      }
      setStatus(status, "error", "Choose an image or a video.");
    } catch (error) {
      setStatus(status, "error", error instanceof Error ? error.message : "Could not read that file.");
    }
  };

  bindFileInput(fileInput, (next) => void take(next));
  bindDrop(stage, (next) => void take(next));
  qs<HTMLButtonElement>(host, "#pick").addEventListener("click", () => fileInput.click());
  replace.addEventListener("click", () => fileInput.click());
  presentSelect(effect);
  presentSelect(shape);
  presentSelect(aspect);
  presentSelect(qs<HTMLSelectElement>(host, "#max-faces"));
  presentSelect(qs<HTMLSelectElement>(host, "#vquality"));

  const localPoint = (event: PointerEvent) => {
    const rect = view.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const crop = readCrop();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    return { x: crop.x + x * crop.w, y: crop.y + y * crop.h };
  };

  view.addEventListener("pointerdown", (event) => {
    if (!clean) return;
    view.setPointerCapture(event.pointerId);
    draft = localPoint(event);
    pointer = draft;
  });
  view.addEventListener("pointermove", (event) => {
    if (!draft) return;
    pointer = localPoint(event);
    paint();
  });
  view.addEventListener("pointerup", (event) => {
    if (!draft) return;
    const end = localPoint(event);
    const region = end ? box(draft, end) : null;
    draft = null;
    pointer = null;
    if (region && regions.length < 20) {
      regions.push({ ...region, ...readLook() });
      selected = regions.length - 1;
    }
    renderList();
    paint();
  });

  const remember = (region: NormRect | null) => {
    if (!region) {
      setStatus(status, "error", "That rectangle is too small or outside the frame.");
      return;
    }
    if (regions.length >= 20) {
      setStatus(status, "error", "Twenty regions is the limit.");
      return;
    }
    regions.push({ ...region, ...readLook() });
    selected = regions.length - 1;
    renderList();
    paint();
    setStatus(status, "idle", "Region added.");
  };

  add.addEventListener("click", () => {
    remember(rectFromPercent(num("#rx"), num("#ry"), num("#rw"), num("#rh")));
  });

  for (const id of ["#effect", "#shape"]) {
    qs<HTMLSelectElement>(host, id).addEventListener("change", applyLook);
  }
  for (const id of ["#strength", "#in", "#out", "#pad", "#volume", "#fade-in", "#fade-out"]) {
    qs<HTMLInputElement>(host, id).addEventListener("input", () => {
      syncStrengthLabel();
      if (id === "#strength" || id === "#in" || id === "#out") applyLook();
      if (id === "#pad") paint();
    });
  }
  aspect.addEventListener("change", () => {
    if (!clean || aspect.value === "free") {
      paint();
      return;
    }
    writeCrop(centeredCropNorm(clean.width, clean.height, Number(aspect.value)));
    paint();
  });
  for (const id of ["#cx", "#cy", "#cw", "#ch"]) {
    qs<HTMLInputElement>(host, id).addEventListener("input", () => {
      if (aspect.value !== "free") {
        suppress = true;
        aspect.value = "free";
        aspect.dispatchEvent(new Event("change", { bubbles: true }));
        suppress = false;
      }
      paint();
    });
  }

  faces.addEventListener("click", () => {
    const maxFaces = Number(qs<HTMLSelectElement>(host, "#max-faces").value) || 12;
    const detector = faceDetector(maxFaces);
    if (!detector || !clean) return;
    setStatus(status, "busy", "Looking for faces…");
    const padding = num("#pad") / 100;
    const current = clean;
    void detector.detect(current).then((found) => {
      const ranked = [...found].sort((a, b) => b.boundingBox.width * b.boundingBox.height - a.boundingBox.width * a.boundingBox.height);
      regions.splice(0, regions.length);
      selected = null;
      const look = readLook();
      for (const face of ranked.slice(0, maxFaces)) {
        const boxWidth = face.boundingBox.width / current.width;
        const boxHeight = face.boundingBox.height / current.height;
        const region = normalizeRect(
          face.boundingBox.x / current.width - boxWidth * padding,
          face.boundingBox.y / current.height - boxHeight * padding,
          (face.boundingBox.x + face.boundingBox.width) / current.width + boxWidth * padding,
          (face.boundingBox.y + face.boundingBox.height) / current.height + boxHeight * padding,
        );
        if (region) regions.push({ ...region, ...look, start: 0, end: kind === "video" ? duration : 1 });
      }
      renderList();
      paint();
      setStatus(status, found.length ? "ok" : "idle", found.length ? `Marked ${regions.length} face${regions.length === 1 ? "" : "s"}.` : "No faces found in this frame.");
    }).catch(() => {
      setStatus(status, "error", "Face finding failed in this browser.");
    });
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!file || !clean || !regions.length || busy || !kind) return;
    const current = file;
    const currentKind = kind;
    const snapshot = regions.map((region) => ({ ...region }));
    const crop = readCrop();
    busy = true;
    run.disabled = true;
    if (currentKind === "image") {
      const copy = document.createElement("canvas");
      copy.width = Math.max(2, Math.round(clean.width * crop.w));
      copy.height = Math.max(2, Math.round(clean.height * crop.h));
      const ctx = copy.getContext("2d");
      if (!ctx) {
        setStatus(status, "error", "Could not prepare the export.");
        busy = false;
        run.disabled = false;
        return;
      }
      paintMasked(ctx, clean, clean.width, clean.height, snapshot, 0, crop, "image");
      copy.toBlob((blob) => {
        busy = false;
        run.disabled = false;
        if (!blob) {
          setStatus(status, "error", "Could not save the image.");
          return;
        }
        downloadBlob(blob, `${stemName(current.name)}-redacted.png`);
        setStatus(status, "ok", "Saved a PNG with the regions burned in.");
      }, "image/png");
      return;
    }
    const qualityValue = qs<HTMLSelectElement>(host, "#vquality").value;
    const quality = qualityValue === "low" || qualityValue === "medium" ? qualityValue : "high";
    setStatus(status, "busy", "Exporting the video…");
    setProgress(progress, 0);
    void exportBlurred({
      file: current,
      regions: snapshot,
      crop,
      duration,
      volume: num("#volume") / 100,
      fadeIn: num("#fade-in"),
      fadeOut: num("#fade-out"),
      includeAudio: qs<HTMLInputElement>(host, "#audio").checked,
      quality,
      onProgress: (value) => setProgress(progress, value * 100),
    })
      .then((blob) => {
        downloadBlob(blob, `${stemName(current.name)}-redacted.mp4`);
        setStatus(status, "ok", "Saved an MP4 with the regions burned in.");
        setProgress(progress, null);
      })
      .catch((error: unknown) => {
        setStatus(status, "error", error instanceof Error ? error.message : "Export failed.");
        setProgress(progress, null);
      })
      .finally(() => {
        busy = false;
        renderList();
      });
  });

  syncStrengthLabel();
}

function box(start: { x: number; y: number }, end: { x: number; y: number }): NormRect | null {
  return normalizeRect(start.x, start.y, end.x, end.y);
}

async function firstFrame(file: File): Promise<{ canvas: HTMLCanvasElement | OffscreenCanvas; duration: number }> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const duration = await input.computeDuration();
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("That file has no video track.");
    if (!(await track.canDecode())) throw new Error("This browser cannot decode that video.");
    const width = Math.min(960, await track.getDisplayWidth());
    const sink = new CanvasSink(track, { width });
    const rendered = await sink.getCanvas(await track.getFirstTimestamp());
    if (!rendered) throw new Error("Could not read a frame.");
    return { canvas: rendered.canvas, duration };
  } finally {
    input.dispose();
  }
}

async function exportBlurred(options: {
  file: File;
  regions: MaskRegion[];
  crop: NormRect;
  duration: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  includeAudio: boolean;
  quality: "high" | "medium" | "low";
  onProgress: (value: number) => void;
}): Promise<Blob> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(options.file) });
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
  let frame: OffscreenCanvas | null = null;
  let frameCtx: OffscreenCanvasRenderingContext2D | null = null;
  let out: OffscreenCanvas | null = null;
  let outCtx: OffscreenCanvasRenderingContext2D | null = null;
  try {
    const conversion = await Conversion.init({
      input,
      output,
      tracks: "primary",
      tags: {},
      audio: audioOptions({
        mute: !options.includeAudio,
        volume: options.volume,
        fadeIn: options.fadeIn,
        fadeOut: options.fadeOut,
        start: 0,
        end: options.duration,
      }),
      video: async (track) => {
        const width = await track.getDisplayWidth();
        const height = await track.getDisplayHeight();
        const outW = evenSize(width * options.crop.w);
        const outH = evenSize(height * options.crop.h);
        return {
          processedWidth: outW,
          processedHeight: outH,
          quality: new Quality(options.quality),
          forceTranscode: true,
          process: (sample) => {
            if (!frame || frame.width !== sample.displayWidth || frame.height !== sample.displayHeight) {
              frame = new OffscreenCanvas(sample.displayWidth, sample.displayHeight);
              frameCtx = frame.getContext("2d");
            }
            if (!out || out.width !== outW || out.height !== outH) {
              out = new OffscreenCanvas(outW, outH);
              outCtx = out.getContext("2d");
            }
            if (!frameCtx || !outCtx || !frame || !out) return null;
            sample.draw(frameCtx, 0, 0);
            paintMasked(outCtx, frame, frame.width, frame.height, options.regions, sample.timestamp, options.crop, "video");
            return out;
          },
        };
      },
    });
    const videoKept = conversion.utilizedTracks.some((track) => track.isVideoTrack());
    if (!conversion.isValid || !videoKept) throw new Error("This browser cannot re-encode that video.");
    const audioFailed = conversion.discardedTracks.some(
      (entry) => entry.track.type === "audio" && entry.reason !== "discarded_by_user",
    );
    if (audioFailed && options.includeAudio && options.volume > 0) {
      throw new Error("This browser cannot re-encode the audio for that volume or fade.");
    }
    conversion.onProgress = options.onProgress;
    await conversion.execute();
    if (!target.buffer) throw new Error("Export produced an empty file.");
    return new Blob([target.buffer], { type: "video/mp4" });
  } finally {
    input.dispose();
  }
}
