export type SlotRect = { x: number; y: number; w: number; h: number };

export type LayoutTemplate = {
  id: string;
  count: number;
  label: string;
  slots: SlotRect[];
};

export type RatioPreset = { id: string; label: string; ratio: number };

const rect = (x: number, y: number, w: number, h: number): SlotRect => ({ x, y, w, h });

function columns(count: number): SlotRect[] {
  return Array.from({ length: count }, (_, index) => rect(index / count, 0, 1 / count, 1));
}

function rows(count: number): SlotRect[] {
  return Array.from({ length: count }, (_, index) => rect(0, index / count, 1, 1 / count));
}

function grid(cols: number, rowCount: number): SlotRect[] {
  const slots: SlotRect[] = [];
  for (let row = 0; row < rowCount; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      slots.push(rect(col / cols, row / rowCount, 1 / cols, 1 / rowCount));
    }
  }
  return slots;
}

function rightColumn(count: number, x: number, w: number): SlotRect[] {
  return Array.from({ length: count }, (_, index) => rect(x, index / count, w, 1 / count));
}

function topRow(count: number, h: number): SlotRect[] {
  return Array.from({ length: count }, (_, index) => rect(index / count, 0, 1 / count, h));
}

function bottomRow(count: number, y: number, h: number): SlotRect[] {
  return Array.from({ length: count }, (_, index) => rect(index / count, y, 1 / count, h));
}

export const layouts: LayoutTemplate[] = [
  { id: "one", count: 1, label: "One photo, full frame", slots: [rect(0, 0, 1, 1)] },
  { id: "two-columns", count: 2, label: "Two photos, side by side", slots: columns(2) },
  { id: "two-rows", count: 2, label: "Two photos, stacked", slots: rows(2) },
  {
    id: "two-wide-left",
    count: 2,
    label: "Wide photo left, photo right",
    slots: [rect(0, 0, 2 / 3, 1), rect(2 / 3, 0, 1 / 3, 1)],
  },
  {
    id: "two-wide-right",
    count: 2,
    label: "Photo left, wide photo right",
    slots: [rect(0, 0, 1 / 3, 1), rect(1 / 3, 0, 2 / 3, 1)],
  },
  { id: "three-columns", count: 3, label: "Three photos in columns", slots: columns(3) },
  { id: "three-rows", count: 3, label: "Three photos in rows", slots: rows(3) },
  {
    id: "three-tall-left",
    count: 3,
    label: "Tall photo left, two stacked right",
    slots: [rect(0, 0, 0.6, 1), ...rightColumn(2, 0.6, 0.4)],
  },
  {
    id: "three-wide-top",
    count: 3,
    label: "Wide photo top, two below",
    slots: [rect(0, 0, 1, 0.55), ...bottomRow(2, 0.55, 0.45)],
  },
  {
    id: "three-wide-bottom",
    count: 3,
    label: "Two above, wide photo below",
    slots: [...topRow(2, 0.45), rect(0, 0.45, 1, 0.55)],
  },
  { id: "four-grid", count: 4, label: "Four photos, two by two", slots: grid(2, 2) },
  { id: "four-columns", count: 4, label: "Four photos in columns", slots: columns(4) },
  { id: "four-rows", count: 4, label: "Four photos in rows", slots: rows(4) },
  {
    id: "four-tall-left",
    count: 4,
    label: "Tall photo left, three stacked right",
    slots: [rect(0, 0, 0.6, 1), ...rightColumn(3, 0.6, 0.4)],
  },
  {
    id: "four-wide-top",
    count: 4,
    label: "Wide photo top, three below",
    slots: [rect(0, 0, 1, 0.55), ...bottomRow(3, 0.55, 0.45)],
  },
  {
    id: "four-wide-left",
    count: 4,
    label: "Wide photo left, three stacked right",
    slots: [rect(0, 0, 0.4, 1), ...rightColumn(3, 0.4, 0.6)],
  },
  { id: "five-columns", count: 5, label: "Five photos in columns", slots: columns(5) },
  { id: "five-rows", count: 5, label: "Five photos in rows", slots: rows(5) },
  {
    id: "five-two-top",
    count: 5,
    label: "Two photos above, three below",
    slots: [...topRow(2, 0.5), ...bottomRow(3, 0.5, 0.5)],
  },
  {
    id: "five-three-top",
    count: 5,
    label: "Three photos above, two below",
    slots: [...topRow(3, 0.5), ...bottomRow(2, 0.5, 0.5)],
  },
  {
    id: "five-wide-left",
    count: 5,
    label: "Wide photo left, four photos right",
    slots: [
      rect(0, 0, 0.5, 1),
      rect(0.5, 0, 0.25, 0.5),
      rect(0.75, 0, 0.25, 0.5),
      rect(0.5, 0.5, 0.25, 0.5),
      rect(0.75, 0.5, 0.25, 0.5),
    ],
  },
  {
    id: "five-wide-top",
    count: 5,
    label: "Wide photo top, four below",
    slots: [rect(0, 0, 1, 0.5), ...bottomRow(4, 0.5, 0.5)],
  },
  { id: "six-grid", count: 6, label: "Six photos, three by two", slots: grid(3, 2) },
  { id: "six-grid-tall", count: 6, label: "Six photos, two by three", slots: grid(2, 3) },
  { id: "six-columns", count: 6, label: "Six photos in columns", slots: columns(6) },
  { id: "six-rows", count: 6, label: "Six photos in rows", slots: rows(6) },
  {
    id: "six-wide-left",
    count: 6,
    label: "Wide photo left, five stacked right",
    slots: [rect(0, 0, 0.5, 1), ...rightColumn(5, 0.5, 0.5)],
  },
  {
    id: "six-wide-top",
    count: 6,
    label: "Wide photo top, five below",
    slots: [rect(0, 0, 1, 0.4), ...bottomRow(5, 0.4, 0.6)],
  },
  { id: "seven-columns", count: 7, label: "Seven photos in columns", slots: columns(7) },
  { id: "seven-rows", count: 7, label: "Seven photos in rows", slots: rows(7) },
  {
    id: "seven-three-top",
    count: 7,
    label: "Three photos above, four below",
    slots: [...topRow(3, 0.5), ...bottomRow(4, 0.5, 0.5)],
  },
  {
    id: "seven-four-top",
    count: 7,
    label: "Four photos above, three below",
    slots: [...topRow(4, 0.5), ...bottomRow(3, 0.5, 0.5)],
  },
  {
    id: "seven-wide-left",
    count: 7,
    label: "Wide photo left, six stacked right",
    slots: [rect(0, 0, 0.5, 1), ...rightColumn(6, 0.5, 0.5)],
  },
  {
    id: "seven-wide-top",
    count: 7,
    label: "Wide photo top, six below",
    slots: [rect(0, 0, 1, 0.35), ...bottomRow(6, 0.35, 0.65)],
  },
];

