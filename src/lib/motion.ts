import type { Rect } from "./scan-types";

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function uid(prefix: string): string {
  const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  return `${prefix}-${id}`;
}

export function smoothstep(value: number): number {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}

type Keyed = {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  keyframes?: { t: number; rect: Rect }[];
};

/** Rectangle at `time`. Static regions use their own box. Tracks ease between keyframes. */
export function regionRectAt(region: Keyed, time: number): Rect {
  const frames = region.keyframes ?? [];
  if (frames.length === 0) {
    return {
      x: region.x ?? 0.25,
      y: region.y ?? 0.25,
      w: region.w ?? 0.5,
      h: region.h ?? 0.5,
    };
  }
  const first = frames[0];
  const last = frames[frames.length - 1];
  if (!first || !last || frames.length === 1 || time <= first.t) return first.rect;
  if (time >= last.t) return last.rect;

  let index = 0;
  while (index < frames.length - 1 && (frames[index + 1]?.t ?? 0) <= time) index += 1;
  const a = frames[index];
  const b = frames[index + 1] ?? a;
  if (!a || !b) return first.rect;
  const span = b.t - a.t;
  const t = span <= 0 ? 0 : smoothstep((time - a.t) / span);
  return {
    x: a.rect.x + (b.rect.x - a.rect.x) * t,
    y: a.rect.y + (b.rect.y - a.rect.y) * t,
    w: a.rect.w + (b.rect.w - a.rect.w) * t,
    h: a.rect.h + (b.rect.h - a.rect.h) * t,
  };
}
