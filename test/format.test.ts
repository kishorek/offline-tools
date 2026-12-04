import assert from "node:assert/strict";
import test from "node:test";
import { fitLongestEdge } from "../src/lib/image.ts";
import { formatBytes, stemName } from "../src/lib/format.ts";
import { normalizeRect, rectFromPercent } from "../src/lib/regions.ts";
import { cuesFromChunks, formatSrtTimestamp, toSrt } from "../src/lib/srt.ts";
import { encodeWav } from "../src/lib/wav.ts";

test("formatBytes uses KB and MB", () => {
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(2.5 * 1024 * 1024), "2.5 MB");
});

test("stemName drops the extension and any directory", () => {
  assert.equal(stemName("photos/holiday.JPEG"), "holiday");
  assert.equal(stemName("voice"), "voice");
});

test("fitLongestEdge leaves smaller images alone", () => {
  assert.deepEqual(fitLongestEdge(800, 400, 1280), { width: 800, height: 400 });
  assert.deepEqual(fitLongestEdge(4000, 2000, 1000), { width: 1000, height: 500 });
});

test("normalizeRect rejects a tiny drag", () => {
  assert.equal(normalizeRect(0.1, 0.1, 0.105, 0.5), null);
  assert.deepEqual(normalizeRect(0.8, 0.2, 0.2, 0.6), { x: 0.2, y: 0.2, w: 0.6, h: 0.4 });
});

test("rectFromPercent clamps to the frame", () => {
  assert.deepEqual(rectFromPercent(90, 10, 40, 20), { x: 0.9, y: 0.1, w: 0.1, h: 0.2 });
});

test("srt timestamps and cues", () => {
  assert.equal(formatSrtTimestamp(61.25), "00:01:01,250");
  const srt = toSrt(cuesFromChunks([
    { text: " Hello", timestamp: [0, 1.5] },
    { text: "   ", timestamp: [1.5, 2] },
    { text: "there", timestamp: [2, null] },
  ]));
  assert.match(srt, /^1\n00:00:00,000 --> 00:00:01,500\nHello\n\n2\n00:00:02,000 --> 00:00:04,000\nthere\n$/);
});

test("wav header is mono 16-bit at the requested rate", async () => {
  const blob = encodeWav(new Float32Array([0, 0.5, -1]), 48000);
  const bytes = new DataView(await blob.arrayBuffer());
  assert.equal(String.fromCharCode(bytes.getUint8(0), bytes.getUint8(1), bytes.getUint8(2), bytes.getUint8(3)), "RIFF");
  assert.equal(bytes.getUint16(22, true), 1);
  assert.equal(bytes.getUint32(24, true), 48000);
  assert.equal(bytes.getUint16(34, true), 16);
  assert.equal(blob.size, 44 + 6);
});
