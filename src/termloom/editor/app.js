// The termloom editor: browse a module's terms, edit one in a form or many in a table, and save; the same
// for the classes and properties of the module's ontology.
// Locally (`termloom edit`) saves go to the project's files; on the website they become commits on a
// personal branch, and "Submit for review" opens a pull request.

import { Vocabulary, LINK_KINDS, TEXT_FIELDS, slugify, isWebAddress, textsOf } from "./model.js";
import { changeMembers } from "./groups.js";
import { FIELD_PATHS, SCREEN_FIELDS, screenRows, writeRules, impact } from "./termrules.js";
import { Ontology, KIND_NAMES, CHARACTERISTICS, classId, propertyId, classIndex } from "./ontology.js";
import { NS, compareStrings } from "./turtle.js";
import { expressionWords, ExpressionError, facetDatatype } from "./expressions.js";
import { Shapes, SEVERITIES } from "./shapes.js";
import { LocalBackend, GitHubBackend, ConflictError, blobSha, tokenUrl, checkToken, refusal, moduleRequest } from "./backends.js";
import { exportSheet, columnHelp, writeXlsx, toCsv, readTable, planImport, sentence } from "./sheet.js";
import { mergePlan, deprecatePlan, moveBranchPlan, replacePlan, renamePlan, branchOf } from "./bulk.js";
import { lensView } from "./lensview.js";
import { BAND, kindOf } from "./lens.js";
import { mapTree } from "./map.js";
import { mapView } from "./mapview.js";
import { beforeModel, changesBetween } from "./compare.js";
import { consequences, proposalEffects } from "./consequences.js";
import { usesOf, usedBy, dataEffects, requests } from "./datause.js";
import { joinsOf, plural as pluralOf, relationship, relationshipText } from "./relationships.js";
import { proposalChanges, leaveOut, overlaps, aboutComment, threads, reviewBody, wordDiff, proposalSummary, changesKey } from "./reviewroom.js";
import { Graph } from "./store.js";
import { readPattern, fillPattern } from "./patterns.js";
import { similarNames } from "./duplicates.js";
import { mentionsIn } from "./mentions.js";
import { LIMITS, length, injection } from "./usage.js";
import { MAX_EXPERTS, handle as expertHandle, iriOf as expertIri } from "./experts.js";
import { MATCH_KINDS, lookupSources, suggestLocal, lookupOutside, matchesOf, mappingPlan } from "./lookup.js";
import { moduleSwitcher } from "./switcher.js";
import { inboxItems, stillOpen, asksCount, notInInbox } from "./inbox.js";
import { $, h, icon, placeIcons, clone, toast, notice, failed, plainError, day, markActive } from "./ui.js";
import { VirtualList, treeRows, pathsTo } from "./tree.js";
import { rank, reason } from "./find.js";
import { entity, pageHtml, historyHtml, summaryHtml, usedByHtml, moreHtml, PAGE_KINDS, statusBadge, termTexts } from "./page.js";
import { oneSided, whereWords } from "./contrasts.js";
import { definitionHelp } from "./define.js";
import { setupArticles, articlesOn, isArticleFile, overlayArticle, loadStale, articleRows, drawArticleRow, articleHits, renderArticles,
  newArticleDialog, openNewArticle, openArticle, articleSection, fillArticleSection, writeAction, describePath, undoGroup, articleChanges, articleTodo, renderArticleTodo, staleKnown } from "./articleview.js";
import { articlesLeftOut, articlesReviewLines } from "./articleedit.js";
import { FACETS, VALUE_NAMES, facetRows as tableRows, filterRows, facetCounts, queryOrder, queues, viewText, readView, viewPath, viewKind } from "./facets.js";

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
let switcher = null; // the module switcher of the new layout (switcher.js)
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

// -- a long form's sections, as links beside it ---------------------------------------------------

/** On a wide screen, list a long form's sections beside it, so that "Status" or "Other languages" is one
 * click away rather than a long scroll. Runs whenever the page changes. */
function sectionIndex() {
  const content = $("#ed-content");
  if (content.querySelector(":scope > .ed-index")) return; // already there: adding it was the change
  content.classList.remove("with-index");
  const form = content.querySelector(":scope > .ed-form");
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
  // Narrower screens: the same links as a compact list under the title (hidden where the column shows).
  form.querySelector(":scope > .ed-sub")?.after(h("nav", { class: "ed-index-mini", "aria-label": "Jump to a section" }, targets.map(link)));
  content.append(h("nav", { class: "ed-index", "aria-label": "Sections of this form" },
    h("p", { class: "ed-index-head" }, "On this page"), h("ul", {}, targets.map((x) => h("li", {}, link(x))))));
  content.classList.add("with-index");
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
  applyLayout();
  applyDensity();
  document.title = `Editor · ${S.title}`;
  $("#ed-title").replaceChildren(S.title, h("span", { class: "ed-title-what" }, " · Editor"));
  $("#ed-title").title = `${S.title} · Editor`; // the name is cut short on a narrow screen
  if (S.mode === "local") $("#ed-title").removeAttribute("href");
  module = S.modules[0] ? S.modules[0].id : "";

  // A new page in the content area: list a long form's sections beside it.
  new MutationObserver(sectionIndex).observe($("#ed-content"), { childList: true });

  const sel = $("#ed-module");
  sel.replaceChildren(...S.modules.map((m) => h("option", { value: m.id }, m.title)));
  sel.addEventListener("change", () => go(`${side === "articles" ? "articles" : "module"}=${sel.value}`));
  switcher = moduleSwitcher(sel, { describe: (id) => { const n = [...V.terms.values()].filter((t) => t.module === id).length; return `${n.toLocaleString("en")} term${n === 1 ? "" : "s"}`; } });
  $(".ed-module").after(switcher.el); // shown instead of the select in the new layout
  $("#ed-search").addEventListener("input", renderTree);
  $("#ed-new").addEventListener("click", (e) => { slowWay(e, "new"); quickAdd({ module }); }); // quickAdd asks mayChange
  $("#ed-table").addEventListener("click", () => go(`table=${module}`));
  $("#ed-board").addEventListener("click", () => go(`board=${module}`));
  $("#ed-palette-btn").addEventListener("click", openPalette);
  $("#ed-palette-btn kbd").textContent = `${MOD}K`;
  document.addEventListener("keydown", shortcut);
  $("#ed-new-class").addEventListener("click", () => mayChange() && go(`newclass=${module}`));
  $("#ed-new-property").addEventListener("click", () => mayChange() && go(`newproperty=${module}`));
  $("#ed-map").addEventListener("click", () => go(`map=${module}${side === "ontology" ? "&classes" : ""}`));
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
    if (B) B.step = (text) => { if (isShell()) saveStatus(text); }; // slow steps, said in the status bar
  }
  if (!B) {
    canWrite = false;
    $("#ed-mode").hidden = true;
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
  const pill = $("#ed-mode");
  pill.hidden = !B;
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
  pill.replaceChildren(text);
  pill.title = title;
  // A second signal besides the pill: the top bar tinted while there are changes not yet published (as the
  // website's preview bar), with the way back to the published version beside it.
  const state = B.kind === "local" ? "" : B.pull ? "review" : B.branch && n ? "draft" : "";
  document.body.dataset.state = state;
  if (state) pill.append(h("span", { class: "ed-pill-link" }, " · ", h("a", { href: "../index.html", target: "_blank", rel: "noopener" }, "See the published version")));
  else if (B.kind === "local") pill.append(h("span", { class: "ed-pill-link" }, " · ", h("a", { href: DOCS + HELP["On your computer"], target: "_blank", rel: "noopener" }, "How to publish")));
  where.replaceChildren(...[...pill.childNodes].map((n) => n.cloneNode(true)));
  where.title = title;
  where.className = state ? `ed-sb-${state}` : "";
}

// -- the layout ---------------------------------------------------------------------------------------

/** The layout: fixed places for everything, with a status bar at the bottom (docs/contributing, Where things
 * go, says which place is for what). The old one stays for a release as each person's choice, kept in this
 * browser. In the code and the style sheet the new one is "shell". */
const LAYOUT_KEY = "termloom.editor.layout";
const isShell = () => document.body.dataset.layout === "shell";
function applyLayout() {
  let on = true;
  try { on = localStorage.getItem(LAYOUT_KEY) !== "old"; } catch { /* private mode */ }
  if (on) document.body.dataset.layout = "shell"; else delete document.body.dataset.layout;
  $("#ed-statusbar").hidden = !on;
  window.dispatchEvent(new Event("resize")); // the sidebar ends above the status bar
}
function setLayout(on) {
  try { if (on) localStorage.removeItem(LAYOUT_KEY); else localStorage.setItem(LAYOUT_KEY, "old"); } catch { /* private mode */ }
  applyLayout();
  route();
  refreshInbox();
  toast(on ? "This is the new layout." : "This is the old layout, which goes away in a later version. ⌘K, then “new layout”, goes back.");
}

// -- Essentials or Full view (new layout): each person's choice, never automatic ---------------------------

/** Essentials shows what most people need to describe a term: its name and definition, connections, how to use
 * it, examples and status. It hides the parts below unless they hold something, and the structural actions say
 * "available in Full view" rather than going away. What's hidden lists them all; the palette still finds them.
 * Full, the default, shows everything. docs/contributing (Where things go) asks each new field or action to say
 * which view it is in. */
const VIEW_KEY = "termloom.editor.view";
const essentials = () => { try { return isShell() && localStorage.getItem(VIEW_KEY) === "essentials"; } catch { return false; } };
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
  if (!isShell() || !module) { a.hidden = true; return; }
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
/** The save state of the open form: beside its Save button and, in the new layout, in the status bar. */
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
    if (isShell()) { refreshInbox(); if ($(".ed-inbox")) { drawInbox($(".ed-inbox"), lastHash); drawWaiting($(".ed-also-waiting")); } } // it came after the Inbox was drawn
    for (const f of list) if (f.iri) (feedback.get(f.iri) || feedback.set(f.iri, []).get(f.iri)).push(f);
    renderTree();
    if (editor && editor.form && editor.form.iri && feedback.has(editor.form.iri)) route();
  } catch (e) {
    feedback = null; // not important enough to bother anyone
  }
}

const FEEDBACK_KINDS = { comment: "Comment", change: "Suggested change", "new-term": "New term", review: "Review" };

/** "Open feedback" on a form: what people asked about this term or class, with links to answer. */
function feedbackSection(iriValue) {
  const list = (feedback && feedback.get(iriValue)) || [];
  if (!list.length) return null;
  return h("section", { class: "ed-section ed-feedback" },
    h("h3", {}, `Open feedback (${list.length})`), ...feedbackList(list));
}
function feedbackList(list) {
  return [
    h("ul", {}, list.map((f) => h("li", {},
      h("span", { class: "ed-tag" }, FEEDBACK_KINDS[f.kind] || "Feedback"), f.ai ? [" ", h("span", { class: "ed-tag ai", title: "Drafted by AI; not checked by a person yet" }, "AI")] : null, " ",
      h("a", { href: f.url, target: "_blank", rel: "noopener" }, f.title.replace(/^\[[^\]]*\]\s*/, "")),
      h("span", { class: "muted small" }, ` · ${day(f.created)}${f.comments ? ` · ${f.comments} ${f.comments === 1 ? "reply" : "replies"}` : ""}`)))),
    h("p", { class: "small muted" }, "Change the form to act on it, then answer on GitHub. Submitted changes that mention “Closes #n” close it when they are accepted.")];
}

/** The number of open feedback items, as a badge for the trees. */
/** Where a term or class sits: each path down from the top, as links ("Shipping unit › Pallet"). A term
 * with several broader terms has several paths. */
function breadcrumbs(v, parents, name, href) {
  const paths = pathsTo(v, parents, 4).filter((p) => p.length > 1);
  if (!paths.length) return null;
  return h("nav", { class: "ed-crumbs", "aria-label": paths.length > 1 ? "Where it sits (it has several broader ones)" : "Where it sits" },
    paths.map((p) => h("div", {}, p.slice(0, -1).flatMap((x, i) => [i ? " › " : "", h("a", { href: href(x) }, name(x))]))));
}

function feedbackBadge(iriValue) {
  const n = feedback && feedback.has(iriValue) ? feedback.get(iriValue).length : 0;
  return n ? h("span", { class: "ed-badge", title: `${n} open feedback` }, String(n)) : null;
}

// -- history ------------------------------------------------------------------------------------------

/** "History": the changes to the item's file, loaded when opened. */
function historySection(path) {
  if (!B || !B.history || !path) return null;
  const list = h("div", {}, h("p", { class: "muted small" }, "Loading…"));
  const box = h("details", { class: "ed-section ed-history", ontoggle: (e) => {
    if (!e.target.open || box.dataset.loaded) return;
    box.dataset.loaded = "1";
    loadHistory(path, list);
  } }, h("summary", {}, "History"), list);
  return box;
}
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

// -- the inspector (the new layout) -------------------------------------------------------------------

const INSPECTOR_KEY = "termloom.editor.inspector";
let inspectorTab = "checks";
let proposalsCache = null; // { at, list }: the open proposals with their files, read at most every 5 minutes

/** A window too narrow for the panel beside the item: it is below it (editor.css, the same width). */
const panelBelow = () => window.matchMedia("(max-width: 1099px)").matches;

/** Beside a term, class or individual in the new layout: what is about it rather than part of it (its checks,
 * open feedback, proposals and history), so the page holds only the item. Closed, it is a narrow strip that
 * opens it again; open or closed is kept in this browser. Elsewhere it isn't shown. */
