// The rules for terms (termrules.js): read from the vocabulary's shapes; the form takes its shape from them.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parse } from "../../src/termloom/editor/turtle.js";
import { definitionMayWait, termRules, conceptShapes } from "../../src/termloom/editor/termrules.js";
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

test("a draft may wait for its definition, unless a shape says itself how bad it is without one", () => {
  const wait = (text) => definitionMayWait({ "shapes/vocabulary.ttl": parse(text).triples });
  assert.equal(wait(TEMPLATE), true);
  assert.equal(definitionMayWait({}), false); // no definition is needed at all
  const graded = TEMPLATE + "\n[] a sh:NodeShape ; sh:targetClass skos:Concept ; sh:property [ sh:path skos:definition ; sh:minCount 1 ; sh:severity sh:Violation ] .\n";
  assert.equal(wait(graded), false);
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

// -- the Rules for terms screen -------------------------------------------------------------------------

import { serialize, prefixesFor } from "../../src/termloom/editor/turtle.js";
import { screenRows, writeRules, impact } from "../../src/termloom/editor/termrules.js";

const NSH = BASE + "shapes/";
const write = (t, p) => serialize(t, prefixesFor({ sh: "http://www.w3.org/ns/shacl#", skos: "http://www.w3.org/2004/02/skos/core#", dcterms: "http://purl.org/dc/terms/" }, p), ["en"]); // as the project's prefixes
const filesOf = (text) => { const p = parse(text); return { "shapes/vocabulary.ttl": { triples: p.triples, prefixes: p.prefixes } }; };
const rowsOf = (files) => screenRows(Object.fromEntries(Object.entries(files).map(([k, f]) => [k, f.triples])));
const state = (rows) => Object.fromEntries(rows.filter((r) => !r.fixed).map((r) => [r.field, [r.many, r.many === "max" ? r.max : null, r.many === "any" ? "" : r.severity, r.required, r.required ? r.requiredSeverity : ""]]));
const after = (files, changes) => ({ ...files, ...Object.fromEntries(changes.map((c) => { const p = parse(c.text); return [c.path, { triples: p.triples, prefixes: p.prefixes }]; })) });

test("the screen's rows: a new project's rules; the name is SKOS's; other rules are listed in words", () => {
  const { rows, others } = rowsOf(filesOf(TEMPLATE));
  assert.deepEqual(state(rows), {
    definitions: ["one", null, "warning", true, "error"], scopeNotes: ["one", null, "warning", false, ""],
    synonyms: ["any", null, "", false, ""], examples: ["any", null, "", false, ""], usage: ["any", null, "", false, ""],
    sources: ["any", null, "", false, ""], broader: ["any", null, "", false, ""], related: ["any", null, "", false, ""] });
  assert.equal(rows[0].fixed, "SKOS allows one name per language.");
  assert.deepEqual(others.map((o) => o.id.replace(NSH, "")), ["ConceptModule", "ConceptName", "ConceptStatus"]);
  assert.match(others[2].words, /^status: in …, at most 1, at least 1 \("needs exactly one status/);
});

test("saving changes only the rules that change: several scope notes, a strict tree, at most 3 examples, required sources", () => {
  const files = filesOf(TEMPLATE);
  const { rows } = rowsOf(files);
  const wanted = rows.map((r) => ({ ...r }));
  const set = (f, x) => Object.assign(wanted.find((r) => r.field === f), x);
  set("scopeNotes", { many: "any" });
  set("broader", { many: "max", max: 1, severity: "error" });
  set("examples", { many: "max", max: 3, severity: "warning" });
  set("sources", { required: true, requiredSeverity: "info" });
  const changes = writeRules(files, rows, wanted, { ns: NSH, write });
  assert.deepEqual(changes.map((c) => c.path), ["shapes/vocabulary.ttl"]);
  const text = changes[0].text;
  assert.match(text, /shapes:OneScopeNotePerLanguage\n {4}sh:path skos:scopeNote ;\n {4}sh:deactivated true ;\n {4}sh:message "has more than one scope note in a language\. Join them into one\." ;\n {4}sh:severity sh:Warning ;\n {4}sh:uniqueLang true \./); // turned off, as it was
  assert.match(text, /shapes:MostBroaderTerms\n {4}sh:path skos:broader ;\n {4}sh:maxCount 1 ;\n {4}sh:message "has more than one broader term\." \./);
  assert.match(text, /shapes:MostExamples\n {4}sh:path skos:example ;\n {4}sh:maxCount 3 ;\n {4}sh:message "has more than 3 examples\." ;\n {4}sh:severity sh:Warning \./);
  assert.match(text, /shapes:ConceptSource\n {4}sh:path dcterms:source ;\n {4}sh:message "has no source yet\." ;\n {4}sh:minCount 1 ;\n {4}sh:severity sh:Info \./);
  // What didn't change is as it was: the same text for every rule the screen didn't touch.
  for (const kept of ["shapes:ConceptName", "shapes:ConceptStatus", "shapes:ConceptDefinition", "shapes:OneDefinitionPerLanguage", "shapes:SchemeShape"]) {
    const block = (t) => t.slice(t.indexOf(`\n${kept}\n`), t.indexOf("\n\n", t.indexOf(`\n${kept}\n`) + 1));
    assert.equal(block(text), block(write(files["shapes/vocabulary.ttl"].triples, files["shapes/vocabulary.ttl"].prefixes)), kept);
  }
  assert.deepEqual(state(rowsOf(after(files, changes)).rows), state(wanted)); // read back: what was asked
  assert.deepEqual(writeRules(files, rows, rows.map((r) => ({ ...r })), { ns: NSH, write }), []); // nothing changed: nothing written
});

test("an older project's rule for a definition is split when its rules change; the name and message stay where they fit", () => {
  const files = filesOf(OLD);
  const { rows } = rowsOf(files);
  const wanted = rows.map((r) => (r.field === "definitions" ? { ...r, severity: "warning" } : { ...r }));
  const [c] = writeRules(files, rows, wanted, { ns: NSH, write });
  assert.match(c.text, /shapes:ConceptDefinition\n {4}sh:path skos:definition ;\n {4}sh:message "has no definition yet\." ;\n {4}sh:minCount 1 \./);
  assert.match(c.text, /shapes:OneDefinitionPerLanguage\n {4}sh:path skos:definition ;\n {4}sh:message "has more than one definition in a language\. Join them into one\." ;\n {4}sh:severity sh:Warning ;\n {4}sh:uniqueLang true \./);
  assert.deepEqual(state(rowsOf(after(files, [c])).rows).definitions, ["one", null, "warning", true, "error"]);
});

test("without shapes, the first rule makes the file; a rule that says more than how many is left alone, and its field locked", () => {
  const { rows } = rowsOf({});
  const wanted = rows.map((r) => (r.field === "examples" ? { ...r, required: true, requiredSeverity: "warning" } : { ...r }));
  const [c] = writeRules({}, rows, wanted, { ns: NSH, dir: "rules", write });
  assert.equal(c.path, "rules/vocabulary.ttl");
  assert.match(c.text, /shapes:ConceptShape\n {4}a sh:NodeShape ;\n {4}sh:targetClass skos:Concept ;\n {4}sh:property shapes:ConceptExample \./);
  const locked = TEMPLATE.replace("shapes:ConceptStatus,\n", "shapes:ConceptStatus,\n        [ sh:path skos:example ; sh:minCount 1 ; sh:minLength 10 ],\n");
  const { rows: lockedRows, others } = rowsOf(filesOf(locked));
  assert.match(lockedRows.find((r) => r.field === "examples").fixed, /A rule this screen doesn't change says how many: a rule without a name\./);
  assert.ok(others.some((o) => o.words === "example: at least 1, minLength 10"));
});

test("saving and reading back give the same rules, whatever is chosen", () => {
  const files = filesOf(TEMPLATE);
  const { rows } = rowsOf(files);
  const choices = [{ many: "one", severity: "error" }, { many: "any" }, { many: "max", max: 2, severity: "warning" }, { many: "max", max: 1, severity: "info" }];
  for (const field of ["definitions", "scopeNotes", "examples", "broader"]) {
    for (const c of choices) {
      if (c.many === "one" && !["definitions", "scopeNotes"].includes(field)) continue;
      for (const required of [false, true]) {
        const wanted = rows.map((r) => (r.field === field ? { ...r, ...c, severity: c.severity || r.severity, required, requiredSeverity: "warning" } : { ...r }));
        const changes = writeRules(files, rows, wanted, { ns: NSH, write });
        assert.deepEqual(state(rowsOf(after(files, changes)).rows)[field], state(wanted)[field], `${field} ${JSON.stringify(c)} ${required}`);
      }
    }
  }
});

test("what a change means for the terms, in words", () => {
  const { rows } = rowsOf(filesOf(TEMPLATE));
  const terms = { a: { [SCOPE]: { en: 2 }, [BROADER]: { "": 2 } }, b: { [SCOPE]: { en: 1, nl: 1 }, [BROADER]: { "": 1 } }, c: {} };
  const wanted = rows.map((r) => ({ ...r }));
  Object.assign(wanted.find((r) => r.field === "scopeNotes"), { many: "any", required: true, requiredSeverity: "warning" });
  Object.assign(wanted.find((r) => r.field === "broader"), { many: "max", max: 1, severity: "error" });
  assert.deepEqual(impact(terms, rows, wanted).map((x) => x.words), [
    "Scope note: 1 term has more than one scope note in a language: that's fine now. 1 term has no scope note: it gets a warning.",
    "Broader terms: 1 term has more than 1: it gets an error."]);
});
const SCOPE = "http://www.w3.org/2004/02/skos/core#scopeNote", BROADER = "http://www.w3.org/2004/02/skos/core#broader";
