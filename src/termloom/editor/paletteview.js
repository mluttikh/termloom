// The command palette (find or do), the keyboard shortcuts and the tips that teach them.

import { articleHits } from "./articleparts.js";
import { currentRows } from "./checking.js";
import { filterRows, queryOrder, readView } from "./facets.js";
import { rank, reason } from "./find.js";
import { openTab } from "./inspectorview.js";
import { later } from "./termactions.js";
import { addTerm, facetHash, go, inForm, itemHref, pageHash, readingKey, showChanges, termUrl, newModule } from "./nav.js";
import { closeButton, dialog, goToField } from "./parts.js";
import { compact, recentlyOpened, recentName, setDensity } from "./prefs.js";
import { saveOpen } from "./saving.js";
import { load } from "./loading.js";
import { openSidebar } from "./sidebar.js";
import { aimOf, B, canAddModule, canWrite, editor, hasOntology, module, moduleTitle, O, patterns, S, side, V, views,
  what } from "./state.js";
import { $, failed, h, MAC, markActive, MOD } from "./ui.js";

// -- command palette and keyboard shortcuts --------------------------------------------------------------

/** The fields of a class's or property's form, for the palette and the search of Add: found by the standard name and by everyday words.
 * [data-field, name, everyday words, the kinds that have it (both kinds of property, when left out)].
 * @type {[string, string, string, string[]?][]} */
export const ITEM_FIELDS = [
  ["domain", "domain", "used for class subject source from who has it rdfs:domain"],
  ["range", "range", "links to value target datatype kind of value limits rdfs:range"],
  ["howMany", "cardinality: how many each side can have", "functional inverse functional at most one identifies number", ["object"]],
  ["characteristics", "characteristics", "transitive symmetric asymmetric reflexive irreflexive functional passes along both ways at most one"],
  ["superproperties", "superproperties", "subproperty of broader property kind of parent"],
  ["inverse", "inverse", "other direction opposite way round inverse of", ["object"]],
  ["sameProperties", "equivalent properties", "same as"],
  ["disjointProperties", "disjoint properties", "never together with"],
  ["chains", "property chains", "follows from implied by chain", ["object"]],
  ["superclasses", "superclasses", "subclass of kind of broader class parent hierarchy", ["class"]],
  ["equivalent", "equivalent classes", "exactly the same as", ["class"]],
  ["disjoint", "disjoint classes", "never overlaps with", ["class"]],
  ["divisions", "disjoint union", "divided into kinds partition", ["class"]],
  ["defined", "full definition", "equivalent class defined necessary sufficient", ["class"]],
  ["rules", "rules", "restrictions restriction exactly at least cardinality", ["class"]],
  ["keys", "keys", "identified by identifies unique haskey", ["class"]],
];

/** Everything the palette can do from here: {title, run, keys, also, rare}. `also`: the words people use for it
 * ("retire" for Deprecate, "synonym" for Other names), so it is found by what they want to do; `rare`: shown
 * only when typed for, so the list without a search holds what is used most. */
