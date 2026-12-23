import { test } from "node:test";
import assert from "node:assert/strict";
import { toCsv, parseCsv } from "../../src/termloom/editor/workbook.js";

test("CSV: no cell starts a formula, and every text reads back exactly", () => {
  const texts = ["=HYPERLINK(1)", "+31", "-20 degrees", "@home", "'=quoted", "''-twice", "'plain", "it's = fine", "\t=x", 'a "b", c', ""];
  const csv = toCsv({ columns: ["a", "b"], rows: texts.map((t) => [t, "x"]) });
  assert.ok(!/^\ufeff?"?[=+\-@\t]/m.test(csv), csv);
  assert.deepEqual(parseCsv(csv).slice(1).map((r) => r[0]), texts);
});
