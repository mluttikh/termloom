import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { alike, below, neverAlso, walk } from "../../src/termloom/editor/place.js";
import { startFor } from "../../src/termloom/editor/define.js";

const X = "https://up.example/", BASE = "https://example.org/t/", ONS = BASE + "ontology/";
const settings = { baseIri: BASE, ontologyNs: ONS, languages: ["en"], defaultLanguage: "en", prefixes: {}, statuses: {}, datatypeNames: {}, datatypeChoices: [],
  modules: [{ id: "fleet", path: "vocab/fleet" }] };
const P = "@prefix owl: <http://www.w3.org/2002/07/owl#> .\n@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n@prefix to: <" + ONS + "> .\n";
const files = {
  "vocab/fleet/_ontology/Pallet.ttl": P + 'to:Pallet a owl:Class ; rdfs:label "Pallet"@en .\n',
  "vocab/fleet/_ontology/EuroPallet.ttl": P + 'to:EuroPallet a owl:Class ; rdfs:label "Euro pallet"@en ; rdfs:subClassOf to:Pallet .\n',
};
const c = (id, l, p, more = {}) => ({ i: X + id, k: "class", l, p: p ? [X + p] : [], s: "up", ...more });
const setup = () => {
  const V = new Vocabulary(settings, files), O = new Ontology(V);
  O.setExternal({ foundation: { up: "Up 1" }, start: [["Things", [X + "a", X + "f", X + "m"]], ["Events", [X + "p", X + "act"]]],
    words: { [X + "m"]: ["shipment"], [X + "act"]: ["shipment"] },
    items: [c("e", "entity"), c("m", "material entity", "e", { x: [X + "p"] }), c("a", "Material Artifact", "m"), c("f", "Facility", "a"), c("p", "process", "e"), c("act", "Planned Act", "p"),
      { ...c("other", "Pallet of others"), s: "elsewhere" }] });
  return { V, O };
};
const Q = { first: "one", questions: {
  one: { ask: "One?", answers: [{ say: "A", then: "two" }, { say: "B", is: X + "p" }], unsure: "" },
  two: { ask: "Two?", answers: [{ say: "C", is: X + "a" }, { say: "D", is: X + "m" }], unsure: X + "e" } } };

test("the answers lead to the next question, a class, what is certain, or nothing", () => {
  assert.equal(walk(Q, []).question.ask, "One?");
  assert.deepEqual(walk(Q, [0]).trail, [{ ask: "One?", say: "A" }]);
  assert.equal(walk(Q, [0]).question.ask, "Two?");
  assert.equal(walk(Q, [0, 0]).found, X + "a");
  assert.deepEqual(walk(Q, [0, "unsure"]), { trail: [{ ask: "One?", say: "A" }, { ask: "Two?", say: "Not sure" }], found: X + "e", unsure: true });
  assert.equal(walk(Q, ["unsure"]).found, "");
});

test("classes with a name like it: the project's own and the foundation's, never itself or one below it", () => {
  const { O } = setup();
  assert.deepEqual(alike(O, "Steel pallet"), [ONS + "Pallet", ONS + "EuroPallet"]);
  assert.deepEqual(alike(O, "Pallet", ONS + "Pallet"), []);
  assert.deepEqual(alike(O, "Euro pallet", ONS + "EuroPallet"), [ONS + "Pallet"]);
  assert.deepEqual(alike(O, "Shipment").sort(), [X + "act", X + "m"]);
  assert.deepEqual(alike(O, ""), []);
});

test("what a class can never also be, the more precise places, and the start of a definition", () => {
  const { V, O } = setup();
  assert.deepEqual(neverAlso(O, X + "a"), [X + "p"]); // not Planned Act too, which is a process
  assert.deepEqual(neverAlso(O, X + "act"), [X + "m"]);
  assert.deepEqual(below(O, X + "a"), [X + "f"]);
  assert.equal(startFor(V, O, X + "a", "en"), "A material artifact that ");
});
