// Saving, and what you changed: the save state of the open form, your changes compared with the official version, and
// saving many files at once.

import { blobSha, ConflictError } from "./backends.js";
import { reportChecks, statusChecks } from "./checking.js";
import { beforeModel, changesBetween } from "./compare.js";
import { answersText, isAnswersPath, sourceOf } from "./answers.js";
import { go, renderTree, route, showChanges } from "./nav.js";
import { DOCS, HELP } from "./parts.js";
import { B, changed, dataUse, editor, guideFiles, isDirty, isViewPath, O, parked, S, setAnswers, setGuideFile, setState, splitSave, V, views, what } from "./state.js";
import { isGuidePath } from "./guideanswers.js";
import { $, failed, h, notice, toast } from "./ui.js";
import { canUndo, forget, remember, remembered } from "./undo.js";

const changedPaths = () => (B ? [...changed.keys()].filter((p) => p.endsWith(".ttl")).sort() : []);
let beforeCache = null;
/** The project as it officially is, your changed files as the backend has them officially: {V, O}. The official files
 * are fetched once, until the set of changed files changes. */
export async function officialVersion() {
  const paths = changedPaths();
  if (!paths.length) return { V, O };
  const key = JSON.stringify(paths);
  if (!beforeCache || beforeCache.key !== key) {
    const texts = {};
    await Promise.all(paths.map(async (p) => { const o = await B.original(p); texts[p] = o ? o.text : null; }));
    beforeCache = { key, was: beforeModel(V, O, texts) };
  }
  return beforeCache.was;
}

/** Diff mode: the official version and what your changes do to each entity: {before, changes}, or null without changes. */
export async function changesNow() {
  const paths = changedPaths();
  if (!paths.length) return null;
  const before = await officialVersion(), changes = changesBetween(before, { V, O }, paths);
  return changes.size ? { before, changes } : null;
}

/** The official version changesNow compared with last: {V, O}, or null. */
export const officially = () => beforeCache && beforeCache.was;

export async function refreshChanges() {
  if (!B) return;
  try {
    setState({ changed: new Map((await B.changes()).map((f) => [f.path, f.status])) });
    forget(sessionStorage, (x) => x.files.some((f) => changed.has(f.path))); // what is a version in Git now isn't undone here
  } catch (e) {
    setState({ changed: new Map() });
  }
  const btn = $("#ed-changes");
  btn.hidden = false;
  btn.querySelector(".ed-count").textContent = String(changed.size);
  renderState();
  renderTree();
  statusChecks();
  if (editor && editor.pillEl && editor.pillEl.isConnected && !editor.onto) { // the version pill follows your changes
    const [tone, words, means] = versionState(editor.form, editor.file.path);
    editor.pillEl.className = `badge ed-version ${tone}`;
    editor.pillEl.textContent = words;
    editor.pillEl.title = means;
  }
}

/** Whether the open term has changes, and where they are, for the version pill: [class, words, what they mean]. */
export function versionState(form, path) {
  if (form.isNew) return ["changed", "New", "Not saved yet: it is added when you save."];
  const now = changed.get(path);
  const local = B && B.kind === "local";
  if (now) {
    const what = now === "added" ? "New" : "Changed";
    if (local) return [now === "added" ? "added" : "changed", `${what} in your files`, "Saved in the project's files on this computer, and not in a proposal or a version yet. Changes has both."];
    if (B.pull) return ["proposal", `${what} · in review`, `Part of your proposal #${B.pull.number}, which waits for a maintainer. The website shows the published version until it is accepted.`];
    return [now === "added" ? "added" : "changed", `${what} in your changes`, "Saved in your changes, which nobody sees until you submit them. The website shows the published version."];
  }
  return ["", local ? "No changes" : "Published", local ? "As in the last version in Git." : "As on the website."];
}

