// Diff mode (compare.js): what a change does, entity by entity, and Lens and the Map showing it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { beforeModel, changesBetween } from "../../src/termloom/editor/compare.js";
import { lensModel } from "../../src/termloom/editor/lens.js";
import { lensFigure } from "../../src/termloom/editor/lenspage.js";
import { mapTree, mapColours } from "../../src/termloom/editor/map.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

const T = SETTINGS.baseIri, OT = SETTINGS.ontologyNs, ID = SETTINGS.individualsNs;
const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix t: <${T}> . @prefix to: <${OT}> . @prefix i: <${ID}> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> . @prefix dcterms: <http://purl.org/dc/terms/> .\n`;
const term = (id, rest) => HEAD + `t:${id} a skos:Concept ; skos:inScheme t:m ; ${rest} .\n`;
const cls = (id, rest) => HEAD + `to:${id} a owl:Class ; rdfs:isDefinedBy t:m ; ${rest} .\n`;
const files = {
  "vocab/m/_scheme.ttl": HEAD + 't:m a skos:ConceptScheme ; skos:prefLabel "M"@en .\n',
  "vocab/m/unit.ttl": term("unit", 'skos:prefLabel "Unit"@en ; skos:definition "A thing that is moved."@en ; skos:topConceptOf t:m'),
  "vocab/m/rack.ttl": term("rack", 'skos:prefLabel "Rack"@en ; skos:topConceptOf t:m'),
  "vocab/m/pallet.ttl": term("pallet", 'skos:prefLabel "Pallet"@en, "Pallet"@nl ; skos:altLabel "skid"@en ; skos:broader t:unit, t:rack ; '
    + 'skos:definition "A flat structure for goods."@en ; skos:example "A Euro pallet."@en ; skos:related t:rack'),
  "vocab/m/_ontology/Unit.ttl": cls("Unit", 'rdfs:label "Unit"@en, "Eenheid"@nl ; skos:definition "Something moved."@en'),
  "vocab/m/_ontology/Person.ttl": cls("Person", 'rdfs:label "Person"@en'),
  "vocab/m/_ontology/Pallet.ttl": cls("Pallet", 'rdfs:label "Pallet"@en ; dcterms:subject t:pallet ; rdfs:subClassOf to:Unit, '
    + '[ a owl:Restriction ; owl:onProperty to:carries ; owl:someValuesFrom to:Unit ] ; owl:disjointWith to:Crate'),
  "vocab/m/_ontology/Crate.ttl": cls("Crate", 'rdfs:label "Crate"@en ; rdfs:subClassOf to:Unit'),
  "vocab/m/_ontology/Truck.ttl": cls("Truck", 'rdfs:label "Truck"@en ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty to:carries ; owl:allValuesFrom to:Pallet ]'),
  "vocab/m/_ontology/weight.ttl": HEAD + 'to:weight a owl:DatatypeProperty, owl:FunctionalProperty ; rdfs:label "weight"@en ; rdfs:domain to:Unit ; rdfs:range xsd:decimal ; rdfs:isDefinedBy t:m .\n',
  "vocab/m/_ontology/carries.ttl": HEAD + 'to:carries a owl:ObjectProperty ; rdfs:label "carries"@en ; rdfs:domain to:Truck ; rdfs:range to:Unit ; rdfs:isDefinedBy t:m .\n',
  "vocab/m/_individuals/p1.ttl": HEAD + 'i:p1 a owl:NamedIndividual, to:Pallet ; rdfs:label "Pallet 1"@en ; to:weight "12.5"^^xsd:decimal ; rdfs:isDefinedBy t:m .\n',
};

