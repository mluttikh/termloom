// The panel beside a term, class or individual: its checks, open feedback, proposals and history; and what a form
// says about its changes (the version pill, Show changes).

import { FIELD_WORDS } from "./ontologyview.js";
import { historyHtml, statusBadge } from "./page.js";
import { E } from "./shared.js";
import { sameJson } from "./termview.js";
import { $, h, plainError } from "./ui.js";

// -- history ------------------------------------------------------------------------------------------

/** The changes to an item's file (the inspector's History). */
async function loadHistory(path, list) {
  try {
    const commits = await E.B.history(path);
    if (commits.length) list.innerHTML = historyHtml(commits).replace("<h2>History</h2>", ""); // as on the website
    else list.replaceChildren(h("p", { class: "muted small" }, "No earlier changes."));
  } catch (err) {
    list.replaceChildren(h("p", { class: "muted small" }, `Could not read the history. ${plainError(err)}`));
  }
}

// -- the inspector -------------------------------------------------------------------

export const INSPECTOR_KEY = "termloom.editor.inspector";
let inspectorTab = "checks";
let proposalsCache = null; // { at, list }: the open proposals with their files, read at most every 5 minutes

/** A window too narrow for the panel beside the item: it is below it (editor.css, the same width). */
export const panelBelow = () => window.matchMedia("(max-width: 1099px)").matches;

/** Beside a term, class or individual: what is about it rather than part of it (its checks,
 * open feedback, proposals and history), so the page holds only the item. Closed, it is a narrow strip that
 * opens it again; open or closed is kept in this browser. Elsewhere it isn't shown. */
export function renderInspector(v, path) {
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
  const open = (E.feedback && E.feedback.get(v)) || [];
  const tabs = [["checks", "Checks"], ["feedback", open.length ? `Feedback (${open.length})` : "Feedback"],
    E.B && E.B.proposals ? ["proposals", "Proposals"] : null, E.B && E.B.history && path ? ["history", "History"] : null].filter(Boolean);
  if (!tabs.some(([k]) => k === inspectorTab)) inspectorTab = "checks";
  const panel = h("div", { class: "ed-insp-body" });
  box.replaceChildren(h("div", { class: "ed-insp-head" },
    h("div", { class: "ed-tabs", role: "group", "aria-label": "Show" }, tabs.map(([k, label]) => h("button", { type: "button", class: k === inspectorTab ? "on" : "",
      "aria-pressed": String(k === inspectorTab), onclick: () => { inspectorTab = k; renderInspector(v, path); } }, label))),
    h("button", { type: "button", class: "ed-btn link small", "aria-expanded": "true", title: "Hide this panel", onclick: () => toggle(false) }, "Hide")), panel);
  if (inspectorTab === "checks") inspectChecks(panel, v);
  else if (inspectorTab === "feedback") panel.replaceChildren(...(open.length ? E.feedbackList(open)
    : [h("p", {}, "No open feedback."), h("p", { class: "muted small" }, "What people ask or suggest about it on the website shows here.")]));
  else if (inspectorTab === "proposals") inspectProposals(panel, path);
  else { panel.replaceChildren(h("p", { class: "muted small" }, "Loading…")); loadHistory(path, panel); }
}

