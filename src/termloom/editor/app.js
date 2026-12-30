// The termloom editor: browse a module's terms, edit one in a form or many in a table, and save; the same
// for the classes and properties of the module's ontology.
// Locally (`termloom edit`) saves go to the project's files; on the website they become commits on a
// personal branch, and "Submit for review" opens a pull request.
// This file starts the editor, signs in, and draws the screen for an address (drawPage). Nothing imports it: it is the
// page's script, and importing it would start a second editor.

import { isSourcePath } from "./sourcefiles.js";
import { isAnswersPath } from "./answers.js";
import { isGuidePath } from "./guideanswers.js";
import { articlesOn, isArticleFile, loadStale, overlayArticle, setupArticles } from "./articleparts.js";
import { checkToken, GitHubBackend, LocalBackend, refusal, tokenUrl } from "./backends.js";
import { statusChecks } from "./checking.js";
import { readView } from "./facets.js";
import { renderFacets } from "./facetsview.js";
import { changedFields, renderInspector } from "./inspectorview.js";
import { load, loaded, loadRest } from "./loading.js";
import { Vocabulary } from "./model.js";
import { addTerm, go, mayChange, pageHash, readingKey, renderTree, route, setDrawing, showChanges } from "./nav.js";
import { Ontology } from "./ontology.js";
import { renderPage } from "./pageview.js";
import { openPalette, shortcut } from "./paletteview.js";
import { closeButton, dialog, renderMessage, sectionIndex } from "./parts.js";
import { readPattern } from "./patterns.js";
import { applyDensity, slowWay } from "./prefs.js";
import { editorSubject, refreshChanges, renderState, saveOpen, saveStatus } from "./saving.js";
import { Shapes } from "./shapes.js";
import { setupSidebar } from "./sidebar.js";
import { B, canWrite, editor, feedback, groupSeed, isDirty, isViewPath, lastHash, module, moduleOf, moduleTitle, O, parked, S,
  setAnswers, setGuideFile, setState, side, V, views } from "./state.js";
import { moduleSwitcher } from "./switcher.js";
import { drawTree, fitSidebar, setModule, setSide, setSwitcher, showCurrent } from "./treeview.js";
import { linkedWith } from "./twoviews.js";
import { $, day, failed, h, MOD, notice, placeIcons } from "./ui.js";
import { keepOpen, sameWord } from "./word.js";
import { drawInbox, drawWaiting, refreshInbox, renderInbox } from "./workspaceview.js";

const TOKEN_KEY = "termloom-editor-token";
const BACK_KEY = "termloom-editor-back"; // the page to go back to, while somebody signs in at GitHub
let pageBefore = ""; // the page that was open before the sign-in page
let suppressHash = false;
let signInProblem = ""; // why the last sign-in didn't hold (refusal), for the sign-in page
let baseNotice = { text: "", error: false }; // what to show when no message is pending (e.g. "viewing only")

// The formats of settings.json and snapshot.json that these scripts read (project_data.py).
const FORMATS = { settings: "project-settings/1", snapshot: "project-snapshot/1" };

// -- start ----------------------------------------------------------------------------------------

/** The website was built again with another version of termloom, and the browser still has the scripts of before: it keeps
 * them for a few minutes. */
function outOfDate() {
  renderMessage("The editor has been updated", "Reload this page to use the new version. If you still see this, try again in ten minutes.");
}

/** The panel that adds a term: loaded after the start, so usually it is there already. */
async function openAddTerm(options) {
  try {
    (loaded("quickadd") || await load("quickadd")).quickAdd(options);
  } catch (e) {
    failed("Could not open the panel", e);
  }
}

