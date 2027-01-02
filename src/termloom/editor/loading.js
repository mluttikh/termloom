// The parts of the editor that load when they are first needed: the screens most visits don't open, and the libraries
// for articles and spreadsheets. Every other file loads before the first screen, so this is the only place with import():
// a file named here must not be imported by one that loads at the start (tests/test_editor_loading.py).
//
//   load(name)        a promise of the part's functions
//   loaded(name)      them, or null while it isn't loaded yet
//   loadRest(names)   load these too, one after another, while nothing else happens

const PARTS = {
  article: () => import("./articleview.js"),
  articles: () => import("./articles.js"), // Markdown and formulas
  bulk: () => import("./bulkview.js"), // merge, deprecate, another identifier, move, replace words, delete
  board: () => import("./boardview.js"),
  changes: () => import("./changesview.js"), // your changes, and submitting them
  group: () => import("./groupview.js"), // the form of a group of terms
  mapping: () => import("./mappingview.js"),
  module: () => import("./moduleview.js"), // a module's page, and making a new one
  ontology: () => import("./ontologyview.js"),
  part: () => import("./partview.js"), // one part of a term's page, edited in place
  pattern: () => import("./patternsview.js"), // the form of a pattern: several terms and classes at once
  quickadd: () => import("./quickaddview.js"), // opened by nav.js addTerm
  reorganise: () => import("./reorganiseview.js"), // rename, join and remove modules, and the way to the other such actions
  replaced: () => import("./replacedview.js"), // what still rests on a source that was replaced
  review: () => import("./reviewroomview.js"),
  rules: () => import("./termrulesview.js"),
  second: () => import("./secondview.js"), // a word's other view, when it has no class or term yet
  settings: () => import("./settingsview.js"),
  sheet: () => import("./sheet.js"),
  sheets: () => import("./sheetview.js"), // download and import a sheet
  source: () => import("./sourceview.js"), // the project's sources: the list, and the form of one
  start: () => import("./startview.js"), // a project without modules
  suggestion: () => import("./suggestionview.js"), // a reader's suggestion, to accept or decline
  table: () => import("./tableview.js"),
  term: () => import("./termview.js"),
  workbook: () => import("./workbook.js"),
};
/** @typedef {typeof PARTS} Parts */

/** @type {Record<string, any>} */
const have = {};
/** @type {Record<string, any>} */
const asked = {};

/** @template {keyof Parts} K @param {K} name @returns {Awaited<ReturnType<Parts[K]>> | null} */
export const loaded = (name) => have[name] || null;

/** @template {keyof Parts} K @param {K} name @returns {ReturnType<Parts[K]>} */
export function load(name) {
  asked[name] ||= PARTS[name]().then((x) => (have[name] = x), (e) => {
    asked[name] = null; // so that it is asked for again the next time
    console.error(e);
    throw new Error("a part of the editor couldn't be loaded. Check your connection, then reload the page");
  });
  return asked[name];
}

/** So that a screen opens at once, and a page left open while the website is built again has all its files from one
 * version. What can't be loaded now is asked for again when it is opened.
 * @param {(keyof Parts)[]} names */
export async function loadRest(names) {
  const quiet = () => new Promise((go) => { typeof requestIdleCallback === "function" ? requestIdleCallback(go, { timeout: 2000 }) : setTimeout(go, 200); });
  for (const name of names) {
    await quiet();
    await load(name).catch(() => {});
  }
}
