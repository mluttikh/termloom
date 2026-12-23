// The form of a term: its fields, what is hidden while empty, the checks as you type, saving and deleting; and the
// short panel that adds a term.

import { aiBox, lookupBox } from "./aidraftview.js";
import { blobSha, ConflictError } from "./backends.js";
import { askDeprecate, askMerge, askMoveBranch, askRename } from "./bulkview.js";
import { dataVerdict, reportChecks } from "./checking.js";
import { consequences } from "./consequences.js";
import { dataEffects, usesOf } from "./datause.js";
import { similarNames } from "./duplicates.js";
import { handle as expertHandle, iriOf as expertIri, MAX_EXPERTS } from "./experts.js";
import { TITLES } from "./fields.js";
import { assistBox, formTurtle, liveSummary, scheduleLive, usedBySection } from "./formview.js";
import { drawStatusMark, markChanges, panelBelow, renderInspector, showingChanges,
  termHead } from "./inspectorview.js";
import { LINK_KINDS, slugify, TEXT_FIELDS, Vocabulary } from "./model.js";
import { go, itemHref, mayChange, pageCtx, pageHash, renderTree, termUrl } from "./nav.js";
import { ontoProblems, openItem } from "./ontologyview.js";
import { entity, moreHtml, pageHtml, summaryHtml } from "./page.js";
import { remember } from "./pageview.js";
import { slowWay } from "./paletteview.js";
import { addHelp, breadcrumbs, busy, copyLink, foldSections, moreMenu, plural, renderMessage } from "./parts.js";
import { essentials, ESSENTIALS_HIDES, fullOnly, setView, whatsHidden } from "./prefs.js";
import { nothingToSave, refreshChanges, saveButtons, savedAt, savedNote, saveFirst, saveStatus,
  saveThen } from "./saving.js";
import { atStage, B, canWrite, dataUse, editor, hasOntology, justAdded, langName, moduleOf, moduleTitle, O,
  pendingAction, S, setState, snapshotFiles, testCards, V } from "./state.js";
import { $, clone, failed, h, notice, plainError, toast } from "./ui.js";
import { chipList, chips, exampleList, extraTexts, keptSection, matchingNotes, notesSection, otherNotes, picker,
  sourceList, SOURCES, usageRules } from "./widgets.js";

// -- the term form ----------------------------------------------------------------------------------

export async function openTerm(iriValue) {
  remember(iriValue);
  const t = V.terms.get(iriValue);
  renderTree();
  $("#ed-content").replaceChildren(h("p", { class: "muted" }, `Loading ${V.label(iriValue)}…`));
  let file;
  try {
    const live = B ? await B.read(t.path) : null;
    const text = live ? live.text : V.files.get(t.path).text;
    if (live && live.text !== V.files.get(t.path)?.text) { V.setFile(t.path, live.text); renderTree(); }
    const parsed = V.files.get(t.path);
    file = { path: t.path, sha: live ? live.sha : null, text, prefixes: parsed.prefixes, triples: parsed.triples, error: parsed.error };
  } catch (e) {
    return renderMessage("Could not load the term", plainError(e));
  }
  const form = V.toForm(iriValue, file.triples, t.module);
  setState({ editor: { form, original: clone(form), file, id: t.id, dirty: false, readOnly: !canWrite || !!file.error, save } });
  renderForm();
  if (file.error) notice(`This term's file can't be changed here: ${file.error}`, true);
}

export function openNew(moduleId, broader, start = {}) {
  const form = V.newForm(moduleId, broader);
  if (start.name) form.labels[S.defaultLanguage] = start.name; // from a request from data, say
  if (start.definition) form.definitions[S.defaultLanguage] = start.definition;
  setState({ editor: { form, original: null, file: { path: "", sha: null, text: "", prefixes: {}, triples: [] }, id: start.name ? slugify(start.name) : "", idTouched: false, dirty: !!start.name, readOnly: !canWrite, save } });
  renderForm();
}

/** "Add a term": a short panel beside the page with the four fields most new terms need (name, definition,
 * broader, other names), the "In short" read-back and the near-duplicate guard. Add term saves it as it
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
    const before = V.files.has(path) ? V.files.get(path).text : null;
    let html = "";
    const clash = V.check(form, id).some((p) => p.field === "id" && p.level === "error"); // the preview would replace that term
    if (form.labels[lang].trim() && !clash) {
      try {
        V.setFile(path, V.write(V.applyForm([], { ...form, iri: iriValue }), {}));
        const d = entity(V, O, iriValue);
        html = d ? summaryHtml(d, pageCtx(), { all: true }) : "";
      } catch { html = ""; } finally { V.setFile(path, before); }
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
      toast(`Added "${label}".`);
      if (openFull) { setState({ justAdded: iriValue }); go(`term=${encodeURIComponent(id)}&edit`); }
      else if (onAdded) onAdded(iriValue);
      else renderTree();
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
    atStage(moduleId, "taxonomy") || broader.length ? h("div", { class: "ed-field" }, h("span", {}, "Broader term"),
      h("span", { class: "ed-hint" }, "The more general term it is a kind or part of. Leave empty for a top term."), broaderBox) : null,
    field(TITLES.otherName, "Synonyms or abbreviations. Press Enter after each.", otherIn),
    readBack, notes,
    h("div", { class: "ed-actions" }, add, addOpen, h("button", { class: "ed-btn link", type: "button", onclick: () => panel.close() }, "Cancel"))));
  update();
  panel.showModal();
  nameIn.focus();
  if (name) nameIn.setSelectionRange(name.length, name.length);
}

/** A form value as JSON, without empty texts and lists: an emptied field is no change. */
export const sameJson = (x) => JSON.stringify(x, (k, v) => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return v;
  return Object.fromEntries(Object.entries(v).filter(([, y]) => y !== "" && !(Array.isArray(y) && !y.length)));
});

/** The open term's form as Save writes it: a renamed term keeps its old name as another name, unless its box under
 * the name is cleared (oldNameBox). A class's or property's form as it is. */
