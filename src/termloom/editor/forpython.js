// What Python asks about a project (engine.py ask), in V8: the project's files are loaded once, and kept for the calls that
// follow. Suggestions (suggestions.py) and spreadsheets (spreadsheet.py) are planned here, by the editor's own code, and
// what changed since another version (diff.py) and how many each side of a relationship has (digest.py) is said here.
import { describeChanges } from "./changes.js";
import { EditError, findTerm, planSuggestion } from "./edits.js";
import { Vocabulary } from "./model.js";
import { Ontology } from "./ontology.js";
import { relationshipFacts } from "./page.js";
import { parse } from "./turtle.js";
import { makeEdits } from "./scriptedits.js";
import { markChecked, replacePart, replaceWords } from "./suggestion.js";
import { columnHelp as helpFor, exportSheet, planImport, sentence } from "./sheet.js";

let V = null;

/** Keep the project's files. `taken`: files whose text can't be read at all, so that no new term takes their
 * place. Returns { unreadable: [path] }: the files that this Turtle reader can't read. */
export function open({ settings, files, taken = [] }) {
  V = new Vocabulary(settings, files);
  for (const path of taken) V.lowerPaths.add(path.toLowerCase(), path);
  return { unreadable: [...V.files].filter(([, f]) => f.error).map(([path]) => path) };
}
export function close() { V = null; }

const answer = (make) => (input) => {
  try {
    return make(input);
  } catch (e) {
    if (e instanceof EditError) return { problem: e.message, editable: e.editable, at: e.at };
    throw e;
  }
};
/** What an accepted suggestion does, or { problem, editable }. */
export const suggestionPlan = answer((s) => planSuggestion(V, s));
/** An article with one part of its text replaced: { text }, or { problem, editable }. */
export const articlePart = answer(({ text, before, after }) => ({ text: replacePart(text, before, after) }));
/** An article with some of its words replaced: { text }, or { problem, editable }. */
export const articleWords = answer(({ text, changes }) => ({ text: replaceWords(text, changes) }));
/** An article with who checked it and when: { text }, or { problem, editable }. */
export const articleChecked = answer(({ text, by, when }) => ({ text: markChecked(text, by, when) }));
/** The term someone means, or { problem, editable }. */
export const termMeant = answer((text) => ({ iri: findTerm(V, text) }));

/** Makes a program's edits (api.py) in the files kept here: { changes, made }, or { problem, at } and nothing changed. */
export const edit = answer((edits) => makeEdits(V, edits));

/** The sheet of these modules (null: all). */
export function sheetOf({ modules }) { return exportSheet(V, modules); }
/** What importing a sheet changes. */
export function importPlan({ table, module }) {
  const plan = planImport(V, table, module);
  return { ...plan, items: plan.items.map((x) => ({ ...x, sentence: sentence(x) })) };
}
/** The sheet that explains the columns; needs only the settings. */
export function columnHelp(settings) { return helpFor(settings); }

/** How many each side of these relationships has, as their pages say it: {iri: {shape, short, from, to, forward, ...}}. */
export function relationships({ keys, external }) {
  const O = new Ontology(V);
  O.setExternal(external);
  return Object.fromEntries(keys.map((key) => [key, relationshipFacts(V, O, key)]));
}

/** What changed since the files were as in `old` ({path: Turtle, or null for a file that wasn't there}): { changes }, or
 * { unreadable: [path] }, files this Turtle reader can't read. */
export function changesSince({ old, ...options }) {
  const unreadable = Object.keys(old).filter((path) => {
    try { if (old[path] !== null) parse(old[path]); return false; } catch { return true; }
  });
  return unreadable.length ? { unreadable } : { changes: describeChanges(V.files, old, { settings: V.s, ...options }) };
}
