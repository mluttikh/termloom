// The Consequence panel (consequences.js): what an edit does, beyond the statements it changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "../../src/termloom/editor/turtle.js";
import { Graph } from "../../src/termloom/editor/store.js";
import { consequences } from "../../src/termloom/editor/consequences.js";

const O = "https://example.org/o/";
const HEAD = `@prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix o: <${O}> .\n`;
const g = new Graph();
for (const t of parse(HEAD + `
o:Unit a owl:Class ; rdfs:label "Shipping unit" .
o:Pallet a owl:Class ; rdfs:label "Pallet" ; rdfs:subClassOf o:Unit .
o:EuroPallet a owl:Class ; rdfs:label "Euro pallet" ; rdfs:subClassOf o:Pallet .
o:Container a owl:Class ; rdfs:label "Container" ; rdfs:subClassOf o:Unit .
o:Asset a owl:Class ; rdfs:label "Asset" ; owl:disjointWith o:Person ;
  rdfs:subClassOf [ a owl:Restriction ; owl:onProperty o:hasOwner ; owl:someValuesFrom o:Person ] .
o:Person a owl:Class ; rdfs:label "Person" .
o:hasOwner a owl:ObjectProperty ; rdfs:label "has owner" .
o:p1 a owl:NamedIndividual, o:EuroPallet ; rdfs:label "Pallet 1" .
`).triples) g.add(t);
const labels = new Map([...g.withPredicate("http://www.w3.org/2000/01/rdf-schema#label")].map(([s, , o]) => [s.v, o.v]));
const name = (v) => labels.get(v) || v.split("/").pop();
const I = (v) => ({ t: "iri", v: O + v });
const SUB = { t: "iri", v: "http://www.w3.org/2000/01/rdf-schema#subClassOf" };
const tests = [{ text: "Every Euro pallet is a Shipping unit" }, { text: "Every Pallet is an Asset" }, { text: "No Pallet is a Person" }];

test("a new broader class: what it is now, its rules, never overlaps, tests, and what changes with it", () => {
  const after = g.with([], [[I("Pallet"), SUB, I("Asset")]]);
  const found = consequences(g, after, { self: O + "Pallet", name, tests });
  const texts = found.map((c) => c.text);
  assert.deepEqual(texts.slice(0, 2), ['The test "Every Pallet is an Asset" now holds.', 'The test "No Pallet is a Person" now holds.'], "tests first");
  assert.ok(texts.includes("Pallet is now also a kind of Asset."));
  assert.ok(texts.includes("Every Pallet now also has a rule from Asset: has owner some Person."));
  assert.ok(texts.includes("Pallet now never overlaps with Person."));
  assert.ok(texts.includes("1 narrower class changes with it (now also Asset): Euro pallet."));
  assert.ok(texts.includes("1 member changes with it: Pallet 1."));
  const rule = found.find((c) => c.text.startsWith("Every Pallet now also has a rule"));
  assert.deepEqual(rule.why.map((w) => w.text), ["Pallet is a kind of Asset.", "Every Asset: has owner some Person."]);
  assert.equal(rule.focus, O + "Asset");
});

test("a broader class taken away: no longer, and the tests that don't follow any more, with how it was", () => {
  const after = g.with([...g.objects(I("Pallet"), SUB.v)].map((o) => [I("Pallet"), SUB, o]).map((t) => g.about(I("Pallet")).find((x) => x[1].v === SUB.v && x[2].v === t[2].v)), []);
  const found = consequences(g, after, { self: O + "Pallet", name, tests });
  const t = found.find((c) => c.text.startsWith('The test "Every Euro pallet'));
  assert.equal(t.text, 'The test "Every Euro pallet is a Shipping unit" now doesn\'t follow any more.');
  assert.equal(t.sign, "-");
  assert.deepEqual(t.why.map((w) => w.text), ["Before: Euro pallet is a kind of Pallet.", "Before: Pallet is a kind of Shipping unit."]);
  assert.ok(found.some((c) => c.text === "Pallet is no longer a kind of Shipping unit."));
});

