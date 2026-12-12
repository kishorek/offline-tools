# Collage Layout Tool Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an in-browser Collage tool that arranges 1–7 photos into grid and asymmetric layouts, with border, ratio, background, text, and sticker controls, then exports a metadata-free image.

**Architecture:** A pure template/geometry module (`src/lib/layouts.ts`) feeds one canvas renderer (`src/lib/collage.ts`) used by both preview and export. A single editor module (`src/tools/collage.ts`) owns state, the control pane, pointer hit-testing, file intake, and encoding. Registration follows the repo's existing "Add a tool" pattern.

**Tech Stack:** TypeScript, Vite, browser Canvas 2D, `ImageBitmap`, existing `ui.ts` helpers and `styles.css` conventions. Tests run with `node --test --experimental-strip-types`.

**Spec:** `docs/superpowers/specs/2026-12-12-collage-layout-tool-design.md`

## Global Constraints

- Site base path is `/offline-tools/`; register the new HTML page in `vite.config.ts`.
- Source imports omit file extensions; tests import source with `.ts`.
- TypeScript is strict with `noUnusedLocals` and `noUnusedParameters`.
- No server calls. Photos, layout, text, stickers, and export stay in the tab.
- Reuse `bindFileInput`/`bindDrop` behavior and the `setStatus` status line where practical.
- Export formats are JPEG, WebP, PNG, AVIF where supported; PNG ignores the quality value.
- All percentage-based visual controls (gap, margin, radius, border, text size, sticker size) scale with the output's short edge.
- Run `npm test` and `npm run typecheck` before claiming completion.

---

### Task 1: Layout templates and geometry helpers

**Files:**
- Create: `src/lib/layouts.ts`
- Test: `test/layouts.test.ts`

**Interfaces:**
- Produces: `SlotRect`, `LayoutTemplate`, `RatioPreset`, `layouts`, `getLayout(id)`, `layoutsFor(count | "all")`, `ratioPresets`, `outputSizeForRatio(ratio, longEdge)`, `coverPlacement(sourceW, sourceH, destW, destH, zoom, panX, panY)`.
- Consumes: nothing.

- [ ] **Step 1: Write the failing tests**

Create `test/layouts.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  coverPlacement,
  getLayout,
  layouts,
  layoutsFor,
  outputSizeForRatio,
  ratioPresets,
} from "../src/lib/layouts.ts";

test("every layout has the advertised slot count", () => {
  for (const layout of layouts) {
    assert.equal(layout.slots.length, layout.count, layout.id);
    assert.ok(layout.count >= 1 && layout.count <= 7, layout.id);
    assert.ok(layout.label.length > 5, layout.id);
  }
});

test("slots stay inside the unit square", () => {
  for (const layout of layouts) {
    for (const slot of layout.slots) {
      assert.ok(slot.w > 0 && slot.h > 0, layout.id);
      assert.ok(slot.x >= -1e-9 && slot.y >= -1e-9, layout.id);
      assert.ok(slot.x + slot.w <= 1 + 1e-9, layout.id);
      assert.ok(slot.y + slot.h <= 1 + 1e-9, layout.id);
    }
  }
});

test("slots do not overlap", () => {
  for (const layout of layouts) {
    for (let left = 0; left < layout.slots.length; left += 1) {
      for (let right = left + 1; right < layout.slots.length; right += 1) {
        const a = layout.slots[left];
        const b = layout.slots[right];
        const overlapW = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const overlapH = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        assert.ok(overlapW <= 1e-9 || overlapH <= 1e-9, `${layout.id}: ${left} overlaps ${right}`);
      }
    }
  }
});

test("slots cover the unit square", () => {
  for (const layout of layouts) {
    const area = layout.slots.reduce((sum, slot) => sum + slot.w * slot.h, 0);
    assert.ok(Math.abs(area - 1) < 1e-6, `${layout.id}: ${area}`);
  }
});

test("layout filters return the requested count", () => {
  assert.equal(layoutsFor("all").length, layouts.length);
  for (let count = 1; count <= 7; count += 1) {
    const filtered = layoutsFor(count);
    assert.ok(filtered.length > 0, String(count));
    assert.ok(filtered.every((layout) => layout.count === count), String(count));
  }
});

test("getLayout finds every template and rejects unknown ids", () => {
  for (const layout of layouts) assert.equal(getLayout(layout.id), layout);
  assert.throws(() => getLayout("missing"), /Unknown layout/);
});

test("cover placement fills the destination and centres at zoom 1", () => {
  const placement = coverPlacement(400, 300, 100, 100, 1, 0, 0);
  assert.ok(placement.dx <= 1e-9);
  assert.ok(placement.dy <= 1e-9);
  assert.ok(placement.dx + placement.dw >= 100 - 1e-9);
  assert.ok(placement.dy + placement.dh >= 100 - 1e-9);
  assert.ok(Math.abs(placement.dx + placement.dw / 2 - 50) < 1e-9);
  assert.ok(Math.abs(placement.dy + placement.dh / 2 - 50) < 1e-9);
});

test("cover placement stays covering at pan extremes", () => {
  for (const pan of [-5, -1, 0, 1, 5]) {
    const placement = coverPlacement(400, 300, 100, 100, 1, pan, pan);
    assert.ok(placement.dx <= 1e-9, String(pan));
    assert.ok(placement.dy <= 1e-9, String(pan));
    assert.ok(placement.dx + placement.dw >= 100 - 1e-9, String(pan));
    assert.ok(placement.dy + placement.dh >= 100 - 1e-9, String(pan));
  }
});

test("output size preserves the requested ratio for all orientations", () => {
  for (const preset of ratioPresets) {
    const size = outputSizeForRatio(preset.ratio, 2000);
    assert.equal(Math.max(size.width, size.height), 2000);
    assert.ok(Math.abs(size.width / size.height - preset.ratio) < 0.002, preset.id);
  }
  assert.deepEqual(outputSizeForRatio(1, 1280), { width: 1280, height: 1280 });
});
```

- [ ] **Step 2: Run the tests and verify they fail**

Run: `node --experimental-strip-types --test test/layouts.test.ts`
Expected: FAIL — cannot find module `../src/lib/layouts.ts`.

- [ ] **Step 3: Implement `src/lib/layouts.ts`**

Create the file with:

```ts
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
```

- [ ] **Step 4: Run the tests and verify they pass**

Run: `node --experimental-strip-types --test test/layouts.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/layouts.ts test/layouts.test.ts
git commit -m "Add collage layout templates and geometry."
```

---

### Task 2: Collage state helpers and canvas renderer

**Files:**
- Create: `src/lib/collage.ts`
- Test: `test/collage.test.ts`

**Interfaces:**
- Consumes: `LayoutTemplate`, `coverPlacement`, `outputSizeForRatio` from `src/lib/layouts.ts`.

> Node's test runner resolves runtime imports literally, so `collage.ts` imports `./layouts.ts` with the extension. Add `"allowImportingTsExtensions": true` to `tsconfig.json`; `noEmit` is already enabled.
- Produces: `CollagePhoto`, `PlatePhoto`, `CollageText`, `CollageSticker`, `CollageSelection`, `CollageState`, `ItemBounds`, `SlotBounds`, `CollageRender`, `renderCollage(request)`, `blankPlate()`, `createCollageState(layoutId)`, `assignPhotos(state, photoIds)`, `changeLayout(state, layoutId)`, `swapSlots(state, a, b)`, `unusedPhotos(state)`, `firstEmptySlot(state)`, `pointInBounds(x, y, bounds)`, `hitItem(x, y, items)`.

