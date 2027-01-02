// What the forms of a term and a class share: whether they changed, their problems, "In short" and the definition
// assistant, kept up to date while typing, what the change does, "How many", and "Used by". `editor` (state.js) is the
// open form. What differs between a term and a class it brings itself: save(), draw() again, reopen() as it is saved,
// and problems(), when they aren't the ones of a term.

import { meaningChanges } from "./articleindex.js";
import { linkedTo, movePlan } from "./bulk.js";
import { articlesOn, explainedIn, loadStale } from "./articleparts.js";
import { openBeside } from "./beside.js";
import { dataEffects, usedBy, usesOf } from "./datause.js";
import { definitionHelp } from "./define.js";
import { similarNames } from "./duplicates.js";
import { drawStatusMark, markChanges, panelBelow, previewTab, showFile, showingChanges, showPage } from "./inspectorview.js";
import { mentionsIn } from "./mentions.js";
import { go, pageCtx, pageHash } from "./nav.js";
import { CHARACTERISTICS } from "./ontology.js";
import { entity, pageHtml, readyToTry, summaryHtml, usedByHtml } from "./page.js";
import { goToField, plural, whyLink } from "./parts.js";
import { joinsOf, plural as pluralOf, relationship, relationshipText } from "./relationships.js";
import { editorSubject, savedNote, saveStatus, unsavedWords } from "./saving.js";
import { dataUse, editor, isDirty, moduleTitle, O, parked, provenance, S, setState, SHP, testCards, V } from "./state.js";
import { NS } from "./turtle.js";
import { $, h, sameJson, toast } from "./ui.js";
import { wordChanges } from "./word.js";

/** The key of what the open form is about (for a new one: the key it would get). */
function formKey() {
  const { form } = editor;
  if (form.iri) return form.iri;
  return editor.onto ? O.iriFor(form.kind, editor.id || "new") : S.baseIri + (editor.id || "new");
}

/** The files that saving the open form would write now: { own, others }, each { path, text }. `own` has the entity;
 * `others` are, say, the groups a term joins, and the file it leaves when it moves to another module. */
function formChanges() {
  const all = wordChanges([...parked, editor]); // with those of the word's other view
  const path = editor.path(editor);
  const own = all.find((c) => c.path === path);
  return { own, others: all.filter((c) => c !== own && c.text !== (V.files.get(c.path)?.text ?? null)) };
}

/** Under a form's name, as on the page: "In short", kept up to date while typing. */
export function liveSummary() {
  editor.drawLive = refreshLive; // for the panel, when another tab is chosen
  editor.summaryEl = h("div", { class: "entity ed-live", "aria-live": "polite", "aria-label": "In short, as you've filled it in", hidden: true });
  return editor.summaryEl;
}

