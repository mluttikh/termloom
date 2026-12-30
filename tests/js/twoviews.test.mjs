// A term and its class: where they differ, and formal notation (twoviews.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { entity, pageHtml } from "../../src/termloom/editor/page.js";
import { classesAbove, formalNotation, linkedWith, placement, sameDefinition, termsAbove } from "../../src/termloom/editor/twoviews.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

const T = SETTINGS.baseIri, OT = SETTINGS.ontologyNs;
const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix t: <${T}> . @prefix to: <${OT}> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> . @prefix dcterms: <http://purl.org/dc/terms/> .\n`;
const term = (id, name, rest = "") => HEAD + `t:${id} a skos:Concept ; skos:inScheme t:m ; skos:prefLabel "${name}"@en ${rest} .\n`;
const cls = (id, rest = "") => HEAD + `to:${id} a owl:Class ; rdfs:isDefinedBy t:m ; rdfs:label "${id}"@en ${rest} .\n`;
function setup(more = {}) {
  const V = new Vocabulary(SETTINGS, {
    "vocab/m/_scheme.ttl": HEAD + 't:m a skos:ConceptScheme ; skos:prefLabel "M"@en .\n',
    "vocab/m/unit.ttl": term("unit", "Unit"),
    "vocab/m/pallet.ttl": term("pallet", "Pallet", '; skos:broader t:unit ; skos:definition "A flat  structure."@en'),
    "vocab/m/euro.ttl": term("euro", "Euro pallet", "; skos:broader t:pallet"),
    "vocab/m/_ontology/Unit.ttl": cls("Unit", "; dcterms:subject t:unit"),
    "vocab/m/_ontology/Pallet.ttl": cls("Pallet", '; dcterms:subject t:pallet ; rdfs:subClassOf to:Unit ; skos:definition "A flat structure."@en'),
    "vocab/m/_ontology/carries.ttl": HEAD + 'to:carries a owl:ObjectProperty, owl:TransitiveProperty ; rdfs:label "carries"@en ; rdfs:domain to:Pallet ; rdfs:range to:Unit ; rdfs:isDefinedBy t:m .\n',
    ...more,
  });
  const O = new Ontology(V);
  const href = (k) => (V.terms.has(k) ? `../c/${V.terms.get(k).id}.html` : O.items.has(k) ? `../o/${O.items.get(k).id}.html` : null);
  return { V, O, page: (k) => pageHtml(entity(V, O, k), { V, O, href, views: true }), short: (v) => v.split(/[/#]/).pop() };
}

test("a place is the same when the terms without a class are left out", () => {
  const { V, O, page } = setup();
  assert.deepEqual(placement(V, O, T + "pallet", OT + "Pallet"), { up: null, down: null }); // Euro pallet has no class: fine
  assert.equal(sameDefinition(O, T + "pallet", OT + "Pallet", "en"), true); // spaces don't count
  assert.equal(sameDefinition(O, T + "unit", OT + "Unit", "en"), null);
  assert.doesNotMatch(page(T + "pallet"), /other-place/);
});

test("where the trees and definitions differ, both views say so", () => {
  const { page } = setup({
    "vocab/m/_ontology/Pallet.ttl": cls("Pallet", '; dcterms:subject t:pallet ; skos:definition "A thing with a weight."@en'),
    "vocab/m/_ontology/Steel.ttl": cls("Steel", "; rdfs:subClassOf to:Pallet"),
  });
  assert.match(page(T + "pallet"), /The class has a place of its own\. It is a top class\. Its narrower class is <a [^>]*>Steel<\/a>\./);
  assert.match(page(OT + "Pallet"), /The term has a place of its own\. Its broader term is <a [^>]*>Unit<\/a>\. Its narrower term is <a [^>]*>Euro pallet<\/a>\./);
  assert.match(page(T + "pallet"), /The <a href="..\/o\/Pallet.html">class<\/a> has a definition of its own\./);
});

test("a term with several classes names them in its views", () => {
  const { page } = setup({ "vocab/m/_ontology/Skid.ttl": cls("Skid", "; dcterms:subject t:pallet") });
  assert.match(page(T + "pallet"), /aria-current="page">The term<\/a><a [^>]*>The class Pallet<\/a><a [^>]*>The class Skid<\/a><\/nav>/);
});

test("the other view of a word, and where a new one could go", () => {
  const { V, O } = setup({ "vocab/m/_ontology/Steel.ttl": cls("Steel", "; rdfs:subClassOf to:Pallet") });
  assert.deepEqual([linkedWith(V, O, "term", T + "pallet"), linkedWith(V, O, "class", OT + "Pallet")], [[OT + "Pallet"], [T + "pallet"]]);
  assert.deepEqual([linkedWith(V, O, "term", T + "euro"), linkedWith(V, O, "class", OT + "Steel")], [[], []]);
  assert.deepEqual([classesAbove(V, O, T + "euro"), termsAbove(V, O, OT + "Steel")], [[OT + "Pallet"], [T + "pallet"]]);
  assert.deepEqual([classesAbove(V, O, T + "unit"), termsAbove(V, O, OT + "Unit")], [[], []]);
});

test("a term made for a class is linked from the class's file, which keeps the rest", () => {
  const path = "vocab/m/_ontology/Steel.ttl";
  const { V } = setup({ [path]: cls("Steel", '; rdfs:subClassOf to:Pallet ; skos:definition "A steel one."@en') });
  const form = { ...V.newForm("m", [T + "pallet"]), labels: { en: "Steel pallet" }, definitions: { en: "A pallet of steel." } };
  assert.deepEqual(V.saveChanges(form, { id: "steel" }).map((c) => c.path), ["vocab/m/steel.ttl"]);
  const changes = V.saveChanges({ ...form, forClass: OT + "Steel" }, { id: "steel" });
  assert.deepEqual(changes.map((c) => c.path), ["vocab/m/steel.ttl", path]);
  for (const c of changes) V.setFile(c.path, c.text);
  assert.deepEqual(linkedWith(V, V.ontology, "term", T + "steel"), [OT + "Steel"]);
  assert.match(changes[1].text, /subClassOf to:Pallet/);
  assert.match(changes[1].text, /A steel one\./); // another definition stays: its form then asks which one is right
});

test("formal notation, in Manchester syntax", () => {
  const { V, O, short } = setup({
    "vocab/m/_ontology/Pallet.ttl": cls("Pallet", `; rdfs:subClassOf to:Unit, [ a owl:Restriction ; owl:onProperty to:carries ; owl:someValuesFrom to:Unit ],
      [ a owl:Restriction ; owl:onProperty to:carries ; owl:someValuesFrom to:Unit ; owl:minCardinality 1 ] ; owl:hasKey ( to:carries )`),
  });
  assert.deepEqual(formalNotation(O, entity(V, O, OT + "Pallet"), short),
    { text: "Class: Pallet\n  SubClassOf:\n    Unit,\n    carries some Unit\n  HasKey:\n    carries", left: 1 }); // one it can't write: counted, not hidden
  assert.equal(formalNotation(O, entity(V, O, OT + "carries"), short).text,
    "ObjectProperty: carries\n  Domain:\n    Pallet\n  Range:\n    Unit\n  Characteristics:\n    Transitive");
  assert.equal(formalNotation(O, entity(V, O, OT + "Unit"), short), null);
});

test("one particular thing has the name of its class as its view", () => {
  const IT = SETTINGS.individualsNs;
  const thing = (id, name, rest) => HEAD + `@prefix i: <${IT}> .\ni:${id} a owl:NamedIndividual ${rest} ; rdfs:label "${name}"@en ; rdfs:isDefinedBy t:m ; dcterms:subject t:speedy .\n`;
  const word = term("speedy", "Speedy Freight");
  const { V, O, page } = setup({ "vocab/m/speedy.ttl": word, "vocab/m/_individuals/speedy.ttl": thing("speedy", "Speedy Freight", ", to:Pallet") });
  assert.deepEqual([linkedWith(V, O, "term", T + "speedy"), linkedWith(V, O, "individual", IT + "speedy")], [[IT + "speedy"], [T + "speedy"]]);
  assert.match(page(T + "speedy"), /aria-current="page">The term<\/a><a [^>]*>The pallet<\/a><\/nav>/);
  assert.match(page(IT + "speedy"), /The term<\/a><a [^>]*aria-current="page">The pallet<\/a><\/nav>/);
  assert.doesNotMatch(page(T + "speedy"), /other-place/);
  const plain = setup({ "vocab/m/speedy.ttl": word, "vocab/m/_individuals/fast.ttl": thing("fast", "Fast", "") });
  assert.match(plain.page(T + "speedy"), />The individual Fast<\/a><\/nav>/); // no class, and another name
  const old = setup({ "vocab/m/speedy.ttl": word, "vocab/m/_individuals/fast.ttl": thing("fast", "Fast", "; owl:deprecated true ; <http://www.w3.org/ns/adms#status> <http://purl.org/adms/status/Deprecated> ; dcterms:isReplacedBy t:speedy") });
  assert.deepEqual(linkedWith(old.V, old.O, "term", T + "speedy"), []); // replaced: only an old identifier
});
