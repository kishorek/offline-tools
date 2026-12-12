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
