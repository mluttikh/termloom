// The head of a module's page and its views: its name, the row of views, and More actions.

import { askReplace } from "./bulkview.js";
import { go } from "./nav.js";
import { download, moreMenu } from "./parts.js";
import { quickAdd } from "./quickaddview.js";
import { columnHelp, exportSheet } from "./sheet.js";
import { canWrite, hasOntology, lastHash, moduleOf, patterns, S, side, V } from "./state.js";
import { $, h } from "./ui.js";
import { toCsv, writeXlsx } from "./workbook.js";

const MODULE_VIEWS = [["module", "Overview"], ["table", "Table"], ["board", "Board"], ["map", "Map"]];

/** The head of every view of a module (its overview, table, board and map): its name, a line under it, the
 * views to switch between (just above what they show), + New term and More actions with the rest of what
 * can be done to the module. One place for each, so the sidebar and the pages need no rows of buttons. */
export function moduleHead(id, view, sub = null) {
  const m = moduleOf(id);
  const href = (k) => `#${k}=${encodeURIComponent(id)}${k === "map" && side === "ontology" ? "&classes" : ""}`;
  return h("header", { class: "ed-mod-head" },
    h("h1", {}, m.title || id),
    sub ? h("p", { class: "ed-sub" }, sub) : null,
    h("div", { class: "ed-mod-bar" },
      h("nav", { class: "ed-viewswitch", "aria-label": `Views of ${m.title || id}` }, MODULE_VIEWS.map(([k, label]) =>
        h("a", { href: href(k), class: k === view ? "on" : null, "aria-current": k === view ? "page" : null }, label))),
      h("span", { class: "ed-spacer" }),
      canWrite ? h("button", { class: "ed-btn primary", type: "button", onclick: () => quickAdd({ module: id }) }, "+ New term") : null,
      moreMenu(moduleActions(id))));
}

/** What can be done to a module besides adding a term: More actions in its head (and the palette has them too). */
function moduleActions(id) {
  const importSheet = () => {
    const pick = () => $("#ed-content .ed-sheet input[type=file]")?.click();
    if (lastHash === `module=${id}`) pick(); else { go(`module=${id}`); setTimeout(pick, 50); }
  };
  return [
    canWrite ? { label: "New group of terms", run: () => go(`newgroup=${id}`) } : null,
    { label: "Match with other vocabularies", run: () => go(`mapping=${id}`) },
    canWrite ? { label: "Find and replace…", run: () => askReplace(id) } : null,
    { label: "Download for Excel", run: () => download(`${id}.xlsx`, writeXlsx(exportSheet(V, [id]), columnHelp(S)), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") },
    { label: "Download as CSV", run: () => download(`${id}.csv`, toCsv(exportSheet(V, [id])), "text/csv;charset=utf-8") },
    canWrite ? { label: "Import a spreadsheet…", run: importSheet } : null,
    ...(canWrite ? [...patterns.values()].filter((x) => x.pattern && (x.pattern.creates === "term" || hasOntology(id)))
      .map(({ pattern: pt }) => ({ label: `New from a pattern: ${pt.title}`, run: () => go(`pattern=${encodeURIComponent(pt.id)}&in=${id}`) })) : []),
  ];
}
