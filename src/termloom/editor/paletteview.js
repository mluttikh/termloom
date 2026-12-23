// The command palette (find or do), the keyboard shortcuts and the tips that teach them.

import { articleHits } from "./articleview.js";
import { askDeprecate, askMerge, askMoveBranch, askRename, askReplace } from "./bulkview.js";
import { showChanges } from "./changesview.js";
import { filterRows, queryOrder, readView } from "./facets.js";
import { rank, reason } from "./find.js";
import { readingKey, recentName, recentlyOpened } from "./pageview.js";
import { E } from "./shared.js";
import { columnHelp, exportSheet } from "./sheet.js";
import { writeXlsx } from "./workbook.js";
import { openSidebar } from "./sidebar.js";
import { download } from "./tableview.js";
import { askDelete, quickAdd, updateFormState } from "./termview.js";
import { $, h, markActive, toast } from "./ui.js";

// -- command palette and keyboard shortcuts --------------------------------------------------------------

const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
export const MOD = MAC ? "⌘" : "Ctrl+";

/** Everything the editor can do from where you are, for the palette (and its shortcuts). */
/** Everything the palette can do from here: {title, run, keys, also, rare}. `also`: the words people use for it
 * ("retire" for Deprecate, "synonym" for Other names), so it is found by what they want to do; `rare`: shown
 * only when typed for, so the list without a search holds what is used most. */
