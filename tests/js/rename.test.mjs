// Changing an identifier (bulk.js renamePlan, rename.js for `termloom rename`): the entity moves to its new
// IRI and file, references follow, and the old IRI stays as a tombstone. The command line, its other files
// and the digest: tests/test_rename.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { mergePlan, renamePlan } from "../../src/termloom/editor/bulk.js";
import { renameFiles } from "../../src/termloom/editor/rename.js";

const BASE = "https://example.org/t/";
const ONT = BASE + "ontology/";
const settings = {
  baseIri: BASE, languages: ["en", "nl"], defaultLanguage: "en", ontologyNs: ONT, individualsNs: BASE + "id/",
  prefixes: { t: BASE, to: ONT, skos: "http://www.w3.org/2004/02/skos/core#", adms: "http://www.w3.org/ns/adms#", owl: "http://www.w3.org/2002/07/owl#",
    dcterms: "http://purl.org/dc/terms/", xsd: "http://www.w3.org/2001/XMLSchema#", rdfs: "http://www.w3.org/2000/01/rdf-schema#", sh: "http://www.w3.org/ns/shacl#" },
  statuses: { draft: "http://purl.org/adms/status/UnderDevelopment", approved: "http://purl.org/adms/status/Completed", deprecated: "http://purl.org/adms/status/Deprecated", withdrawn: "http://purl.org/adms/status/Withdrawn" },
  modules: [{ id: "fleet", path: "vocab/fleet" }],
  shapes: { dirs: ["shapes"], ns: BASE + "shapes/" },
};
const P = "@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n@prefix owl: <http://www.w3.org/2002/07/owl#> .\n"
  + "@prefix dcterms: <http://purl.org/dc/terms/> .\n@prefix sh: <http://www.w3.org/ns/shacl#> .\n@prefix t: <https://example.org/t/> .\n@prefix to: <https://example.org/t/ontology/> .\n\n";
const term = (id, label, extra = "") => P + `t:${id}\n    a skos:Concept ;\n    skos:prefLabel "${label}"@en${extra} ;\n    skos:inScheme t:fleet .\n`;
const files = () => ({
  "vocab/fleet/_scheme.ttl": P + "t:fleet a skos:ConceptScheme ;\n    skos:prefLabel \"Fleet\"@en .\n",
  "vocab/fleet/vehicle.ttl": term("vehicle", "Vehicle", ' ;\n    skos:topConceptOf t:fleet'),
  "vocab/fleet/lorry.ttl": term("lorry", "Lorry", ' ;\n    skos:prefLabel "Vrachtwagen"@nl ;\n    skos:definition "A large vehicle for goods."@en ;\n    skos:altLabel "HGV"@en ;\n    skos:broader t:vehicle'),
  "vocab/fleet/tipper.ttl": term("tipper", "Tipper", ' ;\n    skos:broader t:lorry ;\n    skos:related t:vehicle'),
  "vocab/fleet/old-lorry.ttl": term("old-lorry", "Old lorry", ' ;\n    owl:deprecated true ;\n    dcterms:isReplacedBy t:lorry'),
  "vocab/fleet/_ontology/Lorry.ttl": P + "to:Lorry a owl:Class ;\n    rdfs:label \"Lorry\"@en ;\n    skos:definition \"A lorry.\"@en ;\n    rdfs:subClassOf to:Vehicle ;\n    dcterms:subject t:lorry ;\n    rdfs:isDefinedBy t:fleet .\n",
  "vocab/fleet/_ontology/Vehicle.ttl": P + "to:Vehicle a owl:Class ;\n    rdfs:label \"Vehicle\"@en ;\n    rdfs:isDefinedBy t:fleet .\n",
  "vocab/fleet/_ontology/axle.ttl": P + "to:axle a owl:ObjectProperty ;\n    rdfs:label \"axle\"@en ;\n    rdfs:domain to:Lorry ;\n    rdfs:isDefinedBy t:fleet .\n",
  "shapes/Lorry.ttl": P + "<https://example.org/t/shapes/Lorry> a sh:NodeShape ;\n    sh:targetClass to:Lorry .\n",
});
const apply = (V, changes) => { for (const c of changes) V.setFile(c.path, c.text); };

