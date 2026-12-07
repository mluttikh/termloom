// The near-duplicate guard (duplicates.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { nameKey, similarNames } from "../../src/termloom/editor/duplicates.js";
import { SETTINGS as BASE } from "./fixtures/synthetic.mjs";

const SETTINGS = { ...BASE, modules: [...BASE.modules, { id: "w", path: "vocab/w" }] };

const T = SETTINGS.baseIri, OT = SETTINGS.ontologyNs;
const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix t: <${T}> . @prefix to: <${OT}> .\n`;
const term = (id, m, rest) => HEAD + `t:${id} a skos:Concept ; skos:inScheme t:${m} ; ${rest} .\n`;
const files = {
  "vocab/m/_scheme.ttl": HEAD + 't:m a skos:ConceptScheme ; skos:prefLabel "M"@en .\n',
  "vocab/w/_scheme.ttl": HEAD + 't:w a skos:ConceptScheme ; skos:prefLabel "W"@en .\n',
  "vocab/m/shipping-container.ttl": term("shipping-container", "m", 'skos:prefLabel "Shipping container"@en, "Zeecontainer"@nl ; skos:altLabel "box"@en'),
  "vocab/m/delivery.ttl": term("delivery", "m", 'skos:prefLabel "Delivery"@en'),
  "vocab/m/pallet.ttl": term("pallet", "m", 'skos:prefLabel "Pallet"@en ; skos:altLabel "skid"@en'),
  "vocab/w/pallet.ttl": term("pallet-w", "w", 'skos:prefLabel "Pallet"@en'),
  "vocab/m/_ontology/Warehouse.ttl": HEAD + 'to:Warehouse a owl:Class ; rdfs:label "Warehouse"@en ; skos:altLabel "Depot"@en ; rdfs:isDefinedBy t:m .\n',
};

test("a name's key: words in any order and form", () => {
  assert.equal(nameKey("Containers, Shipping"), nameKey("shipping container"));
  assert.equal(nameKey("Deliveries"), "delivery");
  assert.equal(nameKey("Café boxes"), "box cafe");
  assert.equal(nameKey("The status of an order"), "order status");
});

test("before a new term is made: nearly the same names and other names, closest first", () => {
  const V = new Vocabulary(SETTINGS, files);
  const O = new Ontology(V);
  const found = (names, o = {}) => similarNames(V, O, names, { module: "m", ...o }).map((x) => [x.name, x.why]);
  assert.deepEqual(found(["Containers, shipping"]), [["Shipping container", 'the same words: "Shipping container"']]);
  assert.deepEqual(found(["Boxes"]), [["Shipping container", '"box" is another name of it']]);
  assert.deepEqual(found(["Delivary"]), [["Delivery", 'spelled almost the same: "Delivery"']]);
  assert.deepEqual(found(["Zee container"], {}), []); // too far apart
  assert.deepEqual(found(["Zeecontainers"]), [["Shipping container", 'the same words: "Zeecontainer"']]);
  // the same name in the same module is the form's own error; in another module it is shown
  assert.deepEqual(found(["Pallet"]).map(([n]) => n), ["Pallet"]);
  assert.equal(similarNames(V, O, ["Pallet"], { module: "m" })[0].module, "w");
  assert.deepEqual(found(["Pallet"], { exclude: [T + "pallet-w"] }), []);
  assert.deepEqual(found(["Car"]), []); // short names: only the same words
  assert.deepEqual(similarNames(V, O, ["Depots"], { kind: "class" }).map((x) => [x.name, x.why]), [["Warehouse", '"Depot" is another name of it']]);
});
