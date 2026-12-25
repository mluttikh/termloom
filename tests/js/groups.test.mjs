// Groups of terms (groups.js): skos:Collection and skos:OrderedCollection, read once for the checks, the pages and
// the editor. The website's group pages, routing and tidy: tests/test_groups.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { NS } from "../../src/termloom/editor/turtle.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { Graph } from "../../src/termloom/editor/store.js";
import { parse } from "../../src/termloom/editor/turtle.js";
import { groupIndex, groupsOf, groupLoops, describeGroup, membersInOrder, isGroup } from "../../src/termloom/editor/groups.js";
import { entity, pageHtml, entityJson, entityText, readyToTry, termTexts } from "../../src/termloom/editor/page.js";
import { checkProject } from "../../src/termloom/editor/checks.js";
import { SETTINGS as BASE_SETTINGS } from "./fixtures/synthetic.mjs";

const SETTINGS = { ...BASE_SETTINGS, statuses: { ...BASE_SETTINGS.statuses, deprecated: "http://purl.org/adms/status/Deprecated" } };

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

// -- part 2: editing groups --------------------------------------------------------------------------------

import { applyGroup, setMember, replaceMember } from "../../src/termloom/editor/groups.js";
import { deprecatePlan, mergePlan, renamePlan } from "../../src/termloom/editor/bulk.js";
import { serialize } from "../../src/termloom/editor/turtle.js";

const text = (V, changes, path) => changes.find((c) => c.path === path)?.text;

test("a group written anew keeps what the form doesn't show, and changes a name only where it changed", () => {
  const { triples } = parse(`${HEAD}t:g a skos:OrderedCollection ; skos:prefLabel "Flow"@en, "Stroom"@nl ; skos:definition "Steps."@en, "Also steps."@en ;
    skos:editorialNote "Ask the warehouse."@en ; skos:memberList ( t:receiving t:picking ) .\n`);
  const before = { labels: { en: "Flow", nl: "Stroom" }, definitions: { en: "Also steps." } };
  const out = applyGroup(triples, T + "g", { ordered: true, members: [T + "picking", T + "receiving", T + "picking"], labels: { en: "Warehouse flow", nl: "Stroom" }, definitions: { en: "Also steps." } }, before);
  const g = new Graph(out);
  const d = describeGroup(g, { t: "iri", v: T + "g" });
  assert.deepEqual(d.listed, [T + "picking", T + "receiving"], "each member once, in the new order");
  assert.equal(d.lists, 1);
  assert.deepEqual(g.objects({ t: "iri", v: T + "g" }, NS.skos + "prefLabel").map((o) => o.v).sort(), ["Stroom", "Warehouse flow"]);
  assert.deepEqual(g.objects({ t: "iri", v: T + "g" }, NS.skos + "definition").map((o) => o.v).sort(), ["Also steps.", "Steps."]);
  assert.equal(g.objects({ t: "iri", v: T + "g" }, NS.skos + "editorialNote").length, 1);
  assert.ok(!out.some(([s, p]) => s.t === "bnode" && p.v === NS.rdf + "first" && triples.some(([x]) => x.v === s.v)), "the old list is gone");
  // Unordered: skos:member, no list.
  const flat = new Graph(applyGroup(out, T + "g", { ordered: false, members: [T + "picking"] }));
  assert.deepEqual(flat.objects({ t: "iri", v: T + "g" }, NS.skos + "member").map((o) => o.v), [T + "picking"]);
  assert.equal(flat.objects({ t: "iri", v: T + "g" }, NS.skos + "memberList").length, 0);
  assert.ok(flat.has({ t: "iri", v: T + "g" }, NS.rdf + "type", { t: "iri", v: NS.skos + "Collection" }));
  // One member in or out; one in another's place, where it was.
  assert.equal(setMember(out, T + "g", T + "picking", true), null, "already in");
  const added = describeGroup(new Graph(setMember(out, T + "g", T + "packing", true)), { t: "iri", v: T + "g" });
  assert.deepEqual(added.listed, [T + "picking", T + "receiving", T + "packing"]);
  const swapped = describeGroup(new Graph(replaceMember(out, T + "g", T + "picking", [T + "packing"])), { t: "iri", v: T + "g" });
  assert.deepEqual(swapped.listed, [T + "packing", T + "receiving"]);
});