test("renaming a term: it moves, references follow, the old IRI stays as a tombstone out of the tree", () => {
  const V = new Vocabulary(settings, files());
  const O = new Ontology(V);
  const plan = renamePlan(V, O, BASE + "lorry", "truck", { today: "2026-12-08" });
  assert.deepEqual(plan.problems, []);
  assert.equal(plan.to, BASE + "truck");
  assert.equal(plan.path, "vocab/fleet/truck.ttl");
  assert.equal(plan.home, "vocab/fleet/lorry.ttl");
  assert.deepEqual(plan.changes.map((c) => c.path).sort(), ["vocab/fleet/_ontology/Lorry.ttl", "vocab/fleet/lorry.ttl", "vocab/fleet/old-lorry.ttl",
    "vocab/fleet/tipper.ttl", "vocab/fleet/truck.ttl"]);
  assert.deepEqual(plan.moved.sort(), [BASE + "old-lorry", ONT + "Lorry", BASE + "tipper"]);
  apply(V, plan.changes);
  const truck = V.terms.get(BASE + "truck");
  assert.deepEqual([truck.labels, truck.synonyms, truck.broader], [{ en: "Lorry", nl: "Vrachtwagen" }, ["HGV"], [BASE + "vehicle"]]);
  assert.deepEqual(V.terms.get(BASE + "tipper").broader, [BASE + "truck"]);
  assert.match(V.files.get("vocab/fleet/old-lorry.ttl").text, /dcterms:isReplacedBy t:truck/); // an earlier rename follows
  assert.match(V.files.get("vocab/fleet/_ontology/Lorry.ttl").text, /dcterms:subject t:truck/);
  const stub = V.files.get("vocab/fleet/lorry.ttl").text;
  assert.equal(stub, "@prefix adms: <http://www.w3.org/ns/adms#> .\n@prefix dcterms: <http://purl.org/dc/terms/> .\n@prefix owl: <http://www.w3.org/2002/07/owl#> .\n"
    + "@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n@prefix t: <https://example.org/t/> .\n\nt:lorry\n    a skos:Concept ;\n"
    + "    skos:prefLabel \"Lorry\"@en,\n        \"Vrachtwagen\"@nl ;\n    skos:definition \"A large vehicle for goods.\"@en ;\n    skos:inScheme t:fleet ;\n"
    + "    adms:status <http://purl.org/adms/status/Deprecated> ;\n    owl:deprecated true ;\n    dcterms:isReplacedBy t:truck ;\n"
    + "    skos:historyNote \"Renamed on 2026-12-08: the identifier is now truck.\"@en .\n");
  const lorry = V.terms.get(BASE + "lorry");
  assert.ok(V.isTombstone(lorry));
  assert.deepEqual(V.roots("fleet"), [BASE + "vehicle"]);
  // The new term's form doesn't see the tombstone's name as a clash.
  const form = V.toForm(BASE + "truck", V.files.get("vocab/fleet/truck.ttl").triples, "fleet");
  assert.deepEqual(V.check(form, "truck").filter((p) => p.field === "label"), []);
  // A tombstone keeps its identifier.
  assert.deepEqual(renamePlan(V, new Ontology(V), BASE + "lorry", "lorry2").problems, ["This term is deprecated: it keeps its identifier."]);
});

test("renaming a class: what uses it follows, also SHACL rules; the tombstone is in no class tree", () => {
  const V = new Vocabulary(settings, files());
  const O = new Ontology(V);
  const plan = renamePlan(V, O, ONT + "Lorry", "Truck", { today: "2026-12-08" });
  assert.deepEqual(plan.problems, []);
  assert.deepEqual(plan.changes.map((c) => c.path).sort(), ["shapes/Lorry.ttl", "vocab/fleet/_ontology/Lorry.ttl", "vocab/fleet/_ontology/Truck.ttl", "vocab/fleet/_ontology/axle.ttl"]);
  apply(V, plan.changes);
  const O2 = new Ontology(V);
  assert.match(V.files.get("shapes/Lorry.ttl").text, /sh:targetClass to:Truck/);
  assert.match(V.files.get("vocab/fleet/_ontology/axle.ttl").text, /rdfs:domain to:Truck/);
  assert.match(V.files.get("vocab/fleet/_ontology/Truck.ttl").text, /rdfs:subClassOf to:Vehicle/);
  assert.doesNotMatch(V.files.get("vocab/fleet/_ontology/Lorry.ttl").text, /subClassOf|dcterms:subject/);
  assert.deepEqual(O2.roots("fleet"), [ONT + "Vehicle"]);
});

test("what a new identifier can't be", () => {
  const V = new Vocabulary(settings, files());
  const O = new Ontology(V);
  const problems = (from, id) => renamePlan(V, O, from, id).problems;
  assert.deepEqual(problems(BASE + "lorry", "lorry"), ["That is its identifier already."]);
  assert.match(problems(BASE + "lorry", "Lorry")[0], /^Only upper\/lower case would change/);
  assert.match(problems(BASE + "lorry", "_x")[0], /underscore/);
  assert.match(problems(BASE + "lorry", "a b")[0], /letters, digits/);
  assert.deepEqual(problems(BASE + "lorry", "Tipper"), ['There is already a term "tipper" (Tipper). Identifiers that differ only in upper/lower case are not allowed.']);
  assert.deepEqual(problems(ONT + "Lorry", "Vehicle"), ['There is already a class or property with the identifier "Vehicle".']);
  assert.deepEqual(problems(BASE + "nothing", "x"), ["There is no such term, class, property or individual."]);
  assert.deepEqual(problems(BASE + "lorry", ""), []); // nothing typed yet: nothing to say
});

