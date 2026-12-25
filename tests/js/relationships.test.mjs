// Relationships (relationships.js): how many each side has, in words, and what the data's foreign keys say
// against the property they are bound to.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "../../src/termloom/editor/turtle.js";
import { Graph } from "../../src/termloom/editor/store.js";
import { bound, relationship, relationshipText, relationshipShort, plural, joinChecks, joinsOf, shapeOf } from "../../src/termloom/editor/relationships.js";

const O = "https://example.org/acme/def/ontology/";
const TURTLE = `@prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> . @prefix o: <${O}> .
o:Shipment a owl:Class ; rdfs:label "Shipment"@en ;
  rdfs:subClassOf [ a owl:Restriction ; owl:onProperty o:hasShipper ; owl:onClass o:Shipper ; owl:qualifiedCardinality "1"^^xsd:nonNegativeInteger ] ,
    [ a owl:Restriction ; owl:onProperty o:containsUnit ; owl:someValuesFrom o:ShippingUnit ] ,
    [ a owl:Restriction ; owl:onProperty o:hasPart ; owl:onClass o:Pallet ; owl:maxQualifiedCardinality "1"^^xsd:nonNegativeInteger ] .
o:RoadShipment a owl:Class ; rdfs:label "Road shipment"@en ; rdfs:subClassOf o:Shipment .
o:Party a owl:Class ; rdfs:label "Party"@en .
o:Shipper a owl:Class ; rdfs:label "Shipper"@en ; rdfs:subClassOf o:Party .
o:Carrier a owl:Class ; rdfs:label "Carrier"@en ; rdfs:subClassOf o:Party .
o:Warehouse a owl:Class ; rdfs:label "Warehouse"@en .
o:ShippingUnit a owl:Class ; rdfs:label "Shipping unit"@en ;
  rdfs:subClassOf [ a owl:Restriction ; owl:onProperty [ owl:inverseOf o:containsUnit ] ; owl:maxCardinality "1"^^xsd:nonNegativeInteger ] .
o:Pallet a owl:Class ; rdfs:label "Pallet"@en ; rdfs:subClassOf o:ShippingUnit .
o:hasShipper a owl:ObjectProperty ; rdfs:domain o:Shipment ; rdfs:range o:Shipper .
o:hasCarrier a owl:ObjectProperty ; rdfs:domain o:Shipment ; rdfs:range o:Carrier .
o:carries a owl:ObjectProperty ; rdfs:domain o:Carrier ; rdfs:range o:Shipment ; owl:inverseOf o:hasCarrier .
o:containsUnit a owl:ObjectProperty ; rdfs:domain o:Shipment ; rdfs:range o:ShippingUnit .
o:hasPart a owl:ObjectProperty ; rdfs:domain o:Shipment ; rdfs:range o:ShippingUnit .
o:trackingNumberOf a owl:ObjectProperty, owl:InverseFunctionalProperty ; rdfs:domain o:Shipment ; rdfs:range o:Carrier .
o:storedIn a owl:ObjectProperty, owl:FunctionalProperty ; rdfs:domain o:Shipment ; rdfs:range o:Warehouse .
`;
const graph = (text) => { const g = new Graph(); for (const t of parse(text).triples) g.add(t); return g; };
const g = graph(TURTLE);
const names = { Shipment: "Shipment", Shipper: "Shipper", Carrier: "Carrier", Party: "Party", ShippingUnit: "Shipping unit", Warehouse: "Warehouse",
  hasCarrier: "has carrier", hasShipper: "has shipper", carries: "carries", storedIn: "stored in", RoadShipment: "Road shipment" };
const name = (v) => names[v.slice(O.length)] || v;

test("a functional property: at most one on its side; nothing said: any number", () => {
  assert.deepEqual(bound(g, O + "storedIn", { from: O + "Shipment" }), { min: 0, max: 1 });
  assert.deepEqual(bound(g, O + "storedIn", { from: O + "Warehouse", reverse: true }), { min: 0, max: null });
  assert.equal(relationship(g, O + "storedIn").shape, "many-to-one");
  assert.equal(relationship(g, O + "trackingNumberOf").shape, "one-to-many");
});

test("a class's rule counts, and its narrower classes inherit it", () => {
  const rel = relationship(g, O + "hasShipper");
  assert.deepEqual(rel.forward, { min: 1, max: 1 });
  assert.equal(rel.shape, "many-to-one");
  assert.deepEqual(bound(g, O + "hasShipper", { from: O + "RoadShipment", to: [O + "Shipper"] }), { min: 1, max: 1 });
  assert.equal(relationshipText(rel, name), "Each Shipment links to exactly one Shipper; each Shipper is linked from any number of Shipments.");
  assert.equal(relationshipShort(rel, name), "exactly one Shipper per Shipment; any number of Shipments per Shipper");
});

test("a rule on a narrower kind of value doesn't limit the others", () => {
  // at most one Pallet, but a Shipment can have any number of other shipping units
  assert.deepEqual(bound(g, O + "hasPart", { from: O + "Shipment", to: [O + "ShippingUnit"] }), { min: 0, max: null });
  assert.deepEqual(bound(g, O + "hasPart", { from: O + "Shipment", to: [O + "Pallet"] }), { min: 0, max: 1 });
  // and a rule about a broader kind of value limits all of them: Shippers are always Parties
  assert.deepEqual(bound(g, O + "hasShipper", { from: O + "Shipment", to: [O + "Party", O + "Shipper"] }).max, 1);
});