export function savedForm() {
  const { form, original, onto } = editor;
  return onto || form.isNew ? form : V.renamed(form, original, { keepOldName: editor.keepOldName !== false });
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
  editor.dirty = editor.original ? sameJson(editor.form) !== sameJson(editor.original) : true;
  updateFormState();
}


export function renderForm() {
  const { form } = editor;
  renderInspector(form.isNew ? null : form.iri, editor.file.path);
  const lang = S.defaultLanguage;
  const ro = editor.readOnly;
  const name = form.labels[lang] || "";
  // The project's other languages, and any other the term has texts in (or texts without a language): shown, so
  // nothing in the file is out of sight.
  const termLangs = new Set(["labels", "definitions", "scopeNotes", "synonyms", "searchNames", "usage", "examples", "history", "notes", "editorial"]
    .flatMap((k) => [...Object.keys(form[k] || {}), ...(k in TEXT_FIELDS ? Object.keys(form.extra?.[k] || {}) : [])]));
  const others = [...S.languages.filter((l) => l !== lang), ...[...termLangs].filter((l) => !S.languages.includes(l)).sort()];
  const moduleTitle = (S.modules.find((m) => m.id === form.module) || {}).title || form.module;

  const text = (field, l, opts = {}) => {
    const props = { class: "ed-input", value: form[field][l] || "", disabled: ro, name: `${field}-${l}`,
      oninput: (e) => { form[field][l] = e.target.value; if (field === "labels" && l === lang && form.isNew && !editor.idTouched) { editor.id = slugify(e.target.value); idInput.value = editor.id; } markDirty(); } };
    return opts.long ? h("textarea", { ...props, rows: opts.rows || 3 }, form[field][l] || "") : h("input", props);
  };
  const field = (label, hint, control, key) => h("label", { class: "ed-field", dataset: key ? { field: key } : {} }, h("span", {}, label), hint ? h("span", { class: "ed-hint" }, hint) : null, control);
  const extras = (key, l) => extraTexts(form, key, l, ro);
  // The rules for terms (termrules.js, from the shapes): "required" beside a field's name, one box or a list.
  const rules = V.rules;
  const need = (key) => (rules[key] && rules[key].min ? h("span", { class: "ed-required" }, "required") : null);

  const idInput = h("input", { class: "ed-input", value: editor.id, disabled: ro || !form.isNew, name: "id",
    oninput: (e) => { editor.id = e.target.value.trim(); editor.idTouched = true; markDirty(); } });

  const linkRows = h("div", {});
  const drawLinks = () => {
    linkRows.replaceChildren(...form.links.map((lk, i) => h("div", { class: "ed-link-row" },
      h("select", { disabled: ro, onchange: (e) => { lk.kind = e.target.value; markDirty(); } },
        Object.entries(LINK_KINDS).map(([k, v]) => h("option", { value: k, selected: k === lk.kind }, v))),
      h("input", { class: "ed-input", type: "url", value: lk.url, placeholder: "https://…", disabled: ro, oninput: (e) => { lk.url = e.target.value; markDirty(); } }),
      ro ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": "Remove link", onclick: () => { form.links.splice(i, 1); drawLinks(); markDirty(); } }, "Remove"))));
  };
  drawLinks();

  // Codes: what data stores for the term, each in a code system (codes.js).
  const codeRows = h("div", {});
  const NEW_SYSTEM = "\u0000new";
  const drawCodes = () => {
    const systems = V.codeSystems();
    codeRows.replaceChildren(...form.codes.map((c, i) => {
      const isNew = c.newName !== undefined;
      const known = !c.system || systems.some((x) => x.iri === c.system);
      const select = h("select", { disabled: ro, "aria-label": "Code system", onchange: (e) => {
        if (e.target.value === NEW_SYSTEM) c.newName = "";
        else { delete c.newName; c.system = e.target.value; }
        drawCodes(); markDirty();
        if (e.target.value === NEW_SYSTEM) codeRows.querySelectorAll("input[name=new-system]")[i]?.focus();
      } },
        systems.map((x) => h("option", { value: x.iri, selected: !isNew && x.iri === c.system }, V.systemName(x.iri))),
        known ? null : h("option", { value: c.system, selected: !isNew }, V.systemName(c.system)),
        h("option", { value: "", selected: !isNew && !c.system }, "No code system"),
        ro ? null : h("option", { value: NEW_SYSTEM, selected: isNew }, "New code system…"));
      return h("div", { class: "ed-code-row" },
        h("input", { class: "ed-input", value: c.code, disabled: ro, name: "code", "aria-label": "Code", placeholder: "ROAD",
          oninput: (e) => { c.code = e.target.value; markDirty(); } }),
        select,
        isNew ? h("input", { class: "ed-input", value: c.newName, name: "new-system", "aria-label": "Name of the new code system", placeholder: "Name, such as Transport codes",
          oninput: (e) => { c.newName = e.target.value; markDirty(); } }) : h("span", {}),
        ro ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": "Remove code", onclick: () => { form.codes.splice(i, 1); drawCodes(); markDirty(); } }, "Remove"));
    }));
  };
  drawCodes();
  const addCode = () => {
    form.codes.push({ code: "", system: V.likelySystem(form.broader, form.iri) });
    drawCodes(); markDirty();
    const inputs = codeRows.querySelectorAll("input[name=code]");
    inputs[inputs.length - 1]?.focus();
  };

  const statusHelp = { draft: "Still being worked on.", approved: "Agreed and ready to use.", deprecated: "No longer to be used.", withdrawn: "Taken back; it was never right." };
  const replaced = h("div", { hidden: form.status !== "deprecated" },
    field(TITLES.replacement, "The term to use instead; for a term split in two, each of them.", picker(form, "replacedBy", { ro, max: V.rules.replacedBy.max }), "replacedBy"));

  const source = h("pre", { class: "ed-source" });
  // What the form has no field for, as the page lists it under "Other facts": kept as the file has it.
  const known = !form.isNew && V.terms.has(form.iri) ? entity(V, O, form.iri) : null;
  let more = null;
  const facts = known ? known.more.reduce((s, m) => s + m.values.length, 0) : 0;
  if (facts) {
    more = h("div", { class: "ed-other-facts" });
    more.innerHTML = moreHtml(known, pageCtx(), { bare: true });
    more.append(h("p", { class: "ed-hint" }, "The form has no field for these: they stay as they are when you save. To change one, edit the file."));
  }
  const sourceBox = h("details", { class: "ed-section", ontoggle: updateFormState },
    h("summary", {}, h("strong", {}, "Technical details"), more ? h("span", { class: "ed-fold-sum" }, ` ${facts} other fact${facts === 1 ? "" : "s"}`) : null),
    h("div", { class: "ed-grid2", style: "margin-top:12px" },
      field("Identifier", form.isNew ? "Part of the term's web address; can't be changed later." : "Part of the term's web address.", idInput, "id"),
      field("File", "", h("input", { class: "ed-input", value: editor.file.path || "(new file)", disabled: true }))),
    more,
    h("span", { class: "ed-hint", style: "margin-top:10px" }, "The file as it will be saved (Turtle):"), source);
  editor.source = source;
  editor.sourceBox = sourceBox;

  const problems = h("ul", { class: "ed-problems", "aria-live": "polite" });
  editor.problemsEl = problems;
  const saveBtn = h("button", { class: "ed-btn primary", type: "button", onclick: (e) => { slowWay(e, "save"); saveThen(save); } }, form.isNew ? "Add term" : "Save");
  const status = h("span", { class: "ed-status", role: "status" }, savedNote(form.iri));
  editor.saveBtn = saveBtn;
  editor.saveLabel = saveBtn.textContent;
  // Just made with "Add, then add details": it is saved already, which a form with Save turned off doesn't say.
  const added = !form.isNew && justAdded === form.iri ? h("p", { class: "ed-added", role: "status" },
    `"${name}" is added${B && B.kind === "github" ? " to your changes" : " and saved"}. Fill in more below if you like, then Save.`) : null;
  setState({ justAdded: null });
  editor.addedEl = added;
  editor.statusEl = status;
  $("#ed-sb-save").textContent = status.textContent;

  const view = form.isNew ? null : h("a", { href: termUrl(editor.id), target: "_blank", rel: "noopener", class: "small" }, "View on the website");
  // What the module's stage offers, plus whatever the term already has.
  const show = {
    broader: atStage(form.module, "taxonomy") || form.broader.length > 0,
    related: atStage(form.module, "thesaurus") || form.related.length > 0,
    links: atStage(form.module, "thesaurus") || form.links.length > 0,
    searchNames: (l) => atStage(form.module, "thesaurus") || (form.searchNames[l] || []).length > 0,
    ontology: hasOntology(form.module) || O.classesOfTerm(form.iri).length > 0,
  };
  $("#ed-content").replaceChildren(h("form", { class: "ed-form", onsubmit: (e) => { e.preventDefault(); save(); } },
    form.isNew ? null : breadcrumbs(form.iri, (v) => (V.terms.get(v)?.broader || []).filter((b) => V.terms.has(b)), (v) => V.label(v),
      (v) => `#term=${encodeURIComponent(V.terms.get(v).id)}`),
    ...termHead(form, name, moduleTitle, view),
    added,
    liveSummary(),
    h("section", { class: "ed-section" }, h("h2", {}, "Name and definition"),
      field(TITLES.name, "The preferred name, as people in the domain say it.", text("labels", lang), "label"),
      form.isNew || ro ? null : oldNameBox(),
      extras("labels", lang),
      field([TITLES.definition, need("definitions")], "One or two sentences: what kind of thing it is, and what makes it different.", text("definitions", lang, { long: true }), "definition"),
      extras("definitions", lang),
      ro ? null : assistBox(),
      ro ? null : aiBox(form, "definition"),
      ro ? null : lookupBox(form),
      ro && !form.sources.length ? null : field([TITLES.source, need("sources")], "Where the definition comes from: a standard, a contract, a web page. A web address becomes a link.",
        sourceList(form, ro), "sources"),
      field([TITLES.otherName, need("synonyms")], "Synonyms, abbreviations or spellings people also use. Press Enter after each.", chips(form, lang, ro), "synonyms"),
      ro ? null : aiBox(form, "synonyms"),
      show.searchNames(lang) && !(ro && !(form.searchNames[lang] || []).length) ? field([TITLES.searchName, need("searchNames")], "Misspellings, old spellings and words people search with that aren't right as a name, such as \"palet\". Searches find the term by them; pages don't show them.",
        chips(form, lang, ro, "searchNames", "Search-only names"), "searchNames") : null),
    h("section", { class: "ed-section" }, h("h2", {}, "How to use"),
      field([TITLES.scopeNote, need("scopeNotes")], rules.scopeNotes.single ? "What it covers and what it doesn't, and which term to use for the rest."
        : "One point each: what it includes, what it excludes, and which term to use instead.", text("scopeNotes", lang, { long: true, rows: 2 }), "scope"),
      extras("scopeNotes", lang),
      h("div", { class: "ed-field", dataset: { field: "usage" } }, h("span", {}, TITLES.usageRule, need("usage")),
        h("span", { class: "ed-hint" }, "How your organisation uses it: what to use for what, and why. One rule each, about 150 characters. AI assistants are told these; a steward approves them. ",
          h("a", { href: "https://mluttikh.github.io/termloom/guides/stewards/usage-rules/", target: "_blank", rel: "noopener" }, "How to write them")),
        usageRules(form, lang, ro), ro || form.isNew ? null : matchingNotes(form, lang)),
      h("div", { class: "ed-field", dataset: { field: "examples" } }, h("span", {}, TITLES.example, need("examples")),
        h("span", { class: "ed-hint" }, `Short, concrete cases of it, one each, such as "A Euro pallet with 40 cartons". At most ${rules.examples.max ?? 5}.`),
        exampleList(form, lang, ro))),
    notesSection(form, lang, ro),
    ro && !form.codes.length ? null : h("section", { class: "ed-section" }, h("h2", {}, "Codes"),
      h("div", { class: "ed-field", dataset: { field: "codes" } },
        h("p", { class: "ed-hint" }, "What systems and data store for this term, such as ROAD for Road transport. Each code belongs to a code system, and means one term in it."),
        codeRows),
      ro ? null : h("button", { class: "ed-btn", type: "button", onclick: addCode }, "+ Add code")),
    S.modules.length > 1 || show.broader || show.related ? h("section", { class: "ed-section" }, h("h2", {}, show.broader || show.related ? "Connections" : "Module"),
      S.modules.length > 1 ? field(TITLES.module, form.isNew ? "" : "Moving a term keeps its identifier; its narrower terms stay where they are.",
        h("select", { disabled: ro, name: "module", onchange: (e) => { form.module = e.target.value; markDirty(); } },
          S.modules.map((m) => h("option", { value: m.id, selected: m.id === form.module }, m.title))), "module") : null,
      show.broader ? field([rules.broader.max === 1 ? "Broader term" : "Broader terms", need("broader")], rules.broader.max === 1
        ? "The more general term this one is a kind or part of: one, as this vocabulary is a strict tree. Leave empty for a top term."
        : "The more general term this one is a kind or part of. Leave empty for a top term.", picker(form, "broader", { ro, max: rules.broader.max }), "broader") : null,
      show.broader && !ro ? aiBox(form, "broader") : null,
      show.broader && !form.isNew ? narrowerList(form) : null,
      show.related ? field([TITLES.related, need("related")], "Terms in other branches that are closely connected.", picker(form, "related", { ro, max: rules.related.max }), "related") : null) : null,
    V.groups.size || form.groups.length ? h("section", { class: "ed-section" }, h("h2", {}, "Groups"),
      field(TITLES.group, "Groups of terms this one is in, such as the load carriers a system offers. Saving changes the groups too.",
        picker(form, "groups", { ro, source: SOURCES.group }), "groups")) : null,
    form.isNew || !show.ontology ? null : ontologySection(form, ro),
    usedBySection(form),
    others.length ? h("section", { class: "ed-section" }, h("h2", {}, "Other languages"),
      ro ? null : aiBox(form, "translations"),
      others.map((l) => h("div", { class: "ed-lang" }, h("h3", {}, l ? langName(l) : "Without a language"),
        h("div", { class: "ed-grid2" }, field(TITLES.name, "", text("labels", l)), field(TITLES.otherName, "", chips(form, l, ro))),
        extras("labels", l),
        show.searchNames(l) && !(ro && !(form.searchNames[l] || []).length) ? field(TITLES.searchName, "", chips(form, l, ro, "searchNames", "Search-only names")) : null,
        field(TITLES.definition, "", text("definitions", l, { long: true, rows: 2 })),
        extras("definitions", l),
        ro && !(form.scopeNotes[l] || "").trim() ? null : field(TITLES.scopeNote, "", text("scopeNotes", l, { long: true, rows: 2 })),
        extras("scopeNotes", l),
        ro && !(form.usage[l] || []).length ? null : h("div", { class: "ed-field" }, h("span", {}, TITLES.usageRule), usageRules(form, l, ro)),
        ro && !(form.examples[l] || []).length ? null : h("div", { class: "ed-field" }, h("span", {}, TITLES.example), exampleList(form, l, ro)),
        ...otherNotes(form, l, ro)))) : null,
    show.links ? h("section", { class: "ed-section" }, h("h2", {}, "Links to other vocabularies"),
      field(TITLES.link, "Web pages or terms in other vocabularies about the same thing.", linkRows, "links"),
      ro ? null : h("button", { class: "ed-btn", type: "button", onclick: () => { form.links.push({ kind: Object.keys(LINK_KINDS)[0], url: "" }); drawLinks(); markDirty(); } }, "+ Add link")) : null,
    h("section", { class: "ed-section" }, h("h2", {}, "Status"),
      field(TITLES.status, "", h("select", { disabled: ro, name: "status", onchange: (e) => { form.status = e.target.value; replaced.hidden = form.status !== "deprecated"; hint.textContent = statusHelp[form.status] || ""; markDirty(); } },
        Object.keys(S.statuses).map((k) => h("option", { value: k, selected: k === form.status }, k[0].toUpperCase() + k.slice(1)))), "status"),
      h("p", { class: "ed-hint" }), replaced,
      field(TITLES.expert, `Who to ask about this term: GitHub users or teams, such as @ana-ops or @acme/fleet. Press Enter after each. At most ${MAX_EXPERTS}; the module's steward${moduleOf(form.module).steward ? ` (${moduleOf(form.module).steward})` : ""} is asked anyway. Not taken over by narrower terms.`,
        chipList(form.experts ||= [], { ro, label: "Experts", placeholder: "@name, then Enter", split: /[;,\n]+/,
          tidy: (v) => { const iri = expertIri(v, S.githubWeb); return iri ? expertHandle(iri, S.githubWeb) : ""; },
          invalid: "not a GitHub user or team (@name, @org/team), an e-mail address or a web page." }), "experts")),
    keptSection(form, editor.file.triples || []),
    sourceBox,
    effectsBox(),
    problems,
    ro ? h("p", { class: "muted" }, B ? "You can't change this term here." : ["Viewing only. ", h("a", { href: "#signin" }, "Sign in"), " to make changes."])
      : h("div", { class: "ed-actions" }, ...saveButtons(saveBtn, save),
        h("button", { class: "ed-btn", type: "button", onclick: discard }, form.isNew ? "Cancel" : "Undo changes"),
        form.isNew || !atStage(form.module, "taxonomy") ? null : h("button", { class: "ed-btn", type: "button", onclick: () => quickAdd({ module: form.module, broader: [form.iri] }) }, "+ Narrower term"),
        status,
        form.isNew ? null : moreMenu(termActions(form.iri, (run) => run)))));
  foldSections($(".ed-form"), termSummaries(form, lang, others));
  if (!ro) addFieldMenu($(".ed-form"), form, lang, sourceBox);
  if (essentials()) essentialsForm($(".ed-form"), form, sourceBox);
  addHelp($(".ed-form"));
  trackVisits($(".ed-form"));
  const hint = $(".ed-form [data-field=status] + .ed-hint");
  hint.textContent = statusHelp[form.status] || "";
  updateFormState();
  renderTree();
  if (pendingAction && !form.isNew) { const run = pendingAction; setState({ pendingAction: null }); run(); }
}

/** Essentials: the parts of the form ESSENTIALS_HIDES names are out of the way, unless they hold
 * something for this term, and a line says so, with What's hidden and the way to Full view. */
function essentialsForm(formEl, form, sourceBox) {
  const holds = { "In the ontology": O.classesOfTerm(form.iri).length > 0 };
  const hid = [];
  for (const sec of formEl.querySelectorAll(":scope > .ed-section")) {
    const title = sec.querySelector(":scope > h2, :scope > summary > h2, :scope > summary > strong")?.firstChild?.textContent;
    const hide = ESSENTIALS_HIDES.find(([, , t]) => t && t === title);
    if (hide && !holds[title]) { sec.hidden = true; hid.push(hide[0]); }
  }
  const moduleField = formEl.querySelector('[data-field="module"]');
  if (moduleField && !form.isNew) { moduleField.hidden = true; hid.push("Module"); }
  formEl.insertBefore(h("p", { class: "ed-ess-line muted small" }, `Essentials view: ${hid.join(", ") || "nothing here"} ${hid.length === 1 ? "is" : "are"} out of the way. `,
    h("button", { type: "button", class: "ed-btn link small", onclick: whatsHidden }, "What's hidden"), " · ",
    h("button", { type: "button", class: "ed-btn link small", onclick: () => setView(false) }, "Full view")), sourceBox.nextSibling);
}

/** What + Add field offers: { name, section, field, adds (the button that adds one) }; `whole`: the
 * section is hidden while it is empty, else the field alone. */
const ADD_FIELDS = [
  { name: "Search-only names", section: "Name and definition", field: "searchNames", rule: "searchNames" },
  { name: "Sources", section: "Name and definition", field: "sources", rule: "sources" },
  { name: "Scope", section: "How to use", field: "scope", whole: true }, { name: "Usage rules", section: "How to use", field: "usage", whole: true },
  { name: "Examples", section: "How to use", field: "examples", whole: true },
  { name: "History note", section: "Notes", field: "history", whole: true }, { name: "Note", section: "Notes", field: "notes", whole: true },
  { name: "Note for editors", section: "Notes", field: "editorial", whole: true },
  { name: "Code", section: "Codes", field: "codes", adds: "+ Add code", whole: true },
  { name: "Related terms", section: "Connections", field: "related", rule: "related" },
  { name: "Group", section: "Groups", field: "groups", whole: true },
  { name: "Link to another vocabulary", section: "Links to other vocabularies", field: "links", adds: "+ Add link", whole: true },
  { name: "Experts", section: "Status", field: "experts" },
];

/** The form shows only what the term has: a field or section that is empty, and isn't
 * required, is hidden, and + Add field (with a search) brings back the one you need. */
function addFieldMenu(formEl, form, lang, before) {
  const filled = (key) => Object.values(form[key] || {}).some((x) => (Array.isArray(x) ? x.some((y) => String(y).trim()) : String(x || "").trim()));
  const required = (...keys) => keys.some((k) => V.rules[k] && V.rules[k].min);
  const emptySection = {
    "How to use": !(form.scopeNotes[lang] || "").trim() && !(form.usage[lang] || []).length && !(form.examples[lang] || []).length
      && !required("scopeNotes", "usage", "examples"),
    Notes: !["history", "notes", "editorial"].some(filled) && !form.changeNotes.length,
    Codes: !form.codes.length,
    Groups: !form.groups.length,
    "Links to other vocabularies": !form.links.length,
  };
  const emptyField = {
    searchNames: !(form.searchNames[lang] || []).length, sources: !form.sources.length,
    related: !form.related.length, experts: !(form.experts || []).length,
  };
  const sectionOf = (title) => [...formEl.querySelectorAll(":scope > .ed-section")].find((x) => x.querySelector(":scope > h2, :scope > summary > h2")?.textContent === title);
  // Found now, by their titles (a "How this works" link joins the titles later).
  const sections = new Map(ADD_FIELDS.map((it) => [it.section, sectionOf(it.section)]));
  const fieldEl = (it) => sections.get(it.section)?.querySelector(`[data-field="${it.field}"]`);
  const hidden = new Set(); // the items whose field is out of sight
  for (const it of ADD_FIELDS) {
    const el = it.whole ? (emptySection[it.section] && sections.get(it.section)) : (emptyField[it.field] && !required(it.rule || it.field) && fieldEl(it));
    if (!el) continue;
    el.hidden = true;
    hidden.add(it);
  }
  if (!hidden.size) return;
  const hint = h("span", { class: "muted small" });
  const say = () => { hint.textContent = ` Hidden while empty: ${[...hidden].map((it) => it.name).join(", ")}.`; };
  say();
  const btn = h("button", { type: "button", class: "ed-btn", "aria-expanded": "false", "aria-controls": "ed-add-field-list" }, "+ Add field");
  const search = h("input", { type: "search", class: "ed-input", placeholder: "Find a field…", "aria-label": "Find a field", autocomplete: "off" });
  const list = h("ul", { id: "ed-add-field-list", class: "ed-add-field-list" });
  const panel = h("div", { class: "ed-add-field-panel", hidden: true }, search, list);
  const close = (focus = true) => { panel.hidden = true; btn.setAttribute("aria-expanded", "false"); if (focus) btn.focus(); };
  const pick = (it) => {
    const sec = sections.get(it.section);
    if (it.whole) {
      sec.hidden = false;
      for (const x of [...hidden]) if (x.section === it.section) hidden.delete(x);
    } else {
      fieldEl(it).hidden = false;
      hidden.delete(it);
    }
    if (sec.tagName === "DETAILS") sec.open = true;
    close(false);
    if (!hidden.size) row.remove(); else { draw(); say(); }
    if (it.adds) [...sec.querySelectorAll("button")].find((b) => b.textContent === it.adds)?.click();
    const el = sec.querySelector(`[data-field="${it.field}"]`) || sec;
    el.scrollIntoView({ block: "center" });
    const inputs = el.querySelectorAll("input:not([type=hidden]), textarea, select");
    (inputs[inputs.length - 1] || el.querySelector("button"))?.focus({ preventScroll: true });
  };
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const items = [...hidden].filter((it) => !q || `${it.name} ${it.section}`.toLowerCase().includes(q));
    list.replaceChildren(...(items.length ? items.map((it) => h("li", {}, h("button", { type: "button", class: "ed-btn link", onclick: () => pick(it) }, it.name,
      h("small", { class: "muted" }, ` · ${it.section}`)))) : [h("li", { class: "muted small" }, "No field by that name is hidden.")]));
    return items;
  };
  search.addEventListener("input", draw);
  search.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); const items = draw(); if (items[0]) pick(items[0]); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); list.querySelector("button")?.focus(); }
  });
  list.addEventListener("keydown", (e) => {
    const all = [...list.querySelectorAll("button")], at = all.indexOf(document.activeElement);
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); (e.key === "ArrowDown" ? all[at + 1] : all[at - 1] || search)?.focus(); }
  });
  btn.addEventListener("click", () => {
    const open = panel.hidden;
    panel.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    if (open) { search.value = ""; draw(); search.focus({ preventScroll: true }); panel.scrollIntoView({ block: "nearest" }); }
  });
  const row = h("div", { class: "ed-add-field" }, btn, hint, panel);
  before.before(row);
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
  page.innerHTML = pageHtml(d, { ...pageCtx(), history: null, file: d.path, source: "" });
  page.querySelectorAll("details.expert, .feedback, .fb-panel").forEach((x) => x.remove());
  const back = () => { renderInspector(iri, path); $(".ed-form a[href]")?.focus?.(); };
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

