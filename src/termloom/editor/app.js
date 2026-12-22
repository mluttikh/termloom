// The termloom editor: browse a module's terms, edit one in a form or many in a table, and save; the same
// for the classes and properties of the module's ontology.
// Locally (`termloom edit`) saves go to the project's files; on the website they become commits on a
// personal branch, and "Submit for review" opens a pull request.

import { articleRows, articleSection, articlesOn, describePath, drawArticleRow, fillArticleSection, isArticleFile,
  loadStale, newArticleDialog, openArticle, openNewArticle, overlayArticle, renderArticleTodo, renderArticles,
  setupArticles, undoGroup, writeAction } from "./articleview.js";
import { ConflictError, GitHubBackend, LocalBackend, blobSha, checkToken, moduleRequest, refusal, tokenUrl } from "./backends.js";
import { renderBoard } from "./boardview.js";
import { askReplace } from "./bulkview.js";
import { beforeModel, changesBetween } from "./compare.js";
import { requests, usedBy, usesOf } from "./datause.js";
import { definitionHelp } from "./define.js";
import { facetRows as tableRows, readView } from "./facets.js";
import { renderFacets, saveViewDialog } from "./facetsview.js";
import { reason } from "./find.js";
import { BAND } from "./lens.js";
import { lensView } from "./lensview.js";
import { renderMapping } from "./mappingview.js";
import { mentionsIn } from "./mentions.js";
import { Vocabulary, slugify } from "./model.js";
import { KIND_NAMES, Ontology } from "./ontology.js";
import { FIELD_WORDS, changedFields, openItem, openNewItem, renderConnectionsView, renderItemForm, renderMap,
  renderOntoWelcome, saveItem } from "./ontologyview.js";
import { PAGE_KINDS, entity, historyHtml, pageHtml, statusBadge, summaryHtml, usedByHtml } from "./page.js";
import { MOD, openPalette, shortcut, slowWay } from "./paletteview.js";
import { readPattern } from "./patterns.js";
import { patternSection, renderPattern } from "./patternsview.js";
import { joinsOf, plural as pluralOf, relationship, relationshipText } from "./relationships.js";
import { renderProposals, renderReviewRoom } from "./reviewroomview.js";
import { renderSettings } from "./settingsview.js";
import { Shapes } from "./shapes.js";
import { share } from "./shared.js";
import { columnHelp, exportSheet, toCsv, writeXlsx } from "./sheet.js";
import { moduleSwitcher } from "./switcher.js";
import { download, renderTable, sheetSection } from "./tableview.js";
import { renderTermRules } from "./termrulesview.js";
import { markDirty, openNew, openTerm, quickAdd, renderForm, sameJson, save, termActions } from "./termview.js";
import { VirtualList, pathsTo, treeRows } from "./tree.js";
import { NS, compareStrings } from "./turtle.js";
import { $, clone, day, failed, h, icon, notice, placeIcons, plainError, toast } from "./ui.js";
import { LIMITS, injection, length } from "./usage.js";
import { SOURCES, chips, exampleList, picker, usageRules } from "./widgets.js";
import { drawInbox, drawWaiting, refreshInbox, renderInbox } from "./workspaceview.js";

const TOKEN_KEY = "termloom-editor-token";

let S; // settings
let V; // vocabulary
let O; // its ontology
let SHP; // its SHACL rules ("checks on data")
let side = "terms"; // what the sidebar shows: terms, ontology or articles
let B = null; // backend, null while not signed in
let canWrite = false;
let changed = new Map(); // path -> status, files changed in this session
let snapshotFiles = new Map(); // path -> text, the files as the editor started from them
let module = "";
let switcher = null; // the module switcher (switcher.js)
let editor = null; // the open form: { form, original, file, id, dirty }
let groupSeed = []; // the members a new group starts with (the table view's Add to a group…)
let suppressHash = false;
let signInProblem = ""; // why the last sign-in didn't hold (refusal), for the sign-in page
let baseNotice = { text: "", error: false }; // what to show when no message is pending (e.g. "viewing only")
const langName = (l) => (S.languageNames || {})[l] || l;

// -- module stages --------------------------------------------------------------------------------
// A module's stage (ontology.yaml) decides what the forms offer: a vocabulary has names and definitions,
// a taxonomy adds the hierarchy, a thesaurus related terms and links, an ontology classes and properties.
// A field that already has a value is always shown, so nothing in a file is hidden.
const STAGE_ORDER = ["vocabulary", "metadata", "taxonomy", "thesaurus", "ontology", "knowledge-graph"];
const moduleOf = (id) => S.modules.find((m) => m.id === id) || {};
function atStage(id, stage) {
  const m = moduleOf(id);
  return STAGE_ORDER.indexOf(m.stage || "ontology") >= STAGE_ORDER.indexOf(stage);
}
/** Whether a module has an ontology to edit: from the ontology stage, or when it has classes anyway. */
const hasOntology = (id) => atStage(id, "ontology") || O.classes(id).length > 0 || O.properties(id).length > 0;

function termUrl(id) {
  return S.siteUrl ? `${S.siteUrl}c/${id}.html` : `../c/${id}.html`;
}

/** A note that something couldn't be worked out in the browser: what to try, and the command that gives the
 * same answer folded away for maintainers. */
function cantCheck(what, command) {
  return h("p", { class: "muted small" }, `${what} couldn't be worked out in this browser. Reload the page to try again. `,
    h("details", { class: "ed-details" }, h("summary", {}, "For maintainers"), "The same answer on the command line: ", h("code", {}, command)));
}

// -- a long form's sections, as links under its title -------------------------------------------------

/** List a long form's sections under its title, so that "Status" or "Other languages" is one
 * click away rather than a long scroll. Runs whenever the page changes. */
function sectionIndex() {
  const content = $("#ed-content");
  const form = content.querySelector(":scope > .ed-form");
  if (form?.querySelector(":scope > .ed-index-mini")) return; // already there
  const heads = form ? [...form.querySelectorAll(":scope > .ed-section > h2, :scope > details.ed-section > summary")] : [];
  if (heads.length < 4) return;
  const slug = (s) => "s-" + s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const targets = heads.map((hd) => {
    const sec = hd.closest(".ed-section");
    const label = [...(hd.querySelector("h2") || hd).childNodes].filter((n) => !n.classList?.contains("ed-help") && !n.classList?.contains("ed-fold-sum")) // not "How this works" or what it holds
      .map((n) => n.textContent).join("").replace(/^[▸▾\s]+/, "").trim();
    if (!sec.id) sec.id = slug(label);
    return { sec, label };
  });
  const link = ({ sec, label }) => h("a", { href: `#${sec.id}`, onclick: (e) => {
    e.preventDefault();
    if (sec.tagName === "DETAILS") sec.open = true;
    sec.scrollIntoView({ behavior: "smooth", block: "start" });
    sec.querySelector("input, textarea, select, summary")?.focus({ preventScroll: true });
  } }, label);
  form.querySelector(":scope > .ed-sub")?.after(h("nav", { class: "ed-index-mini", "aria-label": "Jump to a section" }, targets.map(link)));
}

/** A form's less used sections, folded to one line that says what they hold ("Codes · 1 code"): only the
 * essentials stay open. A section opens on click and stays open next time (kept in this browser), and opens
 * by itself when it has a problem (updateFormState). summaries: {section title: () => text}; the sections
 * named there are the ones folded. */
/** termloom's guides, and which part of them explains each section of the forms (addHelp). */
const DOCS = "https://mluttikh.github.io/termloom/";
const HELP = {
  "Name and definition": "guides/stewards/editor/#the-definition-assistant",
  "How to use": "guides/stewards/usage-rules/",
  Notes: "guides/stewards/editor/#notes",
  Codes: "guides/stewards/editor/#codes",
  Connections: "guides/stewards/editor/#connections-the-picture",
  "In the ontology": "concepts/terms-and-classes/",
  "Used by": "guides/engineers/data/",
  "Links to other vocabularies": "guides/stewards/editor/#link-terms-to-other-vocabularies",
  Status: "concepts/statuses/",
  "Place among the classes": "guides/engineers/ontology/#add-classes-for-your-terms",
  Rules: "guides/engineers/ontology/#add-rules",
  "Full definition (equivalent class)": "guides/engineers/ontology/#full-definitions",
  Keys: "guides/engineers/ontology/#keys-and-kinds-without-overlap",
  Individuals: "guides/engineers/ontology/#add-individuals",
  "Checks on data (SHACL)": "guides/engineers/shacl/",
  Workspace: "guides/stewards/editor/#the-workspace",
  "Rules for terms": "guides/stewards/rules-for-terms/",
  "On your computer": "guides/stewards/editor/#on-your-computer", // the top bar's "How to publish"
};
const helpLink = (key) => (HELP[key] ? h("a", { class: "ed-help", href: DOCS + HELP[key], target: "_blank", rel: "noopener" }, "How this works") : null);
/** "How this works", in the same place on every section that has a guide: at the right of its heading. */
function addHelp(formEl) {
  for (const head of formEl.querySelectorAll(":scope > section.ed-section > h2, :scope > details.ed-fold > summary > h2")) {
    const link = helpLink(head.textContent);
    if (!link) continue;
    if (head.parentElement.tagName === "SUMMARY") head.parentElement.append(link);
    else head.append(link);
  }
}

const FOLD_KEY = "termloom.editor.open";
function openedSections() {
  try { return new Set(JSON.parse(localStorage.getItem(FOLD_KEY)) || []); } catch { return new Set(); }
}
function foldSections(formEl, summaries) {
  const opened = openedSections();
  for (const sec of [...formEl.querySelectorAll(":scope > section.ed-section")]) {
    const head = sec.querySelector(":scope > h2");
    const title = head && head.textContent;
    if (!title || !summaries[title]) continue;
    const say = h("span", { class: "ed-fold-sum" }, summaries[title]());
    const summary = h("summary", {}, h("h2", {}, title), say);
    const box = h("details", { class: "ed-section ed-fold", open: opened.has(title) });
    box.refresh = () => { say.textContent = summaries[title](); };
    summary.addEventListener("click", () => setTimeout(() => { // only what the person opens or closes is kept
      const now = openedSections();
      if (box.open) now.add(title); else now.delete(title);
      try { localStorage.setItem(FOLD_KEY, JSON.stringify([...now])); } catch { /* private mode */ }
    }));
    box.append(summary, ...[...sec.childNodes].filter((n) => n !== head));
    sec.replaceWith(box);
  }
}

// -- start ----------------------------------------------------------------------------------------

async function main() {
  S = await (await fetch("settings.json", { cache: "no-store" })).json();
  const [snapshot, external] = await Promise.all([
    fetch("snapshot.json", { cache: "no-store" }).then((r) => r.json()),
    (S.external || []).length ? fetch("external.json").then((r) => (r.ok ? r.json() : null)).catch(() => null) : null,
  ]);
  V = new Vocabulary(S, snapshot.files);
  O = new Ontology(V);
  SHP = new Shapes(V);
  O.setExternal(external);
  snapshotFiles = new Map(Object.entries(snapshot.files));
  views = new Map(Object.entries(snapshot.views || {}));
  externalTexts = snapshot.external || {};
  testCards = snapshot.tests || [];
  dataUse = snapshot.data || [];
  provenance = snapshot.provenance || []; // what AI drafted (provenance.py): marked on pages while it holds
  patterns = new Map(Object.entries(snapshot.patterns || {}).map(([path, raw]) => [path, readPattern(raw, path, S)]));
  setupArticles({ S, V, O, B: () => B, canWrite: () => canWrite, go, pageHash, changed: () => changed, refreshChanges, renderTree,
    setEditor: (x) => { editor = x; }, dialog, closeButton, moreMenu, moduleTitle, langName, MOD }, snapshot);
  $("#ed-tab-articles").hidden = !articlesOn();
  placeIcons();
  applyDensity();
  document.title = `Editor · ${S.title}`;
  $("#ed-title").replaceChildren(S.title, h("span", { class: "ed-title-what" }, " · Editor"));
  $("#ed-title").title = `${S.title} · Editor`; // the name is cut short on a narrow screen
  if (S.mode === "local") $("#ed-title").removeAttribute("href");
  module = S.modules[0] ? S.modules[0].id : "";

  // A new page in the content area: list a long form's sections under its title.
  new MutationObserver(sectionIndex).observe($("#ed-content"), { childList: true });

  const sel = $("#ed-module");
  sel.replaceChildren(...S.modules.map((m) => h("option", { value: m.id }, m.title)));
  sel.addEventListener("change", () => go(`${side === "articles" ? "articles" : "module"}=${sel.value}`));
  switcher = moduleSwitcher(sel, { describe: (id) => { const n = [...V.terms.values()].filter((t) => t.module === id).length; return `${n.toLocaleString("en")} term${n === 1 ? "" : "s"}`; } });
  $(".ed-module").after(switcher.el); // shown instead of the select, which keeps the value
  $("#ed-search").addEventListener("input", renderTree);
  $("#ed-new").addEventListener("click", (e) => { slowWay(e, "new"); quickAdd({ module }); }); // quickAdd asks mayChange

  $("#ed-palette-btn").addEventListener("click", openPalette);
  $("#ed-palette-btn kbd").textContent = `${MOD}K`;
  document.addEventListener("keydown", shortcut);
  $("#ed-new-class").addEventListener("click", () => mayChange() && go(`newclass=${module}`));
  $("#ed-new-property").addEventListener("click", () => mayChange() && go(`newproperty=${module}`));
  $("#ed-tab-terms").addEventListener("click", () => go(`module=${module}`));
  $("#ed-tab-onto").addEventListener("click", () => go(`onto=${module}`));
  $("#ed-tab-articles").addEventListener("click", () => go(`articles=${module}`));
  $("#ed-new-article").addEventListener("click", () => mayChange() && newArticleDialog(module));
  $("#ed-changes").addEventListener("click", showChanges);
  window.addEventListener("hashchange", route);
  fitSidebar();
  window.addEventListener("beforeunload", (e) => { if (isDirty()) { e.preventDefault(); e.returnValue = ""; } });

  await connect();
  route();
}

