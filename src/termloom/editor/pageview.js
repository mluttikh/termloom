// Read mode: a term, class or individual as on the website (page.js), with a pencil on the parts that can be edited in
// place.

import { articleSection, fillArticleSection, writeAction } from "./articleview.js";
import { ConflictError } from "./backends.js";
import { TITLES } from "./fields.js";
import { renderInspector } from "./inspectorview.js";
import { BAND } from "./lens.js";
import { lensView } from "./lensview.js";
import { Vocabulary } from "./model.js";
import { entity, pageHtml } from "./page.js";
import { slowWay } from "./paletteview.js";
import { E } from "./shared.js";
import { markDirty, oldNameBox, savedForm, termActions } from "./termview.js";
import { $, clone, failed, h, icon, notice, toast } from "./ui.js";
import { chips, exampleList, usageRules } from "./widgets.js";

/** The terms, classes and individuals opened last (at most 8, newest first), kept in this browser per
 * vocabulary: the Workspace and the palette offer them, to go back to without searching. */
const RECENT = 8;
const recentKey = () => `termloom.editor.recent.${E.S.baseIri}`;
export function recentlyOpened() {
  try { return (JSON.parse(localStorage.getItem(recentKey())) || []).filter((v) => E.V.terms.has(v) || E.O.items.has(v)); } catch { return []; }
}
export function remember(v) {
  try { localStorage.setItem(recentKey(), JSON.stringify([v, ...recentlyOpened().filter((x) => x !== v)].slice(0, RECENT))); } catch { /* private mode */ }
}
export const recentName = (v) => (E.V.terms.has(v) ? E.V.label(v) : E.O.name(v));

/** Read mode: the entity page (page.js), as the website shows it, built from the files as they are now,
 * with this editor's own additions: Edit, the open feedback and the history of the file. */
export function renderPage(v) {
  E.editor = null;
  pageKey = v;
  remember(v);
  E.renderTree();
  const d = entity(E.V, E.O, v, { provenance: E.provenance, editorial: true }); // editors read their notes here; the website doesn't show them
  const kind = d.kind;
  const editable = E.canWrite && (kind === "term" ? E.V.terms.get(v).editable : kind === "group" ? E.V.groups.get(v).editable : E.O.items.get(v).editable && ["class", "object", "datatype", "individual"].includes(kind));
  const article = h("div", { class: "ed-page" });
  article.innerHTML = pageHtml(d, {
    ...E.pageCtx(),
    moduleHref: (m) => `#${kind === "term" || kind === "group" ? "module" : "onto"}=${encodeURIComponent(m.id)}`,
    history: null, file: d.path, source: E.V.files.get(d.path)?.text || "",
    slots: { connections: '<div class="lens-slot"></div>' },
    articles: articleSection(v),
  });
  fillArticleSection(article, v, { editable });
  const slot = article.querySelector(".lens-slot");
  const lens = slot && lensView(E.V, E.O, v, { href: E.pageCtx().href, go: (k) => E.go(E.pageHash(k)), diff: E.changed.size ? E.changesNow : null, context: true, band: BAND, ...E.pictureSaving() });
  if (lens && E.picturesOnRequest()) slot.replaceWith(h("button", { class: "ed-btn small", type: "button", onclick: (e) => e.currentTarget.replaceWith(lens) }, "Show the picture"));
  else if (lens) slot.replaceWith(lens);
  else if (slot) { if (slot.previousElementSibling?.textContent === "Connections" && kind !== "term") slot.previousElementSibling.remove(); slot.remove(); }
  for (const b of article.querySelectorAll("button.copy")) b.addEventListener("click", () => { navigator.clipboard?.writeText(b.dataset.copy); toast("Copied."); });
  const site = kind === "term" ? E.termUrl(d.id) : `${E.S.siteUrl || "../"}${kind === "individual" ? "i" : kind === "group" ? "g" : "o"}/${encodeURIComponent(d.id)}.html`;
  const bar = h("div", { class: "ed-page-bar" },
    editable ? h("button", { class: "ed-btn primary", type: "button", title: "Edit (E)", onclick: (e) => { slowWay(e, "edit"); E.go(`${E.pageHash(v)}&edit`); } }, icon("pencil"), "Edit") : null,
    E.moreMenu(kind === "term" && editable ? [writeAction(v), ...termActions(v, (run) => E.inForm(v, run))]
      : kind === "group" ? [editable ? { label: "Delete group…", run: () => E.askDeleteGroup(v) } : null, { label: "Copy link", run: E.copyLink }]
      : [editable ? writeAction(v) : null, { label: "Copy link", run: E.copyLink }]),
    h("a", { href: site, target: "_blank", rel: "noopener", class: "small" }, "View on the website", icon("external-link", { end: true })),
    !E.canWrite && !E.B ? h("span", { class: "muted small" }, ["Viewing only. ", h("a", { href: "#signin" }, "Sign in"), " to make changes."]) : null);
  const crumbs = article.querySelector(".crumbs");
  if (crumbs) { bar.prepend(crumbs); bar.classList.add("ed-page-head"); } // where you are, then the actions
  $("#ed-content").replaceChildren(bar, article);
  renderInspector(v, d.path);
  if (kind === "term" && editable && E.B) sectionPencils(article, v);
}

// -- editing one part of a term from Read mode --------------------------------------------

