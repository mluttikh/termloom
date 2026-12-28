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

test("the engine: issues for contradictions and tests that can't run; the guide; the results", () => {
  const S = { ...SETTINGS, modules: [{ id: "m", path: "vocab/m", title: "M", aim: "ontology" }] };
  const tests = ["Every Euro pallet is a Shipping unit", "Every Euro pallet is a Container", "Every Wibble is a Pallet", "Every Pallet is a Party"]
    .map((text) => ({ text, module: "m", file: "questions/m.yaml" }));
  const out = checkProject({ settings: S, files: { "vocab/m/_ontology/all.ttl": TTL }, tests });
  const cards = out.issues.filter((i) => i.rule === "test-card");
  assert.deepEqual(cards.map((i) => i.severity).sort(), ["info", "warning"], "a name that isn't there yet is a note");
  assert.ok(cards.every((i) => i.file === "questions/m.yaml"));
  assert.deepEqual(out.tests.map((r) => r.outcome), ["holds", "contradicts", "cannot-run", "absent"]);
  assert.match(out.guide.m.steps.at(-1).detail, /, 1 of 4 test cards true$/);
  assert.doesNotMatch(checkProject({ settings: S, files: { "vocab/m/_ontology/all.ttl": TTL } }).guide.m.steps.at(-1).detail, /test card/);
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

test("a test written before the model says what isn't there yet, not that the sentence is wrong", () => {
  const said = (text) => { const r = run(text); return [r.missing, r.words]; };
  // Pallet and Euro pallet are terms too, which doesn't make them individuals.
  assert.deepEqual(said("Slow Freight is a Shipper"), ["slow freight", 'There is no individual called "slow freight" yet.']);
  assert.deepEqual(said("Speedy Freight is a Carrier"), ["carrier", 'There is no class called "carrier" yet.']);
  assert.deepEqual(said("Every Shipment has carrier exactly 1 Shipper"), ["has carrier", 'There is no property called "has carrier" yet.']);
  assert.deepEqual(said("Every Shipment has exactly 1 carrier"), ["has carrier", 'There is no property called "has carrier" yet.']);
  assert.deepEqual(said("Every Shipment has shipper exactly 1 Carrier"), ["carrier", 'There is no class called "carrier" yet.']);
  assert.deepEqual(said("No Pallet is a Crate"), ["crate", 'There is nothing called "crate" in the ontology yet.']);
  for (const text of ["Pallet is a Shipping unit", "Every Shipment quickly", "Pallets are nice"]) {
    assert.equal(run(text).missing, undefined, text);
    assert.match(run(text).words, /doesn't understand/, text);
  }
  const cards = checkProject({ settings: { ...SETTINGS, modules: [{ id: "m", path: "vocab/m", title: "M" }] }, files: { "vocab/m/_ontology/all.ttl": TTL },
    tests: ["Slow Freight is a Shipper", "Pallets are nice"].map((text) => ({ text, module: "m", file: "questions/m.yaml" })) }).issues.filter((i) => i.rule === "test-card");
  assert.deepEqual(cards.map((i) => [i.severity, /"([^"]*)"/.exec(i.message)[1]]), [["error", "Pallets are nice"], ["info", "Slow Freight is a Shipper"]]);
});

test("a property whose name starts with is", () => {
  const h = new Graph();
  for (const t of parse(TTL + `o:partOf a owl:ObjectProperty ; rdfs:label "is part of"@en .
o:Load a owl:Class ; rdfs:label "Load"@en ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty o:partOf ; owl:onClass o:Shipment ; owl:qualifiedCardinality 1 ] .\n`).triples) h.add(t);
  const said = (text) => runTests(h, [{ text }])[0];
  assert.equal(said("Every Load is part of exactly 1 Shipment").outcome, "holds");
  assert.equal(said("All loads are part of a Shipment").outcome, "holds");
  assert.equal(said("Every Load is part of at least 2 Shipments").outcome, "contradicts");
  assert.equal(said("Every Load is part of exactly 1 Train").missing, "train");
  assert.equal(said("Every Load is a Shipment").outcome, "absent");
});

test("a card may name a class or property of an ontology used read-only, but not as its subject", () => {
  const own = new Graph(), theirs = new Graph(), U = "https://up.example/";
  for (const t of parse(`${HEAD}@prefix u: <${U}> .
o:Pallet a owl:Class ; rdfs:label "Pallet"@en ; rdfs:subClassOf u:Artifact, [ a owl:Restriction ; owl:onProperty u:madeBy ; owl:someValuesFrom u:Person ] .
o:Site a owl:Class ; rdfs:label "Site"@en .`).triples) own.add(t);
  for (const t of parse(`${HEAD}@prefix u: <${U}> .
u:Artifact a owl:Class ; rdfs:label "Material Artifact"@en ; rdfs:subClassOf u:Thing . u:Thing a owl:Class ; rdfs:label "material thing"@en .
u:Event a owl:Class ; rdfs:label "event"@en ; owl:disjointWith u:Thing . u:Person a owl:Class ; rdfs:label "Person"@en .
u:site a owl:Class ; rdfs:label "site"@en . u:madeBy a owl:ObjectProperty ; rdfs:label "made by"@en .`).triples) theirs.add(t);
  own.outside = theirs;
  const check = (text) => runTests(own, [{ text }])[0];
  assert.equal(check("Every Pallet is a Material Artifact").outcome, "holds");
  assert.equal(check("Every Pallet is a material thing").outcome, "holds");
  assert.equal(check("No Pallet is an event").outcome, "holds");
  assert.equal(check("Every Pallet made by a Person").outcome, "holds");
  assert.match(check("Every Pallet is an event").words, /Pallet and event never overlap/);
  assert.equal(readTest(own, "Every Pallet is a Site").y, OT + "Site", "the project's own name goes first");
  assert.equal(check("Every event is a Pallet").outcome, "cannot-run");
  own.outside = null; own.forget();
  assert.equal(check("Every Pallet is a Material Artifact").missing, "material artifact");
});

test("a card reads the full definition of a class: one of several kinds, and what its members have", () => {
  const g = new Graph();
  for (const t of parse(`${HEAD}
o:Load a owl:Class ; rdfs:label "Load"@en . o:Site a owl:Class ; rdfs:label "Site"@en . o:Party a owl:Class ; rdfs:label "Party"@en .
o:has a owl:ObjectProperty ; rdfs:label "owns"@en . o:until a owl:ObjectProperty ; rdfs:label "stopped at"@en .
o:Long a owl:Class ; rdfs:label "Long load"@en ; rdfs:subClassOf o:Load . o:Pump a owl:Class ; rdfs:label "Pump"@en .
o:Old a owl:Class ; rdfs:label "Old load"@en ; rdfs:subClassOf o:Load , [ a owl:Restriction ; owl:onProperty o:until ; owl:someValuesFrom o:Site ] .
o:Bulky a owl:Class ; rdfs:label "Bulky load"@en ; owl:equivalentClass [ a owl:Class ; owl:intersectionOf ( o:Load [ a owl:Class ; owl:unionOf (
  o:Long o:Pump [ a owl:Restriction ; owl:onProperty o:until ; owl:someValuesFrom o:Site ] [ a owl:Class ; owl:complementOf o:Site ] ) ] ) ] .
o:Owner a owl:Class ; rdfs:label "Owner"@en ; owl:equivalentClass [ a owl:Class ; owl:intersectionOf ( o:Party
  [ a owl:Restriction ; owl:onProperty o:has ; owl:someValuesFrom o:Load ] ) ] .`).triples) g.add(t);
  const check = (text) => runTests(g, [{ text }])[0];
  assert.equal(check("Every Long load is a Bulky load").outcome, "holds");
  assert.ok(check("Every Long load is a Bulky load").why.length);
  assert.equal(check("Every Old load is a Bulky load").outcome, "holds");
  assert.equal(check("Every Pump is a Bulky load").outcome, "absent", "it isn't a load");
  assert.equal(check("Every Load is a Bulky load").outcome, "absent");
  assert.equal(check("Every Bulky load is a Load").outcome, "holds");
  assert.equal(check("Every Bulky load is a Long load").outcome, "absent");
  assert.equal(check("Every Owner owns a Load").outcome, "holds");
  assert.equal(check("Every Party owns a Load").outcome, "absent");
});