test("the other direction: owl:inverseOf and rules about the inverse", () => {
  // each shipping unit is in at most one shipment (a rule on the inverse); each shipment has at least one
  const rel = relationship(g, O + "containsUnit");
  assert.deepEqual(rel.forward, { min: 1, max: null });
  assert.deepEqual(rel.reverse, { min: 0, max: 1 });
  assert.equal(rel.shape, "one-to-many");
  assert.equal(relationshipText(rel, name), "Each Shipment links to at least one Shipping unit; each Shipping unit is linked from at most one Shipment.");
  // carries is the other direction of has carrier: making carries inverse-functional limits has carrier
  const g2 = graph(TURTLE + `o:carries a owl:InverseFunctionalProperty .`);
  assert.equal(relationship(g2, O + "hasCarrier").shape, "many-to-one");
});

test("the form's choices stand in for what the file says", () => {
  assert.equal(relationship(g, O + "hasCarrier").shape, "many-to-many");
  assert.equal(relationship(g, O + "hasCarrier", { functional: true }).shape, "many-to-one");
  assert.equal(relationship(g, O + "storedIn", { functional: false }).shape, "many-to-many");
  const rel = relationship(g, "", { domain: [O + "Shipment"], range: [O + "Warehouse"], functional: true });
  assert.equal(relationshipText(rel, name), "Each Shipment links to at most one Warehouse; each Warehouse is linked from any number of Shipments.");
  assert.equal(relationshipText(relationship(g, ""), name), "Each thing links to any number of things; each thing is linked from any number of things.");
});

test("names in the plural, and the shapes", () => {
  assert.deepEqual(["Party", "Box", "Transport mode", "Day", "Bus", "Batch"].map(plural), ["Parties", "Boxes", "Transport modes", "Days", "Buses", "Batches"]);
  assert.equal(shapeOf({ max: 1 }, { max: 1 }), "one-to-one");
  assert.equal(shapeOf({ max: null }, { max: null }), "many-to-many");
});

const fk = (column, is, joins, from, to, more = {}) => ({ table: "mart.fct_shipment", column, is, joins, on: "key", required: true, from, to, ...more });
const DATA = [{ name: "mart", label: "logistics-mart 1.0.0", joins: [
  fk("shipper_key", O + "hasShipper", "mart.dim_party", O + "Shipment", O + "Party"),
  fk("carrier_key", O + "hasCarrier", "mart.dim_carrier", O + "Shipment", O + "Carrier"),
  fk("carrier_key", O + "hasCarrier", "mart.dim_carrier", O + "Shipment", O + "Carrier"), // said once
  fk("warehouse_key", O + "storedIn", "mart.dim_warehouse", O + "Shipment", O + "Warehouse"),
  fk("date_key", "", "mart.dim_date", O + "Shipment", ""),
] }];

test("a foreign key bound to a relationship that lets a thing have more: the data keeps only one", () => {
  const found = joinChecks(g, DATA, { name });
  assert.deepEqual(found.map((x) => [x.rule, x.prop.slice(O.length)]), [["data-cardinality", "hasCarrier"]]);
  assert.equal(found[0].severity, "info");
  assert.equal(found[0].text, "logistics-mart 1.0.0 keeps at most one Carrier for each Shipment, in mart.fct_shipment.carrier_key → mart.dim_carrier, "
    + "but the ontology lets a Shipment have any number. If a Shipment never has more than one, make it functional (under How many: at most one) and give Shipment "
    + "the rule \"has carrier: exactly 1 Carrier\"; if it can, the data keeps only one of them: tell the data team.");
  assert.deepEqual(joinsOf(DATA).length, 5);
});

test("a foreign key bound to the other direction, or to a relationship between other classes", () => {
  const other = [{ name: "mart", label: "mart", joins: [
    fk("carrier_key", O + "carries", "mart.dim_carrier", O + "Shipment", O + "Carrier"),
    fk("warehouse_key", O + "hasShipper", "mart.dim_warehouse", O + "Shipment", O + "Warehouse"),
  ] }];
  const found = joinChecks(g, other, { name });
  assert.deepEqual(found.map((x) => [x.rule, x.prop.slice(O.length), x.severity]),
    [["data-relationship", "carries", "warning"], ["data-cardinality", "carries", "info"], ["data-relationship", "hasShipper", "warning"]]);
  assert.match(found[0].text, /the other direction, since it links Carrier to Shipment\. Bind the column to has carrier instead\./);
  assert.match(found[1].text, /make it inverse functional \(no two Carriers have it to the same Shipment\)/);
  assert.match(found[2].text, /whose rows are Shipments, joined to Warehouses, but it links Shipment to Shipper/);
});

test("a foreign key about a thing with a number in the row, not about the row", () => {
  const by = (thing) => [{ name: "m", label: "mart", joins: [
    fk("shipper_key", O + "hasShipper", "mart.dim_party", O + thing, O + "Party", { by: "shipment_number" })] }];
  assert.deepEqual(joinChecks(g, by("Shipment"), { name }).map((x) => x.rule), []);
  const [found] = joinChecks(g, by("Warehouse"), { name });
  assert.match(found.text, /to it, where each shipment_number is a Warehouse, joined to Parties, but it links Shipment to Shipper/);
});

test("only the project's own relationships, and only classes the ontology has", () => {
  assert.deepEqual(joinChecks(g, DATA, { name, own: (v) => !v.endsWith("hasCarrier") }), []);
  const unknown = [{ name: "m", label: "m", joins: [fk("carrier_key", O + "hasCarrier", "mart.dim_x", O + "Shipment", O + "Nothing")] }];
  assert.deepEqual(joinChecks(g, unknown, { name }).map((x) => x.rule), ["data-cardinality"]);
});
