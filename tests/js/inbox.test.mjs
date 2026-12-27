import { test } from "node:test";
import assert from "node:assert/strict";
import { inboxItems, myModules, stillOpen, asksCount, notInInbox } from "../../src/termloom/editor/inbox.js";

const modules = [{ id: "shipping", title: "Shipping", steward: "@ana" }, { id: "warehousing", title: "Warehousing", steward: "@ben, @ana-ops" }];
const pulls = [
  { number: 1, title: "Add reefer terms", author: "ben", created: "2026-12-14T10:00:00Z", reviewers: [], modules: ["shipping"] },
  { number: 2, title: "Fix pallet", author: "cleo", created: "2026-12-16T10:00:00Z", reviewers: ["ana"], modules: ["warehousing"] },
  { number: 3, title: "Bins", author: "cleo", created: "2026-12-16T10:00:00Z", reviewers: [], modules: ["warehousing"] },
  { number: 4, title: "Mine, asked to change", author: "Ana", created: "2026-12-15T10:00:00Z", changesRequested: true },
  { number: 5, title: "Mine, failing", author: "ana", created: "2026-12-15T10:00:00Z", checks: "failure" },
  { number: 6, title: "Mine, waiting", author: "ana", created: "2026-12-18T10:00:00Z", checks: "success" },
  { number: 7, title: "Someone's draft", author: "ben", draft: true, created: "2026-12-18T10:00:00Z", modules: ["shipping"] },
];
const feedback = [
  { number: 10, title: "[Comment] What is a skid?", kind: "comment", iri: "x:pallet", created: "2026-12-17T09:00:00Z" },
  { number: 11, title: "Bin size", kind: "change", iri: "x:bin", created: "2026-12-10T09:00:00Z" },
];
const args = { me: "@ana", pulls, feedback, modules, today: "2026-12-18",
  moduleOfIri: (i) => ({ "x:pallet": "shipping", "x:bin": "warehousing" })[i], nameOfIri: (i) => ({ "x:pallet": "Pallet" })[i] || "" };

test("a steward is the steward of their modules only, by handle", () => {
  assert.deepEqual(myModules("ana", modules), ["shipping"]);
  assert.deepEqual(myModules("@ana-ops", modules), ["warehousing"]);
  assert.deepEqual(myModules("", modules), []);
});

test("the sections: asked or looked after; your own to fix or waiting; drafts of others left out", () => {
  const s = inboxItems(args);
  assert.deepEqual(s.decide.map((x) => x.review), [1, 2]);
  assert.match(s.decide[0].reason, /^You look after Shipping · waiting 4 working days$/);
  assert.match(s.decide[1].reason, /^You were asked to review/);
  assert.deepEqual(s.fix.map((x) => [x.review, x.reason]), [[4, "Changes were asked for"], [5, "Its checks found problems"]]);
  assert.deepEqual(s.waiting.map((x) => x.review), [6]);
  assert.deepEqual(s.people.map((x) => x.key), ["fb:10", "fb:11"]); // what you look after first
  assert.equal(s.people[0].title, "What is a skid?");
  assert.match(s.people[0].reason, /^A question or comment about Pallet \(Shipping, which you look after\) · 1 working day ago$/);
});

test("what you decided on leaves the Inbox, until it changes or you are asked again", () => {
  const pulls = [
    { number: 1, title: "Decided", author: "ben", created: "2026-12-14", reviewers: [], modules: ["shipping"], decided: true },
    { number: 2, title: "Asked again", author: "ben", created: "2026-12-14", reviewers: ["ana"], modules: ["shipping"], decided: true },
  ];
  assert.deepEqual(inboxItems({ ...args, pulls }).decide.map((x) => x.review), [2]);
});

test("Done hides an item until it changes; Snooze until a time; the badge counts the asks of people", () => {
  const s = inboxItems(args);
  const kept = { "pr:1": { done: s.decide[0].stamp }, "pr:2": { until: "2026-12-20T00:00:00Z" }, "fb:10": { done: "an older stamp" } };
  assert.deepEqual(stillOpen(s.decide, kept, "2026-12-19T00:00:00Z").map((x) => x.review), []);
  assert.deepEqual(stillOpen(s.decide, kept, "2026-12-21T00:00:00Z").map((x) => x.review), [2]);
  assert.deepEqual(stillOpen(s.people, kept, "2026-12-19T00:00:00Z").map((x) => x.key), ["fb:10", "fb:11"]);
  assert.equal(asksCount(s, kept, "2026-12-19T00:00:00Z"), 0 + 2 + 2);
});

