import {
  anchorOrigin,
  isFullCrop,
  isRightAngle,
  limitLongEdge,
  outputSize,
  placedRect,
  rotatedSize,
  type Anchor,
  type FitMode,
  type ScaleMode,
} from "./geometry";
import type { NormRect } from "./regions";
import { applyFilter, applyTone, isNeutralAdjust, type AdjustParams, type FilterPreset } from "./tone";

export type SmoothMode = "smooth" | "crisp" | "nearest";

export type WatermarkStyle = {
  text: string;
  fontFamily: string;
  fontWeight: number;
  italic: boolean;
  sizeRatio: number;
  color: string;
  opacity: number;
  anchor: Anchor;
  marginRatio: number;
  tile: boolean;
  background: string | null;
  paddingRatio: number;
};

export type StillOptions = {
  source: CanvasImageSource;
  sourceWidth: number;
  sourceHeight: number;
  angle: number;
  flipH: boolean;
  flipV: boolean;
  background: string;
  crop: NormRect;
  mode: ScaleMode;
  longest: number | null;
  percent: number;
  boxWidth: number;
  boxHeight: number;
  fit: FitMode;
  smooth: SmoothMode;
  adjust: AdjustParams;
  filter: FilterPreset;
  filterIntensity: number;
  watermark: WatermarkStyle | null;
  logo: CanvasImageSource | null;
  logoWidth: number;
  logoHeight: number;
  logoScale: number;
  logoOpacity: number;
  logoAnchor: Anchor;
  logoMargin: number;
  borderWidth: number;
  borderColor: string;
  borderOpacity: number;
  borderInset: boolean;
  maxEdge: number | null;
};

function canvasOf(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function contextOf(canvas: HTMLCanvasElement, read = false): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d", read ? { willReadFrequently: true } : undefined);
  if (!ctx) throw new Error("Could not prepare a canvas.");
  return ctx;
}

function setSmoothing(ctx: CanvasRenderingContext2D, smooth: SmoothMode) {
  if (smooth === "nearest") {
    ctx.imageSmoothingEnabled = false;
    return;
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = smooth === "crisp" ? "low" : "high";
}

function drawOriented(
  ctx: CanvasRenderingContext2D,
  options: StillOptions,
  destW: number,
  destH: number,
  cropX: number,
  cropY: number,
  cropW: number,
  cropH: number,
  orientedW: number,
  orientedH: number,
) {
  ctx.save();
  ctx.scale(destW / cropW, destH / cropH);
  ctx.translate(-cropX, -cropY);
  ctx.translate(orientedW / 2, orientedH / 2);
  ctx.rotate((options.angle * Math.PI) / 180);
  ctx.scale(options.flipH ? -1 : 1, options.flipV ? -1 : 1);
  ctx.drawImage(
    options.source,
    -options.sourceWidth / 2,
    -options.sourceHeight / 2,
    options.sourceWidth,
    options.sourceHeight,
  );
  ctx.restore();
}

function renderCropped(options: StillOptions, destW: number, destH: number, crop: {
  x: number;
  y: number;
  w: number;
  h: number;
}, oriented: { width: number; height: number }): HTMLCanvasElement {
  const canvas = canvasOf(destW, destH);
  const ctx = contextOf(canvas);
  if (!isRightAngle(options.angle)) {
    ctx.fillStyle = options.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  setSmoothing(ctx, options.smooth);
  drawOriented(ctx, options, canvas.width, canvas.height, crop.x, crop.y, crop.w, crop.h, oriented.width, oriented.height);
  return canvas;
}

function paintWatermark(ctx: CanvasRenderingContext2D, mark: WatermarkStyle) {
  const text = mark.text.trim();
  if (!text) return;
  const { width, height } = ctx.canvas;
  const fontSize = Math.max(8, mark.sizeRatio * Math.min(width, height));
  const style = mark.italic ? "italic" : "normal";
  ctx.save();
  ctx.font = `${style} ${mark.fontWeight} ${fontSize}px ${mark.fontFamily}`;
  ctx.textBaseline = "top";
  ctx.fillStyle = mark.color;
  ctx.globalAlpha = Math.max(0, Math.min(1, mark.opacity));
  const measured = ctx.measureText(text);
  const pad = mark.paddingRatio * fontSize;
  const boxW = measured.width + pad * 2;
  const boxH = fontSize * 1.2 + pad * 2;
  const drawPlate = (x: number, y: number) => {
    if (mark.background) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, mark.opacity));
      ctx.fillStyle = mark.background;
      ctx.fillRect(x, y, boxW, boxH);
      ctx.restore();
    }
    ctx.fillStyle = mark.color;
    ctx.fillText(text, x + pad, y + pad);
  };
  if (mark.tile) {
    const stepX = Math.max(boxW + 8, width * Math.max(mark.marginRatio, 0.02));
    const stepY = Math.max(boxH + 8, height * Math.max(mark.marginRatio, 0.08));
    for (let y = mark.marginRatio * height; y < height; y += stepY) {
      for (let x = mark.marginRatio * width; x < width; x += stepX) drawPlate(x, y);
    }
  } else {
    const origin = anchorOrigin(width, height, boxW, boxH, mark.anchor, mark.marginRatio);
    drawPlate(origin.x, origin.y);
  }
  ctx.restore();
}

