import { test } from "node:test";
import assert from "node:assert/strict";
import { proposalChanges, unreadable, leaveOut, overlaps, threads, aboutComment, reviewBody } from "../../src/termloom/editor/reviewroom.js";
import { wordDiff, proposalSummary, changesKey, outsideVersions } from "../../src/termloom/editor/reviewroom.js";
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
const settings = { baseIri: "https://e.org/", ontologyNs: "https://e.org/", individualsNs: "https://e.org/i/", defaultLanguage: "en", languages: ["en", "nl"], prefixes: PREFIXES,
  shapes: { dirs: ["shapes"] }, statuses: { draft: "http://purl.org/adms/status/UnderDevelopment", approved: "http://purl.org/adms/status/Completed" },
  modules: [{ id: "stock", title: "Stock", path: "vocab" }, { id: "model", title: "Model", path: "onto" }] };
const files = new Map([["vocab/names.ttl", parse(P + 't:unit a skos:Concept ; skos:prefLabel "Shipping unit"@en . t:carrier a skos:Concept ; skos:prefLabel "Load carrier"@en .')]]);
const changesOf = (b, a, more = {}) => proposalChanges(b, a, { files, settings, ...more });
const write = { prefixes: PREFIXES, languages: ["en"] };

test("Review room: a proposal's changes, entity by entity", () => {
  const es = changesOf(before, after);
  assert.deepEqual(es.map((e) => [e.name, e.kind, e.paths]), [
    ["Box", "added", ["vocab/box.ttl"]], ["Crate", "removed", ["vocab/crate.ttl"]], ["Pallet", "changed", ["vocab/pallet.ttl"]]]);
  assert.deepEqual(es[2].changes.map((c) => c.text), [
    "Broader term: Shipping unit → Load carrier", 'Definition (en): "A flat structure." → "A flat transport structure."',
    'Other name (en): "dolly"', 'Other name (en): "skid"',
  ]);
  assert.deepEqual(es[2].changes.map((c) => c.op), ["change", "change", "add", "remove"]);
  assert.deepEqual(es[2].changes.map((c) => [c.level, c.reasons.map((r) => r.text)]), [["major", ["moves Pallet (its broader terms)"]], ["major", ["changes the definition of Pallet"]],
    ["minor", ["adds another name to Pallet"]], ["minor", ["removes another name of Pallet"]]]); // as the pull request says, one by one
  assert.deepEqual([es[0].changes[0].text, es[0].changes[0].details, es[0].changes[0].level], ["Adds this term", ['Name (en): "Box"', "Type: skos:Concept"], "minor"]);
  assert.equal(es[1].changes[0].level, "major");
});

test("Review room: leaving changes out puts the file back as it was for them", () => {
  const es = changesOf(before, after);
  const pallet = es[2].changes;
  const out = leaveOut(before, after, [pallet[1], pallet[2], pallet[3]], { prefixes: PREFIXES, languages: ["en"] });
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
  assert.deepEqual(changesOf(before, { ...after, ...none }), []);
});

test("Review room: other proposals on the same entities; comments per entity; the review's text", () => {
  const es = changesOf(before, after);
  const o = overlaps(es, [{ number: 4, title: "Rename pallet", files: ["vocab/pallet.ttl"] }, { number: 5, title: "x", files: ["vocab/other.ttl"] }]);
  assert.deepEqual([...o].map(([s, ps]) => [s, ps.map((p) => p.number)]), [["https://e.org/pallet", [4]]]);
  const { about, general } = threads([{ body: aboutComment("https://e.org/pallet", "Pallet", "Why dolly?") }, { body: "Looks fine." }]);
  assert.equal(about.get("https://e.org/pallet")[0].text, "Why dolly?");
  assert.equal(general[0].text, "Looks fine.");
  const pallet = es[2].changes;
  assert.equal(reviewBody(es, new Set([pallet[2].id]), { [pallet[2].id]: "not a synonym" }),
    "Reviewed in termloom's Review room: 5 changes accepted, 1 change left out.\n\nPlease leave out:\n\n- **Pallet**: Other name (en): \"dolly\" (not a synonym)");
});

