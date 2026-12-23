// The ways the browser editor makes an edit, for tests/test_edit_routes.py: one edit (tests/edit-cases.json) on
// a term, through its form, a find and replace, a deprecation and a spreadsheet. Reads {settings, files, iri,
// edit, table, module}, and writes {route: {path: text}} for the routes that can make this edit.
import { deprecatePlan, replacePlan } from "../../src/termloom/editor/bulk.js";
import { Edits } from "../../src/termloom/editor/edits.js";
import { fieldNamed } from "../../src/termloom/editor/fields.js";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { planImport } from "../../src/termloom/editor/sheet.js";

let input = "";
for await (const chunk of process.stdin) input += chunk;
const { settings, files, iri, edit, table, module } = JSON.parse(input);
const V = new Vocabulary(settings, files);
const lang = settings.defaultLanguage;
const out = {};
const filesOf = (plan) => {
  if (plan.problems.length) throw new Error(plan.problems.join(" "));
  return Object.fromEntries(plan.changes.map((c) => [c.path, c.text]));
};

// The form: what a person would type, choose or remove in it.
{
  const t = V.terms.get(iri);
  const file = { path: t.path, sha: null, ...V.files.get(t.path) };
  const before = V.toForm(iri, file.triples, t.module);
  const form = structuredClone(before);
  const key = edit.field && fieldNamed(edit.field).form;
  const ids = (xs) => xs.map((x) => settings.baseIri + x);
  if (edit.edit === "setText") form[key][edit.lang] = edit.to;
  if (edit.edit === "rename") form.labels[edit.lang] = edit.to;
  if (edit.edit === "addText") (form[key][edit.lang] ||= []).push(edit.text);
  if (edit.edit === "removeText") form[key][edit.lang] = form[key][edit.lang].filter((x) => x !== edit.text);
  if (edit.edit === "setList") form[key][edit.lang] = edit.to;
  if (edit.edit === "move") form.broader = ids(edit.to);
  if (edit.edit === "addLink") form.related.push(...ids([edit.to]));
  if (edit.edit === "removeLink") form.related = form.related.filter((x) => !ids([edit.to]).includes(x));
  if (edit.edit === "setStatus") form.status = edit.to;
  out["the editor's form"] = filesOf({ problems: [], changes: V.fileChanges(t, file, V.renamed(form, before, { keepOldName: edit.keepOldName !== false })) });
}
{ // the named edit itself (edits.js), with addresses for the terms
  const at = (x) => (Array.isArray(x) ? x.map(at) : settings.baseIri + x);
  const edits = new Edits(V);
  edits.apply({ ...edit, term: iri, ...(edit.edit === "move" || edit.edit.endsWith("Link") ? { to: at(edit.to) } : {}) });
  out["the named edit"] = filesOf({ problems: [], changes: edits.changes() });
}
if (edit.edit === "rename") {
  out["find and replace"] = filesOf(replacePlan(V, module, edit.from, edit.to, { fields: ["labels"], matchCase: true, wholeWords: true, keepOld: edit.keepOldName }));
}
if (edit.edit === "setStatus" && edit.to === "deprecated") out.Deprecate = filesOf(deprecatePlan(V, iri));
out["the spreadsheet in the editor"] = filesOf(planImport(V, table, module));
process.stdout.write(JSON.stringify(out));
