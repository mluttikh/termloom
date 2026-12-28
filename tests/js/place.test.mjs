import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { alike, below, kindsOf, kindWord, neverAlso, walk } from "../../src/termloom/editor/place.js";
import { headPhrase, startFor } from "../../src/termloom/editor/define.js";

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
  assert.deepEqual(walk(Q, [0, 0]).denied, [X + "p", X + "m"]);
  assert.deepEqual(walk(Q, [1]).denied, [X + "a", X + "m"]); // also what the questions after another answer lead to
  assert.deepEqual(walk(Q, [0, "unsure"]), { trail: [{ ask: "One?", say: "A" }, { ask: "Two?", say: "Not sure" }], found: X + "e", unsure: true, denied: [X + "p"] });
  const none = walk({ first: "one", questions: { one: { ask: "One?", answers: [{ say: "A", is: X + "p" }, { say: "A kind", leave: "Leave it." }] } } }, [1]);
  assert.deepEqual([none.found, none.leave], ["", "Leave it."]);
  assert.equal(walk(Q, ["unsure"]).found, "");
});

test("classes with a name like it: the project's own and the foundation's, never itself or one below it", () => {
  const { O } = setup();
  assert.deepEqual(alike(O, "Steel pallet"), [ONS + "Pallet"]); // no Euro pallet: that is a kind of its own
  assert.deepEqual(alike(O, "Pallet", ONS + "Pallet"), []);
  assert.deepEqual(alike(O, "Euro pallet", ONS + "EuroPallet"), [ONS + "Pallet"]);
  assert.deepEqual(alike(O, "Shipment").sort(), [X + "act", X + "m"]);
  assert.deepEqual(alike(O, ""), []);
});

test("a class is no kind of one with a longer name; what several of those are a kind of is a good guess", () => {
  const { O } = setup(), more = (...items) => {
    O.setExternal({ foundation: { up: "Up 1" }, start: [["Things", [X + "f"]]], items: [c("e", "entity"), c("f", "Building", "e"), c("p", "process", "e"), ...items] });
    return O;
  };
  assert.deepEqual(alike(more(c("s1", "Sorting Depot", "f"), c("s2", "Bus Depot", "f")), "Depot"), [X + "f"]);
  assert.deepEqual(alike(more(c("s1", "Sorting Depot", "f"), c("s2", "Bus Depot", "f")), "Tram depot"), [X + "f"]);
  assert.deepEqual(alike(more(c("s1", "Bus Depot", "f")), "Depot"), []); // one says too little
  assert.deepEqual(alike(more(c("s1", "Sorting Depot", "f"), c("s2", "Act of Depot", "p")), "Depot"), []); // "entity" says nothing
  assert.deepEqual(alike(more(c("s1", "Depot Function", "p")), "Depot"), []);
  assert.deepEqual(alike(more(c("r", "Driver Role", "e")), "Driver"), [X + "r"]);
  assert.deepEqual(alike(more(c("r", "Part Role", "e")), "Lot", "", "A part of a shipment."), []);
});

test("a definition begins with what the class is a kind of", () => {
  const { O } = setup();
  assert.deepEqual(headPhrase("A written instruction of a doctor.", "en"), ["written", "instruction"]);
  assert.deepEqual(headPhrase("The company, or the brand that runs it.", "en"), ["company"]);
  assert.deepEqual(headPhrase("Een gebouw waarin goederen staan.", "nl"), []);
  assert.deepEqual(alike(O, "Depot", "", "A large facility in which goods are kept."), [X + "f"]);
  assert.deepEqual(alike(O, "Depot", "", "Een facility voor goederen.", "nl"), []);
});

test("a list of kinds is recognised by its name or its definition", () => {
  const Q2 = { kinds: { words: ["type", "kind"] } };
  assert.equal(kindWord(Q2, "Pallet type", "", "en"), "type");
  assert.equal(kindWord(Q2, "Mode", "The kind of transport that is used.", "en"), "kind");
  assert.equal(kindWord(Q2, "Typewriter", "A machine of that type.", "en"), "");
  assert.equal(kindWord({}, "Pallet type", "", "en"), "");
});

test("what a class can never also be, the more precise places, and the start of a definition", () => {
  const { V, O } = setup();
  assert.deepEqual(neverAlso(O, X + "a"), [X + "p"]); // not Planned Act too, which is a process
  assert.deepEqual(neverAlso(O, X + "act"), [X + "m"]);
  assert.deepEqual(below(O, X + "a"), [X + "f"]);
  assert.deepEqual(below(O, X + "p", [X + "act"]), []); // "nobody does it on purpose" was the answer
  assert.deepEqual(below(O, X + "a", [X + "m"]), [X + "f"]); // it is itself a kind of what was denied
  assert.deepEqual(kindsOf(O, X + "m"), [X + "a"]);
  assert.deepEqual(kindsOf(O, X + "p", [X + "act"]), []);
  assert.equal(startFor(V, O, X + "a", "en"), "A material artifact that ");
  assert.equal(startFor(V, O, X + "a", "nl"), ""); // its name is English
  O.external.get(X + "a").begin = "thing made by people";
  assert.equal(startFor(V, O, X + "a", "en"), "A thing made by people that ");
  O.external.get(X + "a").begin = "";
  assert.equal(startFor(V, O, X + "a", "en"), "");
});

test("a class found by the last word of the name is left out when it means something else", () => {
  const { O } = setup(), stage = { d: "A Building that is designed for performances." };
  O.setExternal({ foundation: { up: "Up 1" }, start: [["Things", [X + "f"]]], items: [c("e", "entity"), c("f", "Building", "e"), c("s", "Stage", "f", stage)] });
  assert.deepEqual(alike(O, "Rocket stage", "", "A part of a rocket with its own engines."), []);
  assert.deepEqual(alike(O, "Rocket stage", "", ""), [X + "s"]); // nothing to compare with
  assert.deepEqual(alike(O, "Open-air stage", "", "A stage without a roof."), [X + "s"]);
  assert.deepEqual(alike(O, "Main stage", "", "Where the biggest performances are."), [X + "s"]);
  assert.deepEqual(alike(O, "Stage", "", "A part of a rocket."), [X + "s"]); // the same name: worth a look
});

test("a thing that the definition calls a part isn't the role of a part", () => {
  const { O } = setup();
  O.setExternal({ foundation: { up: "Up 1" }, start: [], items: [c("e", "entity"), c("r", "Component Role", "e")] });
  assert.deepEqual(alike(O, "Component", "", "A part of a machine that came loose."), []);
  assert.deepEqual(alike(O, "Component", "", "The role of a part in a machine."), [X + "r"]);
  assert.deepEqual(alike(O, "Component"), [X + "r"]);
});

test("a word that only says which kind of class it is, is no longer name", () => {
  const { O } = setup();
  O.setExternal({ foundation: { up: "Up 1" }, start: [], items: [c("e", "entity"), c("s", "Satellite Artifact", "e"), c("t", "Satellite Dish", "e")] });
  assert.deepEqual(alike(O, "Satellite"), [X + "s"]);
});