function renderInspector(v, path) {
  const box = $("#ed-inspector");
  const show = isShell() && !!v;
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

/** The head of a term's form. In the new layout it stays in view as you scroll: its name, its status, the version pill,
 * the module with its steward and the term's experts, and the open proposals of others that change it. */
function termHead(form, name, moduleTitle, view) {
  const title = h("h1", {}, form.isNew ? `New term in ${moduleTitle}` : name || editor.id);
  if (!isShell()) return [kindLine("term"), h("div", { class: "ed-form-title" }, title, statusMark(form)),
    h("p", { class: "ed-sub" }, form.isNew ? "Fill in at least a name; a definition helps everyone." : [`${moduleTitle}`, " · ", readLink(form.iri), view ? " · " : "", view])];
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
const showingChanges = () => { try { return isShell() && localStorage.getItem(CHANGES_KEY) === "on"; } catch { return false; } };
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

/** Feedback and history are in the inspector in the new layout, on the page in the old one. */
const onPage = (el) => (isShell() ? null : el);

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

// -- the split Save (new layout, on GitHub): save, or save and submit for review ------------------------

const SAVE_KEY = "termloom.editor.saveThen";
const submitAfter = () => { try { return localStorage.getItem(SAVE_KEY) === "submit"; } catch { return false; } };
/** Whether Save can go on to submitting: the new layout, on GitHub, with changes not yet submitted. */
const splitSave = () => isShell() && !!B && B.kind === "github" && !B.pull;

/** Saves with `run` (save or saveItem); with "Save and submit…" chosen, then shows the changes to check and
 * submit, once it saved (or there was nothing to save). */
async function saveThen(run) {
  const then = splitSave() && submitAfter();
  await run();
  if (then && !isDirty()) showChanges();
}

/** The form's Save, with its choice beside it in the new layout on GitHub: Save (into your changes) or Save and
 * submit… (then check your changes and submit them); the last choice is remembered. In review, Save says
 * where the change goes: to the proposal. */
function saveButtons(saveBtn, run) {
  if (!isShell() || !B || B.kind !== "github") return [saveBtn];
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
  renderWelcome();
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
  const history = onPage(historySection(d.path)); // before the technical details, as on the website
  const expert = article.querySelector("details.expert");
  if (history && expert) expert.before(history);
  const crumbs = isShell() ? article.querySelector(".crumbs") : null;
  if (crumbs) { bar.prepend(crumbs); bar.classList.add("ed-page-head"); } // the new layout: where you are, then the actions
  $("#ed-content").replaceChildren(bar, onPage(feedbackSection(v)) || "", article);
  renderInspector(v, d.path);
  if (isShell() && kind === "term" && editable && B) sectionPencils(article, v);
}

// -- editing one part of a term from Read mode (new layout) --------------------------------------------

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
  if (!m.id) return renderWelcome();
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

/** On the Workspace: the terms and classes opened last, if any. */
function recentSection() {
  const list = recentlyOpened();
  if (!list.length) return [];
  return [h("h2", {}, "Opened recently"), h("ul", { class: "ed-recent" }, list.map((v) => h("li", {},
    h("a", { href: `#${pageHash(v)}` }, recentName(v)),
    h("small", { class: "muted" }, ` ${V.terms.has(v) ? "term" : what(O.items.get(v).kind)} · ${moduleTitle((V.terms.get(v) || O.items.get(v)).module)}`))))];
}

/** The home screen: what needs doing (queues), the saved views and the modules. */
function renderWelcome() {
  if (isShell()) return renderInbox();
  renderTree();
  const at = lastHash;
  const counts = {};
  for (const t of V.terms.values()) counts[t.module] = (counts[t.module] || 0) + 1;
  const todo = h("div", { class: "ed-queues", "aria-busy": "true" }, h("p", { class: "muted" }, "Checking the project…"));
  const byRule = h("div", {});
  const saved = h("div", {});
  const wait = h("div", {});
  $("#ed-content").replaceChildren(h("div", { class: "ed-welcome" },
    h("h1", {}, "Workspace", helpLink("Workspace")),
    // Where changes go is said once, in the top bar (renderState), and signing in beside its button.
    h("p", { class: "ed-sub" }, "What needs doing, the saved views and the modules. Press ", h("kbd", {}, `${MOD}K`), " to find anything."),
    h("h2", {}, "To do"), todo, byRule, wait, saved,
    ...recentSection(),
    h("h2", {}, "Modules"),
    S.modules.length > 8 ? h("input", { type: "search", class: "module-filter", placeholder: `Filter the ${S.modules.length} modules…`, "aria-label": "Filter the modules",
      oninput: (e) => { const q = e.target.value.trim().toLowerCase(); for (const c of e.target.nextElementSibling.children) c.hidden = !!q && !c.textContent.toLowerCase().includes(q); } }) : null,
    h("div", { class: "cards" }, S.modules.map((m) => h("a", { class: "card", href: `#module=${m.id}` },
      h("h3", {}, m.title), h("p", { class: "muted" }, `${m.stageLabel || ""}${m.stageLabel ? " · " : ""}${counts[m.id] || 0} terms${O.classes(m.id).length ? `, ${O.classes(m.id).length} classes` : ""}${m.steward ? ` · steward ${m.steward}` : ""}`))),
      canAddModule() ? h("button", { type: "button", class: "card ed-card-new", onclick: newModuleDialog },
        h("h3", {}, S.mode === "local" ? "+ New module" : "+ Ask for a new module"), h("p", { class: "muted" }, "Start a new area of the vocabulary.")) : null),
    h("p", { class: "ed-sub" }, h("a", { href: "#rules" }, "Rules for terms"), ": how many of each field a term may have, and which it needs."),
    h("p", { class: "ed-sub" }, h("button", { type: "button", class: "ed-btn link", onclick: () => setLayout(true) }, "Use the new layout"), ": the old one goes away in a later version.")));
  const rowsNow = currentRows(checksRun && checksRun.version === V.version && checksRun.done ? checksRun.done : null);
  drawSavedViews(saved, rowsNow);
  drawWaiting(wait);
  drawTodo(todo, byRule, saved, at);
}

/** The Workspace's To do cards (the checks' findings, a card per kind with a count) and Problems by kind, once
 * the checks have run; the saved views' counts then too. */
function drawTodo(todo, byRule, saved, at) {
  Promise.all([projectChecks(), loadRules(), staleKnown()]).then(([result, rules]) => {
    const issues = result ? result.issues : null;
    if (lastHash !== at || !todo.isConnected) return;
    if (checksRun) checksRun.done = issues;
    const rows = currentRows(issues);
    const { queues: qs, rules: rq } = queues(rows, rules, { languages: S.languages });
    const card = (q) => h("a", { class: ["ed-queue", q.count ? "" : "empty", q.severity || ""].join(" ").trim(), href: "#" + facetHash({ title: q.title, filters: q.filters }) },
      h("span", { class: "ed-queue-n" }, q.count.toLocaleString("en")), h("span", {}, h("strong", {}, q.title), h("small", { class: "muted" }, q.hint)));
    todo.removeAttribute("aria-busy");
    todo.replaceChildren(...qs.filter((q) => q.count || ["errors", "definitions"].includes(q.id)).map(card), ...articleTodo(),
      ...(issues === null ? [cantCheck("The problems", "termloom validate")] : []));
    byRule.replaceChildren(rq.length ? h("details", { class: "ed-rules" }, h("summary", {}, `Problems, by kind (${rq.length})`),
      h("ul", {}, rq.map((q) => h("li", {}, h("a", { href: "#" + facetHash({ title: q.title, filters: q.filters }) }, q.title),
        h("small", { class: "muted" }, ` · ${q.count} · ${q.severity} · ${q.hint}`))))) : "");
    drawSavedViews(saved, rows);
  });
}

// -- the Inbox (the new layout's Workspace) ----------------------------------------------------------------

/** What Done and Snooze keep, in this browser per vocabulary: { key: { done: stamp } or { until: ISO time } }. */
const inboxKey = () => `termloom.editor.inbox.${S.baseIri}`;
function inboxKept() { try { return JSON.parse(localStorage.getItem(inboxKey())) || {}; } catch { return {}; } }
function keepInbox(key, value) {
  const kept = inboxKept();
  const now = new Date().toISOString();
  for (const [k, v] of Object.entries(kept)) if (v.until && v.until < now) delete kept[k]; // past snoozes
  kept[key] = value;
  try { localStorage.setItem(inboxKey(), JSON.stringify(kept)); } catch { /* private mode */ }
}

let inboxRead = null; // { at, promise }: the pull requests for the Inbox, read at most every 2 minutes
/** The Inbox's sections (inbox.js), from GitHub's pull requests and the open feedback; null without a sign-in. */
async function inboxSections() {
  if (!B) return null;
  if (B.inbox && (!inboxRead || Date.now() - inboxRead.at > 2 * 60 * 1000)) {
    inboxRead = { at: Date.now(), promise: B.inbox(S.modules, (p) => V.moduleOfPath(p)?.id || "").catch(() => null) };
  }
  const pulls = B.inbox ? await inboxRead.promise : [];
  const item = (iri) => V.terms.get(iri) || O.items.get(iri);
  return inboxItems({ me: B.login || "", pulls: pulls || [], feedback: feedbackAll || [], modules: S.modules,
    moduleOfIri: (iri) => item(iri)?.module || "", nameOfIri: (iri) => (V.terms.has(iri) ? V.label(iri) : O.items.has(iri) ? O.name(iri) : ""),
    today: new Date().toISOString().slice(0, 10), aim: waitingAim() });
}

/** The working days within which a decision is the aim (review.waiting_days). */
const waitingAim = () => (S.review && S.review.waitingDays) || 5;

/** The count on Workspace in the top bar: the asks of people still open (new layout only). */
async function refreshInbox() {
  const count = $("#ed-home .ed-count");
  const sections = isShell() ? await inboxSections() : null;
  const n = sections ? asksCount(sections, inboxKept(), new Date().toISOString()) : 0;
  count.textContent = String(n);
  count.hidden = !n;
  $("#ed-home").title = n ? `${n} ask${n === 1 ? "" : "s"} for you in the Inbox` : "";
}

const INBOX_SECTIONS = [
  ["decide", "Needs your decision", "Nothing waits for your decision."],
  ["fix", "Needs your fix", "None of your proposals needs a fix."],
  ["people", "New from people", "No open questions or suggestions from readers."],
  ["waiting", "Waiting on others", "None of your proposals waits for a review."],
];
const INBOX_FOLD_KEY = "termloom.editor.inbox.folded";
function foldedSections() { try { return JSON.parse(localStorage.getItem(INBOX_FOLD_KEY)) || ["waiting"]; } catch { return ["waiting"]; } }

/** The Workspace in the new layout: the Inbox (what needs you, in fixed sections; then the checks' findings as
 * Suggestions) beside Your work (opened recently, saved views, modules). J and K move through the Inbox. */
function renderInbox() {
  renderTree();
  const at = lastHash;
  const asks = h("div", { class: "ed-inbox", "aria-busy": "true" }, h("p", { class: "muted" }, "Looking for what needs you…"));
  const todo = h("div", { class: "ed-queues", "aria-busy": "true" }, h("p", { class: "muted" }, "Checking the project…"));
  const byRule = h("div", {});
  const saved = h("div", {});
  const wait = h("div", { class: "ed-also-waiting" });
  const counts = {};
  for (const t of V.terms.values()) counts[t.module] = (counts[t.module] || 0) + 1;
  $("#ed-content").replaceChildren(h("div", { class: "ed-welcome ed-ws" },
    h("h1", {}, "Workspace", helpLink("Workspace")),
    h("p", { class: "ed-sub" }, "What needs you first, then your work. ", h("kbd", {}, "J"), " and ", h("kbd", {}, "K"), " move through the Inbox; Enter opens."),
    h("div", { class: "ed-ws-cols" },
      h("div", { class: "ed-ws-main" }, h("h2", {}, "Inbox"), asks, wait, h("h2", {}, "Suggestions"),
        h("p", { class: "muted small" }, "What the checks find, a card per kind."), todo, byRule),
      h("aside", { class: "ed-ws-side", "aria-label": "Your work" }, h("h2", {}, "Your work"),
        ...recentSection().map((el) => (el.tagName === "H2" ? h("h3", {}, el.textContent) : el)),
        saved,
        h("h3", {}, "Modules"),
        S.modules.length > 8 ? h("input", { type: "search", class: "module-filter", placeholder: `Filter the ${S.modules.length} modules…`, "aria-label": "Filter the modules",
          oninput: (e) => { const q = e.target.value.trim().toLowerCase(); for (const c of e.target.nextElementSibling.children) c.hidden = !!q && !c.textContent.toLowerCase().includes(q); } }) : null,
        h("ul", { class: "ed-ws-modules" }, S.modules.map((m) => h("li", {}, h("a", { href: `#module=${m.id}` }, m.title),
          h("small", { class: "muted" }, ` · ${m.stageLabel ? m.stageLabel.toLowerCase() + ", " : ""}${counts[m.id] || 0} terms${O.classes(m.id).length ? `, ${O.classes(m.id).length} classes` : ""}${m.steward ? ` · ${m.steward}` : ""}`)))),
        canAddModule() ? h("p", {}, h("button", { type: "button", class: "ed-btn link", onclick: newModuleDialog }, S.mode === "local" ? "+ New module" : "+ Ask for a new module")) : null,
        h("h3", {}, "View"), viewSwitch(),
        h("p", { class: "small" }, h("a", { href: "#rules" }, "Rules for terms"), ": how many of each field a term may have."),
        h("p", { class: "small" }, h("button", { type: "button", class: "ed-btn link", onclick: () => setLayout(false) }, "Use the old layout"))))));
  drawSavedViews(saved, currentRows(checksRun && checksRun.version === V.version && checksRun.done ? checksRun.done : null));
  drawWaiting(wait);
  drawTodo(todo, byRule, saved, at);
  drawInbox(asks, at);
}

async function drawInbox(box, at) {
  if (!B) {
    box.removeAttribute("aria-busy");
    box.replaceChildren(h("p", {}, h("a", { href: "#signin" }, "Sign in"), " to see what needs you: proposals to decide on, your own to fix, and questions from readers."));
    return;
  }
  const sections = await inboxSections();
  if (lastHash !== at || !box.isConnected) return;
  box.removeAttribute("aria-busy");
  const kept = inboxKept();
  const now = new Date().toISOString();
  const folded = foldedSections();
  const github = !!B.inbox;
  const redraw = () => { drawInbox(box, at); refreshInbox(); };
  const verbs = (x) => h("span", { class: "ed-inbox-verbs" },
    h("button", { type: "button", class: "ed-btn link small", title: "Hide it until something new happens to it",
      onclick: () => { keepInbox(x.key, { done: x.stamp }); toast(`Done: “${x.title}”.`, { action: { label: "Undo", run: () => { keepInbox(x.key, undefined); redraw(); } } }); redraw(); } }, "Done"),
    h("button", { type: "button", class: "ed-btn link small", title: "Hide it for three days",
      onclick: () => { keepInbox(x.key, { until: new Date(Date.now() + 3 * 86400000).toISOString() }); toast(`Snoozed for three days: “${x.title}”.`, { action: { label: "Undo", run: () => { keepInbox(x.key, undefined); redraw(); } } }); redraw(); } }, "Snooze"));
  const row = (x, id) => h("li", { class: "ed-inbox-item" },
    h("div", {}, x.review && B.proposal
      ? h("a", { class: "ed-inbox-open", href: `#review=${x.review}` }, x.title)
      : h("a", { class: "ed-inbox-open", href: x.url, target: "_blank", rel: "noopener" }, x.title),
    h("small", { class: `muted ed-inbox-why${x.over && id !== "waiting" ? " over" : ""}` }, x.reason, x.over && id !== "waiting" ? ", longer than the aim" : "")), verbs(x));
  const parts = INBOX_SECTIONS.filter(([id]) => github || id === "people").map(([id, title, none]) => {
    const all = sections[id];
    const open = stillOpen(all, kept, now);
    const hidden = all.length - open.length;
    return h("details", { class: `ed-inbox-section ed-inbox-${id}`, open: !folded.includes(id), dataset: { section: id },
      ontoggle: (e) => {
        const now2 = foldedSections().filter((x) => x !== id);
        if (!e.target.open) now2.push(id);
        try { localStorage.setItem(INBOX_FOLD_KEY, JSON.stringify(now2)); } catch { /* private mode */ }
      } },
    h("summary", {}, h("span", { class: "ed-inbox-title" }, title), open.length ? h("span", { class: id === "waiting" ? "ed-count quiet" : "ed-count" }, String(open.length)) : null),
    open.length ? h("ul", {}, open.map((x) => row(x, id))) : h("p", { class: "muted small" }, none),
    hidden ? h("p", { class: "muted small" }, `${hidden} done or snoozed. `, h("button", { type: "button", class: "ed-btn link small",
      onclick: () => { for (const x of all) keepInbox(x.key, undefined); redraw(); } }, "Show them again")) : null);
  });
  if (!github) parts.push(h("p", { class: "muted small" }, "Proposals to decide on, and your own, show here when the editor works on GitHub; on your computer, your changes are in the project's folder."));
  box.replaceChildren(...parts);
}

/** "Also waiting for a decision": the open suggestions and pull requests that aren't in the Inbox, longest first,
 * with how many working days each has waited; those over review.waiting_days stand out (they are escalated:
 * termloom waiting). */
let waitingList = null; // the backend's answer, read once per session
function drawWaiting(box) {
  if (!B || !B.waiting) return;
  if (!waitingList) waitingList = B.waiting(S.modules).catch(() => null);
  Promise.all([waitingList, inboxSections()]).then(([all, sections]) => {
    const items = notInInbox(all || [], isShell() ? sections : {});
    if (!box.isConnected) return;
    if (!items.length) { box.replaceChildren(); return; }
    const limit = waitingAim();
    const over = items.filter((w) => w.days > limit).length;
    const shown = items.slice(0, 8);
    box.replaceChildren(h("h2", {}, "Also waiting for a decision", B.proposals ? h("a", { class: "ed-h2-link", href: "#review" }, "Review room") : ""),
      h("p", { class: "muted small" }, `${items.length} open; the aim is a decision within ${limit} working days. `,
        over ? `${over} waited longer: they are escalated, first to the module's steward, then to the maintainers.` : "None waited longer."),
      h("ul", { class: "ed-waiting" }, shown.map((w) => h("li", { class: w.days > limit ? "over" : null },
        h("span", { class: "ed-age", title: `Opened ${day(w.created)}` }, `${w.days} ${w.days === 1 ? "day" : "days"}`),
        w.kind === "pull request" && B.proposal
          ? h("a", { href: `#review=${w.number}` }, w.title)
          : h("a", { href: w.url, target: "_blank", rel: "noopener" }, w.title.replace(/^\[[^\]]*\]\s*/, "")),
        h("small", { class: "muted" }, ` · ${w.kind}${w.module ? ` · ${moduleTitle(w.module)}` : ""}`)))),
      items.length > shown.length ? h("p", { class: "muted small" }, `And ${items.length - shown.length} more.`) : "");
  });
}

// -- Rules for terms: how many of each field, from the vocabulary's shapes (termrules.js) --------------------

/** The shape files, {path: {triples, prefixes}}. */
function shapeFiles() {
  const dirs = ((S.shapes && S.shapes.dirs) || ["shapes"]).map((d) => d + "/");
  return Object.fromEntries([...V.files].filter(([p, f]) => !f.error && dirs.some((d) => p.startsWith(d))).map(([p, f]) => [p, f]));
}

/** How many texts or links each term has of the screen's fields, by language: {iri: {path: {lang: n}}}. */
function fieldCounts() {
  const paths = new Set(Object.values(FIELD_PATHS));
  const shapes = new Set(Object.keys(shapeFiles()));
  const out = {};
  for (const t of V.terms.values()) out[t.iri] = {};
  for (const [p, f] of V.files) {
    if (shapes.has(p) || f.error) continue;
    for (const [s, q, o] of f.triples) {
      if (!paths.has(q.v) || !out[s.v]) continue;
      const by = (out[s.v][q.v] ||= {});
      const l = o.t === "lit" ? o.lang || "" : "";
      by[l] = (by[l] || 0) + 1;
    }
  }
  return out;
}

/** The Rules for terms screen: per field, how many a term may have, and whether it needs one, as the shapes say;
 * saved in the shapes (through a pull request, on GitHub). */
function renderTermRules() {
  renderTree();
  const files = shapeFiles();
  const { rows: before, others } = screenRows(Object.fromEntries(Object.entries(files).map(([p, f]) => [p, f.triples])));
  const wanted = before.map((r) => ({ ...r }));
  const counts = fieldCounts();
  const ro = !canWrite;
  const effects = h("ul", { class: "ed-rules-effects", "aria-live": "polite" });
  const problem = h("p", { class: "ed-error", role: "alert" });
  const save = h("button", { class: "ed-btn primary", type: "submit", disabled: true }, "Save the rules");
  const level = (value, onchange, disabled) => h("select", { disabled: ro || disabled, onchange }, [["error", "Error"], ["warning", "Warning"], ["info", "Note"]]
    .map(([k, label]) => h("option", { value: k, selected: value === k }, label)));
  const bad = () => wanted.find((w) => w.many === "max" && !(Number.isInteger(w.max) && w.max >= 1));
  const update = () => {
    const said = impact(counts, before, wanted);
    effects.replaceChildren(...(said.length ? said.map((x) => h("li", {}, x.words))
      : [h("li", { class: "muted" }, "Nothing yet: change a rule above to see what it means for the terms.")]));
    const wrong = bad();
    problem.textContent = wrong ? `${wrong.name}: give the most as a whole number, 1 or more.` : "";
    save.disabled = ro || !said.length || !!wrong;
  };
  const row = (w) => {
    if (w.fixed) {
      const how = w.many === "one" ? "one per language" : w.many === "max" ? `at most ${w.max}` : "any number";
      return h("tr", {}, h("th", { scope: "row" }, w.name), h("td", {}, how), h("td", {}, w.many === "any" ? "" : w.severity),
        h("td", {}, w.required ? "yes" : "no"), h("td", {}, w.required ? w.requiredSeverity : ""), h("td", { class: "muted small" }, w.fixed));
    }
    const kinds = [...(w.kind === "text" || w.many === "one" ? [["one", "one per language"]] : []), ["any", w.kind === "text" ? "several" : "any number"], ["max", "at most…"]];
    const most = h("input", { class: "ed-input ed-rules-n", type: "number", min: 1, step: 1, value: w.max ?? 1, disabled: ro, hidden: w.many !== "max", "aria-label": `${w.name}: at most how many`,
      oninput: (e) => { w.max = Number(e.target.value); update(); } });
    const ifMore = level(w.severity, (e) => { w.severity = e.target.value; update(); }, w.many === "any");
    const ifMissing = level(w.requiredSeverity, (e) => { w.requiredSeverity = e.target.value; update(); }, !w.required);
    const how = h("select", { disabled: ro, "aria-label": `${w.name}: how many`, onchange: (e) => {
      w.many = e.target.value;
      if (w.many === "max" && !w.max) w.max = 1;
      most.hidden = w.many !== "max";
      most.value = w.max ?? 1;
      ifMore.disabled = ro || w.many === "any";
      update();
    } }, kinds.map(([k, label]) => h("option", { value: k, selected: w.many === k }, label)));
    const need = h("input", { type: "checkbox", checked: w.required, disabled: ro, "aria-label": `${w.name}: required`,
      onchange: (e) => {
        w.required = e.target.checked;
        // Newly required: a warning to start with, so that terms without one don't fail the checks at once.
        if (w.required && !before.find((b) => b.field === w.field).required) { w.requiredSeverity = "warning"; ifMissing.value = "warning"; }
        ifMissing.disabled = ro || !w.required;
        update();
      } });
    return h("tr", {}, h("th", { scope: "row" }, w.name), h("td", {}, h("span", { class: "ed-rules-how" }, how, most)), h("td", {}, ifMore),
      h("td", {}, need), h("td", {}, ifMissing), h("td", {}));
  };
  // The file with the rules for terms (sh:targetClass skos:Concept): where new rules go too.
  const where = Object.keys(files).sort().find((p) => files[p].triples.some(([, q, o]) => q.v === "http://www.w3.org/ns/shacl#targetClass" && o.v === NS.skos + "Concept"))
    || `${((S.shapes && S.shapes.dirs) || ["shapes"])[0]}/vocabulary.ttl`;
  $("#ed-content").replaceChildren(h("form", { class: "ed-rules-page", onsubmit: async (e) => {
    e.preventDefault();
    if (save.disabled) return;
    const ns = (S.shapes && S.shapes.ns) || S.baseIri + "shapes/";
    const dir = ((S.shapes && S.shapes.dirs) || ["shapes"])[0];
    const changes = writeRules(files, before, wanted, { ns, dir, write: (triples, prefixes) => V.write(triples, prefixes) });
    if (!changes.length) return toast("Nothing to save.");
    const names = impact(counts, before, wanted).map((x) => x.words.split(":")[0].toLowerCase());
    save.disabled = true;
    try {
      for (const c of changes) { const live = await B.read(c.path); c.sha = live ? live.sha : null; }
      await B.commit(changes, `Change the rules for terms: ${names.join(", ")}`, []);
      for (const c of changes) V.setFile(c.path, c.text);
      await refreshChanges();
      toast(B.kind === "github" ? "Saved in your changes. Submit them for review to make the rules count." : "Rules saved.");
      reportChecks(changes.map((c) => c.path));
      renderTermRules();
    } catch (ex) {
      save.disabled = false;
      failed("Could not save the rules", ex);
    }
  } },
  h("h1", {}, "Rules for terms", helpLink("Rules for terms")),
  h("p", { class: "ed-sub" }, "How many of each field a term may have, and which it needs. The form follows these rules, and so do the checks. ",
    "They are SHACL rules in ", h("code", {}, where), ", so other tools read them too. ",
    ro ? (B ? "You can't change this vocabulary." : "Sign in to change them.") : B.kind === "github" ? "A change goes into your changes, for review." : "A change is saved in that file."),
  h("table", { class: "ed-rules-table" },
    h("thead", {}, h("tr", {}, ["Field", "How many", "If more", "Required", "If missing", ""].map((x) => h("th", { scope: "col" }, x)))),
    h("tbody", {}, wanted.map(row))),
  h("p", { class: "muted small" }, "A missing value is a warning in the form at most, so a term can be saved before it is complete; the checks on a pull request report it as the rule says."),
  h("h2", {}, "What this changes"), effects, problem,
  h("div", { class: "ed-actions" }, save),
  others.length ? h("details", { class: "ed-rules-others" }, h("summary", {}, `Other rules for terms (${others.length}), which this screen leaves as they are`),
    h("ul", {}, others.map((o) => h("li", {}, o.id ? h("code", {}, o.id.replace(/^.*[/#]/, "")) : "A rule without a name", ": ", o.words))),
    h("p", { class: "muted small" }, "Change them in the file; see ", h("a", { href: DOCS + "guides/engineers/shacl/", target: "_blank", rel: "noopener" }, "Write SHACL rules"), ".")) : null));
  update();
}

// -- Settings: this person's choices, then the project's (ontology.yaml) --------------------------------

/** A setting's text from the settings reference: Markdown code and links as plain words (links lead into the
 * documentation, which "Every setting, explained" opens). */
function settingWords(text) {
  return String(text || "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").split(/(`[^`]+`)/).map((part) =>
    part.startsWith("`") && part.endsWith("`") && part.length > 2 ? h("code", {}, part.slice(1, -1)) : part);
}
/** The project's settings in groups, by the first part of their names. */
const SETTING_GROUPS = [["", "General"], ["modules", "Modules"], ["github", "GitHub"], ["site", "Website"], ["articles", "Articles"],
  ["ontology", "Ontology"], ["individuals", "Ontology"], ["feedback", "Feedback"], ["review", "Reviews"], ["external", "Other vocabularies"],
  ["data", "Data sources"], ["lookups", "Look up"], ["ai", "AI drafts"], ["readiness", "Readiness for data and AI"]];
function settingGroup(key) {
  const head = key.includes(".") ? key.split(".")[0].replace("[]", "") : "";
  return (SETTING_GROUPS.find(([k]) => k === head) || [head, "Other"])[1];
}

/** Settings: Commonly used first, then the rest of this person's choices (kept in this browser), then the
 * project's settings, which are a file in the repository (ontology.yaml): each with what it does and, on this
 * computer, its value; Open as YAML shows the file. A search box finds a setting by any of its words. */
function renderSettings(query = "") {
  const choice = (name, about, options, now, set, { note = "", disabled = false } = {}) => {
    const buttons = options.map(([value, label]) => h("button", { type: "button", role: "radio", class: value === now ? "on" : "",
      "aria-checked": String(value === now), disabled, onclick: () => { set(value); renderSettings(search.value); } }, label));
    return { words: `${name} ${about} ${options.map((o) => o[1]).join(" ")}`, el: h("div", { class: "ed-setting" },
      h("div", { class: "ed-setting-text" }, h("h3", {}, name), h("p", { class: "muted small" }, about, note ? [" ", note] : "")),
      h("div", { class: "ed-tabs ed-choice", role: "radiogroup", "aria-label": name }, buttons)) };
  };
  const theme = window.termloomTheme && !window.termloomTheme.locked ? window.termloomTheme() : null;
  const newOnly = { disabled: !isShell(), note: isShell() ? "" : "In the new layout." };
  const common = [
    choice("Density", "Compact puts more rows on the screen in the tree, the table and the board; Read mode and forms stay as they are.",
      [["comfortable", "Comfortable"], ["compact", "Compact"]], compact() ? "compact" : "comfortable", (v) => setDensity(v === "compact")),
    choice("Connections picture", "Always shows the picture of what a term, class or property is connected to on its page; On request shows a Show the picture button instead. The lists under it stay.",
      [["always", "Always"], ["request", "On request"]], picturesOnRequest() ? "request" : "always", (v) => keep(PICTURES_KEY, v === "request", "request")),
    choice("Form view", "Essentials shows the fields most people need; What's hidden lists the rest. Full shows every field and action.",
      [["full", "Full"], ["essentials", "Essentials"]], essentials() ? "essentials" : "full", (v) => setView(v === "essentials"), newOnly),
    choice("Layout", "The new layout puts everything in fixed places, with a status bar at the bottom. The old one goes away in a later version.",
      [["old", "Old"], ["new", "New"]], isShell() ? "new" : "old", (v) => { if ((v === "new") !== isShell()) setLayout(v === "new"); }),
    theme !== null ? choice("Theme", "Light or dark, or as your computer is set.", [["", "As the computer"], ["light", "Light"], ["dark", "Dark"]],
      theme, (v) => window.termloomTheme(v)) : null,
  ].filter(Boolean);
  let inspectorClosed = false;
  try { inspectorClosed = localStorage.getItem(INSPECTOR_KEY) === "closed"; } catch { /* private mode */ }
  const keep = (key, on, value) => { try { if (on) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch { /* private mode */ } };
  const yours = [
    B && B.kind === "github" ? choice("After Save", "Save keeps a change in your changes; Save and submit then shows them to check and submit for review.",
      [["save", "Save"], ["submit", "Save and submit"]], submitAfter() ? "submit" : "save", (v) => keep(SAVE_KEY, v === "submit", "submit"), newOnly) : null,
    choice("Show changes", "Marks what differs from the published version at each field of a term's form, with what it was.",
      [["off", "Off"], ["on", "On"]], showingChanges() ? "on" : "off", (v) => keep(CHANGES_KEY, v === "on", "on"), newOnly),
    choice("Side panel", "Beside a term: its checks, feedback, proposals and history.", [["open", "Open"], ["closed", "Closed"]],
      inspectorClosed ? "closed" : "open", (v) => keep(INSPECTOR_KEY, v === "closed", "closed"), newOnly),
    { words: "Tips shortcut again", el: h("div", { class: "ed-setting" },
      h("div", { class: "ed-setting-text" }, h("h3", {}, "Tips"), h("p", { class: "muted small" }, "After the third click on a button with a shortcut, a tip says the shortcut, once.")),
      h("button", { type: "button", class: "ed-btn", onclick: () => { keep(TIPS_KEY, false); toast("The tips will show again."); } }, "Show the tips again")) },
  ].filter(Boolean);
  const values = S.projectValues || null;
  const project = (S.settingsHelp || []).map(([key, fallback, about]) => {
    const set = values && values[key] !== undefined;
    return { group: settingGroup(key), words: `${key} ${about} ${set ? values[key] : ""}`, el: h("div", { class: "ed-setting ed-setting-project" },
      h("div", { class: "ed-setting-text" }, h("h3", {}, h("code", {}, key)), h("p", { class: "muted small" }, settingWords(about))),
      h("dl", { class: "ed-setting-value small" },
        values ? [h("dt", {}, "In this project"), h("dd", {}, set ? h("code", {}, values[key] || '""') : h("span", { class: "muted" }, "not set"))] : null,
        h("dt", {}, "If not set"), h("dd", {}, settingWords(fallback)))) };
  });
  const projectNote = [`In ${S.configFile}, in the repository: for everyone who works on the vocabulary. `,
    S.mode === "local" ? "Change them in the file; the editor reads it when it starts." : "Change them in a pull request."];

  const search = h("input", { type: "search", class: "ed-input ed-settings-search", placeholder: "Search settings", "aria-label": "Search settings", value: query });
  const body = h("div", { class: "ed-settings-body" });
  const draw = () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    const hit = (x) => words.every((w) => x.words.toLowerCase().includes(w));
    const section = (title, sub, rows) => {
      const shown = rows.filter(hit);
      return shown.length ? h("section", { class: "ed-settings-group" }, h("h2", {}, title), sub ? h("p", { class: "muted small" }, sub) : null, shown.map((x) => x.el)) : null;
    };
    const groups = [...new Set(project.map((x) => x.group))];
    const parts = [section("Commonly used", "", common), section("Your editor", "Kept in this browser, for you alone.", yours),
      ...groups.map((g, i) => section(i === 0 ? `This project: ${g}` : g, i === 0 ? projectNote : "", project.filter((x) => x.group === g)))];
    body.replaceChildren(...(parts.some(Boolean) ? parts.filter(Boolean) : [h("p", { class: "muted" }, `No setting matches \u201c${search.value}\u201d.`)]));
  };
  search.addEventListener("input", () => { draw(); history.replaceState(null, "", "#settings" + (search.value ? "=" + encodeURIComponent(search.value) : "")); });
  $("#ed-content").replaceChildren(h("div", { class: "ed-settings" },
    h("div", { class: "ed-settings-head" }, h("h1", {}, "Settings"),
      h("button", { type: "button", class: "ed-btn", onclick: showConfigYaml }, "Open as YAML")),
    h("p", { class: "ed-sub" }, "Your own choices first, then the project's. ", h("a", { href: DOCS + "reference/settings/", target: "_blank", rel: "noopener" }, "Every setting, explained")),
    search, body));
  draw();
  search.focus();
}

/** The project's settings file as it is (ontology.yaml), with where to change it. */
async function showConfigYaml() {
  const path = S.configFile;
  const where = S.github ? `${S.github.webUrl}/${S.github.repo}/edit/${S.github.branch}/${S.github.path ? S.github.path + "/" : ""}${path}` : "";
  let text = S.configText ?? null; // on this computer: in settings.json; on GitHub: read from the repository
  if (text === null && B && B.kind === "github") {
    try { const f = await B.read(path); text = f ? f.text : null; } catch { /* not readable: say where it is */ }
  }
  const dlg = dialog(
    h("h2", {}, path),
    text !== null ? h("pre", { class: "ed-yaml" }, h("code", {}, text))
      : h("p", {}, B ? "The file could not be read." : "Sign in to read the file here, or open it on GitHub."),
    h("p", { class: "muted small" }, S.mode === "local" ? "In the project's folder. Change it in your text editor; the editor reads it when it starts (termloom edit)."
      : "A change to it goes through a pull request, like any other change to the vocabulary."),
    h("div", { class: "ed-actions" },
      where && S.mode !== "local" ? h("a", { class: "ed-btn", href: where, target: "_blank", rel: "noopener" }, "Edit on GitHub", icon("external-link", { end: true })) : null,
      closeButton("Close")));
  dlg.classList.add("ed-yaml-dialog");
  dlg.addEventListener("close", () => dlg.classList.remove("ed-yaml-dialog"), { once: true });
}

// -- the Review room: a proposal's changes, accepted or left out one by one --------------------------

function reviewUnavailable() {
  renderMessage("Review room", B && B.kind === "local"
    ? "The Review room reviews pull requests: open the editor on GitHub (the website's Edit link) to use it. Here, termloom diff lists what a branch changes."
    : "Sign in to review proposals.");
  const asked = dataRequests();
  if (asked) $("#ed-content").append(asked);
}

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

/** The open proposals, with the ones that change the same files. */
async function renderProposals() {
  renderTree();
  if (!B || !B.proposals) return reviewUnavailable();
  const at = lastHash;
  $("#ed-content").replaceChildren(h("div", { class: "ed-review" }, h("h1", {}, "Review room"), h("p", { class: "muted", "aria-busy": "true" }, "Loading the proposals…")));
  let list;
  try { list = await B.proposals(); } catch (e) { if (lastHash === at) renderMessage("Review room", `The proposals couldn't be loaded. ${plainError(e)}`); return; }
  if (lastHash !== at) return;
  const age = (iso) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 864e5));
  $("#ed-content").replaceChildren(h("div", { class: "ed-review" },
    h("h1", {}, "Review room"),
    h("p", { class: "ed-sub" }, "Proposals waiting for a decision. Open one to see what it changes and does, accept or leave out each change, and comment on each term."),
    list.length ? h("ul", { class: "ed-proposals" }, list.map((p) => {
      const same = list.filter((o) => o !== p && o.files.some((f) => p.files.includes(f)));
      return h("li", {},
        h("a", { href: `#review=${p.number}` }, h("strong", {}, p.title)),
        h("small", { class: "muted" }, ` #${p.number} · @${p.author} · ${plural(age(p.created), "day")} old · ${plural(p.files.length, "file")}${p.draft ? " · draft" : ""}`),
        same.length ? h("small", { class: "ed-overlap" }, ` Changes the same files as ${same.map((o) => `#${o.number}`).join(", ")}`) : "");
    })) : h("p", { class: "muted" }, "Nothing is waiting."), dataRequests() || ""));
}

const VIEWED_KEY = "termloom.editor.viewed";

/** A change's text, with a changed text marked by word: struck out what goes, underlined what comes. */
function changeText(c) {
  if (c.op !== "change" || typeof c.from !== "string" || typeof c.to !== "string") return c.text;
  const head = c.text.endsWith(`${c.from} → ${c.to}`) ? c.text.slice(0, c.text.length - `${c.from} → ${c.to}`.length) : null;
  if (head === null) return c.text;
  return [head, h("span", { class: "ed-diff" }, wordDiff(c.from, c.to).map((x) => (x.op === "same" ? x.text
    : h(x.op === "del" ? "del" : "ins", { title: x.op === "del" ? "Taken out" : "Put in" }, x.text))))];
}

/** The vocabulary as it would be with `after` (a proposal's files) on the published version. */
function modelWith(after) {
  const files = Object.fromEntries(snapshotFiles);
  for (const [path, text] of Object.entries(after)) { if (text === null) delete files[path]; else files[path] = text; }
  const V1 = new Vocabulary(V.s, files);
  const O1 = new Ontology(V1);
  if (O1.g) O1.g.forget();
  O1.external = O.external;
  return { V: V1, O: O1 };
}

/** The open proposals beside the one being reviewed (new layout). */
function reviewQueue(list, n) {
  const age = (iso) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 864e5));
  return h("nav", { class: "ed-review-queue", "aria-label": "Proposals" },
    h("p", { class: "ed-review-queue-head" }, h("a", { href: "#review" }, "Review room"), h("span", { class: "muted small" }, ` · ${list.length} open`)),
    h("ul", {}, list.map((o) => h("li", {}, h("a", { href: `#review=${o.number}`, "aria-current": o.number === n ? "page" : null },
      h("span", { class: "ed-review-queue-title" }, o.title),
      h("small", { class: "muted" }, `#${o.number} · @${o.author} · ${plural(age(o.created), "day")}${o.draft ? " · draft" : ""}`))))));
}

/** A rule (a blank node) in words, for the list of changes. */
function ruleWords(triples, node) {
  const g = new Graph();
  for (const t of triples) g.add(t);
  return O.describe(node, (v) => O.name(v), g);
}

async function renderReviewRoom(n) {
  renderTree();
  if (!B || !B.proposal) return reviewUnavailable();
  const at = lastHash;
  $("#ed-content").replaceChildren(h("div", { class: "ed-review" }, h("h1", {}, "Review room"), h("p", { class: "muted", "aria-busy": "true" }, "Loading the proposal…")));
  let p, others;
  try { [p, others] = await Promise.all([B.proposal(n), B.proposals()]); } catch (e) {
    if (lastHash === at) renderMessage("Review room", `Proposal #${n} couldn't be loaded. ${plainError(e)}`);
    return;
  }
  if (lastHash !== at) return;
  const entities = proposalChanges(p.before, p.after, { name: (v) => O.name(v), describe: ruleWords, lang: S.defaultLanguage });
  const same = overlaps(entities, others.filter((o) => o.number !== n));
  const talk = threads(p.comments);
  const leftOut = new Set(), reasons = {};
  const articles = p.articles || [], articlesOut = new Set(), articleReasons = {}; // an article's change: accepted or left out
  const link = (v, text) => (pageHash(v) ? h("a", { href: `#${pageHash(v)}&read` }, text) : text);
  const when = (iso) => (iso ? day(iso) : "");
  const comment = (c) => h("li", {}, h("small", { class: "muted" }, `@${c.author} · ${when(c.created)}`), h("p", { class: "ed-comment" }, c.text));
  const thread = (iri, name) => {
    const list = h("ul", { class: "ed-thread" }, ((iri ? talk.about.get(iri) : talk.general) || []).map(comment));
    const box = h("textarea", { rows: 2, "aria-label": iri ? `Comment on ${name}` : "Comment on the proposal", placeholder: iri ? `A question or remark about ${name}` : "A question or remark about the whole proposal" });
    const send = h("button", { class: "ed-btn", type: "button", onclick: async () => {
      const text = box.value.trim();
      if (!text) return box.focus();
      busy(send, "Sending…");
      try {
        const c = await B.comment(n, iri ? aboutComment(iri, name, text) : text);
        list.append(comment({ ...c, text }));
        box.value = "";
      } catch (e) { failed("The comment couldn't be sent", e); }
      send.disabled = false; send.textContent = "Comment";
    } }, "Comment");
    return h("div", { class: "ed-thread-box" }, list, h("div", { class: "ed-thread-new" }, box, send));
  };
  const counter = h("p", { class: "ed-review-count", role: "status" });
  const finish = h("div", { class: "ed-review-finish" });
  const SIGN = { add: "+", remove: "−", change: "~", move: "→" };
  /** Accept / Leave out, with an optional reason: for one change, or for one article's change. */
  const choice = (label, setOut) => {
    const reason = h("input", { type: "text", class: "ed-reason", placeholder: "Why? (optional)", "aria-label": `Why leave out: ${label}`, hidden: true });
    const keep = h("button", { type: "button", class: "ed-btn small", "aria-pressed": "true" }, "Accept");
    const drop = h("button", { type: "button", class: "ed-btn small", "aria-pressed": "false" }, "Leave out");
    const set = (out) => {
      keep.setAttribute("aria-pressed", String(!out));
      drop.setAttribute("aria-pressed", String(out));
      reason.hidden = !out;
      setOut(out, reason);
      if (out) reason.focus();
      drawFinish();
    };
    keep.onclick = () => set(false);
    drop.onclick = () => set(true);
    return [h("span", { class: "ed-choice", role: "group", "aria-label": label }, keep, drop), reason];
  };
  const articleReview = {
    decide: (x, title) => {
      if (!p.open) return null;
      const [group, reason] = choice(`the article ${title}`, (out, r) => {
        if (out) articlesOut.add(x.path); else articlesOut.delete(x.path);
        r.closest(".ed-review-entity").classList.toggle("left-out", out);
      });
      reason.oninput = () => { articleReasons[x.path] = reason.value; };
      return h("div", { class: "ed-art-choice" }, h("span", { class: "muted small" },
        x.status === "added" ? "Leave out: the new article isn't added. " : x.status === "removed" ? "Leave out: the article stays. " : x.was ? "Leave out: it stays where it was, as it was. " : "Leave out: its text stays as it was. "), group, reason);
    },
    thread: (x, title) => thread(`article:${encodeURIComponent(x.path)}`, `the article ${title}`),
  };
  const changeRow = (e, c) => {
    const reason = h("input", { type: "text", class: "ed-reason", placeholder: "Why? (optional)", "aria-label": `Why leave out: ${c.text}`, hidden: true,
      oninput: () => { reasons[c.id] = reason.value; } });
    const row = h("li", { class: `ed-change ${c.op}` }, h("span", { class: "ed-sign", "aria-hidden": "true" }, SIGN[c.op]), h("span", { class: "ed-change-text" }, fresh ? changeText(c) : c.text),
      c.told ? [" ", h("span", { class: "ed-tag ai", title: "A usage rule: a major change, in any language. The module's steward approves it." }, "changes what AI assistants are told")] : null);
    if (c.fixed) { row.append(h("small", { class: "muted" }, " (goes with the other changes)")); return row; }
    const keep = h("button", { type: "button", class: "ed-btn small", "aria-pressed": "true" }, "Accept");
    const drop = h("button", { type: "button", class: "ed-btn small", "aria-pressed": "false" }, "Leave out");
    const set = (out) => {
      if (out) leftOut.add(c.id); else leftOut.delete(c.id);
      keep.setAttribute("aria-pressed", String(!out));
      drop.setAttribute("aria-pressed", String(out));
      row.classList.toggle("left-out", out);
      reason.hidden = !out;
      if (out) reason.focus();
      drawFinish();
    };
    keep.onclick = () => set(false);
    drop.onclick = () => set(true);
    row.append(h("span", { class: "ed-choice", role: "group", "aria-label": c.text }, keep, drop), reason);
    return row;
  };
  const canPush = canWrite && p.sameRepo && p.open;
  const fresh = isShell(); // the new layout: word marks, In short, Viewed, the preview and the queue beside it
  const all = entities.flatMap((e) => e.changes.filter((c) => !c.fixed));
  const taken = () => leftOut.size + articlesOut.size;
  const note = h("textarea", { rows: 2, "aria-label": "A note with your review", placeholder: "A note with your review (optional)" });
  async function finishWith(event, takeOut) {
    const chosen = all.filter((c) => leftOut.has(c.id));
    const files = takeOut ? { ...leaveOut(p.before, p.after, chosen, { prefixes: S.prefixes || {}, languages: S.languages }),
      ...articlesLeftOut(articles, articlesOut, p.pictures || []) } : {};
    const body = [all.length || !articles.length ? reviewBody(entities, leftOut, reasons, { committed: takeOut }) : "",
      articlesReviewLines(articles, articlesOut, articleReasons, { committed: takeOut }).join("\n"), note.value.trim()].filter(Boolean).join("\n\n");
    for (const b of finish.querySelectorAll("button")) b.disabled = true;
    try {
      await B.review(p, { event, body, files, message: `Leave out ${[chosen.length ? plural(chosen.length, "change") : "", articlesOut.size ? plural(articlesOut.size, "article change") : ""].filter(Boolean).join(" and ")} (review of #${n})` });
      toast(event === "APPROVE" ? "Approved." : event === "REQUEST_CHANGES" ? "Changes asked for." : "Review added.");
      inboxRead = null; // what needs this person changed
      refreshInbox();
      renderReviewRoom(n);
    } catch (e) {
      failed("The review couldn't be added", e);
      if (e instanceof ConflictError) renderReviewRoom(n);
      else for (const b of finish.querySelectorAll("button")) b.disabled = false;
    }
  }
  function drawFinish() {
    const k = taken();
    const total = all.length + articles.length;
    counter.textContent = total ? `${plural(total - k, "change")} accepted${k ? `, ${k} left out` : ""}.` : "";
    const btn = (text, primary, run, hint) => h("button", { class: `ed-btn${primary ? " primary" : ""}`, type: "button", title: hint || null, onclick: run }, text);
    const buttons = [];
    if (!p.open) buttons.push(h("p", { class: "muted" }, p.merged ? "This proposal was accepted." : "This proposal was closed."));
    else if (p.mine) {
      buttons.push(h("p", { class: "muted small" }, "This is your own proposal: someone else approves it."));
      if (k && canPush) buttons.push(btn(`Take ${plural(k, "change")} out`, true, () => finishWith("COMMENT", true)));
      buttons.push(btn("Comment only", !k, () => finishWith("COMMENT", false)));
    } else {
      if (p.missing) buttons.push(h("p", { class: "muted small" }, "You can't approve it here, as part of it isn't shown. ", h("a", { href: p.url, target: "_blank", rel: "noopener" }, "Review it on GitHub"), "."));
      if (!k && !p.missing) buttons.push(btn("Approve", true, () => finishWith("APPROVE", false)));
      if (k && canPush && !p.missing) buttons.push(btn("Take them out and approve the rest", true, () => finishWith("APPROVE", true), "One commit on the proposal leaves these changes out; then you approve it."));
      if (k) buttons.push(btn("Ask for these changes", !canPush || p.missing > 0, () => finishWith("REQUEST_CHANGES", false), "The author is asked to leave them out."));
      buttons.push(btn("Comment only", false, () => finishWith("COMMENT", false)));
    }
    finish.replaceChildren(...buttons);
  }
  const effects = h("div", { class: "ed-effects", hidden: true });
  // Where it stands, in words: what it proposes is published already, or it can't be merged as it is.
  const published = Object.entries(p.after).length > 0 && Object.entries(p.after).every(([path, text]) => (snapshotFiles.get(path) ?? null) === text);
  const standing = !p.open || !fresh ? null
    : published ? h("p", { class: "ed-review-state" }, h("strong", {}, "Already published. "), "What it proposes is in the published vocabulary now, so it can be closed.")
    : p.conflicted ? h("p", { class: "ed-review-state bad" }, h("strong", {}, "Conflicted. "), "Since it was proposed, the same lines changed in the published version. The author brings it up to date (on GitHub: Resolve conflicts) before it can be accepted.")
    : null;
  // What this page can't show, so that nobody approves it unseen.
  const unseen = [
    p.missing ? h("p", { class: "ed-review-state bad", role: "alert" }, h("strong", {}, "Not all of it is shown. "),
      `GitHub gave only part of this proposal's files: ${plural(p.missing, "changed file")} ${p.missing === 1 ? "is" : "are"} missing below.`) : null,
    p.others.length ? h("p", { class: "ed-review-state" }, h("strong", {}, "It also changes files that aren't shown here: "),
      `${p.others.slice(0, 8).join(", ")}${p.others.length > 8 ? ` and ${p.others.length - 8} more` : ""}. `,
      h("a", { href: `${p.url}/files`, target: "_blank", rel: "noopener" }, "See them on GitHub")) : null].filter(Boolean);
  const short = fresh ? proposalSummary(entities) : "";
  // Each entity: Viewed, kept in this browser until its changes change; and its page as it would be.
  const viewed = (() => { try { return JSON.parse(localStorage.getItem(VIEWED_KEY)) || {}; } catch { return {}; } })();
  const viewKey = (e) => `${S.github?.repo || ""}#${n}|${e.subject}`;
  let afterModel = null;
  const previewOf = (e) => {
    if (e.kind === "removed" || !fresh) return "";
    const box = h("div", { class: "ed-page ed-review-preview" });
    return h("details", { class: "ed-review-preview-box", ontoggle: (ev) => {
      if (!ev.target.open || box.childElementCount) return;
      afterModel ||= modelWith(p.after);
      let d = null;
      try { d = afterModel.V.terms.has(e.subject) || afterModel.O.items.has(e.subject) ? entity(afterModel.V, afterModel.O, e.subject) : null; } catch { d = null; }
      if (!d) { box.textContent = "There is no page to show for it."; return; }
      box.innerHTML = pageHtml(d, { ...pageCtx(), history: null, file: d.path, source: "", slots: { connections: "" } });
      box.querySelectorAll("details.expert, .feedback, .fb-panel, .crumbs").forEach((x) => x.remove());
    } }, h("summary", {}, "Preview as accepted"), h("p", { class: "muted small" }, "Its page with every change of this proposal accepted."), box);
  };
  const viewedBox = (e, section) => {
    if (!fresh) return [];
    const key = changesKey(e);
    const was = viewed[viewKey(e)];
    const box = h("input", { type: "checkbox", checked: was === key });
    const mark = was && was !== key ? h("span", { class: "badge changed" }, "Changed since you viewed it") : null;
    section.classList.toggle("viewed", was === key);
    box.addEventListener("change", () => {
      const all = (() => { try { return JSON.parse(localStorage.getItem(VIEWED_KEY)) || {}; } catch { return {}; } })();
      if (box.checked) all[viewKey(e)] = key; else delete all[viewKey(e)];
      try { localStorage.setItem(VIEWED_KEY, JSON.stringify(all)); } catch { /* private mode */ }
      section.classList.toggle("viewed", box.checked);
      mark?.remove();
      drawViewed();
    });
    return [mark, h("label", { class: "ed-viewed" }, box, " Viewed")];
  };
  const viewedCount = h("span", { class: "muted small" });
  const drawViewed = () => {
    const k = document.querySelectorAll(".ed-review-entity.viewed").length;
    viewedCount.textContent = entities.length > 1 ? ` · ${k} of ${entities.length} viewed` : "";
  };
  const entitySection = (e) => {
    const section = h("section", { class: `ed-review-entity ${e.kind}` });
    section.append(
      h("h3", {}, link(e.subject, e.name), h("span", { class: `badge ${e.kind}` }, e.kind), h("small", { class: "muted" }, ` ${e.paths.join(", ")}`), ...viewedBox(e, section)),
      same.has(e.subject) ? h("p", { class: "ed-overlap" }, "Also changed in ", ...same.get(e.subject).flatMap((o, i) => [i ? ", " : "", h("a", { href: `#review=${o.number}` }, `#${o.number} ${o.title}`)]),
        ": whichever is accepted second may need to be brought up to date.") : "",
      h("ul", { class: "ed-rv-changes" }, e.changes.map((c) => changeRow(e, c))),
      previewOf(e),
      thread(e.subject, e.name));
    return section;
  };
  const reviewed = p.reviews.filter((r) => r.state !== "COMMENTED" || r.body);
  const STATE = { APPROVED: "approved", CHANGES_REQUESTED: "asked for changes", COMMENTED: "commented", DISMISSED: "review dismissed" };
  const detail = h("div", { class: "ed-review" },
    h("p", { class: "ed-crumbs" }, h("a", { href: "#review" }, "Review room")),
    h("h1", {}, p.title),
    h("p", { class: "ed-sub" }, `#${p.number} by @${p.author}, opened ${when(p.created)}. `, h("a", { href: p.url, target: "_blank", rel: "noopener" }, "Open on GitHub")),
    standing || "",
    ...unseen,
    short ? h("p", { class: "ed-review-short" }, h("strong", {}, "In short: "), short.replace(/^It /, "it "),
      h("span", { class: "muted small" }, " Said from the changes below.")) : "",
    p.body ? h("details", { class: "ed-review-body" }, h("summary", {}, "The proposal's description"), h("p", { class: "ed-comment" }, p.body)) : "",
    reviewed.length ? h("ul", { class: "ed-reviews" }, reviewed.map((r) => h("li", {}, h("strong", {}, `@${r.author}`), ` ${STATE[r.state] || r.state.toLowerCase()}`, r.created ? h("small", { class: "muted" }, ` · ${when(r.created)}`) : ""))) : "",
    effects,
    h("h2", {}, entities.length ? `What it changes (${plural(entities.length, "entity")})`.replace("entitys", "entities") : "What it changes", viewedCount),
    entities.length ? "" : h("p", { class: "muted" }, (p.articles || []).length ? "It changes no terms, classes or properties: only articles." : "It changes no vocabulary or ontology files."),
    ...entities.map(entitySection),
    ...(articleChanges(articles, articleReview) || []),
    h("h2", {}, "Conversation"), thread("", ""),
    h("h2", {}, "Your decision"), counter, note, finish);
  // The new layout: the queue beside the proposal (list and detail), so the next one is a click away.
  $("#ed-content").replaceChildren(isShell() ? h("div", { class: "ed-review-split" }, reviewQueue(others, n), detail) : detail);
  drawViewed();
  drawFinish();
  // What it does: the test cards whose outcome changes, and the consequences (as on the pull request).
  setTimeout(() => {
    if (lastHash !== at || !entities.length) return;
    const project = Object.fromEntries(snapshotFiles);
    let found;
    try {
      found = proposalEffects({ before: { ...project, ...p.before }, after: { ...project, ...p.after },
        testsBefore: testCards, testsAfter: testCards, subjects: entities.map((e) => e.subject) });
    } catch { return; }
    const items = [
      ...found.tests.map((t) => ({ sign: t.outcome === "holds" ? "+" : "!", text: `Test: ${t.text} ${t.before ? `(${t.before} → ${t.outcome})` : `(${t.outcome})`}` })),
      ...found.effects];
    if (!items.length) return;
    effects.hidden = false;
    effects.replaceChildren(h("h2", {}, "What it does"),
      h("ul", { class: "ed-effects-list" }, items.slice(0, 20).map((c) => h("li", { class: `ed-effect ${{ "+": "plus", "-": "minus", "!": "bad", "·": "also" }[c.sign] || ""}` },
        h("span", { class: "ed-effect-mark", "aria-hidden": "true" }, c.sign), c.text))),
      items.length > 20 ? h("p", { class: "muted small" }, `And ${items.length - 20} more.`) : "");
  }, 0);
}

/** On a module's page: the patterns to make many similar terms or classes with. */
function patternSection(id) {
  const list = [...patterns.values()].filter((x) => x.pattern && (x.pattern.creates === "term" || hasOntology(id)));
  if (!list.length || !canWrite) return "";
  return h("section", { class: "ed-section" }, h("h2", {}, "Many similar ones at once"),
    h("p", { class: "muted small" }, "Fill in a row per term or class, or paste the rows from a spreadsheet; each is checked before anything is made."),
    h("ul", {}, list.map(({ pattern: pt }) => h("li", {}, h("a", { href: `#pattern=${encodeURIComponent(pt.id)}&in=${id}` }, pt.title),
      pt.description ? h("small", { class: "muted" }, ` · ${pt.description}`) : ""))));
}

// -- pattern forms: many similar terms or classes at once ----------------------------------------------

/** A pattern's form: a row per term or class to make, a column per field; rows can be pasted from a
 * spreadsheet. Every row is checked as you type, as the New form checks it. */
function renderPattern(id, moduleId) {
  renderTree();
  const found = [...patterns.values()].find((x) => x.pattern && x.pattern.id === id);
  if (!id || !found) {
    const list = [...patterns.values()].filter((x) => x.pattern);
    return $("#ed-content").replaceChildren(h("div", { class: "ed-pattern" }, h("h1", {}, "New from a pattern"),
      list.length ? h("ul", {}, list.map(({ pattern: pt }) => h("li", {}, h("a", { href: `#pattern=${encodeURIComponent(pt.id)}&in=${module}` }, pt.title), pt.description ? h("small", { class: "muted" }, ` · ${pt.description}`) : "")))
        : h("p", { class: "muted" }, "The project has no patterns. An engineer adds them as files in patterns/; see Create many terms from a pattern.")));
  }
  const { pattern, problems: broken } = found;
  if (broken.length) return renderMessage(pattern.title, `The pattern can't be used: ${broken.join(" ")} (${pattern.path})`);
  const what = pattern.creates === "class" ? "class" : "term";
  const mods = S.modules.filter((m) => what === "term" || hasOntology(m.id));
  let mod = [moduleId, pattern.module, module].find((m) => mods.some((x) => x.id === m)) || (mods[0] && mods[0].id) || "";
  setModule(mod);
  const rows = [];
  const body = h("tbody", {});
  const results = h("ol", { class: "ed-pattern-results", "aria-live": "polite" });
  const create = h("button", { class: "ed-btn primary", type: "button", disabled: true }, "Create");
  const status = h("p", { class: "ed-review-count", role: "status" });
  // Names to pick from, for the fields that name a term, class, individual or property.
  const choices = {};
  for (const f of pattern.fields) {
    if (f.kind === "text" || choices[f.kind]) continue;
    const names = f.kind === "term" ? [...V.terms.values()].map((t) => V.label(t.iri))
      : [...O.items.values()].filter((i) => (f.kind === "property" ? !["class", "individual"].includes(i.kind) : i.kind === f.kind)).map((i) => O.name(i.iri));
    choices[f.kind] = h("datalist", { id: `ed-pattern-${f.kind}` }, [...new Set(names)].sort().map((n) => h("option", { value: n })));
  }
  let plan = { items: [], changes: [] };
  const memo = new Map(); // rows already checked: typing in one row checks only that row again
  const filled = () => rows.map((r) => Object.fromEntries(pattern.fields.map((f) => [f.id, r.inputs[f.id].value]))).map((v, k) => [k, v])
    .filter(([, v]) => Object.values(v).some((x) => x.trim()));
  const update = () => {
    const used = filled();
    plan = fillPattern(V, O, pattern, used.map(([, v]) => v), { module: mod, memo });
    const bad = plan.items.filter((i) => i.problems.length);
    results.replaceChildren(...plan.items.map((i, k) => h("li", { class: i.problems.length ? "bad" : "ok", value: used[k][0] + 1 },
      h("strong", {}, i.label || "(no name yet)"), i.id ? h("small", { class: "muted" }, ` ${i.id}`) : "",
      i.problems.length ? h("ul", {}, i.problems.map((x) => h("li", {}, x))) : i.notes.length ? h("small", { class: "muted" }, ` · ${i.notes[0]}`) : "")));
    for (const [k, r] of rows.entries()) {
      const at = used.findIndex(([n]) => n === k);
      r.tr.classList.toggle("bad", at >= 0 && plan.items[at].problems.length > 0);
    }
    const n = plan.changes.length;
    create.disabled = !canWrite || !n || bad.length > 0;
    create.textContent = `Create ${plural(n, what).replace("classs", "classes")}`;
    status.textContent = !used.length ? "Fill in a row for each one to make." : bad.length ? `${plural(bad.length, "row")} to fix; nothing is created until every row is right.` : `${plural(n, what).replace("classs", "classes")} ready.`;
  };
  const addRow = (values = {}) => {
    const inputs = {};
    const tr = h("tr", {}, h("th", { scope: "row", class: "muted" }, String(rows.length + 1)), pattern.fields.map((f) => {
      const input = h("input", { type: "text", value: values[f.id] || "", "aria-label": `${f.title}, row ${rows.length + 1}`, list: f.kind === "text" ? null : `ed-pattern-${f.kind}`,
        placeholder: f.optional ? "(optional)" : "", oninput: update, onpaste: (e) => paste(e, rows.length, f.id) });
      inputs[f.id] = input;
      return h("td", {}, input);
    }));
    const r = { tr, inputs };
    tr.querySelectorAll("input").forEach((input, c) => { input.onpaste = (e) => paste(e, rows.indexOf(r), pattern.fields[c].id); });
    rows.push(r);
    body.append(tr);
    return r;
  };
  // Rows copied from a spreadsheet: tab-separated, one per line, from the cell pasted into.
  function paste(e, at, fieldId) {
    const text = e.clipboardData.getData("text/plain");
    if (!/[\t\n]/.test(text.trim())) return;
    e.preventDefault();
    const start = pattern.fields.findIndex((f) => f.id === fieldId);
    text.replace(/\r/g, "").split("\n").filter((l, k, all) => l || k < all.length - 1).forEach((line, k) => {
      const r = rows[at + k] || addRow();
      line.split("\t").forEach((cell, c) => { const f = pattern.fields[start + c]; if (f) r.inputs[f.id].value = cell.trim(); });
    });
    update();
  }
  for (let k = 0; k < 3; k++) addRow();
  create.onclick = async () => {
    if (create.disabled) return;
    busy(create, "Creating…");
    const n = plan.changes.length;
    try {
      await B.commit(plan.changes, `Add ${plural(n, what).replace("classs", "classes")} from the pattern "${pattern.title}"`);
      for (const c of plan.changes) V.setFile(c.path, c.text);
      await refreshChanges();
      reportChecks(plan.changes.map((c) => c.path));
      toast(`Created ${plural(n, what).replace("classs", "classes")}.`);
      go(what === "class" ? `onto=${mod}` : `module=${mod}`);
    } catch (e) { failed("Nothing was created", e); update(); }
  };
  const moduleSel = h("select", { onchange: () => { mod = moduleSel.value; setModule(mod); update(); } }, mods.map((m) => h("option", { value: m.id, selected: m.id === mod }, m.title)));
  $("#ed-content").replaceChildren(h("div", { class: "ed-pattern" },
    h("p", { class: "ed-crumbs" }, h("a", { href: "#pattern" }, "Patterns")),
    h("h1", {}, pattern.title),
    pattern.description ? h("p", { class: "ed-sub" }, pattern.description) : "",
    h("p", { class: "muted small" }, `Each row makes one ${what}: `, h("em", {}, Object.values(pattern.name)[0]),
      `. Type the rows, or copy them from a spreadsheet and paste them into the first cell.`),
    h("label", { class: "ed-inline" }, "Module ", moduleSel),
    ...Object.values(choices),
    h("table", { class: "ed-pattern-table" }, h("thead", {}, h("tr", {}, h("th", {}, ""), pattern.fields.map((f) => h("th", { scope: "col" }, f.title,
      f.hint ? h("small", { class: "muted" }, h("br"), f.hint) : "")))), body),
    h("p", {}, h("button", { class: "ed-btn", type: "button", onclick: () => { addRow().inputs[pattern.fields[0].id].focus(); update(); } }, "Add a row")),
    h("h2", {}, `The ${what === "class" ? "classes" : "terms"}`), status, results,
    h("p", {}, create, canWrite ? "" : h("small", { class: "muted" }, " Sign in with write access to create them."))));
  update();
  rows[0].inputs[pattern.fields[0].id].focus();
}

function drawSavedViews(box, rows) {
  const list = [...views].map(([path, text]) => [path, readView(text)]).filter(([, v]) => v)
    .sort((a, b) => a[1].title.localeCompare(b[1].title));
  if (!list.length) return box.replaceChildren();
  box.replaceChildren(h("h2", {}, "Saved views"), h("ul", { class: "ed-views" }, list.map(([path, v]) => {
    const kind = viewKind(v);
    const n = kind === "table" ? filterRows(rows, v.filters, queryOrder(V, O, v.query)).length : kind === "map" ? "map" : "picture";
    return h("li", {}, h("a", { href: `#view=${encodeURIComponent(path)}` }, v.title), h("small", { class: "muted" }, ` · ${n}`),
      v.description ? h("small", { class: "muted" }, ` · ${v.description}`) : null);
  })));
}

const KIND_WORDS = { term: "term", class: "class", object: "relationship", datatype: "value", annotation: "annotation", property: "property", individual: "individual" };

/** The Facet table: every term, class, property and individual, filtered by facets and text. `state`:
 * {title, filters, query, sort, view (the saved view's path)}. */
function renderFacets(state) {
  renderTree();
  const at = lastHash;
  const st = { title: state.title || "", filters: state.filters || {}, query: state.query || "", sort: state.sort || "name", view: state.view || "" };
  let issues = checksRun && checksRun.version === V.version && checksRun.done !== undefined ? checksRun.done : null;
  const valueName = (facet, v) => (facet === "module" ? moduleTitle(v) : facet === "rule" ? v : (VALUE_NAMES[facet] || {})[v] || v);
  const head = h("h1", {}, st.title || "Find and filter");
  const sub = h("p", { class: "ed-sub" });
  const query = h("input", { class: "ed-input", type: "search", value: st.query, placeholder: "Narrow down: a name, other name, identifier or words of a definition", "aria-label": "Narrow down by text" });
  const sort = h("select", { class: "ed-input ed-sort", "aria-label": "Sort by" },
    [["name", "Sort by name"], ["kind", "by kind"], ["module", "by module"], ["status", "by status"], ["severity", "by problems"]]
      .map(([k, t]) => h("option", { value: k, selected: k === st.sort }, t)));
  const side = h("aside", { class: "ed-facets", "aria-label": "Filters" });
  const body = h("div", { class: "ed-ftable-body", tabindex: "-1" });
  const list = new VirtualList(body, { rowHeight: 34, draw: drawFacetRow });
  const actions = h("div", { class: "ed-ftable-actions" });
  $("#ed-content").replaceChildren(h("div", { class: "ed-ftable" }, head, sub,
    h("div", { class: "ed-ftable-tools" }, query, sort), actions,
    h("div", { class: "ed-ftable-main" }, side, h("div", { class: "ed-ftable-grid", role: "table", "aria-label": "Results" },
      h("div", { class: "ed-frow ed-fhead", role: "row" }, ["Name", "Kind", "Module", "Status", "Problems", "Definition"].map((c) => h("span", { role: "columnheader" }, c))),
      body))));

  function drawFacetRow(r) {
    const onto = r.kind !== "term";
    const href = onto ? itemHref(r.key) : `#term=${encodeURIComponent(V.terms.get(r.key)?.id || "")}`;
    const worst = r.problems.find((p) => p.severity === r.severity);
    return h("div", { class: "ed-frow", role: "row" },
      h("span", { role: "cell" }, h("a", { href }, r.name), r.changed ? h("span", { class: "ed-dot", title: "Changed" }, "●") : null, r.feedback ? h("span", { class: "ed-badge", title: `${r.feedback} open feedback` }, String(r.feedback)) : null),
      h("span", { role: "cell", class: "muted" }, KIND_WORDS[r.kind] || r.kind),
      h("span", { role: "cell", class: "muted" }, moduleTitle(r.module)),
      h("span", { role: "cell", class: r.status === "draft" ? "muted" : null }, r.status),
      h("span", { role: "cell", title: r.problems.map((p) => p.message).join("\n") || null },
        r.problems.length ? h("span", { class: `ed-sev ${r.severity}` }, `${r.problems.length} ${r.problems.length === 1 ? VALUE_NAMES.severity[r.severity].replace(/s$/, "") : VALUE_NAMES.severity[r.severity]}`) : "",
        worst ? h("small", { class: "muted" }, ` ${worst.rule}`) : null),
      h("span", { role: "cell", class: "ed-fdef", title: r.definition || null }, r.definition === null ? "" : r.definition || h("em", { class: "muted" }, "none")));
  }

  function save(replace) {
    history.replaceState(null, "", "#" + facetHash({ ...st, view: st.view || undefined }));
    lastHash = location.hash.slice(1);
    if (replace !== false) draw();
  }

  function toggle(facet, value, on) {
    const now = new Set(st.filters[facet] || []);
    on ? now.add(value) : now.delete(value);
    if (now.size) st.filters[facet] = [...now]; else delete st.filters[facet];
    save();
  }

  function draw() {
    const rows = currentRows(issues);
    const order = queryOrder(V, O, st.query);
    const shown = filterRows(rows, st.filters, order, st.sort);
    const counts = facetCounts(rows, st.filters, order);
    const active = Object.values(st.filters).reduce((n, v) => n + v.length, 0);
    sub.replaceChildren(`${shown.length} of ${rows.length}`, issues === null ? " · checking for problems…" : "",
      ...(active || st.query ? [" · ", h("button", { class: "ed-btn link", type: "button", onclick: () => { st.filters = {}; st.query = ""; query.value = ""; save(); } }, "Clear the filters")] : []));
    side.replaceChildren(...FACETS.map((f) => {
      const m = counts[f.key];
      const chosen = new Set(st.filters[f.key] || []);
      const vals = [...new Set([...(f.values || []).filter((v) => m.has(v)), ...[...m.keys()].sort((a, b) => m.get(b) - m.get(a)), ...chosen])];
      if (!vals.length || (vals.length === 1 && !chosen.size && f.key !== "kind")) return null;
      const box = h("fieldset", { class: "ed-facet" }, h("legend", {}, f.title));
      const many = vals.length > 8 && !chosen.size;
      vals.forEach((v, i) => box.append(h("label", { class: many && i >= 6 ? "more" : null },
        h("input", { type: "checkbox", checked: chosen.has(v), onchange: (e) => toggle(f.key, v, e.target.checked) }),
        h("span", { title: f.key === "rule" && rulesInfo && rulesInfo[v] ? rulesInfo[v].what : null }, valueName(f.key, v)),
        h("small", { class: "muted" }, String(m.get(v) || 0)))));
      if (many) box.append(h("button", { class: "ed-btn link", type: "button", onclick: (e) => { box.classList.add("all"); e.target.remove(); } }, `All ${vals.length}…`));
      return box;
    }).filter(Boolean));
    list.show(shown);
    if (!shown.length) body.querySelector(".ed-vlist").replaceChildren(h("p", { class: "muted", style: "padding: 12px" }, "Nothing matches these filters."));
    const terms = shown.filter((r) => r.kind === "term" && V.terms.has(r.key)).map((r) => r.key);
    actions.replaceChildren(...[
      h("button", { class: "ed-btn", type: "button", onclick: copyLink }, "Copy link"),
      canWrite && B && terms.length ? h("button", { class: "ed-btn", type: "button", onclick: () => askAddToGroup(terms) },
        `Add ${terms.length === 1 ? "this term" : `these ${terms.length} terms`} to a group…`) : null,
      canWrite && B ? h("button", { class: "ed-btn", type: "button", onclick: () => saveView(false) }, st.view ? "Save as a new view…" : "Save as a view…") : null,
      canWrite && B && st.view ? h("button", { class: "ed-btn primary", type: "button", onclick: () => saveView(true) }, "Update this view") : null].filter(Boolean));
  }

  async function copyLink() {
    const url = location.href.split("#")[0] + "#" + facetHash({ ...st, view: undefined });
    try { await navigator.clipboard.writeText(url); toast("Link copied."); } catch { toast(url); }
  }

  function saveView(update) {
    saveViewDialog({ filters: st.filters, query: st.query }, {
      path: update ? st.view : null, title: st.title || "",
      what: "these filters", placeholder: "e.g. Shipping terms without a definition",
      after: (path, title) => { st.title = title; st.view = path; head.textContent = title; save(); },
    });
  }

  let typing = null;
  query.addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(() => { st.query = query.value; save(); }, 120); });
  sort.addEventListener("change", () => { st.sort = sort.value; save(); });
  draw();
  if (issues === null) Promise.all([projectChecks(), loadRules()]).then(([result]) => {
    const found = result ? result.issues : null;
    if (checksRun) checksRun.done = found;
    if (lastHash.split("&")[0] !== at.split("&")[0] || !body.isConnected) return;
    issues = found === null ? [] : found;
    draw();
  });
  else loadRules();
}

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

async function openTerm(iriValue) {
  remember(iriValue);
  const t = V.terms.get(iriValue);
  renderTree();
  $("#ed-content").replaceChildren(h("p", { class: "muted" }, `Loading ${V.label(iriValue)}…`));
  let file;
  try {
    const live = B ? await B.read(t.path) : null;
    const text = live ? live.text : V.files.get(t.path).text;
    if (live && live.text !== V.files.get(t.path)?.text) { V.setFile(t.path, live.text); renderTree(); }
    const parsed = V.files.get(t.path);
    file = { path: t.path, sha: live ? live.sha : null, text, prefixes: parsed.prefixes, triples: parsed.triples, error: parsed.error };
  } catch (e) {
    return renderMessage("Could not load the term", plainError(e));
  }
  const form = V.toForm(iriValue, file.triples, t.module);
  editor = { form, original: clone(form), file, id: t.id, dirty: false, readOnly: !canWrite || !!file.error };
  renderForm();
  if (file.error) notice(`This term's file can't be changed here: ${file.error}`, true);
}

function openNew(moduleId, broader, start = {}) {
  const form = V.newForm(moduleId, broader);
  if (start.name) form.labels[S.defaultLanguage] = start.name; // from a request from data, say
  if (start.definition) form.definitions[S.defaultLanguage] = start.definition;
  editor = { form, original: null, file: { path: "", sha: null, text: "", prefixes: {}, triples: [] }, id: start.name ? slugify(start.name) : "", idTouched: false, dirty: !!start.name, readOnly: !canWrite };
  renderForm();
}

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

/** "Add a term": a short panel beside the page with the four fields most new terms need (name, definition,
 * broader, other names), the "In short" read-back and the near-duplicate guard. Add term saves it as it
 * is; Add, then add details saves it and opens it. From a Broader or Related picker (onAdded) the new
 * term is linked there, without leaving the form. */
function quickAdd({ module: moduleId, name = "", broader = [], onAdded = null } = {}) {
  if (!mayChange()) return;
  const lang = S.defaultLanguage;
  const form = V.newForm(moduleId, broader);
  form.labels[lang] = name;
  let attempted = false;
  const panel = document.getElementById("ed-panel") || document.body.appendChild(h("dialog", { id: "ed-panel", class: "ed-panel", "aria-labelledby": "ed-panel-title" }));
  const idOf = () => slugify(form.labels[lang] || "");
  const nameIn = h("input", { class: "ed-input", name: "name", value: name, autocomplete: "off", oninput: (e) => { form.labels[lang] = e.target.value; update(); } });
  const defIn = h("textarea", { class: "ed-input", name: "definition", rows: 3, oninput: (e) => { form.definitions[lang] = e.target.value; update(); } });
  const otherIn = chipList(form.synonyms[lang] ||= [], { label: "Other names", onchange: () => update() }); // the panel's own, not the form behind it
  const readBack = h("div", { class: "entity ed-live", "aria-live": "polite", "aria-label": "In short" });
  const notes = h("ul", { class: "ed-problems", "aria-live": "polite" });
  const field = (label, hint, control) => h("label", { class: "ed-field" }, h("span", {}, label), hint ? h("span", { class: "ed-hint" }, hint) : null, control);
  const add = h("button", { class: "ed-btn primary", type: "submit" }, "Add term");
  const addOpen = h("button", { class: "ed-btn", type: "button", onclick: () => submit(true) }, "Add, then add details");
  function update() {
    const id = idOf();
    const iriValue = S.baseIri + (id || "new");
    const path = V.pathFor(moduleId, id || "new");
    const before = V.files.has(path) ? V.files.get(path).text : null;
    let html = "";
    const clash = V.check(form, id).some((p) => p.field === "id" && p.level === "error"); // the preview would replace that term
    if (form.labels[lang].trim() && !clash) {
      try {
        V.setFile(path, V.write(V.applyForm([], { ...form, iri: iriValue }), {}));
        const d = entity(V, O, iriValue);
        html = d ? summaryHtml(d, pageCtx(), { all: true }) : "";
      } catch { html = ""; } finally { V.setFile(path, before); }
    }
    readBack.innerHTML = html;
    readBack.hidden = !html;
    const problems = V.check(form, id).filter((p) => p.level === "error" && (attempted || p.field !== "label" || form.labels[lang].trim()));
    const names = [...Object.values(form.labels), ...Object.values(form.synonyms).flat()].filter(Boolean);
    const found = names.length ? similarNames(V, O, names, { kind: "term", module: moduleId }) : [];
    notes.replaceChildren(...problems.map((p) => h("li", { class: "error" }, p.message)),
      found.length ? h("li", { class: "warning" }, "Is it one of these? There is already: ",
        ...found.flatMap((x, k) => [k ? "; " : "", h("a", { href: `#${pageHash(x.iri)}&read`, target: "_blank" }, x.name), ` (${x.why})`]), ".") : "");
    return problems;
  }
  async function submit(openFull) {
    attempted = true;
    if (update().length) { nameIn.focus(); return; }
    if (!B || !canWrite) { notes.replaceChildren(h("li", { class: "error" }, B ? "You can't change this vocabulary." : "Sign in to add terms.")); return; }
    const id = idOf();
    const iriValue = S.baseIri + id;
    const path = V.pathFor(moduleId, id);
    const label = form.labels[lang].trim();
    busy(add, "Adding…");
    addOpen.disabled = true;
    try {
      if (B.kind === "local" && await B.read(path)) throw new ConflictError(`A file ${path} already exists.`);
      const text = V.write(V.applyForm([], { ...form, iri: iriValue }), {});
      await B.commit([{ path, text, sha: null }], `Add term "${label}"`);
      V.setFile(path, text);
      savedAt.set(iriValue, new Date());
      panel.close();
      await refreshChanges();
      toast(`Added "${label}".`);
      if (openFull) { justAdded = iriValue; go(`term=${encodeURIComponent(id)}&edit`); }
      else if (onAdded) onAdded(iriValue);
      else renderTree();
    } catch (e) {
      add.disabled = false; add.textContent = "Add term"; addOpen.disabled = false;
      notes.replaceChildren(h("li", { class: "error" }, plainError(e)));
    }
  }
  const broaderBox = picker(form, "broader", { onchange: update, self: "" }); // not the term open behind the panel
  panel.replaceChildren(h("form", { method: "dialog", onsubmit: (e) => { e.preventDefault(); submit(false); } },
    h("h2", { id: "ed-panel-title" }, `Add a term to ${moduleTitle(moduleId)}`),
    field("Name", "The preferred name, as people in the domain say it.", nameIn),
    field("Definition", "One or two sentences: what kind of thing it is, and what makes it different.", defIn),
    atStage(moduleId, "taxonomy") || broader.length ? h("div", { class: "ed-field" }, h("span", {}, "Broader term"),
      h("span", { class: "ed-hint" }, "The more general term it is a kind or part of. Leave empty for a top term."), broaderBox) : null,
    field("Other names", "Synonyms or abbreviations. Press Enter after each.", otherIn),
    readBack, notes,
    h("div", { class: "ed-actions" }, add, addOpen, h("button", { class: "ed-btn link", type: "button", onclick: () => panel.close() }, "Cancel"))));
  update();
  panel.showModal();
  nameIn.focus();
  if (name) nameIn.setSelectionRange(name.length, name.length);
}

/** A form value as JSON, without empty texts and lists: an emptied field is no change. */
const sameJson = (x) => JSON.stringify(x, (k, v) => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return v;
  return Object.fromEntries(Object.entries(v).filter(([, y]) => y !== "" && !(Array.isArray(y) && !y.length)));
});

function markDirty() {
  if (!editor) return;
  editor.dirty = editor.original ? sameJson(editor.form) !== sameJson(editor.original) : true;
  updateFormState();
}


function renderForm() {
  const { form } = editor;
  renderInspector(form.isNew ? null : form.iri, editor.file.path);
  const lang = S.defaultLanguage;
  const ro = editor.readOnly;
  const name = form.labels[lang] || "";
  // The project's other languages, and any other the term has texts in (or texts without a language): shown, so
  // nothing in the file is out of sight.
  const termLangs = new Set(["labels", "definitions", "scopeNotes", "synonyms", "searchNames", "usage", "examples", "history", "notes", "editorial"]
    .flatMap((k) => [...Object.keys(form[k] || {}), ...(k in TEXT_FIELDS ? Object.keys(form.extra?.[k] || {}) : [])]));
  const others = [...S.languages.filter((l) => l !== lang), ...[...termLangs].filter((l) => !S.languages.includes(l)).sort()];
  const moduleTitle = (S.modules.find((m) => m.id === form.module) || {}).title || form.module;

  const text = (field, l, opts = {}) => {
    const props = { class: "ed-input", value: form[field][l] || "", disabled: ro, name: `${field}-${l}`,
      oninput: (e) => { form[field][l] = e.target.value; if (field === "labels" && l === lang && form.isNew && !editor.idTouched) { editor.id = slugify(e.target.value); idInput.value = editor.id; } markDirty(); } };
    return opts.long ? h("textarea", { ...props, rows: opts.rows || 3 }, form[field][l] || "") : h("input", props);
  };
  const field = (label, hint, control, key) => h("label", { class: "ed-field", dataset: key ? { field: key } : {} }, h("span", {}, label), hint ? h("span", { class: "ed-hint" }, hint) : null, control);
  const extras = (key, l) => extraTexts(form, key, l, ro);
  // The rules for terms (termrules.js, from the shapes): "required" beside a field's name, one box or a list.
  const rules = V.rules;
  const need = (key) => (rules[key] && rules[key].min ? h("span", { class: "ed-required" }, "required") : null);

  const idInput = h("input", { class: "ed-input", value: editor.id, disabled: ro || !form.isNew, name: "id",
    oninput: (e) => { editor.id = e.target.value.trim(); editor.idTouched = true; markDirty(); } });

  const linkRows = h("div", {});
  const drawLinks = () => {
    linkRows.replaceChildren(...form.links.map((lk, i) => h("div", { class: "ed-link-row" },
      h("select", { disabled: ro, onchange: (e) => { lk.kind = e.target.value; markDirty(); } },
        Object.entries(LINK_KINDS).map(([k, v]) => h("option", { value: k, selected: k === lk.kind }, v))),
      h("input", { class: "ed-input", type: "url", value: lk.url, placeholder: "https://…", disabled: ro, oninput: (e) => { lk.url = e.target.value; markDirty(); } }),
      ro ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": "Remove link", onclick: () => { form.links.splice(i, 1); drawLinks(); markDirty(); } }, "Remove"))));
  };
  drawLinks();

  // Codes: what data stores for the term, each in a code system (codes.js).
  const codeRows = h("div", {});
  const NEW_SYSTEM = "\u0000new";
  const drawCodes = () => {
    const systems = V.codeSystems();
    codeRows.replaceChildren(...form.codes.map((c, i) => {
      const isNew = c.newName !== undefined;
      const known = !c.system || systems.some((x) => x.iri === c.system);
      const select = h("select", { disabled: ro, "aria-label": "Code system", onchange: (e) => {
        if (e.target.value === NEW_SYSTEM) c.newName = "";
        else { delete c.newName; c.system = e.target.value; }
        drawCodes(); markDirty();
        if (e.target.value === NEW_SYSTEM) codeRows.querySelectorAll("input[name=new-system]")[i]?.focus();
      } },
        systems.map((x) => h("option", { value: x.iri, selected: !isNew && x.iri === c.system }, V.systemName(x.iri))),
        known ? null : h("option", { value: c.system, selected: !isNew }, V.systemName(c.system)),
        h("option", { value: "", selected: !isNew && !c.system }, "No code system"),
        ro ? null : h("option", { value: NEW_SYSTEM, selected: isNew }, "New code system…"));
      return h("div", { class: "ed-code-row" },
        h("input", { class: "ed-input", value: c.code, disabled: ro, name: "code", "aria-label": "Code", placeholder: "ROAD",
          oninput: (e) => { c.code = e.target.value; markDirty(); } }),
        select,
        isNew ? h("input", { class: "ed-input", value: c.newName, name: "new-system", "aria-label": "Name of the new code system", placeholder: "Name, such as Transport codes",
          oninput: (e) => { c.newName = e.target.value; markDirty(); } }) : h("span", {}),
        ro ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": "Remove code", onclick: () => { form.codes.splice(i, 1); drawCodes(); markDirty(); } }, "Remove"));
    }));
  };
  drawCodes();
  const addCode = () => {
    form.codes.push({ code: "", system: V.likelySystem(form.broader, form.iri) });
    drawCodes(); markDirty();
    const inputs = codeRows.querySelectorAll("input[name=code]");
    inputs[inputs.length - 1]?.focus();
  };

  const statusHelp = { draft: "Still being worked on.", approved: "Agreed and ready to use.", deprecated: "No longer to be used.", withdrawn: "Taken back; it was never right." };
  const replaced = h("div", { hidden: form.status !== "deprecated" },
    field("Replaced by", "The term to use instead; for a term split in two, each of them.", picker(form, "replacedBy", { ro, max: V.rules.replacedBy.max }), "replacedBy"));

  const source = h("pre", { class: "ed-source" });
  // What the form has no field for, as the page lists it under "Other facts": kept as the file has it.
  const known = !form.isNew && V.terms.has(form.iri) ? entity(V, O, form.iri) : null;
  let more = null;
  const facts = known ? known.more.reduce((s, m) => s + m.values.length, 0) : 0;
  if (facts) {
    more = h("div", { class: "ed-other-facts" });
    more.innerHTML = moreHtml(known, pageCtx(), { bare: true });
    more.append(h("p", { class: "ed-hint" }, "The form has no field for these: they stay as they are when you save. To change one, edit the file."));
  }
  const sourceBox = h("details", { class: "ed-section", ontoggle: updateFormState },
    h("summary", {}, h("strong", {}, "Technical details"), more ? h("span", { class: "ed-fold-sum" }, ` ${facts} other fact${facts === 1 ? "" : "s"}`) : null),
    h("div", { class: "ed-grid2", style: "margin-top:12px" },
      field("Identifier", form.isNew ? "Part of the term's web address; can't be changed later." : "Part of the term's web address.", idInput, "id"),
      field("File", "", h("input", { class: "ed-input", value: editor.file.path || "(new file)", disabled: true }))),
    more,
    h("span", { class: "ed-hint", style: "margin-top:10px" }, "The file as it will be saved (Turtle):"), source);
  editor.source = source;
  editor.sourceBox = sourceBox;

  const problems = h("ul", { class: "ed-problems", "aria-live": "polite" });
  editor.problemsEl = problems;
  const saveBtn = h("button", { class: "ed-btn primary", type: "button", onclick: (e) => { slowWay(e, "save"); saveThen(save); } }, form.isNew ? "Add term" : "Save");
  const status = h("span", { class: "ed-status", role: "status" }, savedNote(form.iri));
  editor.saveBtn = saveBtn;
  editor.saveLabel = saveBtn.textContent;
  // Just made with "Add, then add details": it is saved already, which a form with Save turned off doesn't say.
  const added = !form.isNew && justAdded === form.iri ? h("p", { class: "ed-added", role: "status" },
    `"${name}" is added${B && B.kind === "github" ? " to your changes" : " and saved"}. Fill in more below if you like, then Save.`) : null;
  justAdded = null;
  editor.addedEl = added;
  editor.statusEl = status;
  $("#ed-sb-save").textContent = status.textContent;

  const view = form.isNew ? null : h("a", { href: termUrl(editor.id), target: "_blank", rel: "noopener", class: "small" }, "View on the website");
  // What the module's stage offers, plus whatever the term already has.
  const show = {
    broader: atStage(form.module, "taxonomy") || form.broader.length > 0,
    related: atStage(form.module, "thesaurus") || form.related.length > 0,
    links: atStage(form.module, "thesaurus") || form.links.length > 0,
    searchNames: (l) => atStage(form.module, "thesaurus") || (form.searchNames[l] || []).length > 0,
    ontology: hasOntology(form.module) || O.classesOfTerm(form.iri).length > 0,
  };
  $("#ed-content").replaceChildren(h("form", { class: "ed-form", onsubmit: (e) => { e.preventDefault(); save(); } },
    form.isNew ? null : breadcrumbs(form.iri, (v) => (V.terms.get(v)?.broader || []).filter((b) => V.terms.has(b)), (v) => V.label(v),
      (v) => `#term=${encodeURIComponent(V.terms.get(v).id)}`),
    ...termHead(form, name, moduleTitle, view),
    added,
    liveSummary(),
    form.isNew ? null : onPage(feedbackSection(form.iri)),
    h("section", { class: "ed-section" }, h("h2", {}, "Name and definition"),
      field("Name", "The preferred name, as people in the domain say it.", text("labels", lang), "label"),
      extras("labels", lang),
      field(["Definition", need("definitions")], "One or two sentences: what kind of thing it is, and what makes it different.", text("definitions", lang, { long: true }), "definition"),
      extras("definitions", lang),
      ro ? null : assistBox(),
      ro ? null : aiBox(form, "definition"),
      ro ? null : lookupBox(form),
      ro && !form.sources.length ? null : field(["Sources", need("sources")], "Where the definition comes from: a standard, a contract, a web page. A web address becomes a link.",
        sourceList(form, ro), "sources"),
      field(["Other names", need("synonyms")], "Synonyms, abbreviations or spellings people also use. Press Enter after each.", chips(form, lang, ro), "synonyms"),
      ro ? null : aiBox(form, "synonyms"),
      show.searchNames(lang) && !(ro && !(form.searchNames[lang] || []).length) ? field(["Search-only names", need("searchNames")], "Misspellings, old spellings and words people search with that aren't right as a name, such as \"palet\". Searches find the term by them; pages don't show them.",
        chips(form, lang, ro, "searchNames", "Search-only names"), "searchNames") : null),
    h("section", { class: "ed-section" }, h("h2", {}, "How to use"),
      field(["Scope", need("scopeNotes")], rules.scopeNotes.single ? "What it covers and what it doesn't, and which term to use for the rest."
        : "One point each: what it includes, what it excludes, and which term to use instead.", text("scopeNotes", lang, { long: true, rows: 2 }), "scope"),
      extras("scopeNotes", lang),
      h("div", { class: "ed-field", dataset: { field: "usage" } }, h("span", {}, "Usage rules", need("usage")),
        h("span", { class: "ed-hint" }, "How your organisation uses it: what to use for what, and why. One rule each, about 150 characters. AI assistants are told these; a steward approves them. ",
          h("a", { href: "https://mluttikh.github.io/termloom/guides/stewards/usage-rules/", target: "_blank", rel: "noopener" }, "How to write them")),
        usageRules(form, lang, ro), ro || form.isNew ? null : matchingNotes(form, lang)),
      h("div", { class: "ed-field", dataset: { field: "examples" } }, h("span", {}, "Examples", need("examples")),
        h("span", { class: "ed-hint" }, `Short, concrete cases of it, one each, such as "A Euro pallet with 40 cartons". At most ${rules.examples.max ?? 5}.`),
        exampleList(form, lang, ro))),
    notesSection(form, lang, ro),
    ro && !form.codes.length ? null : h("section", { class: "ed-section" }, h("h2", {}, "Codes"),
      h("div", { class: "ed-field", dataset: { field: "codes" } },
        h("p", { class: "ed-hint" }, "What systems and data store for this term, such as ROAD for Road transport. Each code belongs to a code system, and means one term in it."),
        codeRows),
      ro ? null : h("button", { class: "ed-btn", type: "button", onclick: addCode }, "+ Add code")),
    S.modules.length > 1 || show.broader || show.related ? h("section", { class: "ed-section" }, h("h2", {}, show.broader || show.related ? "Connections" : "Module"),
      S.modules.length > 1 ? field("Module", form.isNew ? "" : "Moving a term keeps its identifier; its narrower terms stay where they are.",
        h("select", { disabled: ro, name: "module", onchange: (e) => { form.module = e.target.value; markDirty(); } },
          S.modules.map((m) => h("option", { value: m.id, selected: m.id === form.module }, m.title))), "module") : null,
      show.broader ? field([rules.broader.max === 1 ? "Broader term" : "Broader terms", need("broader")], rules.broader.max === 1
        ? "The more general term this one is a kind or part of: one, as this vocabulary is a strict tree. Leave empty for a top term."
        : "The more general term this one is a kind or part of. Leave empty for a top term.", picker(form, "broader", { ro, max: rules.broader.max }), "broader") : null,
      show.broader && !ro ? aiBox(form, "broader") : null,
      show.broader && !form.isNew ? narrowerList(form) : null,
      show.related ? field(["Related terms", need("related")], "Terms in other branches that are closely connected.", picker(form, "related", { ro, max: rules.related.max }), "related") : null) : null,
    V.groups.size || form.groups.length ? h("section", { class: "ed-section" }, h("h2", {}, "Groups"),
      field("Groups", "Groups of terms this one is in, such as the load carriers a system offers. Saving changes the groups too.",
        picker(form, "groups", { ro, source: SOURCES.group }), "groups")) : null,
    form.isNew || !show.ontology ? null : ontologySection(form, ro),
    usedBySection(form),
    others.length ? h("section", { class: "ed-section" }, h("h2", {}, "Other languages"),
      ro ? null : aiBox(form, "translations"),
      others.map((l) => h("div", { class: "ed-lang" }, h("h3", {}, l ? langName(l) : "Without a language"),
        h("div", { class: "ed-grid2" }, field("Name", "", text("labels", l)), field("Other names", "", chips(form, l, ro))),
        extras("labels", l),
        show.searchNames(l) && !(ro && !(form.searchNames[l] || []).length) ? field("Search-only names", "", chips(form, l, ro, "searchNames", "Search-only names")) : null,
        field("Definition", "", text("definitions", l, { long: true, rows: 2 })),
        extras("definitions", l),
        ro && !(form.scopeNotes[l] || "").trim() ? null : field("Scope", "", text("scopeNotes", l, { long: true, rows: 2 })),
        extras("scopeNotes", l),
        ro && !(form.usage[l] || []).length ? null : h("div", { class: "ed-field" }, h("span", {}, "Usage rules"), usageRules(form, l, ro)),
        ro && !(form.examples[l] || []).length ? null : h("div", { class: "ed-field" }, h("span", {}, "Examples"), exampleList(form, l, ro)),
        ...otherNotes(form, l, ro)))) : null,
    show.links ? h("section", { class: "ed-section" }, h("h2", {}, "Links to other vocabularies"),
      field("Links", "Web pages or terms in other vocabularies about the same thing.", linkRows, "links"),
      ro ? null : h("button", { class: "ed-btn", type: "button", onclick: () => { form.links.push({ kind: Object.keys(LINK_KINDS)[0], url: "" }); drawLinks(); markDirty(); } }, "+ Add link")) : null,
    h("section", { class: "ed-section" }, h("h2", {}, "Status"),
      field("Status", "", h("select", { disabled: ro, name: "status", onchange: (e) => { form.status = e.target.value; replaced.hidden = form.status !== "deprecated"; hint.textContent = statusHelp[form.status] || ""; markDirty(); } },
        Object.keys(S.statuses).map((k) => h("option", { value: k, selected: k === form.status }, k[0].toUpperCase() + k.slice(1)))), "status"),
      h("p", { class: "ed-hint" }), replaced,
      field("Experts", `Who to ask about this term: GitHub users or teams, such as @ana-ops or @acme/fleet. Press Enter after each. At most ${MAX_EXPERTS}; the module's steward${moduleOf(form.module).steward ? ` (${moduleOf(form.module).steward})` : ""} is asked anyway. Not taken over by narrower terms.`,
        chipList(form.experts ||= [], { ro, label: "Experts", placeholder: "@name, then Enter", split: /[;,\n]+/,
          tidy: (v) => { const iri = expertIri(v, S.githubWeb); return iri ? expertHandle(iri, S.githubWeb) : ""; },
          invalid: "not a GitHub user or team (@name, @org/team), an e-mail address or a web page." }), "experts")),
    form.isNew ? null : onPage(historySection(editor.file.path)),
    keptSection(form, editor.file.triples || []),
    sourceBox,
    effectsBox(),
    problems,
    ro ? h("p", { class: "muted" }, B ? "You can't change this term here." : ["Viewing only. ", h("a", { href: "#signin" }, "Sign in"), " to make changes."])
      : h("div", { class: "ed-actions" }, ...saveButtons(saveBtn, save),
        h("button", { class: "ed-btn", type: "button", onclick: discard }, form.isNew ? "Cancel" : "Undo changes"),
        form.isNew || !atStage(form.module, "taxonomy") ? null : h("button", { class: "ed-btn", type: "button", onclick: () => quickAdd({ module: form.module, broader: [form.iri] }) }, "+ Narrower term"),
        status,
        form.isNew ? null : moreMenu(termActions(form.iri, (run) => run)))));
  foldSections($(".ed-form"), termSummaries(form, lang, others));
  if (isShell() && !ro) addFieldMenu($(".ed-form"), form, lang, sourceBox);
  if (essentials()) essentialsForm($(".ed-form"), form, sourceBox);
  addHelp($(".ed-form"));
  trackVisits($(".ed-form"));
  const hint = $(".ed-form [data-field=status] + .ed-hint");
  hint.textContent = statusHelp[form.status] || "";
  updateFormState();
  renderTree();
  if (pendingAction && !form.isNew) { const run = pendingAction; pendingAction = null; run(); }
}

/** Essentials (new layout): the parts of the form ESSENTIALS_HIDES names are out of the way, unless they hold
 * something for this term, and a line says so, with What's hidden and the way to Full view. */
function essentialsForm(formEl, form, sourceBox) {
  const holds = { "In the ontology": O.classesOfTerm(form.iri).length > 0 };
  const hid = [];
  for (const sec of formEl.querySelectorAll(":scope > .ed-section")) {
    const title = sec.querySelector(":scope > h2, :scope > summary > h2, :scope > summary > strong")?.firstChild?.textContent;
    const hide = ESSENTIALS_HIDES.find(([, , t]) => t && t === title);
    if (hide && !holds[title]) { sec.hidden = true; hid.push(hide[0]); }
  }
  const moduleField = formEl.querySelector('[data-field="module"]');
  if (moduleField && !form.isNew) { moduleField.hidden = true; hid.push("Module"); }
  formEl.insertBefore(h("p", { class: "ed-ess-line muted small" }, `Essentials view: ${hid.join(", ") || "nothing here"} ${hid.length === 1 ? "is" : "are"} out of the way. `,
    h("button", { type: "button", class: "ed-btn link small", onclick: whatsHidden }, "What's hidden"), " · ",
    h("button", { type: "button", class: "ed-btn link small", onclick: () => setView(false) }, "Full view")), sourceBox.nextSibling);
}

/** What + Add field offers (new layout): { name, section, field, adds (the button that adds one) }; `whole`: the
 * section is hidden while it is empty, else the field alone. */
const ADD_FIELDS = [
  { name: "Search-only names", section: "Name and definition", field: "searchNames", rule: "searchNames" },
  { name: "Sources", section: "Name and definition", field: "sources", rule: "sources" },
  { name: "Scope", section: "How to use", field: "scope", whole: true }, { name: "Usage rules", section: "How to use", field: "usage", whole: true },
  { name: "Examples", section: "How to use", field: "examples", whole: true },
  { name: "History note", section: "Notes", field: "history", whole: true }, { name: "Note", section: "Notes", field: "notes", whole: true },
  { name: "Note for editors", section: "Notes", field: "editorial", whole: true },
  { name: "Code", section: "Codes", field: "codes", adds: "+ Add code", whole: true },
  { name: "Related terms", section: "Connections", field: "related", rule: "related" },
  { name: "Group", section: "Groups", field: "groups", whole: true },
  { name: "Link to another vocabulary", section: "Links to other vocabularies", field: "links", adds: "+ Add link", whole: true },
  { name: "Experts", section: "Status", field: "experts" },
];

/** In the new layout the form shows only what the term has: a field or section that is empty, and isn't
 * required, is hidden, and + Add field (with a search) brings back the one you need. */
function addFieldMenu(formEl, form, lang, before) {
  const filled = (key) => Object.values(form[key] || {}).some((x) => (Array.isArray(x) ? x.some((y) => String(y).trim()) : String(x || "").trim()));
  const required = (...keys) => keys.some((k) => V.rules[k] && V.rules[k].min);
  const emptySection = {
    "How to use": !(form.scopeNotes[lang] || "").trim() && !(form.usage[lang] || []).length && !(form.examples[lang] || []).length
      && !required("scopeNotes", "usage", "examples"),
    Notes: !["history", "notes", "editorial"].some(filled) && !form.changeNotes.length,
    Codes: !form.codes.length,
    Groups: !form.groups.length,
    "Links to other vocabularies": !form.links.length,
  };
  const emptyField = {
    searchNames: !(form.searchNames[lang] || []).length, sources: !form.sources.length,
    related: !form.related.length, experts: !(form.experts || []).length,
  };
  const sectionOf = (title) => [...formEl.querySelectorAll(":scope > .ed-section")].find((x) => x.querySelector(":scope > h2, :scope > summary > h2")?.textContent === title);
  // Found now, by their titles (a "How this works" link joins the titles later).
  const sections = new Map(ADD_FIELDS.map((it) => [it.section, sectionOf(it.section)]));
  const fieldEl = (it) => sections.get(it.section)?.querySelector(`[data-field="${it.field}"]`);
  const hidden = new Set(); // the items whose field is out of sight
  for (const it of ADD_FIELDS) {
    const el = it.whole ? (emptySection[it.section] && sections.get(it.section)) : (emptyField[it.field] && !required(it.rule || it.field) && fieldEl(it));
    if (!el) continue;
    el.hidden = true;
    hidden.add(it);
  }
  if (!hidden.size) return;
  const hint = h("span", { class: "muted small" });
  const say = () => { hint.textContent = ` Hidden while empty: ${[...hidden].map((it) => it.name).join(", ")}.`; };
  say();
  const btn = h("button", { type: "button", class: "ed-btn", "aria-expanded": "false", "aria-controls": "ed-add-field-list" }, "+ Add field");
  const search = h("input", { type: "search", class: "ed-input", placeholder: "Find a field…", "aria-label": "Find a field", autocomplete: "off" });
  const list = h("ul", { id: "ed-add-field-list", class: "ed-add-field-list" });
  const panel = h("div", { class: "ed-add-field-panel", hidden: true }, search, list);
  const close = (focus = true) => { panel.hidden = true; btn.setAttribute("aria-expanded", "false"); if (focus) btn.focus(); };
  const pick = (it) => {
    const sec = sections.get(it.section);
    if (it.whole) {
      sec.hidden = false;
      for (const x of [...hidden]) if (x.section === it.section) hidden.delete(x);
    } else {
      fieldEl(it).hidden = false;
      hidden.delete(it);
    }
    if (sec.tagName === "DETAILS") sec.open = true;
    close(false);
    if (!hidden.size) row.remove(); else { draw(); say(); }
    if (it.adds) [...sec.querySelectorAll("button")].find((b) => b.textContent === it.adds)?.click();
    const el = sec.querySelector(`[data-field="${it.field}"]`) || sec;
    el.scrollIntoView({ block: "center" });
    const inputs = el.querySelectorAll("input:not([type=hidden]), textarea, select");
    (inputs[inputs.length - 1] || el.querySelector("button"))?.focus({ preventScroll: true });
  };
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const items = [...hidden].filter((it) => !q || `${it.name} ${it.section}`.toLowerCase().includes(q));
    list.replaceChildren(...(items.length ? items.map((it) => h("li", {}, h("button", { type: "button", class: "ed-btn link", onclick: () => pick(it) }, it.name,
      h("small", { class: "muted" }, ` · ${it.section}`)))) : [h("li", { class: "muted small" }, "No field by that name is hidden.")]));
    return items;
  };
  search.addEventListener("input", draw);
  search.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); const items = draw(); if (items[0]) pick(items[0]); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); list.querySelector("button")?.focus(); }
  });
  list.addEventListener("keydown", (e) => {
    const all = [...list.querySelectorAll("button")], at = all.indexOf(document.activeElement);
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); (e.key === "ArrowDown" ? all[at + 1] : all[at - 1] || search)?.focus(); }
  });
  btn.addEventListener("click", () => {
    const open = panel.hidden;
    panel.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    if (open) { search.value = ""; draw(); search.focus({ preventScroll: true }); panel.scrollIntoView({ block: "nearest" }); }
  });
  const row = h("div", { class: "ed-add-field" }, btn, hint, panel);
  before.before(row);
}

