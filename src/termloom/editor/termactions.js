// The actions on a term in its menus. What they do loads when it is first asked for (bulkview.js): few people need it, and
// nobody often.

import { load } from "./loading.js";
import { copyLink } from "./parts.js";
import { canWrite, S, V } from "./state.js";
import { failed } from "./ui.js";

/** One of the dialogs of bulkview.js, as an action: later("askMerge").
 * @param {"askMerge" | "askDeprecate" | "askRename" | "askMove" | "askMoveTerm" | "askDelete" | "askReplace" | "askAddToGroup"} name */
export const later = (name) => (...args) => load("bulk").then((x) => /** @type {any} */ (x)[name](...args), (e) => failed("Could not open the panel", e));

/** Where what goes to a module that is being made waits, while the editor loads again (moduleview.js newModuleDialog). */
export const MOVE_KEY = "termloom-move";
/** Once the editor has loaded with the new module: go on with the move it was made for. */
export function takeUpMove() {
  let waiting = null;
  try { waiting = JSON.parse(sessionStorage.getItem(MOVE_KEY) || "null"); sessionStorage.removeItem(MOVE_KEY); } catch { /* private mode */ }
  if (waiting && canWrite && S.modules.some((m) => m.id === waiting.module)) later("askMove")(waiting.keys, waiting);
}

/** The actions on a term besides Save and Edit, for its More actions menu: wrap(run) turns an action that
 * needs the open form into one that works from where the menu is (Read mode opens the form first). */
export function termActions(v, wrap) {
  const t = V.terms.get(v);
  const live = t && !["deprecated", "withdrawn"].includes(t.status);
  return [
    canWrite ? { label: "Merge into another term…", run: wrap(later("askMerge")) } : null,
    canWrite && t && (S.modules.length > 1 || S.mode === "local") ? { label: "Move to another module…", run: wrap(later("askMoveTerm")) } : null,
    canWrite && live ? { label: "Deprecate…", run: wrap(later("askDeprecate")) } : null,
    canWrite && live ? { label: "Change identifier…", run: wrap(later("askRename")) } : null,
    { label: "Copy link", run: copyLink },
    canWrite ? { label: "Delete term…", run: wrap(later("askDelete")), danger: true } : null,
  ];
}
