import { test } from "node:test";
import assert from "node:assert/strict";
import { workingDays, waitingItems } from "../../src/termloom/editor/waiting.js";

test("working days, as waiting.py counts them", () => {
  assert.equal(workingDays("2026-01-05", "2026-01-05"), 0);
  assert.equal(workingDays("2026-01-05", "2026-01-09"), 4);
  assert.equal(workingDays("2026-01-05", "2026-01-11"), 4);
  assert.equal(workingDays("2026-01-05", "2026-01-12"), 5);
  assert.equal(workingDays("2026-01-10", "2026-01-12"), 1);
  assert.equal(workingDays("2026-01-05T09:00:00Z", "2026-02-02"), 20);
});

test("what waits, longest first: decided suggestions and drafts don't", () => {
  const issues = [
    { number: 1, title: "[Change] Truck", created_at: "2026-01-05T09:00:00Z", labels: [{ name: "feedback" }, { name: "module:fleet" }] },
    { number: 2, title: "Accepted", created_at: "2026-01-05T09:00:00Z", labels: ["feedback", "accepted"] },
    { number: 3, title: "A pull request", created_at: "2026-01-05T09:00:00Z", pull_request: {}, labels: [] },
  ];
  const pulls = [{ number: 4, title: "Define Lorry", created_at: "2026-01-06T09:00:00Z" }, { number: 5, draft: true, created_at: "2026-01-01T00:00:00Z" }];
  const got = waitingItems(issues, pulls, [{ id: "fleet" }], "2026-01-13");
  assert.deepEqual(got.map((w) => [w.number, w.kind, w.days, w.module]), [[1, "suggestion", 6, "fleet"], [4, "pull request", 5, ""]]);
});