/** Under the definition: the definition assistant (define.js), for terms and classes. */
export function assistBox() {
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
        editor.draw();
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
          editor.draw();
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
export function scheduleLive() {
  clearTimeout(liveTimer);
  liveTimer = setTimeout(refreshLive, 150);
}

/** Draws what follows the typing: "In short", the page or the file beside the form (the panel's tab that is open:
 * inspectorview.js), the assistant. The entity is drawn from the files as saving would make them, so names come from
 * the form too, and the page is the website's own (page.js). About 10 ms for a class at 20,000 terms. */
function refreshLive() {
  if (!editor || !editor.summaryEl) return;
  const { form, file } = editor;
  const tab = previewTab();
  let changes = null, wrong = file.error;
  try { if (!wrong) changes = formChanges(); } catch (e) { wrong = e.message; }
  const empty = form.isNew && ![...Object.values(form.labels), ...Object.values(form.definitions)].some((x) => x.trim());
  if (changes && !empty) readyToTry(V, O);
  const drawn = changes && !empty ? V.asIf([changes.own, ...changes.others], () => {
    const d = entity(V, O, formKey(), { provenance });
    return d && { summary: summaryHtml(d, pageCtx(), { all: true }), page: tab === "page" ? pageHtml(d, { ...pageCtx(), views: true, history: null, file: changes.own.path, source: "" }) : "" };
  }) : null;
  editor.summaryEl.innerHTML = drawn?.summary || "";
  // The page beside the form says it too.
  editor.summaryEl.hidden = !drawn?.summary || (tab === "page" && !panelBelow());
  if (tab === "page") showPage(drawn?.page || "", wrong ? `The page can't be drawn. ${wrong}` : "Give it a name, and its page appears here.");
  else if (tab === "file") showFile(changes, wrong);
  drawAssist();
  drawHowMany();
}

// The characteristics a relationship's form asks as "how many" (one side each), not as checkboxes.
export const HOW_MANY = ["functional", "inverseFunctional"];

/** "How many" on a relationship's form: for each side, at most one or any number (the characteristics
 * functional and inverse functional), and under it the whole in words, with what the rules of the classes on each side add
 * (relationships.js), and the foreign keys in data bound to it. The questions and the sentence follow the form
 * (drawHowMany, from refreshLive); the choices are made once, so a choice keeps the focus. */
export function howManyField(form, ro) {
  const choice = (k) => h("select", { disabled: ro, name: k, onchange: (e) => { form.characteristics[k] = e.target.value === "one"; markDirty(); } },
    h("option", { value: "many", selected: !form.characteristics[k] }, "Any number"),
    h("option", { value: "one", selected: !!form.characteristics[k] }, `At most one (${CHARACTERISTICS[k].label.toLowerCase()})`));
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
export function usedBySection(form) {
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
    data.length ? h("ul", { class: "ed-data-use" }, data.map((u) => h("li", {}, "Data: ", usedBy(u), "."))) : null,
    dataPlaces(data));
}

const PLACES = 12; // of a source, before "and 30 more"
/** Each table and column that uses it, with a link to it in the data's own editor when that runs (beside.js). */
export function dataPlaces(data) {
  const named = data.filter((u) => u.uses.length);
  return named.length ? h("ul", { class: "ed-data-places" }, named.flatMap((u) => {
    const places = [...new Set(u.uses.map((x) => (x.column ? `${x.table}.${x.column}` : x.table)))];
    return [...places.slice(0, PLACES).map((p) => h("li", {}, h("code", {}, p), openBeside(u.source, p))),
      places.length > PLACES ? h("li", { class: "muted small" }, `and ${places.length - PLACES} more in ${u.label}`) : null];
  })) : null;
}

/** The file changes that save the form of a term, or of a class, property or individual (word.js wordChanges). */
export const termChanges = (x) => {
  const changes = V.saveChanges(savedForm(x), { id: x.id || "new", file: x.file, had: x.original?.groups || [] });
  const more = V.asIf(changes, () => alongWith(x).changes);
  return [...changes.filter((c) => !more.some((m) => m.path === c.path)), ...more.map((m) => ({ ...changes.find((c) => c.path === m.path), ...m }))];
};
/** What goes along when the form of a term says another module (bulk.js movePlan): its class and whatever else the ontology has for it. */
export function alongWith(x) {
  const { form } = x, none = { changes: [], items: [], problems: [] };
  if (form.isNew || form.module === form.home || x.classesStay) return none;
  const linked = linkedTo(O, [form.iri]).filter((v) => O.items.get(v).module !== form.module);
  return linked.length ? movePlan(V, O, linked, form.module) : none;
}
export function itemChanges(x, form) {
  const id = x.id || "new", target = { ...O.tidy(form), iri: form.isNew ? O.iriFor(form.kind, id) : form.iri };
  const out = O.fileChanges(form.isNew ? null : O.items.get(form.iri), x.file, target, id);
  if (form.checks) { // a class's checks live in a shapes file of their own
    for (const c of SHP.fileChanges(form.checks, x.original?.checks || null, target.iri, id)) out.push({ path: c.path, text: c.text, ...(x.shapeSha !== undefined && { sha: form.checks.isNew ? null : x.shapeSha }) });
  }
  return out;
}

/** The open term's form as Save writes it: a renamed term keeps its old name as another name, unless its box under
 * the name is cleared (oldNameBox). A class's or property's form as it is. */
export function savedForm(x = editor) {
  const { form, original, onto } = x;
  return onto || form.isNew ? form : V.renamed(form, original, { keepOldName: x.keepOldName !== false });
}

/** Under the name of a term: "Keep “Pallet” as another name", there once the name is changed. */
export function oldNameBox() {
  const text = h("span", {});
  const box = h("input", { type: "checkbox", name: "keep-old-name", checked: editor.keepOldName !== false,
    onchange: () => { editor.keepOldName = box.checked; markDirty(); } });
  const el = h("label", { class: "ed-check ed-old-name", hidden: true }, box, " ", text);
  editor.drawOldName = () => {
    const old = V.oldName(editor.form, editor.original);
    el.hidden = !old;
    text.textContent = old ? `Keep “${old}” as another name` : "";
  };
  editor.drawOldName();
  return el;
}

export function markDirty() {
  if (!editor) return;
  editor.drawOldName?.();
  editor.dirty = editor.original ? sameJson(editor.form) !== sameJson(editor.original) || Object.keys(editor.unread || {}).length > 0 : true;
  updateFormState();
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

/** A field counts as visited once focus leaves it: its errors show from then on (updateFormState). After a click elsewhere they wait
 * until the click is over: a message moves what is below it, and then the click would miss its button. */
export function trackVisits(formEl) {
  editor.touched = new Set();
  let pressed = false, waiting = false;
  formEl.addEventListener("pointerdown", () => {
    pressed = true;
    const over = new AbortController();
    const up = () => {
      over.abort();
      setTimeout(() => {
        pressed = false;
        if (waiting && formEl.isConnected) updateFormState();
        waiting = false;
      });
    };
    for (const x of ["pointerup", "pointercancel"]) window.addEventListener(x, up, { signal: over.signal });
  });
  formEl.addEventListener("focusout", (e) => {
    const f = e.target.closest?.("[data-field]")?.dataset.field;
    if (!editor || !editor.touched) return; // the form was left while a field had focus
    if (f && !editor.touched.has(f)) { editor.touched.add(f); if (pressed) waiting = true; else updateFormState(); }
  });
}

export function updateFormState() {
  if (!editor || !editor.saveBtn || editor.inline) return;
  drawStatusMark(editor.form);
  if (editor.changesLine && showingChanges()) markChanges();
  const problems = (editor.problems ? editor.problems() : V.check(savedForm(), editor.id)).filter((p) => editor.dirty || p.level === "error" || !editor.form.isNew);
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
    const msg = h("p", { class: `ed-field-msg ${p.level}`, id: `ed-msg-${n}` }, p.message, whyLink(p.rule),
      p.fix && !editor.readOnly ? [" ", h("button", { type: "button", class: "ed-btn small", onclick: () => applyFix(p.fix) }, p.fix.label)] : null);
    if (el.tagName === "LABEL") el.after(msg); else el.append(msg);
    const control = el.querySelector("input, textarea, select");
    if (control) { control.setAttribute("aria-describedby", msg.id); control.dataset.described = "1"; }
    if (p.level === "error") control?.setAttribute("aria-invalid", "true");
    atField.push({ p, el });
  });
  const fieldName = (el) => (el.querySelector(":scope > span")?.textContent || "").trim() || el.dataset.name || "a field";
  const jump = (el) => h("a", { href: "#", onclick: (e) => {
    e.preventDefault();
    goToField(el);
  } }, fieldName(el));
  const worst = (list) => (list.some((p) => p.level === "error") ? "error" : list.some((p) => p.level === "warning") ? "warning" : "info");
  editor.problemsEl.replaceChildren(...elsewhere.map((p) => h("li", { class: p.level }, p.message, whyLink(p.rule))),
    atField.length ? h("li", { class: worst(atField.map((x) => x.p)) },
      `${plural(atField.length, "note")} at ${atField.length === 1 ? "its field" : "their fields"}: `, ...atField.map(({ el }, i) => [i ? " · " : "", jump(el)])) : "");
  // After Save was tried with errors: a summary at the top, with a link to each, which takes focus.
  const errors = [...atField.filter((x) => x.p.level === "error"), ...elsewhere.filter((p) => p.level === "error").map((p) => ({ p, el: null }))];
  if (editor.attempted && errors.length) { // updated in place, so that it keeps focus
    const box = editor.errorSummaryEl?.isConnected ? editor.errorSummaryEl : h("div", { class: "ed-error-summary", role: "alert", tabindex: "-1" });
    box.replaceChildren(h("h2", {}, `${plural(errors.length, "problem")} to fix before saving`),
      h("ul", {}, errors.map(({ p, el }) => h("li", {}, el ? [jump(el), `: ${p.message}`] : p.message))));
    if (!box.isConnected) ($(".ed-form > .ed-index-mini") || $(".ed-form > .ed-form-head") || $(".ed-form > .ed-sub"))?.after(box);
    editor.errorSummaryEl = box;
  } else {
    editor.errorSummaryEl?.remove();
    editor.errorSummaryEl = null;
  }
  for (const box of /** @type {NodeListOf<any>} */ (document.querySelectorAll(".ed-form > details.ed-fold"))) box.refresh();
  for (const p of shown) { // a folded section with a problem opens by itself
    const box = /** @type {HTMLDetailsElement | null | undefined} */ (document.querySelector(`.ed-form [data-field="${p.field}"]`)?.closest("details.ed-fold"));
    if (box) box.open = true;
  }
  // Save is never turned off (it would not say why): with nothing changed, it says so beside it (nothingToSave).
  if (editor.dirty && editor.addedEl) { editor.addedEl.remove(); editor.addedEl = null; }
  if (editor.dotEl) editor.dotEl.hidden = !editor.dirty; // on its tab (secondview.js)
  saveStatus(isDirty() ? unsavedWords() : savedNote(editor.form && editor.form.iri));
  drawEffects();
  for (const x of /** @type {NodeListOf<any>} */ (document.querySelectorAll(".ed-form :is(.ed-one, .ed-index-mini)"))) x.refresh();
  scheduleLive();
}