function actions() {
  const list = [];
  const add = (title, run, keys = "", when = true, { also = "", rare = false } = {}) => { if (when) list.push({ title, run, keys, also, rare }); };
  const form = E.editor && E.editor.file && !E.editor.onto ? E.editor.form : null; // the term form (not the table)
  const item = E.editor && E.editor.file && E.editor.onto ? E.editor.form : null;
  const reading = readingKey(); // in Read mode
  if (E.editor && E.editor.saveBtn && !E.editor.readOnly) add(form && form.isNew ? "Add this term" : "Save", E.saveOpen, `${MOD}S`, true, { also: "store keep commit" });
  if (reading && E.canWrite && $(".ed-page-bar .ed-btn.primary")) add("Edit this page", () => $(".ed-page-bar .ed-btn.primary").click(), "E", true, { also: "change modify form" });
  const term = form && !form.isNew ? form : reading && E.V.terms.has(reading) ? E.V.terms.get(reading) : null;
  if (term && E.canWrite) { // straight to a field of the term's form
    const fieldAction = (title, key, also) => add(title, () => toField(term.iri, key), "", true, { also, rare: true });
    fieldAction("Change the broader term", "broader", "parent move under hierarchy kind of");
    fieldAction("Change the other names", "synonyms", "synonym alias abbreviation alternative altlabel spelling");
    fieldAction("Change the definition", "definition", "description meaning explain");
    fieldAction("Change the status", "status", "approve approved draft publish");
    fieldAction("Change the experts", "experts", "owner contact who to ask person people");
  }
  if (term) { // in its form, or read: then the form opens first (as More actions does)
    const inIt = form ? (run) => run : (run) => E.inForm(term.iri, run);
    if (form) add("Show the Turtle of this term", showSource, "", true, { also: "source rdf ttl code file", rare: true });
    add("Add a narrower term", () => quickAdd({ module: term.module, broader: [term.iri] }), "", E.canWrite, { also: "child sub-term below under" });
    add("Merge this term into another…", inIt(askMerge), "", E.canWrite, { also: "duplicate combine same", rare: true });
    add("Deprecate this term…", inIt(askDeprecate), "", E.canWrite && !["deprecated", "withdrawn"].includes(E.V.terms.get(term.iri)?.status), { also: "retire obsolete outdated replace replaced", rare: true });
    add("Move this term with its narrower terms…", inIt(askMoveBranch), "", E.canWrite && E.S.modules.length > 1, { also: "branch relocate another module", rare: true });
    add("Change the identifier of this term…", inIt(askRename), "", E.canWrite && !["deprecated", "withdrawn"].includes(E.V.terms.get(term.iri)?.status), { also: "rename id iri slug address", rare: true });
    add("Delete this term…", inIt(askDelete), "", E.canWrite, { also: "remove erase", rare: true });
    add("View this term on the website", () => window.open(E.termUrl(E.V.terms.get(term.iri)?.id || ""), "_blank", "noopener"), "", true, { also: "published page open", rare: true });
  }
  if (item && !item.isNew) add(`Show the Turtle of this ${E.what(E.O.items.get(item.iri)?.kind)}`, showSource, "", true, { also: "source rdf ttl code file", rare: true });
  const title = E.moduleTitle(E.module);
  add(`New term in ${title}`, () => quickAdd({ module: E.module }), "N", E.canWrite, { also: "add create concept" });
  add(`New term in ${title}, with every field`, () => E.go(`new=${E.module}`), "", E.canWrite, { also: "add create concept full form", rare: true });
  add(`New group of terms in ${title}`, () => E.go(`newgroup=${E.module}`), "", E.canWrite, { also: "add create collection skos:Collection list", rare: true });
  for (const [, { pattern: pt }] of E.patterns) if (pt) add(`New from a pattern: ${pt.title}`, () => E.go(`pattern=${encodeURIComponent(pt.id)}&in=${E.module}`), "", E.canWrite, { also: "add create template", rare: true });
  add(`${title}: overview and stage`, () => E.go(`module=${E.module}`), "", true, { also: "module progress" });
  add(`${title}: table view`, () => E.go(`table=${E.module}`), "", true, { also: "spreadsheet grid bulk many all terms list" });
  add(`${title}: board`, () => E.go(`board=${E.module}`), "", true, { also: "kanban status columns" });
  add(`${title}: match with other vocabularies`, () => E.go(`mapping=${E.module}`), "", true, { also: "mapping map link align exact close skos", rare: true });
  add(`${title}: find and replace…`, () => askReplace(E.module), "", E.canWrite, { also: "rename search bulk change", rare: true });
  add(`${title}: download for Excel`, () => download(`${E.module}.xlsx`, writeXlsx(exportSheet(E.V, [E.module]), columnHelp(E.S)), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"), "", true, { also: "export xlsx spreadsheet save", rare: true });
  add(`${title}: import a spreadsheet…`, () => { E.go(`module=${E.module}`); setTimeout(() => $("#ed-content .ed-sheet input[type=file]")?.click(), 50); }, "", E.canWrite, { also: "upload xlsx csv excel load", rare: true });
  add(`${title}: ontology`, () => E.go(`onto=${E.module}`), "", E.hasOntology(E.module), { also: "classes properties owl" });
  add(`${title}: map of the classes`, () => E.go(`graph=${E.module}`), "", E.hasOntology(E.module), { also: "graph diagram picture", rare: true });
  add("New class", () => E.go(`newclass=${E.module}`), "", E.canWrite && E.hasOntology(E.module), { also: "add create owl", rare: true });
  add("New property", () => E.go(`newproperty=${E.module}`), "", E.canWrite && E.hasOntology(E.module), { also: "add create relation attribute owl", rare: true });
  add("New individual", () => E.go(`newindividual=${E.module}`), "", E.canWrite && E.O.classes().length > 0, { also: "add create instance example", rare: true });
  add(E.S.mode === "local" ? "New module…" : "Ask for a new module…", E.newModuleDialog, "", E.canAddModule(), { also: "add create", rare: true });
  add("Workspace: what needs doing", () => E.go(""), "", true, { also: "home start dashboard to do todo" });
  add("Find and filter every term, class and property", () => E.go("facets="), "", true, { also: "search facets list all query" });
  add("Rules for terms: how many of each field a term may have", () => E.go("rules"), "", true, { also: "required fields limits cardinality shapes", rare: true });
  add("Your changes", showChanges, "", !!E.B, { also: "changed diff undo pending commit" });
  add("Review room: proposed changes waiting for a review", () => E.go("review"), "", !!(E.B && E.B.proposals), { also: "approve pull request proposal" });
  add("Filter the tree in the sidebar", () => openSidebar($("#ed-search")), "", true, { also: "narrow sidebar browse", rare: true });
  for (const m of E.S.modules) if (m.id !== E.module) add(`Go to module ${m.title}`, () => E.go(`module=${m.id}`), "", true, { rare: true });
  add("Keyboard shortcuts", showShortcuts, "?", true, { also: "keys hotkeys help" });
  add("Settings", () => E.go("settings"), "", true, { also: "preferences options configuration ontology.yaml yaml density compact comfortable" });
  add(E.compact() ? "Comfortable rows" : "Compact rows: more terms on the screen", () => E.setDensity(!E.compact()), "", true, { also: "density dense spacing tight small", rare: true });
  add(E.essentials() ? "Full view: every field and action" : "Essentials view: fewer fields and actions", () => E.setView(!E.essentials()), "", true, { also: "simple simpler advanced expert basic view mode", rare: true });
  add("What's hidden in Essentials", E.whatsHidden, "", E.essentials(), { also: "hidden missing where", rare: true });
  if (window.termloomTheme && !window.termloomTheme.locked) {
    const theme = window.termloomTheme();
    add("Theme: light mode", () => window.termloomTheme("light"), "", theme !== "light", { also: "colours appearance", rare: true });
    add("Theme: dark mode", () => window.termloomTheme("dark"), "", theme !== "dark", { also: "colours appearance night", rare: true });
    add("Theme: light or dark mode as your computer is set", () => window.termloomTheme(""), "", theme !== "", { also: "colours appearance system", rare: true });
  }
  add("Sign in", () => E.go("signin"), "", !E.B && E.S.mode !== "local", { also: "log in login github token" });
  return list;
}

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

/** An action found by what was typed: every word in its title, or in the words people use for it (then the
 * word that matched is shown). Without a search, the rare ones aren't listed. */
function matchAction(a, q) {
  if (!q) return a.rare ? null : a;
  const words = q.split(/\s+/);
  const title = a.title.toLowerCase();
  if (words.every((w) => title.includes(w))) return a;
  const also = `${title} ${a.also}`;
  if (!words.every((w) => also.includes(w))) return null;
  const said = a.also.split(" ").find((x) => words.some((w) => x.startsWith(w)));
  return { ...a, sub: said ? `for “${said}”` : "" };
}

/** A field of a term's form, from the palette: the form opened (from Read mode), its section unfolded, the
 * field focused. */
function toField(iri, key) {
  const focus = () => {
    const el = document.querySelector(`.ed-form [data-field="${key}"]`);
    if (!el) return;
    const box = el.closest("details"); if (box) box.open = true;
    el.scrollIntoView({ block: "center" });
    el.querySelector("input, textarea, select")?.focus({ preventScroll: true });
  };
  if (E.editor && E.editor.form && E.editor.form.iri === iri) return focus();
  E.inForm(iri, focus)();
}

function showSource() {
  const box = E.editor && E.editor.sourceBox;
  if (!box) return;
  box.open = true;
  updateFormState();
  box.scrollIntoView({ block: "start", behavior: "smooth" });
}

function showShortcuts() {
  E.dialog(h("h2", {}, "Keyboard shortcuts"),
    h("table", { class: "ed-keys" }, h("tbody", {}, [
      [`${MOD}K`, "Find a term, class or action"], [`${MOD}S`, "Save the open form"], ["/", "Find a term, class or action"],
      ["N", "New term in this module"], ["E", "Edit the page you're reading"], ["J / K", "The next or previous item of the Inbox"],
      ["?", "These shortcuts"], ["Esc", "Close a dialog"],
    ].map(([k, t]) => h("tr", {}, h("td", {}, h("kbd", {}, k)), h("td", {}, t))))),
    h("div", { class: "ed-actions" }, E.closeButton("Close")));
}

const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

export function shortcut(e) {
  const mod = MAC ? e.metaKey : e.ctrlKey;
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); return openPalette(); }
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") {
    if (E.editor && E.editor.saveBtn && !E.editor.readOnly) { e.preventDefault(); E.saveOpen(); }
    return;
  }
  if (mod || e.altKey || typing(document.activeElement) || document.querySelector("dialog[open]")) return;
  if (e.key === "/") { e.preventDefault(); openPalette(); } // as on the website: / finds
  else if (e.key === "?") { e.preventDefault(); showShortcuts(); }
  else if (e.key === "n" && E.canWrite && E.side === "terms") { e.preventDefault(); quickAdd({ module: E.module }); }
  else if (e.key === "e" && !E.editor && $(".ed-page-bar .ed-btn.primary")) { e.preventDefault(); $(".ed-page-bar .ed-btn.primary").click(); }
  else if ((e.key === "j" || e.key === "k") && $(".ed-inbox")) {
    const links = [...document.querySelectorAll(".ed-inbox details[open] .ed-inbox-open")];
    if (!links.length) return;
    e.preventDefault();
    const at = links.indexOf(document.activeElement);
    links[at < 0 ? 0 : Math.max(0, Math.min(links.length - 1, at + (e.key === "j" ? 1 : -1)))].focus();
  }
}