const SEVERITY_WORD = { error: "Error", warning: "Warning", info: "Suggestion" };
function inspectChecks(panel, v) {
  panel.replaceChildren(h("p", { class: "muted small" }, "Checking…"));
  const at = E.V.version;
  E.projectChecks().then((r) => {
    if (!panel.isConnected || at !== E.V.version) return;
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
  if (!proposalsCache || Date.now() - proposalsCache.at > 5 * 60 * 1000) proposalsCache = { at: Date.now(), list: await E.B.proposals() };
  return proposalsCache.list.filter((p) => p.files.includes(path) && !(E.B.pull && p.number === E.B.pull.number));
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
export function versionState(form, path) {
  if (form.isNew) return ["changed", "New", "Not saved yet: it is added when you save."];
  const now = E.changed.get(path);
  const local = E.B && E.B.kind === "local";
  if (now) {
    const what = now === "added" ? "New" : "Changed";
    if (local) return [now === "added" ? "added" : "changed", `${what}, not committed`, "Saved in the project's files on this computer; commit and push them with Git to publish them."];
    if (E.B.pull) return ["proposal", `${what} · in review`, `Part of your proposal #${E.B.pull.number}, which waits for a maintainer. The website shows the published version until it is accepted.`];
    return [now === "added" ? "added" : "changed", `${what} in your changes`, "Saved in your changes, which nobody sees until you submit them. The website shows the published version."];
  }
  return ["", local ? "As committed" : "Published", local ? "As in the project's last Git commit." : "As on the website."];
}

/** The status in a form's head, as the website shows it; it follows the Status field (updateFormState). */
export function statusMark(form) {
  E.editor.statusMarkEl = h("span", { class: "ed-status-mark" });
  drawStatusMark(form);
  return E.editor.statusMarkEl;
}

export function drawStatusMark(form) {
  const el = E.editor.statusMarkEl;
  if (!el || el.dataset.status === form.status) return;
  el.dataset.status = form.status || "";
  el.innerHTML = form.status ? statusBadge(form.status) : "";
}

/** The head of a term's form, which stays in view as you scroll: its name, its status, the version pill,
 * the module with its steward and the term's experts, and the open proposals of others that change it. */
export function termHead(form, name, moduleTitle, view) {
  const title = h("h1", {}, form.isNew ? `New term in ${moduleTitle}` : name || E.editor.id);
  const [tone, words, means] = versionState(form, E.editor.file.path);
  const steward = E.moduleOf(form.module).steward;
  const experts = (form.experts || []).filter(Boolean);
  const pending = h("span", { class: "ed-pending" });
  if (!form.isNew && E.B && E.B.proposals) {
    proposalsTouching(E.editor.file.path).then((list) => {
      if (!list.length || !pending.isConnected) return;
      pending.replaceChildren(h("button", { type: "button", class: "ed-btn small", title: list.map((p) => `#${p.number} ${p.title}`).join("\n"),
        onclick: () => { inspectorTab = "proposals"; try { localStorage.removeItem(INSPECTOR_KEY); } catch { /* private mode */ } renderInspector(form.iri, E.editor.file.path); if (panelBelow()) $("#ed-inspector").scrollIntoView({ block: "nearest" }); } },
      `Pending changes (${list.length})`));
    }).catch(() => {});
  }
  E.editor.pillEl = h("span", { class: `badge ed-version ${tone}`, title: means }, words);
  const compare = form.isNew ? null : h("button", { type: "button", class: "ed-btn small ed-show-changes", "aria-pressed": String(showingChanges()),
    title: "Mark what differs from the published version, with what it was", onclick: (e) => {
      const on = !showingChanges();
      try { if (on) localStorage.setItem(CHANGES_KEY, "on"); else localStorage.removeItem(CHANGES_KEY); } catch { /* private mode */ }
      e.currentTarget.setAttribute("aria-pressed", String(on));
      markChanges();
    } }, "Show changes");
  E.editor.changesLine = h("p", { class: "ed-changes-line small", "aria-live": "polite", hidden: true });
  return [h("div", { class: "ed-form-head" },
    E.kindLine("term"),
    h("div", { class: "ed-form-title" }, title, statusMark(form), E.editor.pillEl, pending, h("span", { class: "ed-spacer" }), compare),
    h("p", { class: "ed-sub" }, form.isNew ? "Fill in at least a name; a definition helps everyone." : [
      h("a", { href: `#module=${form.module}` }, moduleTitle),
      steward ? ` · steward ${steward}` : "", experts.length ? ` · ${experts.length === 1 ? "expert" : "experts"} ${experts.join(", ")}` : "",
      " · ", E.readLink(form.iri), view ? " · " : "", view]),
    E.editor.changesLine)];
}

// -- Show changes: what differs from the published version, marked at each field --------------------------

export const CHANGES_KEY = "termloom.editor.showChanges";
export const showingChanges = () => { try { return localStorage.getItem(CHANGES_KEY) === "on"; } catch { return false; } };
/** The form's fields that Show changes compares: [form key, the field's data-field, by language]. */
const CHANGE_FIELDS = [["labels", "label", true], ["synonyms", "synonyms", true], ["searchNames", "searchNames", true],
  ["definitions", "definition", true], ["sources", "sources"], ["scopeNotes", "scope", true], ["usage", "usage", true],
  ["examples", "examples", true], ["history", "history", true], ["notes", "notes", true], ["editorial", "editorial", true],
  ["codes", "codes"], ["module", "module"], ["broader", "broader"], ["related", "related"], ["links", "links"],
  ["status", "status"], ["replacedBy", "replacedBy"], ["experts", "experts"]];

/** The published version of the open term, as a form: from the official file when the term's file is among
 * your changes (null when the term is new in them), else the form as it was opened. */
async function publishedForm() {
  const { form, file } = E.editor;
  if (!E.B || !E.changed.has(file.path)) return E.editor.original;
  await E.changesNow();
  const was = E.beforeCache && E.beforeCache.was;
  const t = was && was.V.terms.get(form.iri);
  return t ? was.V.toForm(form.iri, was.V.files.get(t.path).triples, t.module) : null;
}

/** A value of the form in words, for "Before: …". */
function sayValue(x) {
  if (x === undefined || x === null || x === "" || (Array.isArray(x) && !x.length)) return "";
  if (Array.isArray(x)) return x.map(sayValue).filter(Boolean).join("; ");
  if (typeof x === "object") return x.code !== undefined ? `${x.code}${x.system ? ` (${E.V.systemName(x.system)})` : ""}` : x.url || x.value || "";
  if (E.V.terms.has(x)) return E.V.label(x);
  return /^https?:/.test(x) && E.O.items.has(x) ? E.O.name(x) : String(x);
}

/** Marks each field that differs from the published version (saved or not), with what it was; a folded section
 * that holds one says so. Turned on and off with Show changes; kept up to date while you type. */
let changesBase = null; // { iri, path, form }: what Show changes compares with
export async function markChanges() {
  const formEl = $(".ed-form");
  if (!E.editor || E.editor.onto || !formEl || !E.editor.changesLine) return;
  formEl.querySelectorAll(".ed-was").forEach((x) => x.remove());
  formEl.querySelectorAll(".ed-changed").forEach((x) => x.classList.remove("ed-changed"));
  formEl.querySelectorAll(".ed-changed-mark").forEach((x) => x.remove());
  const line = E.editor.changesLine;
  if (!showingChanges()) { line.hidden = true; return; }
  const { form } = E.editor;
  if (!changesBase || changesBase.iri !== form.iri || changesBase.path !== E.editor.file.path || changesBase.version !== E.V.version) {
    line.hidden = false;
    line.textContent = "Comparing with the published version…";
    try {
      changesBase = { iri: form.iri, path: E.editor.file.path, version: E.V.version, form: await publishedForm() };
    } catch (err) {
      line.textContent = `Could not read the published version. ${plainError(err)}`;
      return;
    }
    if (E.editor.form !== form) return; // another term meanwhile
  }
  const base = changesBase.form;
  line.hidden = false;
  if (!base) { line.textContent = "New in your changes: all of it is new."; return; }
  const lang = E.S.defaultLanguage;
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
    const was = key === "status" ? (before ? before[0].toUpperCase() + before.slice(1) : "") : key === "module" ? E.moduleTitle(before) : sayValue(before);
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