/** A look at a linked term beside the form, without leaving it (new layout): its page in the inspector, with
 * the others of the same list before and after it, Open to go there and Back to the inspector. False where there
 * is no inspector, so the link is followed. */
function peek(list, at) {
  const box = $("#ed-inspector");
  if (!isShell() || box.hidden || !editor || panelBelow()) return false;
  const v = list[at];
  if (!V.terms.has(v)) return false;
  const { iri, path } = { iri: editor.form.iri, path: editor.file.path };
  document.body.classList.remove("ed-inspector-closed");
  const d = entity(V, O, v);
  const page = h("div", { class: "ed-page ed-peek-page" });
  page.innerHTML = pageHtml(d, { ...pageCtx(), history: null, file: d.path, source: "" });
  page.querySelectorAll("details.expert, .feedback, .fb-panel").forEach((x) => x.remove());
  const back = () => { renderInspector(iri, path); $(".ed-form a[href]")?.focus?.(); };
  const nav = (step, label) => h("button", { type: "button", class: "ed-btn small", disabled: !list[at + step], "aria-label": label, onclick: () => peek(list, at + step) }, step < 0 ? "‹" : "›");
  box.replaceChildren(h("div", { class: "ed-peek-head", role: "group", "aria-label": `A look at ${V.label(v)}` },
    h("button", { type: "button", class: "ed-btn link small", onclick: back }, "‹ Back"),
    list.length > 1 ? h("span", { class: "ed-peek-nav" }, nav(-1, "The one before"), h("span", { class: "muted small" }, `${at + 1} of ${list.length}`), nav(1, "The next one")) : h("span", {}),
    h("a", { class: "ed-btn small", href: `#${pageHash(v)}` }, "Open")), page);
  box.onkeydown = (e) => { if (e.key === "Escape") { e.preventDefault(); box.onkeydown = null; back(); } };
  box.querySelector(".ed-peek-head button").focus();
  box.scrollTop = 0;
  return true;
}

