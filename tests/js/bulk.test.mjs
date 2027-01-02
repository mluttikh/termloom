import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { mergePlan, deprecatePlan, movePlan, replacePlan, branchOf, writable } from "../../src/termloom/editor/bulk.js";

const BASE = "https://example.org/t/";
const settings = {
  baseIri: BASE, languages: ["en", "nl"], defaultLanguage: "en",
  prefixes: { t: BASE, skos: "http://www.w3.org/2004/02/skos/core#", adms: "http://www.w3.org/ns/adms#", owl: "http://www.w3.org/2002/07/owl#", dcterms: "http://purl.org/dc/terms/", xsd: "http://www.w3.org/2001/XMLSchema#" },
  statuses: { draft: "http://purl.org/adms/status/UnderDevelopment", approved: "http://purl.org/adms/status/Completed", deprecated: "http://purl.org/adms/status/Deprecated", withdrawn: "http://purl.org/adms/status/Withdrawn" },
  modules: [{ id: "fleet", path: "vocab/fleet" }, { id: "yard", path: "vocab/yard" }],
};
const P = "@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n@prefix t: <https://example.org/t/> .\n\n";
const term = (id, label, extra = "", module = "fleet") => P + `t:${id}\n    a skos:Concept ;\n    skos:prefLabel "${label}"@en${extra} ;\n    skos:inScheme t:${module} .\n`;
const files = () => ({
  "vocab/fleet/vehicle.ttl": term("vehicle", "Vehicle", ' ;\n    skos:topConceptOf t:fleet'),
  "vocab/fleet/truck.ttl": term("truck", "Truck", ' ;\n    skos:altLabel "HGV"@en ;\n    skos:broader t:vehicle'),
  "vocab/fleet/lorry.ttl": term("lorry", "Lorry", ' ;\n    skos:prefLabel "Vrachtwagen"@nl ;\n    skos:altLabel "hgv"@en ;\n    skos:broader t:vehicle ;\n    skos:related t:truck'),
  "vocab/fleet/tipper.ttl": term("tipper", "Tipper lorry", ' ;\n    skos:broader t:lorry'),
  "vocab/fleet/trailer.ttl": term("trailer", "Trailer", ' ;\n    skos:related t:lorry ;\n    skos:broader t:tipper'),
  "vocab/fleet/_scheme.ttl": P + "t:fleet a skos:ConceptScheme ;\n    skos:hasTopConcept t:lorry .\n",
});
const apply = (V, changes) => { for (const c of changes) V.setFile(c.path, c.text); };

test("merging a term deprecates it, gives its names to the other, and points everything to the other", () => {
  const V = new Vocabulary(settings, files());
  const plan = mergePlan(V, BASE + "lorry", BASE + "truck");
  assert.deepEqual(plan.problems, []);
  assert.deepEqual(plan.names.sort(), ["Lorry", "Vrachtwagen"]); // "hgv" is already a name of Truck
  assert.deepEqual(plan.changes.map((c) => c.path).sort(), ["vocab/fleet/lorry.ttl", "vocab/fleet/tipper.ttl", "vocab/fleet/trailer.ttl", "vocab/fleet/truck.ttl"]);
  apply(V, plan.changes);
  const lorry = V.terms.get(BASE + "lorry");
  assert.equal(lorry.status, "deprecated");
  assert.match(V.files.get(lorry.path).text, /dcterms:isReplacedBy t:truck/);
  assert.match(V.files.get(lorry.path).text, /owl:deprecated true/);
  assert.deepEqual(V.terms.get(BASE + "tipper").broader, [BASE + "truck"]);
  assert.match(V.files.get("vocab/fleet/trailer.ttl").text, /skos:related t:truck/);
  assert.match(V.files.get("vocab/fleet/truck.ttl").text, /skos:altLabel "HGV"@en,\s+"Lorry"@en ;/);
  assert.match(V.files.get("vocab/fleet/truck.ttl").text, /skos:prefLabel "Truck"@en,\s+"Vrachtwagen"@nl ;/); // Truck had no Dutch name
  // _scheme.ttl is the module's own file: left alone.
  assert.ok(!plan.changes.some((c) => c.path.endsWith("_scheme.ttl")));
  assert.equal(writable(V, "vocab/fleet/_scheme.ttl"), false);
});

test("a term can't be merged into a term below it", () => {
  const V = new Vocabulary(settings, files());
  assert.match(mergePlan(V, BASE + "lorry", BASE + "tipper").problems[0], /is below "Lorry"/);
  assert.match(mergePlan(V, BASE + "lorry", BASE + "lorry").problems[0], /another term/);
});