test("Review room: a usage rule is named so and says it changes what AI assistants are told", () => {
  const C = "@prefix cmns-av: <https://www.omg.org/spec/Commons/AnnotationVocabulary/> .\n";
  const was = { "vocab/pallet.ttl": C + P + 't:pallet a skos:Concept ;\n  skos:prefLabel "Pallet"@en ;\n  skos:example "A Euro pallet."@en .\n' };
  const is = { "vocab/pallet.ttl": C + P + 't:pallet a skos:Concept ;\n  skos:prefLabel "Pallet"@en ;\n  skos:example "A Euro pallet."@en ;\n  cmns-av:usageNote "Tel pallets, geen dozen."@nl ;\n  skos:altLabel "skid"@en .\n' };
  const [e] = changesOf(was, is);
  assert.deepEqual(e.changes.map((c) => [c.text, !!c.told]), [
    ['Other name (en): "skid"', false], ['Usage rule (nl): "Tel pallets, geen dozen."', true]]);
});

const RULE = "[ a owl:Restriction ; owl:onProperty t:p ; owl:maxCardinality 1 ]";
const C = P + 't:C a owl:Class ;\n  rdfs:label "Crate"@en';

test("Review room: a rule left out is out of the file, and a removed one comes back", () => {
  const [plain, ruled] = [{ "onto/c.ttl": `${C} .\n` }, { "onto/c.ttl": `${C} ;\n  rdfs:subClassOf ${RULE} .\n` }];
  const [e] = changesOf(plain, ruled);
  assert.deepEqual(e.changes.map((c) => [c.text, c.level]), [["Rule: p: at most 1", "major"]]);
  assert.doesNotMatch(leaveOut(plain, ruled, e.changes, write)["onto/c.ttl"], /Restriction|onProperty/);
  const [back] = changesOf(ruled, plain);
  assert.match(leaveOut(ruled, plain, back.changes, write)["onto/c.ttl"], /owl:maxCardinality 1/);
  // one of two rules
  const two = { "onto/c.ttl": `${C} ;\n  rdfs:subClassOf ${RULE}, ${RULE.replace("t:p", "t:q")} .\n` };
  const [both] = changesOf(plain, two);
  const left = leaveOut(plain, two, [both.changes.find((c) => c.text.includes("p: at most"))], write)["onto/c.ttl"];
  assert.match(left, /t:q/);
  assert.doesNotMatch(left, /t:p\b/);
  // the text "1" becomes the number 1: one change, and leaving it out puts the text back
  const has = (v) => ({ "onto/c.ttl": `${C} ;\n  rdfs:subClassOf [ a owl:Restriction ; owl:onProperty t:p ; owl:hasValue ${v} ] .\n` });
  const [read] = changesOf(has('"1"'), has("1"));
  assert.deepEqual(read.changes.map((c) => c.text), ["Rule: p: 1 (text) → p: 1 (integer)"]);
  assert.match(leaveOut(has('"1"'), has("1"), read.changes, write)["onto/c.ttl"], /owl:hasValue "1"/);
});

test("Review room: a rule about no single class is shown, and can be left out", () => {
  const rule = P + "[] a owl:AllDisjointClasses ; owl:members ( t:unit t:carrier ) .\n";
  const [e] = changesOf({ "vocab/_o.ttl": null }, { "vocab/_o.ttl": rule });
  assert.deepEqual([e.subject, e.name, e.kind, e.changes.map((c) => [c.text, c.level])], ["", "Shipping unit and Load carrier never overlap", "added", [["Adds this rule", "major"]]]);
  assert.match(e.id, /^rule:\w+$/);
  assert.deepEqual(leaveOut({ "vocab/_o.ttl": null }, { "vocab/_o.ttl": rule }, e.changes, write), { "vocab/_o.ttl": null });
  assert.equal(proposalSummary([e]), "It adds the rule that Shipping unit and Load carrier never overlap.");
  const [gone] = changesOf({ "vocab/_o.ttl": rule }, { "vocab/_o.ttl": null });
  assert.match(leaveOut({ "vocab/_o.ttl": rule }, { "vocab/_o.ttl": null }, gone.changes, write)["vocab/_o.ttl"], /AllDisjointClasses/);
  assert.equal(threads([{ body: aboutComment(e.id, e.name, "Why?") }]).about.get(e.id)[0].text, "Why?");
});