test("the group form: its file, a new group's identifier and name, members that would make a loop", () => {
  const { V } = setup();
  const f = V.groupForm(T + "flow");
  assert.deepEqual(f.members, [T + "receiving", T + "picking", T + "load-carriers"]);
  f.members = [T + "picking", T + "receiving"];
  f.labels.nl = "Magazijnstroom";
  const [c] = V.groupChanges(f);
  assert.equal(c.path, "vocab/m/_groups/flow.ttl");
  assert.match(c.text, /skos:memberList \( t:picking t:receiving \)/);
  assert.match(c.text, /"Magazijnstroom"@nl/);

  const n = V.groupForm(null, "m");
  assert.deepEqual(V.checkGroup(n).map((p) => [p.level, p.field]), [["error", "id"], ["error", "label"], ["warning", "members"]]);
  Object.assign(n, { id: "pallet", labels: { en: "Load carriers" }, members: [T + "pallet"] });
  assert.deepEqual(V.checkGroup(n).map((p) => p.message), ["Something is already called pallet: a group needs an identifier of its own.",
    'There is already a group called "Load carriers" (load-carriers).']);
  Object.assign(n, { id: "kinds", labels: { en: "Kinds" }, members: [T + "pallet", T + "nothing"] });
  assert.deepEqual(V.checkGroup(n).map((p) => p.message), [`${T}nothing isn't a term or a group of this vocabulary.`]);
  assert.equal(V.groupChanges(n)[0].path, "vocab/m/_groups/kinds.ttl");

  const lc = V.groupForm(T + "load-carriers");
  lc.members.push(T + "flow");
  assert.deepEqual(V.checkGroup(lc).map((p) => p.message), ["Warehouse flow holds this group already: a group can't hold itself."]);
  assert.deepEqual(V.groupDeletion(T + "load-carriers"), [{ path: "vocab/m/_groups/load-carriers.ttl", text: null }]);
});

test("a term's Groups field changes the groups' own files: in, out, and an ordered group's last place", () => {
  const { V } = setup();
  const form = V.toForm(T + "pallet", V.files.get("vocab/m/pallet.ttl").triples, "m");
  assert.deepEqual(form.groups, [T + "load-carriers"]);
  const changes = V.membershipChanges(T + "pallet", [T + "flow"], form.groups);
  assert.deepEqual(changes.map((c) => c.path).sort(), ["vocab/m/_groups/flow.ttl", "vocab/m/_groups/load-carriers.ttl"]);
  assert.match(text(V, changes, "vocab/m/_groups/flow.ttl"), /\( t:receiving t:picking t:load-carriers t:pallet \)/);
  assert.doesNotMatch(text(V, changes, "vocab/m/_groups/load-carriers.ttl"), /t:pallet\b/);
  assert.deepEqual(V.membershipChanges(T + "pallet", [T + "load-carriers"], form.groups), [], "nothing changed, nothing written");
  assert.equal(Vocabulary.describe(form, { ...form, groups: [] }), "groups");
});

test("deprecating or merging a term puts its replacement in its place in its groups; without one it stays", () => {
  const { V, O } = setup();
  const dep = deprecatePlan(V, T + "picking", { into: T + "container" });
  assert.deepEqual(dep.groups, [T + "flow"]);
  assert.match(text(V, dep.changes, "vocab/m/_groups/flow.ttl"), /\( t:receiving t:container t:load-carriers \)/);
  assert.ok(!dep.kept.length && !dep.moved.some((m) => m.s.startsWith("_") || !m.s.startsWith("http")), "no list nodes named");
  const alone = deprecatePlan(V, T + "picking", {});
  assert.deepEqual(alone.groups, [T + "flow"]);
  assert.match(text(V, alone.changes, "vocab/m/_groups/flow.ttl") || "( t:receiving t:picking t:load-carriers )", /\( t:receiving t:picking t:load-carriers \)/,
    "the group keeps it; the checks say so");
  assert.deepEqual(alone.kept, []);
  const merged = mergePlan(V, T + "euro-pallet", T + "pallet");
  assert.deepEqual(merged.groups, [T + "load-carriers"]);
  assert.match(text(V, merged.changes, "vocab/m/_groups/load-carriers.ttl"), /skos:member t:container,\s+t:pallet \./, "once, not twice");
  const renamed = renamePlan(V, O, T + "picking", "order-picking");
  assert.match(text(V, renamed.changes, "vocab/m/_groups/flow.ttl"), /t:order-picking/);
});

test("the page beside a form: drawn as saving would make the files, and then nothing has changed", () => {
  const { V, O, ctx } = setup();
  const file = { path: "vocab/m/pallet.ttl", ...V.files.get("vocab/m/pallet.ttl") };
  const form = V.toForm(T + "pallet", file.triples, "m");
  const was = JSON.stringify([...V.files].map(([p, f]) => [p, f.text]).sort());
  const { version } = V;
  const systems = V.codeSystems(), { rules } = V;
  form.labels.en = "Loading pallet";
  form.groups = [T + "flow"];
  const changes = V.saveChanges(form, { file, had: [T + "load-carriers"] });
  assert.deepEqual(changes.map((c) => c.path).sort(), ["vocab/m/_groups/flow.ttl", "vocab/m/_groups/load-carriers.ttl", "vocab/m/pallet.ttl"]);
  assert.equal(changes[0].path, file.path, "its own file first");
  const html = V.asIf(changes, () => pageHtml(entity(V, O, T + "pallet"), ctx));
  assert.match(html, /<h1[^>]*>Loading pallet/);
  assert.match(html, /Member of<\/dt><dd>.*Warehouse flow/);
  assert.doesNotMatch(html, /Load carriers/);
  // The narrower term's page names it by the name typed.
  assert.match(V.asIf(changes, () => pageHtml(entity(V, O, T + "euro-pallet"), ctx)), /Loading pallet/);
  const same = () => {
    assert.equal(JSON.stringify([...V.files].map(([p, f]) => [p, f.text]).sort()), was);
    assert.equal(V.label(T + "pallet"), "Pallet");
    assert.deepEqual(V.groupsHolding(T + "pallet"), [T + "load-carriers"]);
    assert.equal(V.version, version, "what was computed from all files still counts");
    assert.equal(V.codeSystems(), systems);
    assert.equal(V.rules, rules);
  };
  same();
  assert.throws(() => V.asIf(changes, () => { throw new Error("no page"); }), /no page/);
  same();
  V.setFile("vocab/m/crate.ttl", term("crate", "Crate"));
  assert.notEqual(V.version, version);
  assert.ok(V.version > version + 1, "a version that a try had is never given again");
});