/** The Consequence panel: what saving the change does, beyond the statements it changes. On the form of a
 * class, a property or an individual, what follows from it (consequences.js), each line with the steps of why; on every form,
 * what it does to the data that uses it (datause.js) and the articles that explain it. The form of an ontology gives it `consequences`, which a term's
 * doesn't need, so that it isn't loaded at the start. */
export function effectsBox(consequences = null) {
  if (!editor.onto && (editor.form.isNew || !usesOf(dataUse, editor.form.iri).length && !explainedIn(editor.form.iri).length)) return null;
  editor.effectsEl = h("section", { class: "ed-effects", hidden: true, "aria-live": "polite", "aria-label": "What this change does" });
  editor.effectsKey = null;
  editor.consequences = consequences;
  return editor.effectsEl;
}

/** "2 articles explain it: check whether A and B still hold." */
function articlesToCheck(titles) {
  const n = titles.length, some = titles.slice(0, 3).map((t) => `"${t}"`), rest = n - some.length;
  return `${n === 1 ? "1 article explains" : `${n} articles explain`} it: check whether ${rest ? `${some.join(", ")} and ${rest} more`
    : some.length > 1 ? `${some.slice(0, -1).join(", ")} and ${some.at(-1)}` : some[0]} still hold${n === 1 ? "s" : ""}.`;
}