test("Review room: what other files say counts, statuses have their names, and an ordered group is one change", () => {
  const more = { "vocab/more.ttl": P + 't:unit skos:altLabel "SU"@en .\n' };
  const [unit] = changesOf({ "vocab/more.ttl": null }, more);
  assert.deepEqual([unit.name, unit.kind, unit.changes[0].text], ["Shipping unit", "changed", 'Other name (en): "SU"']); // it was "added"
  // two statements with one value: each is its own change
  const top = (more) => ({ "vocab/x.ttl": `${P}t:x a skos:Concept${more} .\n` }), both = top(" ; skos:inScheme t:unit ; skos:topConceptOf t:unit");
  assert.deepEqual(changesOf(both, { ...top(""), ...leaveOut(both, top(""), changesOf(both, top(""))[0].changes, write) }), []);
  const st = (s) => ({ "vocab/x.ttl": `@prefix adms: <http://www.w3.org/ns/adms#> .\n@prefix st: <http://purl.org/adms/status/> .\n${P}t:x a skos:Concept ; adms:status st:${s} .\n` });
  assert.deepEqual(changesOf(st("UnderDevelopment"), st("Completed"))[0].changes.map((c) => [c.text, c.level]), [["Status: draft → approved", "major"]]);
  const group = (list) => ({ "vocab/g.ttl": `${P}t:g a skos:OrderedCollection ; skos:prefLabel "Flow"@en ; skos:memberList ( ${list} ) .\n` });
  const [was, is] = [group("t:unit t:carrier"), group("t:carrier")], [g] = changesOf(was, is);
  assert.deepEqual(g.changes.map((c) => [c.text, c.level]), [["Members, in order: Shipping unit, Load carrier → Load carrier", "major"]]);
  assert.deepEqual(changesOf(was, { ...is, ...leaveOut(was, is, g.changes, write) }), []);
});

test("Review room: SHACL rules are major, a move says so, and a file that can't be read is named", () => {
  const [s] = changesOf({ "shapes/s.ttl": null }, { "shapes/s.ttl": P + 't:S rdfs:label "A shape"@en .\n' });
  assert.deepEqual([s.name, s.changes[0].level, s.changes[0].reasons[0].text], ["A shape", "major", "changes the SHACL rules (shapes/s.ttl)"]);
  const text = before["vocab/crate.ttl"];
  const [moved] = changesOf({ "vocab/crate.ttl": text, "onto/crate.ttl": null }, { "vocab/crate.ttl": null, "onto/crate.ttl": text });
  assert.deepEqual(moved.changes.map((c) => [c.text, c.level, c.fixed]), [["Moved from vocab/crate.ttl to onto/crate.ttl", "major", true]]);
  const bad = { "vocab/crate.ttl": "t:crate a" };
  assert.deepEqual(unreadable({ "vocab/crate.ttl": text }, bad), ["vocab/crate.ttl"]);
  assert.deepEqual(changesOf({ "vocab/crate.ttl": text }, bad), []); // it said "removed"
});

test("a text change is marked by word: what was struck out and what was put in", () => {
  const d = wordDiff("A flat structure for goods.", "A flat wooden structure for heavy goods.");
  assert.deepEqual(d, [{ op: "same", text: "A flat " }, { op: "ins", text: "wooden " }, { op: "same", text: "structure for " },
    { op: "ins", text: "heavy " }, { op: "same", text: "goods." }]);
  assert.deepEqual(wordDiff("", "New."), [{ op: "ins", text: "New." }]);
  assert.equal(wordDiff("x ".repeat(500), "y").length, 2);
});

