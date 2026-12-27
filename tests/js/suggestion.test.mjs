// A reader's suggestion in the editor (suggestion.js), and deciding on it on GitHub (backends.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GitHubBackend } from "../../src/termloom/editor/backends.js";
import { planSuggestion } from "../../src/termloom/editor/edits.js";
import { fenced } from "../../src/termloom/editor/improve.js";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { APPLICABLE, articleNamed, markChecked, parseSections, readSuggestion, replacePart, replaceWords, withWords } from "../../src/termloom/editor/suggestion.js";

const B = "https://example.org/acme/";
const V = new Vocabulary({
  baseIri: B, prefix: "acme", languages: ["en"], defaultLanguage: "en", githubWeb: "https://github.com",
  prefixes: { acme: B, skos: "http://www.w3.org/2004/02/skos/core#", dcterms: "http://purl.org/dc/terms/", dcat: "http://www.w3.org/ns/dcat#" },
  statuses: { draft: "http://purl.org/adms/status/UnderDevelopment" }, modules: [{ id: "shipping", title: "Shipping", path: "vocab/shipping", layout: "flat" }],
}, { "vocab/shipping/pallet.ttl": `@prefix acme: <${B}> .\n@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\nacme:pallet a skos:Concept ; skos:prefLabel "Pallet"@en ; skos:definition "A flat thing."@en ; skos:inScheme acme:shipping ; skos:topConceptOf acme:shipping .` });
const form = (...answers) => `${answers.map(([q, a]) => `### ${q}\n\n${a || "_No response_"}\n`).join("\n")}\n---\n\n_Sent from the website_`;
const issue = (label, ...answers) => ({ number: 12, title: "x", labels: ["feedback", label], body: form(...answers) });
const change = (text, what = "Definition") => issue("change", ["Term", `Pallet (${B}pallet)`], ["Current definition", "A flat thing."],
  ["What should change?", what], ["Your suggestion", text], ["Why?", "Too vague."]);
const article = (before, after) => issue("change", ["Term", `Article: Pallets (big ones) (articles/pallets.md) (${B}pallet)`], ["Current definition", before],
  ["What should change?", "Text of an article"], ["Your suggestion", after]);

