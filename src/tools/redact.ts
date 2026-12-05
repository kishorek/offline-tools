import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  CanvasSink,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
} from "mediabunny";
import { stemName } from "../lib/format";
import { normalizeRect, rectFromPercent, type NormRect } from "../lib/regions";
import { bindDrop, bindFileInput, downloadBlob, qs, setProgress, setStatus } from "../ui";

type FaceBox = { boundingBox: DOMRectReadOnly };
type FaceDetectorLike = { detect: (source: CanvasImageSource) => Promise<FaceBox[]> };

function faceDetector(): FaceDetectorLike | null {
  const ctor = (window as unknown as {
    FaceDetector?: new (options?: { fastMode?: boolean; maxDetectedFaces?: number }) => FaceDetectorLike;
  }).FaceDetector;
  if (!ctor) return null;
  try {
    return new ctor({ fastMode: true, maxDetectedFaces: 12 });
  } catch {
    return null;
  }
}

function blurRegions(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, regions: NormRect[]) {
  const { width, height } = ctx.canvas;
  for (const region of regions) {
    const x = Math.round(region.x * width);
    const y = Math.round(region.y * height);
    const w = Math.max(1, Math.round(region.w * width));
    const h = Math.max(1, Math.round(region.h * height));
    const patch = new OffscreenCanvas(w, h);
    const patchCtx = patch.getContext("2d");
    if (!patchCtx) continue;
    const pad = Math.max(8, Math.round(Math.min(w, h) * 0.2));
    patchCtx.filter = `blur(${Math.max(10, Math.round(Math.min(w, h) * 0.18))}px)`;
    patchCtx.drawImage(ctx.canvas, x - pad, y - pad, w + pad * 2, h + pad * 2, -pad, -pad, w + pad * 2, h + pad * 2);
    ctx.drawImage(patch, x, y);
  }
}

