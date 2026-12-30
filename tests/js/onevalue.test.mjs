import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { oneValuePlan, termFor, topFor, twins } from "../../src/termloom/editor/onevalue.js";

const T = "https://example.org/", O_ = T + "ontology/", I = T + "id/";
const SETTINGS = {
  baseIri: T, ontologyNs: O_, individualsNs: I, languages: ["en", "nl"], defaultLanguage: "en", datatypeNames: {},
  modules: [{ id: "m", title: "M", path: "vocab/m" }],
  statuses: Object.fromEntries([["draft", "UnderDevelopment"], ["approved", "Completed"], ["deprecated", "Deprecated"], ["withdrawn", "Withdrawn"]].map(([k, v]) => [k, `http://purl.org/adms/status/${v}`])),
  prefixes: { t: T, to: O_, i: I, owl: "http://www.w3.org/2002/07/owl#", rdfs: "http://www.w3.org/2000/01/rdf-schema#", skos: "http://www.w3.org/2004/02/skos/core#", dcterms: "http://purl.org/dc/terms/",
    adms: "http://www.w3.org/ns/adms#", xsd: "http://www.w3.org/2001/XMLSchema#" },
};
const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n@prefix owl: <http://www.w3.org/2002/07/owl#> .\n@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix dcterms: <http://purl.org/dc/terms/> .\n@prefix t: <${T}> .\n@prefix to: <${O_}> .\n@prefix i: <${I}> .\n`;
const term = (id, name, extra = "") => `${HEAD}t:${id} a skos:Concept ; skos:prefLabel "${name}"@en ; skos:inScheme t:m ${extra}.\n`;
const ind = (id, name, extra = "") => `${HEAD}i:${id} a owl:NamedIndividual, to:Mode ; rdfs:label "${name}"@en ; rdfs:isDefinedBy t:m ${extra}.\n`;
const files = {
  "vocab/m/mode.ttl": term("mode", "Transport mode"),
  "vocab/m/road-transport.ttl": term("road-transport", "Road transport", "; skos:broader t:mode "),
  "vocab/m/rail.ttl": term("rail", "Rail", "; skos:broader t:mode "),
  "vocab/m/_ontology/Mode.ttl": `${HEAD}to:Mode a owl:Class ; rdfs:label "Transport mode"@en ; rdfs:isDefinedBy t:m .\n`,
  "vocab/m/_ontology/speed.ttl": `${HEAD}to:speed a owl:DatatypeProperty ; rdfs:label "speed"@en ; rdfs:isDefinedBy t:m .\n`,
  "vocab/m/_ontology/usesMode.ttl": `${HEAD}to:usesMode a owl:ObjectProperty ; rdfs:label "uses mode"@en ; rdfs:isDefinedBy t:m .\n`,
  "vocab/m/_ontology/RoadTrip.ttl": `${HEAD}to:RoadTrip a owl:Class ; rdfs:label "Road trip"@en ; rdfs:isDefinedBy t:m ;
    owl:equivalentClass [ a owl:Restriction ; owl:onProperty to:usesMode ; owl:hasValue i:road ] ;
    rdfs:subClassOf [ a owl:Restriction ; owl:onProperty to:usesMode ; owl:allValuesFrom [ a owl:Class ; owl:oneOf ( i:road i:rail ) ] ] .\n`,
  "vocab/m/_individuals/road.ttl": ind("road", "Road", `; rdfs:label "Weg"@nl ; skos:definition "Over roads."@en ; dcterms:subject t:road-transport `),
  "vocab/m/_individuals/rail.ttl": ind("rail", "rail", "; owl:differentFrom i:road "),
};
const setup = (more = {}) => { const V = new Vocabulary(SETTINGS, { ...files, ...more }); return { V, O: new Ontology(V) }; };
const apply = (V, changes) => { for (const c of changes) V.setFile(c.path, c.text); };

test("the term of an individual: the linked one, else the one with its name", () => {
  const { V, O } = setup();
  assert.equal(termFor(V, O, I + "road"), T + "road-transport");
  assert.equal(termFor(V, O, I + "rail"), T + "rail");
  assert.equal(twins(V, O, O_ + "Mode").length, 2);
  assert.equal(twins(V, O, O_ + "Mode", { values: true }).length, 0); // the class doesn't say yet where its values are
});

test("where the values of a class could be: under the term that all of them share", () => {
  const { V, O } = setup();
  assert.equal(topFor(V, O, O_ + "Mode"), T + "mode");
  V.setFile("vocab/m/_individuals/raft.ttl", ind("raft", "Raft"));
  assert.equal(topFor(V, O, O_ + "Mode"), ""); // one of them is no term
});

test("made one: rules and lists use the term, its names are kept, and a draft individual goes", () => {
  const { V, O } = setup();
  const plan = oneValuePlan(V, O, twins(V, O, O_ + "Mode"));
  assert.deepEqual(plan.problems, []);
  assert.deepEqual(plan.names.sort(), ["Road", "Weg"]); // "rail" is only another way to write Rail
  assert.deepEqual(plan.moved, [O_ + "RoadTrip"]);
  assert.deepEqual(plan.lost, [{ v: I + "rail", what: ["links to other individuals"] }]);
  apply(V, plan.changes);
  assert.equal(O.individuals().length, 0);
  assert.ok(!V.files.has("vocab/m/_individuals/road.ttl"));
  const trip = V.files.get("vocab/m/_ontology/RoadTrip.ttl").text;
  assert.match(trip, /owl:hasValue t:road-transport/);
  assert.match(trip, /owl:oneOf \(\s*t:road-transport\s+t:rail\s*\)/);
  assert.doesNotMatch(trip, /i:road|i:rail/);
  assert.match(V.files.get("vocab/m/road-transport.ttl").text, /skos:definition "Over roads."@en/); // the term had none
});

test("one that others may use stays, as an old identifier that points to the term", () => {
  const { V, O } = setup();
  const plan = oneValuePlan(V, O, [[I + "road", T + "road-transport"]], { keep: new Set([I + "road"]), today: "2026-12-30" });
  apply(V, plan.changes);
  const text = V.files.get("vocab/m/_individuals/road.ttl").text;
  assert.match(text, /dcterms:isReplacedBy t:road-transport/);
  assert.match(text, /Replaced on 2026-12-30/);
  assert.deepEqual(O.membersOf(O_ + "Mode"), [I + "rail"]); // an old identifier isn't a member
  assert.match(V.files.get("vocab/m/_individuals/rail.ttl").text, /owl:differentFrom t:road-transport/);
});

test("an individual with facts of its own is a thing: it stays", () => {
  const { V, O } = setup({ "vocab/m/_individuals/road.ttl": ind("road", "Road transport", "; to:speed 80 ") });
  const plan = oneValuePlan(V, O, [[I + "road", T + "road-transport"]]);
  assert.deepEqual(plan.stay, [{ v: I + "road", facts: [O_ + "speed"] }]);
  assert.deepEqual(plan.changes, []);
});
