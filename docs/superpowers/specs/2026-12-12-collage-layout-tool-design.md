# Collage layout tool — design

## Summary

Add a ninth tool to Offline Tools: **Collage**, an in-browser photo layout editor under the Image group. It arranges several photos into grid and asymmetric templates, with border, ratio, background, text, and sticker controls, then exports a metadata-free image. Nothing is uploaded.

## Goals

- Let a person add several photos at once and fill a chosen layout in order.
- Cover the layout patterns shown in the reference app: 1–7 photos, symmetric grids, and asymmetric mixes (big left/right column, big top/bottom row, strip rows/columns).
- Provide the reference editor's control groups: Layout, Border, Ratio, Background, Text, Sticker, plus export.
- Keep preview and export identical by using one canvas renderer.
- Reuse the existing editor shell, `bench` layout, form controls, status line, and encoding helpers.

## Non-goals

- Freeform drag-and-drop slot geometry (slots come from fixed templates).
- Locked/paid layouts. Every layout is available.
- Cloud sync, accounts, or server processing.
- Animated stickers or video.
- Importing custom sticker image files (first version uses emoji and built-in vector shapes).

## User experience

### Entry

Add a catalog row under Image:

- Name: **Collage**
- Summary: "Arrange photos into grid and asymmetric layouts, add borders, text, and stickers, then save."
- Engine: "Browser canvas"
- Privacy: "The photos stay in this tab. Layout, text, stickers, and export are drawn on a canvas here. Nothing is uploaded."
- Path: `image/collage/`

### Editor layout

Use the existing editor shell (`bench`) with a dark stage on the left and the controls form on the right. On narrow screens the controls stack below the stage, as with Image lab.

The stage holds:

- A drop zone before any photos are added ("Drop photos. Choose a layout, then save the collage." plus a "Choose photos" button).
- A preview canvas with the selected layout and overlays.
- A meta line showing photo count, output ratio, and export dimensions.

The controls contain collapsible sections (`details.fold`), with Layout open first:

1. **Layout** — count tabs `All, 1, 2, …, 7` and a thumbnail grid of templates. Each thumbnail is a button rendered from the template's slot rects, with a visible selected state and an accessible label ("3 photos, wide left, two stacked right").
2. **Photos** — "Choose photos" (multi-select), per-slot thumbnail rows with drag handles, replace/remove actions, a zoom slider for the selected slot, an "Unused photos" tray with assign/delete actions, and a hint that tapping a slot selects it.
3. **Border** — gap between cells, outer margin, corner radius, border width, border colour. Values are percentages of the output's short edge, so they scale with export size.
4. **Ratio** — presets: 1:1, 3:4, 4:5, 9:16, 16:9, 3:2, 2:3. A "Swap" button flips between portrait and landscape variants of the current ratio.
5. **Background** — colour picker plus a short swatch row.
6. **Text** — "Add text" button; list of text items. Selected item exposes content, font family, weight, size, colour, rotation, background plate toggle/colour, and delete. Drag on the canvas to position.
7. **Sticker** — emoji palette (roughly 24 common glyphs) and shape palette (heart, star, circle, square, triangle). Placing one adds it centered and selects it. Selected sticker exposes size, rotation, colour (shapes), duplicate, and delete. Drag on the canvas to position.
8. **Export** — format (JPEG/WebP/PNG/AVIF where supported), quality slider for lossy formats, long-edge select (1280/1920/2560/3200), Encode, and Download.

The primary actions stay sticky at the bottom, following Image lab: **Encode**, **Choose other photos**, **Download**.

### Photo flow

- Choosing or dropping files appends them in file order.
- Each new photo fills the first empty slot. Photos beyond the current slot count wait in the tray.
- Selecting a slot and choosing a file replaces that slot's photo. The previous photo stays in the tray if no other slot uses it.
- Removing a slot photo leaves the photo in the tray.
- Dragging one slot thumbnail row onto another swaps their photos.
- Tapping an unused photo assigns it to the selected slot, or the first empty slot when none is selected.
- Changing layout preserves photos by slot index. Extra photos move to the tray; empty slots stay empty. Photos are never deleted by a layout change.

### Canvas interaction

A single pointer handler on the preview canvas:

1. Hit-test stickers and text from topmost to bottommost. A hit selects and begins dragging that item.
2. Otherwise hit-test slots. A hit selects the slot; dragging with a photo pans the photo within the slot.
3. A miss clears the selection.

Dragging updates normalized positions and re-renders on the next animation frame. Selections are drawn as an accent outline. Text and stickers are clamped so their centre remains inside the canvas. Panning is clamped by the photo's cover overflow.

Double-clicking a filled slot opens the file picker to replace it.

## Architecture

### Files

- `src/lib/layouts.ts` — template data and pure helpers.
- `src/lib/collage.ts` — collage state types, drawing, hit-testing bounds, and export sizing.
- `src/tools/collage.ts` — DOM shell, state, event wiring, encoding/download.
- `src/entries/collage.ts` — mounts `getTool("collage")`.
- `image/collage/index.html` — page entry.
- `src/catalog.ts` — new tool entry.
- `vite.config.ts` — register the new HTML page.
- `test/layouts.test.ts` — template and geometry tests.
- `test/catalog.test.ts` — update the total tool count from 8 to 9.

### Layout model

```ts
type SlotRect = { x: number; y: number; w: number; h: number }; // unit square

type LayoutTemplate = {
  id: string;
  count: number;          // 1..7
  label: string;          // accessible description
  slots: SlotRect[];       // length === count, non-overlapping, covers the unit square
};
```