function actions() {
  const list = [];
  const add = (title, run, keys = "", when = true, { also = "", rare = false } = {}) => { if (when) list.push({ title, run, keys, also, rare }); };
  const form = editor && editor.file && !editor.onto ? editor.form : null; // the term form (not the table)
  const item = editor && editor.file && editor.onto ? editor.form : null;
  const reading = readingKey(); // in Read mode
  if (editor && editor.saveBtn && !editor.readOnly) add(form && form.isNew ? "Add this term" : "Save", saveOpen, `${MOD}S`, true, { also: "store keep commit" });
  if (reading && canWrite && $(".ed-page-bar .ed-btn.primary")) add("Edit this page", () => $(".ed-page-bar .ed-btn.primary").click(), "E", true, { also: "change modify form" });
  const term = form && !form.isNew ? form : reading && V.terms.has(reading) ? V.terms.get(reading) : null;
  if (term && canWrite) { // straight to a field of the term's form
    const fieldAction = (title, key, also) => add(title, () => toField(term.iri, key), "", true, { also, rare: true });
    fieldAction("Change the broader term", "broader", "parent move under hierarchy kind of");
    fieldAction("Change the other names", "synonyms", "synonym alias abbreviation alternative altlabel spelling");
    fieldAction("Change the definition", "definition", "description meaning explain");
    fieldAction("Change the status", "status", "approve approved draft publish");
    fieldAction("Change the experts", "experts", "owner contact who to ask person people");
  }
  if (term) { // in its form, or read: then the form opens first (as More actions does)
    const inIt = form ? (run) => run : (run) => inForm(term.iri, run);
    if (form) add("Show the file of this term, in Turtle", () => openTab("file"), "", true, { also: "source rdf ttl code technical", rare: true });
    add("Add a narrower term", () => addTerm({ module: term.module, broader: [term.iri] }), "", canWrite, { also: "child sub-term below under" });
    add("Merge this term into another…", inIt(later("askMerge")), "", canWrite, { also: "duplicate combine same", rare: true });
    add("Deprecate this term…", inIt(later("askDeprecate")), "", canWrite && !["deprecated", "withdrawn"].includes(V.terms.get(term.iri)?.status), { also: "retire obsolete outdated replace replaced", rare: true });
    add("Move this term to another module…", inIt(later("askMoveTerm")), "", canWrite && (S.modules.length > 1 || S.mode === "local"), { also: "branch narrower relocate refactor", rare: true });
    add("Change the identifier of this term…", inIt(later("askRename")), "", canWrite && !["deprecated", "withdrawn"].includes(V.terms.get(term.iri)?.status), { also: "rename id iri slug address", rare: true });
    add("Delete this term…", inIt(later("askDelete")), "", canWrite, { also: "remove erase", rare: true });
    add("View this term on the website", () => window.open(termUrl(V.terms.get(term.iri)?.id || ""), "_blank", "noopener"), "", true, { also: "published page open", rare: true });
  }
  const thing = item || (reading && O.items.has(reading) ? O.items.get(reading) : null); // a class or property: its form, or read
  if (thing && canWrite && !(item && editor.readOnly)) {
    for (const [key, name, also, kinds = ["object", "datatype"]] of ITEM_FIELDS) {
      if (kinds.includes(thing.kind)) add(`Change the ${name}`, () => toField(thing.iri, key), "", true, { also, rare: true });
    }
  }
  if (item) add(`Show the file of this ${what(item.kind)}, in Turtle`, () => openTab("file"), "", true, { also: "source rdf ttl code technical", rare: true });
  if (form || item) add("Show the page beside the form", () => openTab("page"), "", true, { also: "preview website look live", rare: true });
  const title = moduleTitle(module);
  add(`New term in ${title}`, () => addTerm({ module }), "N", canWrite, { also: "add create concept" });
  add(`New term in ${title}, with every field`, () => go(`new=${module}`), "", canWrite, { also: "add create concept full form", rare: true });
  add(`New group of terms in ${title}`, () => go(`newgroup=${module}`), "", canWrite, { also: "add create collection skos:Collection list", rare: true });
  for (const [, { pattern: pt }] of patterns) if (pt) add(`New from a pattern: ${pt.title}`, () => go(`pattern=${encodeURIComponent(pt.id)}&in=${module}`), "", canWrite, { also: "add create template", rare: true });
  add(`${title}: overview`, () => go(`module=${module}`), "", true, { also: "module progress" });
  add(`${title}: table view`, () => go(`table=${module}`), "", true, { also: "spreadsheet grid bulk many all terms list" });
  add(`${title}: board`, () => go(`board=${module}`), "", true, { also: "kanban status columns" });
  add(`${title}: match with other vocabularies`, () => go(`mapping=${module}`), "", true, { also: "mapping map link align exact close skos", rare: true });
  add(`${title}: find and replace…`, () => later("askReplace")(module), "", canWrite, { also: "rename search bulk change", rare: true });
  add("Move terms to another module…", () => go(facetHash({ title: `${title}: all terms`, filters: { module: [module], kind: ["term"] } })), "",
    canWrite && (S.modules.length > 1 || S.mode === "local"), { also: "refactor reorganise split choose select", rare: true });
  add(`${title}: download for Excel`, () => load("sheets").then((x) => x.downloadSheet(module), (e) => failed("Could not make the sheet", e)), "", true, { also: "export xlsx spreadsheet save", rare: true });
  add(`${title}: import a spreadsheet…`, () => { go(`module=${module}`); setTimeout(() => $("#ed-content .ed-sheet input[type=file]")?.click(), 50); }, "", canWrite, { also: "upload xlsx csv excel load", rare: true });
  add(`${title}: ontology`, () => go(`onto=${module}`), "", hasOntology(module), { also: "classes properties owl" });
  add(`${title}: map of the classes`, () => go(`graph=${module}`), "", hasOntology(module), { also: "graph diagram picture", rare: true });
  add("New class", () => go(`newclass=${module}`), "", canWrite && hasOntology(module), { also: "add create owl", rare: true });
  add("New property", () => go(`newproperty=${module}`), "", canWrite && hasOntology(module), { also: "add create relation attribute owl", rare: true });
  add("New individual", () => go(`newindividual=${module}`), "", canWrite && O.classes().length > 0, { also: "add create instance example", rare: true });
  add(S.mode === "local" ? "New module…" : "Ask for a new module…", () => newModule(), "", canAddModule(), { also: "add create", rare: true });
  add("Reorganise: modules, and the web address", () => go("reorganise"), "", true, { also: "refactor rename join merge split remove delete module move terms restructure", rare: true });
  add("Change the web address of the identifiers…", () => load("settings").then((x) => x.askAddress(), (e) => failed("Could not open the panel", e)), "",
    S.mode === "local" && canWrite && Array.isArray(S.released) && !S.released.length, { also: "base iri namespace prefix refactor", rare: true });
  add("Workspace: what needs doing", () => go(""), "", true, { also: "home start dashboard to do todo" });
  add("Find and filter every term, class and property", () => go("facets="), "", true, { also: "search facets list all query" });
  add("Rules for terms: how many of each field a term may have", () => go("rules"), "", true, { also: "required fields limits cardinality shapes", rare: true });
  add("Your changes", showChanges, "", !!B, { also: "changed diff undo pending commit" });
  add("Review room: proposed changes waiting for a review", () => go("review"), "", !!(B && B.proposals), { also: "approve pull request proposal" });
  add("Filter the tree in the sidebar", () => openSidebar($("#ed-search")), "", true, { also: "narrow sidebar browse", rare: true });
  for (const m of S.modules) if (m.id !== module) add(`Go to module ${m.title}`, () => go(`module=${m.id}`), "", true, { rare: true });
  add("Keyboard shortcuts", showShortcuts, "?", true, { also: "keys hotkeys help" });
  add("Sources: what definitions and articles rest on", () => go("sources"), "", true, { also: "references bibliography standards books citations literature" });
  add("New source", () => go("newsource="), "", canWrite, { also: "add create reference book standard citation", rare: true });
  add("Settings", () => go("settings"), "", true, { also: "preferences options configuration ontology.yaml yaml density compact comfortable" });
  add(compact() ? "Comfortable rows" : "Compact rows: more terms on the screen", () => setDensity(!compact()), "", true, { also: "density dense spacing tight small", rare: true });
  if (window.termloomTheme && !window.termloomTheme.locked) {
    const theme = window.termloomTheme();
    add("Theme: light mode", () => window.termloomTheme("light"), "", theme !== "light", { also: "colours appearance", rare: true });
    add("Theme: dark mode", () => window.termloomTheme("dark"), "", theme !== "dark", { also: "colours appearance night", rare: true });
    add("Theme: light or dark mode as your computer is set", () => window.termloomTheme(""), "", theme !== "", { also: "colours appearance system", rare: true });
  }
  add("Sign in", () => go("signin"), "", !B && S.mode !== "local", { also: "log in login github token" });
  return list;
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
    if (el.closest("[hidden]") && editor.addField?.(key)) return; // it was empty: Add has it
    goToField(el);
  };
  if (editor && editor.form && editor.form.iri === iri) return focus();
  inForm(iri, focus)();
}

