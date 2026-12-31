// The panel beside a term, class or individual: its checks, open feedback, proposals and history; and what a form
// says about its changes (the version pill, Show changes).

import { projectChecks } from "./checking.js";
import { changed as changedWords, FIELDS, SOURCE_FIELDS } from "./fields.js";
import { pageCtx, pageHash, readLink } from "./nav.js";
import { entity, historyHtml, pageHtml, sourceHtml, statusBadge } from "./page.js";
import { kindLine, whyLink } from "./parts.js";
import { essentials } from "./prefs.js";
import { changesNow, officially, versionState } from "./saving.js";
import { isSuggestion } from "./backends.js";
import { B, changed, editor, feedback, moduleOf, moduleTitle, O, S, V } from "./state.js";
import { $, day, h, plainError, sameJson, wireCopy } from "./ui.js";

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

// -- the inspector -------------------------------------------------------------------

export const INSPECTOR_KEY = "termloom.editor.inspector";
let inspectorTab = "checks";
let formTab = "page"; // on a form, which has two tabs more: its page and its file, as they will be
let pageScroll = 0; // how far down its page was
let preview = null; // on one of those: { key, tab, el, html, scroll }, filled by the form as you type (formview.js)
let proposalsCache = null; // { at, list }: the open proposals with their files, read at most every 5 minutes

/** A window too narrow for the panel beside the item: it is below it (editor.css, the same width). */
export const panelBelow = () => window.matchMedia("(max-width: 1099px)").matches;

/** Beside a term, class or individual: what is about it rather than part of it (its checks,
 * open feedback, proposals and history), so the page holds only the item. Beside its form (`form`), also a new one's
 * (`v` null), first the page and the file as saving would make them. Closed, it is a narrow strip that
 * opens it again; open or closed is kept in this browser. Elsewhere it isn't shown. */
export function renderInspector(v, path, { form = false } = {}) {
  const box = $("#ed-inspector");
  const show = !!v || form;
  if (previewTab() === "page") pageScroll = box.scrollTop;
  const was = !box.hidden;
  box.hidden = !show;
  document.body.classList.toggle("ed-has-inspector", show);
  let closed = false;
  try { closed = localStorage.getItem(INSPECTOR_KEY) === "closed"; } catch { /* private mode */ }
  document.body.classList.toggle("ed-previewing", form && !closed); // also when it goes: the page gets its width back
  if (show !== was) window.dispatchEvent(new Event("resize"));
  if (!show) return;
  document.body.classList.toggle("ed-inspector-closed", closed);
  const toggle = (open) => {
    try { if (open) localStorage.removeItem(INSPECTOR_KEY); else localStorage.setItem(INSPECTOR_KEY, "closed"); } catch { /* private mode */ }
    renderInspector(v, path, { form });
    box.querySelector("button")?.focus();
  };
  if (closed) {
    box.replaceChildren(h("button", { type: "button", class: "ed-insp-open", "aria-expanded": "false", onclick: () => toggle(true) }, !form ? "Checks, feedback and history" : v ? "Page, checks, feedback and history" : "Page"));
    if (form) editor.drawLive?.(); // "In short" is on the form again
    return;
  }
  const open = (feedback && feedback.get(v)) || [];
  const tabs = [...(form ? [["page", "Page"], !essentials() || formTab === "file" ? ["file", "File"] : null] : []),
    ...(v ? [["checks", "Checks"], ["feedback", open.length ? `Feedback (${open.length})` : "Feedback"],
      B && B.proposals ? ["proposals", "Proposals"] : null, B && B.history && path ? ["history", "History"] : null] : [])].filter(Boolean);
  const chosen = form ? formTab : inspectorTab;
  const tab = tabs.some(([k]) => k === chosen) ? chosen : tabs[0][0];
  const choose = (k) => { if (form) formTab = k; else inspectorTab = k; renderInspector(v, path, { form }); };
  const panel = h("div", { class: "ed-insp-body" });
  box.replaceChildren(h("div", { class: "ed-insp-head" },
    h("div", { class: "ed-tabs", role: "group", "aria-label": "Show" }, tabs.map(([k, label]) => h("button", { type: "button", class: k === tab ? "on" : "",
      "aria-pressed": String(k === tab), onclick: () => choose(k) }, label))),
    h("button", { type: "button", class: "ed-btn link small", "aria-expanded": "true", title: "Hide this panel", onclick: () => toggle(false) }, "Hide")), panel);
  if (tab === "page" || tab === "file") renderPreview(panel, tab, v || path || "new");
  else if (tab === "checks") inspectChecks(panel, v);
  else if (tab === "feedback") panel.replaceChildren(...(open.length ? feedbackList(open)
    : [h("p", {}, "No open feedback."), h("p", { class: "muted small" }, "What people ask or suggest about it on the website shows here.")]));
  else if (tab === "proposals") inspectProposals(panel, path);
  else { panel.replaceChildren(h("p", { class: "muted small" }, "Loading…")); loadHistory(path, panel); }
  if (form) editor.drawLive?.(); // the page or the file, and "In short" on the form when neither says it
}

