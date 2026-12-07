// The EL reasoner (el.js): what follows from the ontology, with the statements that make it so.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "../../src/termloom/editor/turtle.js";
import { Graph } from "../../src/termloom/editor/store.js";
import { Reasoner } from "../../src/termloom/editor/el.js";

const O = "https://example.org/o/";
const HEAD = `@prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> . @prefix o: <${O}> .\n`;
const graph = (ttl) => { const g = new Graph(); for (const t of parse(HEAD + ttl).triples) g.add(t); return g; };
const names = (g) => new Map([...g.withPredicate("http://www.w3.org/2000/01/rdf-schema#label")].map(([s, , o]) => [s.v, o.v]));
const reasoner = (ttl) => { const g = graph(ttl), n = names(g); return new Reasoner(g, { name: (v) => n.get(v) || v.split("/").pop() }); };
const sorted = (set) => [...set].map((v) => v.replace(O, "")).sort();

test("kinds of, through 'and' and full definitions", () => {
  const r = reasoner(`
o:Vehicle a owl:Class ; rdfs:label "Vehicle" .
o:Motor a owl:Class ; rdfs:label "Motor" .
o:MotorVehicle a owl:Class ; rdfs:label "Motor vehicle" ; owl:equivalentClass [ owl:intersectionOf ( o:Vehicle [ a owl:Restriction ; owl:onProperty o:hasPart ; owl:someValuesFrom o:Motor ] ) ] .
o:Lorry a owl:Class ; rdfs:label "Lorry" ; rdfs:subClassOf o:Vehicle , [ a owl:Restriction ; owl:onProperty o:hasPart ; owl:someValuesFrom o:Diesel ] .
o:Diesel a owl:Class ; rdfs:label "Diesel engine" ; rdfs:subClassOf o:Motor .
o:hasPart a owl:ObjectProperty ; rdfs:label "has part" .
`);
  assert.deepEqual(sorted(r.superclasses(O + "Lorry")), ["Diesel", "Motor", "MotorVehicle", "Vehicle"].filter((x) => !["Diesel", "Motor"].includes(x)));
  assert.ok(r.isA(O + "Lorry", O + "MotorVehicle"), "inferred: a vehicle with a motor part");
  assert.deepEqual(r.why(O + "Lorry", O + "MotorVehicle").map((s) => s.text), [
    "Every Lorry: has part some Diesel engine.",
    "Diesel engine is a kind of Motor.",
    "Lorry is a kind of Vehicle.",
    "Motor vehicle is exactly Vehicle and has part some Motor.",
  ]);
});

test("domains, ranges, sub-properties and chains", () => {
  const r = reasoner(`
o:Shipment a owl:Class ; rdfs:label "Shipment" .
o:Party a owl:Class ; rdfs:label "Party" .
o:Parcel a owl:Class ; rdfs:label "Parcel" ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty o:hasShipper ; owl:someValuesFrom owl:Thing ] .
o:Shipper a owl:Class ; rdfs:label "Shipper" ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty o:inCountry ; owl:someValuesFrom o:EU ] .
o:EU a owl:Class ; rdfs:label "EU country" .
o:Exported a owl:Class ; rdfs:label "Shipped from the EU" ; owl:equivalentClass [ a owl:Restriction ; owl:onProperty o:fromCountry ; owl:someValuesFrom o:EU ] .
o:hasShipper a owl:ObjectProperty ; rdfs:label "has shipper" ; rdfs:domain o:Shipment ; rdfs:range o:Shipper ; rdfs:subPropertyOf o:hasParty .
o:hasParty a owl:ObjectProperty ; rdfs:label "has party" ; rdfs:range o:Party .
o:inCountry a owl:ObjectProperty ; rdfs:label "in country" .
o:fromCountry a owl:ObjectProperty ; rdfs:label "from country" ; owl:propertyChainAxiom ( o:hasShipper o:inCountry ) .
`);
  assert.ok(r.isA(O + "Parcel", O + "Shipment"), "the domain of has shipper");
  assert.ok(r.isA(O + "Parcel", O + "Exported"), "has shipper, then in country, gives from country");
  const why = r.why(O + "Parcel", O + "Exported").map((s) => s.text);
  assert.ok(why.includes('"has shipper" then "in country" gives "from country".'));
  assert.ok(why.includes('The values of "has shipper" are always a Shipper.'));
  const g2 = reasoner(`
o:Party a owl:Class ; rdfs:label "Party" .
o:Shipment a owl:Class ; rdfs:label "Shipment" ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty o:hasShipper ; owl:someValuesFrom o:Thing ] .
o:Thing a owl:Class ; rdfs:label "Thing" .
o:hasShipper a owl:ObjectProperty ; rdfs:subPropertyOf o:hasParty .
o:hasParty a owl:ObjectProperty ; rdfs:range o:Party .
o:Partied a owl:Class ; owl:equivalentClass [ a owl:Restriction ; owl:onProperty o:hasParty ; owl:someValuesFrom o:Party ] .
`);
  assert.ok(g2.isA(O + "Shipment", O + "Partied"), "a sub-property's value gets the range of its super-property");
});