/** The project after `edit` ({path: new text, or null to delete}), the project before, and the changes. */
function change(edit) {
  const after = { ...files };
  const before = {};
  for (const [p, text] of Object.entries(edit)) { before[p] = files[p] ?? null; if (text === null) delete after[p]; else after[p] = text; }
  const V = new Vocabulary(SETTINGS, after), O = new Ontology(V);
  const was = beforeModel(V, O, before);
  return { V, O, was, changes: changesBetween(was, { V, O }, Object.keys(before)) };
}
const short = (k) => k.split(/[/#]/).pop();
const states = (changes) => Object.fromEntries([...changes].map(([k, d]) => [short(k), d]));

test("the project before: the changed files as they were", () => {
  const { V, was } = change({ "vocab/m/rack.ttl": term("rack", 'skos:prefLabel "Shelf rack"@en ; skos:topConceptOf t:m') });
  assert.equal(V.label(T + "rack"), "Shelf rack");
  assert.equal(was.V.label(T + "rack"), "Rack");
  assert.equal(was.V.files.size, V.files.size);
});

test("added, changed, removed; untouched entities aren't listed", () => {
  const { changes } = change({
    "vocab/m/rack.ttl": term("rack", 'skos:prefLabel "Shelf rack"@en ; skos:topConceptOf t:m'),
    "vocab/m/crate-term.ttl": term("crate", 'skos:prefLabel "Crate"@en ; skos:broader t:unit'),
    "vocab/m/_ontology/Person.ttl": null,
  });
  assert.deepEqual(states(changes), { rack: "changed", crate: "added", Person: "removed" });
});

test("a rule's change is a change (blank nodes compared by what they say); the same text isn't", () => {
  const changed = change({ "vocab/m/_ontology/Truck.ttl": files["vocab/m/_ontology/Truck.ttl"].replace("allValuesFrom", "someValuesFrom") });
  assert.deepEqual(states(changed.changes), { Truck: "changed" });
  const same = change({ "vocab/m/_ontology/Truck.ttl": files["vocab/m/_ontology/Truck.ttl"].replace(" ; ", " ;\n    ") });
  assert.deepEqual(states(same.changes), {});
});

test("Lens: new edges, removed edges and nodes, marked", () => {
  const { V, O, was, changes } = change({
    "vocab/m/pallet.ttl": files["vocab/m/pallet.ttl"].replace("skos:broader t:unit, t:rack", "skos:broader t:unit"),
    "vocab/m/crate-term.ttl": term("crate", 'skos:prefLabel "Crate"@en ; skos:broader t:pallet'),
  });
  const m = lensModel(V, O, T + "pallet", { before: was, changes });
  const edge = (from, to) => m.edges.find((e) => short(e.from) === from && short(e.to) === to && e.rel === "broader");
  assert.equal(edge("pallet", "rack").diff, "removed");
  assert.equal(edge("crate", "pallet").diff, "added");
  assert.equal(edge("pallet", "unit").diff, undefined);
  assert.equal(m.nodes.find((n) => short(n.key) === "crate").diff, "added");
  assert.equal(m.nodes.find((n) => short(n.key) === "pallet").diff, "changed");
  const html = lensFigure(V, O, T + "pallet", { href: () => "#", before: was, changes });
  assert.match(html, /lens-removed/);
  assert.match(html, /lens-d-added/);
  assert.match(html, /What this change does/);
  assert.match(html, /<strong>New:<\/strong>/);
  assert.match(html, /\(removed\)<\/em>/);
  // Without a change: no diff anywhere.
  assert.doesNotMatch(lensFigure(V, O, T + "pallet", { href: () => "#" }), /lens-added|lens-removed|What this change/);
});

test("Lens of an entity the change removed", () => {
  const { V, O, was, changes } = change({ "vocab/m/_ontology/Crate.ttl": null });
  const m = lensModel(V, O, OT + "Crate", { before: was, changes });
  assert.equal(m.nodes[0].diff, "removed");
  const own = m.edges.filter((e) => e.from === OT + "Crate" || e.to === OT + "Crate");
  assert.ok(own.length >= 2 && own.every((e) => e.diff === "removed"), "its own edges are gone with it");
  assert.doesNotMatch(lensFigure(V, O, OT + "Crate", { href: (k) => `#${short(k)}`, before: was, changes }), /href="#Crate"/, "no link to a page that is gone");
});

test("Map: What changed, and what was removed", () => {
  const { V, O, was, changes } = change({
    "vocab/m/rack.ttl": term("rack", 'skos:prefLabel "Shelf rack"@en ; skos:topConceptOf t:m'),
    "vocab/m/crate-term.ttl": term("crate", 'skos:prefLabel "Crate"@en ; skos:broader t:unit'),
    "vocab/m/_ontology/Person.ttl": null,
  });
  const removed = [...changes].filter(([, d]) => d === "removed").map(([key]) => ({ key, name: was.O.name(key), kind: "class" }));
  const t = mapTree(V, O, { changes, removed });
  const { category, counts } = mapColours(t, "changes");
  assert.equal(category[t.names.indexOf("Crate")], 0);
  assert.equal(category[t.names.indexOf("Shelf rack")], 1);
  assert.equal(category[t.names.indexOf("Unit")], 2);
  assert.deepEqual(counts, [1, 1, t.names.length - 4]);
  assert.deepEqual(t.removed, [], "a removed class isn't on the map of terms");
  assert.deepEqual(mapTree(V, O, { what: "classes", changes, removed }).removed, ["Person"]);
});