/** The actions on a term besides Save and Edit, for its More actions menu: wrap(run) turns an action that
 * needs the open form into one that works from where the menu is (Read mode opens the form first). */
function termActions(v, wrap) {
  const t = V.terms.get(v);
  const live = t && !["deprecated", "withdrawn"].includes(t.status);
  // In Essentials the structural ones stay in the menu and say where they are (fullOnly).
  const ess = essentials();
  const full = (label, what, run) => (ess ? { label: `${label} · Full view`, run: fullOnly(what) } : { label, run });
  return [
    canWrite ? full("Merge into another term…", "Merging two terms", wrap(askMerge)) : null,
    canWrite && S.modules.length > 1 && V.childrenOf(v).some((k) => V.terms.get(k).module === t.module)
      ? full("Move with its narrower terms…", "Moving a branch", wrap(askMoveBranch)) : null,
    canWrite && live ? { label: "Deprecate…", run: wrap(askDeprecate) } : null,
    canWrite && live ? full("Change identifier…", "Changing the identifier", wrap(askRename)) : null,
    { label: "Copy link", run: copyLink },
    canWrite ? { ...full("Delete term…", "Deleting a term", wrap(askDelete)), danger: !ess } : null,
  ];
}

/** Copy the address of the page that is open. */
async function copyLink() {
  try { await navigator.clipboard.writeText(location.href); toast("Link copied."); } catch { toast(location.href); }
}

/** On a term's form (termloom edit with ai in ontology.yaml): drafts by AI, to use or ignore. Nothing changes
 * until the person clicks Use, and then only the form: they still check and save it. */
/** Why a person discards an AI draft (provenance.py REASONS): counted, with no text, when they save. */
const DISCARD_REASONS = [["meaning", "Wrong meaning"], ["vague", "Too vague"], ["long", "Too long"], ["style", "Not our style"], ["there", "Already there"], ["other", "Another reason"]];

const AI_TASKS = {
  definition: { button: "Draft a definition", busy: "Drafting a definition…" },
  synonyms: { button: "Suggest other names", busy: "Looking for other names…" },
  broader: { button: "Suggest a broader term", busy: "Looking for a broader term…" },
  translations: { button: "Draft translations", busy: "Drafting translations…" },
};

function aiBox(form, task) {
  if (!S.ai || !B || B.kind !== "local") return null;
  const lang = S.defaultLanguage;
  const state = ((editor.ai ||= {})[task] ||= { busy: false, drafts: null, error: "", model: "" });
  const fresh = isShell(); // the new layout: tracked suggestions with the checks' verdict, Keep / Edit / Discard
  const out = h("div", { class: "ed-ai-results", "aria-live": "polite" });
  /** Puts draft `d` (or, for other names, the `values` chosen of it) into `target`; `note` hears each text. */
  const apply = (target, d, note = () => {}, values = d.values) => {
    if (d.kind === "definition") { target.definitions[d.lang || lang] = d.value; note("definition", d.lang || lang, d.value); }
    else if (d.kind === "synonyms") {
      const list = (target.synonyms[d.lang || lang] ||= []);
      for (const v of values) if (!list.some((x) => x.toLowerCase() === v.toLowerCase())) { list.push(v); note("synonym", d.lang || lang, v); }
    } else if (d.kind === "broader") { if (!target.broader.includes(d.iri)) target.broader.push(d.iri); note("broader", "", d.iri); }
    else if (d.kind === "translation") {
      target.labels[d.lang] = d.label;
      note("name", d.lang, d.label);
      if (d.value) { target.definitions[d.lang] = d.value; note("definition", d.lang, d.value); }
    }
  };
  const drop = (gone) => {
    state.drafts = state.drafts.filter((x) => !gone.includes(x));
    if (!state.drafts.length) state.drafts = null; // all used or discarded: nothing more to show
    if (state.drafts && task === "definition" && state.drafts.length && gone.length === 1 && gone[0].kept) state.drafts = null; // one of three kept: the others are answered
  };
  const use = (d, { values, editing = false } = {}) => {
    // What the AI drafted, for termloom to record when it is saved as it is (provenance.py).
    const used = (editor.aiUsed ||= []);
    const entity = form.iri || S.baseIri + (editor.id || "");
    apply(form, d, (field, l, text) => used.push({ entity, field, lang: field === "broader" ? "" : l, text, task: d.kind, model: state.model }), values);
    d.kept = true;
    drop([d]);
    markDirty(); renderForm();
    if (editing) {
      const box = document.querySelector(`[name="definitions-${d.lang || lang}"]`);
      if (box) { box.focus(); box.setSelectionRange(box.value.length, box.value.length); }
      toast("Change it as you like: once you change it, it is yours, not marked as AI's.");
    } else toast("Filled in. Check it before you save.");
  };
  /** The problems the draft would bring that the form hasn't now: the checks' verdict beside it. */
  const verdict = (d, values) => {
    const now = new Set(V.check(form, editor.id).map((p) => p.message));
    const trial = clone(form);
    apply(trial, d, undefined, values);
    const found = V.check(trial, editor.id).filter((p) => !now.has(p.message));
    // What the definition's hints would warn about (define.js), as they will under the field once it is kept.
    if (d.kind === "definition" && (d.lang || lang) === lang) {
      const warned = (f) => definitionHelp(V, O, { key: f.iri || "", kind: "term", lang, label: f.labels[lang] || "", synonyms: f.synonyms[lang] || [],
        definition: f.definitions[lang] || "", parents: f.broader }).notes.filter((n) => n.level === "warning").map((n) => n.text);
      for (const text of warned(trial)) found.push({ level: "warning", message: text }); // the draft replaces the whole text: all its warnings are its own
    }
    return found;
  };
  const verdictLine = (d, values) => {
    const found = verdict(d, values);
    return found.length
      ? h("p", { class: "ed-verdict bad small" }, h("strong", {}, "Checks: "), found.map((p) => p.message).join(" "))
      : h("p", { class: "ed-verdict good small" }, "Passes the checks.");
  };
  /** Discard, with a reason to choose (counted for the yield of AI suggestions when you save; no text is kept). */
  const discard = (ds, actions) => {
    const pick = (reason) => {
      for (const d of ds) (editor.aiDiscarded ||= []).push({ task: d.kind, reason });
      drop(ds); draw();
    };
    actions.replaceChildren(h("span", { class: "ed-discard", role: "group", "aria-label": "Why discard it?" },
      h("span", { class: "muted small" }, "Why? "),
      ...DISCARD_REASONS.map(([k, words]) => h("button", { class: "ed-btn small", type: "button", onclick: () => pick(k) }, words))));
    actions.querySelector("button")?.focus();
  };
  const textOf = (d) => d.kind === "definition" ? d.value : d.kind === "broader" ? `Is a kind of ${V.label(d.iri)}` : `${langName(d.lang)}: ${d.label}${d.value ? ` · ${d.value}` : ""}`;
  /** A tracked suggestion: what it would change (by word, when the field has a text), the checks' verdict, Keep / Edit / Discard. */
  const card = (d, i, n) => {
    const was = d.kind === "definition" ? (form.definitions[d.lang || lang] || "").trim() : "";
    const text = was ? wordDiff(was, d.value).map((x) => (x.op === "same" ? x.text : h(x.op, { title: x.op === "del" ? "Taken out" : "Put in" }, x.text))) : textOf(d);
    const actions = h("div", { class: "ed-suggestion-actions" },
      h("button", { class: "ed-btn small primary", type: "button", onclick: () => use(d) }, "Keep"),
      d.kind === "definition" ? h("button", { class: "ed-btn small", type: "button", onclick: () => use(d, { editing: true }) }, "Edit") : null,
      h("button", { class: "ed-btn small", type: "button", onclick: () => discard([d], actions) }, "Discard"));
    return h("div", { class: "ed-suggestion" },
      h("p", { class: "ed-suggestion-head" }, h("span", { class: "ed-tag ai", title: `Drafted by ${state.model}` }, "AI draft"), n > 1 ? h("span", { class: "muted small" }, ` ${i + 1} of ${n}`) : null),
      h("p", { class: "ed-suggestion-text ed-diff" }, text),
      d.why ? h("p", { class: "muted small" }, d.why) : null,
      verdictLine(d), actions);
  };
  /** Mechanical suggestions (other names, translations): tick the ones to keep, see what the field becomes, keep them at once. */
  const many = () => {
    const have = new Set([form.labels[lang] || "", ...(form.synonyms[lang] || [])].map((x) => x.trim().toLowerCase()));
    const items = task === "synonyms" ? state.drafts.flatMap((d) => d.values.filter((v) => !have.has(v.trim().toLowerCase())).map((v) => ({ d, v, words: v })))
      : state.drafts.map((d) => ({ d, words: textOf(d) }));
    if (!items.length) return h("p", { class: "muted small" }, "Nothing new: it suggested only names the term has already.");
    const chosen = new Set(items);
    const preview = h("p", { class: "small ed-preview-line" });
    const keep = h("button", { class: "ed-btn small primary", type: "button" });
    const verdictBox = h("div");
    const drawPreview = () => {
      const pick = [...chosen];
      keep.textContent = `Keep ${pick.length === items.length ? "all" : "chosen"} (${pick.length})`;
      keep.disabled = !pick.length;
      if (task === "synonyms") {
        const values = pick.map((x) => x.v);
        const all = [...(form.synonyms[lang] || []), ...values.filter((v) => !(form.synonyms[lang] || []).some((x) => x.toLowerCase() === v.toLowerCase()))];
        preview.textContent = `Other names will be: ${all.join(", ") || "none"}.`;
        verdictBox.replaceChildren(state.drafts[0] ? verdictLine(state.drafts[0], values) : "");
      } else {
        preview.textContent = pick.length ? `Adds the name${pick.some((x) => x.d.value) ? " and definition" : ""} in ${pick.map((x) => langName(x.d.lang)).join(", ")}.` : "Nothing chosen.";
        const found = pick.flatMap((x) => verdict(x.d));
        verdictBox.replaceChildren(found.length ? h("p", { class: "ed-verdict bad small" }, h("strong", {}, "Checks: "), found.map((p) => p.message).join(" ")) : h("p", { class: "ed-verdict good small" }, "Passes the checks."));
      }
    };
    const actions = h("div", { class: "ed-suggestion-actions" }, keep,
      h("button", { class: "ed-btn small", type: "button", onclick: () => discard(state.drafts, actions) }, "Discard all"));
    keep.onclick = () => {
      const used = (editor.aiUsed ||= []);
      const entity = form.iri || S.baseIri + (editor.id || "");
      const pick = [...chosen];
      for (const d of new Set(pick.map((x) => x.d))) {
        apply(form, d, (field, l, text) => used.push({ entity, field, lang: field === "broader" ? "" : l, text, task: d.kind, model: state.model }),
          pick.filter((x) => x.d === d).map((x) => x.v));
      }
      state.drafts = null;
      markDirty(); renderForm(); toast("Filled in. Check it before you save.");
    };
    drawPreview();
    return h("div", { class: "ed-suggestion" },
      h("p", { class: "ed-suggestion-head" }, h("span", { class: "ed-tag ai", title: `Drafted by ${state.model}` }, "AI draft"), h("span", { class: "muted small" }, " Untick what you don't want.")),
      h("ul", { class: "ed-suggestion-picks" }, items.map((x) => h("li", {}, h("label", {},
        h("input", { type: "checkbox", checked: true, onchange: (e) => { if (e.target.checked) chosen.add(x); else chosen.delete(x); drawPreview(); } }), " ", x.words)))),
      preview, verdictBox, actions);
  };
  const describe = (d) => d.kind === "definition" ? d.value
    : d.kind === "synonyms" ? d.values.join("; ")
    : d.kind === "broader" ? `Is a kind of ${V.label(d.iri)}`
    : `${langName(d.lang)}: ${d.label}${d.value ? ` · ${d.value}` : ""}`;
  const draw = () => {
    if (state.busy) return out.replaceChildren(h("p", { class: "muted small" }, AI_TASKS[task].busy));
    if (state.error) return out.replaceChildren(h("p", { class: "bad small" }, state.error));
    if (!state.drafts) return out.replaceChildren();
    if (!state.drafts.length) return out.replaceChildren(h("p", { class: "muted small" }, "No suggestion."));
    if (fresh) {
      const n = state.drafts.length;
      return out.replaceChildren(task === "synonyms" || task === "translations" ? many()
        : h("div", { class: `ed-suggestions${n > 1 ? " ed-suggestions-compare" : ""}` }, state.drafts.map((d, i) => card(d, i, n))));
    }
    out.replaceChildren(h("ul", {}, state.drafts.map((d) => h("li", {},
      h("span", { class: "ed-tag ai", title: `Drafted by ${state.model}` }, "AI draft"), " ", describe(d),
      d.why ? h("span", { class: "muted small" }, ` (${d.why})`) : null, " ",
      h("button", { class: "ed-btn link", type: "button", onclick: () => use(d) }, "Use"),
      h("button", { class: "ed-btn link", type: "button", onclick: () => { state.drafts = state.drafts.filter((x) => x !== d); if (!state.drafts.length) state.drafts = null; draw(); } }, "Dismiss")))));
  };
  const run = async (count = 1) => {
    if (!(form.labels[lang] || "").trim()) { state.error = "Fill in the name first."; return draw(); }
    state.busy = true; state.error = ""; draw();
    const mine = editor;
    try {
      const turtle = V.write(V.applyForm(editor.file.triples, { ...form, iri: form.iri || S.baseIri + (editor.id || "new-term") }), editor.file.prefixes);
      const r = await fetch("api/suggest", { method: "POST", headers: { "Content-Type": "application/json", "X-Termloom": "1" },
        body: JSON.stringify({ task, iri: form.iri || S.baseIri + (editor.id || "new-term"), turtle, ...(count > 1 ? { count } : {}) }) });
      const data = await r.json();
      if (!r.ok) throw new Error(data.message || `The editor answered ${r.status}`);
      state.drafts = data.drafts;
      state.model = data.model;
    } catch (e) {
      state.error = e.message;
    }
    state.busy = false;
    if (editor === mine) draw();
  };
  draw();
  const ask = `Asks ${S.ai.model}; sends this term and its neighbours`;
  return h("div", { class: "ed-ai" },
    h("button", { class: "ed-btn link", type: "button", onclick: () => run(), title: ask }, AI_TASKS[task].button),
    fresh && task === "definition" ? h("button", { class: "ed-btn link", type: "button", onclick: () => run(3), title: ask }, "Compare three drafts") : null,
    out);
}

/** On a term's form: look the name up elsewhere, for a definition to start from and a link to the same thing. */
function lookupBox(form) {
  const sources = lookupSources(S, O);
  if (!sources.length) return null;
  const lang = S.defaultLanguage;
  const state = editor.lookup || (editor.lookup = { source: sources[0].id, results: null, error: "", busy: false });
  const source = () => sources.find((x) => x.id === state.source) || sources[0];
  const results = h("div", { class: "ed-lookup-results", "aria-live": "polite" });
  const hint = h("span", { class: "ed-lookup-hint small muted" });
  const showHint = () => {
    const src = source();
    const name = form.labels[lang] || "";
    hint.textContent = src.outside ? `Sends the name${name ? ` "${name}"` : ""} to ${src.title} when you click.` : `Searches ${src.title}, kept in the project.`;
  };
  const draw = () => {
    if (state.busy) return results.replaceChildren(h("p", { class: "muted small" }, "Looking up…"));
    if (state.error) return results.replaceChildren(h("p", { class: "bad small" }, state.error));
    if (!state.results) return results.replaceChildren();
    if (!state.results.length) return results.replaceChildren(h("p", { class: "muted small" }, "Nothing found."));
    const linked = new Set(form.links.map((l) => l.url));
    results.replaceChildren(h("ul", {}, state.results.map((r) => h("li", {},
      h("a", { href: isWebAddress(r.iri) ? r.iri : null, target: "_blank", rel: "noopener" }, r.label), r.id ? h("span", { class: "muted small" }, ` ${r.id}`) : null,
      r.description ? h("span", { class: "small" }, ` · ${r.description}`) : null, " ",
      r.description ? h("button", { class: "ed-btn link", type: "button", onclick: () => {
        const d = r.description.trim();
        form.definitions[lang] = d[0].toUpperCase() + d.slice(1) + (/[.!?]$/.test(d) ? "" : ".");
        markDirty(); renderForm(); toast("Definition filled in. Make it say what makes this term different.");
      } }, "Use as definition") : null,
      linked.has(r.iri) ? h("span", { class: "muted small" }, " · linked") : h("button", { class: "ed-btn link", type: "button", onclick: () => {
        form.links.push({ kind: MATCH_KINDS[0].iri, url: r.iri });
        markDirty(); renderForm(); toast(`Linked as the same as ${r.label}. Change the kind of link under Links.`);
      } }, "Link as the same")))));
  };
  const run = async () => {
    const name = form.labels[lang] || "";
    if (!name.trim()) { state.error = "Fill in the name first."; return draw(); }
    const src = source();
    state.error = "";
    if (src.kind === "local") { state.results = suggestLocal(O, src.prefix, [name, ...(form.synonyms[lang] || [])], { limit: 8 }); return draw(); }
    state.busy = true; draw();
    try { state.results = await lookupOutside(src, name, lang); }
    catch (e) { state.results = null; state.error = `Could not reach ${src.title}: ${e.message}`; }
    state.busy = false;
    if (editor && editor.lookup === state) draw();
  };
  showHint();
  draw();
  return h("div", { class: "ed-lookup" },
    h("div", { class: "ed-lookup-bar" },
      sources.length > 1 ? h("label", {}, "Look up in ", h("select", { onchange: (e) => { state.source = e.target.value; state.results = null; state.error = ""; showHint(); draw(); } },
        sources.map((x) => h("option", { value: x.id, selected: x.id === state.source }, x.title)))) : null,
      h("button", { class: "ed-btn", type: "button", onclick: run }, sources.length === 1 ? `Look up in ${sources[0].title}` : "Look up"),
      hint),
    results);
}

/** On a term's form: its narrower terms (they say what their broader one is, so they're changed on their own forms). */
function narrowerList(form) {
  const kids = V.childrenOf(form.iri);
  return h("div", { class: "ed-field" }, h("span", {}, "Narrower terms"),
    kids.length ? h("ul", { class: "ed-classes" }, kids.slice(0, 50).map((k) => h("li", {}, h("a", { href: `#${pageHash(k)}` }, V.label(k)))),
      kids.length > 50 ? h("li", { class: "muted small" }, `and ${kids.length - 50} more`) : null)
      : h("span", { class: "muted small" }, "None yet."));
}

/** What a term form's folded sections hold, in a few words (foldSections). */
function termSummaries(form, lang, others) {
  const has = (x) => (x || "").trim() !== "";
  return {
    "How to use": () => {
      const parts = [has(form.scopeNotes[lang]) ? "scope" : "", (form.usage[lang] || []).length ? plural(form.usage[lang].length, "rule") : "",
        (form.examples[lang] || []).length ? plural(form.examples[lang].length, "example") : ""].filter(Boolean);
      return parts.length ? parts.join(" · ") : "empty · add its scope or usage rules";
    },
    Notes: () => {
      const n = (key) => Object.values(form[key] || {}).flat().filter((x) => x.trim()).length;
      const parts = [n("history") ? `history ${n("history")}` : "", n("notes") ? plural(n("notes"), "note") : "",
        n("editorial") ? `${n("editorial")} for editors` : ""].filter(Boolean);
      return parts.length ? parts.join(" · ") : "none";
    },
    Codes: () => (form.codes.length ? plural(form.codes.length, "code") : "none"),
    Groups: () => (form.groups.length ? form.groups.map((g) => V.groupName(g)).join(", ") : "none"),
    "In the ontology": () => { const c = O.classesOfTerm(form.iri); return c.length ? `modelled by ${c.map((k) => O.name(k)).join(", ")}` : "no class yet"; },
    "Used by": () => "where it is used: check before changing what it means",
    "Other languages": () => others.map((l) => (has(form.labels[l]) ? l : `${l} missing`)).join(" · "),
    "Links to other vocabularies": () => (form.links.length ? plural(form.links.length, "link") : "none"),
    "Other facts": () => plural(form.kept.length, "statement"),
  };
}

/** What a class's, property's or individual's folded sections hold (foldSections). */
function itemSummaries(form, others) {
  const has = (x) => (x || "").trim() !== "";
  return {
    "Other languages": () => others.map((l) => (has(form.labels[l]) ? l || "no language" : `${l || "no language"} missing`)).join(" · "),
    "Other facts": () => plural(form.kept.length, "statement"),
    Individuals: () => "its members",
  };
}

/** On a term's form: the classes that model it, and a button to add one. */
function ontologySection(form, ro) {
  const classes = O.classesOfTerm(form.iri);
  return h("section", { class: "ed-section" }, h("h2", {}, "In the ontology"),
    h("p", { class: "ed-hint" }, classes.length ? "Classes that put this term into data:" : "No class models this term yet. Make it a class when data needs to describe such things: their properties and rules."),
    classes.length ? h("ul", { class: "ed-classes" }, classes.map((c) => h("li", {}, h("a", { href: itemHref(c) }, O.name(c)), h("span", { class: "muted small" }, ` · ${moduleTitle(O.items.get(c).module)}`)))) : null,
    ro ? null : h("button", { class: "ed-btn", type: "button", onclick: () => go(`newclass=${form.module}&term=${encodeURIComponent(editor.id)}`) }, "+ Model as a class"));
}

/** The near-duplicate guard on a new term's or class's form: those with nearly the same name already. */
function similarWarning(form) {
  if (!form.isNew || !editor.dirty || !["term", "class", undefined].includes(form.kind)) return [];
  const kind = editor.onto ? "class" : "term";
  if (editor.onto && form.kind !== "class") return [];
  const names = [...Object.values(form.labels || {}), ...Object.values(form.synonyms || form.otherNames || {}).flat()];
  const found = similarNames(V, O, names, { kind, module: form.module });
  if (!found.length) return [];
  return [h("li", { class: "warning ed-similar" }, `Is it one of these? There ${found.length === 1 ? "is" : "are"} already: `,
    ...found.flatMap((x, k) => [k ? "; " : "", h("a", { href: `#${pageHash(x.iri)}&read`, target: "_blank" }, x.name),
      ` (${x.module ? moduleTitle(x.module) + ", " : ""}${x.why})`]),
    ". If so, add to that one instead of making a new one.")];
}

/** A problem's one-click fix (model.js check: {field, from, to}), such as a retired broader term replaced
 * by the term that replaces it. */
function applyFix(fix) {
  const { form } = editor;
  if (Array.isArray(form[fix.field])) form[fix.field] = form[fix.field].map((x) => (x === fix.from ? fix.to : x));
  else if (form[fix.field] === fix.from) form[fix.field] = fix.to;
  document.querySelector(`.ed-form [data-field="${fix.field}"] .ed-chips`)?.redraw?.();
  markDirty();
}

/** A field counts as visited once focus leaves it: its errors show from then on (updateFormState). */
function trackVisits(formEl) {
  editor.touched = new Set();
  formEl.addEventListener("focusout", (e) => {
    const f = e.target.closest?.("[data-field]")?.dataset.field;
    if (!editor || !editor.touched) return; // the form was left while a field had focus
    if (f && !editor.touched.has(f)) { editor.touched.add(f); updateFormState(); }
  });
}

function updateFormState() {
  if (!editor || !editor.saveBtn || editor.inline) return;
  drawStatusMark(editor.form);
  if (editor.changesLine && showingChanges()) markChanges();
  const problems = (editor.onto ? ontoProblems() : V.check(editor.form, editor.id)).filter((p) => editor.dirty || p.level === "error" || !editor.form.isNew);
  const shown = editor.dirty || editor.attempted ? problems : problems.filter((p) => p.level === "warning" && !editor.form.isNew);
  const nameField = document.querySelector('.ed-form [data-field="label"]');
  if (nameField) { // under the name, where it is seen while the name is typed
    let box = nameField.parentElement.querySelector(":scope > .ed-similar-box");
    if (!box) { box = h("ul", { class: "ed-problems ed-similar-box", "aria-live": "polite" }); nameField.after(box); }
    box.replaceChildren(...similarWarning(editor.form));
  }
  // Each problem under its field (linked with aria-describedby), the rest in the list above Save. A field's
  // errors show once it was left or Save was tried, and then follow the typing.
  const visible = (p) => p.now || editor.attempted || editor.touched?.has(p.field) || (p.level === "warning" && !editor.form.isNew);
  document.querySelectorAll(".ed-form .ed-field-msg").forEach((x) => x.remove());
  document.querySelectorAll(".ed-form [data-described]").forEach((x) => { x.removeAttribute("aria-describedby"); x.removeAttribute("data-described"); });
  document.querySelectorAll(".ed-form [aria-invalid]").forEach((el) => el.removeAttribute("aria-invalid"));
  const atField = [];
  const elsewhere = [];
  shown.forEach((p, n) => {
    const el = p.field && document.querySelector(`.ed-form [data-field="${p.field}"]`);
    if (!el || el.closest("[hidden]")) return elsewhere.push(p);
    if (!visible(p)) return;
    const msg = h("p", { class: `ed-field-msg ${p.level}`, id: `ed-msg-${n}` }, p.message,
      p.fix && !editor.readOnly ? [" ", h("button", { type: "button", class: "ed-btn small", onclick: () => applyFix(p.fix) }, p.fix.label)] : null);
    if (el.tagName === "LABEL") el.after(msg); else el.append(msg);
    const control = el.querySelector("input, textarea, select");
    if (control) { control.setAttribute("aria-describedby", msg.id); control.dataset.described = "1"; }
    if (p.level === "error") control?.setAttribute("aria-invalid", "true");
    atField.push({ p, el });
  });
  const fieldName = (el) => (el.querySelector(":scope > span")?.textContent || "").trim() || "a field";
  const jump = (el) => h("a", { href: "#", onclick: (e) => {
    e.preventDefault();
    const box = el.closest("details"); if (box) box.open = true;
    el.scrollIntoView({ block: "center" });
    el.querySelector("input, textarea, select")?.focus({ preventScroll: true });
  } }, fieldName(el));
  const worst = (list) => (list.some((p) => p.level === "error") ? "error" : list.some((p) => p.level === "warning") ? "warning" : "info");
  editor.problemsEl.replaceChildren(...elsewhere.map((p) => h("li", { class: p.level }, p.message)),
    atField.length ? h("li", { class: worst(atField.map((x) => x.p)) },
      `${plural(atField.length, "note")} at ${atField.length === 1 ? "its field" : "their fields"}: `, ...atField.map(({ el }, i) => [i ? " · " : "", jump(el)])) : "");
  // After Save was tried with errors: a summary at the top, with a link to each, which takes focus.
  const errors = [...atField.filter((x) => x.p.level === "error"), ...elsewhere.filter((p) => p.level === "error").map((p) => ({ p, el: null }))];
  if (editor.attempted && errors.length) { // updated in place, so that it keeps focus
    const box = editor.errorSummaryEl?.isConnected ? editor.errorSummaryEl : h("div", { class: "ed-error-summary", role: "alert", tabindex: "-1" });
    box.replaceChildren(h("h2", {}, `${plural(errors.length, "problem")} to fix before saving`),
      h("ul", {}, errors.map(({ p, el }) => h("li", {}, el ? [jump(el), `: ${p.message}`] : p.message))));
    if (!box.isConnected) ($(".ed-form > .ed-index-mini") || $(".ed-form > .ed-sub"))?.after(box);
    editor.errorSummaryEl = box;
  } else {
    editor.errorSummaryEl?.remove();
    editor.errorSummaryEl = null;
  }
  for (const box of document.querySelectorAll(".ed-form > details.ed-fold")) box.refresh();
  for (const p of shown) { // a folded section with a problem opens by itself
    const box = document.querySelector(`.ed-form [data-field="${p.field}"]`)?.closest("details.ed-fold");
    if (box) box.open = true;
  }
  // Save is never turned off (it would not say why): with nothing changed, it says so beside it (nothingToSave).
  if (editor.dirty && editor.addedEl) { editor.addedEl.remove(); editor.addedEl = null; }
  saveStatus(editor.dirty ? "Unsaved changes" : savedNote(editor.form && editor.form.iri));
  if (editor.sourceBox.open) {
    try {
      editor.source.textContent = formTurtle();
    } catch (e) {
      editor.source.textContent = e.message;
    }
  }
  drawEffects();
  scheduleLive();
}