/** Where your changes are, in words: the published version, a draft, or in review. No branch names. */
export function renderState() {
  const where = $("#ed-sb-where");
  if (!B) {
    where.replaceChildren("Viewing only · ", h("a", { href: "#signin" }, "Sign in"), " to make changes");
    return;
  }
  const n = changed.size;
  const count = `${n} ${n === 1 ? "change" : "changes"}`;
  let text, title;
  if (B.kind === "local") {
    text = n ? `Your files · ${n} changed` : "Your files";
    title = "Saved straight into the project's files on this computer. Propose them with Changes.";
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

/** When a term, class or property was last saved in this session (key -> Date): "Saved 14:02" beside the
 * Save button stays, where a message would go. */
export const savedAt = new Map();
export const NOTHING_TO_SAVE = "No changes to save";
/** Save with nothing changed: said beside the button (its status line, read out), with when it was saved. */
export function nothingToSave() {
  const at = savedNote(editor.form && editor.form.iri);
  saveStatus(at ? `${NOTHING_TO_SAVE} · ${at.toLowerCase()}` : NOTHING_TO_SAVE);
}

/** The save state of the open form: in the status bar, and beside its Save button for screen readers. */
export function saveStatus(text) {
  if (editor && editor.statusEl) editor.statusEl.textContent = text;
  $("#ed-sb-save").textContent = text;
}

export function savedNote(key) {
  const at = key && savedAt.get(key);
  return at ? `Saved ${at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "";
}

/** What the open, changed form is about, for messages: "the class Shipment", "a new term". */
export function editorSubject() {
  const about = (x) => {
    if (x.subject) return x.subject();
    const kind = x.onto ? what(x.form.kind) : "term";
    const name = (x.form.labels?.[S.defaultLanguage] || "").trim();
    return x.form.isNew ? (name ? `the new ${kind} "${name}"` : `a new ${kind}`) : `the ${kind} "${name || x.id}"`;
  };
  return [...(editor && (editor.dirty || !parked.length) ? [editor] : []), ...parked].map(about).join(" and ");
}

/** Which of the word's views has changes: "Unsaved changes", with the views when it isn't only the open one. */
export const unsavedWords = () => (parked.length ? `Unsaved changes in ${[...parked, ...(editor?.dirty ? [editor] : [])].map((x) => `the ${x.kind}`).sort().reverse().join(" and ")}` : "Unsaved changes");

// -- the split Save (on GitHub): save, or save and submit for review ------------------------

export const SAVE_KEY = "termloom.editor.saveThen";
export const submitAfter = () => { try { return localStorage.getItem(SAVE_KEY) === "submit"; } catch { return false; } };

/** Saves with `run` (save or saveItem); with "Save and submit…" chosen, then shows the changes to check and
 * submit, once it saved (or there was nothing to save). */
export async function saveThen(run) {
  const then = splitSave() && submitAfter();
  await run();
  if (then && !isDirty()) showChanges();
}

/** The form's Save, with its choice beside it on GitHub: Save (into your changes) or Save and
 * submit… (then check your changes and submit them); the last choice is remembered. In review, Save says
 * where the change goes: to the proposal. */
export function saveButtons(saveBtn, run) {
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
export const saveOpen = () => (editor || parked[0]).save();

/** An action that needs the changes saved first: say so where it is seen, and point at the Save button. */
export function saveFirst() {
  toast(`Save or undo your changes to ${editorSubject()} first.`);
  const btn = editor?.saveBtn;
  if (btn) {
    btn.classList.remove("ed-attention");
    void btn.offsetWidth; // restart the animation
    btn.classList.add("ed-attention");
  }
}

// -- changes to many terms at once ----------------------------------------------------------------------

/** The text of a project file that the editor keeps, as it is now, or null. */
export function textNow(p) {
  if (isAnswersPath(p)) return answersText(dataUse.find((s) => s.name === sourceOf(p))?.answers || {});
  return V.files.has(p) ? V.files.get(p).text : views.has(p) ? views.get(p) : guideFiles.has(p) ? guideFiles.get(p) : null;
}

/** A file as it is saved now: among the terms, or the views, the guide's answers or the answers to data teams. */
export function putNow({ path, text }) {
  if (isAnswersPath(path)) setAnswers(path, text);
  else if (views.has(path) || isViewPath(path)) text === null ? views.delete(path) : views.set(path, text);
  else if (isGuidePath(path)) setGuideFile(path, text);
  else V.setFile(path, text);
}

/** Save many files in one commit, and show it: { path, text } each, text null to delete. What was done can be undone as a
 * whole, from the message and from Your changes, unless this is an undo itself (`undoes`). `then`: the address to go to.
 * Returns whether it was saved. */
export async function commitAll(changes, message, done, { then = null, undoes = false } = {}) {
  const dlg = $("#ed-dialog");
  try {
    const withSha = await Promise.all(changes.map(async (c) => ({ ...c, before: textNow(c.path), sha: textNow(c.path) !== null ? await blobSha(textNow(c.path)) : null })));
    withSha.sort((a, b) => Number(a.text !== null) - Number(b.text !== null)); // what goes first: pallet.ttl may become Pallet.ttl
    const back = location.hash.slice(1);
    await B.commit(withSha.map(({ path, text, sha }) => ({ path, text, sha })), message);
    for (const c of withSha) putNow(c);
    dlg.close();
    const action = { label: message, back, files: withSha.map(({ path, before, text }) => ({ path, before, after: text })) };
    if (!undoes) remember(sessionStorage, action);
    await refreshChanges();
    toast(done, undoes ? {} : { action: { label: "Undo", run: () => undoAction(action) } });
    reportChecks(withSha.map((c) => c.path));
    then === null ? route() : go(then);
    return true;
  } catch (e) {
    dlg.close();
    e instanceof ConflictError ? notice("Some of these files were changed elsewhere in the meantime. Reload the editor and try again.", true) : failed("Could not save", e);
    return false;
  }
}

/** What was done to several files at once and isn't a version yet, the last first, each with whether it can be undone now. */
export const actionsDone = () => remembered(sessionStorage).filter((x) => x.files.length > 1).map((x) => ({ action: x, ready: canUndo(x, textNow) })).reverse();

/** Put every file of an action back as it was before it, in one commit. */
export async function undoAction(action) {
  if (isDirty()) return saveFirst();
  if (!canUndo(action, textNow)) return notice("Some of its files have changed since. Undo those changes first, in Your changes.");
  if (await commitAll(action.files.map((f) => ({ path: f.path, text: f.before })), `Undo: ${action.label}`, `Undone: ${action.label}.`, { then: action.back, undoes: true })) {
    forget(sessionStorage, (x) => x !== action);
  }
}
