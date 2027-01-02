// The actions on a term in its menus. What they do loads when it is first asked for (bulkview.js): few people need it, and
// nobody often.

import { load } from "./loading.js";
import { copyLink } from "./parts.js";
import { canWrite, S, V } from "./state.js";
import { failed } from "./ui.js";

/** One of the dialogs of bulkview.js, as an action: later("askMerge").
 * @param {"askMerge" | "askDeprecate" | "askRename" | "askMoveBranch" | "askDelete" | "askReplace" | "askAddToGroup"} name */
export const later = (name) => (...args) => load("bulk").then((x) => /** @type {any} */ (x)[name](...args), (e) => failed("Could not open the panel", e));

/** The actions on a term besides Save and Edit, for its More actions menu: wrap(run) turns an action that
 * needs the open form into one that works from where the menu is (Read mode opens the form first). */
export function termActions(v, wrap) {
  const t = V.terms.get(v);
  const live = t && !["deprecated", "withdrawn"].includes(t.status);
  return [
    canWrite ? { label: "Merge into another term…", run: wrap(later("askMerge")) } : null,
    canWrite && S.modules.length > 1 && V.childrenOf(v).some((k) => V.terms.get(k).module === t.module)
      ? { label: "Move with its narrower terms…", run: wrap(later("askMoveBranch")) } : null,
    canWrite && live ? { label: "Deprecate…", run: wrap(later("askDeprecate")) } : null,
    canWrite && live ? { label: "Change identifier…", run: wrap(later("askRename")) } : null,
    { label: "Copy link", run: copyLink },
    canWrite ? { label: "Delete term…", run: wrap(later("askDelete")), danger: true } : null,
  ];
}