/** The actions on a term besides Save and Edit, for its More actions menu: wrap(run) turns an action that
 * needs the open form into one that works from where the menu is (Read mode opens the form first). */
export function termActions(v, wrap) {
  const t = V.terms.get(v);
  const live = t && !["deprecated", "withdrawn"].includes(t.status);
  // In Essentials the structural ones stay in the menu and say where they are (fullOnly).
  const ess = essentials();
  const full = (label, what, run) => (ess ? { label: `${label} · Full view`, run: fullOnly(what) } : { label, run });
  return [
    canWrite ? full("Merge into another term…", "Merging two terms", wrap(askMerge)) : null,
    canWrite && S.modules.length > 1 && V.childrenOf(v).some((k) => V.terms.get(k).module === t.module)
      ? full("Move with its narrower terms…", "Moving a branch", wrap(askMoveBranch)) : null,
    canWrite && live ? { label: "Deprecate…", run: wrap(askDeprecate) } : null,
    canWrite && live ? full("Change identifier…", "Changing the identifier", wrap(askRename)) : null,
    { label: "Copy link", run: copyLink },
    canWrite ? { ...full("Delete term…", "Deleting a term", wrap(askDelete)), danger: !ess } : null,
  ];
}

/** On a term's form: its narrower terms (they say what their broader one is, so they're changed on their own forms). */
function narrowerList(form) {
  const kids = V.childrenOf(form.iri);
  return h("div", { class: "ed-field" }, h("span", {}, "Narrower terms"),
    kids.length ? h("ul", { class: "ed-classes" }, kids.slice(0, 50).map((k) => h("li", {}, h("a", { href: `#${pageHash(k)}` }, V.label(k)))),
      kids.length > 50 ? h("li", { class: "muted small" }, `and ${kids.length - 50} more`) : null)
      : h("span", { class: "muted small" }, "None yet."));
}

