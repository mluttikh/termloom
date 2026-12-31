// The Facet table and the Workspace's queues (facets.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { checkProject } from "../../src/termloom/editor/checks.js";
import { facetRows, filterRows, facetCounts, queryOrder, queues, viewText, readView, viewPath, valuesOf } from "../../src/termloom/editor/facets.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix t: <${SETTINGS.baseIri}> . @prefix to: <${SETTINGS.ontologyNs}> .
@prefix adms: <http://www.w3.org/ns/adms#> . @prefix st: <http://purl.org/adms/status/> .\n`;
const term = (id, rest) => HEAD + `t:${id} a skos:Concept ; skos:inScheme t:m ; ${rest} .\n`;
const files = {
  "vocab/m/_scheme.ttl": HEAD + 't:m a skos:ConceptScheme ; skos:prefLabel "M"@en .\n',
  "vocab/m/unit.ttl": term("unit", 'skos:prefLabel "Unit"@en, "Eenheid"@nl ; skos:definition "A thing that is moved."@en ; skos:topConceptOf t:m ; <http://purl.org/dc/terms/source> "Handbook"'),
  "vocab/m/pallet.ttl": term("pallet", 'skos:prefLabel "Pallet"@en ; skos:altLabel "skid"@en ; skos:broader t:unit ; adms:status st:UnderDevelopment'),
  "vocab/m/lonely.ttl": term("lonely", 'skos:prefLabel "Lonely"@en ; skos:definition "On its own."@en ; skos:broader t:ghost'),
  "vocab/m/_ontology/Unit.ttl": HEAD + 'to:Unit a owl:Class ; rdfs:label "Unit"@en ; rdfs:isDefinedBy t:m .\n',
};

function setup() {
  const V = new Vocabulary(SETTINGS, files);
  const O = new Ontology(V);
  const { issues } = checkProject({ settings: SETTINGS, files });
  return { V, O, rows: facetRows(V, O, { issues, changed: new Set(["vocab/m/lonely.ttl"]) }), issues };
}
const names = (rows) => rows.map((r) => r.name);

test("every term, class and property is a row with its facets", () => {
  const { rows, issues } = setup();
  assert.deepEqual(names(filterRows(rows)), ["Lonely", "Pallet", "Unit", "Unit"]);
  const pallet = rows.find((r) => r.name === "Pallet");
  assert.deepEqual([pallet.kind, pallet.module, pallet.status, valuesOf(pallet, "definition")[0], pallet.place, pallet.language], ["term", "m", "draft", "missing", "under", ["nl"]]);
  const lonely = rows.find((r) => r.name === "Lonely");
  assert.equal(lonely.changed, true);
  assert.ok(lonely.rules.includes("unknown-broader"), JSON.stringify(issues));
  assert.equal(lonely.severity, "error");
  assert.equal(rows.find((r) => r.kind === "class").place, "alone");
});

test("what is under more than one broader one can be found", () => {
  const V = new Vocabulary(SETTINGS, { ...files, "vocab/m/rack.ttl": term("rack", 'skos:prefLabel "Rack"@en ; skos:broader t:unit, t:pallet') });
  const rows = facetRows(V, new Ontology(V));
  assert.deepEqual(names(filterRows(rows, { place: ["several"] })), ["Rack"]);
  assert.deepEqual(names(filterRows(rows, { place: ["under"] })), ["Lonely", "Pallet", "Rack"]);
  assert.equal(facetCounts(rows).place.get("several"), 1);
});

test("filters: any value within a facet, every facet together", () => {
  const { rows } = setup();
  assert.deepEqual(names(filterRows(rows, { definition: ["missing"] })), ["Pallet", "Unit"]);
  assert.deepEqual(names(filterRows(rows, { definition: ["missing"], kind: ["class"] })), ["Unit"]);
  assert.deepEqual(names(filterRows(rows, { kind: ["class", "term"], status: ["draft"] })), ["Pallet"]);
  assert.deepEqual(names(filterRows(rows, { severity: ["error"] }, null, "name")), ["Lonely"]);
});

test("a facet's counts leave out its own filter, so more values can be added", () => {
  const { rows } = setup();
  const c = facetCounts(rows, { kind: ["term"] });
  assert.deepEqual(Object.fromEntries(c.kind), { term: 3, class: 1 }); // all kinds, as if kind weren't filtered
  assert.deepEqual(Object.fromEntries(c.definition), { present: 2, missing: 1 }); // terms only
});

test("text narrows the table to what the Finder finds, best first", () => {
  const { V, O, rows } = setup();
  const order = queryOrder(V, O, "skid");
  assert.deepEqual(names(filterRows(rows, {}, order)), ["Pallet"]);
  assert.deepEqual(names(filterRows(rows, {}, queryOrder(V, O, "unit"))), ["Unit", "Unit"]);
  assert.equal(queryOrder(V, O, "  "), null);
});

test("the Workspace's queues count what their filter shows", () => {
  const { rows } = setup();
  const { queues: qs, rules } = queues(rows, { "unknown-broader": { what: "A broader term that doesn't exist" } }, { languages: ["en", "nl"] });
  const n = Object.fromEntries(qs.map((q) => [q.id, q.count]));
  assert.equal(n.errors, 1);
  assert.equal(n.definitions, 2);
  assert.ok(!("sources" in n)); // the project doesn't ask
  assert.equal(queues(rows, {}, { askSource: true }).queues.find((q) => q.id === "sources").count, 1); // Unit has one, Pallet no definition, Lonely neither
  assert.equal(n.drafts, 1);
  assert.equal(n.changed, 1);
  assert.equal(n["lang-nl"], 3);
  assert.equal(rules.find((r) => r.id === "rule-unknown-broader").title, "A broader term that doesn't exist");
});

test("a view is written as termloom writes it, and read back", () => {
  const text = viewText({ title: " Drafts in M ", filters: { status: ["draft"], module: ["m"], kind: [], nope: ["x"] }, query: "" });
  assert.equal(text, '{\n  "title": "Drafts in M",\n  "filters": {\n    "status": [\n      "draft"\n    ],\n    "module": [\n      "m"\n    ]\n  },\n  "query": ""\n}\n');
  assert.deepEqual(readView(text), { title: "Drafts in M", description: "", filters: { status: ["draft"], module: ["m"] }, query: "" });
  assert.equal(readView("{nope"), null);
  assert.equal(viewPath("Drafts in M!", new Set(["views/drafts-in-m.json"])), "views/drafts-in-m-2.json");
  assert.equal(viewPath("Réception", new Set()), "views/reception.json");
});