/** The parts of a term's page that a pencil edits in place: where it is on the page, its name, and its fields. */
const PAGE_PARTS = [
  { at: ".card-top", name: "the name and definition", fields: (form, lang) => [
    inlineText(form, "labels", lang, TITLES.name), oldNameBox(), inlineText(form, "definitions", lang, TITLES.definition, { long: true }),
    h("div", { class: "ed-field" }, h("span", {}, TITLES.otherName), chips(form, lang, false))] },
  { at: "section.usage", name: "how to use it", fields: (form, lang) => [
    inlineText(form, "scopeNotes", lang, TITLES.scopeNote, { long: true, rows: 2 }),
    h("div", { class: "ed-field" }, h("span", {}, TITLES.usageRule), usageRules(form, lang, false))] },
  { at: "section.examples", name: "the examples", fields: (form, lang) => [
    h("div", { class: "ed-field" }, h("span", {}, TITLES.example), exampleList(form, lang, false))] },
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
  if (E.isDirty()) return E.saveFirst();
  const t = E.V.terms.get(v);
  let file;
  try {
    const live = await E.B.read(t.path);
    if (live && live.text !== E.V.files.get(t.path)?.text) E.V.setFile(t.path, live.text);
    const parsed = E.V.files.get(t.path);
    file = { path: t.path, sha: live ? live.sha : null, text: parsed.text, prefixes: parsed.prefixes, triples: parsed.triples, error: parsed.error };
  } catch (e) {
    return failed("Could not load the term", e);
  }
  if (file.error) return toast(`This term's file can't be changed here: ${file.error}`);
  const lang = E.S.defaultLanguage;
  const form = E.V.toForm(v, file.triples, t.module);
  const saveBtn = h("button", { type: "button", class: "ed-btn primary" }, "Save");
  const problems = h("ul", { class: "ed-problems", "aria-live": "polite" });
  const back = () => { E.editor = null; renderPage(v); };
  E.editor = { form, original: clone(form), file, id: t.id, dirty: false, readOnly: false, inline: true, saveBtn,
    save: () => saveInline(problems, back) };
  saveBtn.addEventListener("click", () => E.editor.save());
  const box = h("form", { class: "ed-part-edit", "aria-label": `Edit ${part.name}`, onsubmit: (e) => { e.preventDefault(); E.editor.save(); },
    onkeydown: (e) => { if (e.key === "Escape" && !e.defaultPrevented && !e.target.closest(".ed-suggest")) { e.preventDefault(); cancel(); } } },
    h("p", { class: "ed-part-edit-head" }, `Editing ${part.name}`), ...part.fields(form, lang), problems,
    h("div", { class: "ed-part-edit-actions" }, saveBtn, h("button", { type: "button", class: "ed-btn", onclick: () => cancel() }, "Cancel"),
      h("a", { href: `#${E.pageHash(v)}&edit`, class: "small" }, "All fields")));
  const cancel = () => { if (E.editor) E.editor.dirty = false; back(); };
  const keep = el.querySelector(":scope > .crumbs, :scope > .kind");
  el.replaceChildren(...(keep ? [keep] : []), box);
  box.querySelector("input, textarea")?.focus();
}

/** Saves the part edited in place (editPart): the checks first, then only the term's file. */
async function saveInline(problemsEl, back) {
  if (!E.editor || !E.editor.inline || E.editor.saving) return;
  const form = savedForm();
  if (!E.editor.dirty) { toast("Nothing to save: nothing was changed."); return back(); }
  const errors = E.V.check(form, E.editor.id).filter((p) => p.level === "error");
  problemsEl.replaceChildren(...errors.map((p) => h("li", { class: "error" }, p.message)));
  if (errors.length) return;
  const name = form.labels[E.S.defaultLanguage] || E.editor.id;
  const changes = E.V.fileChanges(E.V.terms.get(form.iri), E.editor.file, { ...form });
  if (changes.length === 1 && changes[0].text === E.editor.file.text) { E.editor.dirty = false; toast("Nothing to save: nothing was changed."); return back(); }
  const what = Vocabulary.describe(E.editor.original, form);
  E.editor.saving = true;
  E.editor.saveBtn.disabled = true;
  E.saveStatus("Saving…");
  const y = scrollY;
  try {
    await E.B.commit(changes, `Change ${what || "details"} of "${name}"`, []);
    for (const c of changes) E.V.setFile(c.path, c.text);
    E.editor.dirty = false;
    await E.refreshChanges();
    E.savedAt.set(form.iri, new Date());
    E.saveStatus(E.savedNote(form.iri));
    toast(`Saved "${name}".`);
    E.reportChecks(changes.map((c) => c.path));
    back();
    scrollTo(0, y);
  } catch (e) {
    E.editor.saving = false;
    E.editor.saveBtn.disabled = false;
    E.saveStatus("");
    if (e instanceof ConflictError) { notice(e.message, true); E.editor.dirty = false; return back(); }
    failed("Could not save", e);
  }
}
let pageKey = null; // the entity Read mode showed last (renderPage)

/** The entity open in Read mode, or null: for the palette's actions on it and its place in the tree. */
export function readingKey() {
  if (E.editor || !pageKey) return null;
  const at = `#${E.pageHash(pageKey)}`;
  return location.hash === at || location.hash.startsWith(`${at}&`) ? pageKey : null;
}
