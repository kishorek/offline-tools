import assert from "node:assert/strict";
import test from "node:test";
import { gainAt } from "../src/lib/gain.ts";
import {
  anchorOrigin,
  centeredCropNorm,
  clampCrop,
  evenSize,
  intersectRects,
  isRightAngle,
  outputSize,
  placedRect,
  regionActive,
  rotatedSize,
  scaledSize,
  strengthPx,
  toOutputRect,
} from "../src/lib/geometry.ts";
import { applyFilter, applyTone, tonePixel } from "../src/lib/tone.ts";
import { NEUTRAL_ADJUST } from "../src/lib/tone.ts";

function close(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} vs ${expected}`);
}

test("centered crop matches a square and a wide frame", () => {
  const square = centeredCropNorm(1000, 1000, 16 / 9);
  close(square.w, 1);
  close(square.h, 9 / 16);
  close(square.y, (1 - 9 / 16) / 2);
  const story = centeredCropNorm(1000, 1000, 9 / 16);
  close(story.h, 1);
  close(story.w, 9 / 16);
  assert.deepEqual(centeredCropNorm(400, 200, null), { x: 0, y: 0, w: 1, h: 1 });
});

test("crop clamp and intersection stay inside the frame", () => {
  const crop = clampCrop({ x: -0.2, y: 0.2, w: 2, h: 0.5 }, 0.05);
  assert.equal(crop.x, 0);
  assert.equal(crop.w, 1);
  assert.equal(crop.h, 0.5);
  const hit = intersectRects({ x: 0.2, y: 0.2, w: 0.4, h: 0.4 }, { x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
  assert.ok(hit);
  close(hit.w, 0.35);
  const mapped = toOutputRect(hit, { x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
  close(mapped.x, 0);
  close(mapped.w, 0.7);
  assert.equal(intersectRects({ x: 0, y: 0, w: 0.1, h: 0.1 }, { x: 0.5, y: 0.5, w: 0.1, h: 0.1 }), null);
});

test("resize math keeps the longest-edge downscale and the box", () => {
  assert.deepEqual(scaledSize(2000, 1000, 1000, 100), { width: 1000, height: 500 });
  assert.deepEqual(scaledSize(400, 200, 1000, 100), { width: 400, height: 200 });
  assert.deepEqual(outputSize(400, 200, "percent", 1280, 200, 10, 10), { width: 800, height: 400 });
  assert.deepEqual(outputSize(400, 200, "box", null, 100, 300, 300), { width: 300, height: 300 });
  const contain = placedRect(100, 50, 100, 100, "contain");
  close(contain.dw, 100);
  close(contain.dh, 50);
  close(contain.dy, 25);
  const cover = placedRect(100, 50, 100, 100, "cover");
  close(cover.sw, 50);
  close(cover.sx, 25);
  assert.deepEqual(rotatedSize(100, 40, 90), { width: 40, height: 100 });
  assert.equal(isRightAngle(180), true);
  assert.equal(isRightAngle(45), false);
  assert.equal(evenSize(181), 182);
  assert.equal(strengthPx(26, 720), 26);
  assert.equal(strengthPx(26, 360), 13);
});

test("anchors and the audio envelope", () => {
  const origin = anchorOrigin(200, 100, 20, 10, "bottom-right", 0.1);
  close(origin.x, 160);
  close(origin.y, 80);
  assert.equal(gainAt(1, 10, 1, 0, 0), 1);
  assert.equal(gainAt(1, 10, 0.5, 2, 0), 0.25);
  assert.equal(gainAt(10, 10, 1, 0, 2), 0);
  assert.equal(gainAt(9, 10, 1, 0, 2), 0.5);
  assert.equal(regionActive(1, 2, 1.5), true);
  assert.equal(regionActive(1, 2, 3), false);
});

test("neutral tone is unchanged and filters move known pixels", () => {
  assert.deepEqual(tonePixel(128, 128, 128, NEUTRAL_ADJUST), { r: 128, g: 128, b: 128 });
  const brighter = tonePixel(20, 20, 20, { ...NEUTRAL_ADJUST, brightness: 100 });
  assert.ok(brighter.r > 20);
  const data = new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 255]);
  applyFilter(data, 2, 1, "grayscale", 1);
  assert.equal(data[0], data[1]);
  assert.equal(data[1], data[2]);
  const flat = new Uint8ClampedArray(4 * 9);
  for (let i = 0; i < flat.length; i += 4) {
    flat[i] = 100;
    flat[i + 1] = 100;
    flat[i + 2] = 100;
    flat[i + 3] = 255;
  }
  applyFilter(flat, 3, 3, "sharpen", 1);
  assert.equal(flat[4], 100);
  const tone = new Uint8ClampedArray([10, 20, 30, 255]);
  applyTone(tone, NEUTRAL_ADJUST);
  assert.equal(tone[0], 10);
  const poster = new Uint8ClampedArray([128, 128, 128, 255]);
  applyFilter(poster, 1, 1, "posterize", 1);
  assert.notEqual(poster[0], 128);
});