// -- the page and the file, beside the form ----------------------------------------------------------

/** The place for the page or the file. The form fills it (drawLive); the page of the same item is where it was. */
function renderPreview(panel, tab, key) {
  if (preview?.key !== key) pageScroll = 0;
  const el = tab === "page" ? h("div", { class: "ed-page ed-peek-page", role: "region", "aria-label": "The page, as you've filled it in" })
    : h("div", { class: "ed-file", role: "region", "aria-label": "The file, as it will be saved" });
  preview = { key, tab, el, html: "", scroll: tab === "page" ? pageScroll : 0 };
  panel.replaceChildren(el);
}

/** Which of the two the panel shows now: "page", "file", or "" (another tab, a look at another term, closed). */
export const previewTab = () => (preview?.el.isConnected ? preview.tab : "");

/** The website's page of the form as it is now (page.js), or `words` when there is none yet. */
export function showPage(html, words = "") {
  if (html && html === preview.html) return; // what is folded open, selected or being clicked stays
  const { el } = preview;
  const name = (x) => x.querySelector("summary")?.textContent;
  const open = new Set([...el.querySelectorAll("details[open]")].map(name));
  preview.html = html;
  if (html) el.innerHTML = html;
  else el.replaceChildren(h("p", { class: "muted" }, words));
  for (const x of el.querySelectorAll("details")) if (open.has(name(x))) x.open = true;
  el.querySelectorAll("button.copy").forEach((x) => x.remove()); // to copy, open the page itself
  if (html && preview.scroll) { $("#ed-inspector").scrollTop = preview.scroll; preview.scroll = 0; }
}

/** The file of the form as saving would write it (`changes`: formview.js), and which other files change with it. */
export function showFile(changes, wrong) {
  const { el } = preview;
  if (!changes) return el.replaceChildren(h("p", { class: "muted" }, `The file can't be made. ${wrong}`));
  const { own, others } = changes;
  if (preview.html === (preview.html = JSON.stringify(changes))) return;
  const source = h("div");
  source.innerHTML = sourceHtml(own.text);
  wireCopy(source);
  el.replaceChildren(h("p", { class: "ed-hint" }, h("code", {}, own.path), " as it will be saved. To change what the form can't, edit the file itself."),
    source,
    others.length ? h("p", { class: "ed-hint" }, "Saving also changes ", others.flatMap((c, i) => [i ? ", " : "", h("code", {}, c.path), c.text === null ? " (it goes away)" : ""]), ".") : "");
}

/** Opens the panel beside the form at one of its tabs: the page or the file (from the palette), the proposals. */
export function openTab(tab) {
  formTab = tab;
  try { localStorage.removeItem(INSPECTOR_KEY); } catch { /* private mode */ }
  renderInspector(editor.form.isNew ? null : editor.form.iri, editor.file.path, { form: true });
  if (panelBelow()) $("#ed-inspector").scrollIntoView({ block: "nearest" });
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
      ? h("ul", { class: "ed-insp-list" }, found.map((i) => h("li", {}, h("span", { class: `ed-sev ${i.severity}` }, SEVERITY_WORD[i.severity] || i.severity), " ", i.message, whyLink(i.rule))))
      : h("p", {}, "No problems found."),
    h("p", { class: "muted small" }, "What termloom check finds in the files as they are now, with your saved changes. A problem with a field you are filling in is said beside the field."));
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

/** The status in a form's head, as the website shows it; it follows the Status field (updateFormState). */
export function statusMark(form) {
  editor.statusMarkEl = h("span", { class: "ed-status-mark" });
  drawStatusMark(form);
  return editor.statusMarkEl;
}

export function drawStatusMark(form) {
  const el = editor.statusMarkEl;
  if (!el || el.dataset.status === form.status) return;
  el.dataset.status = form.status || "";
  el.innerHTML = form.status ? statusBadge(form.status) : "";
}

/** The head of a term's form, which stays in view as you scroll: its name, its status, the version pill,
 * the module with its steward and the term's experts, and the open proposals of others that change it. The rest
 * comes from secondview.js: what the view is about, the identifier and the tabs of the word's two views. */
