// Saved views of pictures (facets.js viewText, readView) and the Lens's exports: an SVG file of its own
// and Mermaid text (lens.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { lensModel, lensLayout, lensSvgFile, lensMermaid, LENS_STYLE } from "../../src/termloom/editor/lens.js";
import { viewText, readView, viewKind } from "../../src/termloom/editor/facets.js";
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

const V = new Vocabulary(SETTINGS, files), O = new Ontology(V);

test("a picture and a map are saved views; a table view stays as it was", () => {
  const pic = viewText({ title: " Pallets ", connections: { focus: T + "pallet", open: [OT + "Pallet"], hidden: ["related", "broader"] }, filters: { status: ["draft"] } });
  assert.deepEqual(JSON.parse(pic), { title: "Pallets", connections: { focus: T + "pallet", open: [OT + "Pallet"], hidden: ["broader", "related"] } });
  assert.ok(pic.endsWith("}\n"));
  const back = readView(pic);
  assert.equal(viewKind(back), "connections");
  assert.deepEqual(back.connections, { focus: T + "pallet", open: [OT + "Pallet"], hidden: ["broader", "related"] });
  const map = readView(viewText({ title: "Map", map: { of: "classes", at: "m", colour: "definition" } }));
  assert.equal(viewKind(map), "map");
  assert.deepEqual(map.map, { of: "classes", at: "m", colour: "definition" });
  assert.deepEqual(JSON.parse(viewText({ title: "Map", map: { of: "nonsense" } })).map, { of: "terms" });
  const table = readView(viewText({ title: "Drafts", filters: { status: ["draft"] }, query: "x" }));
  assert.equal(viewKind(table), "table");
  assert.deepEqual(table.filters, { status: ["draft"] });
});

test("Mermaid: every node and connection, broader ones above, quotes made safe", () => {
  const files2 = { ...files, "vocab/m/rack.ttl": files["vocab/m/rack.ttl"].replace('"Rack"@en', '"The \\"big\\" rack"@en') };
  const V2 = new Vocabulary(SETTINGS, files2), O2 = new Ontology(V2);
  const model = lensModel(V2, O2, T + "pallet", { open: [] });
  const text = lensMermaid(model);
  const lines = text.trim().split("\n");
  assert.equal(lines[0], "flowchart BT");
  assert.equal(lines.filter((l) => /^  n\d+\[/.test(l)).length, model.nodes.length);
  assert.match(text, /n0\["Pallet"\]:::focus/);
  assert.match(text, /The #quot;big#quot; rack/);
  assert.doesNotMatch(text.split("classDef")[0], /[^\\]"big/, "no bare quote inside a label");
  assert.match(text, /n0 -->\|"is narrower than"\| n\d+/);
  assert.match(text, /-\.-\|"is related to"\|/, "related: dotted, no arrow");
  assert.equal(lines.filter((l) => / (-->|---|-\.->|-\.-)/.test(l)).length, model.edges.length);
});

test("an SVG file of its own: styles in it, readable, titled", () => {
  const model = lensModel(V, O, OT + "Pallet");
  const svg = lensSvgFile(model, lensLayout(model), { title: "Pallets & crates", href: (k) => (k === OT + "Unit" ? "https://example.org/o/Unit.html" : null) });
  assert.ok(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg'));
  assert.match(svg, /<style>[\s\S]*\.lens-n rect[\s\S]*<\/style><defs>/);
  assert.match(svg, /role="img" aria-label="Pallets &amp; crates"/);
  assert.doesNotMatch(svg, /aria-hidden|tabindex/);
  assert.match(svg, /<title>Pallets &amp; crates<\/title>/);
  assert.match(svg, /href="https:\/\/example.org\/o\/Unit.html"/);
});

test("an SVG file with a draft in it says what the small circle means", () => {
  const V2 = new Vocabulary(SETTINGS, { ...files, "vocab/m/rack.ttl": files["vocab/m/rack.ttl"].replace(/ \.\n$/, ` ; <http://www.w3.org/ns/adms#status> <${SETTINGS.statuses.draft}> .\n`) }), O2 = new Ontology(V2);
  const model = lensModel(V2, O2, T + "pallet"), layout = lensLayout(model);
  assert.ok(model.nodes.some((n) => n.status === "draft"));
  const height = (svg) => Number(svg.match(/ height="(\d+)" role/)[1]);
  const plain = height(lensSvgFile(lensModel(V, O, T + "pallet"), lensLayout(lensModel(V, O, T + "pallet"))));
  const svg = lensSvgFile(model, layout);
  assert.match(svg, /class="lens-mark"[^>]*\/><text class="lens-count"[^>]*>draft<\/text><\/g><\/svg>\n$/);
  assert.equal(height(svg), plain + 16);
});

test("the SVG file's styles are the website's", () => {
  const css = readFileSync(new URL("../../src/termloom/templates/site/static/style.css", import.meta.url), "utf8");
  const rules = (text) => new Map(text.split("\n").map((l) => l.trim()).filter((l) => /^(svg\.lens|\.lens-[a-z-]+( rect| text)?|\.lens-e\.lens-|\.lens-d-)/.test(l) && l.endsWith("}") && !l.includes("--ink"))
    .map((l) => [l.slice(0, l.indexOf("{")).trim(), l]));
  const site = rules(css), file = rules(LENS_STYLE);
  // Every rule of the picture on the website, except what only a page has (hover, selection, the list, the key).
  const drawn = [...site.keys()].filter((s) => !/hover|selected|lens-list|lens-key|lens-(diff|draft)-key|lens-(scroll|fit|down)/.test(s));
  assert.ok(drawn.length > 20);
  for (const s of drawn) assert.equal(file.get(s), site.get(s), s);
});

test("the SVG file's colours and sizes are the light theme's tokens", () => {
  const tokens = readFileSync(new URL("../../src/termloom/templates/site/static/tokens.css", import.meta.url), "utf8");
  const light = tokens.slice(0, tokens.indexOf("@media"));
  const vars = LENS_STYLE.slice(0, LENS_STYLE.indexOf("}")).match(/--[\w-]+:\s*[^;]+/g);
  assert.ok(vars.length > 12);
  for (const v of vars) {
    const [name, value] = v.split(/:\s*/);
    assert.match(light, new RegExp(`${name}: ${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")};`), name);
  }
});
