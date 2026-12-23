// What changed between two versions of a project, and why it is minor or major (changes.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { describeChanges } from "../../src/termloom/editor/changes.js";
import { parse } from "../../src/termloom/editor/turtle.js";

const B = "https://example.org/t/", O = `${B}o/`;
const prefixes = { t: B, to: O, skos: "http://www.w3.org/2004/02/skos/core#", owl: "http://www.w3.org/2002/07/owl#", rdfs: "http://www.w3.org/2000/01/rdf-schema#", adms: "http://www.w3.org/ns/adms#", st: "http://purl.org/adms/status/" };
const settings = {
  baseIri: B, ontologyNs: O, individualsNs: `${B}i/`, defaultLanguage: "en", languages: ["en", "nl"], prefixes, shapes: { dirs: ["shapes"] },
  statuses: { draft: `${prefixes.st}UnderDevelopment`, approved: `${prefixes.st}Completed`, deprecated: `${prefixes.st}Deprecated`, withdrawn: `${prefixes.st}Withdrawn` },
  modules: [{ id: "fleet", title: "Fleet", path: "vocab/fleet" }, { id: "yard", title: "Yard", path: "vocab/yard" }],
};
const HEAD = Object.entries(prefixes).map(([p, v]) => `@prefix ${p}: <${v}> .`).join("\n") + "\n";
const VAN = "vocab/fleet/van.ttl", TRUCK = "vocab/fleet/_ontology/Truck.ttl", RULES = "vocab/fleet/_ontology.ttl", LOAD = "vocab/yard/_ontology/Load.ttl";
const files = {
  [VAN]: 't:van a skos:Concept ; skos:prefLabel "Van"@en, "Bestelbus"@nl ; skos:definition "A small one."@en, "Een kleine."@nl ; skos:inScheme t:fleet ; adms:status st:Completed .',
  [TRUCK]: 'to:Truck a owl:Class ; rdfs:label "Truck"@en ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty to:wheels ; owl:hasValue "6" ] .',
  [LOAD]: 'to:Load a owl:Class ; rdfs:label "Load"@en ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty to:on ; owl:someValuesFrom to:Truck ] .',
  [RULES]: "[] a owl:AllDisjointClasses ; owl:members ( to:Truck to:Load ) .",
};
/** The changes when `after` ({path: text or null}) replaces those files. */
function changes(after, options = {}) {
  const now = { ...files, ...after };
  const read = new Map(Object.entries(now).filter(([, t]) => t !== null).map(([p, t]) => [p, parse(HEAD + t)]));
  const old = Object.fromEntries(Object.keys(after).map((p) => [p, p in files ? HEAD + files[p] : null]));
  return describeChanges(read, old, { settings, ...options });
}
const swap = (path, from, to) => ({ [path]: files[path].replace(from, to) });
const why = (after) => changes(after).flatMap((c) => c.reasons.map((r) => `${r.level} ${r.module}: ${r.text}`));

test("a rule about no single class is seen when it comes, goes or changes, and is major", () => {
  assert.deepEqual(why({ [RULES]: null }), ["major fleet: removes the rule that Truck and Load never overlap"]);
  assert.deepEqual(why(swap(RULES, "to:Load )", "to:Load to:Van )")).sort(), [
    "major fleet: adds the rule that Truck, Load and Van never overlap", "major fleet: removes the rule that Truck and Load never overlap"]);
  const [added] = changes({ [RULES]: `${files[RULES]}\n[ a owl:Class ; owl:unionOf ( to:Truck to:Load ) ] rdfs:subClassOf to:Thing .` });
  assert.deepEqual([added.subject, added.entity, added.label, added.about], ["", "rule", "Truck or Load is a kind of Thing", [`${O}Load`, `${O}Truck`]]);
  assert.deepEqual(why({ [RULES]: `${files[RULES]}\n[] a owl:Axiom ; owl:annotatedSource to:Truck .` }), ["major fleet: adds a rule termloom can't put in words (owl:Axiom)"]);
  assert.deepEqual(why({ [RULES]: `${files[RULES]}\n_:a rdfs:seeAlso _:b . _:b rdfs:seeAlso _:a .` }), ["major fleet: adds a rule termloom can't put in words"]); // each points to the other
  assert.deepEqual(changes({ [RULES]: "_:x owl:members (\n to:Truck to:Load ) ; a owl:AllDisjointClasses ." }), []); // only written differently
  assert.equal(why({ [RULES]: null, "vocab/yard/_ontology.ttl": files[RULES] }).length, 2); // to another module: both stewards
});

