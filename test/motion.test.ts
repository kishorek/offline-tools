import assert from "node:assert/strict";
import test from "node:test";
import { regionRectAt, smoothstep } from "../src/lib/motion.ts";

test("tracks ease between keyframes and static boxes stay put", () => {
  assert.equal(smoothstep(0), 0);
  assert.equal(smoothstep(1), 1);
  assert.equal(smoothstep(0.5), 0.5);
  assert.ok(Math.abs(smoothstep(0.25) - 0.15625) < 1e-6);
  const midway = regionRectAt(
    {
      keyframes: [
        { t: 0, rect: { x: 0, y: 0, w: 0.2, h: 0.2 } },
        { t: 1, rect: { x: 0.4, y: 0.2, w: 0.2, h: 0.2 } },
      ],
    },
    0.5,
  );
  assert.equal(midway.x, 0.2);
  assert.equal(midway.y, 0.1);
  const early = regionRectAt(
    {
      keyframes: [
        { t: 0, rect: { x: 0, y: 0, w: 0.2, h: 0.2 } },
        { t: 1, rect: { x: 0.4, y: 0, w: 0.2, h: 0.2 } },
      ],
    },
    0.25,
  );
  assert.ok(Math.abs(early.x - 0.4 * 0.15625) < 1e-6);
  assert.deepEqual(regionRectAt({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }, 4), {
    x: 0.1,
    y: 0.2,
    w: 0.3,
    h: 0.4,
  });
});