async function main() {
  setState({ S: await (await fetch("settings.json", { cache: "no-store" })).json() });
  if (S.format !== FORMATS.settings) return outOfDate();
  const [snapshot, external] = await Promise.all([
    fetch("snapshot.json", { cache: "no-store" }).then((r) => r.json()),
    (S.external || []).length ? fetch("external.json").then((r) => (r.ok ? r.json() : null)).catch(() => null) : null,
  ]);
  if (snapshot.format !== FORMATS.snapshot) return outOfDate();
  setState({
    V: new Vocabulary(S, snapshot.files),
    snapshotFiles: new Map(Object.entries(snapshot.files)),
    views: new Map(Object.entries(snapshot.views || {})),
    guideFiles: new Map(Object.entries(snapshot.guide || {})),
    externalTexts: snapshot.external || {},
    testCards: snapshot.tests || [],
    dataUse: snapshot.data || [],
    provenance: snapshot.provenance || [], // what AI drafted (provenance.py): marked on pages while it holds
    patterns: new Map(Object.entries(snapshot.patterns || {}).map(([path, raw]) => [path, readPattern(raw, path, S)])),
    module: S.modules[0] ? S.modules[0].id : "",
  });
  setState({ O: new Ontology(V), SHP: new Shapes(V) });
  O.setExternal(external);
  setDrawing({ page: drawPage, tree: drawTree, changes: async () => (await load("changes")).showChanges(), addTerm: openAddTerm });
  await setupArticles(snapshot);
  $("#ed-tab-articles").hidden = !articlesOn();
  placeIcons();
  applyDensity();
  document.title = `Editor · ${S.title}`;
  $("#ed-title").replaceChildren(S.title, h("span", { class: "ed-title-what" }, " · Editor"));
  $("#ed-title").title = `${S.title} · Editor`; // the name is cut short on a narrow screen
  if (S.mode === "local") $("#ed-title").removeAttribute("href");

  // A new page in the content area: list a long form's sections under its title.
  new MutationObserver(sectionIndex).observe($("#ed-content"), { childList: true });

  const sel = $("#ed-module");
  sel.replaceChildren(...S.modules.map((m) => h("option", { value: m.id }, m.title)));
  sel.addEventListener("change", () => go(`${side === "articles" || side === "sources" ? side : "module"}=${sel.value}`));
  const switcher = moduleSwitcher(sel, { describe: (id) => { const n = [...V.terms.values()].filter((t) => t.module === id).length; return `${n.toLocaleString("en")} term${n === 1 ? "" : "s"}`; } });
  $("#ed-browse-module").textContent = moduleTitle(module) || "Browse";
  setSwitcher(switcher);
  document.body.classList.toggle("ed-no-modules", !S.modules.length); // no sidebar: there is nothing to browse or to add to
  $(".ed-module").after(switcher.el); // shown instead of the select, which keeps the value
  $("#ed-search").addEventListener("input", renderTree);
  $("#ed-new").addEventListener("click", (e) => { slowWay(e, "new"); addTerm({ module }); }); // the panel asks mayChange

  $("#ed-palette-btn").addEventListener("click", openPalette);
  $("#ed-palette-btn kbd").textContent = `${MOD}K`;
  document.addEventListener("keydown", shortcut);
  $("#ed-new-class").addEventListener("click", () => mayChange() && go(`newclass=${module}`));
  $("#ed-new-property").addEventListener("click", () => mayChange() && go(`newproperty=${module}`));
  $("#ed-tab-terms").addEventListener("click", () => go(otherView("terms") || `module=${module}`));
  $("#ed-tab-onto").addEventListener("click", () => go(otherView("ontology") || `onto=${module}`));
  $("#ed-tab-articles").addEventListener("click", () => go(`articles=${module}`));
  $("#ed-tab-sources").addEventListener("click", () => go(`sources=${module}`));
  $("#ed-new-source").addEventListener("click", () => mayChange() && go("newsource="));
  $("#ed-new-article").addEventListener("click", async () => { if (mayChange()) (await load("article")).newArticleDialog(module); });
  $("#ed-changes").addEventListener("click", () => showChanges());
  window.addEventListener("hashchange", route);
  fitSidebar();
  setupSidebar(showCurrent);
  window.addEventListener("beforeunload", (e) => { if (isDirty()) { e.preventDefault(); e.returnValue = ""; } });

  await connect();
  route();
  loadRest(["module", "term", "changes", "part", "quickadd", "ontology", "group", "table", "review", "suggestion", "source", "board", "settings", "mapping", "rules", "pattern", "sheet", "workbook",
    ...(articlesOn() ? /** @type {["article"]} */ (["article"]) : [])]);
}

