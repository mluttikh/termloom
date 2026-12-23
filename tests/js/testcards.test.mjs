// Test cards (testcards.js): plain sentences about what the ontology must say, each with an outcome (holds,
// doesn't follow yet, contradicts, can't be checked) and the steps of why.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "../../src/termloom/editor/turtle.js";
import { Graph } from "../../src/termloom/editor/store.js";
import { runTests, readTest } from "../../src/termloom/editor/testcards.js";
import { checkProject } from "../../src/termloom/editor/checks.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

const OT = SETTINGS.ontologyNs, T = SETTINGS.baseIri;
const HEAD = `@prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix o: <${OT}> . @prefix t: <${T}> .\n`;
const TTL = HEAD + `
o:Unit a owl:Class ; rdfs:label "Shipping unit"@en .
o:Pallet a owl:Class ; rdfs:label "Pallet"@en ; rdfs:subClassOf o:Unit .
o:EuroPallet a owl:Class ; rdfs:label "Euro pallet"@en ; rdfs:subClassOf o:Pallet .
o:Container a owl:Class ; rdfs:label "Container"@en ; rdfs:subClassOf o:Unit .
o:Party a owl:Class ; rdfs:label "Party"@en .
o:Shipper a owl:Class ; rdfs:label "Shipper"@en ; rdfs:subClassOf o:Party .
o:Shipment a owl:Class ; rdfs:label "Shipment"@en ;
  rdfs:subClassOf [ a owl:Restriction ; owl:onProperty o:hasShipper ; owl:qualifiedCardinality "1"^^xsd:nonNegativeInteger ; owl:onClass o:Shipper ] ,
    [ a owl:Restriction ; owl:onProperty o:containsUnit ; owl:allValuesFrom o:Pallet ] .
o:Pallet owl:disjointWith o:Container .
o:hasShipper a owl:ObjectProperty ; rdfs:label "has shipper"@en .
o:containsUnit a owl:ObjectProperty ; rdfs:label "contains unit"@en .
o:grossWeight a owl:DatatypeProperty ; rdfs:label "gross weight"@en .
o:speedy a owl:NamedIndividual, o:Shipper ; rdfs:label "Speedy Freight"@en .
t:pallet a skos:Concept ; skos:prefLabel "Pallet"@en .
t:euro a skos:Concept ; skos:prefLabel "Euro pallet"@en ; skos:broader t:pallet .
`;
const g = new Graph();
for (const t of parse(TTL).triples) g.add(t);
const run = (text) => runTests(g, [{ text, module: "m", file: "questions/m.yaml" }])[0];
const outcome = (text) => run(text).outcome;

test("is a kind of: holds with the steps, doesn't follow yet, contradicts", () => {
  const r = run("Every Euro pallet is a Shipping unit");
  assert.equal(r.outcome, "holds");
  assert.deepEqual(r.why.map((w) => w.text), ["Euro pallet is a kind of Pallet.", "Pallet is a kind of Shipping unit."]);
  assert.equal(r.why[0].focus, OT + "EuroPallet", "each step links to what it is about");
  assert.equal(outcome("All euro pallets are shipping units."), "holds", "plurals, capitals, a full stop");
  assert.equal(outcome("Every Euro pallet is a kind of Pallet"), "holds");
  assert.equal(outcome("Every Pallet is a Party"), "absent");
  const c = run("Every Euro pallet is a Container");
  assert.equal(c.outcome, "contradicts");
  assert.deepEqual(c.why.map((w) => w.text), ["Euro pallet is a kind of Pallet.", "Pallet and Container never overlap."]);
});

test("never overlap, and terms: narrower than", () => {
  assert.equal(outcome("No Euro pallet is a Container"), "holds");
  assert.equal(outcome("No Pallets are Containers"), "holds");
  assert.equal(outcome("No Pallet is a Party"), "absent");
  assert.equal(outcome("No Euro pallet is a Pallet"), "contradicts");
  const r = run("Every Euro pallet is a Pallet");
  assert.equal(r.outcome, "holds", "a class before a term with the same name");
  assert.equal(r.why[0].focus, OT + "EuroPallet");
  assert.equal(readTest(g, "Every Euro pallet is a Pallet").kind, "class");
});

