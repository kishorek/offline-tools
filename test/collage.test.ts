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