/** What a term form's folded sections hold, in a few words (foldSections). */
function termSummaries(form, lang, others) {
  const has = (x) => (x || "").trim() !== "";
  return {
    "How to use": () => {
      const parts = [has(form.scopeNotes[lang]) ? "scope" : "", (form.usage[lang] || []).length ? plural(form.usage[lang].length, "rule") : "",
        (form.examples[lang] || []).length ? plural(form.examples[lang].length, "example") : ""].filter(Boolean);
      return parts.length ? parts.join(" · ") : "empty · add its scope or usage rules";
    },
    Notes: () => {
      const n = (key) => Object.values(form[key] || {}).flat().filter((x) => x.trim()).length;
      const parts = [n("history") ? `history ${n("history")}` : "", n("notes") ? plural(n("notes"), "note") : "",
        n("editorial") ? `${n("editorial")} for editors` : ""].filter(Boolean);
      return parts.length ? parts.join(" · ") : "none";
    },
    Codes: () => (form.codes.length ? plural(form.codes.length, "code") : "none"),
    Groups: () => (form.groups.length ? form.groups.map((g) => V.groupName(g)).join(", ") : "none"),
    "In the ontology": () => { const c = O.classesOfTerm(form.iri); return c.length ? `modelled by ${c.map((k) => O.name(k)).join(", ")}` : "no class yet"; },
    "Used by": () => "where it is used: check before changing what it means",
    "Other languages": () => others.map((l) => (has(form.labels[l]) ? l : `${l} missing`)).join(" · "),
    "Links to other vocabularies": () => (form.links.length ? plural(form.links.length, "link") : "none"),
    "Other facts": () => plural(form.kept.length, "statement"),
  };
}

