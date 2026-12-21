// Groups of terms (groups.js): skos:Collection and skos:OrderedCollection, read once for the checks, the pages and
// the editor. The website's group pages, routing and tidy: tests/test_groups.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { Graph } from "../../src/termloom/editor/store.js";
import { parse } from "../../src/termloom/editor/turtle.js";
import { groupIndex, groupsOf, groupLoops, describeGroup, membersInOrder, isGroup } from "../../src/termloom/editor/groups.js";
import { entity, pageHtml, entityJson, entityText } from "../../src/termloom/editor/page.js";
import { checkProject } from "../../src/termloom/editor/checks.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

const T = SETTINGS.baseIri;
const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix adms: <http://www.w3.org/ns/adms#> . @prefix dcterms: <http://purl.org/dc/terms/> . @prefix t: <${T}> .\n`;
const term = (id, name, rest = "") => `${HEAD}t:${id} a skos:Concept ; skos:inScheme t:m ; skos:prefLabel "${name}"@en ; skos:definition "A ${name}."@en${rest} .\n`;
const FILES = {
  "vocab/m/_scheme.ttl": `${HEAD}t:m a skos:ConceptScheme ; skos:prefLabel "Shipping"@en .\n`,
  "vocab/m/unit.ttl": term("unit", "Shipping unit", " ; skos:topConceptOf t:m"),
  "vocab/m/pallet.ttl": term("pallet", "Pallet", " ; skos:broader t:unit"),
  "vocab/m/container.ttl": term("container", "Container", " ; skos:broader t:unit"),
  "vocab/m/euro-pallet.ttl": term("euro-pallet", "Euro pallet", " ; skos:broader t:pallet"),
  "vocab/m/receiving.ttl": term("receiving", "Receiving", " ; skos:topConceptOf t:m"),
  "vocab/m/picking.ttl": term("picking", "Picking", " ; skos:topConceptOf t:m"),
  "vocab/m/_groups/load-carriers.ttl": `${HEAD}t:load-carriers a skos:Collection ; skos:prefLabel "Load carriers"@en, "Ladingdragers"@nl ;
    skos:definition "What goods are stacked on or packed in."@en ; skos:member t:pallet, t:euro-pallet, t:container .\n`,
  "vocab/m/_groups/flow.ttl": `${HEAD}t:flow a skos:OrderedCollection ; skos:prefLabel "Warehouse flow"@en ;
    skos:definition "The steps, in order."@en ; skos:memberList ( t:receiving t:picking t:load-carriers ) .\n`,
};

function setup(files = FILES) {
  const V = new Vocabulary(SETTINGS, files);
  const O = new Ontology(V);
  const href = (k) => (V.terms.has(k) ? `../c/${V.terms.get(k).id}.html` : V.groups.has(k) ? `../g/${V.groups.get(k).id}.html` : null);
  return { V, O, ctx: { V, O, href, home: null } };
}
const issues = (files) => checkProject({ settings: SETTINGS, files }).issues.filter((i) => i.rule.startsWith("group-"))
  .map((i) => [i.severity, i.rule, i.message]);

test("a group's members: an ordered group's in its order, then any others; who holds a term", () => {
  const g = new Graph(parse(`${HEAD}t:a a skos:OrderedCollection ; skos:memberList ( t:x t:y t:x [ skos:member t:z ] ) ; skos:member t:w, t:y .
t:b skos:member t:x, t:a .\n`).triples);
  const a = describeGroup(g, { t: "iri", v: T + "a" });
  assert.deepEqual(a.listed, [T + "x", T + "y"]);
  assert.deepEqual(a.members, [T + "x", T + "y", T + "w"]);
  assert.deepEqual(a.repeated, [T + "x"]);
  assert.deepEqual(a.extra, [T + "w"]);
  assert.equal(a.unnamed, 1);
  assert.equal(a.ordered, true);
  assert.ok(isGroup(g, { t: "iri", v: T + "b" }), "a subject with members is a group, typed or not");
  const index = groupIndex(g);
  assert.deepEqual([...index.groups.keys()].sort(), [T + "a", T + "b"]);
  assert.equal(index.unnamed.length, 1);
  assert.deepEqual([...groupsOf(g, T + "x")].sort(), [T + "a", T + "b"]);
  assert.deepEqual(membersInOrder(index.groups.get(T + "b"), (xs) => [...xs].sort()), [T + "a", T + "x"]);
  assert.strictEqual(groupIndex(g), index, "kept until the store changes");
});

