import { test } from "node:test";
import assert from "node:assert/strict";
import { handle, buildIssue } from "../worker.js";

const env = {
  GITHUB_REPO: "owner/vocab",
  BASE_IRI: "https://example.org/def/",
  ALLOWED_ORIGINS: "https://owner.github.io",
  GITHUB_TOKEN: "secret-token",
};
const ORIGIN = "https://owner.github.io";

function post(data, origin = ORIGIN) {
  return new Request("https://bot.example/", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

function form(extra = {}) {
  return {
    kind: "change",
    term: "https://example.org/def/parcel",
    label: "Parcel",
    current: "A small shipping unit.",
    page: "https://owner.github.io/vocab/c/parcel.html",
    version: "abc1234",
    started: Date.now() - 60_000,
    fields: { field: "Synonyms", proposed: "Add carton.", why: "Used on the warehouse floor." },
    ...extra,
  };
}

function fakeGitHub() {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init, body: init.body && typeof init.body === "string" ? JSON.parse(init.body) : init.body });
    if (String(url).includes("turnstile")) return Response.json({ success: init.body.get("response") === "good" });
    return Response.json({ html_url: "https://github.com/owner/vocab/issues/7", number: 7 }, { status: 201 });
  };
  return { calls, impl };
}

test("creates an issue in the same layout as the GitHub issue form", async () => {
  const gh = fakeGitHub();
  const r = await handle(post(form({ name: "Ann" })), env, gh.impl);
  assert.equal(r.status, 201);
  assert.deepEqual(await r.json(), { ok: true, url: "https://github.com/owner/vocab/issues/7", number: 7, notify: false });
  assert.equal(gh.calls.length, 1);
  const { url, init, body } = gh.calls[0];
  assert.equal(url, "https://api.github.com/repos/owner/vocab/issues");
  assert.equal(init.headers.Authorization, "Bearer secret-token");
  assert.equal(body.title, "[change] Parcel");
  assert.deepEqual(body.labels, ["feedback", "change"]);
  assert.match(body.body, /^### Term\n\nParcel \(https:\/\/example\.org\/def\/parcel\)\n\n### Current definition\n\nA small shipping unit\./);
  assert.match(body.body, /### What should change\?\n\nSynonyms/);
  assert.match(body.body, /### Version\n\nabc1234/);
  assert.match(body.body, /by Ann, without a GitHub account/);
  assert.ok(body.body.endsWith("<!-- termloom:website-form -->"));
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), ORIGIN);
});

test("new-term and comment forms", async () => {
  const gh = fakeGitHub();
  await handle(post(form({ kind: "new", fields: { label: "Carton", definition: "A cardboard box." } })), env, gh.impl);
  await handle(post(form({ kind: "comment", fields: { verdict: "It is wrong", comment: "Too vague." } })), env, gh.impl);
  assert.equal(gh.calls[0].body.title, "[new term] under Parcel");
  assert.match(gh.calls[0].body.body, /### Broader term\n\nParcel \(https:\/\/example\.org\/def\/parcel\)\n\n### Name of the new term\n\nCarton/);
  assert.match(gh.calls[0].body.body, /### Other names people use\n\n_No response_/);
  assert.deepEqual(gh.calls[1].body.labels, ["feedback", "comment"]);
});

test("rejects other websites, missing fields, unknown terms and kinds", async () => {
  const gh = fakeGitHub();
  assert.equal((await handle(post(form(), "https://evil.example"), env, gh.impl)).status, 403);
  assert.equal((await handle(post(form({ fields: { field: "Name" } })), env, gh.impl)).status, 400);
  assert.equal((await handle(post(form({ term: "https://other.org/x" })), env, gh.impl)).status, 400);
  assert.equal((await handle(post(form({ term: "https://example.org/def/a b" })), env, gh.impl)).status, 400);
  assert.equal((await handle(post(form({ kind: "spam" })), env, gh.impl)).status, 400);
  assert.equal((await handle(post(form({ fields: { field: "x", proposed: "y".repeat(5000) } })), env, gh.impl)).status, 400);
  assert.equal(gh.calls.length, 0);
});

test("answers CORS preflight only for allowed origins", async () => {
  const ok = await handle(new Request("https://bot.example/", { method: "OPTIONS", headers: { Origin: ORIGIN } }), env);
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get("Access-Control-Allow-Methods"), "POST, OPTIONS");
  const no = await handle(new Request("https://bot.example/", { method: "OPTIONS", headers: { Origin: "https://evil.example" } }), env);
  assert.equal(no.status, 403);
});

test("spam traps pretend success but create nothing", async () => {
  const gh = fakeGitHub();
  for (const data of [form({ website: "http://spam" }), form({ started: Date.now() }), form({ started: undefined }), form({ started: 0 })]) {
    const r = await handle(post(data), env, gh.impl);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: true, url: null });
  }
  assert.equal(gh.calls.length, 0);
});

