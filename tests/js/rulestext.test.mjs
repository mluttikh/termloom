// All rules of a class as one text in Manchester syntax, and back (rulestext.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { notInText, readRules, rulesText, RulesError } from "../../src/termloom/editor/rulestext.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

const T = SETTINGS.baseIri, OT = SETTINGS.ontologyNs;
const HEAD = `@prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> . @prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix t: <${T}> . @prefix to: <${OT}> .\n`;
const PATH = "vocab/m/_ontology/Shipment.ttl";
const cls = (id) => [`vocab/m/_ontology/${id}.ttl`, HEAD + `to:${id} a owl:Class ; rdfs:isDefinedBy t:m ; rdfs:label "${id}"@en .\n`];
const prop = (id, kind) => [`vocab/m/_ontology/${id}.ttl`, HEAD + `to:${id} a owl:${kind}Property ; rdfs:isDefinedBy t:m ; rdfs:label "${id}"@en .\n`];
const SHIPMENT = `to:Shipment a owl:Class ; rdfs:isDefinedBy t:m ; rdfs:label "Shipment"@en ;
  rdfs:subClassOf to:Load, [ owl:onProperty to:hasShipper ; owl:qualifiedCardinality 1 ; owl:onClass to:Party ],
    [ a owl:Restriction ; owl:onProperty to:weight ; owl:allValuesFrom [ a rdfs:Datatype ; owl:onDatatype xsd:integer ; owl:withRestrictions ( [ xsd:minInclusive 26 ] ) ] ],
    [ a owl:Restriction ; owl:onProperty to:hasShipper ; owl:hasSelf "maybe" ; rdfs:comment "odd" ] ;
  owl:equivalentClass [ a owl:Class ; owl:intersectionOf ( to:Load [ a owl:Restriction ; owl:onProperty to:hasShipper ; owl:someValuesFrom to:Party ] ) ] ;
  owl:disjointWith to:Party ; owl:disjointUnionOf ( to:Air to:Road ) ; owl:hasKey ( to:weight to:hasShipper ) .\n`;
function setup(body = SHIPMENT) {
  const V = new Vocabulary(SETTINGS, { "vocab/m/_scheme.ttl": HEAD + 't:m a skos:ConceptScheme ; skos:prefLabel "M"@en .\n', [PATH]: HEAD + body,
    ...Object.fromEntries([cls("Load"), cls("Party"), cls("Air"), cls("Road"), prop("hasShipper", "Object"), prop("weight", "Datatype")]) });
  const O = new Ontology(V), f = V.files.get(PATH);
  const form = O.toForm(OT + "Shipment", f.triples, "m");
  return { V, O, form, save: () => O.fileChanges(O.items.get(OT + "Shipment"), { ...f, path: PATH }, form, "Shipment")[0]?.text ?? f.text };
}
const again = (x, text) => Object.assign(x.form, readRules(x.O, text, x.form, [...x.form.rules, ...x.form.defined], "Shipment").fields);
const TEXT = `EquivalentTo:
    Load and (hasShipper some Party)
SubClassOf:
    Load,
    hasShipper exactly 1 Party,
    weight only xsd:integer[>= 26]
DisjointWith:
    Party
DisjointUnionOf:
    Air, Road
HasKey:
    weight hasShipper`;

test("the form as one text, with the line of each rule", () => {
  const { O, form } = setup();
  const { text, lines } = rulesText(O, form);
  assert.equal(text, TEXT);
  assert.deepEqual(lines, { rule: [5, 6], defined: [2], key: [12], division: [10] });
  assert.equal(notInText(O, form).rules.length + notInText(O, form).kept.length, 1);
});

test("the same text changes nothing in the file; a changed rule leaves the others as they were written", () => {
  const x = setup(), before = x.save();
  const { lines } = readRules(x.O, TEXT, x.form, [], "Shipment");
  assert.deepEqual(lines, rulesText(x.O, x.form).lines);
  again(x, TEXT);
  assert.equal(x.save(), before);
  again(x, "Class: Shipment\n" + TEXT.replace("26", "99").replace("Load,\n", "Load,\n\n").replace("6]", "6],"));
  const after = x.save();
  assert.match(after, /99/);
  assert.doesNotMatch(after, /\b26\b/);
  assert.match(after, /"odd"/, "what the text can't hold stays");
  again(x, "");
  assert.deepEqual([x.form.superclasses, x.form.disjoint, x.form.keys, x.form.divisions, x.form.defined], [[], [], [], [], []]);
  assert.match(x.save(), /"odd"/);
});

test("a changed individual or limit in a rule counts as a change", () => {
  const x = setup(`to:Shipment a owl:Class ; rdfs:isDefinedBy t:m ; rdfs:label "Shipment"@en ; owl:equivalentClass [ a owl:Class ; owl:oneOf ( to:Air to:Road ) ] .\n`);
  x.form.defined[0].items = [{ t: "iri", v: OT + "Air" }];
  assert.doesNotMatch(x.save(), /to:Road|Road>/);
  const y = setup();
  y.form.rules.find((r) => r.value?.facets).value.facets[0].v.v = "99";
  assert.match(y.save(), /99/);
});

test("a mistake says its line, and nothing is guessed", () => {
  const { O, form } = setup();
  const wrong = (text) => { try { readRules(O, text, form, [], "Shipment"); } catch (e) { assert.ok(e instanceof RulesError, e.stack); return e.message; } return "no error"; };
  const cases = {
    "Load": "Line 1: Say first what the lines are, such as SubClassOf: for broader classes and rules.",
    "SubClassOf:\n  Load,\n  Lorry": "Line 3: There is no class or individual 'Lorry'.",
    "SubClassOf:\n  hasShipper min 1\n  Load": "Line 2: End it with a comma, or go on with 'and' or 'or'.",
    "SubClassOf:\n  hasShipper min 1\n  hasShipper some Party": "Line 2: End it with a comma, or go on with 'and' or 'or'.",
    "SubClassOf:\n  Load,,": "Line 2: There is nothing before this comma.",
    "SubClassOf:\n  Load,\n  hasShipper some (Party": "Line 3: A closing bracket is missing.",
    "\n\nSubClassOf:\n  Load and": "Line 4: The expression stops too early.",
    "SubClassOf:\n  … some Load": "Line 2: Replace … with a name.",
    "SubClassOf:\n  Load,\n  'Load": "Line 3: A closing ' is missing.",
    "SubClassOf:\n  Load\nAnnotations:\n  x": "Line 3: 'Annotations:' can't be used here. Use EquivalentTo:, SubClassOf:, DisjointWith:, DisjointUnionOf: or HasKey:.",
    "Class: Party\nSubClassOf:\n  Load": "Line 1: This text is about Party. Remove this line to use the rest here.",
    "DisjointWith:\n  hasShipper some Party": "Line 2: DisjointWith holds names of classes only, not a rule.",
    "EquivalentTo:\n  Shipment": "Line 2: A class is always the same as itself.",
    "HasKey:\n  weight Load": "Line 2: There is no property 'Load'.",
  };
  for (const [text, message] of Object.entries(cases)) assert.equal(wrong(text), message, text);
  assert.equal(wrong("SubClassOf:\n  Load\n  and\n  (hasShipper some\n   Party\n  ),\nSubClassOf: Air"), "no error");
});
