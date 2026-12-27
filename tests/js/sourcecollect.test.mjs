// Giving the sources that a project already uses a file of their own (sourcecollect.js).
import test from "node:test";
import assert from "node:assert/strict";

import { collect, dateOf, guessKind, readNote } from "../../src/termloom/editor/sourcecollect.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

const NS = SETTINGS.baseIri;
const HEAD = `@prefix t: <${NS}> .\n@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n@prefix dcterms: <http://purl.org/dc/terms/> .\n`;
const term = (id, source) => ({ [`vocab/m/${id}.ttl`]: `${HEAD}t:${id} a skos:Concept ;\n    skos:prefLabel "${id}"@en ;\n    skos:definition "A ${id}."@en ;\n    dcterms:source ${source} ;\n    skos:inScheme t:m .\n` });
const FILES = { "vocab/m/_scheme.ttl": `${HEAD}t:m a skos:ConceptScheme ; skos:prefLabel "M"@en .\n` };
const plan = (texts, more = {}, files = {}) => {
  const articles = Object.fromEntries(Object.entries(texts).map(([k, text]) => [`articles/${k}.md`, { text }]));
  const p = collect({ settings: SETTINGS, files: { ...FILES, ...files }, articles, ...more });
  return { ...p, now: Object.fromEntries(p.changes.map((c) => [c.path, c.text])) };
};
const U = "https://epal.example/pool";
/** One article with this footnote, after the command: its text, and why the footnote stayed. */
const note = (text, body = "Wood[^1].") => {
  const p = plan({ a: `# A\n\n${body}\n\n[^1]: ${text}\n`, b: `# B\n\nX[^x].\n\n[^x]: [The pool](${U})\n` });
  return { text: (p.now["articles/a.md"] || "").replace("# A\n\n", ""), why: p.left.map((x) => x.why).join(), file: p.now["sources/pool.md"] };
};

test("dates as people write them", () => {
  for (const [text, date] of [["20 November 2025", "2025-11-20"], ["November 20, 2025", "2025-11-20"], ["3 mrt. 2024", "2024-03-03"], ["mei 2026", "2026-05"], ["2025", "2025"], ["2025-11-20", "2025-11-20"],
    ["Marchand 2025", ""], ["40 May 2025", ""], ["12/03/2025", ""], ["page 2025", ""]]) assert.equal(dateOf(text), date, text);
});

test("a guess of the kind doesn't trip over a part of a name", () => {
  for (const [text, kind] of [["https://www.rijdendetreinen.nl/en/statistics", "webpage"], ["https://www.nen.nl/x", "standard"], ["EN 13698-1:2003", "standard"], ["Entry form 3", "document"], ["https://doi.org/10.1000/x", "paper"],
    ["https://x.example/open-data/stations", "dataset"], ["https://x.example/a.pdf#page=2", "document"], ["https://notgithub.com/x", "webpage"], ["https://en.wikipedia.org/wiki/Pallet", "webpage"]]) assert.equal(guessKind(text), kind, text);
});

test("a footnote's words become fields, a place, or stay", () => {
  assert.deepEqual(readNote(`Treinreiziger.nl, [more *gel* trains](${U}), 29 September 2017, in Dutch.`), { url: U, title: "more gel trains", facts: { publisher: "Treinreiziger.nl", date: "2017-09-29", language: "nl" }, place: "", rest: "" });
  assert.deepEqual(readNote(`[The pool](${U}), read on 26 December 2026. The quote is our translation.`), { url: U, title: "The pool", facts: { accessed: "2026-12-26" }, place: "", rest: "The quote is our translation." });
  assert.equal(readNote(`[The pool](${U}), under *Service date*.`).place, "under Service date");
  assert.equal(readNote(`${U}.`).url, U);
  assert.equal(readNote(`<${U}>`).url, U);
  assert.equal(readNote(`[a](https://x.example/a_(b)), p. 3`).url, "https://x.example/a_(b)");
  for (const other of [`See [the pool](${U}).`, `[a](${U}) and [b](https://b.example/)`, `The pool has rules; [here](${U})`, "By eye.", `[a](${U}), see [[Pallet]]`]) assert.equal(readNote(other), null, other);
});

test("a footnote that is a source goes; the text stays as it was", () => {
  const one = note(`EPAL, [the pool](${U}), 2024, page 2.`, "Wood[^1], again[^1], `[^1]` and [^1]s.\n\n```\nx[^1]\n```");
  assert.equal(one.text, "Wood[@pool, page 2], again[@pool, page 2], `[^1]` and [@pool, page 2]s.\n\n```\nx[^1]\n```\n");
  assert.equal(one.file, `---\ntype: webpage  # a guess: change it if it is wrong\ntitle: The pool\npublisher: EPAL\ndate: 2024\nurl: ${U}\n---\n`);
});

