// The editors of the data beside this one (beside.js): the address of a table or column in one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { expand } from "../../src/termloom/editor/beside.js";

test("a template's variables are filled in, safe for an address", () => {
  assert.equal(expand("http://127.0.0.1:8765/#/at/{place}", { place: "mart.fct_stock.on hand&x" }), "http://127.0.0.1:8765/#/at/mart.fct_stock.on%20hand%26x");
  assert.equal(expand("/e#n={name}&d={other}", { name: "{other}" }), "/e#n=%7Bother%7D&d=");
});