async function connect() {
  if (S.mode === "local") {
    B = new LocalBackend(S);
  } else {
    const m = location.hash.match(/(?:^#|&)token=([^&]+)/);
    if (m) {
      sessionStorage.setItem(TOKEN_KEY, decodeURIComponent(m[1]));
      history.replaceState(null, "", location.pathname + location.search);
    }
    const token = sessionStorage.getItem(TOKEN_KEY);
    B = token ? new GitHubBackend(S, token) : null;
    if (B) B.step = saveStatus; // slow steps, said in the status bar
  }
  if (!B) {
    canWrite = false;
    $("#ed-user").replaceChildren(h("button", { class: "ed-btn", type: "button", onclick: () => go("signin") }, "Sign in to edit"));
    baseNotice = { text: "You are viewing the published vocabulary. Sign in with GitHub to make changes.", error: false };
    notice(baseNotice.text);
    return;
  }
  try {
    const info = await B.start();
    signInProblem = "";
    canWrite = info.canWrite;
    const overlay = await B.overlay();
    for (const [path, text] of Object.entries(overlay)) {
      if (isViewPath(path)) text === null ? views.delete(path) : views.set(path, text);
      else if (isArticleFile(path)) overlayArticle(path, text);
      else V.setFile(path, text);
    }
    await refreshChanges();
    loadStale();
    renderState();
    if (B.kind === "github") {
      $("#ed-user").replaceChildren(`@${info.user} `, h("button", { class: "ed-btn link", type: "button", onclick: signOut }, "Sign out"));
    }
    baseNotice = { text: info.note || "", error: !canWrite };
    if (!baseNotice.text && B.published) {
      const p = B.published;
      baseNotice = { text: [`Your changes “${p.title}” were accepted ${day(p.mergedAt)} and are in the published vocabulary. `,
        h("a", { href: p.url, target: "_blank", rel: "noopener" }, "See them"), "."], error: false };
    }
    notice(baseNotice.text, baseNotice.error);
    loadFeedback();
    renderReviewsButton();
    refreshInbox();
  } catch (e) {
    if (B.kind === "github" && (e.status === 401 || e.status === 403)) {
      // Signed out again, and why: kept in view (and on the sign-in page) rather than replaced by "viewing".
      sessionStorage.removeItem(TOKEN_KEY);
      B = null;
      signInProblem = refusal(e, S.github);
      await connect();
      baseNotice = { text: `You are not signed in. ${signInProblem}`, error: true };
      notice(baseNotice.text, true);
      return;
    }
    failed("Could not connect", e);
    canWrite = false;
  }
}

/** Whether this person may change the vocabulary. If not, it shows how they could: without a sign-in, the sign-in
 * page; signed in without the right to change it, a message. Every way to start adding something asks it first, so
 * nobody fills in a form that can't be saved. */
function mayChange() {
  if (B && canWrite) return true;
  if (!B && S.mode !== "local") go("signin");
  else toast("You can't change this vocabulary.");
  return false;
}

function signOut() {
  sessionStorage.removeItem(TOKEN_KEY);
  location.hash = "";
  location.reload();
}

/** Diff mode: the project as it officially is (your changed files as the backend has them officially) and
 * what your changes do to each entity: {before, changes}, or null without changes. The official files are
 * fetched once, until the set of changed files changes. */
let beforeCache = null;
async function changesNow() {
  const paths = B ? [...changed.keys()].filter((p) => p.endsWith(".ttl")).sort() : [];
  if (!paths.length) return null;
  const key = JSON.stringify(paths);
  if (!beforeCache || beforeCache.key !== key) {
    const texts = {};
    await Promise.all(paths.map(async (p) => { const o = await B.original(p); texts[p] = o ? o.text : null; }));
    beforeCache = { key, was: beforeModel(V, O, texts) };
  }
  const changes = changesBetween(beforeCache.was, { V, O }, paths);
  return changes.size ? { before: beforeCache.was, changes } : null;
}
const removedOf = ({ before, changes }) => [...changes].filter(([, d]) => d === "removed")
  .map(([key]) => ({ key, name: before.O.name(key), kind: before.V.terms.has(key) ? "term" : before.O.items.get(key)?.kind }));

async function refreshChanges() {
  if (!B) return;
  try {
    changed = new Map((await B.changes()).map((f) => [f.path, f.status]));
  } catch (e) {
    changed = new Map();
  }
  const btn = $("#ed-changes");
  btn.hidden = false;
  btn.querySelector(".ed-count").textContent = String(changed.size);
  renderState();
  renderTree();  statusChecks();
  if (editor && editor.pillEl && editor.pillEl.isConnected && !editor.onto) { // the version pill follows your changes
    const [tone, words, means] = versionState(editor.form, editor.file.path);
    editor.pillEl.className = `badge ed-version ${tone}`;
    editor.pillEl.textContent = words;
    editor.pillEl.title = means;
  }
}

/** Where your changes are, in words: the published version, a draft, or in review. No branch names. */
function renderState() {
  const where = $("#ed-sb-where");
  if (!B) {
    where.replaceChildren("Viewing only · ", h("a", { href: "#signin" }, "Sign in"), " to make changes");
    return;
  }
  const n = changed.size;
  const count = `${n} ${n === 1 ? "change" : "changes"}`;
  let text, title;
  if (B.kind === "local") {
    text = n ? `Your files · ${n} not committed` : "Your files";
    title = "Saved straight into the project's files on this computer. Commit and push them with Git to publish them.";
  } else if (B.pull) {
    text = `In review · #${B.pull.number}`;
    title = "Your changes are waiting for a maintainer. New changes you save are added to them.";
  } else if (B.branch && n) {
    text = `Draft · ${count}`;
    title = "Only you see these changes. Submit them for review when you're done.";
  } else {
    text = "Published version";
    title = "You see the vocabulary as published. Your first save starts a draft that only you see.";
  }
  const state = B.kind === "local" ? "" : B.pull ? "review" : B.branch && n ? "draft" : "";
  const link = state ? ["../index.html", "See the published version"] : B.kind === "local" ? [DOCS + HELP["On your computer"], "How to publish"] : null;
  where.replaceChildren(text, link ? h("span", { class: "ed-sb-link" }, " · ", h("a", { href: link[0], target: "_blank", rel: "noopener" }, link[1])) : "");
  where.title = title;
  where.className = state ? `ed-sb-${state}` : "";
}

// -- Essentials or Full view: each person's choice, never automatic ---------------------------

/** Essentials shows what most people need to describe a term: its name and definition, connections, how to use
 * it, examples and status. It hides the parts below unless they hold something, and the structural actions say
 * "available in Full view" rather than going away. What's hidden lists them all; the palette still finds them.
 * Full, the default, shows everything. docs/contributing (Where things go) asks each new field or action to say
 * which view it is in. */
const VIEW_KEY = "termloom.editor.view";
const essentials = () => { try { return localStorage.getItem(VIEW_KEY) === "essentials"; } catch { return false; } };
/** What Essentials hides: [its name, what it is, the section's title on the form (if it is one)]. */
const ESSENTIALS_HIDES = [
  ["In the ontology", "The classes that model the term, for data and AI. Shown when it has one.", "In the ontology"],
  ["Used by", "What refers to the term: other terms, classes and data. Check it before changing what a term means.", "Used by"],
  ["Technical details", "The identifier, the file and the term as it will be saved (Turtle).", "Technical details"],
  ["Module", "Moving a term to another module.", null],
  ["Merge, move a branch, change the identifier, delete", "The structural actions. They stay in More actions, marked \"Full view\", and say where to find them.", null],
];
function setView(ess) {
  try { if (ess) localStorage.setItem(VIEW_KEY, "essentials"); else localStorage.removeItem(VIEW_KEY); } catch { /* private mode */ }
  route();
  toast(ess ? "Essentials view: fewer fields and actions. What's hidden says which." : "Full view: every field and action.",
    { action: { label: "Undo", run: () => setView(!ess) } });
}
/** The switch, for the Workspace's Your work. */
function viewSwitch() {
  const ess = essentials();
  const b = (on, label) => h("button", { type: "button", class: on === ess ? "on" : "", "aria-pressed": String(on === ess), onclick: () => { if (on !== ess) setView(on); } }, label);
  return h("div", { class: "ed-view-switch" }, h("div", { class: "ed-tabs", role: "group", "aria-label": "View" }, b(false, "Full"), b(true, "Essentials")),
    h("p", { class: "muted small" }, ess ? ["Fewer fields and actions. ", h("button", { type: "button", class: "ed-btn link small", onclick: whatsHidden }, "What's hidden")]
      : "Every field and action. Essentials shows what most people need."));
}
/** Every feature Essentials hides, with what it is, and the way back. */
function whatsHidden() {
  dialog(h("h2", {}, "What's hidden in Essentials"),
    h("p", {}, "Essentials shows a term's name and definition, connections, how to use it, examples and status. These are out of the way:"),
    h("dl", { class: "ed-hidden-list" }, ESSENTIALS_HIDES.flatMap(([name, what]) => [h("dt", {}, name), h("dd", {}, what)])),
    h("p", { class: "muted small" }, "A part that holds something for the open term still shows. The palette (", h("kbd", {}, `${MOD}K`), ") finds every action in both views."),
    h("div", { class: "ed-actions" }, h("button", { type: "button", class: "ed-btn primary", onclick: () => { $("#ed-dialog").close(); setView(false); } }, "Switch to Full view"), closeButton("Close")));
}
/** A structural action in Essentials: said, with the way to it, rather than left out. */
const fullOnly = (what) => () => dialog(h("h2", {}, `${what}: in Full view`),
  h("p", {}, `${what} changes the structure of the vocabulary, so it is in Full view. The palette (${MOD}K) also finds it.`),
  h("div", { class: "ed-actions" }, h("button", { type: "button", class: "ed-btn primary", onclick: () => { $("#ed-dialog").close(); setView(false); } }, "Switch to Full view"), closeButton("Close")));

/** The status bar's right end: how many terms, classes and properties of the module have problems, as a link to
 * them (the checks run in a worker, so this comes a moment later). */
function statusChecks() {
  const a = $("#ed-sb-checks");
  if (!module) { a.hidden = true; return; }
  const m = module, at = V.version;
  projectChecks().then((r) => {
    if (!r || m !== module || at !== V.version) return;
    const rows = currentRows(r.issues).filter((x) => x.module === m && x.problems.some((p) => p.severity === "error" || p.severity === "warning"));
    const errors = rows.some((x) => x.problems.some((p) => p.severity === "error"));
    a.textContent = rows.length ? `${plural(rows.length, "problem")} to fix in ${moduleTitle(m)}` : `No problems in ${moduleTitle(m)}`;
    a.href = "#" + facetHash({ title: `${moduleTitle(m)}: problems to fix`, filters: { module: [m], severity: ["error", "warning"] } });
    a.className = rows.length ? (errors ? "bad" : "warn") : "";
    a.hidden = false;
  });
}

/** When a term, class or property was last saved in this session (key -> Date): "Saved 14:02" beside the
 * Save button stays, where a message would go. */
const savedAt = new Map();
let justAdded = null; // the IRI "Add, then add details" saved: its form says so, until something is typed
const NOTHING_TO_SAVE = "No changes to save";
/** Save with nothing changed: said beside the button (its status line, read out), with when it was saved. */
function nothingToSave() {
  const at = savedNote(editor.form && editor.form.iri);
  saveStatus(at ? `${NOTHING_TO_SAVE} · ${at.toLowerCase()}` : NOTHING_TO_SAVE);
}
/** The save state of the open form: in the status bar, and beside its Save button for screen readers. */
function saveStatus(text) {
  if (editor && editor.statusEl) editor.statusEl.textContent = text;
  $("#ed-sb-save").textContent = text;
}
function savedNote(key) {
  const at = key && savedAt.get(key);
  return at ? `Saved ${at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "";
}

/** The top bar's Reviews: how many proposals wait for a review (on GitHub), a way into the Review room. */
async function renderReviewsButton() {
  const btn = $("#ed-reviews");
  if (!B || !B.proposalCount) { btn.hidden = true; return; }
  try {
    const n = await B.proposalCount();
    btn.querySelector(".ed-count").textContent = String(n);
    btn.title = n ? `${n} proposed change${n === 1 ? "" : "s"} waiting for a review` : "No proposed changes are waiting";
    btn.hidden = false;
  } catch (e) {
    btn.hidden = true; // not important enough to bother anyone
  }
}

// -- open feedback ------------------------------------------------------------------------------------

let feedback = null; // iri -> [feedback issue], or null when it can't be read
let feedbackAll = null; // every open feedback issue, for the Inbox

async function loadFeedback() {
  if (!B || !B.feedback) return;
  try {
    const list = await B.feedback();
    if (!list) return;
    feedback = new Map();
    feedbackAll = list;
    refreshInbox();
    if ($(".ed-inbox")) { drawInbox($(".ed-inbox"), lastHash); drawWaiting($(".ed-also-waiting")); } // it came after the Inbox was drawn
    for (const f of list) if (f.iri) (feedback.get(f.iri) || feedback.set(f.iri, []).get(f.iri)).push(f);
    renderTree();
    if (editor && editor.form && editor.form.iri && feedback.has(editor.form.iri)) route();
  } catch (e) {
    feedback = null; // not important enough to bother anyone
  }
}

const FEEDBACK_KINDS = { comment: "Comment", change: "Suggested change", "new-term": "New term", review: "Review" };

/** What people asked about a term or class, with links to answer (the inspector's Feedback). */
function feedbackList(list) {
  return [
    h("ul", {}, list.map((f) => h("li", {},
      h("span", { class: "ed-tag" }, FEEDBACK_KINDS[f.kind] || "Feedback"), f.ai ? [" ", h("span", { class: "ed-tag ai", title: "Drafted by AI; not checked by a person yet" }, "AI")] : null, " ",
      h("a", { href: f.url, target: "_blank", rel: "noopener" }, f.title.replace(/^\[[^\]]*\]\s*/, "")),
      h("span", { class: "muted small" }, ` · ${day(f.created)}${f.comments ? ` · ${f.comments} ${f.comments === 1 ? "reply" : "replies"}` : ""}`)))),
    h("p", { class: "small muted" }, "Change the form to act on it, then answer on GitHub. Submitted changes that mention “Closes #n” close it when they are accepted.")];
}

/** Where a term or class sits: each path down from the top, as links ("Shipping unit › Pallet"). A term
 * with several broader terms has several paths. */
function breadcrumbs(v, parents, name, href) {
  const paths = pathsTo(v, parents, 4).filter((p) => p.length > 1);
  if (!paths.length) return null;
  return h("nav", { class: "ed-crumbs", "aria-label": paths.length > 1 ? "Where it sits (it has several broader ones)" : "Where it sits" },
    paths.map((p) => h("div", {}, p.slice(0, -1).flatMap((x, i) => [i ? " › " : "", h("a", { href: href(x) }, name(x))]))));
}

/** The number of open feedback items, as a badge for the trees. */
function feedbackBadge(iriValue) {
  const n = feedback && feedback.has(iriValue) ? feedback.get(iriValue).length : 0;
  return n ? h("span", { class: "ed-badge", title: `${n} open feedback` }, String(n)) : null;
}

// -- history ------------------------------------------------------------------------------------------

/** The changes to an item's file (the inspector's History). */
async function loadHistory(path, list) {
  try {
    const commits = await B.history(path);
    if (commits.length) list.innerHTML = historyHtml(commits).replace("<h2>History</h2>", ""); // as on the website
    else list.replaceChildren(h("p", { class: "muted small" }, "No earlier changes."));
  } catch (err) {
    list.replaceChildren(h("p", { class: "muted small" }, `Could not read the history. ${plainError(err)}`));
  }
}

// -- density: Comfortable (the default) or Compact, each person's choice -----------------------------------

/** Compact puts more rows on the screen where people work through many terms: the tree, the table and the
 * board. Read mode and the forms stay as they are. Kept in this browser; set on the Settings screen. */
const DENSITY_KEY = "termloom.editor.density";
const compact = () => { try { return localStorage.getItem(DENSITY_KEY) === "compact"; } catch { return false; } };
function applyDensity() {
  if (compact()) document.documentElement.dataset.density = "compact"; else delete document.documentElement.dataset.density;
}
/** The Connections picture on a page: always (the default), or a Show the picture button, each person's choice. */
const PICTURES_KEY = "termloom.editor.pictures";
const picturesOnRequest = () => { try { return localStorage.getItem(PICTURES_KEY) === "request"; } catch { return false; } };
function setDensity(on) {
  try { if (on) localStorage.setItem(DENSITY_KEY, "compact"); else localStorage.removeItem(DENSITY_KEY); } catch { /* private mode */ }
  applyDensity();
  tree = null; // its rows are drawn at the new height
  renderTree();
  route();
}

// -- the inspector -------------------------------------------------------------------

const INSPECTOR_KEY = "termloom.editor.inspector";
let inspectorTab = "checks";
let proposalsCache = null; // { at, list }: the open proposals with their files, read at most every 5 minutes

/** A window too narrow for the panel beside the item: it is below it (editor.css, the same width). */
const panelBelow = () => window.matchMedia("(max-width: 1099px)").matches;

/** Beside a term, class or individual: what is about it rather than part of it (its checks,
 * open feedback, proposals and history), so the page holds only the item. Closed, it is a narrow strip that
 * opens it again; open or closed is kept in this browser. Elsewhere it isn't shown. */
function renderInspector(v, path) {
  const box = $("#ed-inspector");
  const show = !!v;
  const was = !box.hidden;
  box.hidden = !show;
  document.body.classList.toggle("ed-has-inspector", show);
  if (show !== was) window.dispatchEvent(new Event("resize"));
  if (!show) return;
  let closed = false;
  try { closed = localStorage.getItem(INSPECTOR_KEY) === "closed"; } catch { /* private mode */ }
  document.body.classList.toggle("ed-inspector-closed", closed);
  const toggle = (open) => {
    try { if (open) localStorage.removeItem(INSPECTOR_KEY); else localStorage.setItem(INSPECTOR_KEY, "closed"); } catch { /* private mode */ }
    renderInspector(v, path);
    box.querySelector("button")?.focus();
  };
  if (closed) {
    box.replaceChildren(h("button", { type: "button", class: "ed-insp-open", "aria-expanded": "false", onclick: () => toggle(true) }, "Checks, feedback and history"));
    return;
  }
  const open = (feedback && feedback.get(v)) || [];
  const tabs = [["checks", "Checks"], ["feedback", open.length ? `Feedback (${open.length})` : "Feedback"],
    B && B.proposals ? ["proposals", "Proposals"] : null, B && B.history && path ? ["history", "History"] : null].filter(Boolean);
  if (!tabs.some(([k]) => k === inspectorTab)) inspectorTab = "checks";
  const panel = h("div", { class: "ed-insp-body" });
  box.replaceChildren(h("div", { class: "ed-insp-head" },
    h("div", { class: "ed-tabs", role: "group", "aria-label": "Show" }, tabs.map(([k, label]) => h("button", { type: "button", class: k === inspectorTab ? "on" : "",
      "aria-pressed": String(k === inspectorTab), onclick: () => { inspectorTab = k; renderInspector(v, path); } }, label))),
    h("button", { type: "button", class: "ed-btn link small", "aria-expanded": "true", title: "Hide this panel", onclick: () => toggle(false) }, "Hide")), panel);
  if (inspectorTab === "checks") inspectChecks(panel, v);
  else if (inspectorTab === "feedback") panel.replaceChildren(...(open.length ? feedbackList(open)
    : [h("p", {}, "No open feedback."), h("p", { class: "muted small" }, "What people ask or suggest about it on the website shows here.")]));
  else if (inspectorTab === "proposals") inspectProposals(panel, path);
  else { panel.replaceChildren(h("p", { class: "muted small" }, "Loading…")); loadHistory(path, panel); }
}

const SEVERITY_WORD = { error: "Error", warning: "Warning", info: "Suggestion" };
function inspectChecks(panel, v) {
  panel.replaceChildren(h("p", { class: "muted small" }, "Checking…"));
  const at = V.version;
  projectChecks().then((r) => {
    if (!panel.isConnected || at !== V.version) return;
    if (!r) { panel.replaceChildren(h("p", { class: "muted small" }, "The checks could not run in this browser.")); return; }
    const rank = { error: 0, warning: 1, info: 2 };
    const found = r.issues.filter((i) => i.focus === v).sort((a, b) => (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9));
    panel.replaceChildren(found.length
      ? h("ul", { class: "ed-insp-list" }, found.map((i) => h("li", {}, h("span", { class: `ed-sev ${i.severity}` }, SEVERITY_WORD[i.severity] || i.severity), " ", i.message)))
      : h("p", {}, "No problems found."),
    h("p", { class: "muted small" }, "What termloom validate finds in the files as they are now, with your saved changes. A problem with a field you are filling in is said beside the field."));
  });
}

/** The open proposals that change the file at `path`, besides your own (GitHub only); read at most every 5 minutes. */
async function proposalsTouching(path) {
  if (!proposalsCache || Date.now() - proposalsCache.at > 5 * 60 * 1000) proposalsCache = { at: Date.now(), list: await B.proposals() };
  return proposalsCache.list.filter((p) => p.files.includes(path) && !(B.pull && p.number === B.pull.number));
}

async function inspectProposals(panel, path) {
  panel.replaceChildren(h("p", { class: "muted small" }, "Looking for proposals…"));
  try {
    const touching = await proposalsTouching(path);
    if (!panel.isConnected) return;
    panel.replaceChildren(touching.length
      ? h("ul", { class: "ed-insp-list" }, touching.map((p) => h("li", {}, h("a", { href: `#review=${p.number}` }, p.title),
        h("span", { class: "muted small" }, ` · #${p.number}${p.author ? ` by @${p.author}` : ""}${p.draft ? " · draft" : ""}`))))
      : h("p", {}, "No open proposal changes it."),
    h("p", { class: "muted small" }, "Proposed changes to its file that wait for a review. The Review room shows them in full."));
  } catch (err) {
    proposalsCache = null;
    if (panel.isConnected) panel.replaceChildren(h("p", { class: "muted small" }, `Could not read the proposals. ${plainError(err)}`));
  }
}

/** Whether the open term has changes, and where they are, for the version pill: [class, words, what they mean]. */
function versionState(form, path) {
  if (form.isNew) return ["changed", "New", "Not saved yet: it is added when you save."];
  const now = changed.get(path);
  const local = B && B.kind === "local";
  if (now) {
    const what = now === "added" ? "New" : "Changed";
    if (local) return [now === "added" ? "added" : "changed", `${what}, not committed`, "Saved in the project's files on this computer; commit and push them with Git to publish them."];
    if (B.pull) return ["proposal", `${what} · in review`, `Part of your proposal #${B.pull.number}, which waits for a maintainer. The website shows the published version until it is accepted.`];
    return [now === "added" ? "added" : "changed", `${what} in your changes`, "Saved in your changes, which nobody sees until you submit them. The website shows the published version."];
  }
  return ["", local ? "As committed" : "Published", local ? "As in the project's last Git commit." : "As on the website."];
}

/** The status in a form's head, as the website shows it; it follows the Status field (updateFormState). */
function statusMark(form) {
  editor.statusMarkEl = h("span", { class: "ed-status-mark" });
  drawStatusMark(form);
  return editor.statusMarkEl;
}

function drawStatusMark(form) {
  const el = editor.statusMarkEl;
  if (!el || el.dataset.status === form.status) return;
  el.dataset.status = form.status || "";
  el.innerHTML = form.status ? statusBadge(form.status) : "";
}

/** The head of a term's form, which stays in view as you scroll: its name, its status, the version pill,
 * the module with its steward and the term's experts, and the open proposals of others that change it. */
