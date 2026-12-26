// The guide (guide.js): the five steps of a module, and the tasks that come next.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkProject } from "../../src/termloom/editor/checks.js";
import { guidePath, isGuidePath, moduleOfGuide, noTo, readNos, withNo, withoutNo } from "../../src/termloom/editor/guideanswers.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix dcterms: <http://purl.org/dc/terms/> .
@prefix t: <${SETTINGS.baseIri}> . @prefix to: <${SETTINGS.ontologyNs}> .\n`;
const term = (id, name, rest = "") => `t:${id} a skos:Concept ; skos:inScheme t:m ; skos:prefLabel "${name}"@en ; skos:definition "Something people ship."@en ${rest} .\n`;
const cls = (id, about, rest = "") => `to:${id} a owl:Class ; rdfs:label "${id}"@en ; rdfs:comment "One."@en ; rdfs:isDefinedBy t:m ; dcterms:subject t:${about} ${rest} .\n`;
const TERMS = term("shipment", "Shipment", "; skos:related t:carrier") + term("return-shipment", "Return shipment", "; skos:broader t:shipment")
  + term("carrier", "Carrier") + term("pallet", "Pallet");
const guide = (ttl, { aim = "ontology", questions = [], nos = "" } = {}) => checkProject({
  settings: { ...SETTINGS, languages: ["en"], modules: [{ id: "m", path: "vocab/m", steward: "@ann", description: "Shipping.", aim }] },
  files: { "vocab/m/all.ttl": HEAD + ttl }, questions: { m: questions }, guideFiles: nos ? { "guide/m.json": nos } : {} }).guide.m;
const keys = (g) => g.tasks.map((t) => t.key);
const items = (g, key) => g.tasks.find((t) => t.key === key).items;
const T = (id) => SETTINGS.baseIri + id, C = (id) => SETTINGS.ontologyNs + id;
const ASKED = [{ question: "Which carriers take a return shipment?", status: "open" }];

test("the questions come before the classes, and name the first ones, the longest name first", () => {
  assert.equal(keys(guide(TERMS))[0], "write-questions");
  const g = guide(TERMS, { questions: ASKED });
  assert.equal(keys(g)[0], "choose-classes");
  assert.deepEqual(items(g, "choose-classes"), [T("carrier"), T("return-shipment")]);
});

test("shared words stop after the third step", () => {
  const g = guide(TERMS, { aim: "vocabulary" });
  assert.deepEqual(g.steps.map((s) => s.key), ["purpose", "words", "order"]);
  assert.ok(!keys(g).some((k) => ["write-questions", "choose-classes"].includes(k)));
});

test("a few loose terms never keep a more useful task away", () => {
  const g = guide(TERMS, { questions: ASKED });
  assert.equal(g.steps.find((s) => s.key === "order").state, "ready");
  assert.deepEqual(items(g, "place-terms"), [T("pallet")]);
  assert.ok(keys(g).indexOf("place-terms") > keys(g).indexOf("choose-classes"));
});

test("a broader pair with two classes asks whether every one is the other", () => {
  const both = TERMS + cls("Shipment", "shipment");
  assert.deepEqual(items(guide(both + cls("Return", "return-shipment")), "is-a"), [[C("Return"), C("Shipment")]]);
  // Said directly, or by the definition of the class: nothing left to ask.
  assert.ok(!keys(guide(both + cls("Return", "return-shipment", "; rdfs:subClassOf to:Shipment"))).includes("is-a"));
  assert.ok(!keys(guide(both + cls("Return", "return-shipment", `; owl:equivalentClass [ a owl:Class ; owl:intersectionOf ( to:Shipment
    [ a owl:Restriction ; owl:onProperty to:goesBackTo ; owl:someValuesFrom to:Shipment ] ) ]`))).includes("is-a"));
});

test("a related pair with two classes asks for the relation, until there is one", () => {
  const both = TERMS + cls("Shipment", "shipment") + cls("Carrier", "carrier");
  assert.deepEqual(items(guide(both), "relate-classes"), [[C("Shipment"), C("Carrier")]]);
  const has = `to:has a owl:ObjectProperty ; rdfs:label "has carrier"@en ; rdfs:isDefinedBy t:m ; rdfs:domain to:Shipment ; rdfs:range to:Carrier .\n`;
  assert.ok(!keys(guide(both + has)).includes("relate-classes"));
});

test("without questions there are no guesses at classes; questions that name no term still ask to choose", () => {
  assert.ok(!keys(guide(TERMS)).includes("choose-classes"));
  assert.deepEqual(items(guide(TERMS, { questions: [{ question: "How long does it take?", status: "open" }] }), "choose-classes"), []);
});

test("at most three tasks come now, and each says what to do in words", () => {
  const g = guide(TERMS + cls("Shipment", "shipment") + cls("Return", "return-shipment") + cls("Carrier", "carrier"), { questions: ASKED });
  assert.ok(g.tasks.filter((t) => t.now).length <= 3);
  for (const t of g.tasks) assert.ok(t.title && t.why && t.names.length === Math.min(5, t.items.length), t.key);
  assert.equal(g.tasks.find((t) => t.key === "is-a").title, "Is every Return a Shipment?");
  assert.ok(guide(TERMS, { aim: "vocabulary" }).note.includes("set its aim to ontology"));
  assert.ok(guide(TERMS, { aim: "" }).note.includes("questions/m.yaml"));
});

test("without an aim, a question or a class says that the module must become an ontology", () => {
  assert.equal(guide(TERMS, { aim: "" }).aim, "vocabulary");
  assert.equal(guide(TERMS, { aim: "", questions: ASKED }).aim, "ontology");
  assert.equal(guide(TERMS + cls("Shipment", "shipment"), { aim: "" }).aim, "ontology");
});

test("what a module covers can be in its guidance", () => {
  const without = (ttl) => checkProject({ settings: { ...SETTINGS, languages: ["en"], modules: [{ id: "m", path: "vocab/m", steward: "@ann", description: "", aim: "vocabulary" }] },
    files: { "vocab/m/all.ttl": HEAD + ttl } }).guide.m;
  assert.equal(keys(without(TERMS))[0], "describe");
  const covers = `t:m a skos:ConceptScheme ; <https://www.omg.org/spec/Commons/AnnotationVocabulary/usageNote> "## Covers\\nShipping."@en .\n`;
  assert.ok(!keys(without(TERMS + covers)).includes("describe"));
});