test("groups that hold themselves, through groups in groups", () => {
  const g = new Graph(parse(`${HEAD}t:a skos:member t:b . t:b skos:member t:c, t:x . t:c skos:member t:a . t:d skos:member t:d .\n`).triples);
  assert.deepEqual(groupLoops(groupIndex(g)), [[T + "a", T + "b", T + "c"], [T + "d"]]);
});

test("the model knows each group: its file, its module, its names, kept file by file", () => {
  const { V } = setup();
  const lc = V.groups.get(T + "load-carriers");
  assert.equal(lc.path, "vocab/m/_groups/load-carriers.ttl");
  assert.equal(lc.module, "m");
  assert.deepEqual(lc.labels, { en: "Load carriers", nl: "Ladingdragers" });
  assert.equal(lc.ordered, false);
  assert.equal(V.groups.get(T + "flow").ordered, true);
  assert.deepEqual(V.groupList().map((x) => x.id), ["load-carriers", "flow"]);
  V.setFile("vocab/m/_groups/load-carriers.ttl", null);
  assert.ok(!V.groups.has(T + "load-carriers"));
  assert.deepEqual(V.groupList("m").map((x) => x.id), ["flow"]);
});

test("a group's page: its members with where they come from, in order or A to Z; the groups it is part of", () => {
  const { V, O, ctx } = setup();
  const d = entity(V, O, T + "load-carriers");
  assert.equal(d.kind, "group");
  assert.deepEqual(d.members, [T + "container", T + "euro-pallet", T + "pallet"]);
  assert.deepEqual(d.memberOf, [T + "flow"]);
  const html = pageHtml(d, ctx);
  assert.match(html, /<p class="kind"><svg[^>]*>.*<\/svg>Group of terms<\/p>/);
  assert.match(html, /3 members, A to Z\./);
  assert.match(html, /<td><a href="..\/c\/euro-pallet.html"[^>]*>Euro pallet<\/a><\/td><td>m<\/td><td><a href="..\/c\/pallet.html"[^>]*>Pallet<\/a><\/td>/);
  assert.match(html, /<span class="label">Part of<\/span> <a href="..\/g\/flow.html" title="The steps, in order.">Warehouse flow<\/a>/);
  assert.doesNotMatch(html, /<h2>Connections<\/h2>/);

  const flow = entity(V, O, T + "flow");
  assert.deepEqual(flow.members, [T + "receiving", T + "picking", T + "load-carriers"]);
  const fh = pageHtml(flow, ctx);
  assert.match(fh, /3 members, in this order\./);
  assert.match(fh, /<th>Step<\/th>.*<td>1<\/td><td><a href="..\/c\/receiving.html"[^>]*>Receiving<\/a><\/td>.*<td>3<\/td><td><a href="..\/g\/load-carriers.html"[^>]*>Load carriers<\/a><\/td><td>m<\/td><td><span class="muted">a group<\/span><\/td>/s);
  assert.match(entityText(flow, ctx), /- Warehouse flow is a group of 3 members, in this order: Receiving, Picking and Load carriers\.\n/);
  const json = entityJson(flow, ctx);
  assert.equal(json.kind, "group");
  assert.equal(json.ordered, true);
  assert.deepEqual(json.members[2], { iri: T + "load-carriers", name: "Load carriers", kind: "group", module: "m" });
});

test("a term's page links to its groups, ordered ones too", () => {
  const { V, O, ctx } = setup();
  const d = entity(V, O, T + "receiving");
  assert.deepEqual(d.memberOf, [T + "flow"]);
  assert.match(pageHtml(d, ctx), /<dt>Member of<\/dt><dd><span class="chip chip-link"><a href="..\/g\/flow.html" title="The steps, in order.">Warehouse flow<\/a><\/span><\/dd>/);
  assert.deepEqual(entity(V, O, T + "unit").usedBy, [], "membership isn't said twice, as Mentioned by");
});

