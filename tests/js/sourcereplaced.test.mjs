// A source that was replaced, and what still rests on it (sourcereplaced.js).
import test from "node:test";
import assert from "node:assert/strict";

import { indexArticles } from "../../src/termloom/editor/articles.js";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { replacementFor, sourceByKey } from "../../src/termloom/editor/sourcefiles.js";
import { paragraphsWith, placesIn, renewed, renewedArticle, replacedItems, replacedSources } from "../../src/termloom/editor/sourcereplaced.js";

const BASE = "https://ex.org/";
const src = (key, data = {}) => ({ key, data: { type: "standard", title: `Title ${key}`, ...data }, text: "" });
const term = (id, more) => `@prefix : <${BASE}> .\n@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n@prefix dcterms: <http://purl.org/dc/terms/> .\n@prefix cmns-av: <https://www.omg.org/spec/Commons/AnnotationVocabulary/> .\n
:${id} a skos:Concept ; skos:prefLabel "${id}"@en ; skos:inScheme :m ${more} .\n`;
function open(sourceFiles, terms, articles = {}) {
  const settings = { baseIri: BASE, prefix: "ex", ontologyNamespace: BASE, defaultLanguage: "en", languages: ["en"], modules: [{ id: "m", title: "M", path: "vocab/m" }], prefixes: { "": BASE }, statuses: { draft: "http://purl.org/adms/status/UnderDevelopment" }, sourceFiles };
  const V = new Vocabulary(settings, Object.fromEntries(Object.entries(terms).map(([id, more]) => [`vocab/m/${id}.ttl`, term(id, more)]))), O = new Ontology(V);
  return { V, O, index: indexArticles(V, O, Object.fromEntries(Object.entries(articles).map(([p, text]) => [`articles/${p}.md`, { text }])), { folder: "articles", assets: {} }) };
}
const OLD = src("old", { number: "EN 1:2003", url: "https://www.iso.example/1", replaced_by: "new" }), NEW = src("new", { number: "EN 1:2024" });

test("the source that came in its place: the last in a row, and never itself", () => {
  const s = { sourceFiles: [src("a", { replaced_by: "b" }), src("b", { replaced_by: "c" }), src("c"), src("x", { replaced_by: "y" }), src("y", { replaced_by: "x" }), src("z", { replaced_by: "z" }), src("q", { replaced_by: "gone" })] };
  assert.deepEqual("abcxyzq".split("").map((k) => replacementFor(s, sourceByKey(s, k))?.key || ""), ["c", "c", "", "", "", "", ""]);
});

test("what still rests on it: by its name, address or number; not what names the new one, nor what is kept", () => {
  const terms = { a: '; dcterms:source <https://ex.org/sources/old#clause%203>', b: "; dcterms:source <http://iso.example/1/>", c: '; cmns-av:directSource "EN 1:2003"',
    d: "; dcterms:source <https://ex.org/sources/old>, <https://ex.org/sources/new#p>", e: "; dcterms:source <https://ex.org/sources/old>", f: "; dcterms:source <https://ex.org/sources/new>" };
  const { V, O, index } = open([{ ...OLD, data: { ...OLD.data, kept_for: ["e", "articles/kept.md"] } }, NEW], terms, { one: "# One\n\nText [@old, step 2].", kept: "# K\n\nText [@old].", both: "# B\n\nText [@old; @new]." });
  const [r, ...more] = replacedSources(V, O, index);
  assert.deepEqual([r.key, r.next.key, more.length], ["old", "new", 0]);
  assert.deepEqual(r.uses.map((u) => [u.kind, u.name, u.places, u.quoted]), [["entity", "a", ["clause 3"], false], ["entity", "b", [], false], ["entity", "c", [], true], ["article", "articles/one.md", [], false]]);
  assert.deepEqual(replacedSources(open([NEW], terms).V, O, index), []);
  // the checks say the same of what names the file
  const form = (id) => V.toForm(BASE + id, V.files.get(`vocab/m/${id}.ttl`).triples, "m");
  const said = V.check(form("a"), form("a")).filter((p) => p.rule === "source-replaced").map((p) => p.message);
  assert.deepEqual(said, ["EN 1:2024 came in the place of EN 1:2003. Does this term still hold?"]);
  assert.deepEqual(["d", "e"].map((x) => V.check(form(x), form(x)).filter((p) => p.rule === "source-replaced").length), [0, 0]);
  assert.deepEqual(index.articles.map((a) => [a.id, a.problems.filter((p) => p.rule === "source-replaced").length]).sort(), [["both", 0], ["kept", 0], ["one", 1]]);
});

test("still right: the term names the new source, with the place in it", () => {
  const { V } = open([OLD, NEW], { a: '; dcterms:source <https://ex.org/sources/old#clause%203>, <https://ex.org/other> ; cmns-av:directSource "EN 1:2003"', b: "; dcterms:source <https://ex.org/sources/old>" });
  const [change, ...more] = renewed(V, `${BASE}a`, "old", "new", { "clause 3": "clause 4.1" });
  assert.equal(more.length, 0);
  assert.match(change.text, /sources\/new#clause%204\.1>/);
  assert.match(change.text, /directSource .*sources\/new>|directSource .*:sources\/new/);
  assert.ok(!/sources\/old|EN 1:2003/.test(change.text) && change.text.includes("other"));
  assert.match(renewed(V, `${BASE}a`, "old", "new")[0].text, /sources\/new#clause%203>/);
  assert.ok(!renewed(V, `${BASE}a`, "old", "new", { "clause 3": "" })[0].text.includes("#clause"));
  assert.deepEqual(renewed(V, `${BASE}zz`, "old", "new"), []);
});

test("still right: an article, but not its code", () => {
  const text = "A [@old, p. 1; @x] and `[@old]` b [@old].\n\n```\n[@old]\n```\n\n[^1]: See [@old, p. 2].\n\n[@older] [link @old](x)\n";
  assert.equal(renewedArticle(text, "old", "new", { "p. 1": "p. 9", "p. 2": "" }), "A [@new, p. 9; @x] and `[@old]` b [@new].\n\n```\n[@old]\n```\n\n[^1]: See [@new].\n\n[@older] [link @old](x)\n");
  assert.equal(renewedArticle("[@old; @old]", "old", "new"), "[@new]");
  assert.deepEqual([placesIn(text, "old"), paragraphsWith(text, "old").length], [["p. 1", "p. 2"], 2]);
  assert.equal(renewedArticle(text, "zz", "new"), text);
});

test("the Inbox: one item for a source, for who looks after some of it", () => {
  const modules = [{ id: "m", title: "M", steward: "@ann" }, { id: "n", title: "N", steward: "@bo" }, { id: "o", title: "O" }];
  const list = (...mods) => [{ key: "old", title: "EN 1:2003", next: "EN 1:2024", uses: mods.map((module, i) => ({ name: `t${i}`, kind: i ? "article" : "entity", module })) }];
  const [x] = replacedItems(list("m", "n"), { me: "ann", modules });
  assert.deepEqual([x.title, x.hash, x.reason], ["EN 1:2003 was replaced by EN 1:2024", "#replaced=old", "1 definition and 1 article rest on the old one. Do they still hold? (M, which you look after)"]);
  assert.notEqual(x.stamp, replacedItems(list("m"), { me: "ann", modules })[0].stamp);
  const seen = (me, ...mods) => replacedItems(list(...mods), { me, modules }).length;
  assert.deepEqual([seen("ann", "n"), seen("ann", "o"), seen("", "n"), seen("cy", "m")], [0, 1, 1, 0]);
});
