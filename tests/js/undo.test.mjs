// Undoing what is in several files at once (undo.js): together, and without leaving anything that points to nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { canUndo, forget, remember, remembered, undoSet } from "../../src/termloom/editor/undo.js";

/** "pallet: vehicle" describes pallet and refers to vehicle. */
const parts = (text) => { const [has, uses = ""] = text.split(":"); return { has: new Set([has.trim()]), uses: new Set(uses.split(" ").filter(Boolean)) }; };
const set = (start, files) => undoSet(start, new Map(Object.entries(files).map(([p, [was, now]]) => [p, { was, now }])), parts).sort();

test("a rename without a trace goes back as a whole, from its new file and from its old one's users", () => {
  const files = { "pallet": ["pallet:", null], "load-pallet": [null, "load-pallet:"], "euro": ["euro: pallet", "euro: load-pallet"], "other": ["other: x", "other: y"] };
  assert.deepEqual(set("load-pallet", files), ["euro", "load-pallet", "pallet"]);
  assert.deepEqual(set("euro", files), ["euro", "pallet"]); // what it needs comes back
  assert.deepEqual(set("other", files), ["other"]);
});

test("a move goes back in both files, and a change of one file alone", () => {
  assert.deepEqual(set("a/box", { "a/box": ["box:", null], "b/box": [null, "box:"], "crate": ["crate: box", "crate: box x"] }), ["a/box", "b/box"]);
});

test("what was done is remembered until it is let go, and can be undone while its files are as it left them", () => {
  const kept = {}, store = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; }, removeItem: (k) => { delete kept[k]; } };
  const done = { label: "Merge", back: "", files: [{ path: "a", before: "1", after: null }, { path: "b", before: null, after: "2" }] };
  remember(store, done);
  assert.deepEqual(JSON.parse(Object.values(kept)[0]), [done]);
  const now = { b: "2" };
  assert.equal(canUndo(done, (p) => now[p] ?? null), true);
  now.b = "3";
  assert.equal(canUndo(done, (p) => now[p] ?? null), false);
  forget(store, () => false);
  assert.deepEqual(remembered(store), []);
});
