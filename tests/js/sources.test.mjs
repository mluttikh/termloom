// What the vocabulary rests on (sources.js): each source once, with everything that names it.
import test from "node:test";
import assert from "node:assert/strict";

import { indexArticles } from "../../src/termloom/editor/articles.js";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { sameAddress, sourcesFor, sourcesOf } from "../../src/termloom/editor/sources.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

const NS = SETTINGS.baseIri;
const HEAD = `@prefix ex: <${NS}> .\n@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n@prefix dcterms: <http://purl.org/dc/terms/> .\n@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .\n`;
const term = (id, name, more = "") => ({ [`vocab/m/${id}.ttl`]: `${HEAD}ex:${id} a skos:Concept ;\n    skos:prefLabel "${name}"@en ;\n    skos:definition "A ${id}."@en ;${more}\n    skos:inScheme ex:m .\n` });
const of = (files, articles = {}, credits = []) => {
  const V = new Vocabulary(SETTINGS, { "vocab/m/_scheme.ttl": `${HEAD}ex:m a skos:ConceptScheme ; skos:prefLabel "M"@en .\n`, ...files });
  const O = new Ontology(V);
  const texts = Object.fromEntries(Object.entries(articles).map(([id, text]) => [`articles/${id}.md`, { text }]));
  return sourcesOf(V, O, indexArticles(V, O, texts), credits);
};
const short = (r) => r.sources.map((s) => [s.title, s.entities.map((e) => e.name), s.articles.map((a) => a.id)]);

test("one address, however it is written, is one source", () => {
  assert.equal(sameAddress("http://www.Example.org/a/"), sameAddress("https://example.org/a#part"));
  assert.equal(sameAddress("https://dx.doi.org/10.1/x"), sameAddress("https://doi.org/10.1/x"));
  assert.notEqual(sameAddress("https://example.org/a?page=1"), sameAddress("https://example.org/a?page=2"));
  assert.notEqual(sameAddress("https://example.org/#/a"), sameAddress("https://example.org/#/b"));
  assert.notEqual(sameAddress("https://example.org/A"), sameAddress("https://example.org/a"));
});

test("terms and articles that name one source stand together, most used first", () => {
  const r = of({
    ...term("pallet", "Pallet", ` dcterms:source <https://epal.org/>, "EN 13698-1:2003" ;`),
    ...term("crate", "Crate", ` dcterms:source <http://www.epal.org> ;`),
  }, {
    a: "# A\n\nWood[^1], and wood[^1] again[^2].\n\n[^1]: EPAL, [the pallet pool](https://epal.org/), page 2.\n[^2]: EN 13698-1:2003\n",
    b: "# B\n\nOnly a [link](https://other.org/) and `[^x]: code`.\n",
  });
  assert.deepEqual(short(r), [["The pallet pool", ["Crate", "Pallet"], ["a"]], ["EN 13698-1:2003", ["Pallet"], ["a"]]]);
  assert.deepEqual(r.sources[0].articles[0].notes, ["EPAL, the pallet pool, page 2."]); // once, however often it is referred to
  assert.deepEqual(r.notes, []);
});

test("ontology.yaml's sources come first, and its name goes before a footnote's", () => {
  const files = { ...term("pallet", "Pallet", ` dcterms:source <https://epal.org/a>, <https://epal.org/b> ;`), ...term("crate", "Crate", ` dcterms:source <https://epal.org/a> ;`) };
  const r = of(files, { a: "# A\n\nX[^1]\n\n[^1]: See [here](https://unece.org/locode).\n" }, [{ title: "UN/LOCODE", url: "https://unece.org/locode/" }]);
  assert.deepEqual(r.sources.map((s) => [s.title, s.whole]), [["UN/LOCODE", true], ["epal.org/a", false], ["epal.org/b", false]]);
  assert.deepEqual(r.sources[0].articles.map((a) => a.id), ["a"]);
});

test("a definition's own source counts, a source in another language doesn't when the main one has it", () => {
  const r = of({
    ...term("pallet", "Pallet", ` dcterms:source "Contract 12"@en, "Contract 12, in het Nederlands"@nl ;`),
    ...term("crate", "Crate", ` skos:scopeNote [ rdf:value "In sheds."@en ; dcterms:source <https://sheds.org/> ] ;`),
  });
  assert.deepEqual(short(r), [["Contract 12", ["Pallet"], []], ["sheds.org", ["Crate"], []]]);
});

test("a footnote without a web address isn't called a source; one nobody refers to isn't there", () => {
  const r = of(term("pallet", "Pallet"), {
    a: "# A\n\nX[^1], y^[Half of a [[Pallet|pallet]].].\n\n[^1]: Counted by hand.\n[^2]: [Unused](https://unused.org/)\n",
    b: "# B\n\nX[^1]\n\n[^1]: Counted by hand.\n",
  });
  assert.deepEqual(r.sources, []);
  assert.deepEqual(r.notes.map((n) => [n.text, n.articles.map((a) => a.id)]), [["Counted by hand.", ["a", "b"]], ["Half of a pallet.", ["a"]]]);
});

test("the sidebar has the sources that a module uses first, each part by title", () => {
  const files = ["c", "b", "a", "d"].map((key) => ({ key, data: { type: "document", title: `The ${key} book` } }));
  const named = (key, more) => ({ key, modules: [], entities: [], articles: [], ...more });
  const sources = [named("a"), named("b", { entities: [{ key: "ex:pallet" }] }), named("c", { articles: [{ id: "x" }] }), named("d", { modules: ["shipping"] }), named("", { entities: [{ key: "ex:pallet" }] })];
  const moduleOf = (key, article) => ({ "ex:pallet": "shipping", x: "warehousing" })[key || article];
  const keys = (module) => { const r = sourcesFor(module, files, sources, moduleOf); return [r.mine.map((x) => x.key), r.others.map((x) => x.key)]; };
  assert.deepEqual(keys("shipping"), [["b", "d"], ["a", "c"]]);
  assert.deepEqual(keys("warehousing"), [["c"], ["a", "b", "d"]]);
  assert.deepEqual(keys("other"), [[], ["a", "b", "c", "d"]]);
});