test("the page beside a form: a new code system, a new term, a term that moves", () => {
  const SYSTEM = `${T}iso-6346`;
  const { V, O } = setup();
  assert.deepEqual(V.codeSystems(), []);
  const scheme = "vocab/m/_scheme.ttl";
  const declared = `${FILES[scheme]}t:iso-6346 a <http://www.w3.org/2000/01/rdf-schema#Datatype> ; <http://www.w3.org/2000/01/rdf-schema#label> "ISO 6346"@en .\n`;
  assert.deepEqual(V.asIf([{ path: scheme, text: declared }], () => V.codeSystems().map((s) => s.iri)), [SYSTEM]);
  assert.deepEqual(V.codeSystems(), [], "as before the try");
  const form = V.newForm("m", [T + "unit"]);
  form.labels.en = "Pallet collar";
  const changes = V.saveChanges(form, { id: "pallet-collar", file: { path: "", triples: [], prefixes: {} } });
  assert.deepEqual(changes.map((c) => c.path), ["vocab/m/pallet-collar.ttl"]);
  assert.equal(V.asIf(changes, () => entity(V, O, T + "pallet-collar").labels.en), "Pallet collar");
  assert.equal(V.terms.has(T + "pallet-collar"), false);
  // A file that goes and comes back keeps its place: the later of two files that have a term is the one that counts.
  const at = V.order.get("vocab/m/pallet.ttl");
  assert.equal(V.asIf([{ path: "vocab/m/pallet.ttl", text: null }], () => V.terms.has(T + "pallet")), false);
  assert.equal(V.order.get("vocab/m/pallet.ttl"), at);
  assert.equal(V.terms.get(T + "pallet").path, "vocab/m/pallet.ttl");
});

test("the page beside a form: only the texts of the terms it is about are read again, with the same result", () => {
  const note = (text) => ` ; skos:scopeNote "${text}"@en`;
  const files = { ...FILES,
    "vocab/m/pallet.ttl": term("pallet", "Pallet", note("Not a container.")),
    "vocab/m/container.ttl": term("container", "Container", note("Not a pallet.")),
    "vocab/m/picking.ttl": term("picking", "Picking", note("Not receiving. Uses a pallet.")) };
  const plain = ({ out, into }) => [out, into].map((m) => [...m].filter(([, xs]) => xs.length)
    .map(([k, xs]) => [k, xs.map((x) => JSON.stringify(x)).sort()]).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  const { V, O } = setup(files);
  readyToTry(V, O);
  const kept = termTexts(V, O), was = JSON.stringify(plain(kept));
  const tries = [
    [{ path: "vocab/m/pallet.ttl", text: term("pallet", "Pallet", note("Not a euro pallet, unlike picking.")) }], // another text
    [{ path: "vocab/m/pallet.ttl", text: term("pallet", "Pallet") }], // no text any more
    [{ path: "vocab/m/pallet.ttl", text: null }, { path: "vocab/m/receiving.ttl", text: term("receiving", "Receiving", note("Not picking.")) }],
    [{ path: "vocab/m/crate.ttl", text: term("crate", "Crate", note("Not a pallet.")) }], // a new term
  ];
  for (const changes of tries) {
    const quick = V.asIf(changes, () => plain(termTexts(V, O)));
    const all = V.asIf(changes, () => { // from the start, with the names as they were, as the quick way has them
      const mine = V._contrasts;
      V._contrasts = null;
      try { return plain(termTexts(V, O)); } finally { V._contrasts = mine; }
    });
    // `tried` is what makes it quick; without a kept index every text is read.
    assert.deepEqual(quick, all);
    assert.notEqual(JSON.stringify(quick), was);
    assert.equal(termTexts(V, O), kept, "kept after the try");
    assert.equal(JSON.stringify(plain(kept)), was, "and not changed by it");
  }
  // Saved: read again.
  V.setFile("vocab/m/pallet.ttl", term("pallet", "Pallet"));
  assert.notEqual(termTexts(V, O), kept);
});
