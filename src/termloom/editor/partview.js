// One part of a term's page, edited in place from Read mode (pageview.js): its fields, with Save and Cancel beside them.

import { blobSha } from "./backends.js";
import { followedWords } from "./follow.js";
import { ConflictError } from "./backends.js";
import { reportChecks } from "./checking.js";
import { chips } from "./chips.js";
import { TITLES } from "./fields.js";
import { markDirty, oldNameBox, savedForm } from "./formview.js";
import { Vocabulary } from "./model.js";
import { inForm, pageHash } from "./nav.js";
import { renderPage } from "./pageview.js";
import { refreshChanges, savedAt, savedNote, saveFirst, saveStatus } from "./saving.js";
import { asksForSource } from "./sourceedit.js";
import { SOURCES_HINT, sourceList } from "./sourcelist.js";
import { B, editor, isDirty, S, setState, V } from "./state.js";
import { $, clone, failed, h, notice, toast } from "./ui.js";
import { exampleList, usageRules } from "./widgets.js";

/** The fields of each part, by its name (PAGE_PARTS in pageview.js). */
const FIELDS_OF = {
  "the name and definition": (form, lang) => [
    inlineText(form, "labels", lang, TITLES.name), oldNameBox(), inlineText(form, "definitions", lang, TITLES.definition, { long: true }),
    sourcesField(form),
    h("div", { class: "ed-field" }, h("span", {}, TITLES.otherName), chips(form, lang, false))],
  "the sources": (form) => [sourcesField(form)],
  "how to use it": (form, lang) => [
    inlineText(form, "scopeNotes", lang, TITLES.scopeNote, { long: true, rows: 2 }),
    h("div", { class: "ed-field" }, h("span", {}, TITLES.usageRule), usageRules(form, lang, false))],
  "the examples": (form, lang) => [h("div", { class: "ed-field" }, h("span", {}, TITLES.example), exampleList(form, lang, false))],
};

const sourcesField = (form) => h("div", { class: "ed-field" }, h("span", {}, TITLES.source), h("span", { class: "ed-hint" }, SOURCES_HINT), sourceList(form, false));

function inlineText(form, key, lang, label, { long = false, rows = 3 } = {}) {
  const props = { class: "ed-input", value: form[key][lang] || "", name: `${key}-${lang}`, oninput: (e) => { form[key][lang] = e.target.value; markDirty(); } };
  return h("label", { class: "ed-field" }, h("span", {}, label), long ? h("textarea", { ...props, rows }, form[key][lang] || "") : h("input", props));
}

/** One part of the page as a small form in its place, with Save and Cancel beside it: a quick change without
 * opening the whole form. Saved, the page shows it again, where you were. */
export async function editPart(v, name, el) {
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
  const box = h("form", { class: "ed-part-edit", "aria-label": `Edit ${name}`, onsubmit: (e) => { e.preventDefault(); editor.save(); },
    onkeydown: (e) => { if (e.key === "Escape" && !e.defaultPrevented && !e.target.closest(".ed-suggest")) { e.preventDefault(); cancel(); } } },
    h("p", { class: "ed-part-edit-head" }, `Editing ${name}`), ...FIELDS_OF[name](form, lang), problems,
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
  const changes = await Promise.all(V.fileChanges(V.terms.get(form.iri), editor.file, { ...form })
    .map(async (c) => (c.sha !== undefined ? c : { ...c, sha: await blobSha(V.files.get(c.path).text) }))); // its class's file has none
  if (changes.length === 1 && changes[0].text === editor.file.text) { editor.dirty = false; toast("Nothing to save: nothing was changed."); return back(); }
  const what = Vocabulary.describe(editor.original, form);
  editor.saving = true;
  editor.saveBtn.disabled = true;
  saveStatus("Saving…");
  const y = scrollY, was = editor.original;
  try {
    await B.commit(changes, `Change ${what || "details"} of "${name}"`, []);
    for (const c of changes) V.setFile(c.path, c.text);
    editor.dirty = false;
    await refreshChanges();
    savedAt.set(form.iri, new Date());
    saveStatus(savedNote(form.iri));
    toast(`Saved "${name}".${followedWords(changes)}`);
    reportChecks(changes.map((c) => c.path));
    back();
    scrollTo(0, y);
    askForSource(form.iri, form, was, `Saved "${name}".`);
  } catch (e) {
    editor.saving = false;
    editor.saveBtn.disabled = false;
    saveStatus("");
    if (e instanceof ConflictError) { notice(e.message, true); editor.dirty = false; return back(); }
    failed("Could not save", e);
  }
}

// -- where a definition comes from, asked after saving ----------------------------------------

const askedKey = () => `termloom.editor.askedSource.${S.baseIri}`;
const asked = new Set(); // where the browser keeps nothing
const askedBefore = () => { try { return JSON.parse(localStorage.getItem(askedKey())) || []; } catch { return []; } };

/** After a term is saved: asks where its definition comes from, when it doesn't say so; once for each term, and only if the project
 * wants it (editor.ask_source). The question waits for an answer, and goes when somebody opens something else. said: what the message
 * of the saving was, which it goes on from. */
export function askForSource(v, form, was, said) {
  if (!S.askSource || !asksForSource(form, was, S.defaultLanguage)) return;
  const before = askedBefore();
  if (asked.has(v) || before.includes(v)) return;
  asked.add(v);
  try { localStorage.setItem(askedKey(), JSON.stringify([...before, v].slice(-2000))); } catch { /* private mode */ }
  const here = () => location.hash.slice(1).split("&")[0] === pageHash(v);
  const box = () => {
    const input = $(".ed-form [data-field=sources] input");
    if (!input) return;
    const folded = input.closest("details");
    if (folded) folded.open = true;
    input.scrollIntoView({ block: "center" });
    input.focus();
  };
  const hide = toast(`${said} Do you know where this definition comes from?`, { no: "Not now", action: { label: "Add a source", run: () => {
    const line = here() && $(".ed-no-source button"); // its page, or else its form
    if (line) line.click(); else if (editor && !editor.inline && editor.form.iri === v) box(); else inForm(v, box)();
  } } });
  const left = () => { if (here()) return; hide(); removeEventListener("hashchange", left); };
  addEventListener("hashchange", left);
}
