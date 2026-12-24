// Where data uses an entity, and what a change does to it (datause.js): the Consequence panel, the deprecate
// dialog and the pull-request comment say it the same way.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "../../src/termloom/editor/turtle.js";
import { Graph } from "../../src/termloom/editor/store.js";
import { usesOf, usedBy, dataEffects, requests } from "../../src/termloom/editor/datause.js";
import { proposalEffects } from "../../src/termloom/editor/consequences.js";

const A = "https://example.org/acme/def/";
const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix dct: <http://purl.org/dc/terms/> .
@prefix adms: <http://www.w3.org/ns/adms#> . @prefix a: <${A}> .\n`;
const TURTLE = HEAD + `
a:warehouse a skos:Concept ; skos:prefLabel "Warehouse"@en ; skos:definition "A building for goods."@en .
a:cross-dock a skos:Concept ; skos:prefLabel "Cross-dock"@en ; skos:notation "XD" ; skos:broader a:warehouse .
a:distribution-centre a skos:Concept ; skos:prefLabel "Distribution centre"@en ; skos:broader a:warehouse .
`;
const graph = (text) => { const g = new Graph(); for (const t of parse(text).triples) g.add(t); return g; };
const g = graph(TURTLE);
const DATA = [
  { name: "logistics-mart", label: "logistics-mart 1.0.0", uses: {
    [A + "cross-dock"]: [{ table: "mart.dim_warehouse", column: "warehouse_type", how: "code", code: "XD" }],
    [A + "warehouse"]: [{ table: "mart.dim_warehouse", column: "", how: "is", code: "" },
      { table: "mart.dim_warehouse", column: "warehouse_type", how: "codes", code: "" },
      { table: "mart.fct_stock", column: "warehouse_key", how: "about", code: "" }],
  }, wanted: [{ column: "mart.fct_inventory_snapshot.quantity_on_hand", description: "Units in stock at close of business." }] },
  { name: "finance", label: "finance 2.1", counts: { [A + "warehouse"]: 3 } },
];
const names = { [A + "warehouse"]: "Warehouse", [A + "cross-dock"]: "Cross-dock", [A + "distribution-centre"]: "Distribution centre" };
const name = (v) => names[v] || v;
const P = (s) => ({ t: "iri", v: s });
const SKOS = "http://www.w3.org/2004/02/skos/core#";

test("where each source uses an entity: tables and columns by name, or only how many", () => {
  const found = usesOf(DATA, A + "warehouse");
  assert.equal(found.length, 2);
  assert.equal(usedBy(found[0]), "1 table and 2 columns in logistics-mart 1.0.0: mart.dim_warehouse, mart.dim_warehouse.warehouse_type, mart.fct_stock.warehouse_key");
  assert.equal(usedBy(found[1]), "3 places in finance 2.1");
  assert.equal(usedBy(usesOf(DATA, A + "cross-dock")[0]), "1 column in logistics-mart 1.0.0: mart.dim_warehouse.warehouse_type (code XD)");
  assert.deepEqual(usesOf(DATA, A + "distribution-centre"), []);
});

test("deprecating a term data uses: the data team is told what replaces it", () => {
  const after = g.with([], [[P(A + "cross-dock"), P("http://www.w3.org/ns/adms#status"), P("http://purl.org/adms/status/Deprecated")],
    [P(A + "cross-dock"), P("http://purl.org/dc/terms/isReplacedBy"), P(A + "distribution-centre")]]);
  const found = dataEffects(g, after, A + "cross-dock", DATA, { name });
  assert.deepEqual(found.map((x) => [x.sign, x.text]), [["!",
    "1 column in logistics-mart 1.0.0: mart.dim_warehouse.warehouse_type (code XD) still uses Cross-dock. The data team is told to use Distribution centre when it next pulls the digest."]]);
  const bare = g.with([], [[P(A + "cross-dock"), P("http://www.w3.org/2002/07/owl#deprecated"), { t: "lit", v: "true", dt: "http://www.w3.org/2001/XMLSchema#boolean" }]]);
  assert.match(dataEffects(g, bare, A + "cross-dock", DATA, { name })[0].text, /Say what replaces it/);
});

test("a code the data holds, a new definition, and removing a term data uses", () => {
  const stated = (s, p) => g.about(P(s)).filter((t) => t[1].v === p);
  const recoded = g.with(stated(A + "cross-dock", SKOS + "notation"), [[P(A + "cross-dock"), P(SKOS + "notation"), { t: "lit", v: "CD" }]]);
  assert.deepEqual(dataEffects(g, recoded, A + "cross-dock", DATA, { name }).map((x) => x.text),
    ["logistics-mart 1.0.0 holds the code XD for Cross-dock, in mart.dim_warehouse.warehouse_type. Its checks fail when it next pulls the digest, until the data team changes the code too."]);

  const reworded = g.with(stated(A + "warehouse", SKOS + "definition"), [[P(A + "warehouse"), P(SKOS + "definition"), { t: "lit", v: "A building where goods are kept.", lang: "en" }]]);
  const lines = dataEffects(g, reworded, A + "warehouse", DATA, { name });
  assert.deepEqual(lines.map((x) => x.sign), ["·", "·"]);
  assert.match(lines[0].text, /^The new definition reaches 1 table and 2 columns in logistics-mart 1\.0\.0: .*, in the descriptions it generates when it next pulls the digest\.$/);
  assert.equal(lines[1].text, "The new definition reaches 3 places in finance 2.1, in the descriptions it generates when it next pulls the digest.");

  const removed = g.with(g.about(P(A + "cross-dock")), []);
  assert.match(dataEffects(g, removed, A + "cross-dock", DATA, { name })[0].text, /^Cross-dock is removed, but 1 column in logistics-mart 1\.0\.0: .* still uses it\. Deprecate it instead/);
  assert.deepEqual(dataEffects(g, g, A + "distribution-centre", DATA, { name }), [], "nothing for what data doesn't use");
});

test("the terms data teams ask for, with a first guess at a name", () => {
  assert.deepEqual(requests(DATA), [{ source: "logistics-mart", label: "logistics-mart 1.0.0", id: "mart.fct_inventory_snapshot.quantity_on_hand",
    key: "logistics-mart/mart.fct_inventory_snapshot.quantity_on_hand", answer: null, place: "mart.fct_inventory_snapshot.quantity_on_hand",
    description: "Units in stock at close of business.", name: "Quantity on hand" }]);
});

test("the pull request says what a change does to data, before the other consequences", () => {
  const after = TURTLE.replace('skos:notation "XD" ;', 'skos:notation "XD" ; adms:status <http://purl.org/adms/status/Deprecated> ; dct:isReplacedBy a:distribution-centre ;');
  const r = proposalEffects({ before: { "t.ttl": TURTLE }, after: { "t.ttl": after }, subjects: [A + "cross-dock"], data: DATA });
  assert.deepEqual(r.data.map((x) => x.text), ["1 column in logistics-mart 1.0.0: mart.dim_warehouse.warehouse_type (code XD) still uses Cross-dock. The data team is told to use Distribution centre when it next pulls the digest."]);
});
