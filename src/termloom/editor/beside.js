// The editors of the data, when they run on this computer beside `termloom edit` (beside.py): a link that opens a table
// or column there. It appears once its editor answers, also when that is started later.

import { B } from "./state.js";
import { h } from "./ui.js";

const FRESH = 5000; // ms an answer is kept, as a page asks once per link
let asked = null, at = 0;

/** The editors that run now, by data source: {source: {open: template}}. None in the editor on GitHub. */
function editors() {
  if (!B || B.kind !== "local") return Promise.resolve({});
  if (!asked || Date.now() - at > FRESH) {
    at = Date.now();
    asked = B.beside().catch(() => ({}));
  }
  return asked;
}

/** A URI template with its variables filled in: the simple kind ({place}) of RFC 6570. */
export const expand = (template, values) => template.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(values[k] ?? ""));

async function fill(slots) {
  const found = await editors();
  for (const slot of slots) {
    const { source, place } = slot.dataset;
    const there = found[source];
    // One tab per editor: opening the next column goes there too.
    slot.replaceChildren(...(there ? [" ", h("a", { href: expand(there.open, { place }), target: `termloom-${source}`, class: "small",
      title: `Open ${place} in the editor of ${source}` }, "Open")] : []));
  }
}

/** Where the link to a table or column in its own editor comes, if that runs. */
export function openBeside(source, place) {
  const slot = h("span", { class: "ed-beside", dataset: { source, place } });
  fill([slot]);
  return slot;
}

/** Look again when somebody comes back to this page: they may have started the other editor, or stopped it. */
if (typeof window !== "undefined") {
  window.addEventListener("focus", () => {
    const slots = document.querySelectorAll(".ed-beside");
    if (slots.length) fill(slots);
  });
}
