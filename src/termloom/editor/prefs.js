// Each person's choices, kept in this browser: how dense the rows are, and the pictures.

import { renderTree, route } from "./nav.js";
import { O, S, V } from "./state.js";
import { h, MOD, toast } from "./ui.js";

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
