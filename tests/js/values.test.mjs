import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { entity, pageHtml } from "../../src/termloom/editor/page.js";
import { expressionWords } from "../../src/termloom/editor/expressions.js";
import { consequences } from "../../src/termloom/editor/consequences.js";
import { Reasoner } from "../../src/termloom/editor/el.js";
import { runTests } from "../../src/termloom/editor/testcards.js";
import { classesOfValue, isUnder, under, valueIndex } from "../../src/termloom/editor/values.js";

const T = "https://example.org/", O_ = T + "ontology/", I = T + "id/";
const SETTINGS = {
  baseIri: T, ontologyNs: O_, individualsNs: I, languages: ["en"], defaultLanguage: "en", datatypeNames: {}, title: "Test",
  modules: [{ id: "m", title: "M", path: "vocab/m" }], statuses: { draft: "http://purl.org/adms/status/UnderDevelopment" }, statusLabels: { draft: "Draft" },
  prefixes: { t: T, to: O_, i: I, owl: "http://www.w3.org/2002/07/owl#", rdfs: "http://www.w3.org/2000/01/rdf-schema#", skos: "http://www.w3.org/2004/02/skos/core#" },
};
const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n@prefix owl: <http://www.w3.org/2002/07/owl#> .\n@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix dcterms: <http://purl.org/dc/terms/> .\n@prefix t: <${T}> .\n@prefix to: <${O_}> .\n@prefix i: <${I}> .\n`;
const term = (id, name, extra = "") => `${HEAD}t:${id} a skos:Concept ; skos:prefLabel "${name}"@en ; skos:inScheme t:m ${extra}.\n`;
const files = {
  "vocab/m/mode.ttl": term("mode", "Transport mode"),
  "vocab/m/road.ttl": term("road", "Road transport", "; skos:broader t:mode "),
  "vocab/m/express.ttl": term("express", "Express road transport", "; skos:broader t:road "),
  "vocab/m/other.ttl": term("other", "Teleport", "; a to:Mode "),
  "vocab/m/crate.ttl": term("crate", "Crate"),
  "vocab/m/_ontology/Mode.ttl": `${HEAD}to:Mode a owl:Class ; rdfs:label "Transport mode"@en ; rdfs:subClassOf to:Choice ; rdfs:isDefinedBy t:m ;
    owl:equivalentClass [ a owl:Restriction ; owl:onProperty skos:broaderTransitive ; owl:hasValue t:mode ] .\n`,
  "vocab/m/_ontology/Choice.ttl": `${HEAD}to:Choice a owl:Class ; rdfs:label "Choice"@en ; rdfs:isDefinedBy t:m .\n`,
};
const setup = (more = {}) => { const V = new Vocabulary(SETTINGS, { ...files, ...more }); return { V, O: new Ontology(V) }; };
const ids = (keys) => keys.map((k) => k.split("/").pop());

test("the terms under a term are values of the class, at every level, without that term itself", () => {
  const { O } = setup();
  assert.deepEqual(ids(O.membersOf(O_ + "Mode")), ["express", "road", "other"]);
  assert.deepEqual(ids(O.membersOf(O_ + "Choice")), ["express", "road", "other"]); // through the narrower class
  assert.deepEqual(classesOfValue(O.g, T + "mode"), []);
  assert.deepEqual(valueIndex(O.g).types.get(T + "other"), [{ cls: O_ + "Mode", top: "" }]); // the term says it itself
});

test("a loop of broader terms ends", () => {
  const { O } = setup({ "vocab/m/mode.ttl": term("mode", "Transport mode", "; skos:broader t:express ") });
  assert.deepEqual(ids(valueIndex(O.g).of.get(O_ + "Mode")).sort(), ["express", "other", "road"]);
});

test("a new term is a value at once", () => {
  const { V, O } = setup();
  assert.equal(O.membersOf(O_ + "Mode").length, 3);
  V.setFile("vocab/m/rail.ttl", term("rail", "Rail transport", "; skos:broader t:mode "));
  assert.ok(ids(O.membersOf(O_ + "Mode")).includes("rail"));
});

test("the pages of the class and of the value say it", () => {
  const { V, O } = setup();
  const ctx = { V, O, href: (k) => `${k.split("/").pop()}.html`, home: { href: "index.html", label: "Home" } };
  const cls = pageHtml(entity(V, O, O_ + "Mode"), ctx);
  assert.match(cls, /<h2>Values<\/h2>/);
  assert.match(cls, /every term under <a href="mode.html">Transport mode<\/a>/);
  assert.match(cls, /Its values are the terms under/);
  assert.match(pageHtml(entity(V, O, T + "road"), ctx), /It is a value of the class <a href="Mode.html">Transport mode<\/a>/);
});

test("the form keeps it, and writes the same statement for a new one", () => {
  const { V, O } = setup();
  const path = "vocab/m/_ontology/Mode.ttl";
  const form = O.toForm(O_ + "Mode", V.files.get(path).triples, "m");
  assert.ok(isUnder(form.defined[0]));
  assert.equal(expressionWords(form.defined[0], (v) => O.name(v)), "a term under Transport mode");
  assert.equal(O.expressionText(form.defined[0]), "skos:broaderTransitive value t:mode");
  assert.ok(isUnder(O.parseExpression("skos:broaderTransitive value t:mode")));
  assert.equal(O.manchesterIri("Road transport", "individual"), T + "road"); // a rule can name it
  form.defined = [under(T + "mode")];
  const triples = O.formTriples(form, O_ + "Mode");
  assert.ok(triples.some(([, p, o]) => p.v.endsWith("#hasValue") && o.v === T + "mode"));
});

test("test cards and the reasoner count values as members", () => {
  const { O } = setup();
  const name = (v) => O.name(v);
  const results = runTests(O.g, ["Road transport is a Transport mode", "Express road transport is a Choice", "Crate is a Transport mode"].map((text) => ({ text })), { name });
  assert.deepEqual(results.map((r) => r.outcome), ["holds", "holds", "cannot-run"]);
  assert.ok(new Reasoner(O.g, { name }).isA(T + "road", O_ + "Choice"));
});

test("a change of the class says which terms become values", () => {
  const { O } = setup({ "vocab/m/_ontology/Mode.ttl": files["vocab/m/_ontology/Mode.ttl"].replace(/;\s+owl:equivalentClass[^\]]*\]/, "") });
  const after = setup().O.g;
  const lines = consequences(O.g, after, { self: O_ + "Mode", name: (v) => O.name(v) }).map((x) => x.text);
  assert.ok(lines.includes("Express road transport and Road transport are now values of Transport mode."), lines.join("\n"));
});