/** After saving the open form: which articles to check now, for the message; their marks are read again. */
export function articlesAfterSave(toCheck) {
  if (articlesOn()) loadStale();
  return toCheck ? ` ${toCheck}` : "";
}

function drawEffects() {
  const box = editor && editor.effectsEl;
  if (!box) return;
  const { form } = editor;
  const file = form.isNew ? null : editor.file;
  const logical = editor.onto;
  const used = !form.isNew && usesOf(dataUse, form.iri).length > 0;
  const explained = form.isNew ? [] : explainedIn(form.iri);
  const change = !editor.dirty || (!logical && !used && !explained.length) ? null : editor.onto ? O.afterSave(form, editor.id, file)
    : { self: form.iri, after: O.g.with(file.triples, V.applyForm(file.triples, savedForm())), key: "", same: true };
  const names = [...Object.values(form.labels), ...Object.values(form.otherNames || {}).flat()].filter(Boolean);
  const logicalKey = logical && change && !change.same ? `${change.key}\n${testCards.length ? JSON.stringify(names) : ""}` : "";
  const dataKey = (used || explained.length) && change ? sameJson(form) : "";
  editor.toCheck = ""; // for the message after saving
  if (dataKey && explained.length && meaningChanges(O.g, change.after, change.self, S.defaultLanguage, S.ontologyNs).length) editor.toCheck = articlesToCheck(explained);
  const key = logicalKey || dataKey ? `${V.version}\n${logicalKey}\n${dataKey}` : "";
  if (key === editor.effectsKey) return;
  editor.effectsKey = key;
  if (!key) { box.hidden = true; box.replaceChildren(); return; }
  const own = form.labels[S.defaultLanguage] || editor.id;
  const name = (v) => (v === change.self ? own : V.terms.has(v) ? V.label(v) : O.name(v));
  const found = [...(editor.toCheck ? [{ sign: "·", text: `${editor.toCheck} The website says "May be out of date" there until someone has.`, why: [] }] : []),
    ...(dataKey ? dataEffects(O.g, change.after, change.self, dataUse, { name, lang: S.defaultLanguage }) : []),
    ...(logicalKey ? editor.consequences(O.g, change.after, { self: change.self, kind: ["class", "individual"].includes(form.kind) ? form.kind : "property", names, name, tests: testCards }) : [])];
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

export function discard() {
  if (!editor) return;
  const both = parked.length && !editor.form.isNew ? editorSubject() : ""; // one Save, one Undo: both views
  editor.dirty = false;
  if (both) {
    setState({ parked: [] });
    toast(`Undid the changes to ${both}.`);
  }
  const from = editor.form.isNew && (editor.form.forClass || (editor.form.kind === "class" && editor.form.term)); // made from the word's other view
  if (from) go(`${pageHash(from)}&edit`);
  else if (editor.form.isNew) go(editor.onto ? `onto=${editor.form.module}` : `module=${editor.form.module}`);
  else editor.reopen();
}
