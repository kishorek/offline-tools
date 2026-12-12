import { coverPlacement, getLayout, outputSizeForRatio, type LayoutTemplate } from "./layouts.ts";

export type CollagePhoto = { id: string; bitmap: ImageBitmap; name: string };

export type PlatePhoto = { photoId: string | null; zoom: number; panX: number; panY: number };

export type CollageText = {
  id: string;
  value: string;
  x: number;
  y: number;
  sizeRatio: number;
  fontFamily: string;
  fontWeight: number;
  color: string;
  background: string | null;
  paddingRatio: number;
  rotation: number;
};

export type CollageSticker = {
  id: string;
  kind: "emoji" | "shape";
  glyph: string;
  x: number;
  y: number;
  sizeRatio: number;
  rotation: number;
  color: string;
};

export type CollageSelection = { kind: "slot" | "text" | "sticker"; id: string };

export type CollageState = {
  layoutId: string;
  ratio: number;
  background: string;
  gap: number;
  margin: number;
  radius: number;
  borderWidth: number;
  borderColor: string;
  photos: CollagePhoto[];
  slots: PlatePhoto[];
  texts: CollageText[];
  stickers: CollageSticker[];
  selected: CollageSelection | null;
};

export type ItemBounds = {
  kind: "text" | "sticker";
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
};

export type SlotBounds = { index: number; x: number; y: number; w: number; h: number };

export type CollageRender = { canvas: HTMLCanvasElement; items: ItemBounds[]; slots: SlotBounds[] };

export function blankPlate(): PlatePhoto {
  return { photoId: null, zoom: 1, panX: 0, panY: 0 };
}

export function createCollageState(layoutId: string): CollageState {
  return {
    layoutId,
    ratio: 1,
    background: "#f4f0e7",
    gap: 0.012,
    margin: 0.02,
    radius: 0.01,
    borderWidth: 0.008,
    borderColor: "#ffffff",
    photos: [],
    slots: getLayout(layoutId).slots.map(() => blankPlate()),
    texts: [],
    stickers: [],
    selected: null,
  };
}

export function assignPhotos(state: CollageState, photoIds: string[]): void {
  let cursor = 0;
  for (let index = 0; index < state.slots.length && cursor < photoIds.length; index += 1) {
    if (!state.slots[index].photoId) {
      state.slots[index].photoId = photoIds[cursor];
      cursor += 1;
    }
  }
}

export function changeLayout(state: CollageState, layoutId: string): void {
  const previous = state.slots;
  const template = getLayout(layoutId);
  state.layoutId = layoutId;
  state.slots = template.slots.map((_, index) => previous[index] ?? blankPlate());
  if (state.selected?.kind === "slot" && Number(state.selected.id) >= state.slots.length) {
    state.selected = null;
  }
}

export function swapSlots(state: CollageState, a: number, b: number): void {
  if (a === b || !state.slots[a] || !state.slots[b]) return;
  const plate = state.slots[a];
  state.slots[a] = state.slots[b];
  state.slots[b] = plate;
}

export function unusedPhotos(state: CollageState): CollagePhoto[] {
  const used = new Set(state.slots.map((slot) => slot.photoId).filter((id): id is string => Boolean(id)));
  return state.photos.filter((photo) => !used.has(photo.id));
}

export function firstEmptySlot(state: CollageState): number | null {
  const index = state.slots.findIndex((slot) => slot.photoId === null);
  return index === -1 ? null : index;
}

export function pointInBounds(x: number, y: number, bounds: ItemBounds): boolean {
  const radians = (-bounds.rotation * Math.PI) / 180;
  const dx = x - bounds.x;
  const dy = y - bounds.y;
  const localX = dx * Math.cos(radians) - dy * Math.sin(radians);
  const localY = dx * Math.sin(radians) + dy * Math.cos(radians);
  return Math.abs(localX) <= bounds.w / 2 && Math.abs(localY) <= bounds.h / 2;
}