/** The Consequence panel: what saving the change does, beyond the statements it changes. On a class or
 * individual form, what follows from it (consequences.js), each line with the steps of why; on every form,
 * what it does to the data that uses it (datause.js). */
function effectsBox() {
  const logical = editor.onto && (editor.form.kind === "class" || editor.form.kind === "individual");
  if (!logical && (editor.form.isNew || !usesOf(dataUse, editor.form.iri).length)) return null;
  editor.effectsEl = h("section", { class: "ed-effects", hidden: true, "aria-live": "polite", "aria-label": "What this change does" });
  editor.effectsKey = null;
  return editor.effectsEl;
}

function drawEffects() {
  const box = editor && editor.effectsEl;
  if (!box) return;
  const { form } = editor;
  const file = form.isNew ? null : editor.file;
  const logical = editor.onto && (form.kind === "class" || form.kind === "individual");
  const used = !form.isNew && usesOf(dataUse, form.iri).length > 0;
  const change = !editor.dirty || (!logical && !used) ? null : editor.onto ? O.afterSave(form, editor.id, file)
    : { self: form.iri, after: O.g.with(file.triples, V.applyForm(file.triples, form)), key: "", same: true };
  const names = [...Object.values(form.labels), ...Object.values(form.otherNames || {}).flat()].filter(Boolean);
  const logicalKey = logical && change && !change.same ? `${change.key}\n${testCards.length ? JSON.stringify(names) : ""}` : "";
  const dataKey = used && change ? sameJson(form) : "";
  const key = logicalKey || dataKey ? `${V.version}\n${logicalKey}\n${dataKey}` : "";
  if (key === editor.effectsKey) return;
  editor.effectsKey = key;
  if (!key) { box.hidden = true; box.replaceChildren(); return; }
  const own = form.labels[S.defaultLanguage] || editor.id;
  const name = (v) => (v === change.self ? own : V.terms.has(v) ? V.label(v) : O.name(v));
  const found = [...(dataKey ? dataEffects(O.g, change.after, change.self, dataUse, { name, lang: S.defaultLanguage }) : []),
    ...(logicalKey ? consequences(O.g, change.after, { self: change.self, kind: form.kind, names, name, tests: testCards }) : [])];
  const link = (v, text) => { const href = v && v !== change.self && (V.terms.has(v) || O.items.has(v)) ? `#${pageHash(v)}` : null; return href ? h("a", { href }, text) : text; };
  const shown = found.slice(0, 12);
  box.hidden = !found.length;
  box.replaceChildren(...(found.length ? [
    h("h2", {}, "What this change does"),
    h("ul", { class: "ed-effects-list" }, shown.map((c) => h("li", { class: `ed-effect ${{ "+": "plus", "-": "minus", "!": "bad", "·": "also" }[c.sign]}` },
      h("span", { class: "ed-effect-mark", "aria-hidden": "true" }, c.sign === "·" ? "•" : c.sign === "!" ? "!" : c.sign === "+" ? "+" : "−"), " ",
      c.text,
      c.why.length ? h("details", { class: "ed-why" }, h("summary", {}, "Why?"),
        h("ol", {}, c.why.map((w) => h("li", {}, link(w.focus, w.text))))) : null))),
    found.length > shown.length ? h("p", { class: "muted small" }, `And ${found.length - shown.length} more.`) : null,
  ].filter(Boolean) : []));
}

function discard() {
  if (!editor) return;
  editor.dirty = false;
  if (editor.form.isNew) go(editor.onto ? `onto=${editor.form.module}` : `module=${editor.form.module}`);
  else if (editor.onto) openItem(editor.form.iri);
  else openTerm(editor.form.iri);
}

async function save() {
  if (!editor || editor.readOnly || editor.saving) return;
  if (!editor.dirty && !editor.form.isNew) return nothingToSave();
  editor.attempted = true;
  const { form } = editor;
  const problems = V.check(form, editor.id);
  if (problems.some((p) => p.level === "error")) {
    editor.dirty = true;
    updateFormState();
    (editor.errorSummaryEl || editor.problemsEl).scrollIntoView({ block: "center" });
    editor.errorSummaryEl?.focus({ preventScroll: true });
    return;
  }
  const isNew = !!form.isNew;
  const id = editor.id;
  const iriValue = isNew ? S.baseIri + id : form.iri;
  const path = isNew ? V.pathFor(form.module, id) : editor.file.path;
  const target = { ...form, iri: iriValue };
  const changes = isNew
    ? [{ path, text: V.write(V.applyForm([], target), {}), sha: null }]
    : V.fileChanges(V.terms.get(form.iri), editor.file, target);
  const systems = V.systemChanges(target); // a new code system, declared in the module's _scheme.ttl
  if (systems) changes.push({ ...systems, sha: V.files.has(systems.path) ? await blobSha(V.files.get(systems.path).text) : null });
  // Its groups: each group's own file (groups.js), as Move changes two files.
  for (const c of V.membershipChanges(iriValue, form.groups || [], isNew ? [] : editor.original.groups || [])) {
    changes.push({ ...c, sha: await blobSha(V.files.get(c.path).text) });
  }
  const name = form.labels[S.defaultLanguage] || id;
  if (changes.length === 1 && changes[0].text === editor.file.text) {
    editor.dirty = false;
    updateFormState();
    return nothingToSave();
  }
  const moved = !isNew && form.module !== form.home;
  const moduleTitle = (S.modules.find((m) => m.id === form.module) || {}).title || form.module;
  const what = Vocabulary.describe({ ...editor.original, module: form.module }, form);
  const message = isNew ? `Add term "${name}"`
    : moved ? `Move "${name}" to ${moduleTitle}${what ? ` and change ${what}` : ""}`
    : `Change ${what || "details"} of "${name}"`;
  editor.saving = true;
  editor.saveBtn.disabled = true;
  saveStatus("Saving…");
  try {
    if (isNew && B.kind === "local" && await B.read(path)) throw new ConflictError(`A file ${path} already exists.`);
    // A new term's identifier may have been chosen after a draft was used: the drafts are about the saved IRI.
    const ai = (editor.aiUsed || []).map((u) => ({ ...u, entity: iriValue }));
    await B.commit(changes, message, ai, editor.aiDiscarded || []);
    editor.aiUsed = [];
    editor.aiDiscarded = [];
    for (const c of changes) V.setFile(c.path, c.text);
    editor.dirty = false;
    editor.saving = false;
    await refreshChanges();
    savedAt.set(iriValue, new Date());
    toast(isNew ? `Added "${name}".` : moved ? `Moved "${name}" to ${moduleTitle}.` : `Saved "${name}".`);
    notice("");
    reportChecks(changes.map((c) => c.path));
    if (isNew || moved) go(`term=${encodeURIComponent(id)}`);
    else await openTerm(iriValue);
  } catch (e) {
    editor.saving = false;
    if (e instanceof ConflictError) {
      notice(e.message, true);
      if (!isNew) { editor.dirty = false; await openTerm(form.iri); }
      else updateFormState();
      return;
    }
    saveStatus("");
    editor.saveBtn.disabled = false;
    failed("Could not save", e);
  }
}

// -- deleting a term ---------------------------------------------------------------------------------


async function askDelete() {
  if (!editor || editor.form.isNew) return;
  if (editor.dirty) return saveFirst();
  const t = V.terms.get(editor.form.iri);
  const name = V.label(t.iri);
  const dlg = $("#ed-dialog");
  const close = (text) => h("button", { class: "ed-btn", type: "button", onclick: () => dlg.close() }, text);
  let verdict, original;
  try {
    // The official version: what the editor started from, and the file as the backend has it officially.
    original = await B.original(t.path);
    verdict = dataVerdict(t.iri, name) || V.deletable(t, [...snapshotFiles.values(), ...(original ? [original.text] : [])]);
  } catch (e) {
    return failed("Could not check the term", e);
  }
  if (!verdict.ok) {
    dlg.replaceChildren(h("h2", {}, `"${name}" can't be deleted`), h("p", {}, verdict.reason),
      h("p", { class: "small muted" }, "Only terms that were never approved, and that no other term and no data refers to, can be deleted."),
      h("div", { class: "ed-actions" }, close("Close")));
  } else {
    const del = h("button", { class: "ed-btn primary danger", type: "button", onclick: async () => {
      del.disabled = true;
      try {
        const changes = V.deletion(t, editor.file);
        await B.commit(changes, `Delete term "${name}"`);
        for (const c of changes) V.setFile(c.path, c.text);
        dlg.close();
        editor = null;
        await refreshChanges();
        toast(`Deleted "${name}".`);
        go(`module=${t.module}`);
      } catch (e) {
        dlg.close();
        failed("Could not delete", e);
        if (e instanceof ConflictError) openTerm(t.iri);
      }
    } }, "Delete");
    dlg.replaceChildren(h("h2", {}, `Delete "${name}"?`),
      h("p", {}, !original ? "It is new in your changes, so this removes it completely."
        : B.kind === "github" ? "The term is removed in your changes. Until they are accepted, Undo in Your changes brings it back."
        : "The term's file is removed from your project folder. Until you commit, Undo in Your changes brings it back."),
      h("div", { class: "ed-actions" }, del, close("Cancel")));
  }
  if (!dlg.open) dlg.showModal();
}

// -- form widgets --------------------------------------------------------------------------------------

function chips(form, lang, ro, key = "synonyms", what = "Other names") {
  return chipList((form[key] ||= {})[lang] ||= [], { ro, label: `${what} (${langName(lang)})` });
}

/** One control for several values, everywhere: a chip each, added with Enter (or ; or ,), removed with its × or
 * Backspace; a pasted text is split at `split`. `list` is changed in place, then `onchange` runs (markDirty, for the open form). `tidy` turns what
 * was typed into the value to keep, or "" with `invalid` saying why it can't be kept (it stays in the box). */
function chipList(list, { ro = false, label, placeholder = "Type a name and press Enter", onchange = markDirty, tidy = (v) => v, invalid = "", split = /;/ } = {}) {
  const box = h("div", { class: "ed-chips" });
  const why = h("span", { class: "ed-chip-why", role: "status" });
  const input = h("input", { type: "text", disabled: ro, placeholder: list.length ? "" : placeholder, "aria-label": label, autocomplete: "off",
    onkeydown: (e) => {
      if ((e.key === "Enter" || e.key === ";" || e.key === ",") && input.value.trim()) {
        e.preventDefault();
        add(input.value);
      } else if (e.key === "Backspace" && !input.value && list.length) {
        list.pop();
        draw();
        onchange();
      }
    },
    oninput: () => { if (why.textContent) { why.textContent = ""; input.removeAttribute("aria-invalid"); } },
    onblur: () => { if (input.value.trim()) add(input.value, false); } });
  function add(v, focus = true) {
    const bad = [];
    for (const part of v.split(split).map((x) => x.trim()).filter(Boolean)) {
      const value = tidy(part);
      if (!value) bad.push(part);
      else if (!list.includes(value)) list.push(value);
    }
    input.value = bad.join("; ");
    why.textContent = bad.length ? `${bad.join(", ")}: ${invalid}` : "";
    if (bad.length) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
    draw();
    onchange();
    if (focus) input.focus();
  }
  function draw() {
    input.placeholder = list.length ? "" : placeholder;
    box.replaceChildren(...list.map((s, i) => h("span", { class: "ed-chip" }, s,
      ro ? null : h("button", { type: "button", "aria-label": `Remove ${s}`, onclick: () => { list.splice(i, 1); draw(); onchange(); } }, "×"))), input, why);
  }
  draw();
  return box;
}

/** The usage rules of a term in one language: one text each, with its length, and patterns to start from. */
const USAGE_PATTERNS = [
  ["Use … , not … , for …", (n) => `Use ${n}, not …, for …, because ….`],
  ["Count … , not … , for …", (n) => `Count ${n}, not …, for …, because ….`],
  ["… must not …", (n) => `${n} must not be …, because ….`],
  ["If someone asks about … , ask …", (n) => `If someone asks about '…' without saying which, ask whether they mean ${n} or ….`],
];
function usageRules(form, lang, ro) {
  return textList(form, "usage", lang, ro, { what: "usage rule", limit: LIMITS.usageRule, aim: 150, patterns: USAGE_PATTERNS });
}

/** Examples of the term in use, one text each (skos:example), in one language. */
/** A term's sources: one row each, a text or a web address (saved as a link). An unchanged one stays as the file
 * has it; a changed one is a link when it is a web address. */