async function connect() {
  if (S.mode === "local") {
    setState({ B: new LocalBackend(S) });
  } else {
    const m = location.hash.match(/(?:^#|&)token=([^&]+)/);
    if (m) {
      // Only when this tab went to sign in: a link from elsewhere could hold somebody else's token.
      const back = sessionStorage.getItem(BACK_KEY);
      sessionStorage.removeItem(BACK_KEY);
      if (back === null) signInProblem = "It was not started in this tab. Please sign in here.";
      else sessionStorage.setItem(TOKEN_KEY, decodeURIComponent(m[1]));
      history.replaceState(null, "", location.pathname + location.search + (back === null ? "#signin" : back && `#${back}`));
    }
    const token = sessionStorage.getItem(TOKEN_KEY);
    setState({ B: token ? new GitHubBackend(S, token) : null });
    if (B) B.step = saveStatus; // slow steps, said in the status bar
  }
  if (!B) {
    setState({ canWrite: false });
    $("#ed-user").replaceChildren(h("button", { class: "ed-btn", type: "button", onclick: () => go("signin") }, "Sign in to edit"));
    baseNotice = { text: "You are viewing the published vocabulary. Sign in with GitHub to make changes.", error: false };
    notice(baseNotice.text);
    return;
  }
  try {
    const info = await B.start();
    signInProblem = "";
    setState({ canWrite: info.canWrite });
    const overlay = await B.overlay();
    for (const [path, text] of Object.entries(overlay)) {
      if (isViewPath(path)) text === null ? views.delete(path) : views.set(path, text);
      else if (isAnswersPath(path)) setAnswers(path, text);
      else if (isGuidePath(path)) setGuideFile(path, text);
      else if (isSourcePath(path)) (await load("source")).setSource(path, text);
      else if (isArticleFile(path)) await overlayArticle(path, text);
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
      setState({ B: null });
      signInProblem = refusal(e, S.github);
      await connect();
      baseNotice = { text: `You are not signed in. ${signInProblem}`, error: true };
      notice(baseNotice.text, true);
      return;
    }
    failed("Could not connect", e);
    setState({ canWrite: false });
  }
}

function signOut() {
  sessionStorage.removeItem(TOKEN_KEY);
  location.hash = "";
  location.reload();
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

async function loadFeedback() {
  if (!B || !B.feedback) return;
  try {
    const list = await B.feedback();
    if (!list) return;
    setState({ feedback: new Map(), feedbackAll: list });
    refreshInbox();
    if ($(".ed-inbox")) { drawInbox($(".ed-inbox"), lastHash); drawWaiting($(".ed-also-waiting")); } // it came after the Inbox was drawn
    for (const f of list) if (f.iri) (feedback.get(f.iri) || feedback.set(f.iri, []).get(f.iri)).push(f);
    renderTree();
    if (editor && editor.form && editor.form.iri && feedback.has(editor.form.iri)) route();
  } catch (e) {
    setState({ feedback: null }); // not important enough to bother anyone
  }
}

/** The address of the open word's view in the sidebar's list `to`: a term that is open goes to its class, and back. "" when
 * there is none, or that list is shown already: then the button opens the module's page. */
function otherView(to) {
  const v = editor ? editor.form?.iri : readingKey();
  const kind = V.terms.has(v) ? "term" : O.items.get(v)?.kind;
  if (side === to || (to === "ontology" ? kind !== "term" : !["class", "individual"].includes(kind))) return "";
  const [there] = linkedWith(V, O, kind, v);
  return there ? pageHash(there) : "";
}

/** Someone wants to go elsewhere (`hash`) with unsaved changes: ask, where they are, whether to save them
 * first, discard them, or stay. */
function askLeave(hash) {
  const table = editor && !editor.saveBtn && !parked.length; // changed rows in the table view
  const canSave = !table && !editor?.readOnly;
  const discard = () => { $("#ed-dialog").close(); if (editor) editor.dirty = false; setState({ parked: [] }); go(hash); };
  const fields = editor?.onto && editor.original && !parked.length ? changedFields(editor.original, editor.form) : [];
  if (editor?.article || editor?.group) { // an article or a group: its own words
    const saveAndGo = h("button", { class: "ed-btn primary", type: "button", onclick: async () => { $("#ed-dialog").close(); await saveOpen(); if (!isDirty()) go(hash); } }, "Save and go on");
    dialog(h("h2", {}, "Unsaved changes"), h("p", {}, `You changed ${editorSubject()} and haven't saved it yet.`),
      h("div", { class: "ed-actions" }, editor.readOnly ? null : saveAndGo,
        h("button", { class: "ed-btn", type: "button", onclick: discard }, "Discard changes"),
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
      : `You changed ${editorSubject()}${fields.length ? ` (${fields.join(", ")})` : ""} and haven't saved ${parked.length && editor?.dirty ? "them" : "it"} yet.`),
    h("p", { class: "muted" }, canSave ? "Save your changes before you go on, or discard them." : "Discard your changes to go on, or stay to save them."),
    h("div", { class: "ed-actions" }, canSave ? saveAndGo : null,
      h("button", { class: "ed-btn", type: "button", onclick: discard }, "Discard changes"),
      closeButton("Keep editing")));
  (canSave ? saveAndGo : $("#ed-dialog").querySelector("button")).focus();
}

let drawing = 0; // a number for each time a page is drawn: a screen that loads late doesn't replace a newer page

/** Draw a page with a screen that loads when it is first opened (loading.js).
 * @template {Parameters<typeof load>[0]} K
 * @param {K} name
 * @param {(screen: Awaited<ReturnType<typeof load<K>>>) => void} draw */
function show(name, draw) {
  const screen = loaded(name);
  if (screen) return draw(screen);
  const mine = drawing;
  $("#ed-content").replaceChildren(h("p", { class: "muted", "aria-busy": "true" }, "Loading…"));
  load(name).then((x) => { if (mine === drawing) draw(x); }, (e) => {
    if (mine === drawing) renderMessage("This page couldn't be opened", `${e.message[0].toUpperCase()}${e.message.slice(1)}.`);
  });
}

/** Draw the screen for the address; with unsaved changes, ask first. */
function drawPage() {
  if (suppressHash) { suppressHash = false; return; }
  if (/(?:^#|&)token=/.test(location.hash) && S.mode !== "local") {
    connect().then(() => route()); // connect() takes the token out of the address
    return;
  }
  const hash = location.hash.slice(1);
  const stays = isDirty() && hash !== lastHash && opensForm(hash) && sameWord(lastHash, hash); // the word's other view
  if (isDirty() && hash !== lastHash && !stays) {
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
  if (stays) keepOpen(lastHash);
  setState({ lastHash: hash });
  if (hash !== "signin") pageBefore = hash;
  drawing++;
  $("#ed-sb-save").textContent = "";
  queueMicrotask(statusChecks); // once the page has set the module
  if (!/(?:^|&)(?:term|group|class|individual)=/.test(hash)) renderInspector(null);
  // key=value pairs; a bare key ("&edit") has the value "".
  const params = Object.fromEntries(hash.split("&").filter(Boolean).map((kv) => { const [k, v = ""] = kv.split("=").map(decodeURIComponent); return [k, v]; }));
  setState({ editor: null });
  if (params.graph) { params.map = params.graph; params.classes = ""; } // the old whole-module graph's address
  if (params.iri) { // any entity by its IRI, as another tool knows it (beside.py)
    const to = pageHash(params.iri);
    if (to) return location.replace(`#${to}`);
    return renderMessage("Not found", `Nothing here has the identifier ${params.iri}.`);
  }
  const onto = ["class", "newclass", "newproperty", "individual", "newindividual", "onto", "classes", "noclass"].some((k) => params[k] !== undefined);
  if (articlesOn() && ["article", "newarticle", "articles", "articletodo"].some((k) => params[k] !== undefined)) {
    setSide("articles");
    if (params.articletodo !== undefined) return show("article", (x) => x.renderArticleTodo());
    if (params.articles !== undefined) { setModule(params.articles || module); return show("article", (x) => x.renderArticles(params.articles || module)); }
    if (params.newarticle !== undefined) {
      setModule(params.newarticle || module);
      if (!canWrite) return renderMessage("New article", B ? "You can't change this vocabulary." : "Sign in to write an article.");
      renderTree();
      return show("article", (x) => x.openNewArticle(params.newarticle || module, { about: params.about || "", title: params.title || "" }));
    }
    renderTree();
    return show("article", (x) => x.openArticle(params.article));
  }
  // the rest needs a module
  if (!S.modules.length && !["signin", "settings", "rules"].some((k) => params[k] !== undefined || hash === k)) return show("start", (x) => x.renderStart(params.start));
  if (onto || params.term || params.group || params.newgroup || params.new !== undefined || params.noterm || params.table || params.board || params.mapping || params.module || params.map) setSide(onto ? "ontology" : "terms");
  if (params.module) setModule(params.module);
  if (params.onto) { setModule(params.onto); return show("ontology", (x) => x.renderOntoWelcome(params.onto)); }
  if (params.map !== undefined) { if (params.map) setModule(params.map); return show("ontology", (x) => x.renderMap(params.map, params.classes !== undefined ? "classes" : "terms")); }
  if (params.class) {
    const item = O.items.get(S.ontologyNs + params.class) || O.items.get(params.class);
    if (item && item.module) setModule(item.module);
    if (!item) return renderMessage("Not found", `There is no class or property "${params.class}".`);
    return modeOf(params) === "read" ? renderPage(item.iri) : show("ontology", (x) => x.openItem(item.iri));
  }
  if (params.noclass || params.noterm) { // the view of a word that isn't there yet
    const x = params.noclass ? V.terms.get(S.baseIri + params.noclass) || V.terms.get(params.noclass) : O.items.get(S.ontologyNs + params.noterm) || O.items.get(params.noterm);
    if (!x) return renderMessage("Not found", `There is nothing with the identifier "${params.noclass || params.noterm}".`);
    if (x.module) setModule(x.module);
    return show("second", (s) => s.renderMissing(params.noclass ? "class" : "term", x.iri));
  }
  if (params.newclass) {
    setModule(params.newclass);
    return show("ontology", (x) => x.openNewItem(params.newclass, "class", { parent: params.under ? S.ontologyNs + params.under : "", term: params.term ? S.baseIri + params.term : "" }));
  }
  if (params.newproperty) { setModule(params.newproperty); return show("ontology", (x) => x.openNewItem(params.newproperty, "object", { domain: params.domain ? S.ontologyNs + params.domain : "", range: params.range ? S.ontologyNs + params.range : "" })); }
  if (params.individual) {
    const item = O.items.get(S.individualsNs + params.individual) || O.items.get(params.individual);
    if (item && item.module) setModule(item.module);
    if (!item || item.kind !== "individual") return renderMessage("Not found", `There is no individual "${params.individual}".`);
    return modeOf(params) === "read" ? renderPage(item.iri) : show("ontology", (x) => x.openItem(item.iri));
  }
  if (params.newindividual) {
    setModule(params.newindividual);
    return show("ontology", (x) => x.openNewItem(params.newindividual, "individual", { type: params.type ? S.ontologyNs + params.type : "" }));
  }
  if (params.group) { // a group of terms (skos:Collection): its page
    const x = V.groups.get(S.baseIri + params.group) || V.groups.get(params.group);
    if (x && x.module) setModule(x.module);
    if (!x) return renderMessage("Group not found", `There is no group "${params.group}".`);
    return modeOf(params) === "read" || !x.editable ? renderPage(x.iri) : show("group", (s) => s.renderGroupForm(x.iri));
  }
  if (params.newgroup) {
    setModule(params.newgroup);
    if (!canWrite) return renderMessage("New group", B ? "You can't change this vocabulary." : "Sign in to make a group.");
    const seed = groupSeed; // the table view's terms, handed over without putting them in the address
    setState({ groupSeed: [] });
    return show("group", (s) => s.renderGroupForm(null, params.newgroup, seed));
  }
  if (params.term) {
    const t = V.terms.get(S.baseIri + params.term) || V.terms.get(params.term);
    if (t && t.module) setModule(t.module);
    if (!t) return renderMessage("Term not found", `There is no term "${params.term}".`);
    return modeOf(params) === "read" ? renderPage(t.iri) : show("term", (x) => x.openTerm(t.iri));
  }
  if (params.new !== undefined) { // without a module: that of the entity it is near, or the one that is open
    const at = params.new || (V.terms.get(params.near) || O.items.get(params.near) || {}).module || module;
    setModule(at);
    return show("term", (x) => x.openNew(at, params.under ? [S.baseIri + params.under] : [], { name: params.name, definition: params.definition, answers: params.answers, forClass: params.for ? (O.items.get(S.ontologyNs + params.for) || O.items.get(params.for))?.iri : "" }));
  }
  if (params.table) { setModule(params.table); return show("table", (x) => x.renderTable(params.table)); }
  if (params.board) { setModule(params.board); return show("board", (x) => x.renderBoard(params.board)); }
  if (params.mapping) { setModule(params.mapping); return show("mapping", (x) => x.renderMapping(params.mapping, params.with || "")); }
  if (params.facets !== undefined) return renderFacets(readState(params.facets));
  if (params.view) {
    const v = views.has(params.view) ? readView(views.get(params.view)) : null;
    if (!v) return renderMessage("View not found", `There is no saved view "${params.view}".`);
    if (v.connections) return show("ontology", (x) => x.renderConnectionsView(params.view, v));
    if (v.map) return show("ontology", (x) => x.renderMap(V.s.modules?.some((m) => m.id === v.map.at) ? v.map.at : "", v.map.of, { at: v.map.at, colour: v.map.colour, view: params.view }));
    return renderFacets({ ...v, view: params.view });
  }
  if (params.pattern !== undefined) return show("pattern", (x) => x.renderPattern(params.pattern, params.in || ""));
  if (params.review !== undefined) return show("review", (x) => (params.review ? x.renderReviewRoom(Number(params.review)) : x.renderProposals()));
  if (params.suggestion) return show("suggestion", (x) => x.renderSuggestion(Number(params.suggestion)));
  if (["sources", "source", "newsource", "replaced"].some((k) => params[k] !== undefined)) setSide("sources");
  if (params.sources !== undefined) { if (params.sources) setModule(params.sources); return show("source", (x) => x.renderSources()); }
  if (params.replaced) return show("replaced", (x) => x.renderReplaced(params.replaced));
  if (params.source) return show("source", (x) => x.openSource(params.source));
  if (params.newsource !== undefined) {
    if (!canWrite) return renderMessage("New source", B ? "You can't change this vocabulary." : "Sign in to add a source.");
    return show("source", (x) => x.openSource(null, params.newsource));
  }
  if (params.signin !== undefined || hash === "signin") return renderSignIn();
  if (params.rules !== undefined) return show("rules", (x) => x.renderTermRules());
  if (params.settings !== undefined) return show("settings", (x) => x.renderSettings(params.settings));
  if (moduleOf(params.module).id) return show("module", (x) => x.renderModule(params.module));
  renderInbox();
}

// -- Read mode: the entity page, as on the website ---------------------------------------------------

const MODE_KEY = "termloom.editor.mode";
/** Read or Edit: as the address says (&read, &edit), else as the person last chose (Read at first). Viewers
 * who can't change anything always read. */
function modeOf(params) {
  if (!canWrite) return "read";
  const mode = params.edit !== undefined ? "edit" : params.read !== undefined ? "read" : (localStorage.getItem(MODE_KEY) || "read");
  localStorage.setItem(MODE_KEY, mode);
  return mode;
}

/** Whether the address `hash` opens a form, or the view of a word that isn't there yet; not the page to read. */
function opensForm(hash) {
  const params = new URLSearchParams(hash);
  if (["newclass", "new", "noclass", "noterm"].some((k) => params.has(k))) return true;
  return params.has("edit") || (!params.has("read") && localStorage.getItem(MODE_KEY) === "edit");
}

function readState(text) {
  try { const s = JSON.parse(text); return s && typeof s === "object" ? s : {}; } catch { return {}; }
}

// -- signing in ------------------------------------------------------------------------------------------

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
    go(pageBefore);
  } }, "Check and sign in");
  tokenInput.addEventListener("keydown", (ev) => { if (ev.key === "Enter") signIn.click(); });
  content.append(h("details", { open: !S.feedbackEndpoint },
    h("summary", {}, S.feedbackEndpoint ? "Or sign in with an access token" : "Sign in with an access token"),
    h("ol", { class: "ed-steps" },
      h("li", {}, h("strong", {}, "Open GitHub's form. "),
        h("a", { href: tokenUrl(gh, S.title, { issues: "write" }), target: "_blank", rel: "noopener" }, "Create a token on GitHub"),
        ". It opens with the name and permissions filled in. Under ", h("em", {}, "Repository access"), ", choose ",
        h("em", {}, "Only select repositories"), " and pick ", h("strong", {}, gh.repo), "."),
      h("li", {}, h("strong", {}, "Check what it allows, and create it. "), "It lets the editor:",
        h("ul", {},
          h("li", {}, h("em", {}, "Contents: read and write"), ": read the vocabulary and save your changes as a draft"),
          h("li", {}, h("em", {}, "Pull requests: read and write"), ": submit your draft for review"),
          h("li", {}, h("em", {}, "Issues: read and write"), ": show the feedback people left, and accept or decline what they suggest")),
        "Nothing else, and only in this repository. It stops working after 90 days. Click ", h("em", {}, "Generate token"), " and copy it."),
      h("li", {}, h("label", { for: "ed-token" }, h("strong", {}, "Paste it here. ")), "It is kept only in this browser tab.",
        h("p", {}, tokenInput), signIn, result))));
  $("#ed-content").replaceChildren(content);
  if (S.feedbackEndpoint) {
    fetch(S.feedbackEndpoint.replace(/\/+$/, "") + "/auth/config").then((r) => r.json()).then((c) => {
      if (!c.enabled) throw new Error("off");
      const back = location.href.split("#")[0];
      loginBox.replaceChildren(h("a", { class: "ed-btn primary", onclick: () => sessionStorage.setItem(BACK_KEY, pageBefore), href: `${S.feedbackEndpoint.replace(/\/+$/, "")}/auth/login?return=${encodeURIComponent(back)}` }, "Sign in with GitHub"));
    }).catch(() => loginBox.replaceChildren());
  } else loginBox.replaceChildren();
}

main().catch((e) => {
  console.error(e);
  failed("The editor could not start", e);
});