test("visitors cannot notify GitHub users or inject control characters", async () => {
  const gh = fakeGitHub();
  await handle(post(form({ name: "@octocat", fields: { field: "Name", proposed: "ask @someone\u0007 please" } })), env, gh.impl);
  const body = gh.calls[0].body.body;
  assert.ok(!/@[A-Za-z]/.test(body));
  assert.ok(body.includes("ask @​someone please"));
});

test("Turnstile is checked when a secret is configured", async () => {
  const gh = fakeGitHub();
  const withTs = { ...env, TURNSTILE_SECRET: "ts" };
  assert.equal((await handle(post(form({ turnstile: "bad" })), withTs, gh.impl)).status, 403);
  assert.equal((await handle(post(form({ turnstile: "good" })), withTs, gh.impl)).status, 201);
});

test("dry run returns the issue without calling GitHub", async () => {
  const gh = fakeGitHub();
  const r = await handle(post(form()), { ...env, DRY_RUN: "true" }, gh.impl);
  const data = await r.json();
  assert.equal(data.dryRun, true);
  assert.equal(data.issue.title, "[change] Parcel");
  assert.equal(gh.calls.length, 0);
});

test("uses the configured API address (Enterprise Server, ghe.com)", async () => {
  const gh = fakeGitHub();
  await handle(post(form()), { ...env, GITHUB_API_URL: "https://github.example.com/api/v3/" }, gh.impl);
  assert.equal(gh.calls[0].url, "https://github.example.com/api/v3/repos/owner/vocab/issues");
});

test("reports GitHub failures without leaking details", async () => {
  const failing = async () => new Response("Bad credentials secret-token", { status: 401 });
  const r = await handle(post(form()), env, failing);
  assert.equal(r.status, 502);
  assert.ok(!(await r.text()).includes("secret-token"));
});

test("review verdicts use the layout of the review issue form", () => {
  const env = { BASE_IRI: "https://example.org/def/" };
  const issue = buildIssue({ kind: "review", term: "https://example.org/def/truck", label: "Truck",
    fields: { review: "fleet-2027", verdict: "Looks good", comment: "" }, page: "p", version: "v" }, env);
  assert.equal(issue.title, "[review] Truck");
  assert.deepEqual(issue.labels, ["feedback", "review"]);
  assert.match(issue.body, /^### Review\n\nfleet-2027\n\n### Term\n\nTruck \(https:\/\/example.org\/def\/truck\)\n\n### Verdict\n\nLooks good\n\n### Question\n\n_No response_\n\n### Comment\n\n_No response_/);
});

test("an answer to a review card carries its question, and needs no comment", () => {
  const env = { BASE_IRI: "https://example.org/def/" };
  const issue = buildIssue({ kind: "review", term: "https://example.org/def/truck", label: "Truck",
    fields: { review: "fleet-2027", verdict: "Needs a change", question: "Is a Truck a kind of Vehicle?", comment: "" } }, env);
  assert.match(issue.body, /### Verdict\n\nNeeds a change\n\n### Question\n\nIs a Truck a kind of Vehicle\?\n\n### Comment\n\n_No response_/);
});

test("review verdicts are checked", () => {
  const env = { BASE_IRI: "https://example.org/def/" };
  const base = { kind: "review", term: "https://example.org/def/truck", label: "Truck" };
  assert.throws(() => buildIssue({ ...base, fields: { review: "x", verdict: "Needs a change", comment: " " } }, env), /what should change/);
  assert.throws(() => buildIssue({ ...base, fields: { review: "x", verdict: "Great!" } }, env), /choose a verdict/);
  assert.throws(() => buildIssue({ ...base, fields: { review: "../x", verdict: "Looks good" } }, env), /Unknown review/);
});

test("feedback on classes and properties is accepted; other IRIs aren't", () => {
  const fields = { verdict: "Not quite", comment: "Trucks can also carry people." };
  const issue = buildIssue({ kind: "comment", term: "https://example.org/def/ontology/Truck", label: "Truck", fields }, env);
  assert.match(issue.body, /Truck \(https:\/\/example.org\/def\/ontology\/Truck\)/);
  const own = { ...env, ONTOLOGY_IRI: "https://example.org/onto#" };
  assert.ok(buildIssue({ kind: "comment", term: "https://example.org/onto#Truck", label: "Truck", fields }, own));
  for (const term of ["https://example.org/def/a/b", "https://example.org/def/ontology/", "https://evil.example/x"]) {
    assert.throws(() => buildIssue({ kind: "comment", term, label: "x", fields }, env), /not about a known term/);
  }
});
