// The rules for terms (termrules.js): read from the vocabulary's shapes; the form takes its shape from them.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parse } from "../../src/termloom/editor/turtle.js";
import { termRules, conceptShapes } from "../../src/termloom/editor/termrules.js";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { checkProject } from "../../src/termloom/editor/checks.js";

const BASE = "https://example.org/t/";
const TEMPLATE = fs.readFileSync(new URL("../../src/termloom/templates/project/shapes/vocabulary.ttl", import.meta.url), "utf8").replaceAll("__BASE_IRI__", BASE);
const OLD = TEMPLATE.replace('sh:message "has no definition yet." ;\n    sh:minCount 1 .', 'sh:message "has no definition yet (or more than one in the same language)." ;\n    sh:minCount 1 ;\n    sh:uniqueLang true .')
  .replace(",\n        shapes:OneDefinitionPerLanguage,\n        shapes:OneScopeNotePerLanguage", "");
const rulesOf = (text) => termRules({ "shapes/vocabulary.ttl": parse(text).triples });
const pick = (r) => ({ single: r.single, severity: r.severity, max: r.max, min: r.min, minSeverity: r.minSeverity, declared: r.declared });

test("a new project's rules: a definition required (error); one definition and one scope note per language (warnings)", () => {
  assert.notEqual(OLD, TEMPLATE);
  const r = rulesOf(TEMPLATE);
  assert.deepEqual(pick(r.definitions), { single: true, severity: "warning", max: null, min: 1, minSeverity: "error", declared: true });
  assert.deepEqual(pick(r.scopeNotes), { single: true, severity: "warning", max: null, min: 0, minSeverity: "error", declared: true });
  assert.deepEqual(r.scopeNotes.shapes, [BASE + "shapes/OneScopeNotePerLanguage"]);
  assert.deepEqual(pick(r.labels), { single: true, severity: "error", max: null, min: 1, minSeverity: "error", declared: true });
  assert.deepEqual(pick(r.examples), { single: false, severity: "error", max: null, min: 0, minSeverity: "error", declared: false });
});

test("an older project's rules: one rule for a definition and one per language (an error); nothing on scope notes", () => {
  const r = rulesOf(OLD);
  assert.deepEqual(pick(r.definitions), { single: true, severity: "error", max: null, min: 1, minSeverity: "error", declared: true });
  assert.deepEqual(pick(r.scopeNotes), { single: true, severity: "warning", max: null, min: 0, minSeverity: "error", declared: false }); // the default
  assert.deepEqual(pick(termRules({}).definitions), { single: true, severity: "warning", max: null, min: 0, minSeverity: "error", declared: false });
});

test("several scope notes (the rule turned off), at most 5 examples, a strict tree; a name stays one per language", () => {
  const text = TEMPLATE.replace('shapes:OneScopeNotePerLanguage\n    sh:path skos:scopeNote ;', 'shapes:OneScopeNotePerLanguage\n    sh:path skos:scopeNote ;\n    sh:deactivated true ;')
    .replace("shapes:ConceptStatus,\n", "shapes:ConceptStatus,\n        [ sh:path skos:example ; sh:maxCount 5 ; sh:severity sh:Warning ],\n        [ sh:path skos:broader ; sh:maxCount 1 ],\n        [ sh:path skos:prefLabel ; sh:deactivated true ; sh:uniqueLang true ],\n");
  const r = rulesOf(text);
  assert.deepEqual(pick(r.scopeNotes), { single: false, severity: "error", max: null, min: 0, minSeverity: "error", declared: true });
  assert.deepEqual(pick(r.examples), { single: false, severity: "warning", max: 5, min: 0, minSeverity: "error", declared: true });
  assert.deepEqual([r.broader.single, r.broader.max, r.broader.severity], [true, 1, "error"]);
  assert.equal(r.labels.single, true);
  assert.equal(conceptShapes({ a: parse(text).triples }).filter((s) => s.off).map((s) => s.path.split("#")[1]).join(), "prefLabel,scopeNote");
});