test("never members: never overlap, through somes and domains; the steps", () => {
  const r = reasoner(`
o:Person a owl:Class ; rdfs:label "Person" ; owl:disjointWith o:Company .
o:Company a owl:Class ; rdfs:label "Company" .
o:Carrier a owl:Class ; rdfs:label "Carrier" ; rdfs:subClassOf o:Company .
o:Driver a owl:Class ; rdfs:label "Driver" ; rdfs:subClassOf o:Person , [ a owl:Restriction ; owl:onProperty o:employs ; owl:someValuesFrom o:Person ] .
o:employs a owl:ObjectProperty ; rdfs:label "employs" ; rdfs:domain o:Company .
o:Odd a owl:Class ; rdfs:label "Odd" ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty o:drivenBy ; owl:someValuesFrom o:Driver ] .
o:drivenBy a owl:ObjectProperty ; rdfs:label "driven by" .
`);
  assert.ok(r.never(O + "Driver"), "a person that employs someone is a company");
  assert.ok(r.never(O + "Odd"), "what has a value that can't exist can't exist");
  assert.ok(!r.never(O + "Carrier"));
  assert.deepEqual(r.why(O + "Driver", "http://www.w3.org/2002/07/owl#Nothing").map((s) => s.text), [
    "Every Driver: employs some Person.",
    'Anything with "employs" is a Company.',
    "Driver is a kind of Person.",
    "Person and Company never overlap.",
  ]);
  assert.deepEqual(r.unsatisfiable([O + "Carrier", O + "Driver", O + "Odd"]), [O + "Driver", O + "Odd"]);
});

test("individuals: their classes, fixed values, and contradictions", () => {
  const r = reasoner(`
o:Mode a owl:Class ; rdfs:label "Transport mode" .
o:Shipment a owl:Class ; rdfs:label "Shipment" .
o:RoadShipment a owl:Class ; rdfs:label "Road shipment" ; owl:equivalentClass [ owl:intersectionOf ( o:Shipment [ a owl:Restriction ; owl:onProperty o:uses ; owl:hasValue o:road ] ) ] .
o:Person a owl:Class ; rdfs:label "Person" ; owl:disjointWith o:Shipment .
o:uses a owl:ObjectProperty ; rdfs:label "uses" ; rdfs:range o:Mode ; rdfs:domain o:Shipment .
o:road a owl:NamedIndividual , o:Mode ; rdfs:label "Road" .
o:s1 a owl:NamedIndividual , o:Shipment ; rdfs:label "S-1" ; o:uses o:road .
o:bob a owl:NamedIndividual , o:Person ; rdfs:label "Bob" ; o:uses o:road .
o:weight a owl:DatatypeProperty ; rdfs:domain o:Shipment .
o:x a owl:NamedIndividual ; rdfs:label "X" ; o:weight "3"^^xsd:decimal .
`);
  assert.deepEqual(sorted(r.superclasses(O + "s1")), ["RoadShipment", "Shipment"]);
  assert.deepEqual(r.why(O + "s1", O + "RoadShipment").map((s) => s.text), ["S-1 is a Shipment.", "S-1 uses Road.", "Road shipment is exactly Shipment and uses Road."]);
  assert.ok(r.never(O + "bob"), "Bob uses a transport mode, so he is a shipment, and a person");
  assert.ok(r.isA(O + "x", O + "Shipment"), "the domain of a value property");
});

test("the checks: what only the reasoner finds, once, with the statements", async () => {
  const { checkProject } = await import("../../src/termloom/editor/checks.js");
  const { SETTINGS } = await import("./fixtures/synthetic.mjs");
  const OT = SETTINGS.ontologyNs;
  const ttl = `@prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix to: <${OT}> . @prefix t: <${SETTINGS.baseIri}> .
to:Person a owl:Class ; rdfs:label "Person"@en ; skos:definition "A human."@en ; rdfs:isDefinedBy t:m ; owl:disjointWith to:Company .
to:Company a owl:Class ; rdfs:label "Company"@en ; skos:definition "A firm."@en ; rdfs:isDefinedBy t:m .
to:Driver a owl:Class ; rdfs:label "Driver"@en ; skos:definition "A person who drives."@en ; rdfs:isDefinedBy t:m ;
  rdfs:subClassOf to:Person , [ a owl:Restriction ; owl:onProperty to:employs ; owl:someValuesFrom to:Person ] .
to:NightDriver a owl:Class ; rdfs:label "Night driver"@en ; skos:definition "A driver at night."@en ; rdfs:isDefinedBy t:m ; rdfs:subClassOf to:Driver .
to:employs a owl:ObjectProperty ; rdfs:label "employs"@en ; skos:definition "Has as employee."@en ; rdfs:isDefinedBy t:m ; rdfs:domain to:Company ; rdfs:range to:Person .
`;
  const S = { ...SETTINGS, modules: [{ id: "m", path: "vocab/m", title: "M" }] };
  const { issues } = checkProject({ settings: S, files: { "vocab/m/_ontology/all.ttl": ttl } });
  const found = issues.filter((i) => i.rule === "unsatisfiable-class");
  assert.equal(found.length, 1, "the narrower class's problem is the broader one's");
  assert.equal(found[0].focus, OT + "Driver");
  assert.match(found[0].message, /can never have members, because: Every Driver: employs some Person\. Anything with "employs" is a Company\./);
});