test("In short says what a proposal adds, changes and removes, from its changes", () => {
  const e = (name, kind, fields = []) => ({ name, kind, changes: fields.map((f, i) => ({ id: String(i), op: "change", name: f, text: f })) });
  assert.equal(proposalSummary([e("Reefer", "added"), e("Pallet", "changed", ["definition", "other names", "definition"]), e("Skid", "removed")]),
    "It adds Reefer, changes the definition and other names of Pallet and removes Skid.");
  assert.equal(proposalSummary([{ ...e("Pallet", "changed", ["rules"]), entity: "class" }, { ...e("Pallet", "changed", ["status"]), entity: "term" }]),
    "It changes the rules of Pallet (class) and status of Pallet (term).");
  assert.equal(proposalSummary([]), "");
  assert.equal(proposalSummary([e("Pallet", "changed", ["a", "b", "c", "d", "e"])]), "It changes the a, b and c and 2 more of Pallet.");
});

test("Viewed holds until the entity's changes change", () => {
  const e = { changes: [{ id: "1", text: "Definition: a → b" }] };
  assert.equal(changesKey(e), changesKey({ changes: [{ id: "1", text: "Definition: a → b" }] }));
  assert.notEqual(changesKey(e), changesKey({ changes: [{ id: "1", text: "Definition: a → c" }] }));
});

test("Review room: another version of an outside ontology is one change, with what it means here", () => {
  const X = P + "@prefix p: <https://partner.example/> .\n";
  const one = X + 'p:Lorry a owl:Class ; rdfs:label "Lorry"@en . p:Ship a owl:Class ; rdfs:label "Ship"@en ; skos:definition "It floats."@en . p:Bus a owl:Class ; rdfs:label "Bus"@en .\n';
  const two = X + 'p:Ship a owl:Class ; rdfs:label "Vessel"@en ; skos:definition "It sails."@en . p:Tram a owl:Class ; rdfs:label "Tram"@en .\np:Lorry rdfs:label "Lorry"@en .\n';
  const mine = new Map([["onto/T.ttl", parse(X + 't:T a owl:Class ; rdfs:label "Tipper"@en ; rdfs:subClassOf p:Lorry . t:F a owl:Class ; rdfs:label "Ferry"@en ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty t:p ; owl:someValuesFrom p:Ship ] .')]]);
  const s = { ...settings, prefixes: { ...PREFIXES, p: "https://partner.example/" }, external: [{ prefix: "p", namespace: "https://partner.example/", title: "Partner" }] };
  const path = "external/p.ttl", other = { "external/q.ttl": X };
  const [e, ...more] = proposalChanges({ [path]: one, ...before }, { [path]: two, ...after }, { files: mine, settings: s, outside: { [path]: one, ...other } });
  assert.deepEqual([e.name, e.entity, e.kind, e.changes.length, more.length], ["Partner", "outside ontology", "changed", 1, 3]);
  const c = e.changes[0];
  assert.equal(c.text, "Another version of its copy: 1 new, 2 gone. 2 things that are used here are different");
  assert.deepEqual(c.touched.map((t) => [t.name, t.level, t.usedBy, t.texts]), [["Lorry", "gone", ["Tipper"], null], ["Ship", "other", ["Ferry"], ["It floats.", "It sails."]]]);
  assert.equal(proposalSummary([e]), "It changes the version of Partner.");
  assert.match(reviewBody([e], new Set([c.id]), { [c.id]: "too early" }), /\*\*Partner\*\*: Another version of its copy.*\(too early\)/);
  assert.deepEqual(leaveOut({ [path]: one }, { [path]: two }, [c]), {}); // the author does: ontology.yaml goes with it
  assert.deepEqual(outsideVersions({ [path]: one, ...other }, { [path]: one }, { [path]: null, "vocab/x.ttl": "" }).map(Object.keys), [[path, "external/q.ttl"], ["external/q.ttl"]]);
  const kinds = [[null, two], [one, null], [one, one + "# a remark\n"]].map(([a, b]) => proposalChanges({ [path]: a }, { [path]: b }, { files: mine, settings: s, outside: other })[0]);
  assert.deepEqual(kinds.map((x) => [x.kind, x.changes[0].text]), [["added", "Uses this outside ontology, read-only"], ["removed", "Stops using this outside ontology"],
    ["changed", "Another version of its copy: nothing new, gone or retired. Nothing that is used here is different"]]);
});