function termHead(form, name, moduleTitle, view) {
  const title = h("h1", {}, form.isNew ? `New term in ${moduleTitle}` : name || editor.id);
  const [tone, words, means] = versionState(form, editor.file.path);
  const steward = moduleOf(form.module).steward;
  const experts = (form.experts || []).filter(Boolean);
  const pending = h("span", { class: "ed-pending" });
  if (!form.isNew && B && B.proposals) {
    proposalsTouching(editor.file.path).then((list) => {
      if (!list.length || !pending.isConnected) return;
      pending.replaceChildren(h("button", { type: "button", class: "ed-btn small", title: list.map((p) => `#${p.number} ${p.title}`).join("\n"),
        onclick: () => { inspectorTab = "proposals"; try { localStorage.removeItem(INSPECTOR_KEY); } catch { /* private mode */ } renderInspector(form.iri, editor.file.path); if (panelBelow()) $("#ed-inspector").scrollIntoView({ block: "nearest" }); } },
      `Pending changes (${list.length})`));
    }).catch(() => {});
  }
  editor.pillEl = h("span", { class: `badge ed-version ${tone}`, title: means }, words);
  const compare = form.isNew ? null : h("button", { type: "button", class: "ed-btn small ed-show-changes", "aria-pressed": String(showingChanges()),
    title: "Mark what differs from the published version, with what it was", onclick: (e) => {
      const on = !showingChanges();
      try { if (on) localStorage.setItem(CHANGES_KEY, "on"); else localStorage.removeItem(CHANGES_KEY); } catch { /* private mode */ }
      e.currentTarget.setAttribute("aria-pressed", String(on));
      markChanges();
    } }, "Show changes");
  editor.changesLine = h("p", { class: "ed-changes-line small", "aria-live": "polite", hidden: true });
  return [h("div", { class: "ed-form-head" },
    kindLine("term"),
    h("div", { class: "ed-form-title" }, title, statusMark(form), editor.pillEl, pending, h("span", { class: "ed-spacer" }), compare),
    h("p", { class: "ed-sub" }, form.isNew ? "Fill in at least a name; a definition helps everyone." : [
      h("a", { href: `#module=${form.module}` }, moduleTitle),
      steward ? ` · steward ${steward}` : "", experts.length ? ` · ${experts.length === 1 ? "expert" : "experts"} ${experts.join(", ")}` : "",
      " · ", readLink(form.iri), view ? " · " : "", view]),
    editor.changesLine)];
}

// -- Show changes: what differs from the published version, marked at each field --------------------------

const CHANGES_KEY = "termloom.editor.showChanges";
const showingChanges = () => { try { return localStorage.getItem(CHANGES_KEY) === "on"; } catch { return false; } };
/** The form's fields that Show changes compares: [form key, the field's data-field, by language]. */
const CHANGE_FIELDS = [["labels", "label", true], ["synonyms", "synonyms", true], ["searchNames", "searchNames", true],
  ["definitions", "definition", true], ["sources", "sources"], ["scopeNotes", "scope", true], ["usage", "usage", true],
  ["examples", "examples", true], ["history", "history", true], ["notes", "notes", true], ["editorial", "editorial", true],
  ["codes", "codes"], ["module", "module"], ["broader", "broader"], ["related", "related"], ["links", "links"],
  ["status", "status"], ["replacedBy", "replacedBy"], ["experts", "experts"]];

/** The published version of the open term, as a form: from the official file when the term's file is among
 * your changes (null when the term is new in them), else the form as it was opened. */
async function publishedForm() {
  const { form, file } = editor;
  if (!B || !changed.has(file.path)) return editor.original;
  await changesNow();
  const was = beforeCache && beforeCache.was;
  const t = was && was.V.terms.get(form.iri);
  return t ? was.V.toForm(form.iri, was.V.files.get(t.path).triples, t.module) : null;
}

/** A value of the form in words, for "Before: …". */
function sayValue(x) {
  if (x === undefined || x === null || x === "" || (Array.isArray(x) && !x.length)) return "";
  if (Array.isArray(x)) return x.map(sayValue).filter(Boolean).join("; ");
  if (typeof x === "object") return x.code !== undefined ? `${x.code}${x.system ? ` (${V.systemName(x.system)})` : ""}` : x.url || x.value || "";
  if (V.terms.has(x)) return V.label(x);
  return /^https?:/.test(x) && O.items.has(x) ? O.name(x) : String(x);
}

/** Marks each field that differs from the published version (saved or not), with what it was; a folded section
 * that holds one says so. Turned on and off with Show changes; kept up to date while you type. */
let changesBase = null; // { iri, path, form }: what Show changes compares with
async function markChanges() {
  const formEl = $(".ed-form");
  if (!editor || editor.onto || !formEl || !editor.changesLine) return;
  formEl.querySelectorAll(".ed-was").forEach((x) => x.remove());
  formEl.querySelectorAll(".ed-changed").forEach((x) => x.classList.remove("ed-changed"));
  formEl.querySelectorAll(".ed-changed-mark").forEach((x) => x.remove());
  const line = editor.changesLine;
  if (!showingChanges()) { line.hidden = true; return; }
  const { form } = editor;
  if (!changesBase || changesBase.iri !== form.iri || changesBase.path !== editor.file.path || changesBase.version !== V.version) {
    line.hidden = false;
    line.textContent = "Comparing with the published version…";
    try {
      changesBase = { iri: form.iri, path: editor.file.path, version: V.version, form: await publishedForm() };
    } catch (err) {
      line.textContent = `Could not read the published version. ${plainError(err)}`;
      return;
    }
    if (editor.form !== form) return; // another term meanwhile
  }
  const base = changesBase.form;
  line.hidden = false;
  if (!base) { line.textContent = "New in your changes: all of it is new."; return; }
  const lang = S.defaultLanguage;
  const pick = (f, key, byLang) => (byLang ? (f[key] || {})[lang] : f[key]);
  const empty = (x) => x === undefined || x === null || x === "" || (Array.isArray(x) && !x.length);
  const differ = (a, b) => (empty(a) && empty(b) ? false : sameJson(a) !== sameJson(b));
  const found = [];
  for (const [key, at, byLang] of CHANGE_FIELDS) {
    const before = pick(base, key, byLang), now = pick(form, key, byLang);
    if (!differ(before, now)) continue;
    const el = formEl.querySelector(`[data-field="${at}"]`);
    const name = el ? (el.querySelector(":scope > span")?.textContent || at).replace(/required$/, "").trim() : FIELD_WORDS[key] || key;
    found.push(el ? [name, el] : name);
    if (!el) continue;
    el.classList.add("ed-changed");
    const was = key === "status" ? (before ? before[0].toUpperCase() + before.slice(1) : "") : key === "module" ? moduleTitle(before) : sayValue(before);
    el.append(h("p", { class: "ed-was" }, h("span", { class: "ed-was-word" }, "Before: "), was || h("em", {}, "empty")));
    const fold = el.closest("details");
    if (fold && !fold.querySelector(":scope > summary .ed-changed-mark")) fold.querySelector(":scope > summary").append(h("span", { class: "badge changed ed-changed-mark" }, "Changed"));
  }
  // Texts in the other languages: marked at their section.
  const otherLang = CHANGE_FIELDS.filter(([, , byLang]) => byLang).some(([key]) =>
    Object.keys({ ...(base[key] || {}), ...(form[key] || {}) }).some((l) => l !== lang && differ((base[key] || {})[l], (form[key] || {})[l])));
  if (otherLang) {
    found.push("other languages");
    const head = [...formEl.querySelectorAll(".ed-section > h2, .ed-section > summary > h2")].find((x) => x.textContent === "Other languages");
    if (head) head.after(h("span", { class: "badge changed ed-changed-mark" }, "Changed"));
  }
  const go = (el) => (e) => {
    e.preventDefault();
    const fold = el.closest("details"); if (fold) fold.open = true;
    el.scrollIntoView({ block: "center" });
    el.querySelector("input, textarea, select")?.focus({ preventScroll: true });
  };
  // Only when it says something else: redrawn while a link in it is being clicked, the click would be lost.
  const key = JSON.stringify(found.map((x) => (Array.isArray(x) ? x[0] : x)));
  if (line.dataset.said === key) return; // the fields stay while the form is open; a new form has a new line
  line.dataset.said = key;
  line.replaceChildren(...(found.length ? ["Changed since it was published: ",
    ...found.flatMap((x, i) => [i ? ", " : "", Array.isArray(x) ? h("a", { href: "#", onclick: go(x[1]) }, x[0]) : x]), "."]
    : ["Nothing changed: it is as published."]));
}

// -- routing ----------------------------------------------------------------------------------------

function go(hash) {
  if (location.hash.slice(1) === hash) route();
  else location.hash = hash;
}

function isDirty() {
  return !!(editor && editor.dirty);
}

/** What the open, changed form is about, for messages: "the class Shipment", "a new term". */
function editorSubject() {
  if (editor.subject) return editor.subject();
  const kind = editor.onto ? what(editor.form.kind) : "term";
  const name = (editor.form.labels?.[S.defaultLanguage] || "").trim();
  return editor.form.isNew ? (name ? `the new ${kind} "${name}"` : `a new ${kind}`) : `the ${kind} "${name || editor.id}"`;
}

/** Someone wants to go elsewhere (`hash`) with unsaved changes: ask, where they are, whether to save them
 * first, discard them, or stay. */
function askLeave(hash) {
  const table = !editor.saveBtn; // changed rows in the table view
  const canSave = !table && !editor.readOnly;
  const fields = editor.onto && editor.original ? changedFields(editor.original, editor.form) : [];
  if (editor.article || editor.group) { // an article or a group: its own words
    const saveAndGo = h("button", { class: "ed-btn primary", type: "button", onclick: async () => { $("#ed-dialog").close(); await saveOpen(); if (!isDirty()) go(hash); } }, "Save and go on");
    dialog(h("h2", {}, "Unsaved changes"), h("p", {}, `You changed ${editorSubject()} and haven't saved it yet.`),
      h("div", { class: "ed-actions" }, editor.readOnly ? null : saveAndGo,
        h("button", { class: "ed-btn", type: "button", onclick: () => { $("#ed-dialog").close(); editor.dirty = false; go(hash); } }, "Discard changes"),
        closeButton("Keep editing")));
    return (editor.readOnly ? $("#ed-dialog").querySelector("button") : saveAndGo).focus();
  }
  const saveAndGo = h("button", { class: "ed-btn primary", type: "button", onclick: async () => {
    $("#ed-dialog").close();
    await saveOpen();
    if (!isDirty()) go(hash); // not saved (a problem to fix first): the form shows why
  } }, "Save and go on");
  dialog(h("h2", {}, "Unsaved changes"),
    h("p", {}, table ? `You changed ${editor.form.labels[S.defaultLanguage]} and haven't saved them.`
      : `You changed ${editorSubject()}${fields.length ? ` (${fields.join(", ")})` : ""} and haven't saved it yet.`),
    h("p", { class: "muted" }, canSave ? "Save your changes before you go on, or discard them." : "Discard your changes to go on, or stay to save them."),
    h("div", { class: "ed-actions" }, canSave ? saveAndGo : null,
      h("button", { class: "ed-btn", type: "button", onclick: () => { $("#ed-dialog").close(); editor.dirty = false; go(hash); } }, "Discard changes"),
      closeButton("Keep editing")));
  (canSave ? saveAndGo : $("#ed-dialog").querySelector("button")).focus();
}

// -- the split Save (on GitHub): save, or save and submit for review ------------------------

const SAVE_KEY = "termloom.editor.saveThen";
const submitAfter = () => { try { return localStorage.getItem(SAVE_KEY) === "submit"; } catch { return false; } };
/** Whether Save can go on to submitting: on GitHub, with changes not yet submitted. */
const splitSave = () => !!B && B.kind === "github" && !B.pull;

/** Saves with `run` (save or saveItem); with "Save and submit…" chosen, then shows the changes to check and
 * submit, once it saved (or there was nothing to save). */
async function saveThen(run) {
  const then = splitSave() && submitAfter();
  await run();
  if (then && !isDirty()) showChanges();
}

/** The form's Save, with its choice beside it on GitHub: Save (into your changes) or Save and
 * submit… (then check your changes and submit them); the last choice is remembered. In review, Save says
 * where the change goes: to the proposal. */
function saveButtons(saveBtn, run) {
  if (!B || B.kind !== "github") return [saveBtn];
  const base = saveBtn.textContent; // Save, or Add term
  if (B.pull) {
    if (base === "Save") saveBtn.textContent = `Save to proposal #${B.pull.number}`;
    saveBtn.title = "Adds this change to your proposal, which waits for a review. Nothing is published until a maintainer approves it.";
    editor.saveLabel = saveBtn.textContent;
    return [saveBtn];
  }
  const label = () => { saveBtn.textContent = submitAfter() ? `${base} and submit…` : base; editor.saveLabel = saveBtn.textContent; };
  label();
  const menu = h("details", { class: "ed-menu ed-save-menu" });
  const choose = (submit) => {
    try { if (submit) localStorage.setItem(SAVE_KEY, "submit"); else localStorage.removeItem(SAVE_KEY); } catch { /* private mode */ }
    menu.open = false;
    label();
    saveThen(run);
  };
  const item = (submit, text, sub) => h("button", { type: "button", class: "ed-menu-item", role: "menuitemradio", "aria-checked": String(submitAfter() === submit),
    onclick: () => choose(submit) }, h("span", {}, text), h("small", { class: "muted" }, sub));
  menu.append(h("summary", { class: "ed-btn primary ed-save-more", "aria-label": "Save options" }),
    h("div", { class: "ed-menu-list", role: "menu" },
      item(false, base, "Keep it in your changes, to submit later"),
      item(true, `${base} and submit…`, "Then check your changes and submit them for review")));
  menu.addEventListener("toggle", () => menu.querySelectorAll("[role=menuitemradio]").forEach((b, i) => b.setAttribute("aria-checked", String(submitAfter() === (i === 1)))));
  return [h("span", { class: "ed-split" }, saveBtn, menu)];
}

/** Save what is open: a term's or class's form, or an article. */
const saveOpen = () => (editor.save ? editor.save() : editor.onto ? saveItem() : save());

/** An action that needs the changes saved first: say so where it is seen, and point at the Save button. */
function saveFirst() {
  toast(`Save or undo your changes to ${editorSubject()} first.`);
  const btn = editor.saveBtn;
  if (btn) {
    btn.classList.remove("ed-attention");
    void btn.offsetWidth; // restart the animation
    btn.classList.add("ed-attention");
  }
}