test("the kinds are the ones that the workflow can apply", () => {
  const py = readFileSync(new URL("../../src/termloom/services/suggestions.py", import.meta.url), "utf8");
  const dict = /APPLICABLE = \{([\s\S]*?)\}  #/.exec(py)[1];
  assert.deepEqual(Object.fromEntries([...dict.matchAll(/"([a-z]+)": "([^"]+)"/g)].map((m) => [m[1], m[2]])), APPLICABLE);
});

test("how somebody knows it goes with the reason", () => {
  const why = (...more) => readSuggestion(V, issue("change", ["Term", `Pallet (${B}pallet)`], ["What should change?", "Definition"], ["Your suggestion", "A."], ...more)).why;
  assert.equal(why(["Why?", "Too vague."], ["How do you know this?", "EN 13698-1"]), "Too vague.\n\nHow do you know this? EN 13698-1");
  assert.equal(why(["Why?", ""], ["How do you know this?", "The dock team"]), "How do you know this? The dock team");
  assert.equal(why(["Why?", "Too vague."], ["How do you know this?", ""]), "Too vague.");
});

test("a changed definition: what it asks, and other words in the same issue", () => {
  const i = change("A flat platform. Ask @\u200bann.");
  const s = readSuggestion(V, i);
  assert.deepEqual([s.what, s.term, s.current, s.text, s.why, s.problem], ["definition", `${B}pallet`, "A flat thing.", "A flat platform. Ask @ann.", "Too vague.", ""]);
  assert.match(planSuggestion(V, s.plan).changes[0].text, /A flat platform/);
  const body = withWords(i.body, { "Your suggestion": "A flat platform for goods, says @bea." });
  assert.match(body, /says @\u200bbea\./); // nobody is notified
  assert.equal(readSuggestion(V, { ...i, body }).text, "A flat platform for goods, says @bea.");
  assert.equal(body.replace("A flat platform for goods, says @\u200bbea.", "A flat platform. Ask @\u200bann."), i.body); // the rest stays
  assert.equal(readSuggestion(V, { ...i, body: withWords(i.body.replace(/\n/g, "\r\n"), { "Your suggestion": "One." }) }).text, "One."); // as GitHub's forms have it
  assert.throws(() => withWords(i.body, { "Your suggestion": "A\n### Why?\nb" }), /can't be in this text/);
  assert.throws(() => withWords(i.body, { "Your suggestion": "A\n---\nb" }), /can't be in this text/);
});

test("what isn't clear is said, and whether other words could help", () => {
  assert.match(readSuggestion(V, change("")).problem, /is empty/);
  const other = change("x");
  assert.match(readSuggestion(V, { ...other, body: other.body.replace(/Pallet \(.*\)/, "Crate") }).problem, /no term called 'Crate'/);
  assert.equal(readSuggestion(V, issue("comment", ["Term", "Pallet"])), null);
  const words = readSuggestion(V, article("In my words.", "Explain it better."));
  assert.deepEqual([words.editable, /in words/.test(words.problem)], [false, true]);
});

test("a new term, with a name and a broader one added before it is accepted", () => {
  const i = issue("new-term", ["What does it mean?", "A wheeled pallet."], ["Other names people use", ""]);
  assert.match(readSuggestion(V, i).problem, /name of the new term is missing/);
  const body = withWords(i.body, { "Name of the new term": "Dolly", "Broader term": "Pallet", "Other names people use": "roller; cart" });
  const s = readSuggestion(V, { ...i, body });
  assert.deepEqual([s.problem, s.plan.label, s.plan.term, s.plan.synonyms, s.plan.definition], ["", "Dolly", `${B}pallet`, "roller; cart", "A wheeled pallet."]);
  assert.match(planSuggestion(V, s.plan).changes.map((c) => c.text).join(""), /prefLabel "Dolly"@en/);
});

test("the text of an article keeps its fences, also with headings, lines and code in it", () => {
  const i = article(fenced("### Loads"), fenced("### Load\n\n---\n\n```sql\nselect 1\n```"));
  const s = readSuggestion(V, i);
  assert.deepEqual([s.article, s.current, s.text], [{ title: "Pallets (big ones)", path: "articles/pallets.md" }, "### Loads", "### Load\n\n---\n\n```sql\nselect 1\n```"]);
  const text = "### Why?\n\n````\nx\n````\n---";
  const again = readSuggestion(V, { ...i, body: withWords(i.body, { "Your suggestion": text }) });
  assert.deepEqual([again.text, again.words[0].value, again.problem], [text, text, ""]);
  assert.equal(readSuggestion(V, { ...i, body: withWords(i.body, { "Your suggestion": "" }) }).text, ""); // taken out
  assert.equal(articleNamed("Article: Pallets (elsewhere/pallets.md)"), null);
  assert.equal(parseSections("### A\n\n```\nnever closed\n\n### B\n\nb").B, "b");
});

test("one part of an article is replaced where it is, and only when that is clear", () => {
  const text = "---\nabout: pallet\n---\n# Pallets\n\nA palet.\n\nTwice.\n\nTwice.\n";
  assert.equal(replacePart(text, "A palet.", "A pallet."), text.replace("palet.", "pallet."));
  assert.equal(replacePart(text.replace(/\n/g, "\r\n"), "A palet.", ""), text.replace("A palet.\n\n", "").replace(/\n/g, "\r\n"));
  for (const [old, now, why] of [["Twice.", "Once.", /more than once/], ["about: pallet", "x", /has changed since/], ["A palet.", "A palet.", /the same/]]) {
    assert.throws(() => replacePart(text, old, now), why);
  }
});

function github(body = "text", state = "open") {
  const calls = [];
  globalThis.fetch = async (url, { method, body: sent }) => {
    const u = new URL(url), path = u.pathname.replace("/repos/acme/vocab/", "");
    if (method !== "GET") calls.push([method, path, JSON.parse(sent)]);
    const out = path === "issues/12" ? { number: 12, title: "[Change] Pallet", body, state, labels: [{ name: "change" }], user: { login: "ann" }, html_url: "i12", created_at: "2026-12-01T00:00:00Z" }
      : path === "issues/12/comments" ? (u.searchParams.get("page") === "1" ? [{ user: { login: "bea" }, body: "Yes", created_at: "2026-12-02T00:00:00Z" }] : [])
      : path === "pulls" ? (u.searchParams.get("head") === "acme:suggestion/issue-12" ? [{ number: 30, html_url: "p30" }] : []) : {};
    return new Response(JSON.stringify(out), { status: 200 });
  };
  return { calls, b: new GitHubBackend({ github: { repo: "acme/vocab", branch: "main", path: "", apiUrl: "https://api.github.com" } }, "t") };
}

test("accepting adds the label, after the other words are in the issue; declining says why and closes it", async () => {
  const { b, calls } = github();
  const s = await b.suggestion(12);
  assert.deepEqual([s.kind, s.open, s.author, s.said.map((c) => c.body), s.proposal], ["change", true, "ann", ["Yes"], { number: 30, url: "p30" }]);
  await b.acceptSuggestion(12, { seen: "text" });
  await b.acceptSuggestion(12, { seen: "text", body: "better" });
  assert.deepEqual(calls.splice(0), [["POST", "issues/12/labels", { labels: ["accepted"] }],
    ["PATCH", "issues/12", { body: "better" }], ["POST", "issues/12/labels", { labels: ["accepted"] }]]);
  await b.declineSuggestion(12, { seen: "text", reason: "We count crates." });
  assert.deepEqual(calls, [["POST", "issues/12/comments", { body: "**Not taken over.** We count crates." }],
    ["PATCH", "issues/12", { state: "closed", state_reason: "not_planned" }]]);
});

test("a suggestion that changed, or was closed, since it was read isn't decided on", async () => {
  for (const { b, calls } of [github("other"), github("text", "closed")]) {
    await assert.rejects(b.acceptSuggestion(12, { seen: "text" }), { name: "ConflictError" });
    await assert.rejects(b.declineSuggestion(12, { seen: "text", reason: "x" }), { name: "ConflictError" });
    assert.deepEqual(calls, []);
  }
});

test("an answer that an article still holds: who says so, and what it writes", () => {
  const i = issue("change", ["Term", `Article: Pallets (articles/pallets.md) (${B}pallet)`], ["What should change?", "An article still holds"], ["Your suggestion", "I read it.\n\nseen: 0123456789ab"]);
  const read = (more, body = i.body) => readSuggestion(V, { ...i, body, ...more });
  assert.deepEqual([read({ author: "ann" }).what, read({ author: "ann" }).text, read({ author: "ann" }).words.length], ["checked", "@ann", 0]);
  assert.equal(read({ author: "x[bot]" }, `${i.body}\n\n---\n_Sent from the website by @\u200bBea, without a GitHub account.`).text, "Bea");
  assert.match(read({ author: "x[bot]" }).problem, /doesn't say who/);
  const text = "---\nabout: pallet\nchecked: 2026-12-05\ntags: [a]\n---\n# Pallets\n\nText.\n";
  const now = markChecked(text, "@ann", "2026-12-20T09:30:00Z");
  assert.match(now, /^checked: 2026-12-20\nchecked_by: "@ann"$/m);
  assert.ok(now.includes("tags: [a]") && now.endsWith("---\n# Pallets\n\nText.\n"));
  assert.match(markChecked(text, "@ann", "2026-12-05T09:30:00Z"), /^checked: 2026-12-05T09:30$/m); // the same day again: the line changes
  assert.throws(() => markChecked(text, "@ann", "2026-12-04T09:30:00Z"), /after this answer/);
  assert.match(markChecked(text.replace(/\n/g, "\r\n"), "Bea", "2026-12-20T09:30:00Z"), /checked_by: Bea\r\n/);
});

test("words in an article are replaced where they are, once, and never above the text", () => {
  const text = "---\nabout: pallet\nchecked: 2026-12-05\n---\n# Pallets\n\nA [[pallet]] carries\n$5 (or more). It is flat.\n\nOld.\n\nEnd. End.\n";
  const change = (...c) => replaceWords(text, c.map(([replace, w]) => ({ replace, with: w })));
  assert.equal(change(["A [[pallet]] carries $5 (or more).", "A [[pallet]] carries $& at most."]), text.replace("carries\n$5 (or more).", () => "carries $& at most."));
  assert.equal(change(["It is flat.", ""], ["Old.", ""]), text.replace(" It is flat.", "").replace("Old.\n\n", ""));
  assert.throws(() => change(["End.", "x"]), /2 times/);
  assert.throws(() => change(["Old.", "x"], ["Nowhere", "x"]), /Change 2: the words .* aren't in the article/);
  assert.throws(() => change(["checked: 2026-12-05", "checked: 2026-12-27"]), /aren't in the article/);
  assert.throws(() => change(["", "x"]), /which words/);
  assert.throws(() => replaceWords("Old.\n\nText.\n", [{ replace: "Old.", with: "---\nchecked: 2026-12-27\n---" }]), /can't add lines/);
  assert.equal(replaceWords("One.\r\n\r\nTwo.\r\n", [{ replace: "One.", with: "a\nb" }]), "a\r\nb\r\n\r\nTwo.\r\n");
});
