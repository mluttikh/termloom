// Each person's choices, kept in this browser: Essentials or Full view, how dense the rows are, and the pictures.

import { renderTree, route } from "./nav.js";
import { closeButton, dialog } from "./parts.js";
import { O, S, V } from "./state.js";
import { $, h, MOD, toast } from "./ui.js";

/** The terms, classes and individuals opened last (at most 8, newest first), kept in this browser per
 * vocabulary: the Workspace and the palette offer them, to go back to without searching. */
const RECENT = 8;

const recentKey = () => `termloom.editor.recent.${S.baseIri}`;

export function recentlyOpened() {
  try { return (JSON.parse(localStorage.getItem(recentKey())) || []).filter((v) => V.terms.has(v) || O.items.has(v)); } catch { return []; }
}

export function remember(v) {
  try { localStorage.setItem(recentKey(), JSON.stringify([v, ...recentlyOpened().filter((x) => x !== v)].slice(0, RECENT))); } catch { /* private mode */ }
}

export const recentName = (v) => (V.terms.has(v) ? V.label(v) : O.name(v));

/** A calm tip, once: after the third click on a button that has a shortcut, say the shortcut, and never again
 * (kept in this browser). Clicks from the keyboard (Enter on the button) don't count. */
export const TIPS_KEY = "termloom.editor.tips";

const TIPS = { new: ["N", "adds a term from anywhere in the editor"], edit: ["E", "edits the page you're reading"], save: [`${MOD}S`, "saves the open form"] };

export function slowWay(e, key) {
  if (!e || !e.detail || !TIPS[key]) return; // detail 0: not a mouse click
  let seen;
  try { seen = JSON.parse(localStorage.getItem(TIPS_KEY) || "{}"); } catch { seen = {}; }
  if (seen[key] === "told") return;
  seen[key] = (seen[key] || 0) + 1;
  if (seen[key] >= 3) { seen[key] = "told"; toast(`Tip: ${TIPS[key][0]} ${TIPS[key][1]}. ${MOD}K finds everything else.`); }
  try { localStorage.setItem(TIPS_KEY, JSON.stringify(seen)); } catch { /* private mode: no tips */ }
}

// -- Essentials or Full view: each person's choice, never automatic ---------------------------

/** Essentials shows what most people need to describe a term: its name and definition, connections, how to use
 * it, examples and status. It hides the parts below unless they hold something, and the structural actions say
 * "available in Full view" rather than going away. What's hidden lists them all; the palette still finds them.
 * Full, the default, shows everything. docs/contributing (Where things go) asks each new field or action to say
 * which view it is in. */
const VIEW_KEY = "termloom.editor.view";
export const essentials = () => { try { return localStorage.getItem(VIEW_KEY) === "essentials"; } catch { return false; } };
/** What Essentials hides: [its name, what it is, the section's title on the form (if it is one)]. */
export const ESSENTIALS_HIDES = [
  ["The tab to make a class", "For a term that data has to describe. When it has a class, the tab The class is there.", null],
  ["Used by", "What refers to the term: other terms, classes and data. Check it before changing what a term means.", "Used by"],
  ["Technical details", "The identifier, the file, and what it says that the form has no field for. Also the File tab beside the form.", "Technical details"],
  ["Module", "Moving a term to another module.", null],
  ["Merge, move a branch, change the identifier, delete", "The structural actions. They stay in More actions, marked \"Full view\", and say where to find them.", null],
];
export function setView(ess) {
  try { if (ess) localStorage.setItem(VIEW_KEY, "essentials"); else localStorage.removeItem(VIEW_KEY); } catch { /* private mode */ }
  route();
  toast(ess ? "Essentials view: fewer fields and actions. What's hidden says which." : "Full view: every field and action.",
    { action: { label: "Undo", run: () => setView(!ess) } });
}
/** The switch, for the Workspace's Your work. */
export function viewSwitch() {
  const ess = essentials();
  const b = (on, label) => h("button", { type: "button", class: on === ess ? "on" : "", "aria-pressed": String(on === ess), onclick: () => { if (on !== ess) setView(on); } }, label);
  return h("div", { class: "ed-view-switch" }, h("div", { class: "ed-tabs", role: "group", "aria-label": "View" }, b(false, "Full"), b(true, "Essentials")),
    h("p", { class: "muted small" }, ess ? ["Fewer fields and actions. ", h("button", { type: "button", class: "ed-btn link small", onclick: whatsHidden }, "What's hidden")]
      : "Every field and action. Essentials shows what most people need."));
}
/** Every feature Essentials hides, with what it is, and the way back. */
export function whatsHidden() {
  dialog(h("h2", {}, "What's hidden in Essentials"),
    h("p", {}, "Essentials shows a term's name and definition, connections, how to use it, examples and status. These are out of the way:"),
    h("dl", { class: "ed-hidden-list" }, ESSENTIALS_HIDES.flatMap(([name, what]) => [h("dt", {}, name), h("dd", {}, what)])),
    h("p", { class: "muted small" }, "A part that holds something for the open term still shows. The palette (", h("kbd", {}, `${MOD}K`), ") finds every action in both views."),
    h("div", { class: "ed-actions" }, h("button", { type: "button", class: "ed-btn primary", onclick: () => { $("#ed-dialog").close(); setView(false); } }, "Switch to Full view"), closeButton("Close")));
}
/** A structural action in Essentials: said, with the way to it, rather than left out. */
export const fullOnly = (what) => () => dialog(h("h2", {}, `${what}: in Full view`),
  h("p", {}, `${what} changes the structure of the vocabulary, so it is in Full view. The palette (${MOD}K) also finds it.`),
  h("div", { class: "ed-actions" }, h("button", { type: "button", class: "ed-btn primary", onclick: () => { $("#ed-dialog").close(); setView(false); } }, "Switch to Full view"), closeButton("Close")));

// -- density: Comfortable (the default) or Compact, each person's choice -----------------------------------

/** Compact puts more rows on the screen where people work through many terms: the tree, the table and the
 * board. Read mode and the forms stay as they are. Kept in this browser; set on the Settings screen. */
const DENSITY_KEY = "termloom.editor.density";
export const compact = () => { try { return localStorage.getItem(DENSITY_KEY) === "compact"; } catch { return false; } };
export function applyDensity() {
  if (compact()) document.documentElement.dataset.density = "compact"; else delete document.documentElement.dataset.density;
}
/** The Connections picture on a page: always (the default), or a Show the picture button, each person's choice. */
export const PICTURES_KEY = "termloom.editor.pictures";
export const picturesOnRequest = () => { try { return localStorage.getItem(PICTURES_KEY) === "request"; } catch { return false; } };
export function setDensity(on) {
  try { if (on) localStorage.setItem(DENSITY_KEY, "compact"); else localStorage.removeItem(DENSITY_KEY); } catch { /* private mode */ }
  applyDensity();
  renderTree(); // its rows are drawn at the new height
  route();
}
