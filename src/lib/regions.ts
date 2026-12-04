export type NormRect = {
  x: number;
  y: number;
  w: number;
  h: number;
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/** Axis-aligned rectangle from two corners, in 0–1 image space. */
export function normalizeRect(x0: number, y0: number, x1: number, y1: number): NormRect | null {
  const left = clamp01(Math.min(x0, x1));
  const top = clamp01(Math.min(y0, y1));
  const right = clamp01(Math.max(x0, x1));
  const bottom = clamp01(Math.max(y0, y1));
  const w = right - left;
  const h = bottom - top;
  if (w < 0.01 || h < 0.01) return null;
  return { x: round4(left), y: round4(top), w: round4(w), h: round4(h) };
}

export function rectFromPercent(x: number, y: number, w: number, h: number): NormRect | null {
  return normalizeRect(x / 100, y / 100, (x + w) / 100, (y + h) / 100);
}
