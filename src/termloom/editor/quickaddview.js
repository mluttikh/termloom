// "Add a term": a short panel beside the page.

import { ConflictError } from "./backends.js";
import { chipList } from "./chips.js";
import { similarNames } from "./duplicates.js";
import { TITLES } from "./fields.js";
import { slugify } from "./model.js";
import { load } from "./loading.js";
import { go, mayChange, pageCtx, pageHash, renderTree } from "./nav.js";
import { entity, readyToTry, summaryHtml } from "./page.js";
import { addWords } from "./formhelp.js";
import { busy } from "./parts.js";
import { refreshChanges, savedAt } from "./saving.js";
import { B, canWrite, moduleTitle, O, S, setState, V } from "./state.js";
import { SOURCES_HINT, sourceList } from "./sourcelist.js";
import { h, plainError, toast } from "./ui.js";
import { picker } from "./widgets.js";

/** "Add a term": a short panel beside the page with the fields most new terms need (name, definition,
 * source, broader, other names), the "In short" read-back and the near-duplicate guard. Add term saves it as it
 * is; Add, then add details saves it and opens it. From a Broader or Related picker (onAdded) the new
 * term is linked there, without leaving the form.
 * @param {{module?: string, name?: string, broader?: string[], onAdded?: ((iri: string) => void) | null}} [options] */
export function quickAdd({ module: moduleId, name = "", broader = [], onAdded = null } = {}) {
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
    let html = "";
    const clash = V.check(form, id).some((p) => p.field === "id" && p.level === "error"); // the preview would replace that term
    if (form.labels[lang].trim() && !clash) {
      try {
        const text = V.write(V.applyForm([], { ...form, iri: iriValue }), {});
        const d = () => entity(V, O, iriValue);
        readyToTry(V, O);
        html = V.asIf([{ path, text }], () => (d() ? summaryHtml(d(), pageCtx(), { all: true }) : ""));
      } catch { html = ""; }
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
      const open = { label: "Open it", run: () => go(pageHash(iriValue)) };
      toast(`Added "${label}".`, openFull || onAdded ? {} : { action: open });
      if (openFull) { setState({ justAdded: iriValue }); go(`term=${encodeURIComponent(id)}&edit`); }
      else if (onAdded) onAdded(iriValue);
      else {
        renderTree();
        if (S.askSource) load("part").then((x) => x.askForSource(iriValue, form, null, `Added "${label}".`), () => {});
      }
    } catch (e) {
      add.disabled = false; add.textContent = "Add term"; addOpen.disabled = false;
      notes.replaceChildren(h("li", { class: "error" }, plainError(e)));
    }
  }
  const broaderBox = picker(form, "broader", { onchange: update, self: "" }); // not the term open behind the panel
  panel.replaceChildren(h("form", { method: "dialog", onsubmit: (e) => { e.preventDefault(); submit(false); } },
    h("h2", { id: "ed-panel-title" }, `Add a term to ${moduleTitle(moduleId)}`),
    field(TITLES.name, "The preferred name, as people in the domain say it.", nameIn),
    field(TITLES.definition, "One or two sentences: what kind of thing it is, and what makes it different.", defIn),
    h("div", { class: "ed-field", dataset: { field: "sources" } }, h("span", {}, TITLES.source), h("span", { class: "ed-hint" }, SOURCES_HINT),
      sourceList(form, false, "sources", { onchange: update })), // no label: a click on its text would press a button
    h("div", { class: "ed-field", dataset: { field: "broader" } }, h("span", {}, "Broader term"),
      h("span", { class: "ed-hint" }, "The more general term it is a kind or part of. Leave empty for a top term."), broaderBox),
    field(TITLES.otherName, "Synonyms or abbreviations. Press Enter after each.", otherIn),
    readBack, notes,
    h("div", { class: "ed-actions" }, add, addOpen, h("button", { class: "ed-btn link", type: "button", onclick: () => panel.close() }, "Cancel"))));
  addWords(panel.querySelector("form"));
  update();
  panel.showModal();
  nameIn.focus();
  if (name) nameIn.setSelectionRange(name.length, name.length);
}
