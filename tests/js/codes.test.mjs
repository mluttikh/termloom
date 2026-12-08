// Business codes (codes.js) in the editor: a term's form, the checks while editing, a new code system, and
// finding a term by its code. The engine's checks, the sheet, the digest and the pages: tests/test_codes.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { parseCodes, codesCell, systemRefs, systemResolver, systemOf } from "../../src/termloom/editor/codes.js";

const BASE = "https://example.org/t/";
const SYS = BASE + "mode-codes";
const settings = {
  baseIri: BASE, prefix: "t", languages: ["en"], defaultLanguage: "en",
  prefixes: { t: BASE, skos: "http://www.w3.org/2004/02/skos/core#", rdfs: "http://www.w3.org/2000/01/rdf-schema#",
    xsd: "http://www.w3.org/2001/XMLSchema#" },
  statuses: { draft: "http://purl.org/adms/status/UnderDevelopment", deprecated: "http://purl.org/adms/status/Deprecated" },
  modules: [{ id: "m", path: "vocab/m" }],
};
const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n`
  + `@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .\n@prefix t: <${BASE}> .\n\n`;
const term = (id, label, rest = "") => `${HEAD}t:${id} a skos:Concept ; skos:prefLabel "${label}"@en ; skos:inScheme t:m${rest} .\n`;
const files = () => ({
  "vocab/m/_scheme.ttl": `${HEAD}t:m a skos:ConceptScheme ; skos:prefLabel "M"@en .\n\nt:mode-codes a rdfs:Datatype ; rdfs:label "Mode codes"@en ; rdfs:isDefinedBy t:m .\n`
    + 't:weight-type a rdfs:Datatype ; owl:onDatatype xsd:decimal .\n'.replace("owl:onDatatype", "<http://www.w3.org/2002/07/owl#onDatatype>"),
  "vocab/m/mode.ttl": term("mode", "Mode", " ; skos:topConceptOf t:m"),
  "vocab/m/road.ttl": term("road", "Road", ' ; skos:broader t:mode ; skos:notation "ROAD"^^t:mode-codes'),
  "vocab/m/other.ttl": term("other", "Other", ' ; skos:topConceptOf t:m ; skos:notation "OTH"^^t:mode-codes, "1"^^xsd:integer, "R"@en'),
  "vocab/m/rail.ttl": term("rail", "Rail", ' ; skos:broader t:mode ; skos:notation "RAIL"^^t:mode-codes'),
});

test("code systems: declared datatypes with a name, not kinds of value", () => {
  const V = new Vocabulary(settings, files());
  assert.deepEqual(V.codeSystems().map((s) => [s.iri, s.labels, s.module]), [[SYS, { en: "Mode codes" }, "m"]]);
  assert.equal(V.systemName(SYS), "Mode codes");
  assert.equal(systemOf({ t: "lit", v: "1", dt: settings.prefixes.xsd + "integer" }), "");
});

test("a term's codes on its form; codes with a language or an XML Schema type are kept as they are", () => {
  const V = new Vocabulary(settings, files());
  const f = V.files.get("vocab/m/other.ttl");
  const form = V.toForm(BASE + "other", f.triples, "m");
  assert.deepEqual(form.codes, [{ code: "OTH", system: SYS }]);
  form.codes[0].code = "OT";
  form.codes.push({ code: "X", system: "" });
  const text = V.write(V.applyForm(f.triples, form), f.prefixes);
  assert.match(text, /skos:notation "R"@en,\n\s+"OT"\^\^t:mode-codes,\n\s+"X",\n\s+1 \./);
  assert.equal(V.systemChanges(form), null);
  assert.equal(Vocabulary.describe(V.toForm(BASE + "other", f.triples, "m"), form, "en"), "codes");
});

test("a code means one term in its system; a term beside coded terms is asked for its code", () => {
  const V = new Vocabulary(settings, files());
  const f = V.files.get("vocab/m/road.ttl");
  const form = V.toForm(BASE + "road", f.triples, "m");
  const codeProblems = (x, id) => V.check(x, id).filter((p) => p.field === "codes").map((p) => [p.level, p.message]);
  assert.deepEqual(codeProblems(form, "road"), []);
  form.codes.push({ code: "RAIL", system: SYS }, { code: "RAIL", system: "" }, { code: "a;b", system: "" });
  assert.deepEqual(codeProblems(form, "road"), [
    ["error", '"RAIL" in Mode codes is already the code of Rail. A code must mean one term.'],
    ["error", 'The code "a;b" has a space at the start or end, or a ; or |, which a spreadsheet can\'t keep apart.'],
  ]);
  const sea = V.newForm("m", [BASE + "mode"]);
  sea.labels.en = "Sea";
  assert.deepEqual(codeProblems(sea, "sea"), [["warning", "Add its code in Mode codes: the other narrower terms of Mode have one."]]);
  assert.equal(V.likelySystem(sea.broader), SYS); // a new code row starts in the system its neighbours use
  sea.codes.push({ code: "SEA", system: SYS });
  assert.deepEqual(codeProblems(sea, "sea"), []);
});

test("a code in a new code system declares the system in the module's _scheme.ttl", () => {
  const V = new Vocabulary(settings, files());
  const f = V.files.get("vocab/m/rail.ttl");
  const form = V.toForm(BASE + "rail", f.triples, "m");
  form.codes.push({ code: "R", system: "", newName: "" });
  assert.match(V.check(form, "rail").find((p) => p.field === "codes").message, /Give the new code system a name/);
  form.codes[1].newName = "Mode codes";
  assert.match(V.check(form, "rail").find((p) => p.field === "codes").message, /There is already a code system "Mode codes"/);
  form.codes[1].newName = "Road";
  assert.match(V.check(form, "rail").find((p) => p.field === "codes").message, /is a term's/);
  form.codes[1].newName = "Short codes";
  assert.deepEqual(V.check(form, "rail").filter((p) => p.field === "codes"), []);
  assert.match(V.write(V.applyForm(f.triples, form), f.prefixes), /"R"\^\^t:short-codes/);
  const change = V.systemChanges(form);
  assert.equal(change.path, "vocab/m/_scheme.ttl");
  assert.match(change.text, /t:short-codes\n\s+a rdfs:Datatype ;\n\s+rdfs:label "Short codes"@en ;\n\s+rdfs:isDefinedBy t:m \./);
  assert.match(change.text, /t:mode-codes\n/); // what was there stays
});

test("a term is found by its code", () => {
  const V = new Vocabulary(settings, files());
  assert.deepEqual(V.search("RAIL"), [BASE + "rail"]);
});

test("the spreadsheet's cell: codes with the name of their system, read back by name, id or IRI", () => {
  const V = new Vocabulary(settings, files());
  const systems = V.codeSystems();
  const refs = systemRefs(systems, "en");
  assert.equal(codesCell([{ code: "ROAD", system: SYS }, { code: "R", system: "" }], refs), "R; ROAD (Mode codes)");
  const resolve = systemResolver(systems, settings);
  for (const name of ["Mode codes", "mode-codes", "t:mode-codes", SYS]) assert.equal(resolve(name), SYS);
  assert.deepEqual(parseCodes(["ROAD (mode codes)", "R", "ROAD (Mode codes)"], resolve), { codes: [{ code: "R", system: "" }, { code: "ROAD", system: SYS }] });
  assert.deepEqual(parseCodes(["X (Nope)"], resolve), { error: "Nope" });
});