function showShortcuts() {
  dialog(h("h2", {}, "Keyboard shortcuts"),
    h("table", { class: "ed-keys" }, h("tbody", {}, [
      [`${MOD}K`, "Find a term, class or action"], [`${MOD}S`, "Save the open form"], ["/", "Find a term, class or action"],
      ["N", "New term in this module"], ["E", "Edit the page you're reading"], ["J / K", "The next or previous item of the Inbox"],
      ["F1", "Explain the field you are in"], ["?", "These shortcuts"], ["Esc", "Close a dialog"],
    ].map(([k, t]) => h("tr", {}, h("td", {}, h("kbd", {}, k)), h("td", {}, t))))),
    h("div", { class: "ed-actions" }, closeButton("Close")));
}

const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

export function shortcut(e) {
  const mod = MAC ? e.metaKey : e.ctrlKey;
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); return openPalette(); }
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") {
    if (editor && editor.saveBtn && !editor.readOnly) { e.preventDefault(); saveOpen(); }
    return;
  }
  if (e.key === "F1" && !mod) {
    const near = document.activeElement?.closest(".ed-field[data-field], fieldset[data-field], .ed-section");
    const ask = /** @type {HTMLElement | null} */ (near?.querySelector(".explain") || near?.closest(".ed-section")?.querySelector("h2 .explain"));
    if (ask) { e.preventDefault(); ask.click(); }
    return;
  }
  if (mod || e.altKey || typing(document.activeElement) || document.querySelector("dialog[open]")) return;
  if (e.key === "/") { e.preventDefault(); openPalette(); } // as on the website: / finds
  else if (e.key === "?") { e.preventDefault(); showShortcuts(); }
  else if (e.key === "n" && canWrite && side === "terms") { e.preventDefault(); addTerm({ module }); }
  else if (e.key === "e" && !editor && $(".ed-page-bar .ed-btn.primary")) { e.preventDefault(); $(".ed-page-bar .ed-btn.primary").click(); }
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
    const terms = find ? V.find(q, 8).map((x) => ({ title: V.label(x.key), sub: `term · ${moduleTitle(V.terms.get(x.key).module)}${why(x)}`, run: () => go(`term=${encodeURIComponent(V.terms.get(x.key).id)}`) })) : [];
    const items = find ? O.find(q, { limit: 6, external: false }).map((x) => ({ title: O.name(x.key), sub: `${what(O.items.get(x.key).kind)} · ${moduleTitle(O.items.get(x.key).module)}${why(x)}`, run: () => go(itemHref(x.key).slice(1)) })) : [];
    const byId = new Map(S.modules.map((m) => [m.id, m]));
    const mods = find ? rank(q, S.modules.map((m) => [m.id, [m.title], m.id, ""]), (id) => byId.get(id).title, 3).map((x) => byId.get(x.key))
      .map((m) => ({ title: m.title, sub: `module · ${((S.aims || {})[aimOf(m.id)] || "").toLowerCase()}`, run: () => go(`module=${m.id}`) })) : [];
    const saved = find ? rank(q, [...views].map(([p, t]) => [p, [readView(t)?.title || p], p, readView(t)?.description || ""]),
      (p) => readView(views.get(p))?.title || p, 3).map((x) => ({ title: readView(views.get(x.key))?.title || x.key, sub: "saved view", run: () => go(`view=${encodeURIComponent(x.key)}`) })) : [];
    const recent = q ? [] : recentlyOpened().slice(0, 5).map((v) => ({ title: recentName(v), sub: "opened recently", run: () => go(pageHash(v)) }));
    const articles = find ? articleHits(q) : [];
    // Terms and classes first; a module only when its name is what was typed, else after them.
    const exact = mods.filter((m) => m.title.toLowerCase() === q);
    hits = [...recent, ...exact, ...terms, ...items, ...saved, ...articles, ...mods.filter((m) => !exact.includes(m)), ...acts].slice(0, 16);
    if (find) { // the way on to every match, with filters
      const all = filterRows(currentRows(null), {}, queryOrder(V, O, raw)).length; // as Find and filter counts them
      if (all) hits.push({ title: `See all ${all} in Find and filter`, sub: "with filters by module, status, kind and problems", run: () => go(facetHash({ query: raw })) });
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
