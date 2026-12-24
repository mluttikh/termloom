// Read mode: a term, class or individual as on the website (page.js), with a pencil on the parts that can be edited in
// place.

import { articleSection, fillArticleSection, writeAction } from "./articleparts.js";
import { ConflictError } from "./backends.js";
import { termActions } from "./bulkview.js";
import { reportChecks } from "./checking.js";
import { chips } from "./chips.js";
import { usedBy, usesOf } from "./datause.js";
import { pictureSaving } from "./facetsview.js";
import { TITLES } from "./fields.js";
import { dataPlaces, markDirty, oldNameBox, savedForm } from "./formview.js";
import { askDeleteGroup } from "./groupview.js";
import { renderInspector } from "./inspectorview.js";
import { BAND } from "./lens.js";
import { lensView } from "./lensview.js";
import { Vocabulary } from "./model.js";
import { go, inForm, pageCtx, pageHash, renderTree, setReading, termUrl } from "./nav.js";
import { entity, pageHtml } from "./page.js";
import { copyLink, moreMenu } from "./parts.js";
import { picturesOnRequest, remember, slowWay } from "./prefs.js";
import { changesNow, refreshChanges, savedAt, savedNote, saveFirst, saveStatus } from "./saving.js";
import { B, canWrite, changed, dataUse, editor, isDirty, O, provenance, S, setState, V } from "./state.js";
import { $, clone, failed, h, icon, notice, toast, wireCopy } from "./ui.js";
import { exampleList, usageRules } from "./widgets.js";

/** Read mode: the entity page (page.js), as the website shows it, built from the files as they are now,
 * with this editor's own additions: Edit, the open feedback and the history of the file. */
export function renderPage(v) {
  setState({ editor: null });
  setReading(v);
  remember(v);
  renderTree();
  const d = entity(V, O, v, { provenance, editorial: true }); // editors read their notes here; the website doesn't show them
  const kind = d.kind;
  const editable = canWrite && (kind === "term" ? V.terms.get(v).editable : kind === "group" ? V.groups.get(v).editable : O.items.get(v).editable && ["class", "object", "datatype", "individual"].includes(kind));
  const inData = usesOf(dataUse, v);
  const article = h("div", { class: "ed-page" });
  article.innerHTML = pageHtml(d, {
    ...pageCtx(),
    moduleHref: (m) => `#${kind === "term" || kind === "group" ? "module" : "onto"}=${encodeURIComponent(m.id)}`,
    history: null, file: d.path, source: V.files.get(d.path)?.text || "",
    slots: { connections: '<div class="lens-slot"></div>', inData: inData.length ? '<div class="ed-in-data"></div>' : "" },
    articles: articleSection(v),
  });
  fillArticleSection(article, v, { editable });
  article.querySelector(".ed-in-data")?.append(h("h2", {}, "In data"),
    ...inData.map((u) => h("div", {}, u.places.length ? `${u.label}:` : `${usedBy(u)}.`, dataPlaces([u]))));
  const slot = article.querySelector(".lens-slot");
  const lens = slot && lensView(V, O, v, { href: pageCtx().href, go: (k) => go(pageHash(k)), diff: changed.size ? changesNow : null, context: true, band: BAND, ...pictureSaving() });
  if (lens && picturesOnRequest()) slot.replaceWith(h("button", { class: "ed-btn small", type: "button", onclick: (e) => e.currentTarget.replaceWith(lens) }, "Show the picture"));
  else if (lens) slot.replaceWith(lens);
  else if (slot) { if (slot.previousElementSibling?.textContent === "Connections" && kind !== "term") slot.previousElementSibling.remove(); slot.remove(); }
  for (const b of article.querySelectorAll("button.copy")) b.addEventListener("click", () => { navigator.clipboard?.writeText(b.dataset.copy); toast("Copied."); });
  wireCopy(article);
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
  const back = () => { setState({ editor: null }); renderPage(v); };
  setState({ editor: { form, original: clone(form), file, id: t.id, dirty: false, readOnly: false, inline: true, saveBtn,
    save: () => saveInline(problems, back) } });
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
  const form = savedForm();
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
