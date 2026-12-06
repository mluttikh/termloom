// Map (map.js): the whole project as an icicle, for the website's map.html and the editor's Map.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { mapTree, mapLayout, mapColours, mapData, MODES, MULTI, NO_DEFINITION, NO_NAME } from "../../src/termloom/editor/map.js";
import { SETTINGS, syntheticFiles } from "./fixtures/synthetic.mjs";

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

function setup(extra = {}) {
  const V = new Vocabulary(SETTINGS, { ...files, ...extra });
  return { V, O: new Ontology(V) };
}
const node = (t, name) => t.names.indexOf(name);
const path = (t, i) => { const out = []; for (let k = i; k >= 0; k = t.parent[k]) out.unshift(t.names[k]); return out.join(" > "); };

test("terms: the project, its modules, their top terms, then narrower ones, by name", () => {
  const { V, O } = setup();
  const t = mapTree(V, O);
  assert.equal(t.kind[0], "p");
  assert.equal(t.parent[0], -1);
  assert.equal(t.kind[1], "m");
  assert.deepEqual(t.names.slice(2), ["Rack", "Pallet", "Unit"]);
  assert.equal(path(t, node(t, "Pallet")), `${t.names[0]} > m > Rack > Pallet`);
  // Parents come before their children (the layout relies on it).
  t.parent.forEach((p, i) => assert.ok(p < i));
});

test("more than one broader term: under the first by name, flagged, the others listed", () => {
  const { V, O } = setup();
  const t = mapTree(V, O);
  const p = node(t, "Pallet");
  assert.ok(t.flags[p] & MULTI);
  assert.deepEqual(t.others[p].map((i) => t.names[i]), ["Unit"]);
  assert.equal(t.names.filter((n) => n === "Pallet").length, 1, "shown once");
});

test("flags: no definition, a name missing in a language", () => {
  const { V, O } = setup();
  const t = mapTree(V, O);
  assert.ok(t.flags[node(t, "Rack")] & NO_DEFINITION);
  assert.ok(!(t.flags[node(t, "Unit")] & NO_DEFINITION));
  const languages = SETTINGS.languages || [SETTINGS.defaultLanguage];
  if (languages.length > 1) {
    assert.ok(t.flags[node(t, "Rack")] & NO_NAME);
    assert.ok(!(t.flags[node(t, "Pallet")] & NO_NAME), "Pallet has every name");
  }
});

test("classes, and one module as the root", () => {
  const { V, O } = setup();
  const c = mapTree(V, O, { what: "classes" });
  assert.equal(path(c, node(c, "Crate")), `${c.names[0]} > m > Unit > Crate`);
  assert.ok(node(c, "Person") > 0 && node(c, "Truck") > 0);
  assert.equal(node(c, "carries"), -1, "no properties");
  const m = mapTree(V, O, { module: "m" });
  assert.equal(m.kind[0], "m");
  assert.equal(m.parent[0], -1);
});

test("a cycle of broader terms is shown, once each, and stops", () => {
  const { V, O } = setup({
    "vocab/m/a.ttl": term("a", 'skos:prefLabel "A"@en ; skos:broader t:b'),
    "vocab/m/b.ttl": term("b", 'skos:prefLabel "B"@en ; skos:broader t:a'),
  });
  const t = mapTree(V, O);
  assert.equal(t.names.filter((n) => n === "A").length, 1);
  assert.equal(t.names.filter((n) => n === "B").length, 1);
  t.parent.forEach((p, i) => assert.ok(p < i));
});

test("numbers sort by value", () => {
  const extra = {};
  for (const i of [1, 2, 9, 10, 11]) extra[`vocab/m/n${i}.ttl`] = term(`n${i}`, `skos:prefLabel "Kind ${i}"@en ; skos:broader t:unit`);
  const { V, O } = setup(extra);
  const t = mapTree(V, O);
  const kids = t.names.filter((n) => n.startsWith("Kind "));
  assert.deepEqual(kids, ["Kind 1", "Kind 2", "Kind 9", "Kind 10", "Kind 11"]);
});

test("layout: depth across, leaves down; children fill their parent exactly", () => {
  const { V, O } = setup();
  const t = mapTree(V, O);
  const { rects, depth, leaves, maxDepth, children } = mapLayout(t);
  assert.equal(depth[0], 0);
  assert.equal(maxDepth, 3);
  assert.deepEqual([...rects.slice(0, 4)], [0, 0, 1, 1]);
  assert.equal(leaves[0], 2); // Pallet (under Rack) and Unit
  for (let i = 0; i < t.parent.length; i++) {
    assert.equal(rects[i * 4 + 2] - rects[i * 4], 1);
    if (!children[i].length) continue;
    let y = rects[i * 4 + 1];
    for (const c of children[i]) { assert.ok(Math.abs(rects[c * 4 + 1] - y) < 1e-6); y = rects[c * 4 + 3]; }
    assert.ok(Math.abs(y - rects[i * 4 + 3]) < 1e-6);
  }
});

test("colours: a category per node and the counts; the project and modules apart", () => {
  const { V, O } = setup();
  const t = mapTree(V, O);
  for (const mode of Object.keys(MODES)) {
    const { category, counts } = mapColours(t, mode, { today: "2026-12-07" });
    assert.equal(category[0], 255);
    assert.equal(category[1], 255);
    assert.equal(counts.reduce((a, b) => a + b, 0), t.names.length - 2, mode);
  }
  assert.equal(mapColours(t, "definition").category[node(t, "Rack")], 1);
  const dated = mapTree(V, O, { dates: { [T + "rack"]: "2026-12-01", [T + "unit"]: "2025-01-01" } });
  const { category } = mapColours(dated, "changed", { today: "2026-12-07" });
  assert.deepEqual([node(dated, "Rack"), node(dated, "Unit"), node(dated, "Pallet")].map((i) => category[i]), [0, 2, 3]);
});

test("the website's data: pages instead of keys, modules by id, as JSON", () => {
  const { V, O } = setup();
  const t = mapTree(V, O);
  const d = JSON.parse(JSON.stringify(mapData(t, { [T + "rack"]: "c/rack.html" })));
  assert.equal(d.keys, undefined);
  assert.equal(d.urls[node(t, "Rack")], "c/rack.html");
  assert.equal(d.modules.m, 1);
  assert.deepEqual(mapLayout(d).rects, mapLayout(t).rects);
});

test("big: 5,000 terms in a deep tree", () => {
  const V = new Vocabulary(SETTINGS, syntheticFiles(5000, 0, 0));
  const t = mapTree(V, new Ontology(V));
  assert.equal(t.names.length, 5002);
  const { leaves, children } = mapLayout(t);
  assert.equal(leaves[0], children.filter((c) => !c.length).length, "the root's leaves are all the ends of branches");
});