export function hitItem(x: number, y: number, items: ItemBounds[]): ItemBounds | null {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (pointInBounds(x, y, items[index])) return items[index];
  }
  return null;
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number) {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawShape(ctx: CanvasRenderingContext2D, shape: string, size: number) {
  const r = size / 2;
  ctx.beginPath();
  if (shape === "circle") {
    ctx.arc(0, 0, r, 0, Math.PI * 2);
  } else if (shape === "square") {
    ctx.rect(-r, -r, size, size);
  } else if (shape === "triangle") {
    ctx.moveTo(0, -r);
    ctx.lineTo(r, r);
    ctx.lineTo(-r, r);
    ctx.closePath();
  } else if (shape === "star") {
    for (let index = 0; index < 10; index += 1) {
      const radius = index % 2 === 0 ? r : r * 0.45;
      const angle = -Math.PI / 2 + (index * Math.PI) / 5;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  } else if (shape === "heart") {
    ctx.moveTo(0, r * 0.8);
    ctx.bezierCurveTo(-r * 1.4, -r * 0.1, -r * 0.7, -r * 0.9, 0, -r * 0.3);
    ctx.bezierCurveTo(r * 0.7, -r * 0.9, r * 1.4, -r * 0.1, 0, r * 0.8);
    ctx.closePath();
  } else {
    ctx.arc(0, 0, r, 0, Math.PI * 2);
  }
  ctx.fill();
}

function drawText(
  ctx: CanvasRenderingContext2D,
  text: CollageText,
  width: number,
  height: number,
): ItemBounds | null {
  if (!text.value.trim()) return null;
  const short = Math.min(width, height);
  const fontSize = Math.max(6, text.sizeRatio * short);
  const lineHeight = fontSize * 1.2;
  const padding = Math.max(0, text.paddingRatio) * fontSize;
  const lines = text.value.split("\n");
  ctx.save();
  ctx.font = `${text.fontWeight} ${fontSize}px ${text.fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const widths = lines.map((line) => ctx.measureText(line).width);
  const textW = Math.max(1, ...widths);
  const textH = Math.max(1, lines.length * lineHeight);
  const boxW = textW + padding * 2;
  const boxH = textH + padding * 2;
  const cx = text.x * width;
  const cy = text.y * height;
  ctx.translate(cx, cy);
  ctx.rotate((text.rotation * Math.PI) / 180);
  if (text.background) {
    ctx.fillStyle = text.background;
    ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);
  }
  ctx.fillStyle = text.color;
  lines.forEach((line, index) => {
    ctx.fillText(line, 0, -textH / 2 + index * lineHeight + (lineHeight - fontSize) / 2);
  });
  ctx.restore();
  return { kind: "text", id: text.id, x: cx, y: cy, w: boxW, h: boxH, rotation: text.rotation };
}

function drawSticker(
  ctx: CanvasRenderingContext2D,
  sticker: CollageSticker,
  width: number,
  height: number,
): ItemBounds {
  const short = Math.min(width, height);
  const size = Math.max(4, sticker.sizeRatio * short);
  const cx = sticker.x * width;
  const cy = sticker.y * height;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((sticker.rotation * Math.PI) / 180);
  if (sticker.kind === "emoji") {
    ctx.font = `${size}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#000000";
    ctx.fillText(sticker.glyph, 0, 0);
  } else {
    ctx.fillStyle = sticker.color;
    drawShape(ctx, sticker.glyph, size);
  }
  ctx.restore();
  return { kind: "sticker", id: sticker.id, x: cx, y: cy, w: size, h: size, rotation: sticker.rotation };
}

function drawSelection(
  ctx: CanvasRenderingContext2D,
  selection: CollageSelection,
  slots: SlotBounds[],
  items: ItemBounds[],
) {
  ctx.save();
  ctx.strokeStyle = "#d94f3d";
  ctx.lineWidth = 3;
  ctx.setLineDash([8, 6]);
  if (selection.kind === "slot") {
    const slot = slots.find((entry) => String(entry.index) === selection.id);
    if (slot) ctx.strokeRect(slot.x + 1.5, slot.y + 1.5, Math.max(1, slot.w - 3), Math.max(1, slot.h - 3));
  } else {
    const item = items.find((entry) => entry.kind === selection.kind && entry.id === selection.id);
    if (item) {
      ctx.translate(item.x, item.y);
      ctx.rotate((item.rotation * Math.PI) / 180);
      ctx.strokeRect(-item.w / 2, -item.h / 2, item.w, item.h);
    }
  }
  ctx.restore();
}

export function renderCollage(request: {
  state: CollageState;
  layout: LayoutTemplate;
  longEdge: number;
  selection?: CollageSelection | null;
}): CollageRender {
  const { state, layout } = request;
  const { width, height } = outputSizeForRatio(state.ratio, request.longEdge);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not prepare a canvas.");

  ctx.fillStyle = state.background;
  ctx.fillRect(0, 0, width, height);

  const short = Math.min(width, height);
  const margin = Math.max(0, state.margin) * short;
  const gap = Math.max(0, state.gap) * short;
  const radius = Math.max(0, state.radius) * short;
  const border = Math.max(0, state.borderWidth) * short;
  const work = {
    x: margin,
    y: margin,
    w: Math.max(1, width - margin * 2),
    h: Math.max(1, height - margin * 2),
  };
  const photos = new Map(state.photos.map((photo) => [photo.id, photo]));
  const slots: SlotBounds[] = [];

  layout.slots.forEach((slot, index) => {
    const x = work.x + slot.x * work.w + gap / 2;
    const y = work.y + slot.y * work.h + gap / 2;
    const w = Math.max(0, slot.w * work.w - gap);
    const h = Math.max(0, slot.h * work.h - gap);
    if (w <= 0 || h <= 0) return;
    slots.push({ index, x, y, w, h });

    ctx.save();
    roundedRect(ctx, x, y, w, h, radius);
    ctx.clip();
    ctx.fillStyle = state.borderColor;
    ctx.fillRect(x, y, w, h);
    const plate = state.slots[index];
    const photo = plate?.photoId ? photos.get(plate.photoId) : undefined;
    if (plate && photo) {
      const placement = coverPlacement(
        photo.bitmap.width,
        photo.bitmap.height,
        w,
        h,
        plate.zoom,
        plate.panX,
        plate.panY,
      );
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(photo.bitmap, x + placement.dx, y + placement.dy, placement.dw, placement.dh);
    }
    if (border > 0) {
      ctx.lineWidth = border;
      ctx.strokeStyle = state.borderColor;
      roundedRect(
        ctx,
        x + border / 2,
        y + border / 2,
        Math.max(1, w - border),
        Math.max(1, h - border),
        Math.max(0, radius - border / 2),
      );
      ctx.stroke();
    }
    ctx.restore();
  });

  const items: ItemBounds[] = [];
  for (const text of state.texts) {
    const bounds = drawText(ctx, text, width, height);
    if (bounds) items.push(bounds);
  }
  for (const sticker of state.stickers) {
    items.push(drawSticker(ctx, sticker, width, height));
  }
  if (request.selection) drawSelection(ctx, request.selection, slots, items);
  return { canvas, items, slots };
}
