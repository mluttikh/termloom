// The definition assistant (define.js): genus and differentia.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { definitionHelp, startFor } from "../../src/termloom/editor/define.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

const T = SETTINGS.baseIri, OT = SETTINGS.ontologyNs;
const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix t: <${T}> . @prefix to: <${OT}> .\n`;
const term = (id, rest) => HEAD + `t:${id} a skos:Concept ; skos:inScheme t:m ; ${rest} .\n`;
const files = {
  "vocab/m/_scheme.ttl": HEAD + 't:m a skos:ConceptScheme ; skos:prefLabel "M"@en .\n',
  "vocab/m/unit.ttl": term("unit", 'skos:prefLabel "Shipping unit"@en, "Verzendeenheid"@nl ; skos:topConceptOf t:m'),
  "vocab/m/pallet.ttl": term("pallet", 'skos:prefLabel "Pallet"@en ; skos:broader t:unit ; skos:definition "A flat structure for goods."@en'),
  "vocab/m/container.ttl": term("container", 'skos:prefLabel "Container"@en ; skos:broader t:unit ; skos:definition "A large steel box."@en'),
  "vocab/m/parcel.ttl": term("parcel", 'skos:prefLabel "Parcel"@en ; skos:broader t:unit'),
  "vocab/m/euro.ttl": term("euro", 'skos:prefLabel "Euro pallet"@en ; skos:broader t:pallet'),
  "vocab/m/_ontology/Unit.ttl": HEAD + 'to:Unit a owl:Class ; rdfs:label "Unit"@en ; rdfs:isDefinedBy t:m .\n',
  "vocab/m/_ontology/Box.ttl": HEAD + 'to:Box a owl:Class ; rdfs:label "Box"@en ; rdfs:subClassOf to:Unit ; rdfs:isDefinedBy t:m .\n',
  "vocab/m/_ontology/Crate.ttl": HEAD + 'to:Crate a owl:Class ; rdfs:label "Crate"@en ; rdfs:subClassOf to:Unit ; rdfs:isDefinedBy t:m .\n',
};
const V = new Vocabulary(SETTINGS, files);
const O = new Ontology(V);
const help = (o) => definitionHelp(V, O, { kind: "term", ...o });
const levels = (r) => r.notes.map((n) => n.level);

test("an empty definition starts with the nearest broader term", () => {
  const r = help({ key: T + "parcel", label: "Parcel", definition: "", parents: [T + "unit"] });
  assert.equal(r.start, "A shipping unit that ");
  assert.deepEqual(r.notes, []);
  assert.equal(startFor(V, O, OT + "Unit", "en"), "A unit that ");
  assert.equal(startFor(V, O, T + "unit", "nl"), "Een verzendeenheid die ");
  assert.equal(startFor(V, O, T + "unit", "ja"), ""); // no pattern for this language: no start
  assert.equal(help({ label: "Parcel", parents: [] }).start, "");
});

test("starting with the broader term is right; then set it apart from its siblings", () => {
  const r = help({ key: T + "parcel", label: "Parcel", definition: "A shipping unit that a person can carry.", parents: [T + "unit"] });
  assert.deepEqual(levels(r), ["ok"]);
  assert.deepEqual(r.siblings.map((s) => [s.name, s.definition]), [["Container", "A large steel box."], ["Pallet", "A flat structure for goods."]]);
  assert.equal(r.start, "");
});

test("a definition that uses its own name, or a synonym, is circular", () => {
  const r = help({ key: T + "parcel", label: "Parcel", synonyms: ["packet"], definition: "A shipping unit, parcels included.", parents: [T + "unit"] });
  assert.deepEqual(levels(r), ["warning", "ok"]);
  assert.match(r.notes[0].text, /uses the name it defines \("parcel"\)/);
  assert.match(help({ label: "Parcel", synonyms: ["packet"], definition: "Any packet." }).notes[0].text, /"packet"/);
  assert.deepEqual(levels(help({ label: "Parcel", definition: "A thing on a parcelling line." })), []); // a word that only starts with it
  // Further on it is part of another name, or an example: the check circular-definition doesn't mind it either.
  assert.deepEqual(levels(help({ label: "Pallet", definition: "A flat structure that can be lifted by a forklift or pallet jack." })), []);
});

test("a genus that isn't the broader term: further up, or something else", () => {
  const up = help({ key: T + "euro", label: "Euro pallet", definition: "A shipping unit of 120 by 80 cm.", parents: [T + "pallet"] });
  assert.deepEqual(levels(up), ["hint"]);
  assert.match(up.notes[0].text, /Shipping unit is further up\. Start with the nearest broader term, Pallet/);
  const other = help({ key: T + "parcel", label: "Parcel", definition: "A container for letters.", parents: [T + "pallet"] });
  assert.deepEqual([levels(other), other.notes[0].add], [["warning"], T + "container"]);
  const none = help({ key: T + "parcel", label: "Parcel", definition: "A container for letters.", parents: [] });
  assert.deepEqual([levels(none), none.notes[0].add], [["hint"], T + "container"]);
  assert.match(none.notes[0].text, /add Container as its broader term\?/);
  // The longest name wins: "Euro pallet", not "Euro".
  assert.equal(help({ key: T + "x", label: "X", definition: "A euro pallet with a lid.", parents: [] }).notes[0].add, T + "euro");
});

test("no recognisable genus: a hint to name the broader term", () => {
  const r = help({ key: T + "parcel", label: "Parcel", definition: "Something a person can carry.", parents: [T + "unit"] });
  assert.deepEqual(levels(r), ["hint"]);
  assert.match(r.notes[0].text, /start with its broader term, Shipping unit/);
});

test("classes: the same help, from the class hierarchy", () => {
  const r = definitionHelp(V, O, { key: OT + "Box", kind: "class", label: "Box", definition: "A unit with six sides.", parents: [OT + "Unit"] });
  assert.deepEqual(levels(r), ["ok"]);
  assert.deepEqual(r.siblings.map((s) => s.key), [OT + "Crate"]);
  const wrong = definitionHelp(V, O, { key: OT + "Box", kind: "class", label: "Box", definition: "A crate with a lid.", parents: [OT + "Unit"] });
  assert.deepEqual([levels(wrong), wrong.notes[0].add], [["warning"], OT + "Crate"]);
});

test("what is below it is never proposed as its broader class or term", () => {
  const unit = definitionHelp(V, O, { key: OT + "Unit", kind: "class", label: "Unit", definition: "A box or a crate that holds goods.", parents: [] });
  assert.deepEqual(unit.notes, []);
  assert.deepEqual(help({ key: T + "unit", label: "Shipping unit", definition: "A euro pallet, or anything else that holds goods.", parents: [] }).notes, []);
  assert.equal(help({ key: T + "container", label: "Container", definition: "A pallet with walls.", parents: [] }).notes[0].add, T + "pallet");
});