- [ ] **Step 1: Write the failing tests**

Create `test/collage.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  assignPhotos,
  changeLayout,
  createCollageState,
  firstEmptySlot,
  hitItem,
  pointInBounds,
  swapSlots,
  unusedPhotos,
  type ItemBounds,
} from "../src/lib/collage.ts";
import { getLayout } from "../src/lib/layouts.ts";

test("createCollageState creates one plate per slot", () => {
  const state = createCollageState("three-tall-left");
  assert.equal(state.slots.length, getLayout("three-tall-left").slots.length);
  assert.ok(state.slots.every((slot) => slot.photoId === null && slot.zoom === 1));
});

test("assignPhotos fills empty slots in order", () => {
  const state = createCollageState("four-grid");
  assignPhotos(state, ["a", "b", "c"]);
  assert.deepEqual(
    state.slots.map((slot) => slot.photoId),
    ["a", "b", "c", null],
  );
});

test("assignPhotos does not overwrite existing slots", () => {
  const state = createCollageState("four-grid");
  assignPhotos(state, ["a"]);
  assignPhotos(state, ["b", "c"]);
  assert.deepEqual(
    state.slots.map((slot) => slot.photoId),
    ["a", "b", "c", null],
  );
});

test("changeLayout preserves slot photos by index", () => {
  const state = createCollageState("four-grid");
  assignPhotos(state, ["a", "b", "c", "d"]);
  changeLayout(state, "three-tall-left");
  assert.deepEqual(
    state.slots.map((slot) => slot.photoId),
    ["a", "b", "c"],
  );
  assert.equal(state.layoutId, "three-tall-left");
});

test("swapSlots exchanges plate state", () => {
  const state = createCollageState("two-columns");
  assignPhotos(state, ["a", "b"]);
  state.slots[0].zoom = 2;
  swapSlots(state, 0, 1);
  assert.equal(state.slots[0].photoId, "b");
  assert.equal(state.slots[1].photoId, "a");
  assert.equal(state.slots[1].zoom, 2);
});

test("unusedPhotos reports photos not referenced by a slot", () => {
  const state = createCollageState("two-columns");
  state.photos.push(
    { id: "a", name: "a.jpg", bitmap: {} as ImageBitmap },
    { id: "b", name: "b.jpg", bitmap: {} as ImageBitmap },
    { id: "c", name: "c.jpg", bitmap: {} as ImageBitmap },
  );
  assignPhotos(state, ["a", "b"]);
  assert.deepEqual(
    unusedPhotos(state).map((photo) => photo.id),
    ["c"],
  );
});

test("firstEmptySlot returns the next open slot", () => {
  const state = createCollageState("three-columns");
  assignPhotos(state, ["a"]);
  assert.equal(firstEmptySlot(state), 1);
  assignPhotos(state, ["b", "c"]);
  assert.equal(firstEmptySlot(state), null);
});

test("pointInBounds accounts for rotation", () => {
  const bounds: ItemBounds = { kind: "sticker", id: "s", x: 100, y: 100, w: 80, h: 20, rotation: 90 };
  assert.equal(pointInBounds(100, 140, bounds), true);
  assert.equal(pointInBounds(140, 100, bounds), false);
});

test("hitItem returns the topmost item under the point", () => {
  const items: ItemBounds[] = [
    { kind: "text", id: "back", x: 50, y: 50, w: 100, h: 100, rotation: 0 },
    { kind: "sticker", id: "front", x: 50, y: 50, w: 40, h: 40, rotation: 0 },
  ];
  assert.equal(hitItem(50, 50, items)?.id, "front");
  assert.equal(hitItem(5, 5, items)?.id, "back");
  assert.equal(hitItem(200, 200, items), null);
});
```

- [ ] **Step 2: Run the tests and verify they fail**

Run: `node --experimental-strip-types --test test/collage.test.ts`
Expected: FAIL — cannot find module `../src/lib/collage.ts`.

- [ ] **Step 3: Implement `src/lib/collage.ts`**

Create the file with the following content:

```ts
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
```

- [ ] **Step 4: Run the tests and verify they pass**

Run: `node --experimental-strip-types --test test/collage.test.ts`
Expected: PASS.

- [ ] **Step 5: Run the typecheck**

Run: `npm run typecheck`
Expected: PASS. If `ImageBitmap` fixtures cause issues in tests, use `{} as ImageBitmap` as shown.

- [ ] **Step 6: Commit**

```bash
git add src/lib/collage.ts test/collage.test.ts
git commit -m "Add collage state helpers and canvas renderer."
```

---

### Task 3: Register the tool and build the editor

**Files:**
- Create: `src/entries/collage.ts`
- Create: `image/collage/index.html`
- Create: `src/tools/collage.ts`
- Modify: `src/catalog.ts` (add the Collage row after Image lab)
- Modify: `vite.config.ts` (add the page)
- Modify: `README.md` (add the table row)
- Modify: `test/catalog.test.ts` (expect 9 tools)

**Interfaces:**
- Consumes: Task 1 and Task 2 exports.
- Produces: `mountCollage(host: HTMLElement)`.

- [ ] **Step 1: Add the catalog entry**

In `src/catalog.ts`, after the `image-lab` entry, insert:

```ts
  {
    id: "collage",
    category: "image",
    name: "Collage",
    summary: "Arrange photos into grid and asymmetric layouts, add borders, text, and stickers, then save.",
    engine: "Browser canvas",
    privacy:
      "The photos stay in this tab. Layout, text, stickers, and export are drawn on a canvas here. Nothing is uploaded.",
    href: "image/collage/",
  },
```

- [ ] **Step 2: Update the catalog test**

In `test/catalog.test.ts`, change:

```ts
  assert.equal(tools.length, 8);
```

to:

```ts
  assert.equal(tools.length, 9);
```

- [ ] **Step 3: Add the page and entry**

Create `image/collage/index.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="description" content="Arrange photos into collages in the browser. Nothing is uploaded." />
    <title>Collage — Offline Tools</title>
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/entries/collage.ts"></script>
  </body>
</html>
```

Create `src/entries/collage.ts`:

```ts
import "../styles.css";
import { getTool } from "../catalog";
import { mountPage } from "../shell";
import { mountCollage } from "../tools/collage";

mountPage(getTool("collage"), mountCollage);
```

In `vite.config.ts`, add to `pages` after `"image/lab/index.html"`:

```ts
  "image/collage/index.html",
```

In `README.md`, add after the Image lab row:

```md
| Image | Collage | Arrange photos into grid and asymmetric layouts, add borders, text, and stickers, then save. |
```

- [ ] **Step 4: Implement `src/tools/collage.ts`**

Create the editor with this structure. Keep all ids and class names exactly as written; later tasks extend this file.

Imports and module constants:

```ts
import { clamp } from "../lib/geometry";
import { formatBytes, stemName } from "../lib/format";
import {
  coverPlacement,
  getLayout,
  layoutsFor,
  outputSizeForRatio,
  ratioPresets,
  type LayoutTemplate,
} from "../lib/layouts";
import {
  assignPhotos,
  blankPlate,
  changeLayout,
  createCollageState,
  firstEmptySlot,
  hitItem,
  renderCollage,
  swapSlots,
  unusedPhotos,
  type CollagePhoto,
  type CollageSelection,
  type CollageSticker,
  type CollageText,
  type ItemBounds,
  type PlatePhoto,
  type SlotBounds,
} from "../lib/collage";
import { bindDrop, bindFileInput, canvasToBlob, downloadBlob, presentSelect, qs, setStatus, supportedImageTypes } from "../ui";

const LABELS: Record<string, string> = {
  "image/jpeg": "JPEG",
  "image/webp": "WebP",
  "image/png": "PNG",
  "image/avif": "AVIF",
};

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/png": "png",
  "image/avif": "avif",
};

const FONTS = [
  ["Georgia, 'Times New Roman', serif", "Georgia serif"],
  ["'Newsreader', Georgia, serif", "Newsreader"],
  ["'Public Sans', system-ui, sans-serif", "Public Sans"],
  ["system-ui, sans-serif", "System sans"],
  ["ui-monospace, Menlo, Consolas, monospace", "Mono"],
] as const;

const STICKERS = ["😀", "😂", "😍", "🥰", "😎", "🤩", "😘", "😊", "🙌", "👏", "👍", "💪", "🎉", "✨", "💖", "🌸", "🔥", "⭐", "🌈", "☀️", "🍀", "🎈", "📸", "💍"];

const SHAPES = ["heart", "star", "circle", "square", "triangle"] as const;

const SHAPE_GLYPHS: Record<string, string> = {
  heart: "♥",
  star: "★",
  circle: "●",
  square: "■",
  triangle: "▲",
};

let serial = 0;
const nextId = (prefix: string) => `${prefix}-${++serial}`;
```

Mount and markup. Use the existing `bench`, `stage`, `controls`, `field`, `fold`, and `actions` classes:

```ts
export function mountCollage(host: HTMLElement) {
  const fontOptions = FONTS.map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
  host.innerHTML = `
    <div class="bench">
      <div>
        <div class="stage" id="stage">
          <div class="drop" id="drop">
            <p>Drop photos. Choose a layout, then save the collage.</p>
            <button class="ghost" type="button" id="pick">Choose photos</button>
          </div>
          <canvas id="preview" class="draw" hidden></canvas>
        </div>
        <p class="meta" id="meta">No photos yet.</p>
      </div>
      <form class="controls" id="form">
        <details class="fold" open>
          <summary>Layout</summary>
          <div class="layout-tabs" id="layout-tabs" role="group" aria-label="Photos per layout"></div>
          <div class="layout-grid" id="layout-grid"></div>
        </details>
        <details class="fold">
          <summary>Photos</summary>
          <button class="ghost" type="button" id="add-photos">Choose photos</button>
          <p class="note" id="photo-hint">Photos fill empty slots in order. Drag a slot row onto another to swap.</p>
          <ul class="slot-list" id="slot-list"></ul>
          <label class="field" id="zoom-field" hidden>
            <span class="lbl slider-label"><span>Photo size</span><span class="val" id="zoom-val">100%</span></span>
            <input id="zoom" type="range" min="100" max="400" value="100" />
          </label>
          <div id="unused-wrap" hidden>
            <p class="lbl">Unused photos</p>
            <ul class="unused-list" id="unused-list"></ul>
          </div>
        </details>
        <details class="fold">
          <summary>Border</summary>
          <label class="field">
            <span class="lbl slider-label"><span>Gap</span><span class="val" id="gap-val">1%</span></span>
            <input id="gap" type="range" min="0" max="8" step="0.5" value="1.2" />
          </label>
          <label class="field">
            <span class="lbl slider-label"><span>Margin</span><span class="val" id="margin-val">2%</span></span>
            <input id="margin" type="range" min="0" max="15" step="0.5" value="2" />
          </label>
          <label class="field">
            <span class="lbl slider-label"><span>Corner radius</span><span class="val" id="radius-val">1%</span></span>
            <input id="radius" type="range" min="0" max="20" step="0.5" value="1" />
          </label>
          <label class="field">
            <span class="lbl slider-label"><span>Border width</span><span class="val" id="border-val">1%</span></span>
            <input id="border-width" type="range" min="0" max="8" step="0.5" value="0.8" />
          </label>
          <label class="field"><span class="lbl">Border colour</span><input id="border-color" type="color" value="#ffffff" /></label>
        </details>
        <details class="fold">
          <summary>Ratio</summary>
          <label class="field">
            <span class="lbl">Aspect</span>
            <select id="ratio"></select>
          </label>
          <button class="ghost" type="button" id="swap-ratio">Swap portrait / landscape</button>
        </details>
        <details class="fold">
          <summary>Background</summary>
          <label class="field"><span class="lbl">Colour</span><input id="background" type="color" value="#f4f0e7" /></label>
          <div class="swatches" id="swatches"></div>
        </details>
        <details class="fold" id="text-section" hidden>
          <summary>Text</summary>
          <button class="ghost" type="button" id="add-text">Add text</button>
          <p class="note" id="text-hint">Add text, then drag it on the collage.</p>
          <div id="text-editor" hidden>
            <label class="field"><span class="lbl">Text</span><textarea id="text-value" rows="3" maxlength="240"></textarea></label>
            <label class="field"><span class="lbl">Font</span><select id="text-font">${fontOptions}</select></label>
            <label class="field">
              <span class="lbl">Weight</span>
              <select id="text-weight">
                <option value="400">Regular</option>
                <option value="600" selected>Semibold</option>
                <option value="700">Bold</option>
                <option value="800">Heavy</option>
              </select>
            </label>
            <label class="field">
              <span class="lbl slider-label"><span>Size</span><span class="val" id="text-size-val">9%</span></span>
              <input id="text-size" type="range" min="2" max="30" step="1" value="9" />
            </label>
            <label class="field"><span class="lbl">Colour</span><input id="text-color" type="color" value="#1b1916" /></label>
            <label class="field">
              <span class="lbl slider-label"><span>Rotation</span><span class="val" id="text-rotation-val">0°</span></span>
              <input id="text-rotation" type="range" min="-180" max="180" step="1" value="0" />
            </label>
            <label class="check"><input id="text-plate" type="checkbox" /> Background plate</label>
            <div id="text-plate-wrap" hidden>
              <label class="field"><span class="lbl">Plate colour</span><input id="text-plate-color" type="color" value="#f4f0e7" /></label>
            </div>
            <button class="ghost" type="button" id="delete-text">Delete text</button>
          </div>
        </details>
        <details class="fold" id="sticker-section" hidden>
          <summary>Sticker</summary>
          <div class="sticker-grid" id="sticker-grid"></div>
          <p class="note" id="sticker-hint">Pick a sticker, then drag it on the collage.</p>
          <div id="sticker-editor" hidden>
            <label class="field">
              <span class="lbl slider-label"><span>Size</span><span class="val" id="sticker-size-val">15%</span></span>
              <input id="sticker-size" type="range" min="5" max="40" step="1" value="15" />
            </label>
            <label class="field">
              <span class="lbl slider-label"><span>Rotation</span><span class="val" id="sticker-rotation-val">0°</span></span>
              <input id="sticker-rotation" type="range" min="-180" max="180" step="1" value="0" />
            </label>
            <label class="field" id="sticker-color-wrap" hidden><span class="lbl">Shape colour</span><input id="sticker-color" type="color" value="#6e221b" /></label>
            <div class="check-row">
              <button class="ghost" type="button" id="duplicate-sticker">Duplicate</button>
              <button class="ghost" type="button" id="delete-sticker">Delete</button>
            </div>
          </div>
        </details>
        <details class="fold" open>
          <summary>Export</summary>
          <label class="field"><span class="lbl">Format</span><select id="format"></select></label>
          <label class="field" id="quality-field">
            <span class="lbl slider-label"><span>Quality</span><span class="val" id="quality-val">90%</span></span>
            <input id="quality" type="range" min="40" max="95" value="90" />
          </label>
          <label class="field">
            <span class="lbl">Long edge</span>
            <select id="long-edge">
              <option value="1280">1280</option>
              <option value="1920">1920</option>
              <option value="2560" selected>2560</option>
              <option value="3200">3200</option>
            </select>
          </label>
        </details>
        <div class="actions">
          <button class="primary" id="run" type="submit" disabled>Encode</button>
          <button class="ghost" id="choose-again" type="button">Choose photos</button>
          <button class="ghost" id="download" type="button" hidden>Download</button>
        </div>
        <p class="status" id="status" role="status"></p>
        <input id="file" type="file" accept="image/*" multiple hidden />
      </form>
    </div>
  `;
```