export function openPalette() {
  const dlg = $("#ed-palette");
  if (dlg.open) return dlg.close();
  const input = h("input", { class: "ed-input", type: "search", placeholder: "Find a term, class or action…", "aria-label": "Find a term, class or action", autocomplete: "off",
    role: "combobox", "aria-controls": "ed-palette-list", "aria-expanded": "true" });
  const listEl = h("ul", { id: "ed-palette-list", role: "listbox" });
  let hits = [];
  let active = 0;
  const run = (hit) => { dlg.close(); hit.run(); };
  const draw = () => {
    const raw = input.value.trim();
    const onlyActions = raw.startsWith("/");
    const q = (onlyActions ? raw.slice(1) : raw).trim().toLowerCase();
    const acts = actions().map((a) => matchAction(a, q)).filter(Boolean);
    const why = (x) => (reason(x) ? ` · ${reason(x)}` : "");
    const find = q && !onlyActions;
    const terms = find ? E.V.find(q, 8).map((x) => ({ title: E.V.label(x.key), sub: `term · ${E.moduleTitle(E.V.terms.get(x.key).module)}${why(x)}`, run: () => E.go(`term=${encodeURIComponent(E.V.terms.get(x.key).id)}`) })) : [];
    const items = find ? E.O.find(q, { limit: 6, external: false }).map((x) => ({ title: E.O.name(x.key), sub: `${E.what(E.O.items.get(x.key).kind)} · ${E.moduleTitle(E.O.items.get(x.key).module)}${why(x)}`, run: () => E.go(E.itemHref(x.key).slice(1)) })) : [];
    const byId = new Map(E.S.modules.map((m) => [m.id, m]));
    const mods = find ? rank(q, E.S.modules.map((m) => [m.id, [m.title], m.id, ""]), (id) => byId.get(id).title, 3).map((x) => byId.get(x.key))
      .map((m) => ({ title: m.title, sub: `module · ${(m.stageLabel || m.stage || "").toLowerCase()}`, run: () => E.go(`module=${m.id}`) })) : [];
    const saved = find ? rank(q, [...E.views].map(([p, t]) => [p, [readView(t)?.title || p], p, readView(t)?.description || ""]),
      (p) => readView(E.views.get(p))?.title || p, 3).map((x) => ({ title: readView(E.views.get(x.key))?.title || x.key, sub: "saved view", run: () => E.go(`view=${encodeURIComponent(x.key)}`) })) : [];
    const recent = q ? [] : recentlyOpened().slice(0, 5).map((v) => ({ title: recentName(v), sub: "opened recently", run: () => E.go(E.pageHash(v)) }));
    const articles = find ? articleHits(q) : [];
    // Terms and classes first; a module only when its name is what was typed, else after them.
    const exact = mods.filter((m) => m.title.toLowerCase() === q);
    hits = [...recent, ...exact, ...terms, ...items, ...saved, ...articles, ...mods.filter((m) => !exact.includes(m)), ...acts].slice(0, 16);
    if (find) { // the way on to every match, with filters
      const all = filterRows(E.currentRows(null), {}, queryOrder(E.V, E.O, raw)).length; // as Find and filter counts them
      if (all) hits.push({ title: `See all ${all} in Find and filter`, sub: "with filters by module, status, kind and problems", run: () => E.go(E.facetHash({ query: raw })) });
    }
    active = Math.min(active, Math.max(hits.length - 1, 0));
    listEl.replaceChildren(...hits.map((x, n) => h("li", { role: "option", class: n === active ? "active" : null, "aria-selected": String(n === active),
      onmousedown: (e) => { e.preventDefault(); run(x); } },
      h("span", {}, x.title), x.sub || x.keys ? h("span", { class: "ed-palette-end" }, x.sub ? h("small", { class: "muted" }, x.sub) : null, x.keys ? h("kbd", {}, x.keys) : null) : null)));
    if (!hits.length) listEl.replaceChildren(h("li", { class: "muted", role: "presentation" }, "Nothing found."));
    markActive(input, listEl, active);
  };
  input.addEventListener("input", () => { active = 0; draw(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!hits.length) return;
      active = (active + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length;
      markActive(input, listEl, active);
      listEl.children[active]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && hits[active]) { e.preventDefault(); run(hits[active]); }
    else if (e.key === "Escape") { e.preventDefault(); dlg.close(); } // a search box would only empty itself first
  });
  dlg.replaceChildren(input, listEl, h("p", { class: "small muted" }, "Finds names, other names, identifiers and definitions, even with a typo, and what you want to do: try “retire” or “synonym”. Start with ", h("kbd", {}, "/"), " for actions only. ↑ ↓ to choose, Enter to open, Esc to close; ", h("kbd", {}, "?"), " shows all shortcuts."));
  dlg.onclick = (e) => { if (e.target === dlg) dlg.close(); };
  dlg.showModal();
  draw();
  input.focus();
}