function sourceList(form, ro) {
  const box = h("div", { class: "ed-sources" });
  const draw = (focus = -1) => {
    box.replaceChildren(...[...form.sources.map((src, i) => h("div", { class: "ed-source-row" },
      h("input", { class: "ed-input", value: src.value, disabled: ro, name: "source", "aria-label": `Source ${i + 1}`, placeholder: "ISO 445:2013, or https://…",
        oninput: (e) => { src.value = e.target.value; src.iri = isWebAddress(e.target.value); markDirty(); } }),
      ro ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": `Remove source ${i + 1}`, onclick: () => { form.sources.splice(i, 1); draw(); markDirty(); } }, "Remove"))),
    ro ? null : h("button", { class: "ed-btn", type: "button", onclick: () => { form.sources.push({ value: "", iri: false, lang: "" }); draw(form.sources.length - 1); markDirty(); } }, "+ Add source")].filter(Boolean));
    if (focus >= 0) box.querySelectorAll("input[name=source]")[focus]?.focus();
  };
  draw();
  return box;
}

/** The notes of a form, by who reads them: [form key, heading, one of them, hint]. */
const NOTE_KINDS = [
  ["history", "History", "history note", "What it used to mean or be called, and when that changed, such as \"Called skid until 2021.\" Shown on its page, under History."],
  ["notes", "Notes", "note", "Anything else readers should know that isn't its definition, scope or a usage rule. Shown on its page."],
  ["editorial", "Notes for editors", "note for editors", "Questions and to-dos for the people who keep the vocabulary. Shown here and in reviews, not on the website."],
];

/** The Notes section of a term's form: history notes (from the thesaurus stage, or when it has some), notes,
 * notes for editors, and its change notes, read-only (Git records changes; the file keeps them). */
function notesSection(form, lang, ro) {
  const changes = form.changeNotes || [];
  const fields = NOTE_KINDS.map(([key, title, what, hint]) => {
    const has = (form[key][lang] || []).length > 0;
    if (ro && !has) return null;
    if (key === "history" && !has && !atStage(form.module, "thesaurus")) return null;
    return h("div", { class: "ed-field", dataset: { field: key } }, h("span", {}, title), h("span", { class: "ed-hint" }, hint),
      textList(form, key, lang, ro, { what }));
  });
  if (!fields.some(Boolean) && !changes.length) return null;
  return h("section", { class: "ed-section" }, h("h2", {}, "Notes"), ...fields,
    changes.length ? h("div", { class: "ed-field" }, h("span", {}, "Change notes"),
      h("span", { class: "ed-hint" }, "From the file. Git records changes now, so these can't be edited here."),
      h("ul", { class: "ed-change-notes" }, changes.map((x) => h("li", {}, x)))) : null);
}

/** A term's notes in another language: only the kinds it has there (notes are rarely translated). */
function otherNotes(form, lang, ro) {
  return NOTE_KINDS.filter(([key]) => (form[key][lang] || []).length).map(([key, title, what]) =>
    h("div", { class: "ed-field" }, h("span", {}, title), textList(form, key, lang, ro, { what })));
}

function exampleList(form, lang, ro) {
  return textList(form, "examples", lang, ro, { what: "example", limit: LIMITS.example, aim: 150 });
}

/** A list of short texts of a form, one box each (usage rules, examples): `form[key][lang]`, with each one's
 * length (`aim`: where it gets long, `limit`: the most), Remove, + Add, and optionally patterns to start from. */
function textList(form, key, lang, ro, { what, limit, aim, patterns = null }) {
  const list = ((form[key] ||= {})[lang] ||= []);
  const box = h("div", { class: "ed-usage" });
  const rows = h("ol", { class: "ed-usage-rules" });
  const counter = (x) => {
    if (!limit) return ["", ""]; // notes: no length to keep to
    const n = length(x.trim());
    return [`${n} / ${limit}`, n > limit ? "over" : n > aim ? "long" : ""];
  };
  const title = what[0].toUpperCase() + what.slice(1);
  const draw = (focus = -1) => {
    rows.replaceChildren(...list.map((value, i) => {
      const [words, cls] = counter(value);
      const count = h("span", { class: `ed-usage-count ${cls}`, "aria-live": "polite" }, words);
      const area = h("textarea", { class: "ed-input", rows: 2, disabled: ro, lang, name: `${key}-${lang}-${i}`, "aria-label": `${title} ${i + 1} (${langName(lang)})`,
        oninput: (e) => { list[i] = e.target.value; const [w, c] = counter(e.target.value); count.textContent = w; count.className = `ed-usage-count ${c}`; markDirty(); } }, value);
      return h("li", {}, area, h("span", { class: "ed-usage-meta" }, count,
        ro ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": `Remove ${what} ${i + 1}`, onclick: () => { list.splice(i, 1); draw(); markDirty(); } }, "Remove")));
    }));
    if (focus >= 0) rows.querySelectorAll("textarea")[focus]?.focus();
    // The most the rules for terms allow (in all languages together): + Add goes at that many.
    const max = (V.rules[key] || {}).max ?? null;
    const adder = box.querySelector(":scope > .ed-usage-add");
    if (adder) adder.hidden = max !== null && Object.values(form[key]).flat().length >= max;
  };
  const add = (value = "") => { list.push(value); draw(list.length - 1); markDirty(); };
  const name = () => (form.labels[lang] || form.labels[S.defaultLanguage] || "…").trim() || "…";
  draw();
  box.append(rows);
  if (!ro) box.append(h("div", { class: "ed-usage-add" },
    h("button", { class: "ed-btn", type: "button", onclick: () => add() }, `+ Add ${what}`),
    patterns ? h("select", { "aria-label": `Start a ${what} from a pattern`, onchange: (e) => { const p = patterns[+e.target.value]; e.target.value = ""; if (p) add(p[1](name())); } },
      h("option", { value: "" }, "Start from a pattern…"), patterns.map(([label], i) => h("option", { value: String(i) }, label))) : null));
  draw();
  return box;
}

/** A term's other names, definitions or scope notes in one language (form.extra: from a file, since the form
 * has one box for them): one box each, with what to do about them. Vocabulary.checkExtra's message, at this
 * box, says why it is there. Join puts them all in the field; "Use as …" swaps one with the field's; a name can
 * become a synonym, a definition or scope note a note. */
const EXTRA_WORDS = { labels: ["name", "names"], definitions: ["definition", "definitions"], scopeNotes: ["scope note", "scope notes"] };
function extraTexts(form, key, lang, ro) {
  // Several allowed (the rules for terms): the others are a list, with + Add, and no warning.
  const rule = V.rules[key];
  const several = !rule.single;
  const list = form.extra?.[key]?.[lang] || [];
  if (!list.length && (!several || ro)) return null;
  const [one, many] = EXTRA_WORDS[key];
  // Redraw, keeping the section open: it opened by itself for the warning, which is now gone.
  const again = (focus) => {
    renderForm();
    markDirty();
    const box = document.querySelector(`.ed-form [name="${key}-${lang}"]`);
    for (let d = box?.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true;
    if (focus) box?.focus();
  };
  const take = (i) => {
    const [x] = list.splice(i, 1);
    if (!list.length) delete form.extra[key][lang];
    return (x || "").trim();
  };
  const where = lang ? langName(lang) : "no language";
  const rows = list.map((value, i) => {
    const props = { class: "ed-input", disabled: ro, name: `${key}-${lang}-more-${i}`, lang: lang || null, "aria-label": `Another ${one} (${where})`,
      oninput: (e) => { list[i] = e.target.value; markDirty(); } };
    const input = key === "labels" ? h("input", { ...props, value }) : h("textarea", { ...props, rows: 2 }, value);
    const act = (label, run) => h("button", { class: "ed-btn link", type: "button", onclick: run }, label);
    if (several) {
      return h("div", { class: "ed-extra-row" }, input, ro ? null : h("span", { class: "ed-extra-actions" },
        act("Move to notes", () => { const x = take(i); if (x) ((form.notes ||= {})[lang] ||= []).push(x); again(); }),
        act("Remove", () => { take(i); again(); })));
    }
    return h("div", { class: "ed-extra-row" }, input, ro ? null : h("span", { class: "ed-extra-actions" },
      act(key === "labels" ? "Use as the name" : `Use as the ${one}`, () => {
        const mine = form[key][lang] || "";
        form[key][lang] = list[i];
        list[i] = mine;
        if (!mine.trim()) take(i);
        again(true);
      }),
      key === "labels"
        ? act("Make it a synonym", () => { const x = take(i); const syn = ((form.synonyms ||= {})[lang] ||= []); if (x && !syn.includes(x)) syn.push(x); again(); })
        : act("Move to notes", () => { const x = take(i); if (x) ((form.notes ||= {})[lang] ||= []).push(x); again(); }),
      act("Delete", () => { take(i); again(); })));
  });
  if (several) {
    const total = Object.keys({ ...form[key], ...(form.extra?.[key] || {}) }).reduce((n, l) => n + textsOf(form, key, l).filter((x) => x.trim()).length, 0);
    const add = ro || (rule.max !== null && total >= rule.max) ? null : h("button", { class: "ed-btn", type: "button", onclick: () => {
      (((form.extra ||= {})[key] ||= {})[lang] ||= []).push("");
      renderForm();
      markDirty();
      const box = document.querySelector(`.ed-form [name="${key}-${lang}-more-${form.extra[key][lang].length - 1}"]`);
      for (let d = box?.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true; // as again()
      box?.focus();
    } }, `+ Add ${one}`);
    return h("div", { class: "ed-field ed-several", dataset: { field: `extra-${key}-${lang}` } }, ...rows, add);
  }
  const join = ro || key === "labels" ? null : h("button", { class: "ed-btn", type: "button", onclick: () => {
    form[key][lang] = [form[key][lang] || "", ...list].map((x) => x.trim()).filter(Boolean).join(" ");
    delete form.extra[key][lang];
    again(true);
  } }, "Join into one");
  return h("div", { class: "ed-field ed-extra", dataset: { field: `extra-${key}-${lang}` } },
    h("span", {}, `More ${many} (${where})`), ...rows, join);
}

/** What a term's file says about it that the form has no field for, in words (form.kept: a definition with a
 * source of its own, a text with a datatype, a second status, …): saved as it is. */
const KEPT_NAMES = {
  [NS.skos + "prefLabel"]: "Name", [NS.skos + "altLabel"]: "Other name", [NS.skos + "hiddenLabel"]: "Search-only name",
  [NS.skos + "definition"]: "Definition", [NS.skos + "scopeNote"]: "Scope note", [NS.skos + "example"]: "Example",
  [NS.skos + "note"]: "Note", [NS.skos + "historyNote"]: "History note", [NS.skos + "editorialNote"]: "Note for editors",
  [NS.cmnsav + "usageNote"]: "Usage rule", [NS.dcterms + "source"]: "Source", [NS.dcat + "contactPoint"]: "Expert",
  [NS.skos + "broader"]: "Broader term", [NS.skos + "related"]: "Related term", [NS.skos + "topConceptOf"]: "Top term of",
  [NS.adms + "status"]: "Status", [NS.owl + "deprecated"]: "Deprecated", [NS.dcterms + "isReplacedBy"]: "Replaced by",
  [NS.skos + "notation"]: "Code", [NS.rdfs + "seeAlso"]: "See also",
};
function keptWords([, p, o], triples) {
  const name = KEPT_NAMES[p.v] || LINK_KINDS[p.v] || p.v;
  const iriName = (v) => (V.terms.has(v) ? V.label(v) : O.items.has(v) ? O.name(v) : v);
  if (o.t === "lit") return `${name}: "${o.v}"${o.lang ? ` (${langName(o.lang)})` : o.dt ? ` (${o.dt.replace(/^.*[#/]/, "")})` : ""}`;
  if (o.t === "iri") return `${name}: ${iriName(o.v)}`;
  // A note as a thing of its own (SKOS Primer 4.2): its text in rdf:value, with more about it (source, date).
  const value = triples.find(([s, q]) => s.t === "bnode" && s.v === o.v && q.v === NS.rdf + "value")?.[2];
  return value && value.t === "lit" ? `${name}: "${value.v}"${value.lang ? ` (${langName(value.lang)})` : ""}, with more about it in the file`
    : `${name}: a description of its own, in the file`;
}
function keptSection(form, triples) {
  if (!form.kept || !form.kept.length) return null;
  return h("section", { class: "ed-section" }, h("h2", {}, "Other facts"),
    h("p", { class: "ed-hint" }, "Statements this form has no field for, in words. They are saved as they are; change them in the file."),
    h("ul", { class: "ed-kept" }, form.kept.map((k) => h("li", {}, keptWords(k, triples)))));
}

/** Other terms whose scope note or usage rules set them apart from this one, while this one doesn't name them
 * (the check one-sided-contrast): each with "Draft the matching note", which starts a usage rule here. */
function matchingNotes(form, lang) {
  let found;
  try { found = oneSided(termTexts(V, O)).filter((x) => x.to === form.iri); } catch { return null; }
  const mine = (form.usage[lang] || []).join(" ") + " " + (form.scopeNotes[lang] || "");
  found = found.filter((x) => !mine.toLowerCase().includes(V.label(x.from, lang).toLowerCase()));
  if (!found.length) return null;
  const box = h("div", { class: "ed-matching" });
  const draw = () => box.replaceChildren(...found.map((x) => {
    const other = V.label(x.from, lang);
    return h("p", { class: "ed-hint" }, `${whereWords(x.field, other)[0].toUpperCase()}${whereWords(x.field, other).slice(1)} sets ${other} apart from this term, but this term doesn't name ${other}. `,
      h("button", { class: "ed-btn link", type: "button", onclick: () => {
        (form.usage[lang] ||= []).push(`Use ${form.labels[lang] || V.label(form.iri, lang)}, not ${other}, for …, because ….`);
        found = found.filter((y) => y !== x);
        renderForm(); markDirty();
      } }, "Draft the matching note"));
  }));
  draw();
  return box;
}

/** Choose terms (broader, related, replacedBy), or classes and properties (`source`), by typing part of
 * their name. Classes and properties of other ontologies can be given as prefix:name or a full IRI. It
 * leaves out the entity it is for (`self`): by default the one open in the editor; a box of another form,
 * such as the new term of the Add a term panel, says its own ("" for one not made yet). */
const CREATE = "\u0000create"; // the picker's "+ Add …" option
function picker(form, key, { single = false, ro = false, source = SOURCES.term, onchange = null, repeat = false, max = null, self: own = null } = {}) {
  const box = h("div", { class: "ed-chips" });
  const values = () => (single ? (form[key] ? [form[key]] : []) : form[key]);
  const input = h("input", { type: "text", disabled: ro, placeholder: source.placeholder, autocomplete: "off", role: "combobox", "aria-autocomplete": "list", "aria-expanded": "false" });
  const menu = h("ul", { class: "ed-suggest", role: "listbox", hidden: true });
  let hits = [];
  let active = 0;
  function set(list) {
    if (single) form[key] = list[0] || "";
    else form[key] = list;
    draw();
    if (onchange) onchange();
    else markDirty();
  }
  function pick(iriValue) {
    if (iriValue === CREATE) {
      const typed = input.value.trim();
      closeMenu();
      input.value = "";
      return quickAdd({ module: editor.form.module, name: typed, onAdded: (made) => { pick(made); } });
    }
    if (repeat || !values().includes(iriValue)) set(single ? [iriValue] : [...values(), iriValue]);
    input.value = "";
    closeMenu();
    input.focus();
  }
  function closeMenu() {
    menu.hidden = true;
    markActive(input, menu, -1);
  }
  function suggest() {
    const self = own !== null ? own : editor ? editor.form.iri || (editor.onto ? S.ontologyNs : S.baseIri) + editor.id : "";
    hits = source.find(input.value).filter((i) => (repeat || i !== self) && (repeat || !values().includes(i)));
    // A term that doesn't exist yet can be made from here, in a short panel, and is linked at once.
    const typed = input.value.trim();
    const creatable = source === SOURCES.term && canWrite && !ro && editor && !editor.onto && typed.length > 1 && !box.closest(".ed-panel")
      && !hits.some((i) => V.label(i).toLowerCase() === typed.toLowerCase());
    if (creatable) hits = [...hits, CREATE];
    active = 0;
    menu.replaceChildren(...hits.map((i, n) => h("li", { role: "option", class: [n === active ? "active" : "", i === CREATE ? "ed-create" : ""].join(" ").trim() || null,
      onmousedown: (e) => { e.preventDefault(); pick(i); } },
      i === CREATE ? [`+ Add "${typed}"`, h("small", {}, `as a new term in ${moduleTitle(editor.form.module)}`)] : [source.label(i), h("small", {}, source.sub(i) || "")])));
    menu.hidden = !hits.length;
    markActive(input, menu, active);
  }
  input.addEventListener("input", suggest);
  input.addEventListener("blur", () => setTimeout(closeMenu, 100));
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!hits.length) return;
      e.preventDefault();
      active = (active + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length;
      markActive(input, menu, active);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (hits[active]) pick(hits[active]);
      else if (source.expand && source.expand(input.value)) pick(source.expand(input.value));
    } else if (e.key === "Escape") closeMenu();
    else if (e.key === "Backspace" && !input.value && values().length) set(values().slice(0, -1));
  });
  function draw() {
    const terms = source === SOURCES.term && isShell();
    box.replaceChildren(...values().map((i, n) => h("span", { class: "ed-chip" },
      terms && V.terms.has(i) ? h("span", { class: `ed-dot s-${V.terms.get(i).status || "none"}`, title: V.terms.get(i).status || "", "aria-hidden": "true" }) : null,
      source.href(i) ? h("a", { href: source.href(i), title: terms ? "Have a look beside the form; with Ctrl or ⌘, go there" : null,
        onclick: terms ? (e) => { if (!(e.metaKey || e.ctrlKey || e.shiftKey) && peek(values(), n)) e.preventDefault(); } : null }, source.label(i)) : source.label(i),
      ro ? null : h("button", { type: "button", "aria-label": `Remove ${source.label(i)}`, onclick: () => set(values().filter((_, m) => m !== n)) }, "×"))),
    ...((single && values().length) || (max !== null && values().length >= max) ? [] : [input]), menu);
  }
  draw();
  box.redraw = draw; // after a change made elsewhere, such as a one-click fix
  return box;
}

// -- the table ---------------------------------------------------------------------------------------

const TABLE_PAGE = 200; // rows of the table view drawn at a time
const BOARD_PAGE = 50; // cards per board column drawn at a time

function renderTable(moduleId) {
  renderTree();
  const m = S.modules.find((x) => x.id === moduleId);
  const lang = S.defaultLanguage;
  const order = [];
  const walk = (i, depth) => {
    if (order.some((o) => o.iri === i)) return;
    order.push({ iri: i, depth });
    for (const k of V.childrenOf(i)) if (V.terms.get(k).module === moduleId) walk(k, depth + 1);
  };
  V.roots(moduleId).forEach((r) => walk(r, 0));
  const names = [...V.terms.values()].map((t) => V.label(t.iri));
  const datalist = h("datalist", { id: "ed-term-names" }, [...new Set(names)].sort().map((n) => h("option", { value: n })));
  const rows = [];
  const ro = !canWrite;
  const saveBtn = h("button", { class: "ed-btn primary", type: "button", onclick: saveRows }, "Save changes");
  const status = h("span", { class: "ed-status", role: "status" });
  const updateBtn = () => {
    const n = rows.filter((r) => r.dirty).length;
    if (n && status.textContent === NOTHING_TO_SAVE) status.textContent = "";
    saveBtn.textContent = n ? `Save ${n} change${n > 1 ? "s" : ""}` : "Save changes";
    editor = n ? { dirty: true, form: { labels: { [lang]: `${n} row(s) in the table` } } } : null;
  };
  // A big module's rows are drawn 200 at a time (5,000 at once took seconds): rows that were never
  // shown can't have changed, so saving only looks at the drawn ones.
  const makeRow = ({ iri: i, depth }) => {
    const t = V.terms.get(i);
    const values = {
      label: t.labels[lang] || "",
      synonyms: V.toForm(i, V.files.get(t.path).triples, moduleId).synonyms[lang]?.join("; ") || "",
      definition: t.definition,
      broader: t.broader.map((b) => V.label(b)).join("; "),
      status: t.status,
    };
    const row = { iri: i, t, values: { ...values }, start: values, dirty: false, tr: null, msg: h("div", { class: "ed-row-msg" }) };
    const edit = (k) => (e) => { row.values[k] = e.target.value; row.dirty = JSON.stringify(row.values) !== JSON.stringify(row.start); row.tr.classList.toggle("dirty", row.dirty); updateBtn(); };
    const cell = (k, opts = {}) => opts.long
      ? h("textarea", { rows: 2, disabled: ro || !t.editable, oninput: edit(k), "aria-label": `${k} of ${V.label(i)}` }, values[k])
      : h("input", { value: values[k], disabled: ro || !t.editable, oninput: edit(k), list: opts.list || null, "aria-label": `${k} of ${V.label(i)}` });
    row.tr = h("tr", {},
      h("td", { style: `padding-left:${6 + depth * 16}px` }, h("a", { href: `#term=${encodeURIComponent(t.id)}`, title: "Open in the form" }, "✎"), " ", cell("label")),
      h("td", {}, cell("synonyms")),
      h("td", { style: "width:36%" }, cell("definition", { long: true })),
      h("td", {}, cell("broader", { list: "ed-term-names" })),
      h("td", {}, h("select", { disabled: ro || !t.editable, onchange: edit("status"), "aria-label": `status of ${V.label(i)}` }, Object.keys(S.statuses).map((k) => h("option", { value: k, selected: k === values.status }, k)))),
      );
    row.tr.lastChild.append(row.msg);
    rows.push(row);
    return row.tr;
  };
  const tbody = h("tbody", {});
  const moreBox = h("p", { class: "ed-more" });
  const showMore = (n = TABLE_PAGE) => {
    tbody.append(...order.slice(rows.length, rows.length + n).map(makeRow));
    const left = order.length - rows.length;
    moreBox.replaceChildren(...(left ? [
      h("span", { class: "muted" }, `Showing ${rows.length.toLocaleString("en")} of ${order.length.toLocaleString("en")} terms. `),
      h("button", { class: "ed-btn", type: "button", onclick: () => showMore() }, `Show ${Math.min(left, TABLE_PAGE)} more`), " ",
      h("a", { href: "#" + facetHash({ title: `${m.title}: all terms`, filters: { module: [moduleId] } }) }, "Find and filter instead")] : []));
  };
  showMore();

  async function saveRows() {
    const todo = rows.filter((r) => r.dirty);
    if (!todo.length) { status.textContent = NOTHING_TO_SAVE; return; }
    saveBtn.disabled = true;
    let ok = 0;
    for (const [n, r] of todo.entries()) {
      status.textContent = `Saving ${n + 1} of ${todo.length}…`;
      r.msg.textContent = "";
      r.tr.classList.remove("failed");
      try {
        const live = await B.read(r.t.path);
        const file = live ? live.text : V.files.get(r.t.path).text;
        V.setFile(r.t.path, file);
        const parsed = V.files.get(r.t.path);
        const form = V.toForm(r.iri, parsed.triples, moduleId);
        const before = clone(form);
        form.labels[lang] = r.values.label.trim();
        form.synonyms[lang] = r.values.synonyms.split(";").map((x) => x.trim()).filter(Boolean);
        form.definitions[lang] = r.values.definition.trim();
        form.status = r.values.status;
        const broader = [];
        for (const name of r.values.broader.split(";").map((x) => x.trim()).filter(Boolean)) {
          const hit = [...V.terms.values()].find((t) => V.label(t.iri).toLowerCase() === name.toLowerCase());
          if (!hit) throw new Error(`Unknown broader term "${name}".`);
          broader.push(hit.iri);
        }
        form.broader = broader;
        const errors = V.check(form, r.t.id).filter((p) => p.level === "error");
        if (errors.length) throw new Error(errors.map((p) => p.message).join(" "));
        const text = V.write(V.applyForm(parsed.triples, form), parsed.prefixes);
        if (text !== file) {
          await B.write(r.t.path, text, live ? live.sha : null, `Change ${Vocabulary.describe(before, form) || "details"} of "${form.labels[lang]}"`);
          V.setFile(r.t.path, text);
        }
        r.dirty = false;
        r.start = { ...r.values };
        r.tr.classList.remove("dirty");
        ok++;
      } catch (e) {
        r.tr.classList.add("failed");
        r.msg.textContent = e.message;
      }
    }
    status.textContent = ok === todo.length ? `Saved ${ok} change${ok === 1 ? "" : "s"}.` : `Saved ${ok} of ${todo.length}; see the rows marked red.`;
    saveBtn.disabled = false;
    updateBtn();
    await refreshChanges();
  }

  editor = null;
  $("#ed-content").replaceChildren(
    moduleHead(moduleId, "table", "Edit several terms at once. Separate several synonyms or broader terms with semicolons."),
    datalist,
    h("div", { class: "ed-table-wrap" }, h("table", { class: "ed-table" },
      h("thead", {}, h("tr", {}, ["Name", "Other names", "Definition", "Broader term", "Status"].map((x) => h("th", {}, x)))), tbody)),
    moreBox,
    ro ? h("p", { class: "muted" }, "Viewing only.") : h("div", { class: "ed-actions" }, saveBtn, status),
    sheetSection(moduleId));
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

/** Save a view (views/<name>.json, facets.js viewText): `fields` is what it keeps ({filters, query},
 * {connections} or {map}). options: path (update this view), title, what (what it keeps, in words),
 * placeholder, after(path, title). */
function saveViewDialog(fields, { path = null, title = "", what = "this", placeholder = "", after = () => {} } = {}) {
  const update = !!path && views.has(path);
  const name = h("input", { class: "ed-input", value: title, placeholder, "aria-label": "Name of the view" });
  const about = h("input", { class: "ed-input", value: (update ? readView(views.get(path))?.description : "") || "", "aria-label": "What it is for (optional)" });
  const err = h("p", { class: "ed-error", role: "alert" });
  const ok = h("button", { class: "ed-btn primary", type: "submit" }, update ? "Update the view" : "Save the view");
  dialog(h("form", { onsubmit: async (e) => {
    e.preventDefault();
    const t = name.value.trim();
    if (!t) { err.textContent = "Give the view a name."; return; }
    const target = update ? path : viewPath(t, new Set(views.keys()));
    const text = viewText({ title: t, description: about.value, ...fields });
    ok.disabled = true;
    try {
      const live = await B.read(target);
      if (live && !update) throw new Error("A view with that name was just saved by someone else. Choose another name.");
      await B.write(target, text, live ? live.sha : null, `${update ? "Update" : "Save"} the view "${t}"`);
      views.set(target, text);
      $("#ed-dialog").close();
      await refreshChanges();
      toast(update ? "View updated." : "View saved. Everyone working on the project gets it with your changes.");
      after(target, t);
    } catch (ex) {
      err.textContent = ex.message;
      ok.disabled = false;
    }
  } },
  h("h2", {}, update ? "Update this view" : "Save as a view"),
  h("p", { class: "small muted" }, `A view keeps ${what} under a name, as a file in the project (`, h("code", {}, update ? path : "views/…"), "), so everyone working on it can use it. It is reviewed with your other changes."),
  h("label", { class: "ed-field" }, h("span", {}, "Name"), name),
  h("label", { class: "ed-field" }, h("span", {}, "What it is for ", h("span", { class: "muted" }, "(optional)")), about),
  err, h("div", { class: "ed-actions" }, ok, closeButton())));
  name.focus();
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

/** Merge the open term into another: it is deprecated, and everything that pointed to it points to the other. */
function askMerge() {
  if (!editor || editor.form.isNew) return;
  if (editor.dirty) return saveFirst();
  const from = editor.form.iri;
  const name = V.label(from);
  const choice = { into: "" };
  const summary = h("div", {});
  const go_ = h("button", { class: "ed-btn primary", type: "button", disabled: true }, "Merge");
  let plan = null;
  const update = () => {
    plan = choice.into ? mergePlan(V, from, choice.into) : null;
    go_.disabled = !plan || plan.problems.length > 0;
    if (!plan) return summary.replaceChildren();
    if (plan.problems.length) return summary.replaceChildren(h("ul", { class: "ed-problems" }, plan.problems.map((p) => h("li", { class: "error" }, p))));
    const into = V.label(choice.into);
    const others = plan.moved.filter((x) => V.terms.has(x) || O.items.has(x)).map((x) => (V.terms.has(x) ? V.label(x) : O.name(x)));
    summary.replaceChildren(h("ul", {},
      h("li", {}, `"${name}" becomes deprecated, replaced by "${into}". Its page stays, so links to it keep working.`),
      ...dataLines(from, into),
      plan.names.length ? h("li", {}, `"${into}" gets its names: ${plan.names.join(", ")}.`) : null,
      others.length ? h("li", {}, `${others.length === 1 ? "1 term or class" : `${others.length} terms or classes`} that referred to "${name}" now refer to "${into}": ${others.slice(0, 8).join(", ")}${others.length > 8 ? ", …" : ""}.`) : null,
      groupsLine(plan.groups, into)),
      h("p", { class: "small muted" }, `Its definition and other fields stay on "${name}"; copy what is worth keeping to "${into}" first.`));
  };
  go_.addEventListener("click", async () => {
    busy(go_, "Merging…");
    if (await commitAll(plan.changes, `Merge "${name}" into "${V.label(choice.into)}"`, `Merged "${name}" into "${V.label(choice.into)}".`)) go(`term=${encodeURIComponent(V.terms.get(choice.into).id)}`);
  });
  const source = { ...SOURCES.term, find: (q) => SOURCES.term.find(q).filter((i) => i !== from) };
  dialog(h("h2", {}, `Merge "${name}" into another term`),
    h("p", {}, "Use this when two terms mean the same thing. Choose the term to keep:"),
    picker(choice, "into", { single: true, source, onchange: update }), summary,
    h("div", { class: "ed-actions" }, go_, closeButton()));
}

/** Add terms (IRIs; the table view's rows as filtered) to a group: one there is, or a new one with them. */
function askAddToGroup(terms) {
  const choice = { group: "" };
  const say = h("p", { class: "muted small" });
  const go_ = h("button", { class: "ed-btn primary", type: "button", disabled: true }, "Add");
  const update = () => {
    const x = V.groups.get(choice.group);
    const fresh = x ? terms.filter((v) => !x.members.includes(v)) : [];
    go_.disabled = !x || !fresh.length;
    say.textContent = !x ? "" : fresh.length ? `${fresh.length} of the ${terms.length} terms aren't in "${V.groupName(x.iri)}" yet${x.ordered ? "; they go at the end of its order" : ""}.`
      : `They are all in "${V.groupName(x.iri)}" already.`;
  };
  go_.addEventListener("click", async () => {
    const x = V.groups.get(choice.group);
    const fresh = terms.filter((v) => !x.members.includes(v));
    const changes = V.groupFileChanges([[x.iri, (triples) => changeMembers(triples, x.iri, (ms) => [...ms, ...fresh])]]);
    busy(go_, "Adding…");
    if (await commitAll(changes, `Add ${fresh.length} term${fresh.length === 1 ? "" : "s"} to the group "${V.groupName(x.iri)}"`, `Added ${fresh.length} term${fresh.length === 1 ? "" : "s"} to "${V.groupName(x.iri)}".`)) go(`group=${encodeURIComponent(x.id)}&read`);
  });
  const module = V.terms.get(terms[0])?.module || S.modules[0]?.id;
  dialog(h("h2", {}, `Add ${terms.length === 1 ? "a term" : `${terms.length} terms`} to a group`),
    ...(V.groups.size ? [h("p", { class: "ed-label" }, "Group"), picker(choice, "group", { single: true, source: SOURCES.group, onchange: update }), say] : [h("p", {}, "There are no groups yet.")]),
    h("div", { class: "ed-actions" }, V.groups.size ? go_ : null,
      h("button", { class: "ed-btn", type: "button", onclick: () => { $("#ed-dialog").close(); groupSeed = [...terms]; go(`newgroup=${encodeURIComponent(module)}`); } }, "New group with them…"),
      closeButton()));
  $("#ed-dialog .ed-chips input")?.focus();
}

/** For the deprecate and merge dialogs: the groups a term is in, and what happens to them. */
function groupsLine(groups, into) {
  if (!groups || !groups.length) return null;
  const names = groups.map((g) => `"${V.groupName(g)}"`).join(", ");
  return into ? h("li", {}, `In its group${groups.length === 1 ? "" : "s"} (${names}), "${into}" takes its place.`)
    : h("li", { class: "warning" }, `It stays in its group${groups.length === 1 ? "" : "s"} (${names}) until someone takes it out or says what replaces it.`);
}

/** For the deprecate and merge dialogs: the data that still uses the entity, and what its team is told. */
function dataLines(from, into) {
  return usesOf(dataUse, from).map((u) => h("li", { class: "warning" }, `${usedBy(u)} still use${u.count === 1 ? "s" : ""} it. `,
    into ? `The data team is told to use "${into}" when it next pulls the digest.` : "Say what replaces it, so the data team knows what to use instead."));
}

/** Deprecate or withdraw the open term: why, what replaces it, and what happens to what points to it. */
function askDeprecate() {
  if (!editor || editor.form.isNew) return;
  if (editor.dirty) return saveFirst();
  const from = editor.form.iri;
  const name = V.label(from);
  const choice = { into: "", status: "deprecated" };
  const reason = h("textarea", { class: "ed-input", rows: 2, placeholder: "Why, in a sentence: it shows on its page" });
  const summary = h("div", {});
  const go_ = h("button", { class: "ed-btn primary", type: "button" }, "Deprecate");
  let plan = null;
  const nameOf = (x) => (V.terms.has(x) ? V.label(x) : O.items.has(x) ? O.name(x) : x);
  const update = () => {
    plan = deprecatePlan(V, from, { into: choice.into, status: choice.status, reason: reason.value, today: new Date().toISOString().slice(0, 10) });
    go_.textContent = choice.status === "withdrawn" ? "Withdraw" : "Deprecate";
    go_.disabled = plan.problems.length > 0;
    if (plan.problems.length) return summary.replaceChildren(h("ul", { class: "ed-problems" }, plan.problems.map((p) => h("li", { class: "error" }, p))));
    const into = choice.into ? V.label(choice.into) : "";
    const down = plan.moved.filter((m) => m.how === "broader").map((m) => nameOf(m.s));
    const rel = plan.moved.filter((m) => m.how === "related").map((m) => nameOf(m.s));
    const other = plan.moved.filter((m) => m.how === "other").map((m) => nameOf(m.s));
    const ups = (V.terms.get(from).broader || []).map((b) => V.label(b));
    const few = (xs) => `${xs.slice(0, 6).join(", ")}${xs.length > 6 ? ", …" : ""}`;
    summary.replaceChildren(h("ul", {},
      h("li", {}, `"${name}" becomes ${choice.status}${into ? `, replaced by "${into}"` : ""}. Its page stays, so links to it keep working; it says to use ${into ? `"${into}"` : "other terms"} instead.`),
      ...dataLines(from, into),
      down.length ? h("li", {}, `Its narrower terms (${few(down)}) go ${into ? `under "${into}"` : ups.length ? `up to ${ups.map((u) => `"${u}"`).join(" and ")}` : "to the top of the module"}.`) : null,
      rel.length ? h("li", {}, into ? `Terms related to it (${few(rel)}) are related to "${into}" instead.` : `Terms related to it lose that link: ${few(rel)}.`) : null,
      other.length ? h("li", {}, `Others that referred to it now refer to "${into}": ${few(other)}.`) : null,
      groupsLine(plan.groups, into),
      plan.kept.length ? h("li", { class: "warning" }, `Still point to it, to check yourself: ${few([...new Set(plan.kept.map((k) => (O.items.has(k.s) ? `the ${what(O.items.get(k.s).kind)} ${O.name(k.s)}` : nameOf(k.s))))])}.`) : null));
  };
  const status = h("fieldset", { class: "ed-choices" }, h("legend", {}, "Which is it?"),
    ...[["deprecated", "Deprecated: it was used, but shouldn't be any more."], ["withdrawn", "Withdrawn: it was proposed, but rejected before it was approved."]].map(([v, text]) =>
      h("label", {}, h("input", { type: "radio", name: "ed-dep-status", value: v, checked: v === choice.status, onchange: () => { choice.status = v; update(); } }), ` ${text}`)));
  reason.addEventListener("input", update);
  go_.addEventListener("click", async () => {
    busy(go_, choice.status === "withdrawn" ? "Withdrawing…" : "Deprecating…");
    const verb = choice.status === "withdrawn" ? "Withdraw" : "Deprecate";
    if (await commitAll(plan.changes, `${verb} "${name}"${choice.into ? ` (replaced by "${V.label(choice.into)}")` : ""}`, `${verb === "Withdraw" ? "Withdrew" : "Deprecated"} "${name}".`)) go(`term=${encodeURIComponent(V.terms.get(from).id)}&read`);
  });
  const source = { ...SOURCES.term, find: (q) => SOURCES.term.find(q).filter((i) => i !== from) };
  dialog(h("h2", {}, `Deprecate "${name}"`),
    h("p", {}, "Use this when a term should no longer be used. To combine two terms that mean the same, use Merge instead."),
    status,
    h("label", { class: "ed-label" }, "Why", reason),
    h("p", { class: "ed-label" }, "Replaced by (if one term replaces it)"), picker(choice, "into", { single: true, source, onchange: update }),
    summary, h("div", { class: "ed-actions" }, go_, closeButton()));
  update();
  reason.focus();
}

/** Change the identifier (IRI) of the open term, class, property or individual (bulk.js renamePlan): it moves to
 * the new IRI and file, and the old IRI stays as a tombstone that says where it went. */
function askRename() {
  if (!editor || editor.form.isNew) return;
  if (editor.dirty) return saveFirst();
  const from = editor.form.iri;
  const isTerm = V.terms.has(from);
  const entity = isTerm ? V.terms.get(from) : O.items.get(from);
  const kind = isTerm ? "term" : what(entity.kind);
  const name = isTerm ? V.label(from) : O.name(from);
  const nameOf = (x) => (V.terms.has(x) ? V.label(x) : O.items.has(x) ? `the ${what(O.items.get(x).kind)} ${O.name(x)}` : x);
  const curie = (v) => {
    const best = Object.entries(S.prefixes || {}).filter(([p, ns]) => p && v.startsWith(ns) && v !== ns).sort((a, b) => b[1].length - a[1].length)[0];
    return best ? `${best[0]}:${v.slice(best[1].length)}` : v;
  };
  const input = h("input", { class: "ed-input", value: entity.id, spellcheck: false, "aria-label": "New identifier" });
  const summary = h("div", {});
  const go_ = h("button", { class: "ed-btn primary", type: "button", disabled: true }, "Change identifier");
  let plan = null, viewChanges = [];
  const update = () => {
    plan = renamePlan(V, O, from, input.value, { today: new Date().toISOString().slice(0, 10) });
    go_.disabled = !plan.changes.length || plan.problems.length > 0;
    if (plan.problems.length) return summary.replaceChildren(h("ul", { class: "ed-problems" }, plan.problems.map((p) => h("li", { class: "error" }, p))));
    if (!plan.changes.length) return summary.replaceChildren();
    // Saved views name entities by IRI: they follow too.
    const [a, b] = [JSON.stringify(from), JSON.stringify(plan.to)];
    viewChanges = [...views].filter(([, text]) => text.includes(a)).map(([path, text]) => ({ path, text: text.split(a).join(b) }));
    const others = plan.moved.filter((x) => x !== from && x !== plan.to).map(nameOf);
    const files = plan.changes.length - 2; // besides its old and its new file
    const few = (xs) => `${xs.slice(0, 6).join(", ")}${xs.length > 6 ? ", …" : ""}`;
    summary.replaceChildren(h("ul", {},
      h("li", {}, `"${name}" gets the identifier `, h("code", {}, curie(plan.to)), ` and the file ${plan.path}.`),
      h("li", {}, "The old identifier ", h("code", {}, curie(from)), ` stays, in ${plan.home}, as a deprecated entry that says it was renamed and points to the new one. Links, data and other ontologies that still use it can find where it went.`),
      ...usesOf(dataUse, from).map((u) => h("li", { class: "warning" }, `${usedBy(u)} still use${u.count === 1 ? "s" : ""} the old identifier. The data team is told about the new one when it next pulls the digest.`)),
      others.length ? h("li", {}, `${others.length === 1 ? "1 other" : `${others.length} others`} that referred to it now use the new identifier: ${few(others)}.`)
        : files > 0 ? h("li", {}, `${files === 1 ? "1 other file" : `${files} other files`} now use${files === 1 ? "s" : ""} the new identifier.`) : null,
      viewChanges.length ? h("li", {}, `Saved views that show it follow: ${few(viewChanges.map((c) => c.path))}.`) : null,
      plan.kept.length ? h("li", { class: "warning" }, `Still use the old identifier, to change yourself: ${few([...new Set(plan.kept.map((k) => k.path))])}.`) : null),
      h("p", { class: "small muted" }, "Data and other tools that use the old identifier should switch: the old one is no longer to be used. Example data and the queries of competency questions aren't changed here; 'termloom rename' changes those too."));
  };
  input.addEventListener("input", update);
  go_.addEventListener("click", async () => {
    busy(go_, "Changing…");
    const id = input.value.trim();
    if (await commitAll([...plan.changes, ...viewChanges], `Change the identifier of "${name}" to ${id}`, `"${name}" is now ${curie(plan.to)}.`)) {
      go(isTerm ? `term=${encodeURIComponent(id)}` : `${entity.kind === "individual" ? "individual" : "class"}=${encodeURIComponent(id)}`);
    }
  });
  dialog(h("h2", {}, `Change the identifier of "${name}"`),
    h("p", {}, `The identifier is the last part of the ${kind}'s IRI and the name of its file. Others may use it already, in links, data or other ontologies: change it only when it is wrong. To change only the name people see, edit the name.`),
    h("label", { class: "ed-label" }, "New identifier", input),
    summary, h("div", { class: "ed-actions" }, go_, closeButton()));
  update();
  input.select();
}

/** Move the open term and its narrower terms to another module. */
function askMoveBranch() {
  if (!editor || editor.form.isNew) return;
  if (editor.dirty) return saveFirst();
  const top = editor.form.iri;
  const name = V.label(top);
  const branch = branchOf(V, top);
  const here = V.terms.get(top).module;
  const others = S.modules.filter((m) => m.id !== here);
  const select = h("select", { class: "ed-input" }, others.map((m) => h("option", { value: m.id }, m.title)));
  const problems = h("ul", { class: "ed-problems" });
  const move = h("button", { class: "ed-btn primary", type: "button" }, "Move");
  const check = () => {
    const plan = moveBranchPlan(V, top, select.value);
    problems.replaceChildren(...plan.problems.map((p) => h("li", { class: "error" }, p)));
    move.disabled = plan.problems.length > 0;
    return plan;
  };
  select.addEventListener("change", check);
  move.addEventListener("click", async () => {
    const plan = check();
    if (plan.problems.length) return;
    const title = moduleTitle(select.value);
    busy(move, "Moving…");
    if (await commitAll(plan.changes, `Move "${name}" and its narrower terms to ${title}`, `Moved ${plural(branch.length, "term")} to ${title}.`)) go(`term=${encodeURIComponent(V.terms.get(top).id)}`);
  });
  dialog(h("h2", {}, `Move "${name}" with its narrower terms`),
    h("p", {}, `Moves ${plural(branch.length, "term")} to another module: `, branch.slice(0, 10).map((i) => V.label(i)).join(", "), branch.length > 10 ? ", …" : "", "."),
    h("label", { class: "ed-field" }, h("span", {}, "To module"), select),
    h("p", { class: "small muted" }, `They keep their identifiers, so links keep working. "${name}" stays under its broader terms.`),
    problems, h("div", { class: "ed-actions" }, move, closeButton()));
  check();
}

/** Find and replace in a module's names, other names and definitions. */
function askReplace(moduleId) {
  const find = h("input", { class: "ed-input", placeholder: "Find" });
  const repl = h("input", { class: "ed-input", placeholder: "Replace with" });
  const box = (label, checked) => { const el = h("input", { type: "checkbox", checked }); return [el, h("label", { class: "ed-check" }, el, ` ${label}`)]; };
  const [names, namesL] = box("Names", true);
  const [syns, synsL] = box("Other names", true);
  const [defs, defsL] = box("Definitions", false);
  const [mcase, mcaseL] = box("Match upper/lower case", false);
  const [words, wordsL] = box("Whole words only", true);
  const [keep, keepL] = box("Keep old names as other names", true);
  const preview = h("div", {});
  const apply = h("button", { class: "ed-btn primary", type: "button", disabled: true }, "Replace");
  let plan = null;
  const update = () => {
    const fields = [names.checked && "labels", syns.checked && "synonyms", defs.checked && "definitions"].filter(Boolean);
    plan = replacePlan(V, moduleId, find.value, repl.value, { fields, matchCase: mcase.checked, wholeWords: words.checked, keepOld: keep.checked });
    const n = new Set(plan.items.map((i) => i.iri)).size;
    apply.disabled = !plan.changes.length || plan.problems.length > 0;
    apply.textContent = n ? `Replace in ${plural(n, "term")}` : "Replace";
    const fieldWords = { labels: "name", synonyms: "other name", definitions: "definition" };
    preview.replaceChildren(...[
      plan.problems.length ? h("ul", { class: "ed-problems" }, plan.problems.map((p) => h("li", { class: "error" }, p))) : null,
      find.value ? (plan.items.length ? listOf(plan.items.map((i) => [h("span", { class: "muted small" }, `${fieldWords[i.field]}${i.lang && i.lang !== S.defaultLanguage ? ` (${i.lang})` : ""}: `), h("del", {}, i.before), " → ", h("ins", {}, i.after)])) : h("p", { class: "muted" }, "Not found.")) : null].filter(Boolean));
  };
  for (const el of [find, repl]) el.addEventListener("input", update);
  for (const el of [names, syns, defs, mcase, words, keep]) el.addEventListener("change", update);
  apply.addEventListener("click", async () => {
    const n = new Set(plan.items.map((i) => i.iri)).size;
    busy(apply, "Saving…");
    await commitAll(plan.changes, `Replace "${find.value}" with "${repl.value}" in ${plural(n, "term")}`, `Replaced in ${plural(n, "term")}.`);
  });
  dialog(h("h2", {}, `Find and replace in ${moduleTitle(moduleId)}`),
    h("div", { class: "ed-grid2" }, find, repl),
    h("p", { class: "ed-checks" }, namesL, synsL, defsL), h("p", { class: "ed-checks" }, mcaseL, wordsL, keepL),
    preview, h("div", { class: "ed-actions" }, apply, closeButton()));
  find.focus();
}

// -- the spreadsheet round trip -------------------------------------------------------------------------

function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = h("a", { href: url, download: name, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "Work in a spreadsheet": download the module's terms, and import a changed sheet. */
function sheetSection(moduleId) {
  const xlsx = () => download(`${moduleId}.xlsx`, writeXlsx(exportSheet(V, [moduleId]), columnHelp(S)),
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  const csv = () => download(`${moduleId}.csv`, toCsv(exportSheet(V, [moduleId])), "text/csv;charset=utf-8");
  const input = h("input", { type: "file", accept: ".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", hidden: true,
    onchange: () => { const f = input.files[0]; input.value = ""; if (f) importSheet(moduleId, f); } });
  return h("section", { class: "ed-section ed-sheet" }, h("h2", {}, "Work in a spreadsheet"),
    h("p", { class: "ed-hint" }, "Download the terms, change them in Excel (or give the file to someone who knows the subject), add rows for new terms, and import the file again. Only the cells that changed change the terms."),
    h("div", { class: "ed-actions" },
      h("button", { class: "ed-btn", type: "button", onclick: xlsx }, icon("download"), "Download for Excel"),
      h("button", { class: "ed-btn link", type: "button", onclick: csv }, "or as CSV"),
      canWrite ? h("button", { class: "ed-btn", type: "button", onclick: () => input.click() }, icon("upload"), "Import a spreadsheet…") : null, input));
}

async function importSheet(moduleId, file) {
  if (isDirty()) return saveFirst();
  let plan;
  try {
    plan = planImport(V, await readTable(new Uint8Array(await file.arrayBuffer())), moduleId);
  } catch (e) {
    return notice(`Could not read ${file.name}: ${e.message}`, true);
  }
  const dlg = $("#ed-dialog");
  const close = h("button", { class: "ed-btn", type: "button", onclick: () => dlg.close() }, plan.problems.length || !plan.items.length ? "Close" : "Cancel");
  const parts = [h("h2", {}, `Import ${file.name}`)];
  if (plan.notes.length) parts.push(h("ul", { class: "small muted" }, plan.notes.map((n) => h("li", {}, n))));
  const list = (xs) => h("ul", { class: "ed-import" }, xs.slice(0, 60).map((x) => h("li", {}, x)), xs.length > 60 ? h("li", { class: "muted" }, `and ${xs.length - 60} more`) : null);
  if (plan.problems.length) {
    parts.push(h("p", {}, "Nothing was imported. Fix these rows in the sheet and import it again:"), list(plan.problems), h("div", { class: "ed-actions" }, close));
  } else if (!plan.items.length) {
    parts.push(h("p", {}, `No changes: the sheet's ${plan.unchanged} terms are as they are now.`), h("div", { class: "ed-actions" }, close));
  } else {
    const what = plan.message.replace(/^Import a spreadsheet: /, "");
    const apply = h("button", { class: "ed-btn primary", type: "button", onclick: async () => {
      busy(apply, "Saving…");
      await commitAll(plan.changes, plan.message, `Imported: ${what}.`);
    } }, `Import: ${what}`);
    parts.push(h("p", {}, `${what[0].toUpperCase()}${what.slice(1)}:`), list(plan.items.map(sentence)),
      h("p", { class: "small muted" }, B.kind === "github"
        ? "This is saved as one change in your draft. Submit your changes for review when you're done; reviewers see each term's changes."
        : "The terms' files in your project folder are changed. Commit them on a branch and open a pull request, as usual."),
      h("div", { class: "ed-actions" }, apply, close));
  }
  dlg.replaceChildren(...parts);
  if (!dlg.open) dlg.showModal();
}

// -- mapping: the module's terms next to another vocabulary -------------------------------------------

let mapDraft = { module: "", adds: [], removes: [] }; // links chosen but not saved yet
const mapFound = new Map(); // source + term -> results of an outside lookup

function renderMapping(moduleId, sourceId) {
  renderTree();
  editor = null;
  if (mapDraft.module !== moduleId) mapDraft = { module: moduleId, adds: [], removes: [] };
  const title = moduleTitle(moduleId);
  const sources = lookupSources(S, O);
  const head = [h("h1", {}, `${title}: match with other vocabularies`)];
  if (!sources.length) {
    return $("#ed-content").replaceChildren(...head,
      h("p", {}, "Link each term to the same thing in another vocabulary, so data described with both can be joined."),
      h("p", {}, "There is nothing to map to yet. A maintainer can add a vocabulary or ontology to the project with ", h("code", {}, "termloom external add"),
        " (for example schema.org), or allow looking terms up in Wikidata with ", h("code", {}, "lookups: {wikidata: true}"), " in ontology.yaml."),
      h("p", {}, h("a", { href: `#module=${encodeURIComponent(moduleId)}` }, "Back")));
  }
  const src = sources.find((x) => x.id === sourceId) || sources[0];
  const lang = S.defaultLanguage;
  const terms = V.sortByLabel([...V.terms.values()].filter((t) => t.module === moduleId).map((t) => t.iri));
  const kindLabel = Object.fromEntries(MATCH_KINDS.map((k) => [k.iri, k.label]));
  const targetName = (v) => (O.external && O.external.has(v) ? O.name(v) : v.replace(/^https?:\/\/(www\.)?/, ""));
  const isAdded = (t, k, v) => mapDraft.adds.some((x) => x.term === t && x.kind === k && x.target === v);
  const isRemoved = (t, k, v) => mapDraft.removes.some((x) => x.term === t && x.kind === k && x.target === v);
  const redraw = () => renderMapping(moduleId, src.id);
  const toggleRemove = (x) => {
    const i = mapDraft.removes.findIndex((y) => y.term === x.term && y.kind === x.kind && y.target === x.target);
    if (i >= 0) mapDraft.removes.splice(i, 1); else mapDraft.removes.push(x);
    redraw();
  };
  const add = (term, kind, target) => {
    if (!isAdded(term, kind, target) && !matchesOf(V, term).some((m) => m.kind === kind && m.target === target)) mapDraft.adds.push({ term, kind, target });
    redraw();
  };
  const findOutside = async (list) => {
    for (const t of list) {
      const key = `${src.id} ${t}`;
      mapFound.set(key, "busy");
    }
    redraw();
    for (const t of list) {
      const key = `${src.id} ${t}`;
      try { mapFound.set(key, await lookupOutside(src, V.label(t), lang)); }
      catch (e) { mapFound.set(key, { error: e.message }); }
      if (lastHash.startsWith("mapping=")) redraw();
    }
  };
  const ro = !canWrite;
  const row = (t) => {
    const term = V.terms.get(t);
    const now = matchesOf(V, t);
    const pending = mapDraft.adds.filter((x) => x.term === t);
    let found;
    if (src.kind === "local") found = suggestLocal(O, src.prefix, [V.label(t), ...(term.synonyms || [])], { limit: 3 });
    else found = mapFound.get(`${src.id} ${t}`);
    const linked = new Set([...now, ...pending].map((m) => m.target));
    const chip = (m, cls, onclick, label) => h("li", { class: `ed-map-chip ${cls}` },
      h("span", { class: "muted small" }, kindLabel[m.kind] + " "), h("a", { href: isWebAddress(m.target) ? m.target : null, target: "_blank", rel: "noopener" }, targetName(m.target)),
      ro ? null : h("button", { class: "ed-btn link", type: "button", onclick, "aria-label": label }, "×"));
    let suggestions;
    if (found === "busy") suggestions = h("p", { class: "muted small" }, "Looking up…");
    else if (found && found.error) suggestions = h("p", { class: "bad small" }, found.error);
    else if (!found) suggestions = ro ? null : h("button", { class: "ed-btn link", type: "button", onclick: () => findOutside([t]) }, `Find in ${src.title}`);
    else if (!found.length) suggestions = h("span", { class: "muted small" }, src.kind === "local" ? "No similar names." : "Nothing found.");
    else suggestions = h("ul", { class: "ed-map-found" }, found.filter((r) => !linked.has(r.iri)).map((r) => h("li", {},
      h("a", { href: isWebAddress(r.iri) ? r.iri : null, target: "_blank", rel: "noopener", title: r.description || null }, r.label),
      r.description ? h("span", { class: "muted small" }, ` · ${r.description.length > 90 ? r.description.slice(0, 88) + "…" : r.description}`) : null,
      ro ? null : h("span", { class: "ed-map-kinds" }, MATCH_KINDS.slice(0, 3).map((k) => h("button", { class: "ed-btn small", type: "button",
        title: `${V.label(t)}: ${k.label.toLowerCase()} ${r.label}`, onclick: () => add(t, k.iri, r.iri) }, k.label.replace(" match", "")))))));
    return h("tr", {},
      h("td", { class: "ed-map-term" }, h("a", { href: `#term=${encodeURIComponent(term.id)}` }, V.label(t)),
        term.definition ? h("p", { class: "small muted" }, term.definition.length > 100 ? term.definition.slice(0, 98) + "…" : term.definition) : null),
      h("td", {}, now.length || pending.length ? h("ul", { class: "ed-map-now" },
        now.map((m) => isRemoved(t, m.kind, m.target)
          ? chip(m, "removed", () => toggleRemove({ term: t, ...m }), "Keep this link")
          : chip(m, "", () => toggleRemove({ term: t, ...m }), `Remove the link to ${targetName(m.target)}`)),
        pending.map((m) => chip(m, "added", () => { mapDraft.adds.splice(mapDraft.adds.indexOf(m), 1); redraw(); }, "Don't add this link"))) : h("span", { class: "muted small" }, "None yet")),
      h("td", {}, suggestions));
  };
  const count = mapDraft.adds.length + mapDraft.removes.length;
  const save = async () => {
    const plan = mappingPlan(V, mapDraft.adds, mapDraft.removes);
    if (!plan.changes.length) { mapDraft = { module: moduleId, adds: [], removes: [] }; return redraw(); }
    const n = plan.terms.length;
    const kept = mapDraft;
    mapDraft = { module: moduleId, adds: [], removes: [] }; // commitAll draws the view again
    if (!(await commitAll(plan.changes, `Map ${plural(n, "term")} of ${title} to ${src.title}`, `Saved the links of ${plural(n, "term")}.`))) { mapDraft = kept; redraw(); }
  };
  const unmapped = terms.filter((t) => !matchesOf(V, t).length && !mapFound.has(`${src.id} ${t}`));
  $("#ed-content").replaceChildren(...[...head,
    h("p", { class: "ed-sub" }, "Link each term to the same thing in another vocabulary, so data described with both can be joined. ",
      h("a", { href: `#module=${encodeURIComponent(moduleId)}` }, "Back")),
    h("div", { class: "ed-map-bar" },
      h("label", {}, "Compare with ", h("select", { onchange: (e) => go(`mapping=${moduleId}&with=${encodeURIComponent(e.target.value)}`) },
        sources.map((x) => h("option", { value: x.id, selected: x.id === src.id }, x.title)))),
      src.outside && !ro && unmapped.length ? h("button", { class: "ed-btn", type: "button", onclick: () => findOutside(unmapped) },
        `Find all terms without links (${unmapped.length})`) : null,
      h("span", { class: "ed-hint" }, src.outside ? `Finding sends the terms' names to ${src.title}.` : `${src.title} is kept in the project; nothing is sent anywhere.`)),
    h("p", { class: "small muted" }, "Same: the same thing. Close: near enough for most uses. Broader: the other is more general."),
    count && !ro ? h("div", { class: "ed-actions ed-map-save" },
      h("button", { class: "ed-btn primary", type: "button", onclick: save }, `Save ${plural(count, "change")}`),
      h("button", { class: "ed-btn", type: "button", onclick: () => { mapDraft = { module: moduleId, adds: [], removes: [] }; redraw(); } }, "Undo")) : null,
    h("table", { class: "ed-table ed-map" },
      h("thead", {}, h("tr", {}, h("th", {}, "Term"), h("th", {}, "Links"), h("th", {}, `In ${src.title}`))),
      h("tbody", {}, terms.map(row)))].filter(Boolean));
}

// -- the board: terms by status -----------------------------------------------------------------------

const STATUS_HELP = { draft: "Still being worked on.", approved: "Agreed and ready to use.", deprecated: "No longer to be used.", withdrawn: "Taken back; it was never right." };

function renderBoard(moduleId) {
  renderTree();
  editor = null;
  const m = moduleOf(moduleId);
  const terms = V.sortByLabel([...V.terms.values()].filter((t) => t.module === moduleId).map((t) => t.iri));
  const statuses = Object.keys(S.statuses);
  const other = terms.filter((i) => !statuses.includes(V.terms.get(i).status));
  const card = (i) => {
    const t = V.terms.get(i);
    const ro = !canWrite || !t.editable;
    const move = ro ? null : h("select", { class: "ed-card-move", "aria-label": `Status of ${V.label(i)}`,
      onchange: (e) => setStatus(i, e.target.value) },
      statuses.map((k) => h("option", { value: k, selected: k === t.status }, k[0].toUpperCase() + k.slice(1))));
    return h("li", { class: "ed-card", draggable: ro ? null : "true", dataset: { iri: i },
      ondragstart: (e) => { e.dataTransfer.setData("text/plain", i); e.dataTransfer.effectAllowed = "move"; } },
      h("a", { href: `#term=${encodeURIComponent(t.id)}` }, V.label(i)), feedbackBadge(i),
      t.definition ? h("p", { class: "small muted" }, t.definition.length > 110 ? t.definition.slice(0, 108) + "…" : t.definition)
        : h("p", { class: "small muted" }, h("em", {}, "No definition yet.")),
      changed.has(t.path) ? h("span", { class: "ed-tag" }, "changed") : null, move);
  };
  const column = (k, title, list) => h("section", { class: "ed-col", dataset: { status: k },
    ondragover: (e) => { if (canWrite && k) { e.preventDefault(); e.currentTarget.classList.add("over"); } },
    ondragleave: (e) => e.currentTarget.classList.remove("over"),
    ondrop: (e) => { e.preventDefault(); e.currentTarget.classList.remove("over"); const i = e.dataTransfer.getData("text/plain"); if (i && V.terms.get(i)?.status !== k) setStatus(i, k); } },
    h("h2", {}, title, " ", h("span", { class: "muted small" }, String(list.length))),
    h("p", { class: "small muted" }, STATUS_HELP[k] || "Without a status."),
    pagedCards(list));
  // A column shows 50 cards at a time; dragging onto a column works whatever it shows.
  const pagedCards = (list) => {
    const ul = h("ul", {});
    const more = h("p", { class: "ed-more" });
    let shown = 0;
    const step = () => {
      ul.append(...list.slice(shown, shown + BOARD_PAGE).map(card));
      shown = Math.min(list.length, shown + BOARD_PAGE);
      more.replaceChildren(...(shown < list.length ? [h("button", { class: "ed-btn", type: "button", onclick: step }, `Show ${Math.min(BOARD_PAGE, list.length - shown)} more of ${list.length.toLocaleString("en")}`)] : []));
    };
    step();
    return h("div", {}, ul, more);
  };
  $("#ed-content").replaceChildren(
    moduleHead(moduleId, "board", canWrite ? "The terms by status. Drag a term to another column, or choose its status on the card, to change it; each change is saved at once." : "The terms by status."),
    h("div", { class: "ed-board" },
      statuses.map((k) => column(k, k[0].toUpperCase() + k.slice(1), terms.filter((i) => V.terms.get(i).status === k))),
      other.length ? column("", "No status", other) : null));
}

/** Change a term's status (the board): read the file as it is now, change only the status, save. */
async function setStatus(iriValue, status) {
  const t = V.terms.get(iriValue);
  const name = V.label(iriValue);
  try {
    const live = await B.read(t.path);
    if (live && live.text !== V.files.get(t.path)?.text) V.setFile(t.path, live.text);
    const f = V.files.get(t.path);
    const form = V.toForm(iriValue, f.triples, t.module);
    if (form.status === status) return route();
    const before = form.status;
    form.status = status;
    const text = V.write(V.applyForm(f.triples, form), f.prefixes);
    await B.write(t.path, text, live ? live.sha : null, `Change status of "${name}" from ${before || "none"} to ${status}`);
    V.setFile(t.path, text);
    await refreshChanges();
    const undo = before ? { label: "Undo", run: () => setStatus(iriValue, before) } : null; // a move is quickly made by mistake
    toast(status === "deprecated" ? `"${name}" is deprecated. Say on its form which term replaces it.` : `"${name}" is now ${status}.`, { action: undo });
    reportChecks([t.path]);
  } catch (e) {
    e instanceof ConflictError ? notice(`"${name}" was changed elsewhere in the meantime; try again.`, true) : failed("Could not change the status", e);
  }
  route();
}

// -- command palette and keyboard shortcuts --------------------------------------------------------------

const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
const MOD = MAC ? "⌘" : "Ctrl+";

/** Everything the editor can do from where you are, for the palette (and its shortcuts). */
/** Everything the palette can do from here: {title, run, keys, also, rare}. `also`: the words people use for it
 * ("retire" for Deprecate, "synonym" for Other names), so it is found by what they want to do; `rare`: shown
 * only when typed for, so the list without a search holds what is used most. */
function actions() {
  const list = [];
  const add = (title, run, keys = "", when = true, { also = "", rare = false } = {}) => { if (when) list.push({ title, run, keys, also, rare }); };
  const form = editor && editor.file && !editor.onto ? editor.form : null; // the term form (not the table)
  const item = editor && editor.file && editor.onto ? editor.form : null;
  const reading = !editor && pageKey && location.hash.startsWith(`#${pageHash(pageKey)}`) ? pageKey : null; // in Read mode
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
    if (form) add("Show the Turtle of this term", showSource, "", true, { also: "source rdf ttl code file", rare: true });
    add("Add a narrower term", () => quickAdd({ module: term.module, broader: [term.iri] }), "", canWrite, { also: "child sub-term below under" });
    add("Merge this term into another…", inIt(askMerge), "", canWrite, { also: "duplicate combine same", rare: true });
    add("Deprecate this term…", inIt(askDeprecate), "", canWrite && !["deprecated", "withdrawn"].includes(V.terms.get(term.iri)?.status), { also: "retire obsolete outdated replace replaced", rare: true });
    add("Move this term with its narrower terms…", inIt(askMoveBranch), "", canWrite && S.modules.length > 1, { also: "branch relocate another module", rare: true });
    add("Change the identifier of this term…", inIt(askRename), "", canWrite && !["deprecated", "withdrawn"].includes(V.terms.get(term.iri)?.status), { also: "rename id iri slug address", rare: true });
    add("Delete this term…", inIt(askDelete), "", canWrite, { also: "remove erase", rare: true });
    add("View this term on the website", () => window.open(termUrl(V.terms.get(term.iri)?.id || ""), "_blank", "noopener"), "", true, { also: "published page open", rare: true });
  }
  if (item && !item.isNew) add(`Show the Turtle of this ${what(O.items.get(item.iri)?.kind)}`, showSource, "", true, { also: "source rdf ttl code file", rare: true });
  const title = moduleTitle(module);
  add(`New term in ${title}`, () => quickAdd({ module }), "N", canWrite, { also: "add create concept" });
  add(`New term in ${title}, with every field`, () => go(`new=${module}`), "", canWrite, { also: "add create concept full form", rare: true });
  add(`New group of terms in ${title}`, () => go(`newgroup=${module}`), "", canWrite, { also: "add create collection skos:Collection list", rare: true });
  for (const [, { pattern: pt }] of patterns) if (pt) add(`New from a pattern: ${pt.title}`, () => go(`pattern=${encodeURIComponent(pt.id)}&in=${module}`), "", canWrite, { also: "add create template", rare: true });
  add(`${title}: overview and stage`, () => go(`module=${module}`), "", true, { also: "module progress" });
  add(`${title}: table view`, () => go(`table=${module}`), "", true, { also: "spreadsheet grid bulk many all terms list" });
  add(`${title}: board`, () => go(`board=${module}`), "", true, { also: "kanban status columns" });
  add(`${title}: match with other vocabularies`, () => go(`mapping=${module}`), "", true, { also: "mapping map link align exact close skos", rare: true });
  add(`${title}: find and replace…`, () => askReplace(module), "", canWrite, { also: "rename search bulk change", rare: true });
  add(`${title}: download for Excel`, () => download(`${module}.xlsx`, writeXlsx(exportSheet(V, [module]), columnHelp(S)), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"), "", true, { also: "export xlsx spreadsheet save", rare: true });
  add(`${title}: import a spreadsheet…`, () => { go(`module=${module}`); setTimeout(() => $("#ed-content .ed-sheet input[type=file]")?.click(), 50); }, "", canWrite, { also: "upload xlsx csv excel load", rare: true });
  add(`${title}: ontology`, () => go(`onto=${module}`), "", hasOntology(module), { also: "classes properties owl" });
  add(`${title}: map of the classes`, () => go(`graph=${module}`), "", hasOntology(module), { also: "graph diagram picture", rare: true });
  add("New class", () => go(`newclass=${module}`), "", canWrite && hasOntology(module), { also: "add create owl", rare: true });
  add("New property", () => go(`newproperty=${module}`), "", canWrite && hasOntology(module), { also: "add create relation attribute owl", rare: true });
  add("New individual", () => go(`newindividual=${module}`), "", canWrite && O.classes().length > 0, { also: "add create instance example", rare: true });
  add(S.mode === "local" ? "New module…" : "Ask for a new module…", newModuleDialog, "", canAddModule(), { also: "add create", rare: true });
  add("Workspace: what needs doing", () => go(""), "", true, { also: "home start dashboard to do todo" });
  add("Find and filter every term, class and property", () => go("facets="), "", true, { also: "search facets list all query" });
  add("Rules for terms: how many of each field a term may have", () => go("rules"), "", true, { also: "required fields limits cardinality shapes", rare: true });
  add("Your changes", showChanges, "", !!B, { also: "changed diff undo pending commit" });
  add("Review room: proposed changes waiting for a review", () => go("review"), "", !!(B && B.proposals), { also: "approve pull request proposal" });
  add("Filter the tree in the sidebar", () => $("#ed-search").focus(), "", true, { also: "narrow sidebar", rare: true });
  for (const m of S.modules) if (m.id !== module) add(`Go to module ${m.title}`, () => go(`module=${m.id}`), "", true, { rare: true });
  add("Keyboard shortcuts", showShortcuts, "?", true, { also: "keys hotkeys help" });
  add("Settings", () => go("settings"), "", true, { also: "preferences options configuration ontology.yaml yaml density compact comfortable" });
  add(compact() ? "Comfortable rows" : "Compact rows: more terms on the screen", () => setDensity(!compact()), "", true, { also: "density dense spacing tight small", rare: true });
  add(isShell() ? "Use the old layout" : "Use the new layout", () => setLayout(!isShell()), "", true, { also: "layout status bar design old new", rare: true });
  add(essentials() ? "Full view: every field and action" : "Essentials view: fewer fields and actions", () => setView(!essentials()), "", isShell(), { also: "simple simpler advanced expert basic view mode", rare: true });
  add("What's hidden in Essentials", whatsHidden, "", essentials(), { also: "hidden missing where", rare: true });
  if (window.termloomTheme && !window.termloomTheme.locked) {
    const theme = window.termloomTheme();
    add("Theme: light mode", () => window.termloomTheme("light"), "", theme !== "light", { also: "colours appearance", rare: true });
    add("Theme: dark mode", () => window.termloomTheme("dark"), "", theme !== "dark", { also: "colours appearance night", rare: true });
    add("Theme: light or dark mode as your computer is set", () => window.termloomTheme(""), "", theme !== "", { also: "colours appearance system", rare: true });
  }
  add("Sign in", () => go("signin"), "", !B && S.mode !== "local", { also: "log in login github token" });
  return list;
}

/** A calm tip, once: after the third click on a button that has a shortcut, say the shortcut, and never again
 * (kept in this browser). Clicks from the keyboard (Enter on the button) don't count. */
const TIPS_KEY = "termloom.editor.tips";
const TIPS = { new: ["N", "adds a term from anywhere in the editor"], edit: ["E", "edits the page you're reading"], save: [`${MOD}S`, "saves the open form"] };
function slowWay(e, key) {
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
  if (editor && editor.form && editor.form.iri === iri) return focus();
  inForm(iri, focus)();
}

function showSource() {
  const box = editor && editor.sourceBox;
  if (!box) return;
  box.open = true;
  updateFormState();
  box.scrollIntoView({ block: "start", behavior: "smooth" });
}

function showShortcuts() {
  dialog(h("h2", {}, "Keyboard shortcuts"),
    h("table", { class: "ed-keys" }, h("tbody", {}, [
      [`${MOD}K`, "Find a term, class or action"], [`${MOD}S`, "Save the open form"], ["/", "Find a term, class or action"],
      ["N", "New term in this module"], ["E", "Edit the page you're reading"], ["J / K", "The next or previous item of the Inbox (new layout)"],
      ["?", "These shortcuts"], ["Esc", "Close a dialog"],
    ].map(([k, t]) => h("tr", {}, h("td", {}, h("kbd", {}, k)), h("td", {}, t))))),
    h("div", { class: "ed-actions" }, closeButton("Close")));
}

const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

function shortcut(e) {
  const mod = MAC ? e.metaKey : e.ctrlKey;
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); return openPalette(); }
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") {
    if (editor && editor.saveBtn && !editor.readOnly) { e.preventDefault(); saveOpen(); }
    return;
  }
  if (mod || e.altKey || typing(document.activeElement) || document.querySelector("dialog[open]")) return;
  if (e.key === "/") { e.preventDefault(); openPalette(); } // as on the website: / finds
  else if (e.key === "?") { e.preventDefault(); showShortcuts(); }
  else if (e.key === "n" && canWrite && side === "terms") { e.preventDefault(); quickAdd({ module }); }
  else if (e.key === "e" && !editor && $(".ed-page-bar .ed-btn.primary")) { e.preventDefault(); $(".ed-page-bar .ed-btn.primary").click(); }
  else if ((e.key === "j" || e.key === "k") && $(".ed-inbox")) {
    const links = [...document.querySelectorAll(".ed-inbox details[open] .ed-inbox-open")];
    if (!links.length) return;
    e.preventDefault();
    const at = links.indexOf(document.activeElement);
    links[at < 0 ? 0 : Math.max(0, Math.min(links.length - 1, at + (e.key === "j" ? 1 : -1)))].focus();
  }
}

function openPalette() {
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
      .map((m) => ({ title: m.title, sub: `module · ${(m.stageLabel || m.stage || "").toLowerCase()}`, run: () => go(`module=${m.id}`) })) : [];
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

// -- the ontology: classes and properties --------------------------------------------------------------

const HOW = { some: "at least one", only: "only", exactly: "exactly", min: "at least", max: "at most" };
const KIND_HINT = { object: "Links one thing to another, such as a shipment to its carrier.", datatype: "Holds a value, such as a weight, a date or a code." };
const FIELD_WORDS = { labels: "name", otherNames: "other names", definitions: "definition", comments: "comment", superclasses: "broader classes",
  equivalent: "equivalent classes", defined: "full definition", disjoint: "classes it never overlaps with", rules: "rules", status: "status", replacedBy: "replacement",
  term: "term", domain: "used for", range: "value", superproperties: "broader properties", inverse: "other direction",
  characteristics: "characteristics", sameProperties: "same properties", disjointProperties: "properties never together", chains: "chains",
  keys: "keys", divisions: "kinds it is divided into", sameAs: "same as", differentFrom: "different from",
  kind: "kind", kept: "other statements", types: "classes", values: "values", checks: "checks on data" };

/** The groups whose name (in any language) or identifier has `q` in it, best first: [IRI]. */
function findGroups(q, limit) {
  const s = (q || "").trim().toLowerCase();
  const score = (x) => Math.min(...[x.id, ...Object.values(x.labels)].map((n) => { const i = n.toLowerCase().indexOf(s); return i < 0 ? Infinity : i; }));
  return V.groupList().map((x) => [x.iri, score(x)]).filter(([, k]) => k < Infinity).sort((a, b) => a[1] - b[1]).slice(0, limit).map(([v]) => v);
}
const moduleTitle = (id) => (S.modules.find((m) => m.id === id) || {}).title || id || "";
const itemHref = (v) => (O.items.has(v) ? `#${O.items.get(v).kind === "individual" ? "individual" : "class"}=${encodeURIComponent(O.items.get(v).id)}` : null);
const what = (kind) => (kind === "class" ? "class" : kind === "individual" ? "individual" : "property");

const SOURCES = {
  term: { placeholder: "Type to find a term", find: (q) => V.search(q, 12), label: (i) => V.label(i),
    sub: (i) => moduleTitle(V.terms.get(i)?.module), href: (i) => (V.terms.has(i) ? `#term=${encodeURIComponent(V.terms.get(i).id)}` : null) },
  class: { placeholder: "Type to find a class", find: (q) => O.search(q, { kinds: ["class"], limit: 12 }), label: (i) => O.name(i),
    sub: (i) => (O.items.has(i) ? moduleTitle(O.items.get(i).module) : O.externalTitle(i)), href: itemHref, expand: (t) => O.expand(t) },
  property: { placeholder: "Type to find a property", find: (q) => O.search(q, { kinds: ["object", "datatype", "annotation", "property"], limit: 12 }),
    label: (i) => O.name(i), sub: (i) => (O.items.has(i) ? KIND_NAMES[O.items.get(i).kind] : O.externalTitle(i)), href: itemHref, expand: (t) => O.expand(t) },
  individual: { placeholder: "Type to find an individual", find: (q) => O.search(q, { kinds: ["individual"], limit: 12, external: false }), label: (i) => O.name(i),
    sub: (i) => (O.items.has(i) ? O.items.get(i).types.map((t) => O.name(t)).join(", ") : ""), href: itemHref, expand: (t) => O.expand(t) },
  // A group's member: a term, or another group (groups.js).
  member: { placeholder: "Type to find a term or a group", label: (i) => (V.groups.has(i) ? V.groupName(i) : V.label(i)),
    find: (q) => [...V.search(q, 10), ...findGroups(q, 4)], sub: (i) => (V.groups.has(i) ? "group" : moduleTitle(V.terms.get(i)?.module)),
    href: (i) => (V.groups.has(i) ? `#group=${encodeURIComponent(V.groups.get(i).id)}` : V.terms.has(i) ? `#term=${encodeURIComponent(V.terms.get(i).id)}` : null) },
  group: { placeholder: "Type to find a group", label: (i) => V.groupName(i), find: (q) => findGroups(q, 12),
    sub: (i) => `${V.groups.get(i)?.members.length ?? 0} terms · ${moduleTitle(V.groups.get(i)?.module)}`, href: (i) => (V.groups.has(i) ? `#group=${encodeURIComponent(V.groups.get(i).id)}` : null) },
  // The value of a rule: a class, or a kind of value (text, number, date, ...).
  value: { placeholder: "Type a class, or text, number, date…", label: (i) => O.name(i), href: itemHref, expand: (t) => O.expand(t),
    find: (q) => [...S.datatypeChoices.filter(([, n]) => n.includes(q.trim().toLowerCase())).map(([v]) => v), ...O.search(q, { kinds: ["class"], limit: 10 })],
    sub: (i) => (O.items.has(i) ? moduleTitle(O.items.get(i).module) : O.isDatatype(i) ? "kind of value" : O.externalTitle(i)) },
};

function setSide(s) {
  side = s;
  $("#ed-tab-terms").classList.toggle("on", s === "terms");
  $("#ed-tab-onto").classList.toggle("on", s === "ontology");
  $("#ed-tab-terms").setAttribute("aria-pressed", String(s === "terms")); // two switches, not tabs: each opens a page
  $("#ed-tab-onto").setAttribute("aria-pressed", String(s === "ontology"));
  $("#ed-tab-articles").classList.toggle("on", s === "articles");
  $("#ed-tab-articles").setAttribute("aria-pressed", String(s === "articles"));
  for (const id of ["ed-new", "ed-table", "ed-board"]) $("#" + id).hidden = s !== "terms";
  for (const id of ["ed-new-class", "ed-new-property"]) $("#" + id).hidden = s !== "ontology";
  $("#ed-new-article").hidden = s !== "articles";
  $("#ed-map").hidden = s === "articles";
  $("#ed-search").placeholder = "Filter this tree…"; // finding anything is the box in the top bar
}

function renderOntoWelcome(moduleId) {
  renderTree();
  const n = O.classes(moduleId).length, p = O.properties(moduleId).length, ni = O.individuals(moduleId).length;
  $("#ed-content").replaceChildren(h("div", { class: "ed-welcome" },
    h("h1", {}, `Ontology of ${moduleTitle(moduleId)}`),
    h("p", { class: "ed-sub" }, n || p ? `${n} classes, ${p} properties${ni ? ` and ${ni} individuals` : ""}. Pick one on the left, or add a new one.`
      : "No classes or properties yet. A class describes a kind of thing that data can be about; a property, what that data says about it."),
    h("p", {}, "The terms say what words mean. The ontology says how the data is shaped: which kinds of things there are (classes), how they link and which values they have (properties), and the rules they follow, such as \"every shipment has exactly one shipper\". A class usually models a term: open the term and choose ", h("em", {}, "Model as a class"), "."),
    h("div", { class: "ed-actions" },
      canWrite ? h("a", { class: "ed-btn primary", href: `#newclass=${encodeURIComponent(moduleId)}` }, "+ New class") : null,
      canWrite ? h("a", { class: "ed-btn", href: `#newproperty=${encodeURIComponent(moduleId)}` }, "+ New property") : null,
      canWrite && n ? h("a", { class: "ed-btn", href: `#newindividual=${encodeURIComponent(moduleId)}` }, "+ New individual") : null,
      n ? h("a", { class: "ed-btn", href: `#map=${encodeURIComponent(moduleId)}&classes` }, "See them on the map") : null)));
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

/** A saved view of a Connections picture: its title, what it is for, and the picture as it was saved. */
function renderConnectionsView(path, v) {
  renderTree();
  editor = null;
  const focus = v.connections.focus;
  const known = kindOf(V, O, focus);
  const lens = known && lensView(V, O, focus, { href: pageCtx().href, go: (k) => go(pageHash(k)), diff: changed.size ? changesNow : null,
    initial: v.connections, stateKey: path, title: v.title, ...pictureSaving(path) });
  $("#ed-content").replaceChildren(...[
    h("p", { class: "small muted" }, "Saved view · ", h("code", {}, path)),
    h("h1", {}, v.title),
    v.description ? h("p", { class: "ed-sub" }, v.description) : null,
    lens || h("p", { class: "ed-error" }, known ? "There is nothing connected to show." : `The picture is about ${focus}, which is no longer in the project. Delete the view, or save a new one.`),
    known ? h("p", { class: "small" }, h("a", { href: `#${pageHash(focus)}` }, `Go to the page of ${V.terms.has(focus) ? V.label(focus) : O.name(focus)}`)) : null].filter(Boolean));
}

async function renderMap(moduleId, what, { at = "", colour = "", view: path = null } = {}) {
  renderTree();
  editor = null;
  // With changes not yet official, the map opens on what they do (compared with the official version).
  let compared = null;
  if (changed.size) {
    const hash = location.hash;
    $("#ed-content").replaceChildren(h("h1", {}, "Map"), h("p", { class: "muted" }, "Comparing with the official version…"));
    compared = await changesNow().catch(() => null);
    if (location.hash !== hash) return; // gone elsewhere meanwhile
  }
  const tree = mapTree(V, O, { what, ...(compared ? { changes: compared.changes, removed: removedOf(compared) } : {}) });
  const start = Math.max(0, at ? tree.keys.indexOf(at) : tree.keys.findIndex((k, i) => tree.kind[i] === "m" && k === moduleId));
  const saved = path && views.has(path) ? readView(views.get(path)) : null;
  // Save as a view: where it is zoomed in, and the colours.
  const saveBtn = canWrite && B ? h("button", { class: "ed-btn", type: "button", onclick: () => {
    const st = view.mapState();
    const key = st.zoomed > 0 ? tree.keys[st.zoomed] : "";
    saveViewDialog({ map: { of: what, at: key, colour: st.mode } }, { path, title: saved?.title || `The ${what}${key ? ` under ${tree.names[st.zoomed]}` : ""}`, what: "this map, as it is now" });
  } }, path ? "Update this view…" : "Save as a view…") : null;
  const hashOf = (i) => pageHash(tree.keys[i]);
  const view = mapView(tree, {
    start, noun: what, colour, tools: saveBtn ? [saveBtn] : [],
    href: (i) => (hashOf(i) ? `#${hashOf(i)}` : null),
    open: (i) => hashOf(i) && go(hashOf(i)),
    detail: (i) => lensView(V, O, tree.keys[i], { href: pageCtx().href, go: (k) => go(pageHash(k)), diff: compared ? changesNow : null, ...pictureSaving() }),
  });
  const other = what === "terms" ? "classes" : "terms";
  const hasClasses = O.classes().length > 0;
  $("#ed-content").replaceChildren(...[
    saved ? h("p", { class: "small muted" }, "Saved view · ", h("code", {}, path)) : null,
    !saved && moduleOf(moduleId).id ? moduleHead(moduleId, "map") : h("h1", {}, saved ? saved.title : "Map"),
    saved?.description ? h("p", { class: "ed-sub" }, saved.description) : null,
    h("p", { class: "ed-sub" }, `Every ${what === "terms" ? "term" : "class"} of the project: the modules on the left, then their top ones, and so on to the right; the taller a branch, the more is below it. Click one to zoom in, the one on the left to go back; select one to see its connections below. `,
      hasClasses ? h("a", { href: `#map=${encodeURIComponent(moduleId)}${other === "classes" ? "&classes" : ""}` }, `Show the ${other}`) : null),
    view].filter(Boolean));
}

async function openItem(v) {
  remember(v);
  const item = O.items.get(v);
  renderTree();
  $("#ed-content").replaceChildren(h("p", { class: "muted" }, `Loading ${O.name(v)}…`));
  let file;
  try {
    const live = B ? await B.read(item.path) : null;
    const text = live ? live.text : V.files.get(item.path).text;
    if (live && live.text !== V.files.get(item.path)?.text) { V.setFile(item.path, live.text); renderTree(); }
    const parsed = V.files.get(item.path);
    file = { path: item.path, sha: live ? live.sha : null, text, prefixes: parsed.prefixes, triples: parsed.triples, error: parsed.error };
  } catch (e) {
    return renderMessage(`Could not load the ${what(item.kind)}`, plainError(e));
  }
  const form = O.toForm(v, file.triples, item.module);
  let shapeSha = null;
  if (form.kind === "class") {
    try {
      const found = SHP.find(v);
      if (found && B) { // its checks as they are now, so a change made elsewhere isn't overwritten
        const live = await B.read(found.path);
        if (live && live.text !== V.files.get(found.path).text) V.setFile(found.path, live.text);
        shapeSha = live ? live.sha : null;
      }
    } catch (e) {
      return renderMessage("Could not load the class's checks", plainError(e));
    }
    form.checks = SHP.toForm(v, item.id);
  }
  const editable = ["class", "object", "datatype", "individual"].includes(form.kind);
  editor = { onto: true, form, original: clone(form), file, id: item.id, dirty: false, shapeSha, readOnly: !canWrite || !!file.error || !editable };
  renderItemForm();
  if (file.error) notice(`This file can't be changed here: ${file.error}`, true);
  else if (!editable) notice(`${KIND_NAMES[form.kind]} properties can't be changed in the editor; change the file instead.`);
}

function openNewItem(moduleId, kind, opts) {
  const form = O.newForm(moduleId, kind, opts);
  if (kind === "class") form.checks = { path: "", node: null, rows: [], isNew: true };
  const name = form.labels[S.defaultLanguage] || "";
  editor = { onto: true, form, original: null, file: { path: "", sha: null, text: "", prefixes: {}, triples: [] },
    id: name ? (kind === "class" ? classId(name) : kind === "individual" ? slugify(name) : propertyId(name)) : "", idTouched: false, dirty: !!name, readOnly: !canWrite };
  renderItemForm();
}

function renderItemForm() {
  if (editor) editor.howMany = null; // made again by howManyField for a relationship
  const { form } = editor;
  renderInspector(form.isNew ? null : form.iri, editor.file.path);
  const lang = S.defaultLanguage;
  const ro = editor.readOnly;
  const isClass = form.kind === "class";
  const isIndividual = form.kind === "individual";
  const name = form.labels[lang] || "";
  // Other languages, and texts without a language tag (common in files written elsewhere).
  const untagged = ["labels", "definitions", "comments"].some((k) => form[k][""]) || (form.otherNames[""] || []).length;
  const others = [...S.languages.filter((l) => l !== lang), ...(untagged ? [""] : [])];
  const toId = isClass ? classId : isIndividual ? slugify : propertyId;

  const text = (fieldName, l, opts = {}) => {
    const props = { class: "ed-input", value: form[fieldName][l] || "", disabled: ro, name: `${fieldName}-${l}`,
      oninput: (e) => {
        form[fieldName][l] = e.target.value;
        if (fieldName === "labels" && l === lang && form.isNew && !editor.idTouched) { editor.id = toId(e.target.value); idInput.value = editor.id; }
        markDirty();
      } };
    return opts.long ? h("textarea", { ...props, rows: opts.rows || 3 }, form[fieldName][l] || "") : h("input", props);
  };
  const field = (label, hint, control, key) => h("label", { class: "ed-field", dataset: key ? { field: key } : {} }, h("span", {}, label), hint ? h("span", { class: "ed-hint" }, hint) : null, control);
  const idInput = h("input", { class: "ed-input", value: editor.id, disabled: ro || !form.isNew, name: "id",
    oninput: (e) => { editor.id = e.target.value.trim(); editor.idTouched = true; markDirty(); } });

  const source = h("pre", { class: "ed-source" });
  const sourceBox = h("details", { class: "ed-section", ontoggle: updateFormState },
    h("summary", {}, h("strong", {}, "Technical details")),
    h("div", { class: "ed-grid2", style: "margin-top:12px" },
      field("Identifier", form.isNew ? `Part of the ${what(form.kind)}'s web address; can't be changed later.` : `Part of the ${what(form.kind)}'s web address.`, idInput, "id"),
      field("File", "", h("input", { class: "ed-input", value: editor.file.path || "(new file)", disabled: true }))),
    h("span", { class: "ed-hint", style: "margin-top:10px" }, "The file as it will be saved (Turtle):"), source);
  editor.source = source;
  editor.sourceBox = sourceBox;
  const problems = h("ul", { class: "ed-problems", "aria-live": "polite" });
  editor.problemsEl = problems;
  const saveBtn = h("button", { class: "ed-btn primary", type: "button", onclick: (e) => { slowWay(e, "save"); saveThen(saveItem); } }, form.isNew ? `Add ${what(form.kind)}` : "Save");
  const status = h("span", { class: "ed-status", role: "status" }, savedNote(form.iri));
  editor.saveBtn = saveBtn;
  editor.saveLabel = saveBtn.textContent;
  editor.statusEl = status;
  $("#ed-sb-save").textContent = status.textContent;

  const statusHelp = { draft: "Still being worked on.", approved: "Agreed and ready to use.", deprecated: "No longer to be used.", withdrawn: "Taken back; it was never right." };
  const hint = h("p", { class: "ed-hint" }, statusHelp[form.status] || "");
  const replaced = h("div", { hidden: form.status !== "deprecated" },
    field("Replaced by", `The ${what(form.kind)} to use instead.`, picker(form, "replacedBy", { single: true, ro, source: isClass ? SOURCES.class : isIndividual ? SOURCES.individual : SOURCES.property }), "replacedBy"));
  const moduleField = S.modules.length > 1 ? field("Module", form.isNew ? "" : "Moving keeps the identifier, so data that uses it stays valid.",
    h("select", { disabled: ro, name: "module", onchange: (e) => { form.module = e.target.value; markDirty(); } },
      S.modules.map((m) => h("option", { value: m.id, selected: m.id === form.module }, m.title))), "module") : null;

  const sections = [];
  sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Name and definition"),
    isClass || isIndividual ? null : field("Kind", "", h("select", { disabled: ro || !form.isNew, name: "kind", onchange: (e) => { form.kind = e.target.value; form.typeIri = NS.owl + (form.kind === "object" ? "ObjectProperty" : "DatatypeProperty"); form.range = ""; markDirty(); renderItemForm(); } },
      ["object", "datatype"].map((k) => h("option", { value: k, selected: k === form.kind }, `${KIND_NAMES[k]}: ${KIND_HINT[k].split(",")[0].toLowerCase()}`))), "kind"),
    field("Name", isClass ? "A kind of thing, in the singular: Shipment, Pallet." : isIndividual ? "The name of this one thing: Speedy Freight, Road transport." : "What it says about a thing: has carrier, gross weight.", text("labels", lang), "label"),
    field(isIndividual ? "Description" : "Definition", isClass ? "What every member of this class is." : isIndividual ? "What it is, if the name doesn't say." : "What the property means.", text("definitions", lang, { long: true }), "definition"),
    isClass && !ro ? assistBox() : null,
    field("Other names", "Other names people use for it. Press Enter after each.", chips(form, lang, ro, "otherNames"), "otherNames"),
    field("Comment", "Notes for people who use it in data: how, and when not.", text("comments", lang, { long: true, rows: 2 }), "comments"),
    isClass ? field("Models the term", "The term in the vocabulary that this class puts into data. Its name and definition are a good start.", picker(form, "term", { single: true, ro, source: SOURCES.term }), "term") : null));

  if (isIndividual) {
    sections.push(...individualSections(form, ro, moduleField, field));
  } else if (isClass) {
    const rulesBox = h("div", { class: "ed-rules", dataset: { field: "rules" } });
    const drawRules = () => rulesBox.replaceChildren(...form.rules.map((r, k) => expressionBox(form.rules, k, { ro, field: `rule-${k}`,
      remove: () => { form.rules.splice(k, 1); drawRules(); markDirty(); } })));
    drawRules();
    const definedBox = h("div", { class: "ed-rules", dataset: { field: "defined" } });
    const drawDefined = () => definedBox.replaceChildren(...form.defined.map((d, k) => expressionBox(form.defined, k, { ro, field: `defined-${k}`, what: "definition",
      remove: () => { form.defined.splice(k, 1); drawDefined(); markDirty(); } })));
    drawDefined();
    const inherited = inheritedRules(form.iri);
    sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Place among the classes"),
      moduleField,
      field("Is a kind of", "Broader classes: every member of this class is also a member of these.", picker(form, "superclasses", { ro, source: SOURCES.class }), "superclasses"),
      field("Exactly the same as", "Classes with exactly the same members, for example the same class in another ontology.", picker(form, "equivalent", { ro, source: SOURCES.class }), "equivalent"),
      field("Never overlaps with", "Classes that can't share a member with this one: nothing is both.", picker(form, "disjoint", { ro, source: SOURCES.class }), "disjoint"),
      disjointGroups(form.iri),
      divisionsField(form, name)));
    sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Full definition (equivalent class)"),
      h("p", { class: "ed-hint" }, `What makes something ${name ? `a ${name}` : "a member"}, and nothing else: for example, "Vehicle and has driver: at least one Person". `
        + "A reasoner then counts everything that fits as a member, even if nobody said so."),
      definedBox,
      ro ? null : h("button", { class: "ed-btn", type: "button", onclick: () => { form.defined.push({ t: "and", items: [form.superclasses[0] || "", newRule()] }); drawDefined(); markDirty(); } }, "+ Add a full definition")));
    sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Rules"),
      h("p", { class: "ed-hint" }, `What is true of every ${name || "member"}: for example, "has shipper: exactly 1 Shipper".`),
      rulesBox,
      ro ? null : h("button", { class: "ed-btn", type: "button", onclick: () => { form.rules.push(newRule()); drawRules(); markDirty(); } }, "+ Add rule"),
      inherited.length ? h("div", { class: "ed-inherited" }, h("h3", {}, "From broader classes"),
        h("ul", {}, inherited.map(([owner, words]) => h("li", {}, words, h("span", { class: "muted small" }, " · from ", h("a", { href: itemHref(owner) }, O.name(owner))))))) : null));
    sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Keys"), keysField(form, name)));
    if (form.checks) sections.push(checksSection(form, ro, name));
    const members = form.iri ? O.membersOf(form.iri) : [];
    if (members.length || (!form.isNew && canWrite)) {
      sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Individuals"),
        h("p", { class: "ed-hint" }, `Named members of this class${name ? ` (particular ${name}s)` : ""}, such as the values a code list allows.`),
        members.length ? h("ul", { class: "ed-members" }, members.map((v) => h("li", {}, h("a", { href: itemHref(v) }, O.name(v))))) : h("p", { class: "muted small" }, "None yet."),
        !form.isNew && canWrite ? h("a", { class: "ed-btn", href: `#newindividual=${encodeURIComponent(form.module)}&type=${encodeURIComponent(editor.id)}` }, "+ Individual") : null));
    }
  } else {
    const limitsBox = h("div", { class: "ed-range-limits" });
    const drawLimits = () => {
      const show = form.kind === "datatype" && form.range;
      limitsBox.replaceChildren(...(show ? [h("span", { class: "ed-hint" }, "Limits: which values fit, such as at least 0, or at most 8 characters."),
        facetRows(() => form.range, form.rangeLimits, ro, markDirty, () => { drawLimits(); markDirty(); })] : []));
    };
    drawLimits();
    const rangeControl = form.kind === "datatype"
      ? h("select", { disabled: ro, name: "range", onchange: (e) => {
        form.range = e.target.value;
        form.rangeLimits.forEach((f) => { f.v = { ...f.v, dt: facetDatatype(form.range, f.f) }; });
        drawLimits();
        markDirty();
      } },
        h("option", { value: "", selected: !form.range }, "Any value"),
        S.datatypeChoices.map(([v, n]) => h("option", { value: v, selected: v === form.range }, n)),
        form.range && !S.datatypeChoices.some(([v]) => v === form.range) ? h("option", { value: form.range, selected: true }, O.name(form.range)) : null)
      : picker(form, "range", { single: true, ro, source: SOURCES.class });
    sections.push(h("section", { class: "ed-section" }, h("h2", {}, "How it is used"),
      moduleField,
      field("Used for", "The classes this property describes. Anything that has it is then a member of these.", picker(form, "domain", { ro, source: SOURCES.class }), "domain"),
      field(form.kind === "datatype" ? "Kind of value" : "Links to", form.kind === "datatype" ? "" : "The class of the things it links to.", rangeControl, "range"),
      form.kind === "datatype" ? limitsBox : null,
      form.kind === "object" ? howManyField(form, ro) : null,
      h("fieldset", { class: "ed-checks", dataset: { field: "characteristics" } }, h("legend", {}, "Characteristics"),
        Object.entries(CHARACTERISTICS).filter(([k, c]) => c.kinds.includes(form.kind) && !(form.kind === "object" && HOW_MANY.includes(k))).map(([k, c]) => h("label", { class: "ed-check" },
          h("input", { type: "checkbox", checked: !!form.characteristics[k], disabled: ro, onchange: (e) => { form.characteristics[k] = e.target.checked; markDirty(); } }),
          h("span", {}, h("strong", {}, c.label), " ", h("span", { class: "ed-hint" }, c.hint))))),
      field("Is a kind of", "Broader properties: whatever has this property also has these.", picker(form, "superproperties", { ro, source: SOURCES.property }), "superproperties"),
      form.kind === "object" ? field("Other direction", "The property that says the same, the other way round: \"carries\" for \"carried by\".", picker(form, "inverse", { single: true, ro, source: SOURCES.property }), "inverse") : null,
      field("Same as", "Properties that mean exactly the same, for example in another ontology: whatever has one has the other.", picker(form, "sameProperties", { ro, source: SOURCES.property }), "sameProperties"),
      field("Never together with", "Properties that never link the same two things: \"parent of\" and \"married to\".", picker(form, "disjointProperties", { ro, source: SOURCES.property }), "disjointProperties"),
      form.kind === "object" ? chainsField(form) : null));
  }
  sections.push(usedBySection(form));
  if (others.length) {
    sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Other languages"),
      others.map((l) => h("div", { class: "ed-lang" }, h("h3", {}, l ? langName(l) : "Without a language"),
        h("div", { class: "ed-grid2" }, field("Name", "", text("labels", l)), field("Other names", "", chips(form, l, ro, "otherNames"))),
        field("Definition", "", text("definitions", l, { long: true, rows: 2 })),
        form.comments[l] ? field("Comment", "", text("comments", l, { long: true, rows: 2 })) : null))));
  }
  sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Status"),
    field("Status", "", h("select", { disabled: ro, name: "status", onchange: (e) => { form.status = e.target.value; form.deprecated = form.status === "deprecated"; replaced.hidden = form.status !== "deprecated"; hint.textContent = statusHelp[form.status] || ""; markDirty(); } },
      form.status ? null : h("option", { value: "", selected: true }, "(none)"),
      Object.keys(S.statuses).map((k) => h("option", { value: k, selected: k === form.status }, k[0].toUpperCase() + k.slice(1)))), "status"),
    hint, replaced));
  if (form.kept.length) {
    const list = h("ul", { class: "ed-kept" });
    const drawKept = () => list.replaceChildren(...form.kept.map((k, i) => h("li", {}, h("span", {}, k.words),
      ro ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": `Remove: ${k.words}`, onclick: () => { form.kept.splice(i, 1); drawKept(); markDirty(); } }, "Remove"))));
    drawKept();
    sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Other facts"),
      h("p", { class: "ed-hint" }, `Statements this form has no field for, in words. They are saved as they are; change them in the file or in an ontology tool.`),
      list));
  }

  const page = `${isIndividual ? "i" : "o"}/${encodeURIComponent(editor.id)}.html`;
  const view = form.isNew ? null : h("a", { href: S.siteUrl ? S.siteUrl + page : "../" + page, target: "_blank", rel: "noopener", class: "small" }, "View on the website");
  $("#ed-content").replaceChildren(h("form", { class: "ed-form", onsubmit: (e) => { e.preventDefault(); saveItem(); } },
    form.isNew || form.kind !== "class" ? null : breadcrumbs(form.iri, (v) => (O.items.get(v)?.parents || []).filter((p) => O.items.has(p)), (v) => O.name(v), itemHref),
    kindLine(form.kind),
    h("div", { class: "ed-form-title" }, h("h1", {}, form.isNew ? `New ${what(form.kind)} in ${moduleTitle(form.module)}` : name || editor.id), statusMark(form)),
    h("p", { class: "ed-sub" }, form.isNew ? "Fill in at least a name; a definition helps everyone."
      : [moduleTitle(form.module), " · ", readLink(form.iri), view ? " · " : "", view]),
    liveSummary(),
    form.isNew ? null : onPage(feedbackSection(form.iri)),
    ...sections, form.isNew ? null : onPage(historySection(editor.file.path)), sourceBox, effectsBox(), problems,
    ro ? h("p", { class: "muted" }, B ? `You can't change this ${what(form.kind)} here.` : ["Viewing only. ", h("a", { href: "#signin" }, "Sign in"), " to make changes."])
      : h("div", { class: "ed-actions" }, ...saveButtons(saveBtn, saveItem),
        h("button", { class: "ed-btn", type: "button", onclick: discard }, form.isNew ? "Cancel" : "Undo changes"),
        form.isNew || !isClass ? null : h("button", { class: "ed-btn", type: "button", onclick: () => go(`newclass=${form.module}&under=${encodeURIComponent(editor.id)}`) }, "+ Narrower class"),
        form.isNew || !isClass ? null : h("button", { class: "ed-btn", type: "button", onclick: () => go(`newproperty=${form.module}&domain=${encodeURIComponent(editor.id)}`) }, "+ Property"),
        status,
        form.isNew ? null : moreMenu([
          ["deprecated", "withdrawn"].includes(O.items.get(form.iri)?.status) ? null : { label: "Change identifier…", run: askRename },
          { label: "Copy link", run: copyLink },
          { label: `Delete ${what(form.kind)}…`, run: askDeleteItem, danger: true }]))));
  foldSections($(".ed-form"), itemSummaries(form, others));
  addHelp($(".ed-form"));
  trackVisits($(".ed-form"));
  updateFormState();
  renderTree();
}