test("termloom rename's plan: what is named by identifier, prefix:name or IRI", () => {
  const run = (from, to) => renameFiles({ settings, files: files(), from, to, today: "2026-12-08" });
  assert.equal(run("lorry", "truck").to, BASE + "truck");
  assert.equal(run("to:Lorry", "to:Truck").to, ONT + "Truck");
  assert.equal(run(ONT + "axle", "hasAxle").to, ONT + "hasAxle");
  assert.deepEqual(run("to:Lorry", "t:Truck").problems, [`The new identifier must be in the same namespace, ${ONT}.`]);
  assert.deepEqual(run("nothing", "x").problems, ["There is no term, class, property or individual 'nothing'."]);
  assert.deepEqual(run("lorry", "truck").moved.find((m) => m.iri === BASE + "tipper"), { iri: BASE + "tipper", name: "Tipper" });
});

// -- before the first release (released.js) -----------------------------------------------------------------

const fresh = (more = {}) => { const V = new Vocabulary({ ...settings, released: [], ...more }, files()); return [V, new Ontology(V)]; };

test("never in a release: the old identifier goes without a trace, unless a signpost is asked for", () => {
  const [V, O] = fresh();
  const plan = renamePlan(V, O, BASE + "lorry", "truck");
  assert.deepEqual([plan.problems, plan.signpost, plan.held], [[], false, ""]);
  assert.equal(plan.changes.find((c) => c.path === "vocab/fleet/lorry.ttl").text, null);
  apply(V, plan.changes);
  assert.equal(V.terms.has(BASE + "lorry"), false);
  assert.ok(![...V.files.values()].some((f) => /t:lorry\b/.test(f.text)));
  const [V2, O2] = fresh();
  assert.equal(renamePlan(V2, O2, BASE + "lorry", "truck", { signpost: true }).signpost, true);
});

test("in a release, used by data, or nobody can say: the signpost stays", () => {
  const held = (more, data) => { const [V, O] = fresh(more); const p = renamePlan(V, O, BASE + "lorry", "truck", { data }); return [p.held, p.signpost]; };
  assert.deepEqual(held({ released: [BASE + "lorry"] }), ["release", true]);
  assert.deepEqual(held({ released: [BASE + "vehicle"] }), ["", false]);
  assert.deepEqual(held({ released: null }), ["unknown", true]);
  assert.deepEqual(held({}, [{ name: "mart", label: "mart 1", uses: { [BASE + "lorry"]: [{ table: "a", column: "b", how: "is" }] } }]), ["data", true]);
  // A file that can't be changed here still names it.
  const V = new Vocabulary({ ...settings, released: [] }, { ...files(), "vocab/fleet/_notes.ttl": term("x", "X", " ;\n    skos:related t:lorry") });
  assert.equal(renamePlan(V, new Ontology(V), BASE + "lorry", "truck").held, "files");
});

test("only capitals: possible while nothing has to stay", () => {
  const [V, O] = fresh();
  const plan = renamePlan(V, O, BASE + "lorry", "Lorry");
  assert.deepEqual(plan.problems, []);
  apply(V, [...plan.changes].sort((a, b) => Number(a.text !== null) - Number(b.text !== null)));
  assert.ok(V.terms.has(BASE + "Lorry") && !V.terms.has(BASE + "lorry") && !V.files.has("vocab/fleet/lorry.ttl"));
  assert.match(renamePlan(...fresh({ released: [BASE + "lorry"] }), BASE + "lorry", "Lorry").problems[0], /has to stay/);
});

test("merging a term that was never in a release: it goes, and nothing points to it", () => {
  const [V] = fresh();
  const plan = mergePlan(V, BASE + "lorry", BASE + "vehicle");
  assert.deepEqual([plan.problems, plan.signpost], [[], false]);
  apply(V, plan.changes);
  assert.ok(![...V.files.values()].some((f) => /t:lorry\b/.test(f.text)));
  assert.ok(V.terms.get(BASE + "vehicle").synonyms.includes("Lorry"));
  const [V2] = fresh({ released: [BASE + "lorry"] });
  apply(V2, mergePlan(V2, BASE + "lorry", BASE + "vehicle").changes);
  assert.equal(V2.terms.get(BASE + "lorry").status, "deprecated");
});

test("deleting: what was never in a release may go, also when it is approved", () => {
  const approved = { ...files(), "vocab/fleet/box.ttl": term("box", "Box", " ;\n    <http://www.w3.org/ns/adms#status> <http://purl.org/adms/status/Completed>") };
  const ask = (released) => { const V = new Vocabulary({ ...settings, released }, approved); return V.deletable(V.terms.get(BASE + "box"), [approved["vocab/fleet/box.ttl"]]); };
  assert.equal(ask([]).ok, true);
  assert.match(ask([BASE + "box"]).reason, /in a release/);
  assert.match(ask(null).reason, /approved in the official vocabulary/);
});