test("a question answered with a no isn't asked again, and can be asked again", () => {
  const all = TERMS + cls("Shipment", "shipment") + cls("Return", "return-shipment") + cls("Carrier", "carrier");
  let nos = withNo(null, "is-a", [C("Return"), C("Shipment")], " A return can be a letter. ");
  nos = withNo(nos, "relate-classes", [C("Carrier"), C("Shipment")]); // the guide asks it the other way round
  const g = guide(all, { nos });
  assert.ok(!keys(g).some((k) => ["is-a", "relate-classes"].includes(k)));
  assert.deepEqual(g.answered.map((x) => [x.key, x.words, x.why]), [["is-a", "Return: not always a Shipment", "A return can be a letter."],
    ["relate-classes", "Shipment and Carrier: no relation needed", ""]]);
  assert.deepEqual(items(guide(all, { nos: withoutNo(nos, "is-a", [C("Return"), C("Shipment")]) }), "is-a"), [[C("Return"), C("Shipment")]]);
  // Whether every shipment is a return is another question.
  assert.equal(noTo(readNos(nos), "is-a", [C("Shipment"), C("Return")]), null);
});

test("a term that a question names can stay a term; one that got a class is no longer mentioned", () => {
  const nos = withNo(withNo(null, "choose-classes", [T("carrier")]), "choose-classes", [T("return-shipment")]);
  const g = guide(TERMS, { questions: ASKED, nos });
  assert.deepEqual(items(g, "choose-classes"), []);
  assert.match(g.tasks.find((t) => t.key === "choose-classes").why, /^The terms that your questions name stay terms/);
  assert.deepEqual(guide(TERMS + cls("Carrier", "carrier"), { questions: ASKED, nos }).answered.map((x) => x.words), ["Return shipment: stays a term"]);
});

test("the file of a module's answers: sorted, gone when empty, and nothing for text that can't be read", () => {
  const one = withNo(null, "choose-classes", [T("pallet")]), two = withNo(one, "choose-classes", [T("carrier")], "A list.");
  assert.equal(two, withNo(withNo(null, "choose-classes", [T("carrier")], "A list."), "choose-classes", [T("pallet")]));
  assert.equal(withoutNo(one, "choose-classes", [T("pallet")]), null);
  assert.deepEqual([readNos("{"), readNos(null), readNos("[]"), readNos('{"is-a": [{"about": ["x"]}]}')], [{}, {}, {}, { "is-a": [] }]);
  assert.ok(isGuidePath(guidePath("m")) && moduleOfGuide("guide/m.json") === "m" && !isGuidePath("guide/a/b.json") && !isGuidePath("guide/../x.json"));
});
