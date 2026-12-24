// The editors of the data: a link that opens a table or column there. One that runs on this computer beside `termloom edit`
// (beside.py) goes first, and its link appears once it answers, also when it is started later. Else the one on the data's
// website, if its manifest names it (data.py).

import { B, dataUse } from "./state.js";
import { h } from "./ui.js";

const FRESH = 5000; // ms an answer is kept, as a page asks once per link
let asked = null, at = 0;

/** The editors on websites, by data source: {source: {open: template}}. */
const online = () => Object.fromEntries((dataUse || []).filter((d) => d.open).map((d) => [d.name, { open: d.open }]));

/** The editors that run now, in the same way. None in the editor on GitHub. */
function running() {
  if (!B || B.kind !== "local") return Promise.resolve({});
  if (!asked || Date.now() - at > FRESH) {
    at = Date.now();
    asked = B.beside().catch(() => ({}));
  }
  return asked;
}

/** A URI template with its variables filled in: the simple kind ({place}) of RFC 6570. */
export const expand = (template, values) => template.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(values[k] ?? ""));

/** The editor of a data source, or nothing. */
export const besideOf = async (source) => ({ ...online(), ...(await running()) })[source];

async function fill(slots) {
  for (const slot of slots) {
    const { source, place } = slot.dataset;
    const there = await besideOf(source);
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