State and element references:

```ts
  const stage = qs<HTMLElement>(host, "#stage");
  const drop = qs<HTMLElement>(host, "#drop");
  const preview = qs<HTMLCanvasElement>(host, "#preview");
  const meta = qs<HTMLElement>(host, "#meta");
  const form = qs<HTMLFormElement>(host, "#form");
  const fileInput = qs<HTMLInputElement>(host, "#file");
  const status = qs<HTMLElement>(host, "#status");
  const run = qs<HTMLButtonElement>(host, "#run");
  const download = qs<HTMLButtonElement>(host, "#download");
  const layoutTabs = qs<HTMLElement>(host, "#layout-tabs");
  const layoutGrid = qs<HTMLElement>(host, "#layout-grid");
  const slotList = qs<HTMLUListElement>(host, "#slot-list");
  const unusedWrap = qs<HTMLElement>(host, "#unused-wrap");
  const unusedList = qs<HTMLUListElement>(host, "#unused-list");
  const zoomField = qs<HTMLElement>(host, "#zoom-field");
  const zoom = qs<HTMLInputElement>(host, "#zoom");
  const ratio = qs<HTMLSelectElement>(host, "#ratio");
  const background = qs<HTMLInputElement>(host, "#background");
  const format = qs<HTMLSelectElement>(host, "#format");
  const quality = qs<HTMLInputElement>(host, "#quality");
  const qualityField = qs<HTMLElement>(host, "#quality-field");
  const longEdge = qs<HTMLSelectElement>(host, "#long-edge");
  const textSection = qs<HTMLElement>(host, "#text-section");
  const stickerSection = qs<HTMLElement>(host, "#sticker-section");
  const textEditor = qs<HTMLElement>(host, "#text-editor");
  const textHint = qs<HTMLElement>(host, "#text-hint");
  const stickerEditor = qs<HTMLElement>(host, "#sticker-editor");
  const stickerHint = qs<HTMLElement>(host, "#sticker-hint");

  let state = createCollageState("one");
  let layoutFilter: number | "all" = "all";
  let pendingSlot: number | null = null;
  let resultBlob: Blob | null = null;
  let previewItems: ItemBounds[] = [];
  let previewSlots: SlotBounds[] = [];
  let drag: { kind: "item"; id: string; itemKind: "text" | "sticker"; startX: number; startY: number; originX: number; originY: number } | { kind: "pan"; slot: number; startX: number; startY: number; panX: number; panY: number; overflowX: number; overflowY: number } | null = null;
  let renderToken = 0;
```

Helpers:

```ts
  const photoById = (id: string | null) => (id ? state.photos.find((photo) => photo.id === id) : undefined);
  const filledSlots = () => state.slots.filter((slot) => photoById(slot.photoId)).length;
  const selectedSlotIndex = () => {
    if (state.selected?.kind !== "slot") return null;
    const index = Number(state.selected.id);
    return Number.isInteger(index) && index >= 0 && index < state.slots.length ? index : null;
  };
  const selectedText = () => (state.selected?.kind === "text" ? state.texts.find((item) => item.id === state.selected?.id) : undefined);
  const selectedSticker = () =>
    state.selected?.kind === "sticker" ? state.stickers.find((item) => item.id === state.selected?.id) : undefined;
  const ratioLabel = (value: number) =>
    ratioPresets.find((preset) => Math.abs(preset.ratio - value) < 1e-3)?.label ?? `${value.toFixed(2)}:1`;
  const clearResult = () => {
    resultBlob = null;
    download.hidden = true;
  };
  const makeThumb = (bitmap: ImageBitmap): HTMLCanvasElement => {
    const canvas = document.createElement("canvas");
    canvas.width = 48;
    canvas.height = 48;
    canvas.className = "slot-thumb";
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const scale = Math.max(48 / bitmap.width, 48 / bitmap.height);
      const w = bitmap.width * scale;
      const h = bitmap.height * scale;
      ctx.drawImage(bitmap, (48 - w) / 2, (48 - h) / 2, w, h);
    }
    return canvas;
  };
```

Layout picker:

```ts
  const renderLayoutPicker = () => {
    layoutTabs.replaceChildren(
      ...(["all", 1, 2, 3, 4, 5, 6, 7] as const).map((count) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "layout-tab";
        button.textContent = count === "all" ? "All" : String(count);
        button.setAttribute("aria-pressed", String(layoutFilter === count));
        button.addEventListener("click", () => {
          layoutFilter = count;
          renderLayoutPicker();
        });
        return button;
      }),
    );
    layoutGrid.replaceChildren(
      ...layoutsFor(layoutFilter).map((template) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "layout-thumb";
        button.title = template.label;
        button.setAttribute("aria-label", template.label);
        button.setAttribute("aria-pressed", String(template.id === state.layoutId));
        const shape = document.createElement("span");
        shape.className = "layout-shape";
        for (const slot of template.slots) {
          const cell = document.createElement("span");
          const pad = 2;
          cell.style.left = `${slot.x * 100 + pad / 2}%`;
          cell.style.top = `${slot.y * 100 + pad / 2}%`;
          cell.style.width = `${Math.max(0, slot.w * 100 - pad)}%`;
          cell.style.height = `${Math.max(0, slot.h * 100 - pad)}%`;
          shape.append(cell);
        }
        button.append(shape);
        button.addEventListener("click", () => {
          changeLayout(state, template.id);
          renderLayoutPicker();
          refreshPhotoUi();
          syncEditors();
          scheduleRender();
        });
        return button;
      }),
    );
  };
```

Photo list and unused tray:

```ts
  const refreshPhotoUi = () => {
    slotList.replaceChildren(
      ...state.slots.map((plate, index) => {
        const item = document.createElement("li");
        item.draggable = true;
        item.dataset.slot = String(index);
        item.setAttribute(
          "aria-current",
          String(state.selected?.kind === "slot" && state.selected.id === String(index)),
        );
        const badge = document.createElement("span");
        badge.className = "slot-index";
        badge.textContent = String(index + 1);
        const photo = photoById(plate.photoId);
        const thumb = photo ? makeThumb(photo.bitmap) : document.createElement("span");
        if (!photo) thumb.className = "slot-thumb empty";
        const name = document.createElement("span");
        name.className = "slot-name";
        name.textContent = photo ? photo.name : "Empty";
        const replace = document.createElement("button");
        replace.type = "button";
        replace.className = "ghost slot-action";
        replace.textContent = photo ? "Replace" : "Choose";
        replace.addEventListener("click", () => openPicker(index));
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "ghost slot-action";
        remove.textContent = "Remove";
        remove.hidden = !photo;
        remove.addEventListener("click", () => {
          state.slots[index] = blankPlate();
          refreshPhotoUi();
          syncEditors();
          scheduleRender();
        });
        item.addEventListener("click", (event) => {
          if (event.target instanceof HTMLButtonElement) return;
          state.selected = { kind: "slot", id: String(index) };
          refreshPhotoUi();
          syncEditors();
          scheduleRender();
        });
        item.addEventListener("dragstart", (event) => {
          event.dataTransfer?.setData("text/plain", String(index));
          if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
        });
        item.addEventListener("dragover", (event) => event.preventDefault());
        item.addEventListener("drop", (event) => {
          event.preventDefault();
          const from = Number(event.dataTransfer?.getData("text/plain"));
          if (Number.isInteger(from) && from !== index) {
            swapSlots(state, from, index);
            refreshPhotoUi();
            scheduleRender();
          }
        });
        item.append(badge, thumb, name, replace, remove);
        return item;
      }),
    );
    const unused = unusedPhotos(state);
    unusedWrap.hidden = unused.length === 0;
    unusedList.replaceChildren(
      ...unused.map((photo) => {
        const item = document.createElement("li");
        item.append(makeThumb(photo.bitmap));
        const name = document.createElement("span");
        name.className = "unused-name";
        name.textContent = photo.name;
        const assign = document.createElement("button");
        assign.type = "button";
        assign.className = "ghost";
        assign.textContent = "Use";
        assign.addEventListener("click", () => {
          const index = selectedSlotIndex() ?? firstEmptySlot(state);
          if (index === null) {
            setStatus(status, "error", "Select a slot first.");
            return;
          }
          state.slots[index].photoId = photo.id;
          state.slots[index].zoom = 1;
          state.slots[index].panX = 0;
          state.slots[index].panY = 0;
          state.selected = { kind: "slot", id: String(index) };
          refreshPhotoUi();
          syncEditors();
          scheduleRender();
        });
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "ghost";
        remove.textContent = "Delete";
        remove.addEventListener("click", () => {
          const used = new Set(state.slots.map((slot) => slot.photoId));
          if (used.has(photo.id)) return;
          const index = state.photos.findIndex((entry) => entry.id === photo.id);
          if (index >= 0) state.photos.splice(index, 1);
          photo.bitmap.close();
          refreshPhotoUi();
          scheduleRender();
        });
        item.append(name, assign, remove);
        return item;
      }),
    );
    drop.hidden = state.photos.length > 0;
    preview.hidden = state.photos.length === 0;
  };
```

Selection sync:

```ts
  const syncEditors = () => {
    const slotIndex = selectedSlotIndex();
    const plate = slotIndex === null ? null : state.slots[slotIndex];
    const photo = plate ? photoById(plate.photoId) : undefined;
    zoomField.hidden = !photo;
    if (plate && photo) {
      zoom.value = String(Math.round(plate.zoom * 100));
      qs<HTMLElement>(host, "#zoom-val").textContent = `${Math.round(plate.zoom * 100)}%`;
    }

    textSection.hidden = false;
    const text = selectedText();
    textEditor.hidden = !text;
    textHint.hidden = Boolean(text);
    if (text) {
      qs<HTMLTextAreaElement>(host, "#text-value").value = text.value;
      qs<HTMLSelectElement>(host, "#text-font").value = text.fontFamily;
      qs<HTMLSelectElement>(host, "#text-weight").value = String(text.fontWeight);
      qs<HTMLInputElement>(host, "#text-size").value = String(Math.round(text.sizeRatio * 100));
      qs<HTMLElement>(host, "#text-size-val").textContent = `${Math.round(text.sizeRatio * 100)}%`;
      qs<HTMLInputElement>(host, "#text-color").value = text.color;
      qs<HTMLInputElement>(host, "#text-rotation").value = String(text.rotation);
      qs<HTMLElement>(host, "#text-rotation-val").textContent = `${text.rotation}°`;
      const plateToggle = qs<HTMLInputElement>(host, "#text-plate");
      plateToggle.checked = Boolean(text.background);
      qs<HTMLElement>(host, "#text-plate-wrap").hidden = !text.background;
      if (text.background) qs<HTMLInputElement>(host, "#text-plate-color").value = text.background;
    }

    stickerSection.hidden = false;
    const sticker = selectedSticker();
    stickerEditor.hidden = !sticker;
    stickerHint.hidden = Boolean(sticker);
    if (sticker) {
      qs<HTMLInputElement>(host, "#sticker-size").value = String(Math.round(sticker.sizeRatio * 100));
      qs<HTMLElement>(host, "#sticker-size-val").textContent = `${Math.round(sticker.sizeRatio * 100)}%`;
      qs<HTMLInputElement>(host, "#sticker-rotation").value = String(sticker.rotation);
      qs<HTMLElement>(host, "#sticker-rotation-val").textContent = `${sticker.rotation}°`;
      qs<HTMLElement>(host, "#sticker-color-wrap").hidden = sticker.kind === "emoji";
      qs<HTMLInputElement>(host, "#sticker-color").value = sticker.color;
    }

    for (const row of slotList.querySelectorAll("li")) {
      row.setAttribute("aria-current", String(row.dataset.slot === String(slotIndex)));
    }
  };
```

Rendering:

```ts
  const scheduleRender = () => {
    const token = ++renderToken;
    requestAnimationFrame(() => {
      if (token !== renderToken) return;
      try {
        clearResult();
        const layout = getLayout(state.layoutId);
        const rendered = renderCollage({
          state,
          layout,
          longEdge: 1400,
          selection: state.selected,
        });
        preview.width = rendered.canvas.width;
        preview.height = rendered.canvas.height;
        const ctx = preview.getContext("2d");
        if (ctx) ctx.drawImage(rendered.canvas, 0, 0);
        preview.hidden = state.photos.length === 0;
        drop.hidden = state.photos.length > 0;
        previewItems = rendered.items;
        previewSlots = rendered.slots;
        const filled = filledSlots();
        const size = outputSizeForRatio(state.ratio, Number(longEdge.value) || 2560);
        meta.textContent =
          filled === 0
            ? "No photos yet."
            : `${filled} of ${layout.count} slots filled · ${ratioLabel(state.ratio)} · Export ${size.width} × ${size.height}`;
        preview.setAttribute(
          "aria-label",
          `Collage preview, ${filled} of ${layout.count} slots filled, ${ratioLabel(state.ratio)}, ${rendered.canvas.width} by ${rendered.canvas.height}`,
        );
        run.disabled = filled === 0;
      } catch (error) {
        setStatus(status, "error", error instanceof Error ? error.message : "Could not draw the collage.");
      }
    });
  };
```

File intake:

```ts
  const loadPhoto = async (file: File): Promise<CollagePhoto | null> => {
    try {
      const bitmap = await createImageBitmap(file);
      return { id: nextId("photo"), bitmap, name: file.name };
    } catch {
      return null;
    }
  };

  const addFiles = async (files: File[]) => {
    setStatus(status, "busy", "Reading photos…");
    const loaded: CollagePhoto[] = [];
    for (const file of files) {
      const photo = await loadPhoto(file);
      if (photo) loaded.push(photo);
    }
    if (loaded.length === 0) {
      setStatus(status, "error", "This browser could not read those images.");
      return;
    }
    state.photos.push(...loaded);
    assignPhotos(state, loaded.map((photo) => photo.id));
    refreshPhotoUi();
    syncEditors();
    scheduleRender();
    setStatus(status, "ok", `${loaded.length} photo${loaded.length === 1 ? "" : "s"} added.`);
  };

  const replaceSlot = async (index: number, file: File) => {
    const photo = await loadPhoto(file);
    if (!photo) {
      setStatus(status, "error", "This browser could not read that image.");
      return;
    }
    state.photos.push(photo);
    state.slots[index] = { photoId: photo.id, zoom: 1, panX: 0, panY: 0 };
    state.selected = { kind: "slot", id: String(index) };
    refreshPhotoUi();
    syncEditors();
    scheduleRender();
    setStatus(status, "ok", "Photo placed.");
  };

  const openPicker = (slot: number | null) => {
    pendingSlot = slot;
    fileInput.click();
  };

  fileInput.addEventListener("change", () => {
    const files = [...(fileInput.files ?? [])].filter((file) => file.type.startsWith("image/"));
    fileInput.value = "";
    if (files.length === 0) {
      setStatus(status, "error", "That file type is not supported here.");
      return;
    }
    if (pendingSlot !== null) {
      const index = pendingSlot;
      pendingSlot = null;
      void replaceSlot(index, files[0]);
      return;
    }
    void addFiles(files);
  });

  bindDrop(
    stage,
    (file) => void addFiles([file]),
    (file) => file.type.startsWith("image/"),
    (message) => setStatus(status, "error", message),
  );
```

Canvas pointer handling. Add after the preview exists:

```ts
  const canvasPoint = (event: PointerEvent | MouseEvent) => {
    const bounds = preview.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) * (preview.width / Math.max(1, bounds.width)),
      y: (event.clientY - bounds.top) * (preview.height / Math.max(1, bounds.height)),
    };
  };

  preview.addEventListener("pointerdown", (event) => {
    if (preview.hidden) return;
    const point = canvasPoint(event);
    const item = hitItem(point.x, point.y, previewItems);
    if (item) {
      state.selected = { kind: item.kind, id: item.id };
      const source =
        item.kind === "text"
          ? state.texts.find((entry) => entry.id === item.id)
          : state.stickers.find((entry) => entry.id === item.id);
      if (source) {
        drag = {
          kind: "item",
          id: item.id,
          itemKind: item.kind,
          startX: point.x,
          startY: point.y,
          originX: source.x,
          originY: source.y,
        };
        preview.setPointerCapture(event.pointerId);
      }
      refreshPhotoUi();
      syncEditors();
      scheduleRender();
      return;
    }
    const slot = previewSlots.find(
      (entry) =>
        point.x >= entry.x &&
        point.x <= entry.x + entry.w &&
        point.y >= entry.y &&
        point.y <= entry.y + entry.h,
    );
    if (slot) {
      state.selected = { kind: "slot", id: String(slot.index) };
      const plate = state.slots[slot.index];
      const photo = plate.photoId ? photoById(plate.photoId) : undefined;
      if (plate.photoId && photo) {
        const placement = coverPlacement(
          photo.bitmap.width,
          photo.bitmap.height,
          slot.w,
          slot.h,
          plate.zoom,
          0,
          0,
        );
        drag = {
          kind: "pan",
          slot: slot.index,
          startX: point.x,
          startY: point.y,
          panX: plate.panX,
          panY: plate.panY,
          overflowX: Math.max(0, placement.dw - slot.w),
          overflowY: Math.max(0, placement.dh - slot.h),
        };
        preview.setPointerCapture(event.pointerId);
      }
      refreshPhotoUi();
      syncEditors();
      scheduleRender();
      return;
    }
    state.selected = null;
    refreshPhotoUi();
    syncEditors();
    scheduleRender();
  });

  preview.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const point = canvasPoint(event);
    if (drag.kind === "item") {
      const item =
        drag.itemKind === "text"
          ? state.texts.find((entry) => entry.id === drag?.id)
          : state.stickers.find((entry) => entry.id === drag?.id);
      if (!item) return;
      item.x = clamp(drag.originX + (point.x - drag.startX) / preview.width, 0, 1);
      item.y = clamp(drag.originY + (point.y - drag.startY) / preview.height, 0, 1);
    } else {
      const plate = state.slots[drag.slot];
      if (drag.overflowX > 0) {
        plate.panX = clamp(drag.panX + (point.x - drag.startX) / (drag.overflowX / 2), -1, 1);
      }
      if (drag.overflowY > 0) {
        plate.panY = clamp(drag.panY + (point.y - drag.startY) / (drag.overflowY / 2), -1, 1);
      }
    }
    scheduleRender();
  });

  const endDrag = (event: PointerEvent) => {
    if (preview.hasPointerCapture(event.pointerId)) preview.releasePointerCapture(event.pointerId);
    drag = null;
  };
  preview.addEventListener("pointerup", endDrag);
  preview.addEventListener("pointercancel", endDrag);

  preview.addEventListener("dblclick", (event) => {
    const point = canvasPoint(event);
    const slot = previewSlots.find(
      (entry) =>
        point.x >= entry.x &&
        point.x <= entry.x + entry.w &&
        point.y >= entry.y &&
        point.y <= entry.y + entry.h,
    );
    if (slot) openPicker(slot.index);
  });
```

Text and sticker controls:

```ts
  const addText = () => {
    const text: CollageText = {
      id: nextId("text"),
      value: "Your text",
      x: 0.5,
      y: 0.5,
      sizeRatio: 0.09,
      fontFamily: "Georgia, 'Times New Roman', serif",
      fontWeight: 600,
      color: "#1b1916",
      background: null,
      paddingRatio: 0.3,
      rotation: 0,
    };
    state.texts.push(text);
    state.selected = { kind: "text", id: text.id };
    refreshPhotoUi();
    syncEditors();
    scheduleRender();
    qs<HTMLTextAreaElement>(host, "#text-value").focus();
    qs<HTMLTextAreaElement>(host, "#text-value").select();
  };

  const addSticker = (kind: "emoji" | "shape", glyph: string) => {
    const sticker: CollageSticker = {
      id: nextId("sticker"),
      kind,
      glyph,
      x: 0.5,
      y: 0.5,
      sizeRatio: 0.15,
      rotation: 0,
      color: "#6e221b",
    };
    state.stickers.push(sticker);
    state.selected = { kind: "sticker", id: sticker.id };
    refreshPhotoUi();
    syncEditors();
    scheduleRender();
  };
```

Export handling:

```ts
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const filled = filledSlots();
    if (filled === 0) return;
    const long = Number(longEdge.value) || 2560;
    let canvas: HTMLCanvasElement;
    try {
      canvas = renderCollage({ state, layout: getLayout(state.layoutId), longEdge: long }).canvas;
    } catch (error) {
      setStatus(status, "error", error instanceof Error ? error.message : "Could not prepare a canvas.");
      return;
    }
    const type = format.value;
    const qualityValue = type === "image/png" ? undefined : Number(quality.value) / 100;
    setStatus(status, "busy", "Encoding…");
    run.disabled = true;
    void canvasToBlob(canvas, type, qualityValue)
      .then((blob) => {
        resultBlob = blob;
        const size = outputSizeForRatio(state.ratio, long);
        meta.textContent = `${filled} of ${getLayout(state.layoutId).count} slots filled · ${size.width} × ${size.height} · ${formatBytes(blob.size)}`;
        download.hidden = false;
        setStatus(status, "ok", "Encoded. The file has no embedded metadata.");
      })
      .catch((error: unknown) => {
        setStatus(status, "error", error instanceof Error ? error.message : "Encoding failed.");
      })
      .finally(() => {
        run.disabled = filledSlots() === 0;
      });
  });

  download.addEventListener("click", () => {
    if (!resultBlob) return;
    const first = state.slots.map((slot) => photoById(slot.photoId)).find((photo): photo is CollagePhoto => Boolean(photo));
    const base = first ? stemName(first.name) : "collage";
    const extension = EXTENSIONS[resultBlob.type] ?? "png";
    downloadBlob(resultBlob, `${base}.${extension}`);
  });
```