test("words that it doesn't understand stay in the footnote, or the whole footnote does", () => {
  assert.equal(note(`[The pool](${U}), page 2. Our translation.`).text, "Wood[^1].\n\n[^1]: [@pool, page 2]. Our translation.\n");
  assert.equal(note(`[The pool](${U}) says so in its rules.`).text, "Wood[^1].\n\n[^1]: [@pool] says so in its rules.\n");
  assert.equal(note(`[The pool](${U}),\n    page 2.`).text, "Wood[@pool, page 2].\n");
  for (const text of [`See [the pool](${U}).`, `[The pool](${U}) and [B](https://b.example/).`, `[The pool](${U}).\n\n    More about it.`]) {
    const r = note(text);
    assert.equal(r.text, "", text); // not changed
    assert.equal(r.why, "it says more than the name and place of one source", text);
  }
});

test("footnotes beside each other become one, and one that stays can follow a source", () => {
  const p = plan({ a: `# A\n\nX[^1][^2], y[^1][^3].\n\n[^1]: [The pool](${U})\n[^2]: [Rules](https://rules.example/)\n[^3]: By eye.\n` }, { all: true });
  assert.equal(p.now["articles/a.md"], "# A\n\nX[@pool; @rules], y[@pool][^3].\n\n[^3]: By eye.\n");
});

test("a footnote that says something else than the source stays, and it says why", () => {
  const p = plan({ a: `# A\n\nX[^1].\n\n[^1]: EPAL, [the pool](${U}), 2024.\n`, b: `# B\n\nX[^1].\n\n[^1]: EPAL, [the pool](${U}), 2024.\n`, c: `# C\n\nX[^1].\n\n[^1]: EPAL, [the pool](${U}), 2025.\n` });
  assert.deepEqual(p.left, [{ path: "articles/c.md", note: "1", why: "its date is 2025, and the source's is 2024" }]);
  assert.ok(!("articles/c.md" in p.now));
});

test("terms: every way to write an address, a place on the page, and a title in words", () => {
  const files = { ...term("a", `<${U}#wood>, <http://www.epal.example/pool/#wood>, "By hand"`), ...term("b", `<${U}#page=3>`), ...term("c", `"EN 1:2003"@en`), ...term("d", `"en 1:2003"`) };
  const p = plan({}, {}, files);
  assert.deepEqual([...p.created].sort(), ["sources/en-1-2003.md", "sources/epal-pool.md"]);
  assert.match(p.now["vocab/m/a.ttl"], /dcterms:source <[^>]*\/sources\/[a-z-]+#%23wood>,\s+"By hand" ;/); // the two are one now
  assert.match(p.now["vocab/m/b.ttl"], /#page%203>/);
  assert.match(p.now["vocab/m/c.ttl"], /sources\/en-1-2003> ;/);
  assert.match(p.now["sources/en-1-2003.md"], /type: standard .*\ntitle: EN 1:2003 .*nobody named it.*\nnumber: EN 1:2003\n/);
  assert.equal(p.once, 1); // "By hand"
});

test("what names a source that has a file already uses it", () => {
  const sourceFiles = [{ key: "epal", path: "sources/epal.md", data: { type: "webpage", title: "EPAL", url: U, access: "internal" }, text: "" }];
  const p = plan({ a: `# A\n\nX[^1], y[^2].\n\n[^1]: [The pool](${U}), page 2.\n[^2]: [The pool](${U}), in Dutch.\n` }, { sourceFiles }, term("a", `<${U}>`));
  assert.deepEqual([p.created, p.sources.map((s) => [s.key, s.exists])], [[], [["epal", true]]]);
  assert.equal(p.now["articles/a.md"], `# A\n\nX[@epal, page 2], y[^2].\n\n[^2]: [The pool](${U}), in Dutch.\n`);
  assert.deepEqual(p.left.map((x) => x.why), ["sources/epal.md doesn't have its language, nl"]);
});

test("choosing some, with a name of your own", () => {
  const texts = { a: `# A\n\nX[^1], y[^2].\n\n[^1]: [The pool](${U})\n[^2]: [Rules](https://rules.example/)\n` };
  assert.deepEqual(plan(texts).changes, []); // each is used once
  assert.equal(plan(texts).once, 2);
  const p = plan(texts, { pick: { pool: "epal" } });
  assert.deepEqual([p.created, p.now["articles/a.md"].split("\n")[2]], [["sources/epal.md"], "X[@epal], y[^2]."]);
  for (const [pick, why] of [[{ nothing: "" }, /There is no 'nothing'/], [{ pool: "the pool" }, /can't be a name/], [{ pool: "rules" }, /already a source 'rules'/], [{ pool: "x", rules: "X" }, /the same name/]]) {
    const wrong = plan(texts, { pick });
    assert.match(wrong.problems.join(), why);
    assert.deepEqual(wrong.changes, []);
  }
});

test("an address within the company gives an internal source; a second time there is nothing to do", () => {
  const files = { ...term("a", "<http://wiki/pallets>"), ...term("b", "<http://wiki/pallets>") };
  const p = plan({}, {}, files);
  const [path] = p.created;
  assert.match(p.now[path], /access: internal .*\nowner: "" /);
  const key = path.slice(8, -3), sourceFiles = [{ key, path, data: { type: "webpage", title: "X", url: "http://wiki/pallets", access: "internal" }, text: "" }];
  const again = plan({}, { sourceFiles }, { ...files, ...Object.fromEntries(Object.entries(p.now).filter(([k]) => k.endsWith(".ttl"))) });
  assert.deepEqual(again.changes, []);
});