/** On a term's form: the classes that model it, and a button to add one. */
function ontologySection(form, ro) {
  const classes = O.classesOfTerm(form.iri);
  return h("section", { class: "ed-section" }, h("h2", {}, "In the ontology"),
    h("p", { class: "ed-hint" }, classes.length ? "Classes that put this term into data:" : "No class models this term yet. Make it a class when data needs to describe such things: their properties and rules."),
    classes.length ? h("ul", { class: "ed-classes" }, classes.map((c) => h("li", {}, h("a", { href: itemHref(c) }, O.name(c)), h("span", { class: "muted small" }, ` · ${moduleTitle(O.items.get(c).module)}`)))) : null,
    ro ? null : h("button", { class: "ed-btn", type: "button", onclick: () => go(`newclass=${form.module}&term=${encodeURIComponent(editor.id)}`) }, "+ Model as a class"));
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

/** A field counts as visited once focus leaves it: its errors show from then on (updateFormState). */
export function trackVisits(formEl) {
  editor.touched = new Set();
  formEl.addEventListener("focusout", (e) => {
    const f = e.target.closest?.("[data-field]")?.dataset.field;
    if (!editor || !editor.touched) return; // the form was left while a field had focus
    if (f && !editor.touched.has(f)) { editor.touched.add(f); updateFormState(); }
  });
}

export function updateFormState() {
  if (!editor || !editor.saveBtn || editor.inline) return;
  drawStatusMark(editor.form);
  if (editor.changesLine && showingChanges()) markChanges();
  const problems = (editor.onto ? ontoProblems() : V.check(savedForm(), editor.id)).filter((p) => editor.dirty || p.level === "error" || !editor.form.isNew);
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
    const msg = h("p", { class: `ed-field-msg ${p.level}`, id: `ed-msg-${n}` }, p.message,
      p.fix && !editor.readOnly ? [" ", h("button", { type: "button", class: "ed-btn small", onclick: () => applyFix(p.fix) }, p.fix.label)] : null);
    if (el.tagName === "LABEL") el.after(msg); else el.append(msg);
    const control = el.querySelector("input, textarea, select");
    if (control) { control.setAttribute("aria-describedby", msg.id); control.dataset.described = "1"; }
    if (p.level === "error") control?.setAttribute("aria-invalid", "true");
    atField.push({ p, el });
  });
  const fieldName = (el) => (el.querySelector(":scope > span")?.textContent || "").trim() || "a field";
  const jump = (el) => h("a", { href: "#", onclick: (e) => {
    e.preventDefault();
    const box = el.closest("details"); if (box) box.open = true;
    el.scrollIntoView({ block: "center" });
    el.querySelector("input, textarea, select")?.focus({ preventScroll: true });
  } }, fieldName(el));
  const worst = (list) => (list.some((p) => p.level === "error") ? "error" : list.some((p) => p.level === "warning") ? "warning" : "info");
  editor.problemsEl.replaceChildren(...elsewhere.map((p) => h("li", { class: p.level }, p.message)),
    atField.length ? h("li", { class: worst(atField.map((x) => x.p)) },
      `${plural(atField.length, "note")} at ${atField.length === 1 ? "its field" : "their fields"}: `, ...atField.map(({ el }, i) => [i ? " · " : "", jump(el)])) : "");
  // After Save was tried with errors: a summary at the top, with a link to each, which takes focus.
  const errors = [...atField.filter((x) => x.p.level === "error"), ...elsewhere.filter((p) => p.level === "error").map((p) => ({ p, el: null }))];
  if (editor.attempted && errors.length) { // updated in place, so that it keeps focus
    const box = editor.errorSummaryEl?.isConnected ? editor.errorSummaryEl : h("div", { class: "ed-error-summary", role: "alert", tabindex: "-1" });
    box.replaceChildren(h("h2", {}, `${plural(errors.length, "problem")} to fix before saving`),
      h("ul", {}, errors.map(({ p, el }) => h("li", {}, el ? [jump(el), `: ${p.message}`] : p.message))));
    if (!box.isConnected) ($(".ed-form > .ed-index-mini") || $(".ed-form > .ed-sub"))?.after(box);
    editor.errorSummaryEl = box;
  } else {
    editor.errorSummaryEl?.remove();
    editor.errorSummaryEl = null;
  }
  for (const box of document.querySelectorAll(".ed-form > details.ed-fold")) box.refresh();
  for (const p of shown) { // a folded section with a problem opens by itself
    const box = document.querySelector(`.ed-form [data-field="${p.field}"]`)?.closest("details.ed-fold");
    if (box) box.open = true;
  }
  // Save is never turned off (it would not say why): with nothing changed, it says so beside it (nothingToSave).
  if (editor.dirty && editor.addedEl) { editor.addedEl.remove(); editor.addedEl = null; }
  saveStatus(editor.dirty ? "Unsaved changes" : savedNote(editor.form && editor.form.iri));
  if (editor.sourceBox.open) {
    try {
      editor.source.textContent = formTurtle();
    } catch (e) {
      editor.source.textContent = e.message;
    }
  }
  drawEffects();
  scheduleLive();
}

