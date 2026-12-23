// What Python asks about a project (engine.py ask), in V8: the project's files are loaded once, and kept for the calls that
// follow. Suggestions (suggestions.py) and spreadsheets (spreadsheet.py) are planned here, by the editor's own code.
import { EditError, findTerm, planSuggestion } from "./edits.js";
import { Vocabulary } from "./model.js";
import { columnHelp as helpFor, exportSheet, planImport, sentence } from "./sheet.js";

let V = null;

/** Keep the project's files. `unreadable`: files whose text can't be read at all, so that no new term takes their
 * place. Returns the files that this Turtle reader can't read. */
export function open({ settings, files, unreadable = [] }) {
  V = new Vocabulary(settings, files);
  for (const path of unreadable) V.lowerPaths.add(path.toLowerCase(), path);
  return [...V.files].filter(([, f]) => f.error).map(([path]) => path);
}
export function close() { V = null; }

const answer = (make) => (input) => {
  try {
    return make(input);
  } catch (e) {
    if (e instanceof EditError) return { problem: e.message, editable: e.editable };
    throw e;
  }
};
/** What an accepted suggestion does, or { problem, editable }. */
export const suggestionPlan = answer((s) => planSuggestion(V, s));
/** The term someone means, or { problem, editable }. */
export const termMeant = answer((text) => ({ iri: findTerm(V, text) }));

/** The sheet of these modules (null: all). */
export function sheetOf({ modules }) { return exportSheet(V, modules); }
/** What importing a sheet changes. */
export function importPlan({ table, module }) {
  const plan = planImport(V, table, module);
  return { ...plan, items: plan.items.map((x) => ({ ...x, sentence: sentence(x) })) };
}
/** The sheet that explains the columns; needs only the settings. */
export function columnHelp(settings) { return helpFor(settings); }
