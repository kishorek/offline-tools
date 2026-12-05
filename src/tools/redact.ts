import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  Quality,
} from "mediabunny";
import { imageSource, openVideoSource, type FrameSource } from "../lib/frames";
import { centeredCropNorm, clampCrop, evenSize, intersectRects, toOutputRect } from "../lib/geometry";
import { stemName } from "../lib/format";
import { paintMasked, type MaskEffect, type MaskRegion, type MaskShape, type MaskSource } from "../lib/mask";
import { audioOptions } from "../lib/mix";
import { regionRectAt } from "../lib/motion";
import { normalizeRect, rectFromPercent, type NormRect } from "../lib/regions";
import type { BlurRegion, FaceScanSettings, TextScanSettings } from "../lib/scan-types";
import { trackArea } from "../lib/track";
import { bindDrop, bindFileInput, downloadBlob, presentSelect, qs, setProgress, setStatus } from "../ui";

const REGION_LIMIT = 80;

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
  host.innerHTML = `
    <div class="bench">
      <div>
        <div class="stage" id="stage">
          <div class="drop" id="drop">
            <p>Drop a still or a video. Draw a box, or auto-blur faces and text.</p>
            <button class="ghost" type="button" id="pick">Choose file</button>
          </div>
          <canvas id="view" class="draw" hidden></canvas>
          <video id="source" playsinline preload="auto" hidden></video>
        </div>
        <div class="transport" id="transport" hidden>
          <button class="ghost" id="play" type="button">Play</button>
          <label class="scrub">
            <span class="sr">Time</span>
            <input id="time" type="range" min="0" max="1" step="0.01" value="0" />
          </label>
          <span id="clock">0.00s</span>
        </div>
        <p class="meta" id="meta"></p>
      </div>
      <form class="controls" id="form">
        <details class="fold" id="auto-fold" open>
          <summary>Auto-blur</summary>
          <p class="note">Faces and text are found in this tab. The models ship with this site.</p>
          <button class="primary" id="scan-faces" type="button" disabled>Auto-blur faces</button>
          <label class="field">
            <span class="lbl">Detector</span>
            <select id="engine">
              <option value="mediapipe" selected>MediaPipe · fast</option>
              <option value="retinaface">RetinaFace · detailed</option>
            </select>
          </label>
          <label class="check" id="small-row" hidden><input id="small-faces" type="checkbox" checked /> Small faces</label>
          <p class="note" id="small-note" hidden>Extra overlapping crops. Slower, and it catches distant faces.</p>
          <label class="field">
            <span class="lbl slider-label"><span>Edge padding</span><span class="val" id="pad-val">18%</span></span>
            <input id="pad" type="range" min="0" max="100" step="1" value="18" />
          </label>
          <label class="field">
            <span class="lbl slider-label"><span>Confidence</span><span class="val" id="conf-val">50%</span></span>
            <input id="confidence" type="range" min="20" max="90" step="5" value="50" />
          </label>
          <div class="percent-grid">
            <label class="field">
              <span class="lbl">Sampling</span>
              <select id="face-rate">
                <option value="3">3 fps · fast</option>
                <option value="6" selected>6 fps · balanced</option>
                <option value="10">10 fps · smooth</option>
              </select>
            </label>
            <label class="field">
              <span class="lbl">Max faces</span>
              <select id="max-faces">
                <option value="1">1</option>
                <option value="2" selected>2</option>
                <option value="3">3</option>
                <option value="4">4</option>
              </select>
            </label>
          </div>
          <button class="primary" id="scan-text" type="button" disabled>Auto-blur text</button>
          <label class="field">
            <span class="lbl slider-label"><span>Text confidence</span><span class="val" id="text-conf-val">55%</span></span>
            <input id="text-confidence" type="range" min="30" max="90" step="5" value="55" />
          </label>
          <label class="field">
            <span class="lbl">Text sampling</span>
            <select id="text-rate">
              <option value="0.5">0.5 fps · fast</option>
              <option value="1" selected>1 fps · balanced</option>
              <option value="2">2 fps · thorough</option>
            </select>
          </label>
          <p class="note">Text uses Tesseract, in this tab. Area tracking follows a box you draw.</p>
          <div class="check-row">
            <button class="ghost" id="clear-faces" type="button">Clear faces</button>
            <button class="ghost" id="clear-text" type="button">Clear text</button>
          </div>
        </details>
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
          <button class="ghost" id="track" type="button" hidden>Track selected area</button>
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
  const video = qs<HTMLVideoElement>(host, "#source");
  const transport = qs<HTMLElement>(host, "#transport");
  const play = qs<HTMLButtonElement>(host, "#play");
  const time = qs<HTMLInputElement>(host, "#time");
  const clock = qs<HTMLElement>(host, "#clock");
  const meta = qs<HTMLElement>(host, "#meta");
  const scanFacesBtn = qs<HTMLButtonElement>(host, "#scan-faces");
  const scanTextBtn = qs<HTMLButtonElement>(host, "#scan-text");
  const engine = qs<HTMLSelectElement>(host, "#engine");
  const smallRow = qs<HTMLElement>(host, "#small-row");
  const smallNote = qs<HTMLElement>(host, "#small-note");
  const trackBtn = qs<HTMLButtonElement>(host, "#track");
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

  let file: File | null = null;
  let kind: "image" | "video" | null = null;
  let duration = 0;
  let clean: HTMLCanvasElement | null = null;
  let source: FrameSource | null = null;
  let videoUrl: string | null = null;
  const regions: MaskRegion[] = [];
  let selected: number | null = null;
  let draft: { x: number; y: number } | null = null;
  let pointer: { x: number; y: number } | null = null;
  let busy = false;
  let suppress = false;
  let generation = 0;
  let job: "face" | "text" | "track" | null = null;
  let playFrame = 0;

  try {
    const stored = localStorage.getItem("offline-tools:face-detector");
    if (stored === "retinaface" || stored === "mediapipe") engine.value = stored;
  } catch {
    /* private browsing can block storage */
  }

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
    qs<HTMLElement>(host, "#conf-val").textContent = `${qs<HTMLInputElement>(host, "#confidence").value}%`;
    qs<HTMLElement>(host, "#text-conf-val").textContent = `${qs<HTMLInputElement>(host, "#text-confidence").value}%`;
  };

  const now = () => (kind === "video" ? video.currentTime || 0 : 0);

  const syncEngine = () => {
    const detailed = engine.value === "retinaface";
    smallRow.hidden = !detailed;
    smallNote.hidden = !detailed;
  };

  const release = () => {
    source?.dispose();
    source = null;
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    videoUrl = null;
    video.removeAttribute("src");
    video.load();
  };

  const rememberEngine = () => {
    syncEngine();
    try {
      localStorage.setItem("offline-tools:face-detector", engine.value);
    } catch {
      /* the in-memory choice still works */
    }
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
    if (!viewCtx || !kind) return;
    const crop = readCrop();
    const media: CanvasImageSource | null = kind === "video" ? (video.readyState >= 2 ? video : null) : clean;
    const srcW = kind === "video" ? video.videoWidth : clean?.width ?? 0;
    const srcH = kind === "video" ? video.videoHeight : clean?.height ?? 0;
    if (!media || !srcW || !srcH) return;
    const long = Math.max(srcW * crop.w, srcH * crop.h);
    const scale = long > 1600 ? 1600 / long : 1;
    const width = Math.max(2, Math.round(srcW * crop.w * scale));
    const height = Math.max(2, Math.round(srcH * crop.h * scale));
    if (view.width !== width) view.width = width;
    if (view.height !== height) view.height = height;
    const look = readLook();
    const drawn = [...regions];
    if (pointer && draft) {
      const extra = box(draft, pointer);
      if (extra) drawn.push({ ...extra, ...look, source: "manual" });
    }
    const timeAt = now();
    paintMasked(viewCtx, media, srcW, srcH, drawn, timeAt, crop, kind);
    viewCtx.save();
    viewCtx.strokeStyle = "#6e221b";
    viewCtx.lineWidth = Math.max(2, view.width / 400);
    for (const region of drawn) {
      const visible = intersectRects(regionRectAt(region, timeAt), crop);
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
      const at = regionRectAt(region, now());
      const timingText = kind === "video" ? ` · ${region.start.toFixed(1)}–${region.end.toFixed(1)}s` : "";
      const frames = region.keyframes && region.keyframes.length > 1 ? ` · ${region.keyframes.length} kf` : "";
      label.textContent = `${region.name ?? index + 1} · ${effectName} · ${Math.round(at.x * 100)}%, ${Math.round(at.y * 100)}%${frames}${timingText}`;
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
    run.disabled = busy || !file || regions.length === 0 || (kind === "video" && typeof VideoEncoder === "undefined");
    run.textContent = kind === "video" ? "Export MP4" : "Download PNG";
    const current = selected === null ? null : regions[selected];
    trackBtn.hidden = kind !== "video" || !current || current.source === "face" || current.source === "text";
  };

  const useCanvas = (bitmap: CanvasImageSource, width: number, height: number, note: string) => {
    clean = document.createElement("canvas");
    clean.width = width;
    clean.height = height;
    const ctx = clean.getContext("2d");
    if (!ctx) throw new Error("Could not prepare a canvas.");
    ctx.drawImage(bitmap, 0, 0, width, height);
    kind = "image";
    duration = 0;
    source = imageSource(clean);
    transport.hidden = true;
    view.hidden = false;
    drop.hidden = true;
    replace.hidden = false;
    scanFacesBtn.disabled = false;
    scanTextBtn.disabled = false;
    regions.splice(0, regions.length);
    selected = null;
    timing.hidden = true;
    audioFields.hidden = true;
    if (aspect.value !== "free") writeCrop(centeredCropNorm(width, height, Number(aspect.value)));
    meta.textContent = note;
    renderList();
    paint();
    setStatus(status, "idle", "Draw a region, or auto-blur faces and text.");
  };

  const take = async (next: File) => {
    generation += 1;
    job = null;
    release();
    file = next;
    setStatus(status, "busy", "Reading the file…");
    try {
      if (next.type.startsWith("image/")) {
        const bitmap = await createImageBitmap(next);
        useCanvas(bitmap, bitmap.width, bitmap.height, `${bitmap.width} × ${bitmap.height}`);
        bitmap.close();
        return;
      }
      if (next.type.startsWith("video/")) {
        videoUrl = URL.createObjectURL(next);
        video.src = videoUrl;
        await new Promise<void>((resolve, reject) => {
          const ok = () => {
            video.removeEventListener("loadeddata", ok);
            video.removeEventListener("error", bad);
            resolve();
          };
          const bad = () => {
            video.removeEventListener("loadeddata", ok);
            video.removeEventListener("error", bad);
            reject(new Error("Could not read that video."));
          };
          video.addEventListener("loadeddata", ok);
          video.addEventListener("error", bad);
        });
        duration = Number.isFinite(video.duration) ? video.duration : 0;
        kind = "video";
        clean = null;
        view.hidden = false;
        drop.hidden = true;
        replace.hidden = false;
        scanFacesBtn.disabled = false;
        scanTextBtn.disabled = false;
        regions.splice(0, regions.length);
        selected = null;
        timing.hidden = false;
        audioFields.hidden = false;
        transport.hidden = false;
        qs<HTMLInputElement>(host, "#out").value = duration.toFixed(2);
        time.max = String(Math.max(duration, 0.01));
        time.value = "0";
        if (aspect.value !== "free" && video.videoWidth) {
          writeCrop(centeredCropNorm(video.videoWidth, video.videoHeight, Number(aspect.value)));
        }
        meta.textContent = `${video.videoWidth} × ${video.videoHeight} · ${duration.toFixed(2)}s`;
        try {
          source = await openVideoSource(next);
        } catch (error) {
          source = null;
          setStatus(status, "error", error instanceof Error ? error.message : "This browser cannot scan that video.");
        }
        renderList();
        paint();
        if (source) {
          setStatus(
            status,
            typeof VideoEncoder === "undefined" ? "error" : "idle",
            typeof VideoEncoder === "undefined"
              ? "This browser can preview the clip, but it cannot encode a new video."
              : "Draw a region, or auto-blur faces and text.",
          );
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
  presentSelect(engine);
  presentSelect(qs<HTMLSelectElement>(host, "#face-rate"));
  presentSelect(qs<HTMLSelectElement>(host, "#max-faces"));
  presentSelect(qs<HTMLSelectElement>(host, "#text-rate"));
  presentSelect(qs<HTMLSelectElement>(host, "#vquality"));
  syncEngine();
  engine.addEventListener("change", rememberEngine);

  const localPoint = (event: PointerEvent) => {
    const rect = view.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const crop = readCrop();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    return { x: crop.x + x * crop.w, y: crop.y + y * crop.h };
  };

  view.addEventListener("pointerdown", (event) => {
    if (stage.dataset.pan === "true") return;
    if (kind === "video" ? video.readyState < 2 : !clean) return;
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
    if (region && regions.length < REGION_LIMIT) {
      regions.push({ ...region, ...readLook(), source: "manual" });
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
    if (regions.length >= REGION_LIMIT) {
      setStatus(status, "error", "Eighty regions is the limit.");
      return;
    }
    regions.push({ ...region, ...readLook(), source: "manual" });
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
  for (const id of ["#strength", "#in", "#out", "#pad", "#volume", "#fade-in", "#fade-out", "#confidence", "#text-confidence"]) {
    qs<HTMLInputElement>(host, id).addEventListener("input", () => {
      syncStrengthLabel();
      if (id === "#strength" || id === "#in" || id === "#out") applyLook();
      if (id === "#pad") paint();
    });
  }
  aspect.addEventListener("change", () => {
    const width = kind === "video" ? video.videoWidth : clean?.width ?? 0;
    const height = kind === "video" ? video.videoHeight : clean?.height ?? 0;
    if (!width || !height || aspect.value === "free") {
      paint();
      return;
    }
    writeCrop(centeredCropNorm(width, height, Number(aspect.value)));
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

  const faceSettings = (): FaceScanSettings => ({
    engine: engine.value === "retinaface" ? "retinaface" : "mediapipe",
    sampleRate: Number(qs<HTMLSelectElement>(host, "#face-rate").value) || 6,
    minConfidence: num("#confidence") / 100,
    padding: num("#pad") / 100,
    maxFaces: Number(qs<HTMLSelectElement>(host, "#max-faces").value) || 2,
    smallFaces: qs<HTMLInputElement>(host, "#small-faces").checked,
  });

  const textSettings = (): TextScanSettings => ({
    sampleRate: Number(qs<HTMLSelectElement>(host, "#text-rate").value) || 1,
    minConfidence: num("#text-confidence"),
  });

  const adopt = (found: BlurRegion[], origin: MaskSource) => {
    const kept = regions.filter((region) => region.source !== origin);
    const room = Math.max(0, REGION_LIMIT - kept.length);
    const added = found.slice(0, room).map((region): MaskRegion => {
      const rect = region.keyframes[0]?.rect ?? { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
      return {
        ...rect,
        effect: region.effect,
        shape: region.shape,
        strength: region.strength,
        start: kind === "video" ? region.start : 0,
        end: kind === "video" ? region.end : 1,
        keyframes: region.keyframes,
        source: origin,
        name: region.name,
      };
    });
    regions.splice(0, regions.length, ...[...kept, ...added].sort((a, b) => a.start - b.start));
    selected = added[0] ? regions.indexOf(added[0]) : null;
  };

  const finishJob = () => {
    job = null;
    busy = false;
    scanFacesBtn.textContent = "Auto-blur faces";
    scanTextBtn.textContent = "Auto-blur text";
    trackBtn.textContent = "Track selected area";
    setProgress(progress, null);
    renderList();
  };

  const ensureSource = async (): Promise<FrameSource> => {
    if (source) return source;
    if (kind === "image" && clean) {
      source = imageSource(clean);
      return source;
    }
    if (kind === "video" && file) {
      source = await openVideoSource(file);
      return source;
    }
    throw new Error("Open a file first.");
  };

  const runScan = async (which: "face" | "text") => {
    if (!file || !kind) return;
    if (job === which) {
      generation += 1;
      finishJob();
      setStatus(status, "idle", "Cancelled.");
      return;
    }
    if (busy) return;
    const token = ++generation;
    job = which;
    busy = true;
    renderList();
    const button = which === "face" ? scanFacesBtn : scanTextBtn;
    button.textContent = "Cancel";
    setProgress(progress, 2);
    try {
      const frames = await ensureSource();
      const start = 0;
      const end = kind === "image" ? 1 : Math.max(duration, 0.2);
      if (which === "face") {
        const { scanFaces } = await import("../lib/scan-faces");
        const settings = faceSettings();
        if (kind === "image") settings.sampleRate = Math.min(settings.sampleRate, 2);
        const result = await scanFaces(
          frames,
          start,
          end,
          settings,
          (update) => {
            if (token !== generation) return;
            setStatus(status, "busy", update.message);
            setProgress(progress, update.progress * 100);
          },
          () => token !== generation,
        );
        if (token !== generation) return;
        adopt(result.regions, "face");
        setStatus(
          status,
          result.regions.length ? "ok" : "idle",
          result.regions.length
            ? `${result.regions.length} face track${result.regions.length === 1 ? "" : "s"} added.`
            : "No faces found in this range.",
        );
      } else {
        const { scanText } = await import("../lib/scan-text");
        const settings = textSettings();
        if (kind === "image") settings.sampleRate = Math.max(settings.sampleRate, 2);
        const result = await scanText(
          frames,
          start,
          end,
          settings,
          (update) => {
            if (token !== generation) return;
            setStatus(status, "busy", update.message);
            setProgress(progress, update.progress * 100);
          },
          () => token !== generation,
        );
        if (token !== generation) return;
        adopt(result.regions, "text");
        setStatus(
          status,
          result.regions.length ? "ok" : "idle",
          result.regions.length
            ? `${result.regions.length} text region${result.regions.length === 1 ? "" : "s"} added.`
            : "No readable text found.",
        );
      }
      paint();
    } catch (error) {
      if (token !== generation || (error instanceof Error && error.message === "cancelled")) return;
      setStatus(status, "error", error instanceof Error ? error.message : "Scan failed.");
    } finally {
      if (token === generation) finishJob();
    }
  };

  const runTrack = async () => {
    if (job === "track") {
      generation += 1;
      finishJob();
      setStatus(status, "idle", "Cancelled.");
      return;
    }
    if (busy || kind !== "video" || selected === null) return;
    const region = regions[selected];
    if (!region || region.source === "face" || region.source === "text") return;
    if (region.end - region.start < 0.2) {
      setStatus(status, "error", "That region is too short to track. Extend its out point first.");
      return;
    }
    const token = ++generation;
    job = "track";
    busy = true;
    renderList();
    trackBtn.textContent = "Cancel";
    setProgress(progress, 2);
    try {
      const frames = await ensureSource();
      const result = await trackArea(
        frames,
        regionRectAt(region, region.start),
        region.start,
        region.end,
        (value, message) => {
          if (token !== generation) return;
          setStatus(status, "busy", message);
          setProgress(progress, value * 100);
        },
        () => token !== generation,
      );
      if (token !== generation) return;
      region.keyframes = result.keyframes;
      region.name = "Tracked area";
      const at = regionRectAt(region, now());
      region.x = at.x;
      region.y = at.y;
      region.w = at.w;
      region.h = at.h;
      paint();
      setStatus(status, "ok", result.lost ? "Tracked, but the subject was lost near the end." : "Area tracked.");
    } catch (error) {
      if (token !== generation || (error instanceof Error && error.message === "cancelled")) return;
      setStatus(status, "error", error instanceof Error ? error.message : "Tracking failed.");
    } finally {
      if (token === generation) finishJob();
    }
  };

  scanFacesBtn.addEventListener("click", () => void runScan("face"));
  scanTextBtn.addEventListener("click", () => void runScan("text"));
  trackBtn.addEventListener("click", () => void runTrack());
  qs<HTMLButtonElement>(host, "#clear-faces").addEventListener("click", () => {
    for (let index = regions.length - 1; index >= 0; index -= 1) {
      if (regions[index]?.source === "face") regions.splice(index, 1);
    }
    selected = null;
    renderList();
    paint();
  });
  qs<HTMLButtonElement>(host, "#clear-text").addEventListener("click", () => {
    for (let index = regions.length - 1; index >= 0; index -= 1) {
      if (regions[index]?.source === "text") regions.splice(index, 1);
    }
    selected = null;
    renderList();
    paint();
  });

  const syncClock = () => {
    const value = kind === "video" ? video.currentTime || 0 : 0;
    clock.textContent = `${value.toFixed(2)}s`;
    if (document.activeElement !== time) time.value = String(value);
  };
  const tick = () => {
    syncClock();
    paint();
    if (!video.paused && !video.ended) playFrame = requestAnimationFrame(tick);
  };
  video.addEventListener("play", () => {
    play.textContent = "Pause";
    cancelAnimationFrame(playFrame);
    playFrame = requestAnimationFrame(tick);
  });
  video.addEventListener("pause", () => {
    play.textContent = "Play";
    cancelAnimationFrame(playFrame);
    syncClock();
    paint();
  });
  play.addEventListener("click", () => {
    if (kind !== "video") return;
    if (video.paused) {
      if (video.currentTime > duration - 0.05) video.currentTime = 0;
      void video.play();
    } else {
      video.pause();
    }
  });
  time.addEventListener("input", () => {
    video.currentTime = Number(time.value);
    syncClock();
    paint();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!file || !regions.length || busy || !kind) return;
    const current = file;
    const currentKind = kind;
    if (currentKind === "image" && !clean) return;
    const snapshot = regions.map((region) => ({ ...region }));
    const crop = readCrop();
    busy = true;
    run.disabled = true;
    if (currentKind === "image" && clean) {
      const still = clean;
      const copy = document.createElement("canvas");
      copy.width = Math.max(2, Math.round(still.width * crop.w));
      copy.height = Math.max(2, Math.round(still.height * crop.h));
      const ctx = copy.getContext("2d");
      if (!ctx) {
        setStatus(status, "error", "Could not prepare the export.");
        busy = false;
        run.disabled = false;
        return;
      }
      paintMasked(ctx, still, still.width, still.height, snapshot, 0, crop, "image");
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