/** The Consequence panel: what saving the change does, beyond the statements it changes. On a class or
 * individual form, what follows from it (consequences.js), each line with the steps of why; on every form,
 * what it does to the data that uses it (datause.js). */
export function effectsBox() {
  const logical = editor.onto && (editor.form.kind === "class" || editor.form.kind === "individual");
  if (!logical && (editor.form.isNew || !usesOf(dataUse, editor.form.iri).length)) return null;
  editor.effectsEl = h("section", { class: "ed-effects", hidden: true, "aria-live": "polite", "aria-label": "What this change does" });
  editor.effectsKey = null;
  return editor.effectsEl;
}

function drawEffects() {
  const box = editor && editor.effectsEl;
  if (!box) return;
  const { form } = editor;
  const file = form.isNew ? null : editor.file;
  const logical = editor.onto && (form.kind === "class" || form.kind === "individual");
  const used = !form.isNew && usesOf(dataUse, form.iri).length > 0;
  const change = !editor.dirty || (!logical && !used) ? null : editor.onto ? O.afterSave(form, editor.id, file)
    : { self: form.iri, after: O.g.with(file.triples, V.applyForm(file.triples, savedForm())), key: "", same: true };
  const names = [...Object.values(form.labels), ...Object.values(form.otherNames || {}).flat()].filter(Boolean);
  const logicalKey = logical && change && !change.same ? `${change.key}\n${testCards.length ? JSON.stringify(names) : ""}` : "";
  const dataKey = used && change ? sameJson(form) : "";
  const key = logicalKey || dataKey ? `${V.version}\n${logicalKey}\n${dataKey}` : "";
  if (key === editor.effectsKey) return;
  editor.effectsKey = key;
  if (!key) { box.hidden = true; box.replaceChildren(); return; }
  const own = form.labels[S.defaultLanguage] || editor.id;
  const name = (v) => (v === change.self ? own : V.terms.has(v) ? V.label(v) : O.name(v));
  const found = [...(dataKey ? dataEffects(O.g, change.after, change.self, dataUse, { name, lang: S.defaultLanguage }) : []),
    ...(logicalKey ? consequences(O.g, change.after, { self: change.self, kind: form.kind, names, name, tests: testCards }) : [])];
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
  editor.dirty = false;
  if (editor.form.isNew) go(editor.onto ? `onto=${editor.form.module}` : `module=${editor.form.module}`);
  else if (editor.onto) openItem(editor.form.iri);
  else openTerm(editor.form.iri);
}

