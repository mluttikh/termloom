import { test } from "node:test";
import assert from "node:assert/strict";
import { proposalChanges, leaveOut, overlaps, threads, aboutComment, reviewBody } from "../../src/termloom/editor/reviewroom.js";
import { wordDiff, proposalSummary, changesKey } from "../../src/termloom/editor/reviewroom.js";
import { parse } from "../../src/termloom/editor/turtle.js";

const P = "@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n@prefix owl: <http://www.w3.org/2002/07/owl#> .\n@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n@prefix t: <https://e.org/> .\n\n";
const PREFIXES = { skos: "http://www.w3.org/2004/02/skos/core#", owl: "http://www.w3.org/2002/07/owl#", rdfs: "http://www.w3.org/2000/01/rdf-schema#", t: "https://e.org/" };
const before = {
  "vocab/pallet.ttl": P + 't:pallet a skos:Concept ;\n  skos:prefLabel "Pallet"@en ;\n  skos:definition "A flat structure."@en ;\n  skos:altLabel "skid"@en ;\n  skos:broader t:unit .\n',
  "vocab/crate.ttl": P + 't:crate a skos:Concept ;\n  skos:prefLabel "Crate"@en .\n',
  "onto/c.ttl": P + "t:C a owl:Class ;\n  rdfs:subClassOf [ a owl:Restriction ; owl:onProperty t:p ; owl:someValuesFrom t:D ] .\n",
};
const after = {
  "vocab/pallet.ttl": P + 't:pallet a skos:Concept ;\n  skos:prefLabel "Pallet"@en ;\n  skos:definition "A flat transport structure."@en ;\n  skos:altLabel "dolly"@en ;\n  skos:broader t:carrier .\n',
  "vocab/crate.ttl": null,
  "vocab/box.ttl": P + 't:box a skos:Concept ;\n  skos:prefLabel "Box"@en .\n',
  // the same rule, written another way: no change
  "onto/c.ttl": P + "t:C a owl:Class ;\n  rdfs:subClassOf [ owl:someValuesFrom t:D ; owl:onProperty t:p ; a owl:Restriction ] .\n",
};
const names = { "https://e.org/unit": "Shipping unit", "https://e.org/carrier": "Load carrier", "https://e.org/pallet": "Pallet" };
const name = (v) => names[v] || v.split("/").pop();

test("Review room: a proposal's changes, entity by entity", () => {
  const es = proposalChanges(before, after, { name });
  assert.deepEqual(es.map((e) => [e.name, e.kind, e.paths]), [
    ["Box", "added", ["vocab/box.ttl"]], ["Crate", "removed", ["vocab/crate.ttl"]], ["Pallet", "changed", ["vocab/pallet.ttl"]]]);
  assert.deepEqual(es[2].changes.map((c) => c.text), [
    'Definition (en): "A flat structure." → "A flat transport structure."',
    "Broader term: Load carrier", 'Other name (en): "dolly"',
    "Broader term: Shipping unit", 'Other name (en): "skid"',
  ]);
  assert.deepEqual(es[2].changes.map((c) => c.op), ["change", "add", "add", "remove", "remove"]);
  assert.deepEqual(es[0].changes.map((c) => c.text), ['Added, with Name (en): "Box"']);
});

test("Review room: leaving changes out puts the file back as it was for them", () => {
  const es = proposalChanges(before, after, { name });
  const pallet = es[2].changes;
  const out = leaveOut(before, after, [pallet[0], pallet[2], pallet[4]], { prefixes: PREFIXES, languages: ["en"] });
  const t = out["vocab/pallet.ttl"];
  assert.match(t, /"A flat structure\."@en/);
  assert.match(t, /"skid"@en/);
  assert.doesNotMatch(t, /dolly|transport/);
  assert.match(t, /skos:broader t:carrier/); // accepted
  assert.equal(parse(t).triples.length, 5);
  // a removed entity comes back in its file; an added one goes (its file with it)
  const back = leaveOut(before, after, [...es[0].changes, ...es[1].changes], { prefixes: PREFIXES, languages: ["en"] });
  assert.equal(back["vocab/box.ttl"], null);
  assert.match(back["vocab/crate.ttl"], /t:crate\s+a skos:Concept/);
  // with all left out, the proposal changes nothing
  const none = leaveOut(before, after, es.flatMap((e) => e.changes), { prefixes: PREFIXES, languages: ["en"] });
  assert.deepEqual(proposalChanges(before, { ...after, ...none }, { name }), []);
});