test("the checks: members that don't exist, retired members, groups in the hierarchy, loops and orders", () => {
  assert.deepEqual(issues(FILES), []);
  const files = {
    ...FILES,
    "vocab/m/old.ttl": term("old", "Old pallet", ' ; skos:topConceptOf t:m ; adms:status <http://purl.org/adms/status/Deprecated> ; dcterms:isReplacedBy t:pallet'),
    "vocab/m/_groups/load-carriers.ttl": `${HEAD}t:load-carriers a skos:Collection ; skos:prefLabel "Load carriers"@en ; skos:member t:pallet, t:ghost, t:old, t:flow .\n`,
    "vocab/m/_groups/flow.ttl": `${HEAD}t:flow a skos:OrderedCollection ; skos:prefLabel "Warehouse flow"@en ; skos:definition "Steps."@en ;
      skos:broader t:unit ; skos:memberList ( t:receiving t:picking t:receiving t:load-carriers ) ; skos:member t:container .\n`,
    "vocab/m/_groups/empty.ttl": `${HEAD}t:empty a skos:Collection ; skos:definition "Nothing yet."@en .\n`,
    "vocab/m/_groups/both.ttl": `${HEAD}t:both a skos:Collection, skos:Concept ; skos:inScheme t:m ; skos:topConceptOf t:m ; skos:prefLabel "Both"@en ; skos:definition "Both."@en ; skos:member t:pallet .\n`,
    "vocab/m/_groups/inner.ttl": `${HEAD}t:holder a skos:Collection ; skos:prefLabel "Holder"@en ; skos:definition "Holds."@en ; skos:member [ a skos:Collection ; skos:prefLabel "Inside"@en ; skos:member t:pallet ] .\n`,
  };
  assert.deepEqual(issues(files), [
    ["error", "group-is-term", "Both (t:both): is a group and also a term. SKOS keeps them apart: a group can't be a term or a module. Give the group an identifier of its own."],
    ["error", "group-cycle", "Warehouse flow (t:flow): holds itself, through groups in groups: Warehouse flow → Load carriers → Warehouse flow. Take one of these groups out of the other."],
    ["error", "group-in-hierarchy", "Warehouse flow (t:flow): is a group, so it can't have broader, narrower or related terms, or be a top term: SKOS keeps groups beside the hierarchy. Put the links on its members instead."],
    ["error", "group-member-missing", "Load carriers (t:load-carriers): has a member that doesn't exist: t:ghost. Remove it, or correct the identifier."],
    ["warning", "group-empty", "empty (t:empty): has no members. Add the terms it groups, or remove the group."],
    ["warning", "group-no-name", "empty (t:empty): has no name in en. Give it one, so its page and the term pages that list it can say what it is."],
    ["warning", "group-list-mismatch", "Warehouse flow (t:flow): is an ordered group, but Container is a member that isn't in its order, and Receiving is in its order twice. List every member once, in order."],
    ["warning", "group-member-retired", "Load carriers (t:load-carriers): has Old pallet as a member, which is no longer to be used. Put Pallet in its place."],
    ["info", "group-no-address", "Holder (t:holder): holds a group without an identifier (\"Inside\"). It has no page and can't be linked to; give it an identifier of its own."],
    ["info", "group-no-definition", "Load carriers (t:load-carriers): has no definition. Say what its members have in common, or what the group is for."],
  ]);
});

test("a term whose broader 'term' is a group: said once, by group-in-hierarchy", () => {
  const files = { ...FILES, "vocab/m/crate.ttl": term("crate", "Crate", " ; skos:broader t:load-carriers") };
  const all = checkProject({ settings: SETTINGS, files }).issues.map((i) => i.rule);
  assert.ok(all.includes("group-in-hierarchy"));
  assert.ok(!all.includes("unknown-broader"));
});
