import { intersectRects, regionActive, strengthPx, toOutputRect } from "./geometry";
import { regionRectAt } from "./motion";
import type { NormRect } from "./regions";

export type MaskEffect = "blur" | "pixelate";
export type MaskShape = "rect" | "ellipse";
export type MaskSource = "manual" | "face" | "text";

export type MaskRegion = NormRect & {
  effect: MaskEffect;
  shape: MaskShape;
  strength: number;
  start: number;
  end: number;
  keyframes?: { t: number; rect: NormRect }[];
  source?: MaskSource;
  name?: string;
};

type DrawCtx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function roundedRect(ctx: DrawCtx, x: number, y: number, w: number, h: number, radius: number) {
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

function clipShape(ctx: DrawCtx, shape: MaskShape, x: number, y: number, w: number, h: number) {
  if (shape === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    return;
  }
  roundedRect(ctx, x, y, w, h, Math.min(w, h) * 0.14);
}

function drawRegion(ctx: DrawCtx, source: CanvasImageSource, width: number, height: number, region: MaskRegion, rect: NormRect) {
  const x = Math.round(rect.x * width);
  const y = Math.round(rect.y * height);
  const w = Math.max(2, Math.round(rect.w * width));
  const h = Math.max(2, Math.round(rect.h * height));
  const radius = strengthPx(region.strength, height);
  ctx.save();
  clipShape(ctx, region.shape, x, y, w, h);
  ctx.clip();
  if (region.effect === "blur") {
    const pad = Math.ceil(radius * 2.5);
    const sx = Math.max(0, Math.min(width, x - pad));
    const sy = Math.max(0, Math.min(height, y - pad));
    const ex = Math.max(0, Math.min(width, x + w + pad));
    const ey = Math.max(0, Math.min(height, y + h + pad));
    ctx.filter = `blur(${radius.toFixed(2)}px)`;
    ctx.drawImage(source, sx, sy, Math.max(1, ex - sx), Math.max(1, ey - sy), sx, sy, Math.max(1, ex - sx), Math.max(1, ey - sy));
    ctx.filter = "none";
  } else {
    const block = Math.max(2, radius * 0.6);
    const sw = Math.max(1, Math.round(w / block));
    const sh = Math.max(1, Math.round(h / block));
    const scratch = new OffscreenCanvas(sw, sh);
    const scratchCtx = scratch.getContext("2d");
    if (!scratchCtx) {
      ctx.restore();
      return;
    }
    scratchCtx.imageSmoothingEnabled = true;
    scratchCtx.drawImage(source, x, y, w, h, 0, 0, sw, sh);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(scratch, 0, 0, sw, sh, x, y, w, h);
    ctx.imageSmoothingEnabled = true;
  }
  ctx.restore();
}

/** Draw the cropped frame and every region active at `time`. */
export function paintMasked(
  ctx: DrawCtx,
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  regions: readonly MaskRegion[],
  time: number,
  crop: NormRect,
  kind: "image" | "video",
) {
  const width = ctx.canvas.width;
  const height = ctx.canvas.height;
  ctx.filter = "none";
  ctx.imageSmoothingEnabled = true;
  ctx.clearRect(0, 0, width, height);
  const cropX = Math.max(0, Math.min(1, crop.x)) * sourceWidth;
  const cropY = Math.max(0, Math.min(1, crop.y)) * sourceHeight;
  const cropW = Math.max(1, Math.min(crop.w, 1) * sourceWidth);
  const cropH = Math.max(1, Math.min(crop.h, 1) * sourceHeight);
  ctx.drawImage(source, cropX, cropY, cropW, cropH, 0, 0, width, height);
  const frame = ctx.canvas as CanvasImageSource;
  for (const region of regions) {
    if (kind === "video" && !regionActive(region.start, region.end, time)) continue;
    const visible = intersectRects(regionRectAt(region, time), crop);
    if (!visible) continue;
    drawRegion(ctx, frame, width, height, region, toOutputRect(visible, crop));
  }
}
