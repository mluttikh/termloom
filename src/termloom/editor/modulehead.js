// The head of a module's page and its views: its name, the row of views, and More actions.

import { later } from "./termactions.js";
import { addTerm, facetHash, go } from "./nav.js";
import { moreMenu } from "./parts.js";
import { downloadSheet } from "./sheetview.js";
import { canWrite, hasOntology, lastHash, moduleOf, moduleTitle, patterns, S } from "./state.js";
import { $, h } from "./ui.js";

const MODULE_VIEWS = [["module", "Overview"], ["table", "Table"], ["board", "Board"]];

/** The head of every view of a module (its overview, table and board): its name, a line under it, the
 * views to switch between (just above what they show), + New term and More actions with the rest of what
 * can be done to the module. One place for each, so the sidebar and the pages need no rows of buttons. */
export function moduleHead(id, view, sub = null) {
  const m = moduleOf(id);
  const href = (k) => `#${k}=${encodeURIComponent(id)}`;
  return h("header", { class: "ed-mod-head" },
    h("h1", {}, m.title || id),
    sub ? h("p", { class: "ed-sub" }, sub) : null,
    h("div", { class: "ed-mod-bar" },
      h("nav", { class: "ed-viewswitch", "aria-label": `Views of ${m.title || id}` }, MODULE_VIEWS.map(([k, label]) =>
        h("a", { href: href(k), class: k === view ? "on" : null, "aria-current": k === view ? "page" : null }, label))),
      h("span", { class: "ed-spacer" }),
      canWrite ? h("button", { class: "ed-btn primary", type: "button", onclick: () => addTerm({ module: id }) }, "+ New term") : null,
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
    canWrite && (S.modules.length > 1 || S.mode === "local") ? { label: "Move terms to another module…",
      run: () => go(facetHash({ title: `${moduleTitle(id)}: all terms`, filters: { module: [id], kind: ["term"] } })) } : null,
    canWrite ? { label: "Find and replace…", run: () => later("askReplace")(id) } : null,
    canWrite ? { label: "Rename, join or remove the module…", run: () => go("reorganise") } : null,
    { label: "Download for Excel", run: () => downloadSheet(id) },
    { label: "Download as CSV", run: () => downloadSheet(id, "csv") },
    canWrite ? { label: "Import a spreadsheet…", run: importSheet } : null,
    ...(canWrite ? [...patterns.values()].filter((x) => x.pattern && (x.pattern.creates === "term" || hasOntology(id)))
      .map(({ pattern: pt }) => ({ label: `New from a pattern: ${pt.title}`, run: () => go(`pattern=${encodeURIComponent(pt.id)}&in=${id}`) })) : []),
  ];
}