test("moving a branch moves the term and its narrower terms to the other module, keeping identifiers", () => {
  const V = new Vocabulary(settings, files());
  assert.deepEqual(branchOf(V, BASE + "lorry"), [BASE + "lorry", BASE + "tipper", BASE + "trailer"]);
  const plan = movePlan(V, new Ontology(V), branchOf(V, BASE + "lorry"), "yard");
  assert.deepEqual(plan.problems, []);
  assert.deepEqual(plan.changes.map((c) => [c.path, c.text === null]).sort(), [
    ["vocab/fleet/lorry.ttl", true], ["vocab/fleet/tipper.ttl", true], ["vocab/fleet/trailer.ttl", true],
    ["vocab/yard/lorry.ttl", false], ["vocab/yard/tipper.ttl", false], ["vocab/yard/trailer.ttl", false]]);
  apply(V, plan.changes);
  assert.deepEqual([...V.terms.values()].filter((t) => t.module === "yard").map((t) => t.id).sort(), ["lorry", "tipper", "trailer"]);
  assert.deepEqual(V.terms.get(BASE + "lorry").broader, [BASE + "vehicle"]); // still under Vehicle, in the other module
  assert.match(V.files.get("vocab/yard/tipper.ttl").text, /skos:inScheme t:yard/);
  assert.doesNotMatch(V.files.get("vocab/yard/tipper.ttl").text, /t:fleet/);
  assert.match(movePlan(V, new Ontology(V), [BASE + "lorry"], "yard").problems[0], /in that module already/);
});

test("find and replace changes names and keeps the old name as another name", () => {
  const V = new Vocabulary(settings, files());
  const plan = replacePlan(V, "fleet", "lorry", "truck", { fields: ["labels", "synonyms"], wholeWords: true });
  assert.deepEqual(plan.items.map((i) => [i.before, i.after]), [["Lorry", "Truck"], ["Tipper lorry", "Tipper truck"]]); // the case of what was found
  assert.match(plan.problems[0], /Two terms would be called "Truck"/);
  const ok = replacePlan(V, "fleet", "lorry", "wagon", { fields: ["labels"], matchCase: true });
  assert.deepEqual(ok.items.map((i) => i.after), ["Tipper wagon"]);
  apply(V, ok.changes);
  assert.match(V.files.get("vocab/fleet/tipper.ttl").text, /skos:prefLabel "Tipper wagon"@en/);
  assert.match(V.files.get("vocab/fleet/tipper.ttl").text, /skos:altLabel "Tipper lorry"@en/);
  const plain = replacePlan(V, "fleet", "Truck", "Big truck", { fields: ["labels"], keepOld: false });
  apply(V, plain.changes);
  assert.doesNotMatch(V.files.get("vocab/fleet/truck.ttl").text, /"Truck"@en/);
});

test("deprecating a term without a replacement: narrower terms go up a level, related links go", () => {
  const V = new Vocabulary(settings, files());
  const plan = deprecatePlan(V, BASE + "lorry", { reason: "Use the vehicle's weight class.", today: "2026-12-07" });
  assert.deepEqual(plan.problems, []);
  assert.deepEqual(plan.moved.map((m) => [m.s.slice(BASE.length), m.how]).sort(), [["tipper", "broader"], ["trailer", "related"]]);
  apply(V, plan.changes);
  const text = V.files.get("vocab/fleet/lorry.ttl").text;
  assert.equal(V.terms.get(BASE + "lorry").status, "deprecated");
  assert.match(text, /owl:deprecated true/);
  assert.match(text, /skos:historyNote "Deprecated on 2026-12-07: Use the vehicle's weight class."@en/);
  assert.doesNotMatch(text, /isReplacedBy/);
  assert.deepEqual(V.terms.get(BASE + "tipper").broader, [BASE + "vehicle"]); // up to Lorry's broader term
  assert.doesNotMatch(V.files.get("vocab/fleet/trailer.ttl").text, /related/);
  assert.match(text, /skos:related t:truck/); // what it says itself stays, for its page
});

test("withdrawing a term with a replacement points everything to the replacement; a top term's narrower ones become top terms", () => {
  let V = new Vocabulary(settings, files());
  let plan = deprecatePlan(V, BASE + "lorry", { into: BASE + "truck", status: "withdrawn" });
  apply(V, plan.changes);
  assert.equal(V.terms.get(BASE + "lorry").status, "withdrawn");
  assert.match(V.files.get("vocab/fleet/lorry.ttl").text, /dcterms:isReplacedBy t:truck/);
  assert.deepEqual(V.terms.get(BASE + "tipper").broader, [BASE + "truck"]);
  assert.match(V.files.get("vocab/fleet/trailer.ttl").text, /skos:related t:truck/);
  assert.deepEqual(deprecatePlan(new Vocabulary(settings, files()), BASE + "lorry", { into: BASE + "tipper" }).problems, ['"Tipper lorry" is below "Lorry"; move it first, or choose another replacement.']);
  V = new Vocabulary(settings, files());
  plan = deprecatePlan(V, BASE + "vehicle");
  apply(V, plan.changes);
  assert.match(V.files.get("vocab/fleet/truck.ttl").text, /skos:topConceptOf t:fleet/);
  assert.deepEqual(V.terms.get(BASE + "truck").broader, []);
});