/** An individual's form: the classes it is a member of, and its values (a property and a value per row).
 * Properties meant for its classes are offered first. */
function individualSections(form, ro, moduleField, field) {
  const rows = h("div", { class: "ed-values", dataset: { field: "values" } });
  const k = classIndex(O.g);
  const mine = () => new Set(form.types.flatMap((t) => k.up(t)));
  const suggested = () => O.sorted(O.properties().filter((p) => ["object", "datatype"].includes(p.kind)
    && O.g.objects({ t: "iri", v: p.iri }, NS.rdfs + "domain").some((d) => mine().has(d.v))
    && !form.values.some((x) => x.prop === p.iri)).map((p) => p.iri));
  const rangeOf = (prop) => (O.g.objects({ t: "iri", v: prop }, NS.rdfs + "range").find((o) => o.t === "iri") || {}).v || "";
  const valueControl = (x) => {
    const kind = O.items.get(x.prop)?.kind;
    if (kind === "object" || (x.o && x.o.t === "iri")) {
      const box = { v: x.o && x.o.t === "iri" ? x.o.v : "" };
      return picker(box, "v", { single: true, ro, source: SOURCES.individual, onchange: () => { x.o = box.v ? { t: "iri", v: box.v } : null; markDirty(); } });
    }
    const dt = (x.o && x.o.dt) || (rangeOf(x.prop) && O.isDatatype(rangeOf(x.prop)) && rangeOf(x.prop) !== NS.xsd + "string" ? rangeOf(x.prop) : "");
    const kindName = dt ? S.datatypeNames[dt] || dt.split("#").pop() : "text";
    return h("input", { class: "ed-input", value: x.o ? x.o.v : "", disabled: ro, "aria-label": `Value (${kindName})`, placeholder: kindName,
      oninput: (e) => { x.o = { t: "lit", v: e.target.value.trim(), lang: (x.o && x.o.lang) || "", dt }; markDirty(); } });
  };
  const draw = () => {
    rows.replaceChildren(...form.values.map((x, i) => h("div", { class: "ed-value", dataset: { field: `value-${i}` } },
      h("div", { class: "ed-rule-prop" }, picker(x, "prop", { single: true, ro, source: SOURCES.property, onchange: () => { x.o = null; draw(); markDirty(); } })),
      h("div", { class: "ed-rule-value" }, x.prop ? valueControl(x) : h("span", { class: "muted small" }, "Choose a property first")),
      ro ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": "Remove value", onclick: () => { form.values.splice(i, 1); draw(); markDirty(); } }, "Remove"))));
    const offer = ro ? [] : suggested();
    hints.replaceChildren(...(offer.length ? ["For its classes: ", ...offer.flatMap((p, i) => [i ? ", " : "",
      h("button", { class: "ed-btn link", type: "button", onclick: () => { form.values.push({ prop: p, o: null }); draw(); markDirty(); } }, O.name(p))])] : []));
  };
  const hints = h("p", { class: "ed-hint" });
  draw();
  return [
    h("section", { class: "ed-section" }, h("h2", {}, "What it is"),
      moduleField,
      field("Is a", "The classes it is a member of: a carrier, a transport mode.", picker(form, "types", { ro, source: SOURCES.class, onchange: () => draw() }), "types"),
      field("Same as", "Other names for the same thing, such as the same individual in another dataset.", picker(form, "sameAs", { ro, source: SOURCES.individual }), "sameAs"),
      field("Different from", "Individuals that are surely not this one, even if they look alike. Reasoners don't assume that two names mean two things.",
        picker(form, "differentFrom", { ro, source: SOURCES.individual }), "differentFrom")),
    h("section", { class: "ed-section" }, h("h2", {}, "Values"),
      h("p", { class: "ed-hint" }, "What is known about it: a property, and its value. A relationship links to another individual."),
      rows, hints,
      ro ? null : h("button", { class: "ed-btn", type: "button", onclick: () => { form.values.push({ prop: "", o: null }); draw(); markDirty(); } }, "+ Add value")),
  ];
}

/** The problems of the open class or property. Errors that were already there before this change (in a
 * file written elsewhere) don't block saving: they are warnings, so people can still fix other things. */
function ontoProblems() {
  const file = editor.form.isNew ? null : editor.file;
  const problems = [...O.check(editor.form, editor.id, file), ...(editor.form.checks ? SHP.check(editor.form.checks, O) : [])];
  if (!editor.original) return problems;
  if (!editor.before) editor.before = new Set(O.check(editor.original, editor.id, file).filter((p) => p.level === "error").map((p) => p.message));
  return problems.map((p) => (p.level === "error" && editor.before.has(p.message)
    ? { ...p, level: "warning", message: `${p.message} (This was already so before your change.)` } : p));
}

/** Groups of classes that never overlap (owl:AllDisjointClasses in a module's _ontology.ttl) with `v` in them. */
function disjointGroups(v) {
  if (!v) return null;
  const groups = [];
  for (const x of O.g.subjects(NS.rdf + "type", { t: "iri", v: NS.owl + "AllDisjointClasses" })) {
    for (const m of O.g.objects(x, NS.owl + "members")) {
      const members = O.g.list(m).filter((c) => c.t === "iri").map((c) => c.v);
      if (members.includes(v)) groups.push(members.filter((c) => c !== v));
    }
  }
  return groups.length ? h("p", { class: "ed-hint" }, "Also never overlaps, in a group of classes written in the module's _ontology.ttl: ",
    groups.map((g, i) => [i ? "; " : "", g.map((c, j) => [j ? ", " : "", itemHref(c) ? h("a", { href: itemHref(c) }, O.name(c)) : O.name(c)])])) : null;
}

/** A field of lists, each a row of chips: chains (properties one after the other), keys (properties that
 * together identify a member) and divisions (the classes a class is divided into). `say(list)` puts a row
 * in words. */
function listsField(form, key, { label, hint, source, repeat = false, what, add, say, empty }) {
  const box = h("div", { class: "ed-rules" });
  const prefix = { chains: "chain", keys: "key", divisions: "division" }[key];
  const draw = () => box.replaceChildren(...form[key].map((_, k) => {
    const words = h("p", { class: "ed-expr-words muted small" });
    const update = () => { words.textContent = say(form[key][k]); }; // the picker replaces the list: read it afresh
    update();
    return h("div", { class: "ed-expr", dataset: { field: `${prefix}-${k}` } },
      h("div", { class: key === "chains" ? "ed-chain" : null }, picker(form[key], k, { ro: editor.readOnly, repeat, source, onchange: () => { update(); markDirty(); } })),
      h("div", { class: "ed-expr-foot" }, words, editor.readOnly ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": `Remove ${what}`,
        onclick: () => { form[key].splice(k, 1); draw(); markDirty(); } }, "Remove")));
  }));
  draw();
  return h("div", { class: "ed-field", dataset: { field: key } }, h("span", {}, label), h("span", { class: "ed-hint" }, hint),
    box, form[key].length || editor.readOnly ? null : empty ? h("span", { class: "muted small" }, empty) : null,
    editor.readOnly ? null : h("button", { class: "ed-btn", type: "button", onclick: () => { form[key].push([]); draw(); markDirty(); } }, add));
}

/** "Follows from": property chains. "has vehicle, then has driver" for "has driver of shipment" says: if a
 * shipment has a vehicle, and that vehicle has a driver, the shipment has that driver too. */
function chainsField(form) {
  const name = (form.labels[S.defaultLanguage] || "").trim() || "this property";
  const L = (i) => String.fromCharCode(65 + i);
  return listsField(form, "chains", { label: "Follows from", what: "chain", add: "+ Add a chain", source: SOURCES.property, repeat: true,
    hint: "Properties one after the other that imply this one: \"has vehicle\", then \"has driver\" gives a shipment's driver.",
    say: (chain) => (chain.length < 2 ? "Choose two or more properties, in order."
      : `Means: if A ${chain.map((p, i) => `${i ? `, and ${L(i)} ` : ""}${O.name(p)} ${L(i + 1)}`).join("")}, then A ${name} ${L(chain.length)}.`) });
}

/** "Identified by": keys (owl:hasKey). */
function keysField(form, name) {
  return listsField(form, "keys", { label: "Identified by", what: "key", add: "+ Add a key", source: SOURCES.property,
    hint: "Properties whose values together identify a member: two members with the same values are the same thing.",
    say: (key) => (!key.length ? "Choose one or more properties." : `Means: no two different ${name || "members"}s have the same ${key.map((p) => O.name(p)).join(" and ")}.`) });
}

/** "Is divided into": a disjoint union (owl:disjointUnionOf). */
function divisionsField(form, name) {
  return listsField(form, "divisions", { label: "Is divided into", what: "division", add: "+ Divide into kinds", source: SOURCES.class,
    hint: "Kinds that together make up this class, without overlap: every member is exactly one of them.",
    say: (parts) => (parts.length < 2 ? "Choose two or more classes."
      : `Means: every ${name || "member"} is exactly one of ${parts.map((c) => O.name(c)).join(", ")}; each of them is a kind of ${name || "this class"}.`) });
}

// -- the class-expression builder -----------------------------------------------------------------------

const COUNTED = ["exactly", "min", "max"];
const GROUPS = { and: "all of", or: "any of" };
const restrictionOf = (x) => x && typeof x === "object" && !x.fixed && (x.t || "restriction") === "restriction";

/** A rule, or a full definition, in the class-expression builder: in words (groups of "all of" / "any of" /
 * "not", and rules of property · how many · what), or as text in Manchester syntax. Both views edit the
 * same expression, `holder[key]`; a sentence below says what it means. */
function expressionBox(holder, key, { ro = false, remove = null, field = "", what = "rule" } = {}) {
  const x0 = holder[key];
  if (x0.fixed || x0.t === "fixed") {
    return h("div", { class: "ed-rule fixed", dataset: { field } }, h("span", {}, x0.fixed || x0.words),
      h("span", { class: "muted small" }, " · kept as written; change it in the file"),
      ro || !remove ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": `Remove ${what}`, onclick: remove }, "Remove"));
  }
  let mode = "words";
  const box = h("div", { class: "ed-expr", dataset: { field } });
  const body = h("div", { class: "ed-expr-body" });
  const words = h("p", { class: "ed-expr-words muted small", "aria-live": "polite" });
  const toggle = h("button", { class: "ed-btn link", type: "button", "aria-pressed": "false", title: "Write it in Manchester syntax, as in Protégé" });
  const say = () => { words.textContent = `Means: ${expressionWords(holder[key], (v) => (v === NS.owl + "Thing" ? "thing" : O.name(v)))}.`; };
  const changed = () => { say(); markDirty(); };
  const redraw = () => { draw(); changed(); };
  function draw() {
    toggle.textContent = mode === "words" ? "As text" : "In words";
    toggle.setAttribute("aria-pressed", String(mode === "text"));
    body.replaceChildren(mode === "words" ? exprNode(holder, key, { ro, changed, redraw, top: true }) : exprText(holder, key, { ro, changed }));
    say();
  }
  toggle.onclick = () => {
    if (mode === "words" && O.expressionText(holder[key]) === null) return toast("Part of this is kept as written, so it can't be shown as text.");
    mode = mode === "words" ? "text" : "words";
    draw();
  };
  draw();
  box.append(body, h("div", { class: "ed-expr-foot" }, words, h("span", { class: "ed-expr-actions" }, toggle,
    ro || !remove ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": `Remove ${what}`, onclick: remove }, "Remove"))));
  return box;
}

/** One part of an expression in words; `parent[key]` is a class (a string), a group, a "not", "one of" or a rule. */
function exprNode(parent, key, ctx) {
  const { ro, changed, redraw } = ctx;
  const x = parent[key];
  const set = (y) => { parent[key] = y; redraw(); };
  if (typeof x === "string") {
    return h("div", { class: "ed-expr-class" },
      h("div", { class: "ed-rule-value" }, picker(parent, key, { single: true, ro, source: SOURCES.value, onchange: changed })),
      ro ? null : combineMenu(x, set, ctx.top, false, O.isDatatype(x || "-")));
  }
  const t = x.t || "restriction";
  if (t === "and" || t === "or") {
    const items = x.items.map((_, k) => h("div", { class: "ed-expr-item" }, exprNode(x.items, k, { ...ctx, top: false }),
      ro ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": "Remove this part", title: "Remove this part",
        onclick: () => { x.items.splice(k, 1); if (x.items.length === 1) parent[key] = x.items[0]; redraw(); } }, "×")));
    return h("div", { class: "ed-expr-group" },
      h("div", { class: "ed-expr-head" },
        h("select", { disabled: ro, "aria-label": "All or any", onchange: (e) => { x.t = e.target.value; redraw(); } },
          Object.entries(GROUPS).map(([v, w]) => h("option", { value: v, selected: v === t }, w))),
        ro ? null : h("span", { class: "ed-expr-add" },
          h("button", { class: "ed-btn link", type: "button", onclick: () => { x.items.push(""); redraw(); } }, "+ class"),
          h("button", { class: "ed-btn link", type: "button", onclick: () => { x.items.push(newRule()); redraw(); } }, "+ rule"),
          h("button", { class: "ed-btn link", type: "button", onclick: () => { x.items.push({ t: t === "and" ? "or" : "and", items: ["", ""] }); redraw(); } }, `+ ${t === "and" ? "any of" : "all of"}`))),
      items);
  }
  if (t === "not") {
    return h("div", { class: "ed-expr-group not" },
      h("div", { class: "ed-expr-head" }, h("strong", {}, "not"),
        ro ? null : h("button", { class: "ed-btn link", type: "button", onclick: () => set(x.item) }, "Drop the not")),
      h("div", { class: "ed-expr-item" }, exprNode(x, "item", { ...ctx, top: false })));
  }
  if (t === "facets") {
    return h("div", { class: "ed-expr-group" },
      h("div", { class: "ed-expr-head" },
        h("select", { disabled: ro, "aria-label": "Kind of value", onchange: (e) => { x.base = e.target.value; redraw(); } },
          S.datatypeChoices.map(([v, n]) => h("option", { value: v, selected: v === x.base }, n)),
          S.datatypeChoices.some(([v]) => v === x.base) ? null : h("option", { value: x.base, selected: true }, O.name(x.base))),
        h("strong", {}, "with limits"),
        ro ? null : h("button", { class: "ed-btn link", type: "button", onclick: () => set(x.base) }, "Drop the limits")),
      facetRows(() => x.base, x.facets, ro, changed, redraw));
  }
  if (t === "oneOf") {
    const holder = { iris: x.items.filter((i) => i.t === "iri").map((i) => i.v) };
    const values = x.items.filter((i) => i.t !== "iri");
    return h("div", { class: "ed-expr-group" }, h("div", { class: "ed-expr-head" }, h("strong", {}, "one of")),
      values.length ? h("p", { class: "muted small" }, `Values: ${values.map((i) => i.v).join(", ")} (change them as text)`)
        : picker(holder, "iris", { ro, source: SOURCES.individual, onchange: () => { x.items = holder.iris.map((v) => ({ t: "iri", v })); changed(); } }));
  }
  return ruleNode(x, ctx, set);
}

/** A rule: [property] [at least one | only | exactly | at least | at most | is | itself] [n] [what]. */
function ruleNode(r, ctx, set) {
  const { ro, changed, redraw } = ctx;
  const kind = O.items.get(r.prop)?.kind;
  const count = h("input", { class: "ed-input ed-count-input", type: "number", min: 0, step: 1, value: r.n, disabled: ro, "aria-label": "How many",
    oninput: (e) => { r.n = e.target.value === "" ? "" : Number(e.target.value); changed(); } });
  const hows = { ...HOW, value: "is", ...(kind === "datatype" ? {} : { self: "itself" }) };
  const value = () => {
    if (r.how === "self") return null;
    if (r.how === "value") {
      if (kind === "datatype" || (r.value && r.value.t === "lit")) {
        const range = (O.g.objects({ t: "iri", v: r.prop }, NS.rdfs + "range").find((o) => o.t === "iri") || {}).v || "";
        const dt = (r.value && r.value.dt) || (range && O.isDatatype(range) && range !== NS.xsd + "string" ? range : "");
        const kindName = dt ? S.datatypeNames[dt] || dt.split("#").pop() : "text";
        return h("input", { class: "ed-input ed-rule-value", value: r.value ? r.value.v : "", disabled: ro, placeholder: kindName, "aria-label": `Value (${kindName})`,
          oninput: (e) => { r.value = { t: "lit", v: e.target.value.trim(), lang: "", dt }; changed(); } });
      }
      const box = { v: r.value && r.value.t === "iri" ? r.value.v : "" };
      return h("div", { class: "ed-rule-value" }, picker(box, "v", { single: true, ro, source: SOURCES.individual, onchange: () => { r.value = box.v ? { t: "iri", v: box.v } : ""; changed(); } }));
    }
    if (typeof r.value === "string") {
      return h("div", { class: "ed-expr-class ed-rule-value" }, picker(r, "value", { single: true, ro, source: SOURCES.value, onchange: changed }),
        ro ? null : combineMenu(r.value, (y) => { r.value = y; redraw(); }, false, true, !!r.value && O.isDatatype(r.value)));
    }
    return h("div", { class: "ed-expr-nested" }, exprNode(r, "value", { ...ctx, top: false }));
  };
  return h("div", { class: "ed-rule" },
    h("div", { class: "ed-rule-prop" }, picker(r, "prop", { single: true, ro, source: SOURCES.property, onchange: redraw })),
    r.inverse ? h("span", { class: "ed-tag", title: "The rule is about the other direction of the property" }, "the other way round") : null,
    h("select", { disabled: ro, "aria-label": "How many values", onchange: (e) => {
      const was = r.how;
      r.how = e.target.value;
      if ((was === "value") !== (r.how === "value") || r.how === "self") r.value = "";
      redraw();
    } }, Object.entries(hows).map(([v, w]) => h("option", { value: v, selected: v === r.how }, w))),
    COUNTED.includes(r.how) ? count : null,
    value());
}

const newRule = () => ({ prop: "", how: "some", n: 1, value: "" });

// Limits on a kind of value, in words; texts get lengths and a pattern, other kinds comparisons.
const FACET_CHOICES = { minInclusive: "at least", minExclusive: "more than", maxInclusive: "at most", maxExclusive: "less than",
  minLength: "at least … characters", maxLength: "at most … characters", length: "exactly … characters", pattern: "matching the pattern" };
const TEXT_TYPES = ["string", "normalizedString", "token", "anyURI", "language", "Name", "NCName"].map((n) => NS.xsd + n);
const isText = (base) => TEXT_TYPES.includes(base) || base === NS.rdf + "langString";
const defaultFacet = (base) => (isText(base) ? "maxLength" : "minInclusive");

/** Rows of limits on a kind of value (`base()`): [at least | more than | ... ] [value] ×, and "+ limit". */
function facetRows(base, facets, ro, changed, redraw) {
  const fit = (f) => (isText(base()) ? ["minLength", "maxLength", "length", "pattern"] : ["minInclusive", "minExclusive", "maxInclusive", "maxExclusive", "pattern"]).includes(f);
  const rows = facets.map((f, k) => h("div", { class: "ed-expr-item ed-facet" },
    h("select", { disabled: ro, "aria-label": "Limit", onchange: (e) => { f.f = e.target.value; f.v = { ...f.v, dt: facetDatatype(base(), f.f) }; changed(); } },
      Object.entries(FACET_CHOICES).filter(([v]) => fit(v) || v === f.f).map(([v, w]) => h("option", { value: v, selected: v === f.f }, w))),
    h("input", { class: "ed-input", value: f.v ? f.v.v : "", disabled: ro, "aria-label": "Limit value",
      placeholder: f.f === "pattern" ? "^ACME-[0-9]+$" : f.f.endsWith("Length") || f.f === "length" ? "8" : S.datatypeNames[base()] || "value",
      oninput: (e) => { f.v = { t: "lit", v: e.target.value.trim(), lang: "", dt: (f.v && f.v.dt) || facetDatatype(base(), f.f) }; changed(); } }),
    ro ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": "Remove this limit", onclick: () => { facets.splice(k, 1); redraw(); } }, "×")));
  return h("div", { class: "ed-facets" }, rows,
    ro ? null : h("button", { class: "ed-btn link", type: "button", onclick: () => {
      const f = defaultFacet(base());
      facets.push({ f, v: { t: "lit", v: "", lang: "", dt: facetDatatype(base(), f) } });
      redraw();
    } }, "+ limit"));
}

/** "Combine…": turn a class into a group, a "not", a list of individuals or a rule. */
function combineMenu(x, set, top, filler = false, datatype = false) {
  const options = { ...(datatype ? { facets: "with limits: at least, at most, …" } : {}),
    and: "all of: this and…", or: "any of: this or…", not: "not this", oneOf: "one of these individuals", rule: "a rule about a property" };
  if (filler || datatype) delete options.oneOf;
  if (datatype) delete options.rule;
  return h("select", { class: "ed-expr-combine", "aria-label": "Combine", title: "Combine with other classes and rules",
    onchange: (e) => {
      const v = e.target.value;
      e.target.value = "";
      set(v === "facets" ? { t: "facets", base: x, facets: [{ f: defaultFacet(x), v: { t: "lit", v: "", lang: "", dt: facetDatatype(x, defaultFacet(x)) } }] }
        : v === "and" || v === "or" ? { t: v, items: [x, ""] } : v === "not" ? { t: "not", item: x } : v === "oneOf" ? { t: "oneOf", items: [] } : newRule());
    } }, h("option", { value: "", selected: true }, "Combine…"), Object.entries(options).map(([v, w]) => h("option", { value: v }, w)));
}

/** The expression as text in Manchester syntax, checked as people type, with names suggested. */
function exprText(holder, key, { ro, changed }) {
  const area = h("textarea", { class: "ed-input ed-expr-text", rows: 2, disabled: ro, spellcheck: "false", "aria-label": "In Manchester syntax", role: "combobox", "aria-autocomplete": "list",
    placeholder: "Vehicle and (hasDriver some Person)" });
  area.value = O.expressionText(holder[key]) || "";
  const message = h("p", { class: "ed-expr-error", role: "status" }, area.value.includes("…") ? "Replace each … with a name." : "");
  const menu = h("ul", { class: "ed-suggest", role: "listbox", hidden: true });
  let hits = [];
  let active = 0;
  const word = () => /(?:'[^']*|[\w:.-]*)$/.exec(area.value.slice(0, area.selectionStart))[0];
  const close = () => { menu.hidden = true; hits = []; markActive(area, menu, -1); };
  const pick = (v) => {
    const w = word();
    const name = O.manchesterName(v);
    const at = area.selectionStart - w.length;
    area.value = area.value.slice(0, at) + name + area.value.slice(area.selectionStart);
    area.selectionStart = area.selectionEnd = at + name.length;
    close();
    check();
  };
  const suggest = () => {
    const w = word().replace(/^'/, "");
    hits = w.length < 2 ? [] : [...S.datatypeChoices.filter(([, n]) => n.startsWith(w.toLowerCase())).map(([v]) => v), ...O.search(w, { limit: 8 })].slice(0, 8);
    active = 0;
    menu.replaceChildren(...hits.map((v, n) => h("li", { role: "option", class: n === active ? "active" : null, onmousedown: (e) => { e.preventDefault(); pick(v); } },
      O.manchesterName(v), h("small", {}, O.name(v)))));
    menu.hidden = !hits.length;
    markActive(area, menu, active);
  };
  // The expression changes as soon as the text makes sense; a mistake is shown after a pause in typing.
  let timer = null;
  const check = (now = true) => {
    clearTimeout(timer);
    try {
      holder[key] = O.parseExpression(area.value);
      message.textContent = "";
      area.removeAttribute("aria-invalid");
      changed();
    } catch (e) {
      if (!(e instanceof ExpressionError)) throw e;
      const show = () => { message.textContent = e.message; area.setAttribute("aria-invalid", "true"); };
      if (now) show();
      else timer = setTimeout(show, 900);
    }
  };
  area.addEventListener("input", () => { check(false); suggest(); });
  area.addEventListener("blur", () => { setTimeout(close, 100); check(); });
  area.addEventListener("keydown", (e) => {
    if (menu.hidden) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      active = (active + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length;
      markActive(input, menu, active);
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      pick(hits[active]);
    } else if (e.key === "Escape") close();
  });
  return h("div", { class: "ed-expr-textbox" }, h("div", { class: "ed-expr-textwrap" }, area, menu), message,
    h("p", { class: "ed-hint" }, "Use and, or, not, some, only, value, min, max, exactly, and brackets. Write names as identifiers (hasDriver), prefix:name, or 'in quotes'."));
}

/** "Checks on data (SHACL)": the SHACL property shapes of the class, a row each. Unlike rules (what is true of every
 * member, which a reasoner uses), checks say what data must contain to be accepted. */
function checksSection(form, ro, name) {
  const box = h("div", { class: "ed-checklist", dataset: { field: "checks" } });
  const blank = () => ({ prop: "", min: "", max: "", value: "", values: [], pattern: "", message: "", severity: "", extra: [] });
  const draw = () => {
    box.replaceChildren(...form.checks.rows.map((r, k) => checkRow(r, k, ro, () => { form.checks.rows.splice(k, 1); draw(); markDirty(); })));
    fromRules.hidden = ro || form.checks.rows.length > 0;
  };
  const fromRules = h("button", { class: "ed-btn", type: "button", onclick: () => {
    const rows = SHP.fromRules(O, form.iri || O.iriFor("class", editor.id));
    if (!rows.length) return toast("This class has no rules or properties to start from.");
    form.checks.rows.push(...rows);
    draw();
    markDirty();
  } }, "Start from the rules");
  draw();
  const where = form.checks.path || `${SHP.dirs[0]}/${editor.id || "…"}.ttl`;
  return h("section", { class: "ed-section" }, h("h2", {}, "Checks on data (SHACL)"),
    h("p", { class: "ed-hint" }, `What data about a ${name || "member"} must contain to be accepted, for example "tracking number: exactly 1, text". `
      + `Rules say what is true; checks catch mistakes in data. They are SHACL rules, saved in ${where}.`),
    box,
    ro ? null : h("div", { class: "ed-actions-inline" },
      h("button", { class: "ed-btn", type: "button", onclick: () => { form.checks.rows.push(blank()); draw(); markDirty(); } }, "+ Add check"),
      fromRules));
}

/** One check: [property] at least [n] at most [n] [class or kind of value], and in More: the values allowed,
 * a pattern, the message shown when data fails, and how serious it is. */
function checkRow(r, k, ro, remove) {
  const del = ro ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": "Remove check", onclick: remove }, "Remove");
  if (r.fixed) {
    return h("div", { class: "ed-rule fixed", dataset: { field: `check-${k}` } }, h("span", {}, r.fixed),
      h("span", { class: "muted small" }, " · kept as written; change it in the file"), del);
  }
  const num = (key, label) => h("label", { class: "ed-inline" }, h("span", { class: "small muted" }, label),
    h("input", { class: "ed-input ed-count-input", type: "number", min: 0, step: 1, value: r[key], disabled: ro, "aria-label": label,
      oninput: (e) => { r[key] = e.target.value === "" ? "" : Number(e.target.value); markDirty(); } }));
  // The values allowed: individuals when the value is a class, otherwise typed text.
  const allowed = h("div", { class: "ed-allowed" });
  const drawAllowed = () => {
    const isClass = r.value && !O.isDatatype(r.value);
    if (isClass) {
      const holder = { iris: r.values.filter((x) => x.t === "iri").map((x) => x.v) };
      allowed.replaceChildren(h("span", { class: "small muted" }, "Only these"),
        picker(holder, "iris", { ro, source: SOURCES.individual, onchange: () => { r.values = holder.iris.map((v) => ({ t: "iri", v })); markDirty(); } }));
    } else {
      const dt = r.value && r.value !== NS.xsd + "string" ? r.value : "";
      allowed.replaceChildren(h("span", { class: "small muted" }, "Only these, separated by commas"),
        h("input", { class: "ed-input", disabled: ro, value: r.values.map((x) => (x.t === "iri" ? O.name(x.v) : x.v)).join(", "), "aria-label": "Allowed values",
          oninput: (e) => { r.values = e.target.value.split(",").map((x) => x.trim()).filter(Boolean).map((v) => ({ t: "lit", v, lang: "", dt })); markDirty(); } }));
    }
  };
  drawAllowed();
  const more = h("details", { class: "ed-check-more", open: !!(r.values.length || r.pattern || r.message || r.severity) },
    h("summary", { class: "small" }, "More"),
    allowed,
    h("label", { class: "ed-inline" }, h("span", { class: "small muted" }, "Pattern"),
      h("input", { class: "ed-input", disabled: ro, value: r.pattern, placeholder: "for example ^ACME-[0-9]+$", "aria-label": "Pattern",
        oninput: (e) => { r.pattern = e.target.value; markDirty(); } })),
    h("label", { class: "ed-inline" }, h("span", { class: "small muted" }, "Message"),
      h("input", { class: "ed-input", disabled: ro, value: r.message, placeholder: "What to tell whoever made the data", "aria-label": "Message",
        oninput: (e) => { r.message = e.target.value; markDirty(); } })),
    h("label", { class: "ed-inline" }, h("span", { class: "small muted" }, "When it fails"),
      h("select", { disabled: ro, "aria-label": "How serious", onchange: (e) => { r.severity = e.target.value; markDirty(); } },
        Object.entries(SEVERITIES).map(([v, w]) => h("option", { value: v, selected: v === r.severity }, w === "Error" ? "Refuse the data (error)" : w === "Warning" ? "Warn" : "Note it")))));
  return h("div", { class: "ed-check-row", dataset: { field: `check-${k}` } },
    h("div", { class: "ed-rule" },
      h("div", { class: "ed-rule-prop" }, picker(r, "prop", { single: true, ro, source: SOURCES.property })),
      num("min", "at least"), num("max", "at most"),
      h("div", { class: "ed-rule-value" }, picker(r, "value", { single: true, ro, source: SOURCES.value, onchange: drawAllowed })),
      del),
    more);
}

/** Rules of the broader classes, in words: [[owner, words]]. */
function inheritedRules(v) {
  if (!v) return [];
  const out = [];
  for (const owner of O.ancestors(v)) {
    for (const b of O.g.objects({ t: "iri", v: owner }, NS.rdfs + "subClassOf")) {
      if (b.t === "bnode") out.push([owner, O.describe(b)]);
    }
  }
  return out;
}

function changedFields(before, after) {
  return Object.keys(FIELD_WORDS).filter((k) => sameJson(before[k]) !== sameJson(after[k])).map((k) => FIELD_WORDS[k]);
}

async function saveItem() {
  if (!editor || editor.readOnly || editor.saving) return;
  if (!editor.dirty && !editor.form.isNew) return nothingToSave();
  editor.attempted = true;
  const { form } = editor;
  if (ontoProblems().some((p) => p.level === "error")) {
    editor.dirty = true;
    updateFormState();
    (editor.errorSummaryEl || editor.problemsEl).scrollIntoView({ block: "center" });
    editor.errorSummaryEl?.focus({ preventScroll: true });
    return;
  }
  const isNew = !!form.isNew;
  const id = editor.id;
  const target = { ...O.tidy(form), iri: isNew ? O.iriFor(form.kind, id) : form.iri };
  const changes = O.fileChanges(isNew ? null : O.items.get(form.iri), editor.file, target, id)
    .filter((c) => !(c.path === editor.file.path && c.text === editor.file.text));
  if (form.checks) { // the class's checks live in a shapes file of their own
    for (const c of SHP.fileChanges(form.checks, editor.original ? editor.original.checks : null, target.iri, id)) {
      changes.push({ path: c.path, text: c.text, sha: form.checks.isNew ? null : editor.shapeSha });
    }
  }
  const name = form.labels[S.defaultLanguage] || id;
  if (!changes.length) {
    editor.dirty = false;
    updateFormState();
    return nothingToSave();
  }
  const moved = !isNew && form.module !== form.home;
  const fields = isNew ? [] : changedFields(editor.original, form).filter((f) => !(moved && f === "module"));
  const message = isNew ? `Add ${what(form.kind)} "${name}"`
    : moved ? `Move ${what(form.kind)} "${name}" to ${moduleTitle(form.module)}${fields.length ? ` and change ${fields.join(", ")}` : ""}`
    : `Change ${fields.join(", ") || "details"} of ${what(form.kind)} "${name}"`;
  editor.saving = true;
  editor.saveBtn.disabled = true;
  saveStatus("Saving…");
  try {
    if (isNew && B.kind === "local" && await B.read(changes[0].path)) throw new ConflictError(`A file ${changes[0].path} already exists.`);
    // A new term's identifier may have been chosen after a draft was used: the drafts are about the saved IRI.
    const ai = (editor.aiUsed || []).map((u) => ({ ...u, entity: iriValue }));
    await B.commit(changes, message, ai, editor.aiDiscarded || []);
    editor.aiUsed = [];
    editor.aiDiscarded = [];
    for (const c of changes) V.setFile(c.path, c.text);
    editor.dirty = false;
    editor.saving = false;
    await refreshChanges();
    savedAt.set(iriValue, new Date());
    toast(isNew ? `Added "${name}".` : moved ? `Moved "${name}" to ${moduleTitle(form.module)}.` : `Saved "${name}".`);
    notice("");
    reportChecks(changes.map((c) => c.path));
    if (isNew || moved) go(`${form.kind === "individual" ? "individual" : "class"}=${encodeURIComponent(id)}`);
    else await openItem(target.iri);
  } catch (e) {
    editor.saving = false;
    if (e instanceof ConflictError) {
      notice(e.message, true);
      if (!isNew) { editor.dirty = false; await openItem(form.iri); } else updateFormState();
      return;
    }
    saveStatus("");
    editor.saveBtn.disabled = false;
    failed("Could not save", e);
  }
}

async function askDeleteItem() {
  if (!editor || editor.form.isNew) return;
  if (editor.dirty) return saveFirst();
  const item = O.items.get(editor.form.iri);
  const name = O.name(item.iri);
  const dlg = $("#ed-dialog");
  const close = (label) => h("button", { class: "ed-btn", type: "button", onclick: () => dlg.close() }, label);
  let verdict, original;
  try {
    original = await B.original(item.path);
    verdict = dataVerdict(item.iri, name) || O.deletable(item, [...snapshotFiles.values(), ...(original ? [original.text] : [])]);
  } catch (e) {
    return failed(`Could not check the ${what(item.kind)}`, e);
  }
  if (!verdict.ok) {
    dlg.replaceChildren(h("h2", {}, `"${name}" can't be deleted`), h("p", {}, verdict.reason),
      h("p", { class: "small muted" }, "Only classes and properties that were never approved, and that nothing else and no data refers to, can be deleted."),
      h("div", { class: "ed-actions" }, close("Close")));
  } else {
    const del = h("button", { class: "ed-btn primary danger", type: "button", onclick: async () => {
      del.disabled = true;
      try {
        const changes = O.deletion(item, editor.file);
        await B.commit(changes, `Delete ${what(item.kind)} "${name}"`);
        for (const c of changes) V.setFile(c.path, c.text);
        dlg.close();
        editor = null;
        await refreshChanges();
        toast(`Deleted "${name}".`);
        go(`onto=${item.module}`);
      } catch (e) {
        dlg.close();
        failed("Could not delete", e);
        if (e instanceof ConflictError) openItem(item.iri);
      }
    } }, "Delete");
    dlg.replaceChildren(h("h2", {}, `Delete "${name}"?`),
      h("p", {}, !original ? "It is new in your changes, so this removes it completely."
        : B.kind === "github" ? "It is removed in your changes. Until they are accepted, Undo in Your changes brings it back."
        : "Its file is removed from your project folder. Until you commit, Undo in Your changes brings it back."),
      h("div", { class: "ed-actions" }, del, close("Cancel")));
  }
  if (!dlg.open) dlg.showModal();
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
  // Before submitting (new layout, on GitHub): what changed in each, with Change beside it (GOV.UK's check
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

main().catch((e) => {
  console.error(e);
  failed("The editor could not start", e);
});