function paintLogo(
  ctx: CanvasRenderingContext2D,
  logo: CanvasImageSource,
  logoWidth: number,
  logoHeight: number,
  scale: number,
  opacity: number,
  anchor: Anchor,
  margin: number,
) {
  if (logoWidth <= 0 || logoHeight <= 0 || scale <= 0) return;
  const { width, height } = ctx.canvas;
  const dw = width * scale;
  const dh = dw * (logoHeight / logoWidth);
  const origin = anchorOrigin(width, height, dw, dh, anchor, margin);
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
  ctx.drawImage(logo, origin.x, origin.y, dw, dh);
  ctx.restore();
}

function paintBorder(canvas: HTMLCanvasElement, widthRatio: number, color: string, opacity: number, inset: boolean): HTMLCanvasElement {
  if (widthRatio <= 0) return canvas;
  const pad = Math.max(1, Math.round(Math.min(canvas.width, canvas.height) * widthRatio));
  const alpha = Math.max(0, Math.min(1, opacity));
  if (!inset) {
    const framed = canvasOf(canvas.width + pad * 2, canvas.height + pad * 2);
    const ctx = contextOf(framed);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, framed.width, framed.height);
    ctx.globalAlpha = 1;
    ctx.drawImage(canvas, pad, pad);
    return framed;
  }
  const ctx = contextOf(canvas);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = pad;
  ctx.strokeRect(pad / 2, pad / 2, canvas.width - pad, canvas.height - pad);
  ctx.restore();
  return canvas;
}

function finish(canvas: HTMLCanvasElement, options: StillOptions): HTMLCanvasElement {
  const pixelFilter = options.filter !== "none" && options.filter !== "blur" && options.filterIntensity > 0;
  if (!isNeutralAdjust(options.adjust) || pixelFilter) {
    const ctx = contextOf(canvas, true);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    applyTone(image.data, options.adjust);
    if (pixelFilter) applyFilter(image.data, canvas.width, canvas.height, options.filter, options.filterIntensity);
    ctx.putImageData(image, 0, 0);
  }
  if (options.filter === "blur" && options.filterIntensity > 0) {
    const copy = canvasOf(canvas.width, canvas.height);
    const blurred = contextOf(copy);
    blurred.filter = `blur(${(options.filterIntensity * 12).toFixed(2)}px)`;
    blurred.drawImage(canvas, 0, 0);
    const ctx = contextOf(canvas);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, options.filterIntensity));
    ctx.drawImage(copy, 0, 0);
    ctx.restore();
  }
  const ctx = contextOf(canvas);
  if (options.watermark) paintWatermark(ctx, options.watermark);
  if (options.logo) {
    paintLogo(
      ctx,
      options.logo,
      options.logoWidth,
      options.logoHeight,
      options.logoScale,
      options.logoOpacity,
      options.logoAnchor,
      options.logoMargin,
    );
  }
  return paintBorder(canvas, options.borderWidth, options.borderColor, options.borderOpacity, options.borderInset);
}

export function stillOutputSize(options: StillOptions): { width: number; height: number } {
  const oriented = rotatedSize(options.sourceWidth, options.sourceHeight, options.angle);
  const cropW = Math.max(1, options.crop.w * oriented.width);
  const cropH = Math.max(1, options.crop.h * oriented.height);
  let dest = outputSize(cropW, cropH, options.mode, options.longest, options.percent, options.boxWidth, options.boxHeight);
  dest = limitLongEdge(dest, options.maxEdge);
  if (options.borderWidth > 0 && !options.borderInset) {
    const pad = Math.max(1, Math.round(Math.min(dest.width, dest.height) * options.borderWidth));
    return { width: dest.width + pad * 2, height: dest.height + pad * 2 };
  }
  return dest;
}

export function renderStill(options: StillOptions): HTMLCanvasElement {
  const oriented = rotatedSize(options.sourceWidth, options.sourceHeight, options.angle);
  const crop = {
    x: options.crop.x * oriented.width,
    y: options.crop.y * oriented.height,
    w: Math.max(1, options.crop.w * oriented.width),
    h: Math.max(1, options.crop.h * oriented.height),
  };
  let dest = outputSize(
    crop.w,
    crop.h,
    options.mode,
    options.longest,
    options.percent,
    options.boxWidth,
    options.boxHeight,
  );
  dest = limitLongEdge(dest, options.maxEdge);

  const quarter = ((options.angle % 360) + 360) % 360;
  const plain = quarter < 0.001 && !options.flipH && !options.flipV && isFullCrop(options.crop);
  if (plain && options.mode !== "box") {
    const canvas = canvasOf(dest.width, dest.height);
    const ctx = contextOf(canvas);
    setSmoothing(ctx, options.smooth);
    ctx.drawImage(options.source, 0, 0, canvas.width, canvas.height);
    return finish(canvas, options);
  }

  if (options.mode !== "box") {
    return finish(renderCropped(options, dest.width, dest.height, crop, oriented), options);
  }

  const mid = limitLongEdge({ width: Math.round(crop.w), height: Math.round(crop.h) }, Math.max(dest.width, dest.height));
  const cropped = renderCropped(options, mid.width, mid.height, crop, oriented);
  const canvas = canvasOf(dest.width, dest.height);
  const ctx = contextOf(canvas);
  ctx.fillStyle = options.background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const place = placedRect(cropped.width, cropped.height, canvas.width, canvas.height, options.fit);
  setSmoothing(ctx, options.smooth);
  ctx.drawImage(cropped, place.sx, place.sy, place.sw, place.sh, place.dx, place.dy, place.dw, place.dh);
  return finish(canvas, options);
}