test("a rule that changes but reads the same is a change", () => {
  const [c] = changes(swap(TRUCK, '"6"', "6"));
  assert.deepEqual([c.fields[0].old, c.fields[0].new], [["wheels: 6 (text)"], ["wheels: 6 (integer)"]]);
  assert.deepEqual(c.reasons.map((r) => [r.level, r.text]), [["major", "changes a rule of Truck"]]);
  const [other] = changes(swap(TRUCK, "a owl:Restriction ;", "a owl:Restriction ; rdfs:comment \"x\" ;"));
  assert.deepEqual(other.fields[0].new, ["wheels: 6 (text) (its details differ)"]);
});

test("a new name changes only what has it, not the rules that mention it", () => {
  assert.deepEqual(why(swap(TRUCK, '"Truck"', '"Lorry"')), ["major fleet: changes the name of Lorry"]);
});

test("the main language is major, a translation is minor, also when it goes", () => {
  assert.deepEqual(why(swap(VAN, "A small one", "A smaller one")), ["major fleet: changes the definition of Van"]);
  assert.deepEqual(why(swap(VAN, "Een kleine", "Een kleinere")), ["minor fleet: translates the definition of Van"]);
  assert.deepEqual(why(swap(VAN, ', "Een kleine."@nl', "")), ["minor fleet: removes a translation of the definition of Van"]);
  assert.deepEqual(why(swap(VAN, '"A small one."@en, ', "")), ["major fleet: removes the definition of Van"]);
  assert.deepEqual(why(swap(VAN, '"A small one."@en', '"A small one."@en, "Another."@en')), ["major fleet: adds a definition to Van"]);
});

test("new, removed and moved things; statements about a term in another file are changes of the term", () => {
  const draft = 't:bus a skos:Concept ; skos:prefLabel "Bus"@en ; skos:definition "Seats many."@en ; skos:broader t:van .';
  const [bus] = changes({ "vocab/fleet/bus.ttl": draft });
  assert.deepEqual([bus.kind, bus.entity, bus.curie, bus.parents, bus.definition], ["added", "term", "t:bus", ["Van"], "Seats many."]);
  assert.deepEqual(why({ "vocab/fleet/bus.ttl": draft }), ["minor fleet: adds the draft term Bus"]);
  assert.deepEqual(why({ "vocab/fleet/bus.ttl": draft.replace(" .", " ; adms:status st:Deprecated .") }), ["major fleet: adds the term Bus as deprecated"]);
  assert.deepEqual(why({ [VAN]: null }), ["major fleet: removes the term Van"]);
  assert.deepEqual(why({ [VAN]: null, "vocab/yard/van.ttl": files[VAN].replace("t:fleet", "t:yard") }), ["major fleet: moves Van out of Fleet", "major yard: moves Van (its place)"]);
  assert.deepEqual(changes({ [VAN]: null, "vocab/fleet/old/van.ttl": files[VAN] }), []); // the same, in another folder of the module
  // Only the file goes to another module: its steward would approve later changes, so both approve this one.
  const file = { [VAN]: null, "vocab/yard/van.ttl": files[VAN] };
  assert.deepEqual(why(file), ["major fleet: moves Van out of Fleet", "major yard: moves Van (its place)"]);
  assert.deepEqual(changes(file)[0].fields.map((f) => [f.name, f.old, f.new]), [["file", [VAN], ["vocab/yard/van.ttl"]]]);
  assert.deepEqual(why({ "vocab/a/more.ttl": 't:van skos:altLabel "Minivan"@en .' }), ["minor fleet: adds another name to Van"]); // not a move
  assert.deepEqual(why({ "vocab/yard/more.ttl": 't:van skos:altLabel "Minivan"@en .' }), ["minor fleet: adds another name to Van"]);
  assert.deepEqual(changes({ "shapes/x.ttl": "t:van skos:altLabel \"x\" ." }), []); // SHACL rules are judged by file
});

test("what termloom has no field for is major", () => {
  assert.deepEqual(why(swap(VAN, "skos:inScheme", 't:colour "blue" ; skos:inScheme')), ["major fleet: adds t:colour to Van"]);
});
