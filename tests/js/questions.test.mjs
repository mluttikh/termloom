// Competency-question templates (questions.js): a question in one of a few forms is read against the
// ontology: what it presupposes that isn't there yet, and the query that answers it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "../../src/termloom/editor/turtle.js";
import { Graph } from "../../src/termloom/editor/store.js";
import { readQuestion } from "../../src/termloom/editor/questions.js";

const O = "https://example.org/o/";
const g = new Graph();
for (const t of parse(`@prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix o: <${O}> .
o:Unit a owl:Class ; rdfs:label "Shipping unit"@en .
o:Pallet a owl:Class ; rdfs:label "Pallet"@en ; rdfs:subClassOf o:Unit .
o:Shipment a owl:Class ; rdfs:label "Shipment"@en .
o:Carrier a owl:Class ; rdfs:label "Carrier"@en .
o:Mode a owl:Class ; rdfs:label "Transport mode"@en .
o:road a owl:NamedIndividual, o:Mode ; rdfs:label "Road"@en .
o:hasCarrier a owl:ObjectProperty ; rdfs:label "has carrier"@en ; rdfs:domain o:Shipment .
o:usesMode a owl:ObjectProperty ; rdfs:label "uses transport mode"@en .
o:storedIn a owl:ObjectProperty ; rdfs:label "stored in"@en .
o:weight a owl:DatatypeProperty ; rdfs:label "gross weight"@en ; rdfs:domain o:Unit .
`).triples) g.add(t);
const read = (text) => readQuestion(g, text);

test("which kinds of X: its narrower classes, from the vocabulary alone", () => {
  const r = read("Which kinds of shipping unit are there?");
  assert.equal(r.form, "kinds");
  assert.equal(r.needsData, false);
  assert.match(r.query, new RegExp(`subClassOf>\\+ <${O}Unit>`));
  assert.deepEqual(read("What types of wibble exist?").missing, ['There is nothing called "wibble" in the ontology yet.']);
});

test("which Xs P Y: plural subjects and their verbs, has, a class or one individual", () => {
  const road = read("Which shipments use transport mode road?");
  assert.equal(road.form, "relation");
  assert.match(road.query, new RegExp(`<${O}usesMode> <${O}road>`));
  const carrier = read("Which shipments have a carrier?");
  assert.match(carrier.query, new RegExp(`<${O}hasCarrier> \\?value`));
  assert.match(read("Which shipments have carrier a Carrier?").query, new RegExp(`\\?value <[^>]+type>/<[^>]+subClassOf>\\* <${O}Carrier>`));
  assert.match(read("Which pallets are stored in a shipping unit?").query, new RegExp(`<${O}storedIn> \\?value`), "without the are");
  assert.deepEqual(read("Which shipments contain dangerous goods?").missing, ['There is no property in "contain dangerous goods" in the ontology yet.']);
  assert.deepEqual(read("Which shipments use transport mode Teleport?").missing, ['There is nothing called "teleport" in the ontology yet.']);
  assert.deepEqual(read("Which pallets have carrier a Carrier?").notes, ["Has carrier is for Shipment, not Pallet: nothing says a Pallet has it."]);
});

test("which Xs are there, and what is the P of a X", () => {
  assert.equal(read("Which transport modes are there?").form, "members");
  const w = read("What is the gross weight of a pallet?");
  assert.equal(w.form, "value");
  assert.match(w.query, new RegExp(`<${O}weight> \\?value`));
  assert.deepEqual(w.notes, [], "a pallet is a shipping unit");
});

test("other questions are left alone", () => {
  assert.equal(read("Who is the carrier of a shipment?").form, null);
  assert.equal(read("Is every pallet a shipping unit?").form, null);
});

test("kinds of a class without narrower classes: its members, or the narrower terms of its term", () => {
  const ask = (more) => {
    const h = new Graph();
    for (const t of parse(`@prefix o: <${O}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix dcterms: <http://purl.org/dc/terms/> .
o:Seal a owl:Class ; rdfs:label "Seal"@en ; dcterms:subject o:seal . o:seal a skos:Concept ; skos:prefLabel "seal"@en . ${more}`).triples) h.add(t);
    return readQuestion(h, "Which kinds of seal are there?").query;
  };
  assert.match(ask(""), /subClassOf>\+/);
  assert.match(ask("o:bolt a skos:Concept ; skos:broader o:seal ."), new RegExp(`broader>\\+ <${O}seal>`));
  assert.match(ask("o:bolt a skos:Concept ; skos:broader o:seal . o:b a o:Seal ."), new RegExp(`type> <${O}Seal>`));
  assert.match(ask("o:b a o:Seal . o:Bolt a owl:Class ; rdfs:subClassOf o:Seal ."), /subClassOf>\+/);
});
