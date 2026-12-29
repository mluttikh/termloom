// Open feedback, history and recently published changes in the editor's GitHub backend.
import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubBackend, feedbackTarget, feedbackItem } from "../../src/termloom/editor/backends.js";

const settings = { github: { repo: "acme/vocab", branch: "main", path: "", apiUrl: "https://api.github.com" } };
const json = (data) => new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });

test("feedback issues are linked to their term by the IRI in the form's Term answer", () => {
  const body = "### Term\n\nPallet (https://example.org/t/pallet)\n\n### Comment\n\nToo vague.";
  assert.equal(feedbackTarget(body), "https://example.org/t/pallet");
  assert.equal(feedbackTarget("### Broader term\n\nLoad carrier (https://example.org/t/load-carrier)\n"), "https://example.org/t/load-carrier");
  assert.equal(feedbackTarget("### Term\n\n_No response_\n"), "");
  assert.equal(feedbackTarget(null), "");
  const item = feedbackItem({ number: 4, title: "[change] Pallet", html_url: "u", body, labels: [{ name: "feedback" }, { name: "change" }], created_at: "2026-01-02T00:00:00Z", comments: 2 });
  assert.deepEqual(item, { number: 4, title: "[change] Pallet", url: "u", kind: "change", iri: "https://example.org/t/pallet", created: "2026-01-02T00:00:00Z", updated: "2026-01-02T00:00:00Z", comments: 2, ai: false, article: "", accepted: false });
  // Drafted by AI (termloom ai suggest --issues): marked, so the editor can say so.
  assert.equal(feedbackItem({ number: 5, title: "t", body, labels: [{ name: "change" }, { name: "ai-suggestion" }] }).ai, true);
});

test("the backend lists open feedback, a file's history, and changes of mine published recently", async () => {
  const now = new Date().toISOString();
  const calls = [];
  globalThis.fetch = async (url) => {
    const u = new URL(url);
    const path = u.pathname.replace("/repos/acme/vocab", "");
    calls.push(path + u.search);
    if (path === "/user") return json({ login: "ann" });
    if (path === "") return json({ default_branch: "main", permissions: { push: true } });
    if (path === "/pulls" && u.searchParams.get("state") === "open") return json([]);
    if (path === "/pulls" && u.searchParams.get("head")) return json([]);
    if (path === "/pulls") return json([
      { number: 3, title: "Old", html_url: "p3", user: { login: "ann" }, head: { ref: "edit/ann-202601010000" }, merged_at: "2020-01-01T00:00:00Z" },
      { number: 9, title: "Pallets", html_url: "p9", user: { login: "ann" }, head: { ref: "edit/ann-202612010000" }, merged_at: now },
    ].slice().reverse());
    if (path.startsWith("/git/matching-refs/")) return json([]);
    if (path === "/issues") return json([
      { number: 4, title: "[comment] Pallet", html_url: "i4", body: "### Term\n\nPallet (https://example.org/t/pallet)\n", labels: [{ name: "feedback" }, { name: "comment" }] },
      { number: 5, title: "A pull request", pull_request: {}, labels: [] },
    ]);
    if (path === "/commits") return json([{ sha: "a1", html_url: "c1", author: { login: "bea" }, commit: { message: "Change Pallet\n\nmore", author: { name: "Bea", date: "2026-01-02T00:00:00Z" } } }]);
    return json({ message: "unexpected " + path });
  };
  const b = new GitHubBackend(settings, "t");
  await b.start();
  assert.deepEqual(b.published, { number: 9, title: "Pallets", url: "p9", mergedAt: now });
  const fb = await b.feedback();
  assert.deepEqual(fb.map((f) => [f.number, f.iri, f.kind]), [[4, "https://example.org/t/pallet", "comment"]]);
  const hist = await b.history("vocab/fleet/pallet.ttl");
  assert.deepEqual(hist, [{ date: "2026-01-02T00:00:00Z", author: "@bea", message: "Change Pallet", url: "c1", draft: false }]);
  assert.ok(calls.some((c) => c.startsWith("/commits?path=vocab%2Ffleet%2Fpallet.ttl&sha=main")));
});
