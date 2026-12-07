// Pattern forms (patterns.js): many similar terms or classes from one pattern and rows of values.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { parse } from "../../src/termloom/editor/turtle.js";
import { readPattern, fillPattern } from "../../src/termloom/editor/patterns.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

const T = SETTINGS.baseIri, OT = SETTINGS.ontologyNs, ID = SETTINGS.individualsNs;
const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix t: <${T}> . @prefix to: <${OT}> . @prefix i: <${ID}> .\n`;
const files = {
  "vocab/m/_scheme.ttl": HEAD + 't:m a skos:ConceptScheme ; skos:prefLabel "M"@en .\n',
  "vocab/m/container.ttl": HEAD + 't:container a skos:Concept ; skos:inScheme t:m ; skos:prefLabel "Container"@en ; skos:topConceptOf t:m .\n',
  "vocab/m/twenty-foot-container.ttl": HEAD + 't:twenty-foot-container a skos:Concept ; skos:inScheme t:m ; skos:prefLabel "Twenty-foot container"@en ; skos:broader t:container .\n',
  "vocab/m/_ontology/Shipment.ttl": HEAD + 'to:Shipment a owl:Class ; rdfs:label "Shipment"@en ; rdfs:isDefinedBy t:m .\n',
  "vocab/m/_ontology/Mode.ttl": HEAD + 'to:Mode a owl:Class ; rdfs:label "Transport mode"@en ; rdfs:isDefinedBy t:m .\n',
  "vocab/m/_ontology/usesMode.ttl": HEAD + 'to:usesMode a owl:ObjectProperty ; rdfs:label "uses mode"@en ; rdfs:range to:Mode ; rdfs:isDefinedBy t:m .\n',
  "vocab/m/_individuals/rail.ttl": HEAD + 'i:rail a to:Mode, owl:NamedIndividual ; rdfs:label "Rail"@en ; rdfs:isDefinedBy t:m .\n',
  "vocab/m/_individuals/sea.ttl": HEAD + 'i:sea a to:Mode, owl:NamedIndividual ; rdfs:label "Sea"@en ; rdfs:isDefinedBy t:m .\n',
};
const model = () => { const V = new Vocabulary(SETTINGS, files); return [V, new Ontology(V)]; };

test("a pattern file is checked: fields, texts, and the fields they use", () => {
  const { problems } = readPattern({ creates: "thing", fields: [{ id: "size" }, { id: "bad id" }], name: "{size} {colour|shout} container", related: "x" }, "patterns/p.yaml");
  assert.deepEqual(problems, [
    "creates: 'thing' isn't term or class.",
    "fields: field 2 needs an id of letters, digits and underscores.",
    "{colour} isn't one of the fields (size).",
    "{colour|shout}: 'shout' isn't lower, upper or capital.",
  ]);
  assert.deepEqual(readPattern({ fields: ["size"] }, "p.yaml").problems, ['name: a pattern needs a name in en, such as "{size} transport".']);
});

test("a term pattern: one term per row, under the broader term, checked as the New form checks", () => {
  const [V, O] = model();
  const { pattern, problems } = readPattern({
    title: "Container size", fields: [{ id: "size", title: "Size" }], name: { en: "{size} container", nl: "{size} container" },
    definition: "A container that is {size} long.", synonyms: ["{size|lower} box"], parents: ["Container"],
  }, "patterns/container-size.yaml", SETTINGS);
  assert.deepEqual(problems, []);
  const { items, changes } = fillPattern(V, O, pattern, [{ size: "Forty-foot" }, { size: "Twenty-foot" }, { size: "" }, { size: "Forty-foot" }], { module: "m" });
  assert.deepEqual(items.map((i) => [i.row, i.id, i.problems]), [
    [1, "forty-foot-container", []],
    [2, "twenty-foot-container", ['There is already a term with the identifier "twenty-foot-container".', '"Twenty-foot container" is already the name of another term in this module.']],
    [3, "", ["Fill in Size."]],
    [4, "forty-foot-container", ['Row 1 makes the same identifier, "forty-foot-container".', 'Row 1 makes the same name, "Forty-foot container".']],
  ]);
  assert.deepEqual(changes.map((c) => c.path), ["vocab/m/forty-foot-container.ttl"]);
  const text = changes[0].text;
  assert.match(text, /skos:prefLabel "Forty-foot container"@en,\s+"Forty-foot container"@nl/);
  assert.match(text, /skos:definition "A container that is Forty-foot long."@en/);
  assert.match(text, /skos:altLabel "forty-foot box"@en/);
  assert.match(text, /skos:broader t:container/);
  assert.doesNotMatch(text, /topConceptOf/);
  // With a memo (as the editor keeps while you type), rows already checked are reused: the same result.
  const memo = new Map();
  const rows = [{ size: "Forty-foot" }, { size: "Twenty-foot" }, { size: "" }, { size: "Forty-foot" }];
  const first = fillPattern(V, O, pattern, rows, { module: "m", memo });
  assert.equal(memo.size, 3);
  const again = fillPattern(V, O, pattern, [...rows, { size: "Ten-foot" }], { module: "m", memo });
  assert.equal(memo.size, 4);
  assert.deepEqual(again.items.slice(0, 4), first.items);
  assert.deepEqual(first, fillPattern(V, O, pattern, rows, { module: "m" }));
});

test("a class pattern: a field names an individual; the class is defined by a rule with it", () => {
  const [V, O] = model();
  const { pattern } = readPattern({
    title: "Shipment by mode", creates: "class", fields: [{ id: "mode", title: "Transport mode", kind: "individual" }],
    name: "{mode} shipment", definition: "A shipment that travels by {mode|lower}.", parents: ["Shipment"],
    defined_as: ["Shipment and usesMode value {mode}"],
  }, "patterns/shipment-by-mode.yaml", SETTINGS);
  const { items, changes } = fillPattern(V, O, pattern, [{ mode: "Sea" }, { mode: "rail" }, { mode: "Air" }], { module: "m" });
  assert.deepEqual(items.map((i) => [i.id, i.problems]), [["SeaShipment", []], ["RailShipment", []],
    ["", ['Transport mode: there is no individual "Air" (or more than one has that name; use its identifier).']]]);
  assert.deepEqual(changes.map((c) => c.path), ["vocab/m/_ontology/SeaShipment.ttl", "vocab/m/_ontology/RailShipment.ttl"]);
  const t = changes[0].text;
  assert.match(t, /rdfs:label "Sea shipment"@en/);
  assert.match(t, /"A shipment that travels by sea."@en/);
  assert.match(t, /rdfs:subClassOf to:Shipment/);
  assert.match(t, /owl:hasValue <https:\/\/example.org\/t\/id\/sea>/);
  assert.equal(parse(t).triples.filter(([, p]) => p.v.endsWith("intersectionOf")).length, 1);
});