export function mountRedact(host: HTMLElement) {
  const detector = faceDetector();
  host.innerHTML = `
    <div class="bench">
      <div>
        <div class="stage" id="stage">
          <div class="drop" id="drop">
            <p>Drop a still or a video. Drag a rectangle over anything that should be blurred.</p>
            <button class="ghost" type="button" id="pick">Choose file</button>
          </div>
          <canvas id="view" class="draw" hidden></canvas>
        </div>
        <p class="meta" id="meta"></p>
      </div>
      <form class="controls" id="form">
        <p class="note" id="face-note"></p>
        <div class="actions">
          <button class="ghost" id="faces" type="button" hidden>Find faces</button>
        </div>
        <fieldset class="props">
          <legend>Region, percent</legend>
          <div class="percent-grid">
            <label class="field"><span class="lbl">X</span><input id="rx" type="number" min="0" max="100" value="10" /></label>
            <label class="field"><span class="lbl">Y</span><input id="ry" type="number" min="0" max="100" value="10" /></label>
            <label class="field"><span class="lbl">Width</span><input id="rw" type="number" min="1" max="100" value="20" /></label>
            <label class="field"><span class="lbl">Height</span><input id="rh" type="number" min="1" max="100" value="20" /></label>
          </div>
          <button class="ghost" id="add" type="button">Add rectangle</button>
        </fieldset>
        <ul class="rect-list" id="rects"></ul>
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
  const faces = qs<HTMLButtonElement>(host, "#faces");
  const add = qs<HTMLButtonElement>(host, "#add");
  const list = qs<HTMLUListElement>(host, "#rects");
  const run = qs<HTMLButtonElement>(host, "#run");
  const replace = qs<HTMLButtonElement>(host, "#replace");
  const status = qs<HTMLElement>(host, "#status");
  const progress = qs<HTMLElement>(host, "#progress");
  const fileInput = qs<HTMLInputElement>(host, "#file");
  const form = qs<HTMLFormElement>(host, "#form");
  const viewCtx = view.getContext("2d");
  if (!viewCtx) throw new Error("Could not prepare a canvas.");

  faceNote.textContent = detector
    ? "Find faces uses this browser's built-in detector on the current frame."
    : "This browser has no built-in face detector. Draw rectangles, or type them as percentages.";
  faces.hidden = !detector;

  let file: File | null = null;
  let kind: "image" | "video" | null = null;
  let clean: HTMLCanvasElement | null = null;
  const regions: NormRect[] = [];
  let draft: { x: number; y: number } | null = null;
  let pointer: { x: number; y: number } | null = null;
  let busy = false;

  const paint = () => {
    if (!clean || !viewCtx) return;
    viewCtx.clearRect(0, 0, view.width, view.height);
    viewCtx.drawImage(clean, 0, 0);
    viewCtx.strokeStyle = "#6e221b";
    viewCtx.lineWidth = Math.max(2, view.width / 400);
    const drawn = pointer && draft ? [...regions, box(draft, pointer)].filter((rect): rect is NormRect => !!rect) : regions;
    for (const region of drawn) {
      if (!region) continue;
      viewCtx.strokeRect(region.x * view.width, region.y * view.height, region.w * view.width, region.h * view.height);
    }
  };

  const renderList = () => {
    list.replaceChildren();
    regions.forEach((region, index) => {
      const item = document.createElement("li");
      const label = document.createElement("span");
      label.textContent = `${index + 1}. ${Math.round(region.x * 100)}%, ${Math.round(region.y * 100)}% · ${Math.round(region.w * 100)} × ${Math.round(region.h * 100)}`;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "ghost";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", `Remove rectangle ${index + 1}`);
      remove.addEventListener("click", () => {
        regions.splice(index, 1);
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
    view.width = width;
    view.height = height;
    view.hidden = false;
    drop.hidden = true;
    replace.hidden = false;
    regions.splice(0, regions.length);
    kind = nextKind;
    meta.textContent = note;
    renderList();
    paint();
    setStatus(status, "idle", nextKind === "video" ? "Rectangles stay fixed for the whole clip." : "Draw or add at least one rectangle.");
  };

  const take = async (next: File) => {
    file = next;
    setStatus(status, "busy", "Reading the file…");
    try {
      if (next.type.startsWith("image/")) {
        const bitmap = await createImageBitmap(next);
        useCanvas(bitmap, bitmap.width, bitmap.height, "image", `${bitmap.width} × ${bitmap.height}`);
        bitmap.close();
        return;
      }
      if (next.type.startsWith("video/")) {
        const frame = await firstFrame(next);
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

  const localPoint = (event: PointerEvent) => {
    const rect = view.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: (event.clientX - rect.left) / rect.width,
      y: (event.clientY - rect.top) / rect.height,
    };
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
    const region = end ? normalizeRect(draft.x, draft.y, end.x, end.y) : null;
    draft = null;
    pointer = null;
    if (region && regions.length < 20) regions.push(region);
    renderList();
    paint();
  });

  add.addEventListener("click", () => {
    const region = rectFromPercent(
      Number(qs<HTMLInputElement>(host, "#rx").value),
      Number(qs<HTMLInputElement>(host, "#ry").value),
      Number(qs<HTMLInputElement>(host, "#rw").value),
      Number(qs<HTMLInputElement>(host, "#rh").value),
    );
    if (!region) {
      setStatus(status, "error", "That rectangle is too small or outside the frame.");
      return;
    }
    if (regions.length >= 20) {
      setStatus(status, "error", "Twenty rectangles is the limit.");
      return;
    }
    regions.push(region);
    renderList();
    paint();
    setStatus(status, "idle", "Rectangle added.");
  });

  faces.addEventListener("click", () => {
    if (!detector || !clean) return;
    setStatus(status, "busy", "Looking for faces…");
    void detector.detect(clean).then((found) => {
      regions.splice(0, regions.length);
      for (const face of found) {
        const region = normalizeRect(
          face.boundingBox.x / clean!.width,
          face.boundingBox.y / clean!.height,
          (face.boundingBox.x + face.boundingBox.width) / clean!.width,
          (face.boundingBox.y + face.boundingBox.height) / clean!.height,
        );
        if (region) regions.push(region);
      }
      renderList();
      paint();
      setStatus(status, found.length ? "ok" : "idle", found.length ? `Marked ${found.length} face${found.length === 1 ? "" : "s"}.` : "No faces found in this frame.");
    }).catch(() => {
      setStatus(status, "error", "Face finding failed in this browser.");
    });
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!file || !clean || !regions.length || busy) return;
    const current = file;
    const currentKind = kind;
    const snapshot = regions.map((region) => ({ ...region }));
    busy = true;
    run.disabled = true;
    if (currentKind === "image") {
      const copy = document.createElement("canvas");
      copy.width = clean.width;
      copy.height = clean.height;
      const ctx = copy.getContext("2d");
      if (!ctx) {
        setStatus(status, "error", "Could not prepare the export.");
        busy = false;
        run.disabled = false;
        return;
      }
      ctx.drawImage(clean, 0, 0);
      blurRegions(ctx, snapshot);
      copy.toBlob((blob) => {
        busy = false;
        run.disabled = false;
        if (!blob) {
          setStatus(status, "error", "Could not save the image.");
          return;
        }
        downloadBlob(blob, `${stemName(current.name)}-redacted.png`);
        setStatus(status, "ok", "Saved a PNG with the rectangles blurred.");
      }, "image/png");
      return;
    }
    setStatus(status, "busy", "Exporting the video…");
    setProgress(progress, 0);
    void exportBlurred(current, snapshot, (value) => setProgress(progress, value * 100))
      .then((blob) => {
        downloadBlob(blob, `${stemName(current.name)}-redacted.mp4`);
        setStatus(status, "ok", "Saved an MP4 with the rectangles blurred for the whole clip.");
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
}

function box(start: { x: number; y: number }, end: { x: number; y: number }): NormRect | null {
  return normalizeRect(start.x, start.y, end.x, end.y);
}

async function firstFrame(file: File): Promise<{ canvas: HTMLCanvasElement | OffscreenCanvas }> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("That file has no video track.");
    if (!(await track.canDecode())) throw new Error("This browser cannot decode that video.");
    const width = Math.min(960, await track.getDisplayWidth());
    const sink = new CanvasSink(track, { width });
    const rendered = await sink.getCanvas(await track.getFirstTimestamp());
    if (!rendered) throw new Error("Could not read a frame.");
    return { canvas: rendered.canvas };
  } finally {
    input.dispose();
  }
}

async function exportBlurred(file: File, regions: NormRect[], onProgress: (value: number) => void): Promise<Blob> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
  let ctx: OffscreenCanvasRenderingContext2D | null = null;
  try {
    const conversion = await Conversion.init({
      input,
      output,
      tracks: "primary",
      tags: {},
      video: {
        process: (sample) => {
          if (!ctx || ctx.canvas.width !== sample.displayWidth || ctx.canvas.height !== sample.displayHeight) {
            const canvas = new OffscreenCanvas(sample.displayWidth, sample.displayHeight);
            ctx = canvas.getContext("2d");
          }
          if (!ctx) return null;
          ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
          sample.draw(ctx, 0, 0);
          blurRegions(ctx, regions);
          return ctx.canvas;
        },
      },
    });
    if (!conversion.isValid) throw new Error("This browser cannot re-encode that video.");
    conversion.onProgress = onProgress;
    await conversion.execute();
    if (!target.buffer) throw new Error("Export produced an empty file.");
    return new Blob([target.buffer], { type: "video/mp4" });
  } finally {
    input.dispose();
  }
}