export async function save() {
  if (!editor || editor.readOnly || editor.saving) return;
  if (!editor.dirty && !editor.form.isNew) return nothingToSave();
  editor.attempted = true;
  const form = savedForm();
  const problems = V.check(form, editor.id);
  if (problems.some((p) => p.level === "error")) {
    editor.dirty = true;
    updateFormState();
    (editor.errorSummaryEl || editor.problemsEl).scrollIntoView({ block: "center" });
    editor.errorSummaryEl?.focus({ preventScroll: true });
    return;
  }
  const isNew = !!form.isNew;
  const id = editor.id;
  const iriValue = isNew ? S.baseIri + id : form.iri;
  const path = isNew ? V.pathFor(form.module, id) : editor.file.path;
  const target = { ...form, iri: iriValue };
  const changes = isNew
    ? [{ path, text: V.write(V.applyForm([], target), {}), sha: null }]
    : V.fileChanges(V.terms.get(form.iri), editor.file, target);
  const systems = V.systemChanges(target); // a new code system, declared in the module's _scheme.ttl
  if (systems) changes.push({ ...systems, sha: V.files.has(systems.path) ? await blobSha(V.files.get(systems.path).text) : null });
  // Its groups: each group's own file (groups.js), as Move changes two files.
  for (const c of V.membershipChanges(iriValue, form.groups || [], isNew ? [] : editor.original.groups || [])) {
    changes.push({ ...c, sha: await blobSha(V.files.get(c.path).text) });
  }
  const name = form.labels[S.defaultLanguage] || id;
  if (changes.length === 1 && changes[0].text === editor.file.text) {
    editor.dirty = false;
    updateFormState();
    return nothingToSave();
  }
  const moved = !isNew && form.module !== form.home;
  const moduleTitle = (S.modules.find((m) => m.id === form.module) || {}).title || form.module;
  const what = Vocabulary.describe({ ...editor.original, module: form.module }, form);
  const message = isNew ? `Add term "${name}"`
    : moved ? `Move "${name}" to ${moduleTitle}${what ? ` and change ${what}` : ""}`
    : `Change ${what || "details"} of "${name}"`;
  editor.saving = true;
  editor.saveBtn.disabled = true;
  saveStatus("Saving…");
  try {
    if (isNew && B.kind === "local" && await B.read(path)) throw new ConflictError(`A file ${path} already exists.`);
    // A new term's identifier may have been chosen after a draft was used: the drafts are about the saved IRI.
    const ai = (editor.aiUsed || []).map((u) => ({ ...u, entity: iriValue }));
    await B.commit(changes, message, ai, editor.aiDiscarded || []);
    editor.aiUsed = [];
    editor.aiDiscarded = [];
    for (const c of changes) V.setFile(c.path, c.text);
    editor.dirty = false;
    editor.saving = false;
    await refreshChanges();
    savedAt.set(iriValue, new Date());
    toast(isNew ? `Added "${name}".` : moved ? `Moved "${name}" to ${moduleTitle}.` : `Saved "${name}".`);
    notice("");
    reportChecks(changes.map((c) => c.path));
    if (isNew || moved) go(`term=${encodeURIComponent(id)}`);
    else await openTerm(iriValue);
  } catch (e) {
    editor.saving = false;
    if (e instanceof ConflictError) {
      notice(e.message, true);
      if (!isNew) { editor.dirty = false; await openTerm(form.iri); }
      else updateFormState();
      return;
    }
    saveStatus("");
    editor.saveBtn.disabled = false;
    failed("Could not save", e);
  }
}