Control wiring. Use `presentSelect` for the ratio, format, long edge, text font, and text weight selects. Populate ratio options before calling it:

```ts
  ratio.replaceChildren(
    ...ratioPresets.map((preset) => {
      const option = document.createElement("option");
      option.value = String(preset.ratio);
      option.textContent = preset.label;
      option.selected = Math.abs(preset.ratio - state.ratio) < 1e-3;
      return option;
    }),
  );
  presentSelect(ratio);
  presentSelect(qs<HTMLSelectElement>(host, "#text-font"));
  presentSelect(qs<HTMLSelectElement>(host, "#text-weight"));
  presentSelect(longEdge);

  ratio.addEventListener("change", () => {
    state.ratio = Number(ratio.value) || 1;
    scheduleRender();
  });

  qs<HTMLButtonElement>(host, "#swap-ratio").addEventListener("click", () => {
    const next = ratioPresets.find((preset) => Math.abs(preset.ratio - 1 / state.ratio) < 1e-3);
    if (!next) return;
    state.ratio = next.ratio;
    ratio.value = String(next.ratio);
    ratio.dispatchEvent(new Event("change", { bubbles: true }));
  });

  for (const [id, key, labelId] of [
    ["gap", "gap", "gap-val"],
    ["margin", "margin", "margin-val"],
    ["radius", "radius", "radius-val"],
    ["border-width", "borderWidth", "border-val"],
  ] as const) {
    const input = qs<HTMLInputElement>(host, `#${id}`);
    input.addEventListener("input", () => {
      state[key] = Number(input.value) / 100;
      qs<HTMLElement>(host, `#${labelId}`).textContent = `${input.value}%`;
      scheduleRender();
    });
  }

  qs<HTMLInputElement>(host, "#border-color").addEventListener("input", (event) => {
    state.borderColor = (event.target as HTMLInputElement).value;
    scheduleRender();
  });

  background.addEventListener("input", () => {
    state.background = background.value;
    scheduleRender();
  });

  const SWATCHES = ["#f4f0e7", "#ffffff", "#1b1916", "#6e221b", "#145232", "#d5cfc2", "#f3c6c1", "#c9d7c2"];
  const swatches = qs<HTMLElement>(host, "#swatches");
  swatches.replaceChildren(
    ...SWATCHES.map((colour) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "swatch";
      button.style.background = colour;
      button.title = colour;
      button.setAttribute("aria-label", `Background ${colour}`);
      button.addEventListener("click", () => {
        background.value = colour;
        state.background = colour;
        scheduleRender();
      });
      return button;
    }),
  );

  zoom.addEventListener("input", () => {
    const index = selectedSlotIndex();
    if (index === null) return;
    state.slots[index].zoom = Number(zoom.value) / 100;
    qs<HTMLElement>(host, "#zoom-val").textContent = `${zoom.value}%`;
    scheduleRender();
  });

  qs<HTMLButtonElement>(host, "#add-text").addEventListener("click", addText);
  qs<HTMLButtonElement>(host, "#delete-text").addEventListener("click", () => {
    const text = selectedText();
    if (!text) return;
    state.texts = state.texts.filter((item) => item.id !== text.id);
    state.selected = null;
    refreshPhotoUi();
    syncEditors();
    scheduleRender();
  });

  const bindTextInput = (id: string, update: (text: CollageText, input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) => void) => {
    const input = qs<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(host, `#${id}`);
    input.addEventListener("input", () => {
      const text = selectedText();
      if (!text) return;
      update(text, input);
      scheduleRender();
    });
    input.addEventListener("change", () => {
      const text = selectedText();
      if (!text) return;
      update(text, input);
      scheduleRender();
    });
  };

  bindTextInput("text-value", (text, input) => {
    text.value = input.value;
  });
  bindTextInput("text-font", (text, input) => {
    text.fontFamily = input.value;
  });
  bindTextInput("text-weight", (text, input) => {
    text.fontWeight = Number(input.value) || 600;
  });
  bindTextInput("text-size", (text, input) => {
    text.sizeRatio = Number(input.value) / 100;
    qs<HTMLElement>(host, "#text-size-val").textContent = `${input.value}%`;
  });
  bindTextInput("text-color", (text, input) => {
    text.color = input.value;
  });
  bindTextInput("text-rotation", (text, input) => {
    text.rotation = Number(input.value) || 0;
    qs<HTMLElement>(host, "#text-rotation-val").textContent = `${input.value}°`;
  });
  bindTextInput("text-plate-color", (text, input) => {
    text.background = input.value;
  });

  qs<HTMLInputElement>(host, "#text-plate").addEventListener("change", (event) => {
    const text = selectedText();
    if (!text) return;
    const checked = (event.target as HTMLInputElement).checked;
    text.background = checked ? qs<HTMLInputElement>(host, "#text-plate-color").value : null;
    qs<HTMLElement>(host, "#text-plate-wrap").hidden = !checked;
    scheduleRender();
  });

  const stickerGrid = qs<HTMLElement>(host, "#sticker-grid");
  const stickerChoices = [
    ...STICKERS.map((glyph) => ({ kind: "emoji" as const, glyph, label: glyph })),
    ...SHAPES.map((glyph) => ({ kind: "shape" as const, glyph, label: glyph })),
  ];
  stickerGrid.replaceChildren(
    ...stickerChoices.map((choice) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "sticker-pick";
      button.textContent = choice.kind === "emoji" ? choice.glyph : SHAPE_GLYPHS[choice.glyph];
      button.title = choice.label;
      button.setAttribute("aria-label", `Add ${choice.label} sticker`);
      button.addEventListener("click", () => addSticker(choice.kind, choice.glyph));
      return button;
    }),
  );

  qs<HTMLInputElement>(host, "#sticker-size").addEventListener("input", (event) => {
    const sticker = selectedSticker();
    if (!sticker) return;
    const input = event.target as HTMLInputElement;
    sticker.sizeRatio = Number(input.value) / 100;
    qs<HTMLElement>(host, "#sticker-size-val").textContent = `${input.value}%`;
    scheduleRender();
  });
  qs<HTMLInputElement>(host, "#sticker-rotation").addEventListener("input", (event) => {
    const sticker = selectedSticker();
    if (!sticker) return;
    const input = event.target as HTMLInputElement;
    sticker.rotation = Number(input.value) || 0;
    qs<HTMLElement>(host, "#sticker-rotation-val").textContent = `${input.value}°`;
    scheduleRender();
  });
  qs<HTMLInputElement>(host, "#sticker-color").addEventListener("input", (event) => {
    const sticker = selectedSticker();
    if (!sticker) return;
    sticker.color = (event.target as HTMLInputElement).value;
    scheduleRender();
  });
  qs<HTMLButtonElement>(host, "#duplicate-sticker").addEventListener("click", () => {
    const sticker = selectedSticker();
    if (!sticker) return;
    const copy: CollageSticker = { ...sticker, id: nextId("sticker"), x: clamp(sticker.x + 0.05, 0, 1), y: clamp(sticker.y + 0.05, 0, 1) };
    state.stickers.push(copy);
    state.selected = { kind: "sticker", id: copy.id };
    syncEditors();
    scheduleRender();
  });
  qs<HTMLButtonElement>(host, "#delete-sticker").addEventListener("click", () => {
    const sticker = selectedSticker();
    if (!sticker) return;
    state.stickers = state.stickers.filter((item) => item.id !== sticker.id);
    state.selected = null;
    syncEditors();
    scheduleRender();
  });

  quality.addEventListener("input", () => {
    qs<HTMLElement>(host, "#quality-val").textContent = `${quality.value}%`;
  });
  longEdge.addEventListener("change", () => scheduleRender());
