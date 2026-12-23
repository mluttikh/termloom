// scripts/bench.mjs must run at every size, not only the large one that perf.test.mjs times.
import { test } from "node:test";
import assert from "node:assert/strict";
import { measure } from "../../scripts/bench.mjs";
import { SIZES } from "./fixtures/synthetic.mjs";

test("the timings can be made for a small project", () => {
  const got = measure(SIZES.small);
  assert.deepEqual(Object.entries(got).filter(([, ms]) => !Number.isFinite(ms)), []);
});