Templates are grouped by `count`. `layoutsFor(count | "all")` filters them. Thumbnails are drawn from the same rects, so template data has one source of truth.

Initial template set (at least):

| Count | Templates |
| --- | --- |
| 1 | Full frame |
| 2 | Two columns, two rows, wide left + narrow right, narrow left + wide right |
| 3 | Three columns, three rows, tall left + two stacked right, wide top + two bottom |
| 4 | 2×2, four columns, four rows, tall left + three stacked right, wide top + three bottom |
| 5 | Five columns, five rows, two top + three bottom, three top + two bottom, wide left + 2×2 right |
| 6 | 3×2, 2×3, six columns, six rows, wide left + five rows right |
| 7 | Seven columns, seven rows, three top + four bottom, four top + three bottom |

All templates must pass the geometry test below. Templates may reuse a helper that builds strips or grids so the set stays maintainable.

### Collage state

```ts
type Photo = { id: string; bitmap: ImageBitmap; name: string };

type PlatePhoto = {
  photoId: string | null;
  zoom: number;      // 1..4, cover multiplier
  panX: number;      // -1..1 of available overflow
  panY: number;
};

type TextItem = {
  id: string;
  value: string;
  x: number;         // centre, 0..1 of canvas
  y: number;
  sizeRatio: number; // cap height relative to short edge
  fontFamily: string;
  fontWeight: number;
  color: string;
  background: string | null;
  paddingRatio: number;
  rotation: number;  // degrees
};

type StickerItem = {
  id: string;
  kind: "emoji" | "shape";
  glyph: string;     // emoji or shape id
  x: number;
  y: number;
  sizeRatio: number;
  rotation: number;
  color: string;     // shapes only
};

type CollageState = {
  layoutId: string;
  ratio: number;        // width / height
  background: string;
  gap: number;
  margin: number;
  radius: number;
  borderWidth: number;
  borderColor: string;
  photos: Photo[];
  slots: PlatePhoto[];  // length === layout.count
  texts: TextItem[];
  stickers: StickerItem[];
  selected: { kind: "slot" | "text" | "sticker"; id: string } | null;
};
```

`slots[i].photoId` references `photos`. Photos not referenced by any slot are "unused" and appear in the tray.

Bitmap lifecycle: close a bitmap only when the photo is removed from `photos` and unreferenced. On page teardown/`pagehide`, close all bitmaps.

### Rendering

`renderCollage(state, layout, maxEdge | null): { canvas, bounds }`:

1. Compute output size from `ratio` and the long edge (or the full export edge when `maxEdge` is null). The preview passes a cap so large photos stay responsive.
2. Fill the background.
3. Inset the unit square by `margin`; for each slot, inset by `gap / 2` on each side so gaps are uniform.
4. Clip a rounded rectangle, draw the assigned photo with **cover** placement multiplied by `zoom`, offset by `panX/panY` within the cover overflow, with high-quality smoothing.
5. Stroke the border inside the clip.
6. Draw text items in order: multi-line, centred on `x,y`, with optional background plate.
7. Draw stickers in order: emoji via `fillText`; shapes via vector paths (`heart`, `star`, `circle`, `square`, `triangle`).
8. Draw selection outlines for the selected slot/item (preview only).
9. Return the canvas plus computed item bounds used for hit-testing.

`coverPlacement(sourceW, sourceH, destW, destH, zoom, panX, panY)` is a pure helper in `src/lib/layouts.ts` and is unit-tested.

### Export

- `Encode` renders at the chosen long edge with `maxEdge = null`, encodes with `canvasToBlob` using the selected MIME type and quality, then shows a preview of the encoded bitmap and enables Download.
- PNG ignores quality, matching Image lab.
- The download filename comes from the first assigned photo's stem when available, otherwise `collage`; extension follows the actual blob type.
- Export is disabled when no slot has a photo.

### Error handling

- Non-image files are rejected through the existing `bindFileInput`/`bindDrop` reject callback with the standard message.
- A failed `createImageBitmap` sets an inline error and leaves the current state untouched.
- Encoding failures set the status line to the error message and re-enable Encode.
- Missing slot photos draw as the background/border colour, so a partial collage is still valid.
- The tool never throws from pointer handlers; out-of-range values are clamped before state updates.

### Accessibility

- Layout thumbnails are real buttons with descriptive `aria-label`s and `aria-pressed`.
- The preview canvas gets a descriptive `aria-label` with photo count, layout label, and dimensions.
- All controls are labelled and remain usable by keyboard; native inputs are used throughout.
- Status messages continue to use `role="status"`.
- Colour is never the only selection cue; selected layout buttons and items also expose state.

## Testing

New `test/layouts.test.ts`:

- Every template has `count === slots.length` and `count` between 1 and 7.
- Every slot rect is inside `[0,1]`.
- No two slot rects overlap (area intersection tolerance).
- Union coverage is approximately 1.
- `layoutsFor("all")` returns every template; `layoutsFor(n)` returns only that count.
- `coverPlacement` fills the destination at zoom 1, stays centred with zero pan, and clamps offsets to the overflow.
- Output sizing preserves the requested ratio for portrait, landscape, and square cases.

Update `test/catalog.test.ts` for 9 tools.

Existing `npm test`, `npm run typecheck`, and `npm run build` must pass.

## Implementation order

1. Layout templates and pure helpers with tests.
2. Collage renderer against the state model, verified in the browser preview.
3. Tool UI shell, file intake, layout picker, and preview.
4. Slot selection/panning, text, stickers, and keyboard-accessible controls.
5. Export wiring, catalog/page registration, README row, and final verification.
