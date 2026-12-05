import type { NormRect } from "./regions";

export type FitMode = "contain" | "cover" | "stretch";
export type ScaleMode = "edge" | "percent" | "box";
export type Anchor =
  | "top-left"
  | "top-center"
  | "top-right"
  | "center-left"
  | "center"
  | "center-right"
  | "bottom-left"
  | "bottom-center"
  | "bottom-right";

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** Largest centered crop with a pixel aspect ratio (width / height). Null keeps the full frame. */
export function centeredCropNorm(srcW: number, srcH: number, aspect: number | null): NormRect {
  if (!aspect || aspect <= 0 || srcW <= 0 || srcH <= 0) return { x: 0, y: 0, w: 1, h: 1 };
  const sourceAspect = srcW / srcH;
  if (aspect >= sourceAspect) {
    const h = sourceAspect / aspect;
    return { x: 0, y: (1 - h) / 2, w: 1, h };
  }
  const w = aspect / sourceAspect;
  return { x: (1 - w) / 2, y: 0, w, h: 1 };
}

export function clampCrop(crop: NormRect, min = 0.01): NormRect {
  const w = clamp(crop.w, min, 1);
  const h = clamp(crop.h, min, 1);
  return {
    x: clamp(crop.x, 0, 1 - w),
    y: clamp(crop.y, 0, 1 - h),
    w,
    h,
  };
}

export function isFullCrop(crop: NormRect): boolean {
  return crop.x <= 1e-4 && crop.y <= 1e-4 && crop.w >= 0.9999 && crop.h >= 0.9999;
}

export function intersectRects(a: NormRect, b: NormRect): NormRect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.w, b.x + b.w);
  const bottom = Math.min(a.y + a.h, b.y + b.h);
  if (right <= x || bottom <= y) return null;
  return { x, y, w: right - x, h: bottom - y };
}

/** Source-frame normalized coordinates to cropped-output normalized coordinates. */
export function toOutputRect(rect: NormRect, crop: NormRect): NormRect {
  return {
    x: (rect.x - crop.x) / crop.w,
    y: (rect.y - crop.y) / crop.h,
    w: rect.w / crop.w,
    h: rect.h / crop.h,
  };
}

export function rotatedSize(width: number, height: number, degrees: number): { width: number; height: number } {
  const rad = (degrees * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  return {
    width: Math.max(1, Math.round(width * c + height * s)),
    height: Math.max(1, Math.round(width * s + height * c)),
  };
}

export function isRightAngle(degrees: number): boolean {
  const turned = Math.abs(degrees % 90);
  return turned < 0.001 || Math.abs(turned - 90) < 0.001;
}

/** Downscale so the long edge is at most `longest`. Does not enlarge. */
export function scaledSize(
  srcW: number,
  srcH: number,
  longest: number | null,
  percent: number,
): { width: number; height: number } {
  const ratio = Number.isFinite(percent) && percent > 0 ? percent / 100 : 1;
  let width = srcW * ratio;
  let height = srcH * ratio;
  if (longest && longest > 0) {
    const edge = Math.max(width, height);
    if (edge > longest) {
      const scale = longest / edge;
      width *= scale;
      height *= scale;
    }
  }
  return {
    width: Math.max(1, Math.round(width)),
    height: Math.max(1, Math.round(height)),
  };
}

export function outputSize(
  croppedW: number,
  croppedH: number,
  mode: ScaleMode,
  longest: number | null,
  percent: number,
  boxWidth: number,
  boxHeight: number,
): { width: number; height: number } {
  if (mode === "box") {
    return {
      width: Math.max(1, Math.min(20_000, Math.round(boxWidth) || 1)),
      height: Math.max(1, Math.min(20_000, Math.round(boxHeight) || 1)),
    };
  }
  if (mode === "percent") return scaledSize(croppedW, croppedH, null, percent);
  return scaledSize(croppedW, croppedH, longest, 100);
}

export function limitLongEdge(
  size: { width: number; height: number },
  longest: number | null,
): { width: number; height: number } {
  return scaledSize(size.width, size.height, longest, 100);
}

export type Placement = {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
};

/** Map a source rectangle into a fixed box. */
export function placedRect(srcW: number, srcH: number, boxW: number, boxH: number, fit: FitMode): Placement {
  if (fit === "stretch" || srcW <= 0 || srcH <= 0 || boxW <= 0 || boxH <= 0) {
    return { sx: 0, sy: 0, sw: srcW, sh: srcH, dx: 0, dy: 0, dw: boxW, dh: boxH };
  }
  const scale = fit === "cover" ? Math.max(boxW / srcW, boxH / srcH) : Math.min(boxW / srcW, boxH / srcH);
  if (fit === "contain") {
    const dw = srcW * scale;
    const dh = srcH * scale;
    return { sx: 0, sy: 0, sw: srcW, sh: srcH, dx: (boxW - dw) / 2, dy: (boxH - dh) / 2, dw, dh };
  }
  const sw = boxW / scale;
  const sh = boxH / scale;
  return { sx: (srcW - sw) / 2, sy: (srcH - sh) / 2, sw, sh, dx: 0, dy: 0, dw: boxW, dh: boxH };
}

export function anchorOrigin(
  frameW: number,
  frameH: number,
  boxW: number,
  boxH: number,
  anchor: Anchor,
  marginRatio: number,
): { x: number; y: number } {
  const marginX = frameW * marginRatio;
  const marginY = frameH * marginRatio;
  const x = anchor.endsWith("left")
    ? marginX
    : anchor.endsWith("right")
      ? frameW - marginX - boxW
      : (frameW - boxW) / 2;
  const y = anchor.startsWith("top")
    ? marginY
    : anchor.startsWith("bottom")
      ? frameH - marginY - boxH
      : (frameH - boxH) / 2;
  return { x, y };
}

/** Blur radius in pixels. `strength` is defined at a 720-pixel frame height. */
export function strengthPx(strength: number, height: number): number {
  return Math.max(1, strength * (height / 720));
}

export function evenSize(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}

export function regionActive(start: number, end: number, time: number): boolean {
  return time >= start - 1e-4 && time <= end + 1e-4;
}
