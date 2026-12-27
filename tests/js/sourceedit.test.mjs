// A source's file in the editor (sourceedit.js): nothing that wasn't changed changes, and others see only what they may.
import test from "node:test";
import assert from "node:assert/strict";

import { isSourcePath, KINDS, SOURCE_FIELDS } from "../../src/termloom/editor/sourcefiles.js";
import { asksForSource, findSources, FITS, GUESSED, newKey, readSource, shownSource, UNNAMED, writeSource } from "../../src/termloom/editor/sourceedit.js";

const PATH = "sources/x.md";
const again = (text, change = {}, body = null) => { const s = readSource(PATH, text); return writeSource(text, { ...s.data, ...change }, body ?? s.text); };

test("a file stays as it was, except for what changed", () => {
  const text = `---\n# our own copy\ntitle: 'It''s "ours"'  # as on the cover\ntype: book\nauthors: [Jansen, Bos]\nshelf: B7\nversion: 3.10\n# read again in May\n---\n\nAbout **it**.\n`;
  assert.equal(again(text), text);
  assert.equal(again(text, { version: "4" }), text.replace("3.10", "4"));
  assert.equal(again(text, { version: "" }), text.replace("version: 3.10\n# read again in May\n", ""));
  assert.equal(again(text, { date: "2026" }), text.replace("in May\n", "in May\ndate: 2026\n"));
  assert.equal(again(text, {}, "New."), text.replace("\nAbout **it**.", "New."));
  assert.equal(again(text, { authors: ["Jansen, Ann", "{A, B}"] }), text.replace(" [Jansen, Bos]", '\n  - Jansen, Ann\n  - "{A, B}"'));
});

test("saving confirms what termloom guessed", () => {
  const text = `---\ntype: webpage  # ${GUESSED}\ntitle: x.example/a  # ${UNNAMED}\nurl: https://x.example/a\n---\n`;
  assert.equal(again(text, { title: "Rules" }), "---\ntype: webpage\ntitle: Rules\nurl: https://x.example/a\n---\n");
});

test("what the form can't show stays in the file", () => {
  const text = "---\ntype: book\ntitle: T\npublisher:\n  name: X\nplace: |\n  A\n  B\n---\n";
  const s = readSource(PATH, text);
  assert.deepEqual([s.unread, s.data], [["publisher", "place"], { type: "book", title: "T" }]);
  assert.equal(again(text, { title: "U", publisher: "Y" }), text.replace("title: T", "title: U"));
  assert.ok(readSource(PATH, "Only words.").error);
});

test("a new file, with every text that YAML could read otherwise", () => {
  for (const v of ["a: b", "a #b", "# c", "- d", "yes", "null", "~", "3.10", "'q'", '"q"', "[x]", "@x", "a\tb", "x:", " y ", "é: ü", "C:\\share", "%5"]) {
    const s = readSource(PATH, writeSource("", { type: "book", title: v, authors: [v, "B"] }, ""));
    assert.deepEqual([s.data.title, s.data.authors], [v.trim(), [v.trim(), "B"]], v);
  }
  assert.equal(writeSource("", { url: "https://x.example/#a", title: "T", type: "book", owner: "" }, "Why.\n\n"), "---\ntype: book\ntitle: T\nurl: https://x.example/#a\n---\nWhy.\n");
});

test("others see what the access allows, and nothing when that can't be read", () => {
  const of = (access) => shownSource({ key: "x", data: { type: "document", title: "T", url: "u", owner: "O", ...(access === null ? {} : { access }) }, text: "secret", error: "" });
  assert.deepEqual(of(null).text, "secret");
  assert.deepEqual(of("internal"), { key: "x", data: { type: "document", title: "T", access: "internal", owner: "O" }, text: "" });
  for (const a of ["restricted", "secret", ["internal"], "Public"]) assert.equal(of(a).data.title, "A restricted source", String(a));
  assert.equal(shownSource(readSource(PATH, "---\ntitle: T\naccess: |\n  internal\n---\n")).data.title, "A restricted source");
});

test("a name for the file", () => {
  assert.equal(newKey({ title: "The Craft of Research" }), "craft-of-research");
  assert.equal(newKey({ number: "EN 13698-1:2003", title: "Pallets" }), "en-13698-1-2003");
  assert.equal(newKey({ title: "Überladen & Größe" }, new Set(["uberladen-gro-e"])), "uberladen-gro-e-2");
  assert.equal(newKey({ url: "https://www.x.example/a/stations.html#p" }), "x-stations");
  assert.equal(newKey({ title: "東京" }), "source");
});

test("finding a source by what somebody types", () => {
  const files = [{ key: "en-1", data: { type: "standard", title: "Flat pallets", number: "EN 1" } }, { key: "epal", data: { type: "webpage", title: "The pallet pool", publisher: "EPAL" } }, { key: "x", data: { type: "other", title: "A restricted source", access: "restricted" } }];
  const find = (t) => findSources(files, t).map((r) => r.key);
  assert.deepEqual([find("pallet"), find("@ep"), find("pool epal"), find("en 1"), find("truck")], [["en-1", "epal"], ["epal"], ["epal"], ["en-1"], []]);
});

test("a source is found by its address, DOI or ISBN, however it is written", () => {
  const files = [{ key: "epal", data: { type: "webpage", title: "The pallet pool", url: "https://www.epal-pallets.org/" } }, { key: "doi", data: { type: "paper", title: "Stacking", doi: "10.1000/182" } },
    { key: "book", data: { type: "book", title: "Pallets", isbn: "978-0-306-40615-7" } }, { key: "secret", data: { type: "other", title: "A restricted source", access: "restricted" } }];
  const find = (t) => findSources(files, t).map((r) => r.key);
  assert.deepEqual([find("http://epal-pallets.org"), find("https://doi.org/10.1000/182"), find("10.1000/182"), find("9780306406157"), find("https://example.org/")], [["epal"], ["doi"], ["doi"], ["book"], []]);
});

test("the form has every kind, with fields that exist; and what a source's file is called", () => {
  assert.deepEqual(Object.keys(FITS), Object.keys(KINDS));
  for (const [k, fields] of Object.entries(FITS)) for (const f of fields) assert.ok(SOURCE_FIELDS.includes(f), `${k}: ${f}`);
  for (const p of ["sources/a.md", "sources/EN-1_b.md"]) assert.ok(isSourcePath(p));
  for (const p of ["sources/README.md", "sources/_a.md", "sources/a/b.md", "sources/../a.md", "sources/a.ttl", "x/sources/a.md", "sources/a b.md"]) assert.ok(!isSourcePath(p), p);
});

test("after saving, a new or changed definition without a source is asked about", () => {
  const form = (definition, sources = [], more = {}) => ({ definitions: { en: definition }, sources: sources.map((value) => ({ value })), quotedFrom: [], status: "draft", ...more });
  assert.equal(asksForSource(form("A flat frame."), null, "en"), true);
  assert.equal(asksForSource(form("A flat frame."), form("A frame."), "en"), true);
  assert.equal(asksForSource(form("A flat frame. "), form("A flat frame."), "en"), false); // another field changed
  assert.equal(asksForSource(form(""), form("A frame."), "en"), false);
  assert.equal(asksForSource(form("A flat frame.", ["Handbook"]), null, "en"), false);
  assert.equal(asksForSource(form("A flat frame.", ["  "]), null, "en"), true);
  assert.equal(asksForSource(form("A flat frame.", [], { quotedFrom: [{ value: "@en-13698-1" }] }), null, "en"), false);
  assert.equal(asksForSource(form("A flat frame.", [], { status: "deprecated" }), form("x"), "en"), false);
});