export function termHead(form, name, moduleTitle, view, { means: about = null, word = null, ident = null, tabs = null } = {}) {
  const title = h("h1", {}, form.isNew ? (form.forClass ? `New term for the class ${O.name(form.forClass)}` : `New term in ${moduleTitle}`) : name || editor.id);
  const [tone, words, means] = versionState(form, editor.file.path);
  const steward = moduleOf(form.module).steward;
  const experts = (form.experts || []).filter(Boolean);
  const pending = h("span", { class: "ed-pending" });
  if (!form.isNew && B && B.proposals) {
    proposalsTouching(editor.file.path).then((list) => {
      if (!list.length || !pending.isConnected) return;
      pending.replaceChildren(h("button", { type: "button", class: "ed-btn small", title: list.map((p) => `#${p.number} ${p.title}`).join("\n"),
        onclick: () => openTab("proposals") },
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
    form.isNew ? kindLine("term", about) : null,
    h("div", { class: "ed-form-title" }, title, statusMark(form), editor.pillEl, pending, h("span", { class: "ed-spacer" }), compare),
    ident,
    h("p", { class: "ed-sub" }, form.isNew ? "Fill in at least a name; a definition helps everyone." : [
      word, " in ", h("a", { href: `#module=${form.module}` }, moduleTitle),
      steward ? ` · steward ${steward}` : "", experts.length ? ` · ${experts.length === 1 ? "expert" : "experts"} ${experts.join(", ")}` : "",
      " · ", readLink(form.iri), view ? " · " : "", view]),
    editor.changesLine, tabs)];
}

// -- Show changes: what differs from the published version, marked at each field --------------------------

export const CHANGES_KEY = "termloom.editor.showChanges";
export const showingChanges = () => { try { return localStorage.getItem(CHANGES_KEY) === "on"; } catch { return false; } };
/** The form's fields that Show changes compares; the texts, but for a source, are by language. */
const CHANGE_FIELDS = FIELDS.filter((f) => f.form && f.id !== "group").map((f) => ({ key: f.form, at: f.at || f.form, byLang: !!f.text && !SOURCE_FIELDS.includes(f.id) }));

/** The published version of the open term, as a form: from the official file when the term's file is among
 * your changes (null when the term is new in them), else the form as it was opened. */
async function publishedForm() {
  const { form, file } = editor;
  if (!B || !changed.has(file.path)) return editor.original;
  await changesNow();
  const was = officially();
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
export async function markChanges() {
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
  for (const { key, at, byLang } of CHANGE_FIELDS) {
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
  const otherLang = CHANGE_FIELDS.filter((f) => f.byLang).some(({ key }) =>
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

const FEEDBACK_KINDS = { comment: "Comment", change: "Suggested change", "new-term": "New term", review: "Review" };

/** What people asked about a term or class, with links to answer (the inspector's Feedback). */
function feedbackList(list) {
  return [
    h("ul", {}, list.map((f) => h("li", {},
      h("span", { class: "ed-tag" }, FEEDBACK_KINDS[f.kind] || "Feedback"), f.ai ? [" ", h("span", { class: "ed-tag ai", title: "Drafted by AI; not checked by a person yet" }, "AI")] : null, " ",
      h("a", isSuggestion(f.kind) ? { href: `#suggestion=${f.number}` } : { href: f.url, target: "_blank", rel: "noopener" }, f.title.replace(/^\[[^\]]*\]\s*/, "")),
      h("span", { class: "muted small" }, ` · ${day(f.created)}${f.comments ? ` · ${f.comments} ${f.comments === 1 ? "reply" : "replies"}` : ""}`)))),
    h("p", { class: "small muted" }, "Open a suggestion to accept or decline it. For anything else, change the form and answer on GitHub. Submitted changes that mention “Closes #n” close it when they are accepted.")];
}

/** What changed on the form of a class, property or individual, in words: fields.js, and the parts that aren't one property. */
const FIELD_WORDS = { ...Object.fromEntries(FIELDS.filter((f) => f.onto).map((f) => [f.onto, changedWords(f)])),
  defined: "full definition", rules: "rules", characteristics: "characteristics", sameProperties: "equivalent properties", disjointProperties: "disjoint properties",
  chains: "property chains", divisions: "disjoint union", kind: "kind", kept: "other statements", types: "classes", values: "values", checks: "checks on data" };

export function changedFields(before, after) {
  return Object.keys(FIELD_WORDS).filter((k) => sameJson(before[k]) !== sameJson(after[k])).map((k) => FIELD_WORDS[k]);
}

/** A look at a linked term beside the form, without leaving it: its page in the inspector, with
 * the others of the same list before and after it, Open to go there and Back to the inspector. False where there
 * is no inspector, so the link is followed. */
export function peek(list, at) {
  const box = $("#ed-inspector");
  if (box.hidden || !editor || panelBelow()) return false;
  const v = list[at];
  if (!V.terms.has(v)) return false;
  const { iri, path } = { iri: editor.form.iri, path: editor.file.path };
  document.body.classList.remove("ed-inspector-closed");
  const d = entity(V, O, v);
  const page = h("div", { class: "ed-page ed-peek-page" });
  page.innerHTML = pageHtml(d, { ...pageCtx(), views: true, history: null, file: d.path, source: "" });
  page.querySelectorAll("details.expert, .feedback, .fb-panel").forEach((x) => x.remove());
  const back = () => { renderInspector(iri, path, { form: true }); $(".ed-form a[href]")?.focus?.(); };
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
