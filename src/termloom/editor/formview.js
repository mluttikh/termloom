// What the forms of a term and a class share: "In short" and the definition assistant, kept up to date while typing,
// "How many", and "Used by".

import { usedBy, usesOf } from "./datause.js";
import { definitionHelp } from "./define.js";
import { mentionsIn } from "./mentions.js";
import { pageCtx, pageHash } from "./nav.js";
import { renderItemForm } from "./ontologyview.js";
import { entity, summaryHtml, usedByHtml } from "./page.js";
import { joinsOf, plural as pluralOf, relationship, relationshipText } from "./relationships.js";
import { dataUse, editor, O, S, V } from "./state.js";
import { markDirty, renderForm, savedForm } from "./termview.js";
import { NS } from "./turtle.js";
import { $, h } from "./ui.js";

// -- Edit mode: the page made editable ------------------------------------------------------------------

/** The key of what the open form is about (for a new one: the key it would get). */
function formKey() {
  const { form } = editor;
  if (form.iri) return form.iri;
  return editor.onto ? O.iriFor(form.kind, editor.id || "new") : S.baseIri + (editor.id || "new");
}

/** The open form's file as it would be saved (Turtle). */
export function formTurtle() {
  const key = formKey();
  return editor.onto
    ? V.write(O.applyForm(editor.file.triples, { ...O.tidy(editor.form), iri: key }), editor.file.prefixes)
    : V.write(V.applyForm(editor.file.triples, { ...savedForm(), iri: key }), editor.file.prefixes);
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

/** Under a form's name, as on the page: "In short", kept up to date while typing. */
export function liveSummary() {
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
export function scheduleLive() {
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
export const HOW_MANY = ["functional", "inverseFunctional"];

/** "How many" on a relationship's form: for each side, at most one or any number (the characteristics At most one
 * value and Identifies), and under it the whole in words, with what the rules of the classes on each side add
 * (relationships.js), and the foreign keys in data bound to it. The questions and the sentence follow the form
 * (drawHowMany, from refreshLive); the choices are made once, so a choice keeps the focus. */
export function howManyField(form, ro) {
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
    data.length ? h("ul", { class: "ed-data-use" }, data.map((u) => h("li", {}, "Data: ", usedBy(u), "."))) : null);
}