```

Wire the remaining buttons and initialize:

```ts
  qs<HTMLButtonElement>(host, "#pick").addEventListener("click", () => openPicker(null));
  qs<HTMLButtonElement>(host, "#add-photos").addEventListener("click", () => openPicker(null));
  qs<HTMLButtonElement>(host, "#choose-again").addEventListener("click", () => openPicker(null));

  void supportedImageTypes().then((types) => {
    format.replaceChildren(
      ...types.map((type) => {
        const option = document.createElement("option");
        option.value = type;
        option.textContent = LABELS[type] ?? type;
        if (type === "image/webp" || (type === "image/jpeg" && !types.includes("image/webp"))) {
          option.selected = true;
        }
        return option;
      }),
    );
    presentSelect(format);
    const lossless = format.value === "image/png";
    quality.disabled = lossless;
    qualityField.hidden = lossless;
  });

  format.addEventListener("change", () => {
    const lossless = format.value === "image/png";
    quality.disabled = lossless;
    qualityField.hidden = lossless;
  });

  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    for (const photo of state.photos) photo.bitmap.close();
  });

  renderLayoutPicker();
  refreshPhotoUi();
  syncEditors();
  scheduleRender();
```

- [ ] **Step 5: Add the editor styles**

Append to `src/styles.css` before the `@media (max-width: 800px)` block:

```css
.layout-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 0 0 10px;
}

.layout-tab {
  min-height: 32px;
  padding: 2px 10px;
  border: 1px solid var(--line);
  background: transparent;
  font-family: var(--mono);
  font-size: 0.72rem;
}

.layout-tab[aria-pressed="true"] {
  background: var(--ink);
  color: var(--raised);
  border-color: var(--ink);
}

.layout-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  max-height: 280px;
  margin: 0 0 12px;
  overflow: auto;
  padding-right: 2px;
}

.layout-thumb {
  min-height: 0;
  padding: 4px;
  border: 1px solid var(--line);
  background: var(--bg);
  border-radius: 0;
}

.layout-thumb[aria-pressed="true"] {
  border-color: var(--ink);
  outline: 2px solid var(--ink);
  outline-offset: 1px;
}

.layout-shape {
  position: relative;
  display: block;
  aspect-ratio: 1;
  background: var(--mat);
}

.layout-shape > span {
  position: absolute;
  background: var(--raised);
}

.slot-list,
.unused-list,
.sticker-grid,
.swatches {
  list-style: none;
  margin: 0 0 12px;
  padding: 0;
}

.slot-list {
  display: grid;
  gap: 6px;
}

.slot-list li {
  display: grid;
  grid-template-columns: auto 36px minmax(0, 1fr) auto auto;
  gap: 6px;
  align-items: center;
  padding: 4px;
  border: 1px solid var(--line);
  background: var(--bg);
  cursor: grab;
}

.slot-list li[aria-current="true"] {
  border-color: var(--ink);
  box-shadow: inset 0 0 0 1px var(--ink);
}

.slot-index {
  font-family: var(--mono);
  font-size: 0.7rem;
  color: var(--muted);
}

.slot-thumb {
  width: 36px;
  height: 36px;
  object-fit: cover;
  background: var(--stage);
}

.slot-thumb.empty {
  display: block;
  border: 1px dashed var(--line);
}

.slot-name,
.unused-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.8rem;
}

.slot-action {
  min-height: 32px;
  padding: 2px 8px;
  font-family: var(--mono);
  font-size: 0.68rem;
}

.unused-list {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.unused-list li {
  display: grid;
  justify-items: center;
  gap: 4px;
  padding: 6px 4px;
  border: 1px solid var(--line);
  background: var(--bg);
  text-align: center;
}

.unused-list button {
  min-height: 30px;
  padding: 2px 6px;
  font-family: var(--mono);
  font-size: 0.65rem;
}

.sticker-grid {
  display: grid;
  grid-template-columns: repeat(8, minmax(0, 1fr));
  gap: 4px;
}

.sticker-pick {
  min-height: 36px;
  padding: 0;
  border: 1px solid var(--line);
  background: var(--bg);
  font-size: 1.1rem;
  line-height: 1;
}

.swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.swatch {
  width: 28px;
  height: 28px;
  min-height: 0;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: 0;
}
```

- [ ] **Step 6: Run the catalog test and typecheck**

Run: `node --experimental-strip-types --test test/catalog.test.ts test/layouts.test.ts test/collage.test.ts`
Expected: PASS.

Run: `npm run typecheck`
Expected: PASS.

- [ ] **Step 7: Smoke-test in the browser**

Run: `npm run dev`, open `http://127.0.0.1:5173/offline-tools/image/collage/`, add at least two photos, switch between counts and asymmetric layouts, change ratio/background/border, then encode and download. Confirm the downloaded image matches the preview (minus selection outline).

- [ ] **Step 8: Commit**

```bash
git add src/catalog.ts src/entries/collage.ts src/tools/collage.ts src/styles.css image/collage/index.html vite.config.ts README.md test/catalog.test.ts
git commit -m "Add the collage editor tool."
```

---

### Task 4: Polish, accessibility, and full verification

**Files:**
- Modify: `src/tools/collage.ts` only if the smoke test reveals issues.
- Modify: `src/styles.css` for narrow-screen balance.

**Interfaces:**
- Consumes: Task 3 editor.
- Produces: verified, accessible tool.

- [ ] **Step 1: Check narrow layout**

At widths under 800px the existing media query stacks the bench; confirm the layout grid still shows four columns, the sticker grid does not overflow, and the slot rows remain usable. Adjust only if needed, for example:

```css
@media (max-width: 800px) {
  .layout-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); max-height: 220px; }
  .sticker-grid { grid-template-columns: repeat(10, minmax(0, 1fr)); }
}
```

- [ ] **Step 2: Verify keyboard and labels**

Tab through the editor: every button has visible focus, layout thumbnails announce their labels, the canvas has an aria-label, and the status line announces results. Add `aria-label` to the layout grid if the count tabs alone are not clear.

- [ ] **Step 3: Run the full suite**

Run: `npm test`
Expected: all tests pass.

Run: `npm run typecheck`
Expected: PASS.

- [ ] **Step 4: Build check**

Run: `npm run build`
Expected: TypeScript and Vite build pass. (The asset sync step may download model files on a fresh checkout; that is expected.)

- [ ] **Step 5: Commit any polish**

```bash
git add src/styles.css src/tools/collage.ts
git commit -m "Polish collage editor layout and accessibility."
```

---

## Self-Review

- Spec coverage: layout templates (Task 1), one canvas renderer for preview/export (Task 2), editor controls and export (Task 3), accessibility/responsive verification (Task 4). Text and stickers are implemented in Task 3 with their control sections.
- Placeholder scan: no TBD/TODO steps; every code step includes concrete code.
- Type consistency: `CollageState`, `PlatePhoto`, `ItemBounds`, `SlotBounds`, `renderCollage`, `assignPhotos`, `changeLayout`, `swapSlots`, `unusedPhotos`, `firstEmptySlot`, `createCollageState` are introduced in Task 2 and used unchanged in Task 3.