// -- deleting a term ---------------------------------------------------------------------------------


export async function askDelete() {
  if (!editor || editor.form.isNew) return;
  if (editor.dirty) return saveFirst();
  const t = V.terms.get(editor.form.iri);
  const name = V.label(t.iri);
  const dlg = $("#ed-dialog");
  const close = (text) => h("button", { class: "ed-btn", type: "button", onclick: () => dlg.close() }, text);
  let verdict, original;
  try {
    // The official version: what the editor started from, and the file as the backend has it officially.
    original = await B.original(t.path);
    verdict = dataVerdict(t.iri, name) || V.deletable(t, [...snapshotFiles.values(), ...(original ? [original.text] : [])]);
  } catch (e) {
    return failed("Could not check the term", e);
  }
  if (!verdict.ok) {
    dlg.replaceChildren(h("h2", {}, `"${name}" can't be deleted`), h("p", {}, verdict.reason),
      h("p", { class: "small muted" }, "Only terms that were never approved, and that no other term and no data refers to, can be deleted."),
      h("div", { class: "ed-actions" }, close("Close")));
  } else {
    const del = h("button", { class: "ed-btn primary danger", type: "button", onclick: async () => {
      del.disabled = true;
      try {
        const changes = V.deletion(t, editor.file);
        await B.commit(changes, `Delete term "${name}"`);
        for (const c of changes) V.setFile(c.path, c.text);
        dlg.close();
        setState({ editor: null });
        await refreshChanges();
        toast(`Deleted "${name}".`);
        go(`module=${t.module}`);
      } catch (e) {
        dlg.close();
        failed("Could not delete", e);
        if (e instanceof ConflictError) openTerm(t.iri);
      }
    } }, "Delete");
    dlg.replaceChildren(h("h2", {}, `Delete "${name}"?`),
      h("p", {}, !original ? "It is new in your changes, so this removes it completely."
        : B.kind === "github" ? "The term is removed in your changes. Until they are accepted, Undo in Your changes brings it back."
        : "The term's file is removed from your project folder. Until you commit, Undo in Your changes brings it back."),
      h("div", { class: "ed-actions" }, del, close("Cancel")));
  }
  if (!dlg.open) dlg.showModal();
}