test("rules: exactly, at least, at most, only; has <property>", () => {
  const r = run("Every Shipment has shipper exactly 1 Shipper");
  assert.equal(r.outcome, "holds");
  assert.deepEqual(r.why.map((w) => w.text), ["Shipment has shipper exactly 1 Shipper."], "one step for exactly");
  assert.equal(outcome("Every Shipment has shipper a Party"), "holds", "a kind of the filler");
  assert.equal(outcome("Every Shipment has shipper at most 3 Shippers"), "holds");
  assert.equal(outcome("Every Shipment has shipper at least 2 Shippers"), "contradicts");
  assert.match(run("Every Shipment has shipper at least 2 Shippers").words, /at most 1 Shipper, so not at least 2/);
  assert.equal(outcome("Every Shipment contains unit only Shipping units"), "holds");
  assert.equal(outcome("Every Shipment contains unit only Euro pallets"), "absent");
  assert.equal(outcome("Every Shipment contains unit a Container"), "contradicts", "only Pallets, which never overlap");
  assert.equal(outcome("Every Shipment has gross weight"), "absent");
  assert.equal(readTest(g, "Every Shipment has gross weight").has, true);
});

test("individuals", () => {
  const r = run("Speedy Freight is a Party");
  assert.equal(r.outcome, "holds");
  assert.deepEqual(r.why.map((w) => w.text), ["Speedy Freight is a Shipper.", "Shipper is a kind of Party."]);
  assert.equal(outcome("Speedy Freight is a Pallet"), "absent");
});

test("can't be checked: a name that isn't there, a sentence termloom doesn't understand", () => {
  const r = run("Every Wibble is a Pallet");
  assert.equal(r.outcome, "cannot-run");
  assert.match(r.words, /nothing called "wibble"/);
  assert.equal(outcome("Every Pallet is a Wobble"), "cannot-run");
  assert.match(run("Pallets are nice").words, /doesn't understand/);
});

test("the engine: issues for contradictions and tests that can't run; readiness; the results", () => {
  const S = { ...SETTINGS, stages: { draft: "Draft", metadata: "Metadata", taxonomy: "Taxonomy", thesaurus: "Thesaurus", ontology: "Ontology", "knowledge-graph": "Knowledge graph" }, modules: [{ id: "m", path: "vocab/m", title: "M", stage: "ontology" }] };
  const tests = ["Every Euro pallet is a Shipping unit", "Every Euro pallet is a Container", "Every Wibble is a Pallet", "Every Pallet is a Party"]
    .map((text) => ({ text, module: "m", file: "questions/m.yaml" }));
  const out = checkProject({ settings: S, files: { "vocab/m/_ontology/all.ttl": TTL }, tests });
  const cards = out.issues.filter((i) => i.rule === "test-card");
  assert.deepEqual(cards.map((i) => i.severity).sort(), ["error", "warning"]);
  assert.ok(cards.every((i) => i.file === "questions/m.yaml"));
  assert.deepEqual(out.tests.map((r) => r.outcome), ["holds", "contradicts", "cannot-run", "absent"]);
  const check = out.readiness.m.checks.find((c) => c.text === "Every test card holds");
  assert.equal(check.ok, false);
  assert.equal(check.detail, "1 of 4 hold");
  assert.equal(checkProject({ settings: S, files: { "vocab/m/_ontology/all.ttl": TTL } }).readiness.m.checks.find((c) => c.text === "Every test card holds"), undefined,
    "no check without test cards");
});

test("incoherent: a kind of a class it never overlaps with contradicts both ways", () => {
  const h = new Graph();
  for (const t of parse(TTL + `o:Pallet rdfs:subClassOf o:Container .\n`).triples) h.add(t);
  const [a, b] = runTests(h, [{ text: "No Pallet is a Container" }, { text: "Every Euro pallet is a Container" }]);
  assert.equal(a.outcome, "contradicts");
  assert.match(a.words, /Pallet can never have members/);
  assert.equal(b.outcome, "contradicts");
});

test("what follows: a test holds through termloom's reasoner, with its steps", () => {
  const h = new Graph();
  for (const t of parse(TTL + `o:Parcel a owl:Class ; rdfs:label "Parcel"@en ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty o:hasShipper ; owl:someValuesFrom owl:Thing ] .
o:hasShipper rdfs:domain o:Shipment .\n`).triples) h.add(t);
  const [a] = runTests(h, [{ text: "Every Parcel is a Shipment" }]);
  assert.equal(a.outcome, "holds");
  assert.deepEqual(a.why.map((w) => w.text), ["Every Parcel: has shipper something.", 'Anything with "has shipper" is a Shipment.']);
});