let lastHash = "";
function route() {
  if (suppressHash) { suppressHash = false; return; }
  if (/(?:^#|&)token=/.test(location.hash) && S.mode !== "local") {
    connect().then(() => route()); // connect() takes the token out of the address
    return;
  }
  const hash = location.hash.slice(1);
  if (isDirty() && hash !== lastHash) {
    suppressHash = true;
    location.hash = lastHash;
    askLeave(hash);
    return;
  }
  if (hash !== lastHash) {
    notice(baseNotice.text, baseNotice.error);
    window.scrollTo(0, 0); // a new page starts at the top
    $("#ed-content").scrollTop = 0;
  }
  lastHash = hash;
  $("#ed-sb-save").textContent = "";
  queueMicrotask(statusChecks); // once the page has set the module
  if (!/(?:^|&)(?:term|group|class|individual)=/.test(hash)) renderInspector(null);
  // key=value pairs; a bare key ("&edit") has the value "".
  const params = Object.fromEntries(hash.split("&").filter(Boolean).map((kv) => { const [k, v = ""] = kv.split("=").map(decodeURIComponent); return [k, v]; }));
  editor = null;
  if (params.graph) { params.map = params.graph; params.classes = ""; } // the old whole-module graph's address
  const onto = ["class", "newclass", "newproperty", "individual", "newindividual", "onto", "classes"].some((k) => params[k] !== undefined);
  if (articlesOn() && ["article", "newarticle", "articles", "articletodo"].some((k) => params[k] !== undefined)) {
    setSide("articles");
    if (params.articletodo !== undefined) return renderArticleTodo();
    if (params.articles !== undefined) { setModule(params.articles || module); return renderArticles(params.articles || module); }
    if (params.newarticle !== undefined) {
      setModule(params.newarticle || module);
      if (!canWrite) return renderMessage("New article", B ? "You can't change this vocabulary." : "Sign in to write an article.");
      renderTree();
      return openNewArticle(params.newarticle || module, { about: params.about || "", title: params.title || "" });
    }
    renderTree();
    return openArticle(params.article);
  }
  if (onto || params.term || params.group || params.newgroup || params.new || params.table || params.board || params.mapping || params.module || params.map) setSide(onto ? "ontology" : "terms");
  if (params.module) setModule(params.module);
  if (params.onto) { setModule(params.onto); return renderOntoWelcome(params.onto); }
  if (params.map !== undefined) { if (params.map) setModule(params.map); return renderMap(params.map, params.classes !== undefined ? "classes" : "terms"); }
  if (params.class) {
    const item = O.items.get(S.ontologyNs + params.class) || O.items.get(params.class);
    if (item && item.module) setModule(item.module);
    if (!item) return renderMessage("Not found", `There is no class or property "${params.class}".`);
    return modeOf(params) === "read" ? renderPage(item.iri) : openItem(item.iri);
  }
  if (params.newclass) {
    setModule(params.newclass);
    return openNewItem(params.newclass, "class", { parent: params.under ? S.ontologyNs + params.under : "", term: params.term ? S.baseIri + params.term : "" });
  }
  if (params.newproperty) { setModule(params.newproperty); return openNewItem(params.newproperty, "object", { domain: params.domain ? S.ontologyNs + params.domain : "" }); }
  if (params.individual) {
    const item = O.items.get(S.individualsNs + params.individual) || O.items.get(params.individual);
    if (item && item.module) setModule(item.module);
    if (!item || item.kind !== "individual") return renderMessage("Not found", `There is no individual "${params.individual}".`);
    return modeOf(params) === "read" ? renderPage(item.iri) : openItem(item.iri);
  }
  if (params.newindividual) {
    setModule(params.newindividual);
    return openNewItem(params.newindividual, "individual", { type: params.type ? S.ontologyNs + params.type : "" });
  }
  if (params.group) { // a group of terms (skos:Collection): its page
    const x = V.groups.get(S.baseIri + params.group) || V.groups.get(params.group);
    if (x && x.module) setModule(x.module);
    if (!x) return renderMessage("Group not found", `There is no group "${params.group}".`);
    return modeOf(params) === "read" || !x.editable ? renderPage(x.iri) : renderGroupForm(x.iri);
  }
  if (params.newgroup) {
    setModule(params.newgroup);
    if (!canWrite) return renderMessage("New group", B ? "You can't change this vocabulary." : "Sign in to make a group.");
    const seed = groupSeed; // the table view's terms, handed over without putting them in the address
    groupSeed = [];
    return renderGroupForm(null, params.newgroup, seed);
  }
  if (params.term) {
    const t = V.terms.get(S.baseIri + params.term) || V.terms.get(params.term);
    if (t && t.module) setModule(t.module);
    if (!t) return renderMessage("Term not found", `There is no term "${params.term}".`);
    return modeOf(params) === "read" ? renderPage(t.iri) : openTerm(t.iri);
  }
  if (params.new) { setModule(params.new); return openNew(params.new, params.under ? [S.baseIri + params.under] : [], { name: params.name, definition: params.definition }); }
  if (params.table) { setModule(params.table); return renderTable(params.table); }
  if (params.board) { setModule(params.board); return renderBoard(params.board); }
  if (params.mapping) { setModule(params.mapping); return renderMapping(params.mapping, params.with || ""); }
  if (params.facets !== undefined) return renderFacets(readState(params.facets));
  if (params.view) {
    const v = views.has(params.view) ? readView(views.get(params.view)) : null;
    if (!v) return renderMessage("View not found", `There is no saved view "${params.view}".`);
    if (v.connections) return renderConnectionsView(params.view, v);
    if (v.map) return renderMap(V.s.modules?.some((m) => m.id === v.map.at) ? v.map.at : "", v.map.of, { at: v.map.at, colour: v.map.colour, view: params.view });
    return renderFacets({ ...v, view: params.view });
  }
  if (params.pattern !== undefined) return renderPattern(params.pattern, params.in || "");
  if (params.review !== undefined) return params.review ? renderReviewRoom(Number(params.review)) : renderProposals();
  if (params.signin !== undefined || hash === "signin") return renderSignIn();
  if (params.rules !== undefined) return renderTermRules();
  if (params.settings !== undefined) return renderSettings(params.settings);
  if (params.module) return renderModule(params.module);
  renderInbox();
}

// -- Read mode: the entity page, as on the website ---------------------------------------------------

const MODE_KEY = "termloom.editor.mode";

/** The terms, classes and individuals opened last (at most 8, newest first), kept in this browser per
 * vocabulary: the Workspace and the palette offer them, to go back to without searching. */
const RECENT = 8;
const recentKey = () => `termloom.editor.recent.${S.baseIri}`;
function recentlyOpened() {
  try { return (JSON.parse(localStorage.getItem(recentKey())) || []).filter((v) => V.terms.has(v) || O.items.has(v)); } catch { return []; }
}
function remember(v) {
  try { localStorage.setItem(recentKey(), JSON.stringify([v, ...recentlyOpened().filter((x) => x !== v)].slice(0, RECENT))); } catch { /* private mode */ }
}
const recentName = (v) => (V.terms.has(v) ? V.label(v) : O.name(v));
/** Read or Edit: as the address says (&read, &edit), else as the person last chose (Read at first). Viewers
 * who can't change anything always read. */
function modeOf(params) {
  if (!canWrite) return "read";
  const mode = params.edit !== undefined ? "edit" : params.read !== undefined ? "read" : (localStorage.getItem(MODE_KEY) || "read");
  localStorage.setItem(MODE_KEY, mode);
  return mode;
}
/** The address of an entity's page in the editor (without a mode: the person's choice applies). */
function pageHash(v) {
  if (V.terms.has(v)) return `term=${encodeURIComponent(V.terms.get(v).id)}`;
  if (V.groups.has(v)) return `group=${encodeURIComponent(V.groups.get(v).id)}`;
  const item = O.items.get(v);
  return item ? `${item.kind === "individual" ? "individual" : "class"}=${encodeURIComponent(item.id)}` : "";
}

/** Read mode: the entity page (page.js), as the website shows it, built from the files as they are now,
 * with this editor's own additions: Edit, the open feedback and the history of the file. */
function renderPage(v) {
  editor = null;
  pageKey = v;
  remember(v);
  renderTree();
  const d = entity(V, O, v, { provenance, editorial: true }); // editors read their notes here; the website doesn't show them
  const kind = d.kind;
  const editable = canWrite && (kind === "term" ? V.terms.get(v).editable : kind === "group" ? V.groups.get(v).editable : O.items.get(v).editable && ["class", "object", "datatype", "individual"].includes(kind));
  const article = h("div", { class: "ed-page" });
  article.innerHTML = pageHtml(d, {
    ...pageCtx(),
    moduleHref: (m) => `#${kind === "term" || kind === "group" ? "module" : "onto"}=${encodeURIComponent(m.id)}`,
    history: null, file: d.path, source: V.files.get(d.path)?.text || "",
    slots: { connections: '<div class="lens-slot"></div>' },
    articles: articleSection(v),
  });
  fillArticleSection(article, v, { editable });
  const slot = article.querySelector(".lens-slot");
  const lens = slot && lensView(V, O, v, { href: pageCtx().href, go: (k) => go(pageHash(k)), diff: changed.size ? changesNow : null, context: true, band: BAND, ...pictureSaving() });
  if (lens && picturesOnRequest()) slot.replaceWith(h("button", { class: "ed-btn small", type: "button", onclick: (e) => e.currentTarget.replaceWith(lens) }, "Show the picture"));
  else if (lens) slot.replaceWith(lens);
  else if (slot) { if (slot.previousElementSibling?.textContent === "Connections" && kind !== "term") slot.previousElementSibling.remove(); slot.remove(); }
  for (const b of article.querySelectorAll("button.copy")) b.addEventListener("click", () => { navigator.clipboard?.writeText(b.dataset.copy); toast("Copied."); });
  const site = kind === "term" ? termUrl(d.id) : `${S.siteUrl || "../"}${kind === "individual" ? "i" : kind === "group" ? "g" : "o"}/${encodeURIComponent(d.id)}.html`;
  const bar = h("div", { class: "ed-page-bar" },
    editable ? h("button", { class: "ed-btn primary", type: "button", title: "Edit (E)", onclick: (e) => { slowWay(e, "edit"); go(`${pageHash(v)}&edit`); } }, icon("pencil"), "Edit") : null,
    moreMenu(kind === "term" && editable ? [writeAction(v), ...termActions(v, (run) => inForm(v, run))]
      : kind === "group" ? [editable ? { label: "Delete group…", run: () => askDeleteGroup(v) } : null, { label: "Copy link", run: copyLink }]
      : [editable ? writeAction(v) : null, { label: "Copy link", run: copyLink }]),
    h("a", { href: site, target: "_blank", rel: "noopener", class: "small" }, "View on the website", icon("external-link", { end: true })),
    !canWrite && !B ? h("span", { class: "muted small" }, ["Viewing only. ", h("a", { href: "#signin" }, "Sign in"), " to make changes."]) : null);
  const crumbs = article.querySelector(".crumbs");
  if (crumbs) { bar.prepend(crumbs); bar.classList.add("ed-page-head"); } // where you are, then the actions
  $("#ed-content").replaceChildren(bar, article);
  renderInspector(v, d.path);
  if (kind === "term" && editable && B) sectionPencils(article, v);
}

// -- editing one part of a term from Read mode --------------------------------------------

/** The parts of a term's page that a pencil edits in place: where it is on the page, its name, and its fields. */
const PAGE_PARTS = [
  { at: ".card-top", name: "the name and definition", fields: (form, lang) => [
    inlineText(form, "labels", lang, "Name"), inlineText(form, "definitions", lang, "Definition", { long: true }),
    h("div", { class: "ed-field" }, h("span", {}, "Other names"), chips(form, lang, false))] },
  { at: "section.usage", name: "how to use it", fields: (form, lang) => [
    inlineText(form, "scopeNotes", lang, "Scope", { long: true, rows: 2 }),
    h("div", { class: "ed-field" }, h("span", {}, "Usage rules"), usageRules(form, lang, false))] },
  { at: "section.examples", name: "the examples", fields: (form, lang) => [
    h("div", { class: "ed-field" }, h("span", {}, "Examples"), exampleList(form, lang, false))] },
];

function inlineText(form, key, lang, label, { long = false, rows = 3 } = {}) {
  const props = { class: "ed-input", value: form[key][lang] || "", name: `${key}-${lang}`, oninput: (e) => { form[key][lang] = e.target.value; markDirty(); } };
  return h("label", { class: "ed-field" }, h("span", {}, label), long ? h("textarea", { ...props, rows }, form[key][lang] || "") : h("input", props));
}

/** A pencil on each part of the page that can be edited in place. */
function sectionPencils(article, v) {
  for (const part of PAGE_PARTS) {
    const el = article.querySelector(part.at);
    if (!el) continue;
    const head = el.querySelector(":scope > h2");
    const pencil = h("button", { type: "button", class: "ed-btn small ed-pencil", "aria-label": `Edit ${part.name}`, title: `Edit ${part.name} here`,
      onclick: () => editPart(v, part, el) }, icon("pencil"), "Edit");
    if (head) head.append(pencil); else el.prepend(pencil);
  }
}

/** One part of the page as a small form in its place, with Save and Cancel beside it: a quick change without
 * opening the whole form. Saved, the page shows it again, where you were. */
async function editPart(v, part, el) {
  if (isDirty()) return saveFirst();
  const t = V.terms.get(v);
  let file;
  try {
    const live = await B.read(t.path);
    if (live && live.text !== V.files.get(t.path)?.text) V.setFile(t.path, live.text);
    const parsed = V.files.get(t.path);
    file = { path: t.path, sha: live ? live.sha : null, text: parsed.text, prefixes: parsed.prefixes, triples: parsed.triples, error: parsed.error };
  } catch (e) {
    return failed("Could not load the term", e);
  }
  if (file.error) return toast(`This term's file can't be changed here: ${file.error}`);
  const lang = S.defaultLanguage;
  const form = V.toForm(v, file.triples, t.module);
  const saveBtn = h("button", { type: "button", class: "ed-btn primary" }, "Save");
  const problems = h("ul", { class: "ed-problems", "aria-live": "polite" });
  const back = () => { editor = null; renderPage(v); };
  editor = { form, original: clone(form), file, id: t.id, dirty: false, readOnly: false, inline: true, saveBtn,
    save: () => saveInline(problems, back) };
  saveBtn.addEventListener("click", () => editor.save());
  const box = h("form", { class: "ed-part-edit", "aria-label": `Edit ${part.name}`, onsubmit: (e) => { e.preventDefault(); editor.save(); },
    onkeydown: (e) => { if (e.key === "Escape" && !e.defaultPrevented && !e.target.closest(".ed-suggest")) { e.preventDefault(); cancel(); } } },
    h("p", { class: "ed-part-edit-head" }, `Editing ${part.name}`), ...part.fields(form, lang), problems,
    h("div", { class: "ed-part-edit-actions" }, saveBtn, h("button", { type: "button", class: "ed-btn", onclick: () => cancel() }, "Cancel"),
      h("a", { href: `#${pageHash(v)}&edit`, class: "small" }, "All fields")));
  const cancel = () => { if (editor) editor.dirty = false; back(); };
  const keep = el.querySelector(":scope > .crumbs, :scope > .kind");
  el.replaceChildren(...(keep ? [keep] : []), box);
  box.querySelector("input, textarea")?.focus();
}

/** Saves the part edited in place (editPart): the checks first, then only the term's file. */
async function saveInline(problemsEl, back) {
  if (!editor || !editor.inline || editor.saving) return;
  const { form } = editor;
  if (!editor.dirty) { toast("Nothing to save: nothing was changed."); return back(); }
  const errors = V.check(form, editor.id).filter((p) => p.level === "error");
  problemsEl.replaceChildren(...errors.map((p) => h("li", { class: "error" }, p.message)));
  if (errors.length) return;
  const name = form.labels[S.defaultLanguage] || editor.id;
  const changes = V.fileChanges(V.terms.get(form.iri), editor.file, { ...form });
  if (changes.length === 1 && changes[0].text === editor.file.text) { editor.dirty = false; toast("Nothing to save: nothing was changed."); return back(); }
  const what = Vocabulary.describe(editor.original, form);
  editor.saving = true;
  editor.saveBtn.disabled = true;
  saveStatus("Saving…");
  const y = scrollY;
  try {
    await B.commit(changes, `Change ${what || "details"} of "${name}"`, []);
    for (const c of changes) V.setFile(c.path, c.text);
    editor.dirty = false;
    await refreshChanges();
    savedAt.set(form.iri, new Date());
    saveStatus(savedNote(form.iri));
    toast(`Saved "${name}".`);
    reportChecks(changes.map((c) => c.path));
    back();
    scrollTo(0, y);
  } catch (e) {
    editor.saving = false;
    editor.saveBtn.disabled = false;
    saveStatus("");
    if (e instanceof ConflictError) { notice(e.message, true); editor.dirty = false; return back(); }
    failed("Could not save", e);
  }
}
/** A "More actions" menu: the actions not needed every time, out of the way, with the one that destroys
 * something set apart at the end. items: [{label, run, danger}] (null entries are left out). */
function moreMenu(items) {
  const menu = h("details", { class: "ed-menu" });
  const list = items.filter(Boolean);
  const plain = list.filter((x) => !x.danger);
  const danger = list.filter((x) => x.danger);
  const button = (x) => h("button", { type: "button", class: `ed-menu-item${x.danger ? " danger" : ""}`,
    onclick: () => { menu.open = false; x.run(); } }, x.label);
  menu.append(h("summary", { class: "ed-btn" }, "More actions"),
    h("div", { class: "ed-menu-list" }, ...plain.map(button), danger.length ? h("hr") : "", ...danger.map(button)));
  menu.addEventListener("keydown", (e) => { if (e.key === "Escape" && menu.open) { e.stopPropagation(); menu.open = false; menu.querySelector("summary").focus(); } });
  document.addEventListener("click", (e) => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  return menu;
}

/** An action on a term chosen in Read mode that needs its form (merge, deprecate…): open the form, then run it. */
let pendingAction = null;
let pageKey = null; // the entity Read mode showed last (renderPage), for the palette's actions on it
function inForm(v, run) {
  return () => { pendingAction = run; go(`${pageHash(v)}&edit`); };
}

/** How the editor draws page.js's pages and sections: links go to the editor's own pages. */
const pageCtx = () => ({ V, O, href: (k) => { const x = pageHash(k); return x ? `#${x}` : null; }, home: null });

// -- Edit mode: the page made editable ------------------------------------------------------------------

/** The key of what the open form is about (for a new one: the key it would get). */
function formKey() {
  const { form } = editor;
  if (form.iri) return form.iri;
  return editor.onto ? O.iriFor(form.kind, editor.id || "new") : S.baseIri + (editor.id || "new");
}

/** The open form's file as it would be saved (Turtle). */
function formTurtle() {
  const key = formKey();
  return editor.onto
    ? V.write(O.applyForm(editor.file.triples, { ...O.tidy(editor.form), iri: key }), editor.file.prefixes)
    : V.write(V.applyForm(editor.file.triples, { ...editor.form, iri: key }), editor.file.prefixes);
}

/** `draw(d)` with the page's data (page.js entity) as the form would make it: the form's file is put in the
 * model, drawn from and taken out again (so names come from the form too). Proportional to the file: about
 * 10 ms for a class at 20,000 terms. */
function withPreview(draw) {
  const { form } = editor;
  if (editor.file.error) return null;
  const key = formKey();
  const path = editor.file.path || (editor.onto ? O.pathFor(form.module, editor.id || "new", form.kind) : V.pathFor(form.module, editor.id || "new"));
  let text;
  try { text = formTurtle(); } catch { return null; }
  const before = V.files.has(path) ? V.files.get(path).text : null;
  V.setFile(path, text);
  try {
    const d = entity(V, O, key);
    return d ? draw(d) : null;
  } finally {
    V.setFile(path, before);
  }
}

/** Above a form's name, as on the page: what kind it is. */
const kindLine = (kind) => h("p", { class: "ed-kind" }, PAGE_KINDS[kind] || "Property");

/** Under a form's name, as on the page: "In short", kept up to date while typing. */
function liveSummary() {
  editor.summaryEl = h("div", { class: "entity ed-live", "aria-live": "polite", "aria-label": "In short, as you've filled it in", hidden: true });
  return editor.summaryEl;
}

/** Under the definition: the definition assistant (define.js), for terms and classes. */
function assistBox() {
  editor.assistEl = h("div", { class: "ed-assist", "aria-live": "polite" });
  return editor.assistEl;
}

/** Does term `v` say it is related to `self` (skos:related is stated on either side)? */
function relatedBack(v, self) {
  const t = V.terms.get(v);
  const f = t && V.files.get(t.path);
  return !!f && f.triples.some(([s, p, o]) => s.v === v && p.v === NS.skos + "related" && o.v === self);
}

function drawAssist() {
  const box = editor.assistEl;
  if (!box) return;
  const { form } = editor;
  const lang = S.defaultLanguage;
  const kind = editor.onto ? "class" : "term";
  const parentsField = kind === "term" ? "broader" : "superclasses";
  const r = definitionHelp(V, O, { key: form.iri || "", kind, lang, label: form.labels[lang] || "",
    synonyms: (editor.onto ? form.otherNames : form.synonyms)[lang] || [], definition: form.definitions[lang] || "", parents: form[parentsField] });
  const definitionInput = () => $(`.ed-form [data-field="definition"] textarea`);
  const out = [];
  if (r.start) {
    out.push(h("p", {}, h("button", { class: "ed-btn link", type: "button", onclick: () => {
      form.definitions[lang] = r.start;
      const ta = definitionInput();
      ta.value = r.start;
      ta.focus();
      ta.setSelectionRange(r.start.length, r.start.length);
      markDirty();
    } }, `Start with “${r.start.trim()} …”`), h("span", { class: "ed-hint" }, " Say what kind of thing it is, then what sets it apart.")));
  }
  if (r.notes.length) {
    out.push(h("ul", { class: "ed-assist-notes" }, r.notes.map((n) => h("li", { class: n.level }, n.text,
      n.add && !editor.readOnly ? [" ", h("button", { class: "ed-btn link", type: "button", onclick: () => {
        if (!form[parentsField].includes(n.add)) form[parentsField].push(n.add);
        markDirty();
        editor.onto ? renderItemForm() : renderForm();
      } }, `Add ${O.name(n.add) || V.label(n.add)} as ${kind === "term" ? "broader term" : "broader class"}`)] : null))));
  }
  // Other terms the definition names that aren't linked yet: link them as related terms.
  if (kind === "term" && !editor.readOnly) {
    const self = form.iri || S.baseIri + (editor.id || "");
    const near = new Set([self, ...form.broader, ...form.related, ...V.ancestors(self, form.broader), ...(form.iri ? V.childrenOf(form.iri) : [])]);
    const loose = [...new Set(mentionsIn(V, O, form.definitions[lang] || "", { lang, kind: "term", self }).map((m) => m.iri))]
      .filter((v) => !near.has(v) && !V.ancestors(v).has(self) && !relatedBack(v, self));
    if (loose.length) {
      out.push(h("p", { class: "ed-mentions ed-hint" }, `It mentions ${loose.length === 1 ? "another term" : "other terms"}: `,
        ...loose.slice(0, 6).flatMap((v, k) => [k ? ", " : "", h("button", { class: "ed-btn link", type: "button", title: `Add ${V.label(v)} to the related terms`, onclick: () => {
          if (!form.related.includes(v)) form.related.push(v);
          markDirty();
          renderForm();
        } }, `+ ${V.label(v)}`)]), " (link as related)"));
    }
  }
  if (r.siblings.length) {
    out.push(h("details", { class: "ed-siblings", open: !!(form.definitions[lang] || "").trim() && box.dataset.siblings !== "closed",
      ontoggle: (e) => { box.dataset.siblings = e.target.open ? "open" : "closed"; } },
      h("summary", {}, `What sets it apart from the others of its kind (${r.siblings.length + r.moreSiblings})`),
      h("ul", {}, r.siblings.map((x) => h("li", {}, h("a", { href: `#${pageHash(x.key)}&read`, target: "_blank" }, x.name),
        x.definition ? h("span", { class: "muted small" }, ` · ${x.definition.length > 160 ? x.definition.slice(0, 157) + "…" : x.definition}`) : null)),
        r.moreSiblings ? h("li", { class: "muted small" }, `and ${r.moreSiblings} more`) : null)));
  }
  box.replaceChildren(...out);
}

let liveTimer = 0;
/** Update "In short" and the assistant, shortly after the last change. */
function scheduleLive() {
  clearTimeout(liveTimer);
  liveTimer = setTimeout(refreshLive, 150);
}
function refreshLive() {
  if (!editor || !editor.summaryEl) return;
  const html = withPreview((d) => summaryHtml(d, pageCtx(), { all: true })) || "";
  editor.summaryEl.innerHTML = html;
  editor.summaryEl.hidden = !html;
  drawAssist();
  drawHowMany();
}

// The characteristics a relationship's form asks as "how many" (one side each), not as checkboxes.
const HOW_MANY = ["functional", "inverseFunctional"];

/** "How many" on a relationship's form: for each side, at most one or any number (the characteristics At most one
 * value and Identifies), and under it the whole in words, with what the rules of the classes on each side add
 * (relationships.js), and the foreign keys in data bound to it. The questions and the sentence follow the form
 * (drawHowMany, from refreshLive); the choices are made once, so a choice keeps the focus. */
function howManyField(form, ro) {
  const choice = (k) => h("select", { disabled: ro, name: k, onchange: (e) => { form.characteristics[k] = e.target.value === "one"; markDirty(); } },
    h("option", { value: "many", selected: !form.characteristics[k] }, "Any number"),
    h("option", { value: "one", selected: !!form.characteristics[k] }, "At most one"));
  const parts = { forward: h("span", {}), reverse: h("span", {}), words: h("p", { class: "ed-hint", "aria-live": "polite" }), data: h("p", { class: "ed-hint" }) };
  editor.howMany = parts;
  const box = h("fieldset", { class: "ed-checks ed-howmany", dataset: { field: "howMany" } }, h("legend", {}, "How many"),
    h("label", { class: "ed-howmany-row" }, parts.forward, choice("functional")),
    h("label", { class: "ed-howmany-row" }, parts.reverse, choice("inverseFunctional")),
    parts.words, parts.data);
  drawHowMany();
  return box;
}

function drawHowMany() {
  const parts = editor && editor.howMany;
  if (!parts) return;
  const { form } = editor;
  const name = (v) => O.name(v) || v.split(/[/#]/).pop();
  const rel = relationship(O.g, form.iri || "", { functional: !!form.characteristics.functional, inverseFunctional: !!form.characteristics.inverseFunctional,
    domain: form.domain.filter(Boolean), range: form.range ? [form.range] : [] });
  const from = rel.from ? name(rel.from) : "thing", to = rel.to ? name(rel.to) : "thing";
  parts.forward.textContent = `How many ${pluralOf(to)} can one ${from} have through it?`;
  parts.reverse.textContent = `How many ${pluralOf(from)} can have it to one ${to}?`;
  parts.words.textContent = `${relationshipText(rel, name)} That is ${rel.shape}. The rules of the classes on each side count too, such as "exactly 1".`;
  const joins = form.iri ? joinsOf(dataUse).filter((j) => j.is === form.iri) : [];
  const kept = (j) => `${j.table}.${j.column} → ${j.joins} keeps at most one ${j.to ? name(j.to) : "row"} for each ${j.from ? name(j.from) : "row"} (${j.label})`;
  parts.data.textContent = joins.length ? `In the data: ${[...new Set(joins.map(kept))].join("; ")}.` : "";
  parts.data.hidden = !joins.length;
}

/** "Used by" on a form: what the rest of the project says about it (it doesn't change with the form). */
function usedBySection(form) {
  if (form.isNew) return null;
  const d = entity(V, O, form.iri);
  const html = d ? usedByHtml(d, pageCtx(), { heading: false }) : "";
  const data = usesOf(dataUse, form.iri);
  if (!html && !data.length) return null;
  const box = h("div", { class: "entity" });
  box.innerHTML = html;
  return h("section", { class: "ed-section" }, h("h2", {}, "Used by"),
    h("p", { class: "ed-hint" }, "Other parts of the project, and data, that use it. Check them when you change what it means."),
    html ? box : null,
    data.length ? h("ul", { class: "ed-data-use" }, data.map((u) => h("li", {}, "Data: ", usedBy(u), "."))) : null);
}

/** Why data that uses an entity stops it being deleted (validate's data-missing), or null. */
function dataVerdict(v, name) {
  const found = usesOf(dataUse, v);
  if (!found.length) return null;
  return { ok: false, reason: `${found.map((u) => usedBy(u)).join("; ")} still ${found.length === 1 && found[0].count === 1 ? "uses" : "use"} "${name}". Deprecate it instead, so the data team learns what to use in its place.` };
}

/** On a form: back to the page. */
const readLink = (v) => h("a", { href: `#${pageHash(v)}&read`, class: "small", title: "The page, as on the website" }, "Read");

/** What a module still needs for its next stage: readiness `r` ({next, nextLabel, ready, checks}). `live`:
 * worked out in the editor from the files as they are now (else: as of the published version). */
function readinessSection(m, r, live) {
  if (!r || !r.next) return null;
  const stages = S.stages || {};
  const keys = STAGE_ORDER.filter((k) => k in stages);
  const groups = [];
  for (const k of keys) {
    const when = k === m.stage ? "this stage" : k === r.next ? "next stage" : "still open";
    const checks = r.checks.filter((c) => c.stage === k && (when !== "still open" || !c.ok));
    if (checks.length) groups.push(h("h3", {}, stages[k], " ", h("span", { class: "muted small" }, when)),
      h("ul", { class: "checks" }, checks.map((c) => h("li", { class: c.ok ? "ok" : c.advice ? "advice" : "todo" },
        h("span", { class: "mark", "aria-hidden": "true" }, c.ok ? "✓" : c.advice ? "·" : "✗"), c.text,
        c.detail ? h("span", { class: "muted small" }, ` (${c.detail})`) : null,
        !c.ok && c.items.length ? h("span", { class: "muted small" }, ` · ${c.items.join(", ")}`) : null))));
  }
  const todo = r.checks.filter((c) => !c.ok && !c.advice).length;
  return h("section", { class: "ed-section" },
    h("h2", {}, r.ready ? `Ready to become a ${r.nextLabel.toLowerCase()}` : `Before it can become a ${r.nextLabel.toLowerCase()}: ${todo} to do`),
    ...groups,
    h("p", { class: "small muted" }, r.ready ? "A maintainer moves the module up by changing its stage in ontology.yaml."
      : live ? "These checks are of the files as they are now, with your changes." : "These checks are as of the published version."));
}

/** A module's readiness for data and AI: its score, and per check how many miss it, each a link to Find
 * and filter showing them. */
function aiReadinessSection(id, ai) {
  const m = ai.modules[id];
  if (!m || !m.total) return h("p", { class: "muted small" }, "Nothing to check for data and AI yet.");
  const pct = (x) => (x === null ? "–" : `${Math.round(x * 100)}%`);
  const link = (key, n, words) => h("a", { href: "#" + facetHash({ title: `${moduleTitle(id)}: ${words}`, filters: { module: [id], ready: key ? [key] : ai.checks.filter((c) => !c.module).map((c) => c.key) } }) }, String(n));
  const notReady = m.total - m.ready;
  return h("section", { class: "ed-section" },
    h("h2", {}, `Ready for data and AI: ${pct(m.score)}`),
    h("p", {}, `${m.ready} of ${m.total} terms, classes and properties pass every check`,
      ...(notReady ? [" (", link("", notReady, "missing details for data and AI"), " don't)."] : ["."])),
    h("ul", { class: "checks" }, ai.checks.map((c) => {
      const n = m.gaps[c.key];
      return h("li", { class: n ? "todo" : "ok" }, h("span", { class: "mark", "aria-hidden": "true" }, n ? "✗" : "✓"), c.text,
        n ? h("span", { class: "muted small" }, " · ", ...(c.module ? [m.items[c.key].join("; ")] : [link(c.key, n, c.gap), ` ${c.gap}`])) : null);
    })),
    h("p", { class: "small muted" }, "The checks and the minimum score are set in ontology.yaml (readiness.ai). termloom readiness --ai shows the same."));
}

/** A module's page: its stage, what the editor offers at that stage, and what it needs for the next one. */
/** The head of every view of a module (its overview, table, board and map): its name, a line under it, the
 * views to switch between (just above what they show), + New term and More actions with the rest of what
 * can be done to the module. One place for each, so the sidebar and the pages need no rows of buttons. */
const MODULE_VIEWS = [["module", "Overview"], ["table", "Table"], ["board", "Board"], ["map", "Map"]];
function moduleHead(id, view, sub = null) {
  const m = moduleOf(id);
  const href = (k) => `#${k}=${encodeURIComponent(id)}${k === "map" && side === "ontology" ? "&classes" : ""}`;
  return h("header", { class: "ed-mod-head" },
    h("h1", {}, m.title || id),
    sub ? h("p", { class: "ed-sub" }, sub) : null,
    h("div", { class: "ed-mod-bar" },
      h("nav", { class: "ed-viewswitch", "aria-label": `Views of ${m.title || id}` }, MODULE_VIEWS.map(([k, label]) =>
        h("a", { href: href(k), class: k === view ? "on" : null, "aria-current": k === view ? "page" : null }, label))),
      h("span", { class: "ed-spacer" }),
      canWrite ? h("button", { class: "ed-btn primary", type: "button", onclick: () => quickAdd({ module: id }) }, "+ New term") : null,
      moreMenu(moduleActions(id))));
}
/** What can be done to a module besides adding a term: More actions in its head (and the palette has them too). */
function moduleActions(id) {
  const importSheet = () => {
    const pick = () => $("#ed-content .ed-sheet input[type=file]")?.click();
    if (lastHash === `module=${id}`) pick(); else { go(`module=${id}`); setTimeout(pick, 50); }
  };
  return [
    canWrite ? { label: "New group of terms", run: () => go(`newgroup=${id}`) } : null,
    { label: "Match with other vocabularies", run: () => go(`mapping=${id}`) },
    canWrite ? { label: "Find and replace…", run: () => askReplace(id) } : null,
    { label: "Download for Excel", run: () => download(`${id}.xlsx`, writeXlsx(exportSheet(V, [id]), columnHelp(S)), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") },
    { label: "Download as CSV", run: () => download(`${id}.csv`, toCsv(exportSheet(V, [id])), "text/csv;charset=utf-8") },
    canWrite ? { label: "Import a spreadsheet…", run: importSheet } : null,
    ...(canWrite ? [...patterns.values()].filter((x) => x.pattern && (x.pattern.creates === "term" || hasOntology(id)))
      .map(({ pattern: pt }) => ({ label: `New from a pattern: ${pt.title}`, run: () => go(`pattern=${encodeURIComponent(pt.id)}&in=${id}`) })) : []),
  ];
}

function renderModule(id) {
  const m = moduleOf(id);
  if (!m.id) return renderInbox();
  renderTree();
  const stages = S.stages || {};
  const keys = STAGE_ORDER.filter((k) => k in stages);
  const at = keys.indexOf(m.stage);
  const offers = {
    vocabulary: "names, synonyms, definitions, examples and statuses",
    metadata: "names, synonyms, definitions, examples and statuses",
    taxonomy: "everything of a vocabulary, plus broader and narrower terms",
    thesaurus: "everything of a taxonomy, plus related terms, search-only names and links to other vocabularies",
    ontology: "everything of a thesaurus, plus classes and properties (the Ontology tab)",
    "knowledge-graph": "everything of an ontology",
  };
  const n = [...V.terms.values()].filter((t) => t.module === id).length;
  const parts = [
    moduleHead(id, "module", [`${n} terms${O.classes(id).length ? `, ${O.classes(id).length} classes` : ""}${m.steward ? ` · steward ${m.steward}` : ""} · `,
      h("a", { href: `${S.siteUrl || "../"}m/${encodeURIComponent(id)}/progress.html`, target: "_blank", rel: "noopener" }, "How far it is, on the website")]),
    h("ol", { class: "ladder", "aria-label": `Stage: ${m.stageLabel || m.stage}` }, keys.map((k, i) =>
      h("li", { class: i < at ? "done" : i === at ? "current" : null }, stages[k]))),
    h("p", {}, `This module is a `, h("strong", {}, (m.stageLabel || m.stage || "").toLowerCase()), `. The forms offer ${offers[m.stage] || offers.ontology}; fields of later stages appear when a term already uses them.`),
  ];
  if (m.readiness) parts.push(readinessSection(m, m.readiness, false) || "");
  else if (at < keys.length - 1) {
    // Worked out here, with the checks engine, for the files as they are now.
    const box = h("section", { class: "ed-section", "aria-busy": "true" }, h("p", { class: "muted" }, "Checking what it needs for the next stage…"));
    parts.push(box);
    const here = lastHash;
    (async () => {
      if (!questionsLoaded && B && B.questions) {
        try { questionResults = await B.questions(); checksRun = null; } catch { /* without the questions' results */ }
        questionsLoaded = true;
      }
      const result = await projectChecks();
      if (lastHash !== here || !box.isConnected) return;
      const raw = result && result.readiness[id];
      const r = raw && raw.next ? { ...raw, nextLabel: stages[raw.next] || raw.next, ready: raw.checks.every((c) => c.ok || c.advice) } : null;
      box.replaceWith(r ? readinessSection(m, r, true) : cantCheck("What it needs for the next stage", "termloom status"));
    })();
  }
  // Ready for data and AI (aiready.js): worked out with the checks engine, for the files as they are now.
  const aiBox = h("section", { class: "ed-section", "aria-busy": "true" }, h("p", { class: "muted small" }, "Checking whether it is ready for data and AI…"));
  parts.push(aiBox);
  const hereAi = lastHash;
  projectChecks().then((result) => {
    if (lastHash !== hereAi || !aiBox.isConnected) return;
    aiBox.replaceWith(result && result.ai ? aiReadinessSection(id, result.ai) : cantCheck("Readiness for data and AI", "termloom readiness --ai"));
  });
  parts.push(sheetSection(id), patternSection(id));
  parts.splice(3, 0, guidanceSection(id));
  const groups = groupsSection(id);
  if (groups) parts.splice(4, 0, groups);
  $("#ed-content").replaceChildren(h("div", { class: "ed-welcome" }, ...parts));
}

/** The module's groups of terms (groups.js): each with how many members, and whether in order. */
function groupsSection(id) {
  const mine = V.groupList(id);
  if (!mine.length) return null;
  return h("section", { class: "ed-section" }, h("h2", {}, "Groups of terms"),
    canWrite ? h("p", { class: "ed-hint" }, "Terms picked for a purpose, from any level or module. ", h("a", { href: `#newgroup=${encodeURIComponent(id)}` }, "New group")) : null,
    h("ul", {}, mine.map((x) => h("li", {}, h("a", { href: `#group=${encodeURIComponent(x.id)}` }, x.labels[S.defaultLanguage] || Object.values(x.labels)[0] || x.id),
      h("span", { class: "muted small" }, ` ${x.members.length} term${x.members.length === 1 ? "" : "s"}${x.ordered ? ", in order" : ""}`)))));
}

/** The group form (groups.js, model.js groupForm): its name and definition in each language, its members and
 * whether their order counts. An ordered group's members are moved by dragging, with Alt+↑/↓, or with the arrow
 * buttons. Saving writes the group's own file, <module>/_groups/<id>.ttl. */
function renderGroupForm(v, moduleId = null, members = []) {
  renderTree();
  const form = V.groupForm(v, moduleId);
  if (!v) form.members = members.filter((m) => V.terms.has(m) || V.groups.has(m));
  const lang = S.defaultLanguage;
  const others = S.languages.filter((l) => l !== lang);
  const original = JSON.stringify(form);
  let idTouched = false;
  const status = h("span", { class: "ed-status", role: "status" });
  const state = { group: true, form, dirty: !v && form.members.length > 0, readOnly: !canWrite, saveBtn: null, statusEl: status };
  state.subject = () => (form.isNew ? "the new group" : `the group "${V.groupName(form.iri)}"`);
  state.save = () => saveGroup();
  editor = state;
  const name = () => (form.labels[lang] || "").trim() || (form.isNew ? "New group" : form.id);
  const heading = h("h1", {}, form.isNew ? `New group in ${moduleTitle(form.module)}` : name());
  const problems = h("ul", { class: "ed-problems", "aria-live": "polite" });
  let attempted = false;
  const changed = () => {
    state.dirty = form.isNew || JSON.stringify(form) !== original;
    status.textContent = state.dirty ? "Unsaved changes" : "";
    if (!form.isNew) heading.textContent = name();
    showProblems();
  };
  const showProblems = () => {
    const found = V.checkGroup(form).filter((p) => attempted || p.level === "warning" || !form.isNew || (p.field !== "id" && p.field !== "label"));
    problems.replaceChildren(...found.map((p) => h("li", { class: p.level }, p.message)));
  };
  const text = (key, l, { long = false } = {}) => h(long ? "textarea" : "input", { class: "ed-input", lang: l || null, rows: long ? 3 : null, disabled: state.readOnly,
    value: long ? null : form[key][l] || "", name: `${key}-${l}`, oninput: (e) => {
      form[key][l] = e.target.value;
      if (form.isNew && key === "labels" && l === lang && !idTouched) { form.id = slugify(e.target.value); idBox.value = form.id; }
      changed();
    } }, long ? form[key][l] || "" : null);
  const field = (label, hint, control) => h("label", { class: "ed-field" }, h("span", {}, label), hint ? h("span", { class: "ed-hint" }, hint) : null, control);
  const idBox = h("input", { class: "ed-input", name: "id", value: form.id, disabled: state.readOnly, spellcheck: "false",
    oninput: (e) => { idTouched = true; form.id = e.target.value.trim(); changed(); } });

  // The members: a list, numbered when their order counts.
  const list = h("ol", { class: "ed-group-members", "aria-label": "Members" });
  const move = (i, by) => {
    const j = i + by;
    if (j < 0 || j >= form.members.length) return;
    [form.members[i], form.members[j]] = [form.members[j], form.members[i]];
    drawMembers(j);
    changed();
  };
  let dragged = -1;
  const drawMembers = (focus = -1) => {
    list.classList.toggle("ordered", form.ordered);
    list.replaceChildren(...form.members.map((m, i) => {
      const isGroup = V.groups.has(m);
      const label = isGroup ? V.groupName(m) : V.label(m);
      const where = isGroup ? "a group" : moduleTitle(V.terms.get(m)?.module) || "not in the vocabulary";
      const row = h("li", { class: "ed-member", tabindex: form.ordered && !state.readOnly ? "0" : null, draggable: form.ordered && !state.readOnly ? "true" : null,
        "aria-label": form.ordered ? `${i + 1}. ${label}` : null,
        ondragstart: (e) => { dragged = i; e.dataTransfer.effectAllowed = "move"; row.classList.add("dragging"); },
        ondragend: () => row.classList.remove("dragging"),
        ondragover: (e) => { if (dragged >= 0) e.preventDefault(); },
        ondrop: (e) => { e.preventDefault(); if (dragged < 0 || dragged === i) return; const [x] = form.members.splice(dragged, 1); form.members.splice(i, 0, x); dragged = -1; drawMembers(i); changed(); },
        onkeydown: (e) => { if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); move(i, e.key === "ArrowUp" ? -1 : 1); } } },
        form.ordered ? h("span", { class: "ed-member-step", "aria-hidden": "true" }, String(i + 1)) : null,
        h("a", { href: isGroup ? `#group=${encodeURIComponent(V.groups.get(m).id)}` : V.terms.has(m) ? `#term=${encodeURIComponent(V.terms.get(m).id)}` : null }, label),
        h("span", { class: "muted small" }, where),
        state.readOnly ? null : h("span", { class: "ed-member-actions" },
          form.ordered ? h("button", { type: "button", class: "ed-btn link", "aria-label": `Move ${label} up`, disabled: i === 0, onclick: () => move(i, -1) }, "↑") : null,
          form.ordered ? h("button", { type: "button", class: "ed-btn link", "aria-label": `Move ${label} down`, disabled: i === form.members.length - 1, onclick: () => move(i, 1) }, "↓") : null,
          h("button", { type: "button", class: "ed-btn link", "aria-label": `Take ${label} out of the group`, onclick: () => { form.members.splice(i, 1); drawMembers(); changed(); } }, "×")));
      return row;
    }));
    if (!form.members.length) list.replaceChildren(h("li", { class: "muted small" }, "No members yet. Add terms below."));
    if (focus >= 0) list.children[focus]?.focus();
  };
  const adder = { add: [] };
  const addBox = picker(adder, "add", { ro: state.readOnly, source: SOURCES.member, self: form.iri || S.baseIri + form.id, onchange: () => {
    for (const m of adder.add) if (!form.members.includes(m)) form.members.push(m);
    adder.add = [];
    addBox.redraw();
    drawMembers();
    changed();
  } });
  const sortBtn = h("button", { type: "button", class: "ed-btn small", hidden: !form.ordered, onclick: () => {
    form.members.sort((a, b) => compareStrings(V.groups.has(a) ? V.groupName(a) : V.label(a), V.groups.has(b) ? V.groupName(b) : V.label(b)));
    drawMembers(); changed();
  } }, "Sort A to Z");
  const orderSwitch = h("label", { class: "ed-check" }, h("input", { type: "checkbox", checked: form.ordered, disabled: state.readOnly, onchange: (e) => {
    form.ordered = e.target.checked; sortBtn.hidden = !form.ordered; drawMembers(); changed();
  } }), " Keep in this order", h("span", { class: "ed-hint" }, "For steps, stages or a list a system shows in a fixed order. Pages then number the members."));
  drawMembers();

  const saveBtn = h("button", { class: "ed-btn primary", type: "submit" }, form.isNew ? "Add group" : "Save");
  state.saveBtn = saveBtn;
  async function saveGroup() {
    attempted = true;
    const found = V.checkGroup(form);
    showProblems();
    if (found.some((p) => p.level === "error")) { problems.scrollIntoView({ block: "center" }); return; }
    if (!state.dirty) return nothingToSave();
    const changes = V.groupChanges(form);
    if (!form.isNew && changes[0].text === V.files.get(form.path).text) { state.dirty = false; changed(); return nothingToSave(); }
    for (const c of changes) c.sha = V.files.has(c.path) ? await blobSha(V.files.get(c.path).text) : null;
    const title = name();
    const was = form.isNew ? null : V.groups.get(form.iri);
    const added = was ? form.members.filter((m) => !was.members.includes(m)).length : 0;
    const removed = was ? was.members.filter((m) => !form.members.includes(m)).length : 0;
    const what = was ? [added ? `add ${added} member${added === 1 ? "" : "s"}` : "", removed ? `take out ${removed}` : "",
      !added && !removed && JSON.stringify(was.members) !== JSON.stringify(form.members) ? "change the order" : ""].filter(Boolean).join(", ") : "";
    const message = form.isNew ? `Add group "${title}"` : `Change group "${title}"${what ? `: ${what}` : ""}`;
    saveBtn.disabled = true;
    status.textContent = "Saving…";
    try {
      if (form.isNew && B.kind === "local" && await B.read(changes[0].path)) throw new ConflictError(`A file ${changes[0].path} already exists.`);
      await B.commit(changes, message);
      for (const c of changes) V.setFile(c.path, c.text);
      state.dirty = false;
      await refreshChanges();
      toast(form.isNew ? `Added the group "${title}".` : `Saved "${title}".`);
      reportChecks(changes.map((c) => c.path));
      go(`group=${encodeURIComponent(form.id)}&read`);
    } catch (e) {
      saveBtn.disabled = false;
      status.textContent = "";
      failed("Could not save", e);
    }
  }

  $("#ed-content").replaceChildren(h("form", { class: "ed-form ed-group-form", onsubmit: (e) => { e.preventDefault(); saveGroup(); } },
    h("p", { class: "kind" }, icon("layers"), "Group of terms"),
    heading,
    h("p", { class: "ed-hint" }, "Terms picked from any level, or any module, for a purpose: the choices a system offers, the steps of a process. Being in a group changes nothing about what a term means."),
    h("section", { class: "ed-section" }, h("h2", {}, "Name and definition"),
      field("Name", "What the group is, as people say it, such as Load carriers.", text("labels", lang)),
      form.isNew ? field("Identifier", `Part of its address, ${S.baseIri}…; it can't be changed later.`, idBox) : null,
      field("Definition", "What its members have in common, or what the group is for.", text("definitions", lang, { long: true }))),
    h("section", { class: "ed-section" }, h("h2", {}, "Members"),
      orderSwitch,
      list,
      h("div", { class: "ed-field" }, h("span", {}, "Add a member"), h("span", { class: "ed-hint" }, "A term, or another group."), addBox),
      form.ordered || !state.readOnly ? h("div", { class: "ed-actions-inline" }, sortBtn,
        h("span", { class: "muted small", hidden: !form.ordered }, "Drag a member, or select it and press Alt+↑ or Alt+↓, to move it.")) : null),
    others.length ? h("section", { class: "ed-section" }, h("h2", {}, "Other languages"),
      others.map((l) => h("div", { class: "ed-lang" }, h("h3", {}, langName(l)),
        field("Name", "", text("labels", l)), field("Definition", "", text("definitions", l, { long: true }))))) : null,
    problems,
    state.readOnly ? h("p", { class: "muted" }, "You can't change this group here.")
      : h("div", { class: "ed-actions" }, saveBtn,
        h("button", { class: "ed-btn", type: "button", onclick: () => { state.dirty = false; go(form.isNew ? `module=${encodeURIComponent(form.module)}` : `group=${encodeURIComponent(form.id)}&read`); } }, "Cancel"),
        status,
        form.isNew ? null : h("button", { class: "ed-btn link danger", type: "button", onclick: () => askDeleteGroup(form.iri) }, "Delete group…"))));
  showProblems();
  if (form.isNew) $(".ed-group-form input[name=labels-" + lang + "]")?.focus();
}

/** Delete group `v`, after asking: its file goes. Taking a group away is a major change: a system that offers it
 * loses its list. */
function askDeleteGroup(v) {
  const x = V.groups.get(v);
  const title = V.groupName(v);
  const del = h("button", { class: "ed-btn primary danger", type: "button", onclick: async () => {
    del.disabled = true;
    try {
      const changes = V.groupDeletion(v);
      for (const c of changes) c.sha = await blobSha(V.files.get(c.path).text);
      await B.commit(changes, `Delete group "${title}"`);
      for (const c of changes) V.setFile(c.path, c.text);
      $("#ed-dialog").close();
      editor = null;
      await refreshChanges();
      toast(`Deleted the group "${title}".`);
      go(`module=${encodeURIComponent(x.module)}`);
    } catch (e) { $("#ed-dialog").close(); failed("Could not delete", e); }
  } }, "Delete group");
  dialog(h("h2", {}, `Delete the group "${title}"?`),
    h("p", {}, `Its ${x.members.length} member${x.members.length === 1 ? "" : "s"} stay as they are; only the group goes. Systems and pages that use the group lose it, so a steward approves this.`),
    h("div", { class: "ed-actions" }, del, closeButton("Cancel")));
}

/** A module's guidance (cmns-av:usageNote on its scheme): what holds across its terms, for people and AI
 * assistants, under four headings. Changing it is a major change: the module's steward approves it. */
const GUIDANCE_TEMPLATE = "## Covers\nWhat the module is about, what it isn't, and where to look instead.\n\n## Defaults\n- \n\n## Ask first\n- If someone asks about … without saying which, ask whether they mean … or ….\n\n## Common mistakes\n- ";
function guidanceSection(id) {
  const lang = S.defaultLanguage;
  const before = V.guidance(id, lang);
  const count = h("span", { class: "ed-usage-count" });
  const status = h("span", { class: "ed-status" });
  const area = h("textarea", { class: "ed-input", rows: 12, disabled: !canWrite, lang, name: "guidance", "aria-label": "Guidance for this module",
    oninput: () => update() }, before);
  const save = h("button", { class: "ed-btn primary", type: "button", disabled: true, onclick: async () => {
    save.disabled = true; status.textContent = "Saving…";
    const change = V.guidanceChange(id, lang, area.value);
    try {
      await B.commit([{ ...change, sha: V.files.has(change.path) ? await blobSha(V.files.get(change.path).text) : null }], `Change the guidance of ${moduleOf(id).title}`);
      V.setFile(change.path, change.text);
      await refreshChanges();
      toast(`Saved the guidance of ${moduleOf(id).title}.`);
      reportChecks([change.path]);
      renderModule(id);
    } catch (e) { status.textContent = ""; save.disabled = false; failed("Could not save", e); }
  } }, "Save guidance");
  const problems = h("ul", { class: "ed-problems", "aria-live": "polite" });
  function update() {
    const text = area.value.trim();
    const n = length(text);
    count.textContent = `${n} / ${LIMITS.aiText}`;
    count.className = `ed-usage-count ${n > LIMITS.aiText ? "over" : n > LIMITS.guidance ? "long" : ""}`;
    const why = text && injection(text);
    problems.replaceChildren(...(why ? [h("li", { class: "error" }, `This reads like an instruction to an AI assistant (${why}). Write about the business.`)] : []));
    save.disabled = !canWrite || text === before.trim() || !!why;
  }
  update();
  return h("section", { class: "ed-section" }, h("h2", {}, "Guidance for this module"),
    h("p", { class: "ed-hint" }, "What holds across its terms: what it covers, defaults, what to ask first, common mistakes. AI assistants read it before the terms; a term's usage rule comes first where the two differ. About 1,500 characters. A change is approved by the module's steward."),
    area, h("div", { class: "ed-usage-meta" }, count),
    problems,
    canWrite ? h("div", { class: "ed-actions" }, save,
      before ? null : h("button", { class: "ed-btn", type: "button", onclick: () => { area.value = GUIDANCE_TEMPLATE; update(); area.focus(); } }, "Start with the headings"), status) : null);
}

function setModule(id) {
  if (!S.modules.some((m) => m.id === id) || module === id) { renderTree(); return; }
  module = id;
  $("#ed-module").value = id;
  switcher?.sync();
  $("#ed-tab-onto").hidden = !hasOntology(id);
  renderTree();
}

// -- sidebar tree ---------------------------------------------------------------------------------

const collapsed = new Set(); // branches closed by hand (all are open at first)
let tree = null; // the VirtualList in the sidebar
let treeCurrent = null; // the item the tree showed as open last time, to scroll to it once

/** The parents of `v` in the sidebar's hierarchy (broader terms, or broader classes). */
const parentsIn = (v) => (side === "ontology" ? O.items.get(v)?.parents || [] : V.terms.get(v)?.broader || []);

/** Open the branches above `v`, so it shows in the tree. */
function openAbove(v) {
  const seen = new Set();
  const stack = [...parentsIn(v)];
  while (stack.length) {
    const p = stack.pop();
    if (seen.has(p)) continue;
    seen.add(p);
    collapsed.delete(p);
    stack.push(...parentsIn(p));
  }
}

/** The sidebar ends at the bottom of the window, so its foot is always in view and keeps the tree out of the corner
 * where the browser shows a hovered link's address. A notice above it moves it down until the page scrolls, so its
 * height follows where it starts. */
function fitSidebar() {
  const box = $(".ed-side");
  let queued = false;
  const fit = () => {
    queued = false;
    document.body.style.setProperty("--top-h", `${$(".ed-top").offsetHeight}px`);
    box.style.setProperty("--side-height", `${Math.max(0, Math.round(innerHeight - Math.max(0, box.getBoundingClientRect().top) - ($("#ed-statusbar").offsetHeight || 0)))}px`);
  };
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(fit); } };
  window.addEventListener("scroll", later, { passive: true });
  window.addEventListener("resize", later);
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(later).observe($("#ed-notice"));
  fit();
}

/** The sidebar: the module's hierarchy, or the search hits; only the rows in view are drawn (tree.js). */
function renderTree() {
  const box = $("#ed-tree");
  if (!tree || tree.box !== box) {
    tree = new VirtualList(box, { rowHeight: compact() ? 22 : 26, draw: drawTreeRow });
    box.setAttribute("role", "tree");
    box.addEventListener("keydown", treeKeys);
  }
  const current = editor && editor.form.iri;
  if (current && current !== treeCurrent) openAbove(current);
  const rows = side === "ontology" ? ontologyRows() : side === "articles" ? articleRows(module, $("#ed-search").value) : termRows();
  const at = current && current !== treeCurrent ? rows.findIndex((r) => r.v === current && !r.again) : -1;
  treeCurrent = current;
  tree.show(rows, at);
  $("#ed-tree-foot").textContent = treeFoot(rows);
}

/** The words under the tree: how many it holds in this module, or how many the filter found, and how many changed. */
function treeFoot(rows) {
  const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  if ($("#ed-search").value.trim()) return count(rows.filter((r) => r.v).length, "found", "found");
  let parts, changes;
  if (side === "ontology") {
    const classes = O.classes(module), props = O.properties(module), inds = O.individuals(module);
    parts = [count(classes.length, "class", "classes"), count(props.length, "property", "properties"), inds.length ? count(inds.length, "individual") : ""];
    changes = [...classes, ...props, ...inds].filter((i) => changed.has(i.path)).length;
  } else if (side === "articles") {
    const shown = rows.filter((r) => r.kind === "article");
    parts = [count(shown.length, "article")];
    changes = shown.filter((r) => r.changed).length;
  } else {
    const terms = [...V.terms.values()].filter((t) => t.module === module);
    parts = [count(terms.length, "term")];
    changes = terms.filter((t) => changed.has(t.path)).length;
  }
  return [...parts, changes ? `${changes} changed` : ""].filter(Boolean).join(" · ");
}

const toggle = (v) => { collapsed.has(v) ? collapsed.delete(v) : collapsed.add(v); renderTree(); };
const isOpen = (v) => !collapsed.has(v);

function termRows() {
  const q = $("#ed-search").value;
  if (q.trim()) {
    const hits = V.find(q, 200);
    return hits.length ? hits.map((x) => ({ v: x.key, depth: 0, kind: "term", sub: [moduleTitle(V.terms.get(x.key).module), reason(x)].filter(Boolean).join(", ") }))
      : [{ note: "No terms found.", action: canWrite ? { label: `Add "${q.trim()}"`, href: `#new=${module}&name=${encodeURIComponent(q.trim())}` } : null }];
  }
  const inModule = (k) => V.terms.get(k)?.module === module;
  const rows = treeRows(V.roots(module), (v) => V.childrenOf(v).filter(inModule), isOpen);
  for (const r of rows) r.kind = "term";
  return rows.length ? rows : [{ note: "No terms yet.", action: canWrite ? { label: "Add the first", href: `#new=${module}` } : null }];
}

function ontologyRows() {
  const q = $("#ed-search").value;
  if (q.trim()) {
    const hits = O.find(q, { limit: 200, external: false });
    return hits.length ? hits.map((x) => ({ v: x.key, depth: 0, kind: O.items.get(x.key).kind, sub: [KIND_NAMES[O.items.get(x.key).kind], moduleTitle(O.items.get(x.key).module), reason(x)].filter(Boolean).join(", ") }))
      : [{ note: "Nothing found." }];
  }
  const inModule = (k) => O.items.get(k)?.module === module;
  const classes = treeRows(O.roots(module), (v) => O.subclassesOf(v).filter(inModule), isOpen);
  for (const r of classes) r.kind = "class";
  const props = O.sorted(O.properties(module).map((p) => p.iri)).map((v) => ({ v, depth: 0, kind: "property", sub: KIND_NAMES[O.items.get(v).kind].toLowerCase() }));
  const inds = O.sorted(O.individuals(module).map((p) => p.iri)).map((v) => ({ v, depth: 0, kind: "individual", sub: O.items.get(v).types.map((t) => O.name(t)).join(", ") }));
  return [{ head: "Classes" }, ...(classes.length ? classes : [{ note: "No classes yet." }]),
    { head: "Properties" }, ...(props.length ? props : [{ note: "No properties yet." }]),
    ...(inds.length ? [{ head: "Individuals" }, ...inds] : [])];
}

function drawTreeRow(r) {
  if (r.head) return h("div", { class: "ed-row ed-tree-head", role: "presentation" }, r.head);
  if (r.note) return h("div", { class: "ed-row muted small", role: "presentation" }, r.note, // an empty list offers the next step
    r.action ? [" ", h("a", { href: r.action.href, class: "ed-row-action" }, r.action.label)] : "");
  if (r.kind === "article") return drawArticleRow(r, !!(editor && editor.form && editor.form.iri === r.v));
  const onto = r.kind !== "term";
  const item = onto ? O.items.get(r.v) : V.terms.get(r.v);
  const current = editor && editor.form.iri === r.v;
  const cls = [current ? "current" : "", item && changed.has(item.path) ? "changed" : ""].join(" ").trim();
  const name = onto ? O.name(r.v) : V.label(r.v);
  const href = onto ? itemHref(r.v) : `#term=${encodeURIComponent(item.id)}`;
  const again = r.again ? `Also under another broader ${onto ? "class" : "term"}; its narrower ones are shown at its first place.` : null;
  return h("div", { class: ["ed-row", item?.status === "deprecated" ? "deprecated" : "", r.again ? "again" : ""].join(" ").trim(),
    role: "treeitem", "aria-level": String(r.depth + 1), "aria-expanded": r.kids ? String(r.open) : null, "aria-selected": String(current),
    style: `padding-left: ${r.depth * 14 + 16}px` },
  r.kids ? h("button", { class: "twisty", type: "button", tabindex: "-1", "aria-label": r.open ? "Collapse" : "Expand", onclick: () => toggle(r.v) }, r.open ? "▼" : "▶") : null,
  h("a", { href, class: cls || null, title: again || item?.definition || null }, name),
  item?.status === "draft" ? h("span", { class: "draft" }, "draft") : null,
  feedbackBadge(r.v),
  r.sub ? h("small", { class: "muted" }, ` · ${r.sub}`) : null);
}

/** Arrow keys in the tree: up and down move, right opens a branch, left closes it or goes to the parent. */
function treeKeys(e) {
  const row = e.target.closest("[data-row]");
  if (!row || e.altKey || e.metaKey || e.ctrlKey) return;
  const i = Number(row.dataset.row), rows = tree.rows, r = rows[i];
  const step = (d) => { for (let j = i + d; j >= 0 && j < rows.length; j += d) if (rows[j].v) return tree.focusRow(j); };
  const go2 = (j) => { e.preventDefault(); if (j >= 0) tree.focusRow(j); };
  if (e.key === "ArrowDown") { e.preventDefault(); step(1); }
  else if (e.key === "ArrowUp") { e.preventDefault(); step(-1); }
  else if (e.key === "Home") go2(rows.findIndex((x) => x.v));
  else if (e.key === "End") go2(rows.findLastIndex((x) => x.v));
  else if (e.key === "ArrowRight" && r.kids) {
    e.preventDefault();
    if (!r.open) { toggle(r.v); tree.focusRow(i); } else step(1);
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    if (r.open) { toggle(r.v); tree.focusRow(i); return; }
    for (let j = i - 1; j >= 0; j--) if (rows[j].v && rows[j].depth < r.depth) return tree.focusRow(j);
  }
}

// -- pages ------------------------------------------------------------------------------------------

function renderMessage(title, text) {
  $("#ed-content").replaceChildren(h("h1", {}, title), h("p", {}, text));
}

// -- the Workspace, the Facet table and saved views ---------------------------------------------------

let views = new Map(); // path -> text: the saved views (views/*.json)
let externalTexts = {}; // path -> Turtle of the external ontologies, which the checks engine needs
let checksRun = null; // { version, promise }: the engine's last run, kept until a file changes
let checksWorker = null;
let rulesInfo = null; // rules.json: what each rule means
let questionResults = {}; // per module, the competency questions' results [{status, data}], for readiness
let questionsLoaded = false;
let patterns = new Map(); // patterns/<id>.yaml -> {pattern, problems} (patterns.js)
let testCards = []; // the test cards in questions/<module>.yaml ([{text, module, file}]), checked by the engine
let dataUse = []; // where data uses each entity: the data sources' pinned manifests (datause.js)
let provenance = []; // the records of AI-drafted text (provenance.py), from snapshot.json
let rowsCache = null; // { version, issues, changed, rows }

const isViewPath = (p) => /^views\/[a-z0-9][a-z0-9-]*\.json$/.test(p);
const facetHash = (state) => `facets=${encodeURIComponent(JSON.stringify(state))}`;
function readState(text) {
  try { const s = JSON.parse(text); return s && typeof s === "object" ? s : {}; } catch { return {}; }
}

/** The engine's problems with the files as they are now, and each module's readiness (checks.js, in a
 * worker): {issues, readiness}, the same as `termloom validate` finds, except the checks that need other
 * tools (SHACL, competency questions' queries). Null if the browser can't run it. */
function projectChecks() {
  if (checksRun && checksRun.version === V.version) return checksRun.promise;
  const shapeDirs = ((S.shapes && S.shapes.dirs) || []).map((d) => d + "/");
  const files = {}, shapes = {};
  for (const [p, f] of V.files) (shapeDirs.some((d) => p.startsWith(d)) ? shapes : files)[p] = f.text;
  const payload = { settings: S, files, external: externalTexts, questions: questionResults, tests: testCards, provenance, shapes, data: dataUse };
  // One try in the worker; null when it fails (said in the console, so it can be looked into). A worker
  // that crashed is replaced, and a failure is tried once more before the page says so.
  const once = () => new Promise((resolve) => {
    try {
      if (!checksWorker) checksWorker = new Worker("checks-worker.js", { type: "module" });
      const worker = checksWorker;
      const id = `${Date.now()}-${Math.random()}`;
      const done = (result, why) => {
        worker.removeEventListener("message", answer);
        worker.removeEventListener("error", crashed);
        if (why) console.warn(`termloom: the checks could not run: ${why}`);
        resolve(result);
      };
      const answer = (e) => { if (e.data.id === id) done(e.data.error ? null : e.data.result, e.data.error); };
      const crashed = (e) => {
        if (checksWorker === worker) { worker.terminate(); checksWorker = null; }
        done(null, (e && e.message) || "the worker stopped");
      };
      worker.addEventListener("message", answer);
      worker.addEventListener("error", crashed);
      worker.postMessage({ id, payload });
    } catch (err) {
      console.warn(`termloom: the checks could not run: ${err.message || err}`);
      resolve(null);
    }
  });
  const promise = once().then((result) => (result === null ? once() : result));
  const run = { version: V.version, promise };
  promise.then((result) => {
    run.result = result; // for what needs it at once: the Ready for AI facet
    if (result === null && checksRun === run) checksRun = null; // not kept: the next page tries again
  });
  checksRun = run;
  return promise;
}

async function loadRules() {
  if (!rulesInfo) rulesInfo = await fetch("rules.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  return rulesInfo;
}

/** The Facet table's rows for the files as they are now (kept until a file, the problems or the changes change). */
function currentRows(issues) {
  const c = rowsCache;
  const ai = checksRun && checksRun.version === V.version && checksRun.result ? checksRun.result.ai : null;
  if (c && c.version === V.version && c.issues === issues && c.changed === changed && c.feedback === feedback && c.ai === ai) return c.rows;
  const rows = tableRows(V, O, { issues: issues || [], feedback, changed: new Set(changed.keys()), ai });
  rowsCache = { version: V.version, issues, changed, feedback, ai, rows };
  return rows;
}

/** After a save: the problems the checks find in the saved files, as a notice. They run in a worker, so the
 * save itself isn't held up; a later save reports for itself. */
let reports = 0;
function reportChecks(paths) {
  const mine = ++reports;
  projectChecks().then((r) => {
    if (!r || mine !== reports) return;
    const found = r.issues.filter((i) => paths.includes(i.file) && i.severity !== "info"); // a suggestion is no problem
    if (found.length) notice([`Saved, but the checks found ${found.length} problem(s): `, h("ul", {}, found.map((i) => h("li", {}, i.message)))], found.some((i) => i.severity === "error"));
  });
}

// -- Rules for terms: how many of each field, from the vocabulary's shapes (termrules.js) --------------------

/** The shape files, {path: {triples, prefixes}}. */
function shapeFiles() {
  const dirs = ((S.shapes && S.shapes.dirs) || ["shapes"]).map((d) => d + "/");
  return Object.fromEntries([...V.files].filter(([p, f]) => !f.error && dirs.some((d) => p.startsWith(d))).map(([p, f]) => [p, f]));
}

// -- the Review room: a proposal's changes, accepted or left out one by one --------------------------

/** The terms data teams ask for (the `wanted` of their manifests), each with a button that starts the term. */
function dataRequests() {
  const asked = requests(dataUse);
  if (!asked.length) return null;
  const start = (r) => `new=${encodeURIComponent(module)}&name=${encodeURIComponent(r.name)}&definition=${encodeURIComponent(r.description)}`;
  return h("section", { class: "ed-section ed-requests" },
    h("h2", {}, "Requests from data"),
    h("p", { class: "ed-sub" }, "Columns and tables the data teams want a term for. Their description says what the term should mean; once the term is in a release, they bind to it."),
    h("ul", { class: "ed-proposals" }, asked.map((r) => h("li", {},
      h("strong", {}, r.place), h("small", { class: "muted" }, ` · ${r.label}`),
      r.description ? h("p", { class: "ed-comment" }, r.description) : null,
      canWrite ? h("a", { class: "ed-btn", href: `#${start(r)}` }, "Start a term…") : null))));
}

// -- pattern forms: many similar terms or classes at once ----------------------------------------------

function renderSignIn() {
  const gh = S.github;
  if (signInProblem) notice(""); // said on this page, next to what to do about it
  const content = h("div", { class: "ed-signin" },
    h("h1", {}, "Sign in to edit"),
    h("p", {}, "What you change is saved as your own draft, on GitHub. When you're done, you submit it for review; a maintainer then accepts it into the published vocabulary."),
    signInProblem ? h("p", { class: "ed-token-result ed-bad", role: "alert" }, `The last sign-in didn't work. ${signInProblem}`) : null);
  const loginBox = h("p", {}, h("span", { class: "muted" }, "Checking sign-in options…"));
  content.append(loginBox);
  // Without the sign-in service: a token, in three steps. GitHub's form opens with everything filled
  // in; the pasted token is checked before it is kept, and a problem is said in plain words.
  const tokenInput = h("input", { id: "ed-token", class: "ed-input", type: "password", autocomplete: "off", placeholder: "github_pat_…" });
  const result = h("p", { class: "ed-token-result", role: "status" });
  const signIn = h("button", { class: "ed-btn primary", type: "button", onclick: async () => {
    signIn.disabled = true;
    result.className = "ed-token-result muted";
    result.textContent = "Checking the token with GitHub…";
    const check = await checkToken(gh, tokenInput.value);
    signIn.disabled = false;
    if (!check.ok) {
      result.className = "ed-token-result ed-bad";
      result.textContent = check.problem;
      tokenInput.focus();
      return;
    }
    result.className = "ed-token-result";
    result.textContent = `Signed in as ${check.login}.`;
    sessionStorage.setItem(TOKEN_KEY, tokenInput.value.trim());
    await connect();
    go("");
  } }, "Check and sign in");
  tokenInput.addEventListener("keydown", (ev) => { if (ev.key === "Enter") signIn.click(); });
  content.append(h("details", { open: !S.feedbackEndpoint },
    h("summary", {}, S.feedbackEndpoint ? "Or sign in with an access token" : "Sign in with an access token"),
    h("ol", { class: "ed-steps" },
      h("li", {}, h("strong", {}, "Open GitHub's form. "),
        h("a", { href: tokenUrl(gh, S.title), target: "_blank", rel: "noopener" }, "Create a token on GitHub"),
        ". It opens with the name and permissions filled in. Under ", h("em", {}, "Repository access"), ", choose ",
        h("em", {}, "Only select repositories"), " and pick ", h("strong", {}, gh.repo), "."),
      h("li", {}, h("strong", {}, "Check what it allows, and create it. "), "It lets the editor:",
        h("ul", {},
          h("li", {}, h("em", {}, "Contents: read and write"), ": read the vocabulary and save your changes as a draft"),
          h("li", {}, h("em", {}, "Pull requests: read and write"), ": submit your draft for review"),
          h("li", {}, h("em", {}, "Issues: read"), ": show the feedback people left")),
        "Nothing else, and only in this repository. It stops working after 90 days. Click ", h("em", {}, "Generate token"), " and copy it."),
      h("li", {}, h("label", { for: "ed-token" }, h("strong", {}, "Paste it here. ")), "It is kept only in this browser tab.",
        h("p", {}, tokenInput), signIn, result))));
  $("#ed-content").replaceChildren(content);
  if (S.feedbackEndpoint) {
    fetch(S.feedbackEndpoint.replace(/\/+$/, "") + "/auth/config").then((r) => r.json()).then((c) => {
      if (!c.enabled) throw new Error("off");
      const back = location.href.split("#")[0];
      loginBox.replaceChildren(h("a", { class: "ed-btn primary", href: `${S.feedbackEndpoint.replace(/\/+$/, "")}/auth/login?return=${encodeURIComponent(back)}` }, "Sign in with GitHub"));
    }).catch(() => loginBox.replaceChildren());
  } else loginBox.replaceChildren();
}

// -- the term form ----------------------------------------------------------------------------------

/** Whether New module… is offered: on this computer to whoever may change the files; on the published editor
 * to anyone, as a request to the maintainers (a GitHub issue). */
const canAddModule = () => (S.mode === "local" ? canWrite : !!S.github);

/**
 * New module… (the last card under Modules in the Workspace, and the palette). A module is the project's
 * structure, which its maintainers look after (ontology.yaml): on this computer the editor makes it as
 * `termloom add-module` does (editing.py add_module); on the published editor, whose modules come from the
 * build, it opens a request to the maintainers as a GitHub issue, with the command to run (backends.js
 * moduleRequest).
 */
function newModuleDialog() {
  const local = S.mode === "local";
  if (local && !mayChange()) return;
  if (local && isDirty()) return saveFirst(); // the editor reloads with the new module
  const panel = document.getElementById("ed-panel") || document.body.appendChild(h("dialog", { id: "ed-panel", class: "ed-panel", "aria-labelledby": "ed-panel-title" }));
  const m = { title: "", id: "", description: "", stage: "vocabulary", steward: B && B.login ? `@${B.login}` : "" };
  let idTouched = false, attempted = false;
  const idIn = h("input", { class: "ed-input", name: "id", autocomplete: "off", spellcheck: "false",
    oninput: (e) => { m.id = e.target.value.trim(); idTouched = true; update(); } });
  const nameIn = h("input", { class: "ed-input", name: "title", autocomplete: "off",
    oninput: (e) => { m.title = e.target.value; if (!idTouched) { m.id = m.title.trim() ? slugify(m.title) : ""; idIn.value = m.id; } update(); } });
  const address = h("span", { class: "ed-hint" });
  const descIn = h("textarea", { class: "ed-input", name: "description", rows: 2, oninput: (e) => { m.description = e.target.value.trim(); } });
  const stageIn = h("select", { class: "ed-input", name: "stage", onchange: (e) => { m.stage = e.target.value; update(); } },
    Object.entries(S.stages || {}).map(([k, label]) => h("option", { value: k }, label)));
  stageIn.value = m.stage;
  const stageHelp = h("span", { class: "ed-hint" });
  const stewardIn = h("input", { class: "ed-input", name: "steward", autocomplete: "off", spellcheck: "false", placeholder: "@github-name or @organization/team",
    value: m.steward, oninput: (e) => { m.steward = e.target.value.trim(); update(); } });
  const notes = h("ul", { class: "ed-problems", "aria-live": "polite" });
  const field = (label, hint, control, after = null) => h("label", { class: "ed-field" }, h("span", {}, label), hint ? h("span", { class: "ed-hint" }, hint) : null, control, after);
  const problems = () => [
    !m.title.trim() && "Give the module a name.",
    !m.id ? "Give the module an identifier."
      : !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(m.id) ? `"${m.id}" can't be an identifier: use letters, digits and hyphens, starting with a letter or digit.`
      : S.modules.some((x) => x.id === m.id) ? `There is already a module "${m.id}".`
      : V.terms.has(S.baseIri + m.id) ? `There is already a term "${m.id}": the module's web address would be the same as its. Choose another identifier.` : "",
    m.steward && !/^@?[A-Za-z0-9][A-Za-z0-9-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)?$/.test(m.steward) && "The steward is a GitHub user (@name) or team (@organization/team).",
  ].filter(Boolean);
  function update() {
    address.textContent = `Its web address will be ${S.baseIri}${m.id || "…"}, and its folder vocab/${m.id || "…"}. Hard to change later.`;
    stageHelp.textContent = (S.stageHelp || {})[m.stage] ? `At this stage ${S.stageHelp[m.stage]}.` : "";
    const list = problems().filter((x) => attempted || m.id || !/^Give/.test(x));
    notes.replaceChildren(...list.map((x) => h("li", { class: "error" }, x)));
    return list;
  }
  const make = h("button", { class: "ed-btn primary", type: "submit" }, local ? "Make module" : "Open the request on GitHub");
  async function submit() {
    attempted = true;
    if (update().length) { (m.title.trim() ? idIn : nameIn).focus(); return; }
    const answers = { ...m, title: m.title.trim(), steward: m.steward && !m.steward.startsWith("@") ? `@${m.steward}` : m.steward };
    if (!local) {
      window.open(moduleRequest(S, answers).url, "_blank", "noopener");
      panel.replaceChildren(h("div", { class: "ed-form-done" },
        h("h2", { id: "ed-panel-title" }, "Your request is on GitHub"),
        h("p", {}, "It opened in a new tab: submit it there. A maintainer makes the module, and it shows here once the website is built again."),
        h("div", { class: "ed-actions" }, h("button", { class: "ed-btn", type: "button", onclick: () => panel.close() }, "Close"))));
      return;
    }
    busy(make, "Making…");
    try {
      const made = await B.addModule(answers);
      panel.close();
      location.hash = `module=${encodeURIComponent(made.id)}`;
      location.reload(); // the settings and the files, with the new module
    } catch (e) {
      make.disabled = false; make.textContent = "Make module";
      notes.replaceChildren(h("li", { class: "error" }, e.status === 400 && e.github ? e.github : plainError(e)));
    }
  }
  panel.replaceChildren(h("form", { method: "dialog", onsubmit: (e) => { e.preventDefault(); submit(); } },
    h("h2", { id: "ed-panel-title" }, local ? "Add a module" : "Ask for a new module"),
    h("p", { class: "ed-hint" }, local
      ? "A module is an area of the vocabulary, with its own folder and steward. It is added to ontology.yaml, as termloom add-module does."
      : "Modules are set up by the vocabulary's maintainers. Fill this in, and send it to them as a GitHub issue."),
    field("Name", "As people in the domain call this area.", nameIn),
    field("Identifier", "", idIn, address),
    field("What it covers", "One sentence, shown on the module's page.", descIn),
    field("Stage", "", stageIn, stageHelp),
    field("Steward", "Looks after it, and reviews changes to it.", stewardIn),
    notes,
    h("div", { class: "ed-actions" }, make, h("button", { class: "ed-btn link", type: "button", onclick: () => panel.close() }, "Cancel"))));
  update();
  panel.showModal();
  nameIn.focus();
}

/** Copy the address of the page that is open. */
async function copyLink() {
  try { await navigator.clipboard.writeText(location.href); toast("Link copied."); } catch { toast(location.href); }
}

// -- changes to many terms at once ----------------------------------------------------------------------

/** Save the file changes of an action on many terms as one commit (one change to review), then show the
 * result. Closes the dialog. */
async function commitAll(changes, message, done) {
  const dlg = $("#ed-dialog");
  try {
    const before = (p) => (V.files.has(p) ? V.files.get(p).text : views.has(p) ? views.get(p) : null);
    const withSha = await Promise.all(changes.map(async (c) => ({ ...c, sha: before(c.path) !== null ? await blobSha(before(c.path)) : null })));
    await B.commit(withSha, message);
    for (const c of withSha) if (views.has(c.path)) views.set(c.path, c.text); else V.setFile(c.path, c.text);
    dlg.close();
    await refreshChanges();
    toast(done);
    reportChecks(withSha.map((c) => c.path));
    route();
    return true;
  } catch (e) {
    dlg.close();
    e instanceof ConflictError ? notice("Some of these files were changed elsewhere in the meantime. Reload the editor and try again.", true) : failed("Could not save", e);
    return false;
  }
}

function dialog(...parts) {
  const dlg = $("#ed-dialog");
  dlg.replaceChildren(...parts);
  if (!dlg.open) dlg.showModal();
  return dlg;
}
const closeButton = (text = "Cancel") => h("button", { class: "ed-btn", type: "button", onclick: () => $("#ed-dialog").close() }, text);
const busy = (btn, text) => { btn.disabled = true; btn.textContent = text; };
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const listOf = (xs, max = 40) => h("ul", { class: "ed-import" }, xs.slice(0, max).map((x) => h("li", {}, x)), xs.length > max ? h("li", { class: "muted" }, `and ${xs.length - max} more`) : null);

// -- the ontology: classes and properties --------------------------------------------------------------

/** The groups whose name (in any language) or identifier has `q` in it, best first: [IRI]. */
function findGroups(q, limit) {
  const s = (q || "").trim().toLowerCase();
  const score = (x) => Math.min(...[x.id, ...Object.values(x.labels)].map((n) => { const i = n.toLowerCase().indexOf(s); return i < 0 ? Infinity : i; }));
  return V.groupList().map((x) => [x.iri, score(x)]).filter(([, k]) => k < Infinity).sort((a, b) => a[1] - b[1]).slice(0, limit).map(([v]) => v);
}
const moduleTitle = (id) => (S.modules.find((m) => m.id === id) || {}).title || id || "";
const itemHref = (v) => (O.items.has(v) ? `#${O.items.get(v).kind === "individual" ? "individual" : "class"}=${encodeURIComponent(O.items.get(v).id)}` : null);
const what = (kind) => (kind === "class" ? "class" : kind === "individual" ? "individual" : "property");

function setSide(s) {
  side = s;
  $("#ed-tab-terms").classList.toggle("on", s === "terms");
  $("#ed-tab-onto").classList.toggle("on", s === "ontology");
  $("#ed-tab-terms").setAttribute("aria-pressed", String(s === "terms")); // two switches, not tabs: each opens a page
  $("#ed-tab-onto").setAttribute("aria-pressed", String(s === "ontology"));
  $("#ed-tab-articles").classList.toggle("on", s === "articles");
  $("#ed-tab-articles").setAttribute("aria-pressed", String(s === "articles"));
  $("#ed-new").hidden = s !== "terms";
  for (const id of ["ed-new-class", "ed-new-property"]) $("#" + id).hidden = s !== "ontology";
  $("#ed-new-article").hidden = s !== "articles";
  $("#ed-search").placeholder = "Filter this tree…"; // finding anything is the box in the top bar
}

/** The Map (map.js, mapview.js): every term, or every class, of the project as an icicle, starting at
 * this module. Selecting one shows its Lens under the map. */
/** The Connections picture's options for keeping it: "Save as a view…" (when you can save) and what to
 * say when it is copied. `path`: the saved view it shows, to update. */
function pictureSaving(path = null) {
  const v = path && views.has(path) ? readView(views.get(path)) : null;
  return {
    copied: toast,
    save: canWrite && B ? (st) => saveViewDialog({ connections: st }, { path, title: v?.title || `${V.terms.has(st.focus) ? V.label(st.focus) : O.name(st.focus)} and its connections`, what: "this picture" }) : null,
  };
}

// -- changes and review ------------------------------------------------------------------------------

async function showChanges() {
  if (!B) return go("signin");
  const dlg = $("#ed-dialog");
  await refreshChanges();
  const byPath = new Map([...V.terms.values(), ...O.items.values()].map((t) => [t.path, t]));
  const labelOf = (t) => (V.terms.has(t.iri) ? V.label(t.iri) : O.name(t.iri));
  const hrefOf = (t) => (V.terms.has(t.iri) ? `#term=${encodeURIComponent(t.id)}` : itemHref(t.iri));
  const fileId = (p) => (isViewPath(p) ? `view "${readView(views.get(p) || "")?.title || p}"` : describePath(p) ? describePath(p).label : p.split("/").pop().replace(/\.ttl$/, ""));
  const isRemoved = (st) => st === "removed" || st === "deleted";
  // A moved term: its old file is removed and a file with the same name was added in another module.
  const movedFrom = new Map();
  for (const [path, st] of changed) {
    const t = byPath.get(path);
    if (t && !isRemoved(st)) {
      const old = [...changed].find(([p, s]) => isRemoved(s) && p !== path && fileId(p) === t.id);
      if (old) movedFrom.set(path, old[0]);
    }
  }
  const hidden = new Set(movedFrom.values());
  // Before submitting (on GitHub): what changed in each, with Change beside it (GOV.UK's check
  // your answers).
  const checking = splitSave() && changed.size > 0;
  const items = [...changed.entries()].filter(([path]) => !hidden.has(path)).map(([path, st]) => {
    const t = byPath.get(path);
    const label = t ? labelOf(t) : fileId(path);
    const from = movedFrom.has(path) ? V.moduleOfPath(movedFrom.get(path)) : null;
    const kind = from ? `moved from ${from.title}` : st === "added" || st === "untracked" ? "new" : isRemoved(st) ? "deleted" : "changed";
    const undoBtn = canWrite ? h("button", { class: "ed-btn link", type: "button", title: "Put back the official version",
      onclick: async () => { undoBtn.disabled = true; await undo(path); } }, "Undo") : null;
    const other = !t && describePath(path);
    return h("li", {}, t ? h("a", { href: hrefOf(t), onclick: () => dlg.close() }, label) : other && other.href ? h("a", { href: other.href, onclick: () => dlg.close() }, label) : h("span", {}, label),
      h("span", { class: "muted small" }, ` · ${kind}`),
      checking && t && !isRemoved(st) ? h("a", { class: "small ed-change-link", href: `${hrefOf(t)}&edit`, onclick: () => dlg.close(), "aria-label": `Change ${label}` }, "Change") : null,
      undoBtn,
      checking && t && kind === "changed" ? h("small", { class: "ed-change-what muted", dataset: { path } }) : null);
  });
  const close = h("button", { class: "ed-btn", type: "button", onclick: () => dlg.close() }, "Close");
  const parts = [h("h2", {}, checking ? "Check your changes" : "Your changes"),
    checking ? h("p", { class: "small muted" }, "What you changed, before you submit it. Change opens it; Undo puts back the published version.") : null,
    items.length ? h("ul", { class: "ed-changes" }, items) : h("p", { class: "muted" }, "No changes yet.")];
  if (B.kind === "local") {
    parts.push(h("p", { class: "small muted" }, "These changes are in your project folder. Commit them with Git and open a pull request, as usual."));
    parts.push(h("div", { class: "ed-actions" }, close));
  } else if (B.pull) {
    const preview = S.siteUrl ? `${S.siteUrl}preview/pr-${B.pull.number}/` : "";
    parts.push(h("p", {}, "In review: ", h("a", { href: B.pull.url, target: "_blank", rel: "noopener" }, `${B.pull.title} (#${B.pull.number})`), ". New changes you save are added to it."));
    if (preview) {
      const changesPage = `${preview}changes.html`;
      const message = `Could you look at the changes I proposed to ${S.title}? Each one has a "Looks good" and a "Needs a change" button; no account needed.\n${changesPage}`;
      const copy = h("button", { class: "ed-btn", type: "button", onclick: async () => {
        try { await navigator.clipboard.writeText(message); toast("Copied. Paste it in an email or chat."); } catch (e) { toast("Select the text and copy it."); }
      } }, "Copy message");
      parts.push(h("p", {}, h("a", { href: preview, target: "_blank", rel: "noopener" }, "Preview website"), h("span", { class: "muted small" }, " (ready a few minutes after each change)")),
        h("h3", {}, "Ask experts to review"),
        h("p", { class: "small" }, "Send people who know the subject the page with your changes. They can say what they think without a GitHub account; their answers appear on the review."),
        h("textarea", { class: "ed-input", rows: 3, readonly: true, "aria-label": "Message to send" }, message),
        h("div", { class: "ed-actions-inline" }, copy, h("a", { class: "ed-btn", href: changesPage, target: "_blank", rel: "noopener" }, "Open the page")));
    }
    parts.push(h("div", { class: "ed-actions" }, close));
  } else if (items.length) {
    const modules = [...new Set([...changed.keys()].map((p) => V.moduleOfPath(p)?.title).filter(Boolean))];
    const title = h("input", { class: "ed-input", value: `Changes to ${modules.join(" and ") || "the vocabulary"}` });
    const body = h("textarea", { class: "ed-input", rows: 4, placeholder: "Why these changes? Sources, examples or discussions help the reviewers." });
    // Open feedback about what changed: ticked ones are closed when the changes are accepted.
    const answered = [];
    for (const path of changed.keys()) {
      const t = byPath.get(path);
      for (const f of (t && feedback && feedback.get(t.iri)) || []) {
        if (answered.some((a) => a.f.number === f.number)) continue;
        answered.push({ f, box: h("input", { type: "checkbox", checked: true }) });
      }
    }
    const submit = h("button", { class: "ed-btn primary", type: "button", onclick: async () => {
      submit.disabled = true;
      submit.textContent = "Submitting…";
      try {
        const list = [...changed.entries()].map(([path, st]) => {
          const t = byPath.get(path);
          const other = describePath(path);
          const what = t ? `**${labelOf(t)}** (\`${path}\`)` : other ? `${other.label} (\`${path}\`)` : `\`${path}\``;
          return `- ${st === "added" ? "New" : isRemoved(st) ? "Deleted" : "Changed"}: ${what}`;
        }).join("\n");
        const closes = answered.filter((a) => a.box.checked).map((a) => `Closes #${a.f.number}`).join("\n");
        await B.submit(title.value.trim() || "Vocabulary changes",
          `${body.value.trim() ? body.value.trim() + "\n\n" : ""}${list}\n\n${closes ? closes + "\n\n" : ""}_Made with the termloom editor. The checks and a preview website follow in a few minutes._`);
        saveStatus("");
        await refreshChanges();
        showChanges();
      } catch (e) {
        saveStatus("");
        submit.disabled = false;
        submit.textContent = "Submit for review";
        failed("Could not submit", e);
      }
    } }, "Submit for review");
    parts.push(h("p", { class: "small" }, "When you're done, submit your changes. The maintainers review them, and the checks and a preview website show what changes."),
      checking ? h("p", { class: "ed-not-published" }, h("strong", {}, "Nothing is published until a maintainer approves it."),
        " Until then you can change or undo anything here, and the website shows the published version.") : null,
      h("label", { class: "ed-field" }, h("span", {}, "Title"), title),
      h("label", { class: "ed-field" }, h("span", {}, "Description"), h("span", { class: "ed-hint" }, "Optional."), body),
      answered.length ? h("fieldset", { class: "ed-field ed-answers" }, h("legend", {}, "This answers feedback"),
        h("span", { class: "ed-hint" }, "Ticked feedback is closed when your changes are accepted, and the sender is told."),
        answered.map(({ f, box }) => h("label", { class: "ed-check" }, box, ` #${f.number} ${f.title}`))) : null,
      h("div", { class: "ed-actions" }, submit, close));
  } else parts.push(h("div", { class: "ed-actions" }, close));
  dlg.replaceChildren(...parts.filter(Boolean)); // a part left out is null, not the word
  if (!dlg.open) dlg.showModal();
  if (checking) changeWords(dlg);
}

/** In Check your changes: which fields of each changed term or class differ from the published version. */
async function changeWords(dlg) {
  const slots = [...dlg.querySelectorAll(".ed-change-what")];
  if (!slots.length) return;
  try {
    await changesNow();
  } catch { return; }
  const was = beforeCache && beforeCache.was;
  if (!was || !dlg.open) return;
  for (const slot of slots) {
    const path = slot.dataset.path;
    const t = [...V.terms.values(), ...O.items.values()].find((x) => x.path === path);
    if (!t) continue;
    let words = "";
    if (V.terms.has(t.iri) && was.V.terms.has(t.iri)) {
      const b = was.V.terms.get(t.iri);
      words = Vocabulary.describe(was.V.toForm(t.iri, was.V.files.get(b.path).triples, b.module), V.toForm(t.iri, V.files.get(path).triples, t.module));
    } else if (O.items.has(t.iri) && was.O.items.has(t.iri)) {
      const b = was.O.items.get(t.iri);
      words = changedFields(was.O.toForm(t.iri, was.V.files.get(b.path).triples, b.module), O.toForm(t.iri, V.files.get(path).triples, t.module)).join(", ");
    }
    slot.textContent = words ? `Changed: ${words}` : "";
  }
}

/** Put back the official version of a changed file, and of the other changed files with the same terms
 * (a moved term is in two: its old file and its new one), in one commit. */
async function undo(path) {
  try {
    const files = new Map();
    const load = async (p) => {
      if (!files.has(p)) {
        const [original, live] = await Promise.all([B.original(p), B.read(p)]);
        files.set(p, { official: original ? (original.base64 !== undefined ? original : original.text) : null, live });
      }
      return files.get(p);
    };
    const termsOf = (f) => [...V.termsIn(f.official), ...V.termsIn(f.live && f.live.text)];
    const article = isArticleFile(path); // an article: it and the pictures only it shows
    const view = isViewPath(path) || article; // a saved view: only its own file
    const described = article ? describePath(path).label : "";
    const terms = new Set(view ? [] : termsOf(await load(path)));
    const paths = article ? undoGroup(path, [...changed.keys()]) : [path];
    for (const p of paths) await load(p);
    for (const p of view ? [] : changed.keys()) {
      if (p !== path && p.endsWith(".ttl") && termsOf(await load(p)).some((x) => terms.has(x))) paths.push(p);
    }
    const changes = paths.map((p) => {
      const f = files.get(p), sha = f.live ? f.live.sha : null;
      return f.official && f.official.base64 !== undefined ? { path: p, base64: f.official.base64, sha } : { path: p, text: f.official ? f.official.text ?? f.official : null, sha };
    }).filter((c) => c.text !== null || c.base64 || c.sha !== null);
    const viewTitle = isViewPath(path) ? readView(files.get(path).live?.text || files.get(path).official || "")?.title : "";
    const names = article ? `the ${described}` : view ? `the view "${viewTitle || path}"` : [...terms].map((x) => (V.terms.has(x) ? V.label(x) : O.items.has(x) ? O.name(x) : x.split(/[/#]/).pop())).join(", ") || path;
    if (changes.length) await B.commit(changes, `Undo changes to ${names}`);
    for (const c of changes) {
      if (isViewPath(c.path)) c.text === null ? views.delete(c.path) : views.set(c.path, c.text);
      else if (isArticleFile(c.path)) overlayArticle(c.path, c.base64 ? "" : c.text);
      else V.setFile(c.path, c.text);
    }
    await refreshChanges();
    if (article) loadStale(); // "Still correct" undone: the mark may be back
    toast(`Undid the changes to ${names}.`);
    showChanges();
    if (!isDirty()) route();
  } catch (e) {
    failed("Could not undo", e);
    showChanges();
  }
}

// What the other files' screens use of this one, as E.<name> (shared.js): its functions, and its state as it is now.
share({
  get B() { return B; },
  get canWrite() { return canWrite; },
  get changed() { return changed; },
  get checksRun() { return checksRun; },
  get dataUse() { return dataUse; },
  get editor() { return editor; }, set editor(x) { editor = x; },
  get feedbackAll() { return feedbackAll; },
  get groupSeed() { return groupSeed; }, set groupSeed(x) { groupSeed = x; },
  get justAdded() { return justAdded; }, set justAdded(x) { justAdded = x; },
  get lastHash() { return lastHash; }, set lastHash(x) { lastHash = x; },
  get module() { return module; },
  get O() { return O; },
  get pageKey() { return pageKey; },
  get patterns() { return patterns; },
  get pendingAction() { return pendingAction; }, set pendingAction(x) { pendingAction = x; },
  get rulesInfo() { return rulesInfo; },
  get S() { return S; },
  get SHP() { return SHP; },
  get side() { return side; },
  get snapshotFiles() { return snapshotFiles; },
  get testCards() { return testCards; },
  get V() { return V; },
  get views() { return views; },
  addHelp, assistBox, atStage, breadcrumbs, busy, canAddModule, cantCheck, CHANGES_KEY, changesNow, closeButton,
  commitAll, compact, copyLink, currentRows, dataRequests, dataVerdict, dialog, DOCS, drawStatusMark, essentials,
  ESSENTIALS_HIDES, facetHash, feedbackBadge, findGroups, foldSections, formTurtle, fullOnly, go, hasOntology,
  helpLink, HOW_MANY, howManyField, inForm, INSPECTOR_KEY, isDirty, itemHref, kindLine, langName, listOf,
  liveSummary, loadRules, markChanges, mayChange, moduleHead, moduleOf, moduleTitle, moreMenu, newModuleDialog,
  NOTHING_TO_SAVE, nothingToSave, pageCtx, pageHash, panelBelow, PICTURES_KEY, pictureSaving, picturesOnRequest,
  plural, projectChecks, readLink, recentlyOpened, recentName, refreshChanges, remember, removedOf,
  renderInspector, renderMessage, renderTree, reportChecks, route, SAVE_KEY, saveButtons, savedAt, savedNote,
  saveFirst, saveOpen, saveStatus, saveThen, scheduleLive, setDensity, setModule, setView, shapeFiles, showChanges,
  showingChanges, statusMark, submitAfter, termHead, termUrl, usedBySection, viewSwitch, what, whatsHidden,
});

main().catch((e) => {
  console.error(e);
  failed("The editor could not start", e);
});