test("GitHub tells the Inbox who is asked to review, what each proposal changes, and how your own fare", async () => {
  const { GitHubBackend } = await import("../../src/termloom/editor/backends.js");
  const json = (x) => new Response(JSON.stringify(x), { status: 200, headers: { "content-type": "application/json" } });
  globalThis.fetch = async (url) => {
    const u = new URL(url);
    const path = u.pathname.replace("/repos/acme/vocab", "");
    if (path === "/pulls") return json([
      { number: 1, title: "Reefers", html_url: "p1", user: { login: "ben" }, created_at: "c", updated_at: "u", labels: [], requested_reviewers: [{ login: "ana" }], head: { sha: "s1" } },
      { number: 2, title: "Bins", html_url: "p2", user: { login: "cleo" }, created_at: "c", updated_at: "u", labels: [{ name: "module:warehousing" }], requested_reviewers: [], head: { sha: "s2" } },
      { number: 3, title: "Mine", html_url: "p3", user: { login: "Ana" }, created_at: "c", updated_at: "u", labels: [], requested_reviewers: [], head: { sha: "s3" } },
    ]);
    if (path === "/pulls/1/files") return json([{ filename: "vocab/vocabulary/shipping/reefer.ttl" }, { filename: "README.md" }]);
    if (path === "/pulls/1/reviews") return json([{ user: { login: "Ana" }, state: "APPROVED", commit_id: "s1" }, { user: { login: "ana" }, state: "COMMENTED", commit_id: "s1" }]);
    if (path === "/pulls/2/reviews") return json([{ user: { login: "ana" }, state: "APPROVED", commit_id: "an older one" }]);
    if (path === "/pulls/3/reviews") return json([{ user: { login: "ben" }, state: "CHANGES_REQUESTED" }, { user: { login: "ben" }, state: "COMMENTED" }]);
    if (path === "/commits/s3/check-runs") return json({ check_runs: [{ status: "completed", conclusion: "success" }, { status: "completed", conclusion: "failure" }] });
    return new Response("{}", { status: 404 });
  };
  const b = new GitHubBackend({ github: { repo: "acme/vocab", apiUrl: "https://api.github.com", path: "vocab" } }, "t");
  b.login = "ana";
  const modules = [{ id: "shipping" }, { id: "warehousing" }];
  const got = await b.inbox(modules, (p) => (p.startsWith("vocabulary/shipping/") ? "shipping" : ""));
  assert.deepEqual(got.map((p) => [p.number, p.reviewers, p.modules, p.changesRequested, p.checks]), [
    [1, ["ana"], ["shipping"], false, ""],
    [2, [], ["warehousing"], false, ""],
    [3, [], [], true, "failure"],
  ]);
  assert.deepEqual(got.map((p) => p.decided), [true, false, false]); // approved as it is now; approved before a new commit
});

test("what waits is shown once: in the Inbox, or below it", () => {
  const sections = inboxItems({ me: "@ana", modules: [{ id: "shipping", title: "Shipping", steward: "@ana" }], today: "2026-12-22", aim: 5,
    pulls: [{ number: 1, title: "Reefers", author: "ben", created: "2026-12-01", modules: ["shipping"] },
      { number: 2, title: "Bins", author: "cleo", created: "2026-12-21", modules: ["warehousing"] }],
    feedback: [{ number: 3, title: "[Change] Parcel", kind: "change", created: "2026-12-21" }] });
  assert.deepEqual([sections.decide[0].over, sections.people[0].over], [true, false]);
  const all = [{ kind: "pull request", number: 1 }, { kind: "pull request", number: 2 }, { kind: "suggestion", number: 3 }, { kind: "suggestion", number: 1 }];
  assert.deepEqual(notInInbox(all, sections).map((w) => [w.kind, w.number]), [["pull request", 2], ["suggestion", 1]]);
});

test("a suggestion opens its own page; an accepted one waits on others and isn't counted", () => {
  const change = { number: 12, title: "[Change] Article: Bins", kind: "change", iri: "x:pallet", article: "Bins", created: "2026-12-17T09:00:00Z" };
  const s = inboxItems({ ...args, pulls: [], feedback: [...feedback, change, { ...change, number: 13, accepted: true }] });
  assert.deepEqual(s.people.map((x) => [x.key, x.suggestion]), [["fb:10", undefined], ["fb:12", 12], ["fb:11", 11]]);
  assert.match(s.people[1].reason, /^A suggested change to the article “Bins” \(Shipping/);
  assert.deepEqual(s.waiting.map((x) => x.key), ["fb:13"]);
  assert.equal(asksCount(s, {}, "2026-12-18"), 3);
});