test("Review room: other proposals on the same entities; comments per entity; the review's text", () => {
  const es = proposalChanges(before, after, { name });
  const o = overlaps(es, [{ number: 4, title: "Rename pallet", files: ["vocab/pallet.ttl"] }, { number: 5, title: "x", files: ["vocab/other.ttl"] }]);
  assert.deepEqual([...o].map(([s, ps]) => [s, ps.map((p) => p.number)]), [["https://e.org/pallet", [4]]]);
  const { about, general } = threads([{ body: aboutComment("https://e.org/pallet", "Pallet", "Why dolly?") }, { body: "Looks fine." }]);
  assert.equal(about.get("https://e.org/pallet")[0].text, "Why dolly?");
  assert.equal(general[0].text, "Looks fine.");
  const pallet = es[2].changes;
  assert.equal(reviewBody(es, new Set([pallet[2].id]), { [pallet[2].id]: "not a synonym" }),
    "Reviewed in termloom's Review room: 6 changes accepted, 1 change left out.\n\nPlease leave out:\n\n- **Pallet**: Other name (en): \"dolly\" (not a synonym)");
});

test("Review room: a usage rule is named so and says it changes what AI assistants are told", () => {
  const C = "@prefix cmns-av: <https://www.omg.org/spec/Commons/AnnotationVocabulary/> .\n";
  const was = { "vocab/pallet.ttl": C + P + 't:pallet a skos:Concept ;\n  skos:prefLabel "Pallet"@en ;\n  skos:example "A Euro pallet."@en .\n' };
  const is = { "vocab/pallet.ttl": C + P + 't:pallet a skos:Concept ;\n  skos:prefLabel "Pallet"@en ;\n  skos:example "A Euro pallet."@en ;\n  cmns-av:usageNote "Tel pallets, geen dozen."@nl ;\n  skos:altLabel "skid"@en .\n' };
  const [e] = proposalChanges(was, is, { name });
  assert.deepEqual(e.changes.map((c) => [c.text, !!c.told]), [
    ['Other name (en): "skid"', false], ['Usage rule (nl): "Tel pallets, geen dozen."', true]]);
});

test("a text change is marked by word: what was struck out and what was put in", () => {
  const d = wordDiff("A flat structure for goods.", "A flat wooden structure for heavy goods.");
  assert.deepEqual(d, [{ op: "same", text: "A flat " }, { op: "ins", text: "wooden " }, { op: "same", text: "structure for " },
    { op: "ins", text: "heavy " }, { op: "same", text: "goods." }]);
  assert.deepEqual(wordDiff("", "New."), [{ op: "ins", text: "New." }]);
  assert.equal(wordDiff("x ".repeat(500), "y").length, 2);
});

test("In short says what a proposal adds, changes and removes, from its changes", () => {
  const e = (name, kind, fields = []) => ({ name, kind, changes: fields.map((f, i) => ({ id: String(i), op: "change", field: f, text: f })) });
  assert.equal(proposalSummary([e("Reefer", "added"), e("Pallet", "changed", ["Definition", "Other names", "Definition"]), e("Skid", "removed")]),
    "It adds Reefer, changes the definition and other names of Pallet and removes Skid.");
  assert.equal(proposalSummary([]), "");
  assert.equal(proposalSummary([e("Pallet", "changed", ["A", "B", "C", "D", "E"])]), "It changes the a, b and c and 2 more of Pallet.");
});

test("Viewed holds until the entity's changes change", () => {
  const e = { changes: [{ id: "1", text: "Definition: a → b" }] };
  assert.equal(changesKey(e), changesKey({ changes: [{ id: "1", text: "Definition: a → b" }] }));
  assert.notEqual(changesKey(e), changesKey({ changes: [{ id: "1", text: "Definition: a → c" }] }));
});