const settings = {
  baseIri: BASE, languages: ["en", "nl"], defaultLanguage: "en", languageNames: { en: "English", nl: "Dutch" },
  prefixes: { t: BASE, skos: "http://www.w3.org/2004/02/skos/core#" },
  statuses: { draft: "http://purl.org/adms/status/UnderDevelopment" }, modules: [{ id: "fleet", path: "vocab/fleet" }],
};
const TRUCK = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n@prefix t: <${BASE}> .\n\nt:truck\n    a skos:Concept ;\n    skos:prefLabel "Truck"@en ;\n`
  + `    skos:definition "A big goods vehicle."@en, "A lorry."@en ;\n    skos:scopeNote "Includes tractors."@en, "Not vans."@en ;\n    skos:example "A DAF XF."@en ;\n    skos:inScheme t:fleet .\n`;
const formFor = (shapes) => {
  const V = new Vocabulary(settings, { "vocab/fleet/truck.ttl": TRUCK, ...(shapes ? { "shapes/vocabulary.ttl": shapes } : {}) });
  return [V, V.toForm(BASE + "truck", V.files.get("vocab/fleet/truck.ttl").triples, "fleet")];
};
const said = (V, form) => V.check(form, "truck").filter((p) => /^extra-|^(scope|examples|definition|broader)$/.test(p.field)).map((p) => [p.level, p.field, p.message]);

test("the form checks as the rules say: a second definition is an error with an older project's rules", () => {
  let [V, form] = formFor(OLD);
  assert.deepEqual(said(V, form).map(([l, f]) => [l, f]), [["error", "extra-definitions-en"], ["warning", "extra-scopeNotes-en"]]);
  [V, form] = formFor(TEMPLATE);
  assert.deepEqual(said(V, form).map(([l, f]) => [l, f]), [["warning", "extra-definitions-en"], ["warning", "extra-scopeNotes-en"]]);
});

test("the form checks as the rules say: several allowed is no problem; required and the most", () => {
  const shapes = TEMPLATE.replace("shapes:OneScopeNotePerLanguage\n    sh:path skos:scopeNote ;", "shapes:OneScopeNotePerLanguage\n    sh:path skos:scopeNote ;\n    sh:deactivated true ;")
    .replace("shapes:ConceptStatus,\n", "shapes:ConceptStatus,\n        [ sh:path skos:example ; sh:minCount 2 ; sh:maxCount 3 ; sh:severity sh:Warning ],\n        [ sh:path skos:broader ; sh:minCount 1 ; sh:severity sh:Info ],\n");
  const [V, form] = formFor(shapes);
  assert.deepEqual(form.extra.scopeNotes, { en: ["Not vans."] }); // the form's data: as before, the first in the field
  assert.deepEqual(said(V, form), [
    ["warning", "extra-definitions-en", "2 definitions in English: this vocabulary has one per language. Join them into one, or delete the one that's wrong."],
    ["warning", "examples", "This vocabulary needs 2 examples for each term."],
    ["info", "broader", "This vocabulary needs a broader term for each term."]]);
  form.examples.en.push("A Volvo FH.", "A Scania R.", "A MAN TGX.");
  assert.deepEqual(said(V, form).filter(([, f]) => f === "examples"), [["warning", "examples", "4 examples: this vocabulary allows at most 3."]]);
  form.definitions.en = "";
  delete form.extra.definitions.en;
  assert.deepEqual(said(V, form).filter(([, f]) => f === "definition").map(([l]) => l), ["warning"]); // required: never blocks saving
});

test("the editor's checks say what pyshacl says about counts, as you work; the built-in rule gives way", () => {
  const run = (shapes) => checkProject({ settings, files: { "vocab/fleet/truck.ttl": TRUCK, "vocab/fleet/_scheme.ttl": `@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n@prefix t: <${BASE}> .\nt:fleet a skos:ConceptScheme ; skos:prefLabel "Fleet"@en .\n` },
    shapes: shapes ? { "shapes/vocabulary.ttl": shapes } : {} }).issues
    .filter((i) => ["shape", "one-scope-note-per-language"].includes(i.rule)).map((i) => [i.severity, i.rule, i.message]);
  assert.deepEqual(run(TEMPLATE), [
    ["error", "shape", "Truck (t:truck): needs exactly one status: draft, approved, deprecated or withdrawn."],
    ["warning", "shape", "Truck (t:truck): has more than one definition in a language. Join them into one."],
    ["warning", "shape", "Truck (t:truck): has more than one scope note in a language. Join them into one."]]);
  assert.deepEqual(run(OLD), [
    ["error", "shape", "Truck (t:truck): has no definition yet (or more than one in the same language)."],
    ["error", "shape", "Truck (t:truck): needs exactly one status: draft, approved, deprecated or withdrawn."],
    ["warning", "one-scope-note-per-language", "Truck (t:truck): has 2 scope notes in 'en'. Join them into one in the editor, or delete the one that's wrong."]]);
  assert.deepEqual(run(null).map(([, r]) => r), ["one-scope-note-per-language"]);
});