test("an individual: the classes it is now a member of; a new name is known to the tests", () => {
  const TYPE = { t: "iri", v: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type" };
  const after = g.with([], [[I("p1"), TYPE, I("Asset")]]);
  const found = consequences(g, after, { self: O + "p1", kind: "individual", name, tests: [{ text: "Pallet One is an Asset" }], names: ["Pallet One"] });
  assert.equal(found[0].text, 'The test "Pallet One is an Asset" now holds.');
  const asset = found.find((c) => c.text === "Pallet 1 is now also a member of Asset.");
  assert.deepEqual(asset.why, [], "one step says no more than the line");
});

test("nothing that matters changes: nothing to say", () => {
  assert.deepEqual(consequences(g, g.with([], []), { self: O + "Pallet", name, tests }), []);
});

test("what follows: a rule that makes it a kind of another class, through a property's domain", () => {
  const h = new Graph();
  for (const t of parse(HEAD + `
o:Shipment a owl:Class ; rdfs:label "Shipment" .
o:Parcel a owl:Class ; rdfs:label "Parcel" .
o:hasShipper a owl:ObjectProperty ; rdfs:label "has shipper" ; rdfs:domain o:Shipment .
`).triples) h.add(t);
  const r = { t: "bnode", v: "r1" };
  const after = h.with([], [[I("Parcel"), SUB, r], [r, { t: "iri", v: "http://www.w3.org/2002/07/owl#onProperty" }, I("hasShipper")],
    [r, { t: "iri", v: "http://www.w3.org/2002/07/owl#someValuesFrom" }, { t: "iri", v: "http://www.w3.org/2002/07/owl#Thing" }]]);
  const nm = (v) => ({ [O + "Shipment"]: "Shipment", [O + "Parcel"]: "Parcel", [O + "hasShipper"]: "has shipper" })[v] || v.split("/").pop();
  const found = consequences(h, after, { self: O + "Parcel", name: nm });
  const line = found.find((c) => c.text === "Parcel is now also a kind of Shipment.");
  assert.ok(line, JSON.stringify(found.map((c) => c.text)));
  assert.deepEqual(line.why.map((w) => w.text), ["Every Parcel: has shipper something.", 'Anything with "has shipper" is a Shipment.']);
});

const DOMAIN = { t: "iri", v: "http://www.w3.org/2000/01/rdf-schema#domain" };
const RANGE = { t: "iri", v: "http://www.w3.org/2000/01/rdf-schema#range" };
const of = (before, after, prop) => consequences(before, after, { self: O + prop, kind: "property", name, tests: [] });

test("a property's new domain: everything that has it counts as a member, and which classes that makes something else", () => {
  const found = of(g, g.with([], [[I("hasOwner"), DOMAIN, I("Unit")]]), "hasOwner");
  assert.deepEqual(found.map((c) => c.text), ['Anything with "has owner" now counts as a Shipping unit.', "Asset is now also a kind of Shipping unit."]);
  assert.match(found[0].why[0].text, /^A domain refuses nothing/);
  assert.deepEqual(found[1].why.map((w) => w.text).at(-1), 'Anything with "has owner" is a Shipping unit.');
});

test("a narrower domain: every one of the class it was before, not only the ones you meant", () => {
  const was = [I("hasOwner"), DOMAIN, I("Unit")];
  const wide = g.with([], [was]);
  const found = of(wide, wide.with([was], [[I("hasOwner"), DOMAIN, I("Pallet")]]), "hasOwner");
  assert.deepEqual(found.map((c) => c.text), ['Every Shipping unit with "has owner" now counts as a Pallet.', "Asset is now also a kind of Pallet."]);
  assert.match(found[0].why[1].text, /leave the domain at Shipping unit/);
});

test("a wider domain, or none: what no longer follows, with how it was", () => {
  const was = [I("hasOwner"), DOMAIN, I("Pallet")];
  const narrow = g.with([], [was]);
  const found = of(narrow, narrow.with([was], [[I("hasOwner"), DOMAIN, I("Unit")]]), "hasOwner");
  assert.deepEqual(found.map((c) => c.text), ['Having "has owner" no longer makes something a Pallet.', "Asset is no longer a kind of Pallet."]);
  assert.match(found[1].why[0].text, /^Before: /);
});

test("a range: what it links to counts as a member; a domain that can't be, first", () => {
  assert.deepEqual(of(g, g.with([], [[I("hasOwner"), RANGE, I("Person")]]), "hasOwner").map((c) => c.text),
    ['Anything that "has owner" links to now counts as a Person.']);
  const found = of(g, g.with([], [[I("hasOwner"), DOMAIN, I("Person")]]), "hasOwner"); // an Asset is never a Person
  assert.equal(found[0].sign, "!");
  assert.equal(found[0].text, "Asset can now never have members.");
  const value = { t: "iri", v: "http://www.w3.org/2001/XMLSchema#date" };
  assert.deepEqual(of(g, g.with([], [[I("hasOwner"), RANGE, value]]), "hasOwner"), []); // a kind of value is no class
});
