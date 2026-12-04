import assert from "node:assert/strict";
import test from "node:test";
import { categories, tools } from "../src/catalog.ts";

test("every tool sits in a known category and a unique path", () => {
  const ids = new Set<string>();
  const hrefs = new Set<string>();
  const categoryIds = new Set(categories.map((category) => category.id));
  assert.equal(categoryIds.size, categories.length);
  for (const tool of tools) {
    assert.equal(ids.has(tool.id), false, tool.id);
    assert.equal(hrefs.has(tool.href), false, tool.href);
    assert.equal(categoryIds.has(tool.category), true, tool.category);
    assert.equal(tool.href.endsWith("/"), true);
    assert.equal(tool.summary.length > 20, true);
    ids.add(tool.id);
    hrefs.add(tool.href);
  }
  assert.equal(tools.length, 8);
});
