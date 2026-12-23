// The round trip of a module's terms through a spreadsheet: download, change, import. The sheet (sheet.js) and its files
// (workbook.js) load when they are used.

import { load } from "./loading.js";
import { busy, download } from "./parts.js";
import { commitAll, saveFirst } from "./saving.js";
import { B, canWrite, isDirty, S, V } from "./state.js";
import { $, failed, h, icon, notice } from "./ui.js";


/** Download a module's terms as a sheet.
 * @param {string} moduleId
 * @param {"xlsx" | "csv"} [format] */
export async function downloadSheet(moduleId, format = "xlsx") {
  try {
    const [{ columnHelp, exportSheet }, { toCsv, writeXlsx }] = await Promise.all([load("sheet"), load("workbook")]);
    const table = exportSheet(V, [moduleId]);
    if (format === "csv") download(`${moduleId}.csv`, toCsv(table), "text/csv;charset=utf-8");
    else download(`${moduleId}.xlsx`, writeXlsx(table, columnHelp(S)), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  } catch (e) {
    failed("Could not make the sheet", e);
  }
}

/** "Work in a spreadsheet": download the module's terms, and import a changed sheet. */
export function sheetSection(moduleId) {
  const input = h("input", { type: "file", accept: ".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", hidden: true,
    onchange: () => { const f = input.files[0]; input.value = ""; if (f) importSheet(moduleId, f); } });
  return h("section", { class: "ed-section ed-sheet" }, h("h2", {}, "Work in a spreadsheet"),
    h("p", { class: "ed-hint" }, "Download the terms, change them in Excel (or give the file to someone who knows the subject), add rows for new terms, and import the file again. Only the cells that changed change the terms."),
    h("div", { class: "ed-actions" },
      h("button", { class: "ed-btn", type: "button", onclick: () => downloadSheet(moduleId) }, icon("download"), "Download for Excel"),
      h("button", { class: "ed-btn link", type: "button", onclick: () => downloadSheet(moduleId, "csv") }, "or as CSV"),
      canWrite ? h("button", { class: "ed-btn", type: "button", onclick: () => input.click() }, icon("upload"), "Import a spreadsheet…") : null, input));
}

async function importSheet(moduleId, file) {
  if (isDirty()) return saveFirst();
  let plan, sentence;
  try {
    const [sheet, { readTable }] = await Promise.all([load("sheet"), load("workbook")]);
    sentence = sheet.sentence;
    plan = sheet.planImport(V, await readTable(new Uint8Array(await file.arrayBuffer())), moduleId);
  } catch (e) {
    return notice(`Could not read ${file.name}: ${e.message}`, true);
  }
  const dlg = $("#ed-dialog");
  const close = h("button", { class: "ed-btn", type: "button", onclick: () => dlg.close() }, plan.problems.length || !plan.items.length ? "Close" : "Cancel");
  const parts = [h("h2", {}, `Import ${file.name}`)];
  if (plan.notes.length) parts.push(h("ul", { class: "small muted" }, plan.notes.map((n) => h("li", {}, n))));
  const list = (xs) => h("ul", { class: "ed-import" }, xs.slice(0, 60).map((x) => h("li", {}, x)), xs.length > 60 ? h("li", { class: "muted" }, `and ${xs.length - 60} more`) : null);
  if (plan.problems.length) {
    parts.push(h("p", {}, "Nothing was imported. Fix these rows in the sheet and import it again:"), list(plan.problems), h("div", { class: "ed-actions" }, close));
  } else if (!plan.items.length) {
    parts.push(h("p", {}, `No changes: the sheet's ${plan.unchanged} terms are as they are now.`), h("div", { class: "ed-actions" }, close));
  } else {
    const what = plan.message.replace(/^Import a spreadsheet: /, "");
    const apply = h("button", { class: "ed-btn primary", type: "button", onclick: async () => {
      busy(apply, "Saving…");
      await commitAll(plan.changes, plan.message, `Imported: ${what}.`);
    } }, `Import: ${what}`);
    parts.push(h("p", {}, `${what[0].toUpperCase()}${what.slice(1)}:`), list(plan.items.map(sentence)),
      h("p", { class: "small muted" }, B.kind === "github"
        ? "This is saved as one change in your draft. Submit your changes for review when you're done; reviewers see each term's changes."
        : "The terms' files in your project folder are changed. Commit them on a branch and open a pull request, as usual."),
      h("div", { class: "ed-actions" }, apply, close));
  }
  dlg.replaceChildren(...parts);
  if (!dlg.open) dlg.showModal();
}
