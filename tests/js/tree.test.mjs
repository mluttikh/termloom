// The sidebar tree: which rows it shows, and which part of them is drawn.
import { test } from "node:test";
import assert from "node:assert/strict";
import { countBelow, treeRows, visibleRange, pathsTo } from "../../src/termloom/editor/tree.js";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { SETTINGS, syntheticFiles } from "./fixtures/synthetic.mjs";

const tree = { a: ["b", "c"], b: ["d"], c: ["d"], d: ["e"], e: [] };
const kids = (v) => tree[v] || [];
const show = (rows) => rows.map((r) => `${"  ".repeat(r.depth)}${r.v}${r.again ? "*" : ""}${r.kids && !r.open ? "+" : ""}`);

test("a tree shows each open branch, and a term with two parents under both", () => {
  assert.deepEqual(show(treeRows(["a"], kids, () => true)), ["a", "  b", "    d", "      e", "  c", "    d*"]);
  assert.deepEqual(show(treeRows(["a"], kids, (v) => v !== "b")), ["a", "  b+", "  c", "    d", "      e"]);
  assert.deepEqual(show(treeRows(["a"], kids, () => false)), ["a+"]);
});

test("a loop in the hierarchy ends the branch", () => {
  const loop = { x: ["y"], y: ["z"], z: ["x", "y"] };
  assert.deepEqual(show(treeRows(["x"], (v) => loop[v], () => true)), ["x", "  y", "    z"]);
});

test("what is below a term counts every level, a term with two places once, and a loop ends", () => {
  const kids = { a: ["b", "c"], b: ["d", "e"], c: ["d"], d: [], e: [], x: ["y"], y: ["x"] };
  assert.equal(countBelow("a", (v) => kids[v]), 4);
  assert.equal(countBelow("d", (v) => kids[v]), 0);
  assert.equal(countBelow("x", (v) => kids[v]), 1);
});

test("only the rows in view are drawn, and a few more", () => {
  assert.deepEqual(visibleRange(0, 260, 26, 20000), [0, 18]);
  assert.deepEqual(visibleRange(26000, 260, 26, 20000), [992, 1018]);
  assert.deepEqual(visibleRange(0, 260, 26, 3), [0, 3]);
});

test("the paths down to a term, for breadcrumbs", () => {
  const up = { e: ["d"], d: ["b", "c"], b: ["a"], c: ["a"], a: [] };
  assert.deepEqual(pathsTo("e", (v) => up[v]), [["a", "b", "d", "e"], ["a", "c", "d", "e"]]);
  assert.deepEqual(pathsTo("a", (v) => up[v]), [["a"]]);
  assert.deepEqual(pathsTo("x", (v) => ({ x: ["y"], y: ["x"] })[v]), [["y", "x"]]);
});

test("the rows of a big vocabulary are worked out within a frame", () => {
  const V = new Vocabulary(SETTINGS, syntheticFiles(20000, 0, 0));
  const t0 = performance.now();
  const rows = treeRows(V.roots("m"), (v) => V.childrenOf(v), () => true);
  const took = performance.now() - t0;
  assert.equal(rows.filter((r) => !r.again).length, 20000);
  assert.ok(took < 400, `${took.toFixed(0)} ms`); // the first time, with sorting; see the tree budget in perf
});