export const ratioPresets: RatioPreset[] = [
  { id: "1-1", label: "Square 1:1", ratio: 1 },
  { id: "3-4", label: "Portrait 3:4", ratio: 3 / 4 },
  { id: "4-5", label: "Portrait 4:5", ratio: 4 / 5 },
  { id: "2-3", label: "Portrait 2:3", ratio: 2 / 3 },
  { id: "9-16", label: "Portrait 9:16", ratio: 9 / 16 },
  { id: "4-3", label: "Landscape 4:3", ratio: 4 / 3 },
  { id: "5-4", label: "Landscape 5:4", ratio: 5 / 4 },
  { id: "3-2", label: "Landscape 3:2", ratio: 3 / 2 },
  { id: "16-9", label: "Landscape 16:9", ratio: 16 / 9 },
];

export function getLayout(id: string): LayoutTemplate {
  const layout = layouts.find((entry) => entry.id === id);
  if (!layout) throw new Error(`Unknown layout: ${id}`);
  return layout;
}

export function layoutsFor(count: number | "all"): LayoutTemplate[] {
  return count === "all" ? layouts : layouts.filter((layout) => layout.count === count);
}

export function outputSizeForRatio(ratio: number, longEdge: number): { width: number; height: number } {
  const edge = Math.max(1, Math.round(longEdge));
  if (!Number.isFinite(ratio) || ratio <= 0) return { width: edge, height: edge };
  return ratio >= 1
    ? { width: edge, height: Math.max(1, Math.round(edge / ratio)) }
    : { width: Math.max(1, Math.round(edge * ratio)), height: edge };
}

export type CoverPlacement = { dx: number; dy: number; dw: number; dh: number };

export function coverPlacement(
  sourceW: number,
  sourceH: number,
  destW: number,
  destH: number,
  zoom = 1,
  panX = 0,
  panY = 0,
): CoverPlacement {
  const safeZoom = Math.max(1, zoom);
  const scale = Math.max(destW / sourceW, destH / sourceH) * safeZoom;
  const dw = sourceW * scale;
  const dh = sourceH * scale;
  const overflowX = Math.max(0, dw - destW);
  const overflowY = Math.max(0, dh - destH);
  const px = Math.max(-1, Math.min(1, panX));
  const py = Math.max(-1, Math.min(1, panY));
  return {
    dx: (destW - dw) / 2 + (px * overflowX) / 2,
    dy: (destH - dh) / 2 + (py * overflowY) / 2,
    dw,
    dh,
  };
}
