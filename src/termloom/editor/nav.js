// Where things are in the editor: the address of each page, and going there. app.js draws the page for an address.

import { sourceAt } from "./sourcefiles.js";
import { load } from "./loading.js";
import { B, canWrite, editor, O, S, setState, V } from "./state.js";
import { failed, h, toast } from "./ui.js";

// What app.js draws with, so that a screen can ask for it without importing app.js or the other screens.
/** @type {{page: () => void, tree: () => void, changes: () => void, addTerm: (options: object) => void}} */
let draw = { page() {}, tree() {}, changes() {}, addTerm() {} };
export const setDrawing = (functions) => { draw = functions; };
/** Draw the page for the address again. */
export const route = () => draw.page();
/** Draw the sidebar's tree again, after the terms or what is open changed. */
export const renderTree = () => draw.tree();
/** Open Your changes. */
export const showChanges = () => draw.changes();
/** Open the panel that adds a term (quickaddview.js). */
export const addTerm = (options) => (S.modules.length ? draw.addTerm(options) : go("start=words"));

/** Whether this person may change the vocabulary. If not, it shows how they could: without a sign-in, the sign-in
 * page; signed in without the right to change it, a message. Every way to start adding something asks it first, so
 * nobody fills in a form that can't be saved. */
export function mayChange() {
  if (B && canWrite) return true;
  if (!B && S.mode !== "local") go("signin");
  else toast("You can't change this vocabulary.");
  return false;
}

export function go(hash) {
  if (location.hash.slice(1) === hash) route();
  else location.hash = hash;
}

/** The address of an entity's page in the editor (without a mode: the person's choice applies). */
export function pageHash(v) {
  if (V.terms.has(v)) return `term=${encodeURIComponent(V.terms.get(v).id)}`;
  if (V.groups.has(v)) return `group=${encodeURIComponent(V.groups.get(v).id)}`;
  const source = sourceAt(S, v);
  if (source) return source.record ? hashOfSource(source.key).slice(1) : "";
  const item = O.items.get(v);
  return item ? `${item.kind === "individual" ? "individual" : "class"}=${encodeURIComponent(item.id)}` : "";
}

/** The address of a source's page in the editor. */
export const hashOfSource = (key) => `#source=${encodeURIComponent(key)}`;

/** An action on a term chosen in Read mode that needs its form (merge, deprecate…): open the form, then run it. */
export function inForm(v, run) {
  return () => { setState({ pendingAction: run }); go(`${pageHash(v)}&edit`); };
}

/** How the editor draws page.js's pages and sections: links go to the editor's own pages. */
export const pageCtx = () => ({ V, O, href: (k) => { const x = pageHash(k); return x ? `#${x}` : null; }, home: null });

/** On a form: back to the page. */
export const readLink = (v) => h("a", { href: `#${pageHash(v)}&read`, class: "small", title: "The page, as on the website" }, "Read");

/** The address of a term's page on the website. */
export const termUrl = (id) => (S.siteUrl ? `${S.siteUrl}c/${id}.html` : `../c/${id}.html`);
export const facetHash = (state) => `facets=${encodeURIComponent(JSON.stringify(state))}`;
export const itemHref = (v) => (O.items.has(v) ? `#${O.items.get(v).kind === "individual" ? "individual" : "class"}=${encodeURIComponent(O.items.get(v).id)}` : null);

let pageKey = null; // the entity Read mode showed last
export const setReading = (key) => { pageKey = key; };

/** The entity open in Read mode, or null: for the palette's actions on it and its place in the tree. */
export function readingKey() {
  if (editor || !pageKey) return null;
  const at = `#${pageHash(pageKey)}`;
  return location.hash === at || location.hash.startsWith(`${at}&`) ? pageKey : null;
}

/** New module…: its dialog comes with the module's page, which loads when it is first needed. `move`: what to move to it afterwards
 * (bulkview.js askMove).
 * @param {{keys: string[], narrower: boolean, classes: boolean} | null} [move] */
export const newModule = (move = null) => load("module").then((x) => x.newModuleDialog(move), (e) => failed("Could not open the panel", e));