test("a term with two names in a language, and a name in a language the vocabulary doesn't have: only what was found changes", () => {
  const V = new Vocabulary(settings, { ...files(), "vocab/fleet/van.ttl": term("van", "Van", ', "Bus"@en, "Bus"@de ;\n    skos:altLabel "bus van"@en') });
  const plan = replacePlan(V, "fleet", "bus", "coach", { fields: ["labels"], wholeWords: true });
  assert.deepEqual(plan.problems, []);
  assert.deepEqual(plan.items.map((i) => [i.lang, i.before, i.after]).sort(), [["de", "Bus", "Coach"], ["en", "Bus", "Coach"]]);
  apply(V, plan.changes);
  const text = V.files.get("vocab/fleet/van.ttl").text;
  for (const name of [/"Van"@en/, /"Coach"@en/, /"Coach"@de/, /"bus van"@en/]) assert.match(text, name);
  assert.match(text, /skos:altLabel [^;]*"Bus"@en/); // the old names stay as other names, in each language
  assert.match(text, /skos:altLabel [^;]*"Bus"@de/);
});

test("find and replace says which term would have no name left, and changes nothing", () => {
  const plan = replacePlan(new Vocabulary(settings, files()), "fleet", "Truck", "", { fields: ["labels"] });
  assert.deepEqual([plan.changes, plan.problems], [[], ['"Truck" would have no name left.']]);
});

test("a merged term's search-only names stay search-only, unless the other term has them as a name", () => {
  const V = new Vocabulary(settings, { ...files(), "vocab/fleet/lorry.ttl": term("lorry", "Lorry", ' ;\n    skos:hiddenLabel "lorrie"@en, "hgv"@en') });
  const plan = mergePlan(V, BASE + "lorry", BASE + "truck");
  assert.deepEqual(plan.names, ["Lorry"]);
  apply(V, plan.changes);
  const text = V.files.get("vocab/fleet/truck.ttl").text;
  assert.match(text, /skos:hiddenLabel "lorrie"@en/);
  assert.doesNotMatch(text, /"hgv"@en/);
});

const withClass = () => ({ ...files(), "vocab/fleet/_ontology/Lorry.ttl": `${P}@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix o: <https://example.org/t/ontology/> .

o:Lorry a owl:Class ; rdfs:label "Lorry"@en ; dcterms:subject t:lorry ; rdfs:isDefinedBy t:fleet .
` });
const LORRY = BASE + "ontology/Lorry";

test("a selection moves with the classes of its terms, and with the answers to the guide's questions about them", () => {
  const V = new Vocabulary({ ...settings, ontologyNs: BASE + "ontology/", individualsNs: BASE + "id/" }, withClass());
  const O = new Ontology(V);
  const no = (about) => ({ about: about.map((x) => BASE + x) });
  const guide = { "guide/fleet.json": JSON.stringify({ "choose-classes": [no(["truck"]), no(["tipper"])], "relate-classes": [no(["lorry", "vehicle"])] }) };
  const plan = movePlan(V, O, [BASE + "lorry", BASE + "tipper"], "yard", { guide });
  assert.deepEqual(plan.problems, []);
  assert.deepEqual([plan.terms, plan.items], [[BASE + "lorry", BASE + "tipper"], [LORRY]]);
  const of = (path) => plan.changes.find((c) => c.path === path)?.text;
  assert.equal(of("vocab/fleet/_ontology/Lorry.ttl"), null);
  assert.match(of("vocab/yard/_ontology/Lorry.ttl"), /rdfs:isDefinedBy t:yard/);
  const about = (path) => Object.fromEntries(Object.entries(JSON.parse(of(path))).map(([k, xs]) => [k, xs.map((x) => x.about.map((v) => v.slice(BASE.length)))]));
  assert.deepEqual(about("guide/yard.json"), { "choose-classes": [["tipper"]], "relate-classes": [["lorry", "vehicle"]] });
  assert.deepEqual(about("guide/fleet.json"), { "choose-classes": [["truck"]], "relate-classes": [["lorry", "vehicle"]] }); // Vehicle stayed: either may ask
  apply(V, plan.changes.filter((c) => c.path.endsWith(".ttl")));
  assert.equal(O.items.get(LORRY).module, "yard");
  assert.match(movePlan(V, O, [BASE + "lorry"], "nowhere").problems[0], /Unknown module/);
  assert.deepEqual(movePlan(V, O, [BASE + "lorry", BASE + "trailer"], "yard").terms, [BASE + "trailer"]); // the other is there already
});

test("the classes stay when that is asked, and a class moves alone", () => {
  const V = new Vocabulary({ ...settings, ontologyNs: BASE + "ontology/", individualsNs: BASE + "id/" }, withClass());
  const O = new Ontology(V);
  assert.deepEqual(movePlan(V, O, [BASE + "lorry"], "yard", { classes: false }).items, []);
  const alone = movePlan(V, O, [LORRY], "yard");
  assert.deepEqual([alone.terms, alone.items], [[], [LORRY]]);
});
