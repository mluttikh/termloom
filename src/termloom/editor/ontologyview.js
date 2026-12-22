// The ontology's screens: a module's classes and properties, their connections and map, and the form of a class,
// property or individual.

import { ConflictError } from "./backends.js";
import { askRename } from "./bulkview.js";
import { facetDatatype } from "./expressions.js";
import { checksSection, expressionBox, facetRows, inheritedRules, newRule } from "./expressionview.js";
import { readView } from "./facets.js";
import { saveViewDialog } from "./facetsview.js";
import { renderInspector, statusMark } from "./inspectorview.js";
import { kindOf } from "./lens.js";
import { lensView } from "./lensview.js";
import { mapTree } from "./map.js";
import { mapView } from "./mapview.js";
import { slugify } from "./model.js";
import { CHARACTERISTICS, KIND_NAMES, classId, classIndex, propertyId } from "./ontology.js";
import { remember } from "./pageview.js";
import { slowWay } from "./paletteview.js";
import { E } from "./shared.js";
import { discard, effectsBox, markDirty, sameJson, trackVisits, updateFormState } from "./termview.js";
import { NS } from "./turtle.js";
import { $, clone, failed, h, notice, plainError, toast } from "./ui.js";
import { SOURCES, chips, picker } from "./widgets.js";

/** What a class's, property's or individual's folded sections hold (foldSections). */
function itemSummaries(form, others) {
  const has = (x) => (x || "").trim() !== "";
  return {
    "Other languages": () => others.map((l) => (has(form.labels[l]) ? l || "no language" : `${l || "no language"} missing`)).join(" · "),
    "Other facts": () => E.plural(form.kept.length, "statement"),
    Individuals: () => "its members",
  };
}

// -- the ontology: classes and properties --------------------------------------------------------------

export const HOW = { some: "at least one", only: "only", exactly: "exactly", min: "at least", max: "at most" };
const KIND_HINT = { object: "Links one thing to another, such as a shipment to its carrier.", datatype: "Holds a value, such as a weight, a date or a code." };
export const FIELD_WORDS = { labels: "name", otherNames: "other names", definitions: "definition", comments: "comment", superclasses: "broader classes",
  equivalent: "equivalent classes", defined: "full definition", disjoint: "classes it never overlaps with", rules: "rules", status: "status", replacedBy: "replacement",
  term: "term", domain: "used for", range: "value", superproperties: "broader properties", inverse: "other direction",
  characteristics: "characteristics", sameProperties: "same properties", disjointProperties: "properties never together", chains: "chains",
  keys: "keys", divisions: "kinds it is divided into", sameAs: "same as", differentFrom: "different from",
  kind: "kind", kept: "other statements", types: "classes", values: "values", checks: "checks on data" };

export function renderOntoWelcome(moduleId) {
  E.renderTree();
  const n = E.O.classes(moduleId).length, p = E.O.properties(moduleId).length, ni = E.O.individuals(moduleId).length;
  $("#ed-content").replaceChildren(h("div", { class: "ed-welcome" },
    h("h1", {}, `Ontology of ${E.moduleTitle(moduleId)}`),
    h("p", { class: "ed-sub" }, n || p ? `${n} classes, ${p} properties${ni ? ` and ${ni} individuals` : ""}. Pick one on the left, or add a new one.`
      : "No classes or properties yet. A class describes a kind of thing that data can be about; a property, what that data says about it."),
    h("p", {}, "The terms say what words mean. The ontology says how the data is shaped: which kinds of things there are (classes), how they link and which values they have (properties), and the rules they follow, such as \"every shipment has exactly one shipper\". A class usually models a term: open the term and choose ", h("em", {}, "Model as a class"), "."),
    h("div", { class: "ed-actions" },
      E.canWrite ? h("a", { class: "ed-btn primary", href: `#newclass=${encodeURIComponent(moduleId)}` }, "+ New class") : null,
      E.canWrite ? h("a", { class: "ed-btn", href: `#newproperty=${encodeURIComponent(moduleId)}` }, "+ New property") : null,
      E.canWrite && n ? h("a", { class: "ed-btn", href: `#newindividual=${encodeURIComponent(moduleId)}` }, "+ New individual") : null,
      n ? h("a", { class: "ed-btn", href: `#map=${encodeURIComponent(moduleId)}&classes` }, "See them on the map") : null)));
}

/** A saved view of a Connections picture: its title, what it is for, and the picture as it was saved. */
export function renderConnectionsView(path, v) {
  E.renderTree();
  E.editor = null;
  const focus = v.connections.focus;
  const known = kindOf(E.V, E.O, focus);
  const lens = known && lensView(E.V, E.O, focus, { href: E.pageCtx().href, go: (k) => E.go(E.pageHash(k)), diff: E.changed.size ? E.changesNow : null,
    initial: v.connections, stateKey: path, title: v.title, ...E.pictureSaving(path) });
  $("#ed-content").replaceChildren(...[
    h("p", { class: "small muted" }, "Saved view · ", h("code", {}, path)),
    h("h1", {}, v.title),
    v.description ? h("p", { class: "ed-sub" }, v.description) : null,
    lens || h("p", { class: "ed-error" }, known ? "There is nothing connected to show." : `The picture is about ${focus}, which is no longer in the project. Delete the view, or save a new one.`),
    known ? h("p", { class: "small" }, h("a", { href: `#${E.pageHash(focus)}` }, `Go to the page of ${E.V.terms.has(focus) ? E.V.label(focus) : E.O.name(focus)}`)) : null].filter(Boolean));
}

export async function renderMap(moduleId, what, { at = "", colour = "", view: path = null } = {}) {
  E.renderTree();
  E.editor = null;
  // With changes not yet official, the map opens on what they do (compared with the official version).
  let compared = null;
  if (E.changed.size) {
    const hash = location.hash;
    $("#ed-content").replaceChildren(h("h1", {}, "Map"), h("p", { class: "muted" }, "Comparing with the official version…"));
    compared = await E.changesNow().catch(() => null);
    if (location.hash !== hash) return; // gone elsewhere meanwhile
  }
  const tree = mapTree(E.V, E.O, { what, ...(compared ? { changes: compared.changes, removed: E.removedOf(compared) } : {}) });
  const start = Math.max(0, at ? tree.keys.indexOf(at) : tree.keys.findIndex((k, i) => tree.kind[i] === "m" && k === moduleId));
  const saved = path && E.views.has(path) ? readView(E.views.get(path)) : null;
  // Save as a view: where it is zoomed in, and the colours.
  const saveBtn = E.canWrite && E.B ? h("button", { class: "ed-btn", type: "button", onclick: () => {
    const st = view.mapState();
    const key = st.zoomed > 0 ? tree.keys[st.zoomed] : "";
    saveViewDialog({ map: { of: what, at: key, colour: st.mode } }, { path, title: saved?.title || `The ${what}${key ? ` under ${tree.names[st.zoomed]}` : ""}`, what: "this map, as it is now" });
  } }, path ? "Update this view…" : "Save as a view…") : null;
  const hashOf = (i) => E.pageHash(tree.keys[i]);
  const view = mapView(tree, {
    start, noun: what, colour, tools: saveBtn ? [saveBtn] : [],
    href: (i) => (hashOf(i) ? `#${hashOf(i)}` : null),
    open: (i) => hashOf(i) && E.go(hashOf(i)),
    detail: (i) => lensView(E.V, E.O, tree.keys[i], { href: E.pageCtx().href, go: (k) => E.go(E.pageHash(k)), diff: compared ? E.changesNow : null, ...E.pictureSaving() }),
  });
  const other = what === "terms" ? "classes" : "terms";
  const hasClasses = E.O.classes().length > 0;
  $("#ed-content").replaceChildren(...[
    saved ? h("p", { class: "small muted" }, "Saved view · ", h("code", {}, path)) : null,
    !saved && E.moduleOf(moduleId).id ? E.moduleHead(moduleId, "map") : h("h1", {}, saved ? saved.title : "Map"),
    saved?.description ? h("p", { class: "ed-sub" }, saved.description) : null,
    h("p", { class: "ed-sub" }, `Every ${what === "terms" ? "term" : "class"} of the project: the modules on the left, then their top ones, and so on to the right; the taller a branch, the more is below it. Click one to zoom in, the one on the left to go back; select one to see its connections below. `,
      hasClasses ? h("a", { href: `#map=${encodeURIComponent(moduleId)}${other === "classes" ? "&classes" : ""}` }, `Show the ${other}`) : null),
    view].filter(Boolean));
}

export async function openItem(v) {
  remember(v);
  const item = E.O.items.get(v);
  E.renderTree();
  $("#ed-content").replaceChildren(h("p", { class: "muted" }, `Loading ${E.O.name(v)}…`));
  let file;
  try {
    const live = E.B ? await E.B.read(item.path) : null;
    const text = live ? live.text : E.V.files.get(item.path).text;
    if (live && live.text !== E.V.files.get(item.path)?.text) { E.V.setFile(item.path, live.text); E.renderTree(); }
    const parsed = E.V.files.get(item.path);
    file = { path: item.path, sha: live ? live.sha : null, text, prefixes: parsed.prefixes, triples: parsed.triples, error: parsed.error };
  } catch (e) {
    return E.renderMessage(`Could not load the ${E.what(item.kind)}`, plainError(e));
  }
  const form = E.O.toForm(v, file.triples, item.module);
  let shapeSha = null;
  if (form.kind === "class") {
    try {
      const found = E.SHP.find(v);
      if (found && E.B) { // its checks as they are now, so a change made elsewhere isn't overwritten
        const live = await E.B.read(found.path);
        if (live && live.text !== E.V.files.get(found.path).text) E.V.setFile(found.path, live.text);
        shapeSha = live ? live.sha : null;
      }
    } catch (e) {
      return E.renderMessage("Could not load the class's checks", plainError(e));
    }
    form.checks = E.SHP.toForm(v, item.id);
  }
  const editable = ["class", "object", "datatype", "individual"].includes(form.kind);
  E.editor = { onto: true, form, original: clone(form), file, id: item.id, dirty: false, shapeSha, readOnly: !E.canWrite || !!file.error || !editable };
  renderItemForm();
  if (file.error) notice(`This file can't be changed here: ${file.error}`, true);
  else if (!editable) notice(`${KIND_NAMES[form.kind]} properties can't be changed in the editor; change the file instead.`);
}

export function openNewItem(moduleId, kind, opts) {
  const form = E.O.newForm(moduleId, kind, opts);
  if (kind === "class") form.checks = { path: "", node: null, rows: [], isNew: true };
  const name = form.labels[E.S.defaultLanguage] || "";
  E.editor = { onto: true, form, original: null, file: { path: "", sha: null, text: "", prefixes: {}, triples: [] },
    id: name ? (kind === "class" ? classId(name) : kind === "individual" ? slugify(name) : propertyId(name)) : "", idTouched: false, dirty: !!name, readOnly: !E.canWrite };
  renderItemForm();
}

export function renderItemForm() {
  if (E.editor) E.editor.howMany = null; // made again by howManyField for a relationship
  const { form } = E.editor;
  renderInspector(form.isNew ? null : form.iri, E.editor.file.path);
  const lang = E.S.defaultLanguage;
  const ro = E.editor.readOnly;
  const isClass = form.kind === "class";
  const isIndividual = form.kind === "individual";
  const name = form.labels[lang] || "";
  // Other languages, and texts without a language tag (common in files written elsewhere).
  const untagged = ["labels", "definitions", "comments"].some((k) => form[k][""]) || (form.otherNames[""] || []).length;
  const others = [...E.S.languages.filter((l) => l !== lang), ...(untagged ? [""] : [])];
  const toId = isClass ? classId : isIndividual ? slugify : propertyId;

  const text = (fieldName, l, opts = {}) => {
    const props = { class: "ed-input", value: form[fieldName][l] || "", disabled: ro, name: `${fieldName}-${l}`,
      oninput: (e) => {
        form[fieldName][l] = e.target.value;
        if (fieldName === "labels" && l === lang && form.isNew && !E.editor.idTouched) { E.editor.id = toId(e.target.value); idInput.value = E.editor.id; }
        markDirty();
      } };
    return opts.long ? h("textarea", { ...props, rows: opts.rows || 3 }, form[fieldName][l] || "") : h("input", props);
  };
  const field = (label, hint, control, key) => h("label", { class: "ed-field", dataset: key ? { field: key } : {} }, h("span", {}, label), hint ? h("span", { class: "ed-hint" }, hint) : null, control);
  const idInput = h("input", { class: "ed-input", value: E.editor.id, disabled: ro || !form.isNew, name: "id",
    oninput: (e) => { E.editor.id = e.target.value.trim(); E.editor.idTouched = true; markDirty(); } });

  const source = h("pre", { class: "ed-source" });
  const sourceBox = h("details", { class: "ed-section", ontoggle: updateFormState },
    h("summary", {}, h("strong", {}, "Technical details")),
    h("div", { class: "ed-grid2", style: "margin-top:12px" },
      field("Identifier", form.isNew ? `Part of the ${E.what(form.kind)}'s web address; can't be changed later.` : `Part of the ${E.what(form.kind)}'s web address.`, idInput, "id"),
      field("File", "", h("input", { class: "ed-input", value: E.editor.file.path || "(new file)", disabled: true }))),
    h("span", { class: "ed-hint", style: "margin-top:10px" }, "The file as it will be saved (Turtle):"), source);
  E.editor.source = source;
  E.editor.sourceBox = sourceBox;
  const problems = h("ul", { class: "ed-problems", "aria-live": "polite" });
  E.editor.problemsEl = problems;
  const saveBtn = h("button", { class: "ed-btn primary", type: "button", onclick: (e) => { slowWay(e, "save"); E.saveThen(saveItem); } }, form.isNew ? `Add ${E.what(form.kind)}` : "Save");
  const status = h("span", { class: "ed-status", role: "status" }, E.savedNote(form.iri));
  E.editor.saveBtn = saveBtn;
  E.editor.saveLabel = saveBtn.textContent;
  E.editor.statusEl = status;
  $("#ed-sb-save").textContent = status.textContent;

  const statusHelp = { draft: "Still being worked on.", approved: "Agreed and ready to use.", deprecated: "No longer to be used.", withdrawn: "Taken back; it was never right." };
  const hint = h("p", { class: "ed-hint" }, statusHelp[form.status] || "");
  const replaced = h("div", { hidden: form.status !== "deprecated" },
    field("Replaced by", `The ${E.what(form.kind)} to use instead.`, picker(form, "replacedBy", { single: true, ro, source: isClass ? SOURCES.class : isIndividual ? SOURCES.individual : SOURCES.property }), "replacedBy"));
  const moduleField = E.S.modules.length > 1 ? field("Module", form.isNew ? "" : "Moving keeps the identifier, so data that uses it stays valid.",
    h("select", { disabled: ro, name: "module", onchange: (e) => { form.module = e.target.value; markDirty(); } },
      E.S.modules.map((m) => h("option", { value: m.id, selected: m.id === form.module }, m.title))), "module") : null;

  const sections = [];
  sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Name and definition"),
    isClass || isIndividual ? null : field("Kind", "", h("select", { disabled: ro || !form.isNew, name: "kind", onchange: (e) => { form.kind = e.target.value; form.typeIri = NS.owl + (form.kind === "object" ? "ObjectProperty" : "DatatypeProperty"); form.range = ""; markDirty(); renderItemForm(); } },
      ["object", "datatype"].map((k) => h("option", { value: k, selected: k === form.kind }, `${KIND_NAMES[k]}: ${KIND_HINT[k].split(",")[0].toLowerCase()}`))), "kind"),
    field("Name", isClass ? "A kind of thing, in the singular: Shipment, Pallet." : isIndividual ? "The name of this one thing: Speedy Freight, Road transport." : "What it says about a thing: has carrier, gross weight.", text("labels", lang), "label"),
    field(isIndividual ? "Description" : "Definition", isClass ? "What every member of this class is." : isIndividual ? "What it is, if the name doesn't say." : "What the property means.", text("definitions", lang, { long: true }), "definition"),
    isClass && !ro ? E.assistBox() : null,
    field("Other names", "Other names people use for it. Press Enter after each.", chips(form, lang, ro, "otherNames"), "otherNames"),
    field("Comment", "Notes for people who use it in data: how, and when not.", text("comments", lang, { long: true, rows: 2 }), "comments"),
    isClass ? field("Models the term", "The term in the vocabulary that this class puts into data. Its name and definition are a good start.", picker(form, "term", { single: true, ro, source: SOURCES.term }), "term") : null));

  if (isIndividual) {
    sections.push(...individualSections(form, ro, moduleField, field));
  } else if (isClass) {
    const rulesBox = h("div", { class: "ed-rules", dataset: { field: "rules" } });
    const drawRules = () => rulesBox.replaceChildren(...form.rules.map((r, k) => expressionBox(form.rules, k, { ro, field: `rule-${k}`,
      remove: () => { form.rules.splice(k, 1); drawRules(); markDirty(); } })));
    drawRules();
    const definedBox = h("div", { class: "ed-rules", dataset: { field: "defined" } });
    const drawDefined = () => definedBox.replaceChildren(...form.defined.map((d, k) => expressionBox(form.defined, k, { ro, field: `defined-${k}`, what: "definition",
      remove: () => { form.defined.splice(k, 1); drawDefined(); markDirty(); } })));
    drawDefined();
    const inherited = inheritedRules(form.iri);
    sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Place among the classes"),
      moduleField,
      field("Is a kind of", "Broader classes: every member of this class is also a member of these.", picker(form, "superclasses", { ro, source: SOURCES.class }), "superclasses"),
      field("Exactly the same as", "Classes with exactly the same members, for example the same class in another ontology.", picker(form, "equivalent", { ro, source: SOURCES.class }), "equivalent"),
      field("Never overlaps with", "Classes that can't share a member with this one: nothing is both.", picker(form, "disjoint", { ro, source: SOURCES.class }), "disjoint"),
      disjointGroups(form.iri),
      divisionsField(form, name)));
    sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Full definition (equivalent class)"),
      h("p", { class: "ed-hint" }, `What makes something ${name ? `a ${name}` : "a member"}, and nothing else: for example, "Vehicle and has driver: at least one Person". `
        + "A reasoner then counts everything that fits as a member, even if nobody said so."),
      definedBox,
      ro ? null : h("button", { class: "ed-btn", type: "button", onclick: () => { form.defined.push({ t: "and", items: [form.superclasses[0] || "", newRule()] }); drawDefined(); markDirty(); } }, "+ Add a full definition")));
    sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Rules"),
      h("p", { class: "ed-hint" }, `What is true of every ${name || "member"}: for example, "has shipper: exactly 1 Shipper".`),
      rulesBox,
      ro ? null : h("button", { class: "ed-btn", type: "button", onclick: () => { form.rules.push(newRule()); drawRules(); markDirty(); } }, "+ Add rule"),
      inherited.length ? h("div", { class: "ed-inherited" }, h("h3", {}, "From broader classes"),
        h("ul", {}, inherited.map(([owner, words]) => h("li", {}, words, h("span", { class: "muted small" }, " · from ", h("a", { href: E.itemHref(owner) }, E.O.name(owner))))))) : null));
    sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Keys"), keysField(form, name)));
    if (form.checks) sections.push(checksSection(form, ro, name));
    const members = form.iri ? E.O.membersOf(form.iri) : [];
    if (members.length || (!form.isNew && E.canWrite)) {
      sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Individuals"),
        h("p", { class: "ed-hint" }, `Named members of this class${name ? ` (particular ${name}s)` : ""}, such as the values a code list allows.`),
        members.length ? h("ul", { class: "ed-members" }, members.map((v) => h("li", {}, h("a", { href: E.itemHref(v) }, E.O.name(v))))) : h("p", { class: "muted small" }, "None yet."),
        !form.isNew && E.canWrite ? h("a", { class: "ed-btn", href: `#newindividual=${encodeURIComponent(form.module)}&type=${encodeURIComponent(E.editor.id)}` }, "+ Individual") : null));
    }
  } else {
    const limitsBox = h("div", { class: "ed-range-limits" });
    const drawLimits = () => {
      const show = form.kind === "datatype" && form.range;
      limitsBox.replaceChildren(...(show ? [h("span", { class: "ed-hint" }, "Limits: which values fit, such as at least 0, or at most 8 characters."),
        facetRows(() => form.range, form.rangeLimits, ro, markDirty, () => { drawLimits(); markDirty(); })] : []));
    };
    drawLimits();
    const rangeControl = form.kind === "datatype"
      ? h("select", { disabled: ro, name: "range", onchange: (e) => {
        form.range = e.target.value;
        form.rangeLimits.forEach((f) => { f.v = { ...f.v, dt: facetDatatype(form.range, f.f) }; });
        drawLimits();
        markDirty();
      } },
        h("option", { value: "", selected: !form.range }, "Any value"),
        E.S.datatypeChoices.map(([v, n]) => h("option", { value: v, selected: v === form.range }, n)),
        form.range && !E.S.datatypeChoices.some(([v]) => v === form.range) ? h("option", { value: form.range, selected: true }, E.O.name(form.range)) : null)
      : picker(form, "range", { single: true, ro, source: SOURCES.class });
    sections.push(h("section", { class: "ed-section" }, h("h2", {}, "How it is used"),
      moduleField,
      field("Used for", "The classes this property describes. Anything that has it is then a member of these.", picker(form, "domain", { ro, source: SOURCES.class }), "domain"),
      field(form.kind === "datatype" ? "Kind of value" : "Links to", form.kind === "datatype" ? "" : "The class of the things it links to.", rangeControl, "range"),
      form.kind === "datatype" ? limitsBox : null,
      form.kind === "object" ? E.howManyField(form, ro) : null,
      h("fieldset", { class: "ed-checks", dataset: { field: "characteristics" } }, h("legend", {}, "Characteristics"),
        Object.entries(CHARACTERISTICS).filter(([k, c]) => c.kinds.includes(form.kind) && !(form.kind === "object" && E.HOW_MANY.includes(k))).map(([k, c]) => h("label", { class: "ed-check" },
          h("input", { type: "checkbox", checked: !!form.characteristics[k], disabled: ro, onchange: (e) => { form.characteristics[k] = e.target.checked; markDirty(); } }),
          h("span", {}, h("strong", {}, c.label), " ", h("span", { class: "ed-hint" }, c.hint))))),
      field("Is a kind of", "Broader properties: whatever has this property also has these.", picker(form, "superproperties", { ro, source: SOURCES.property }), "superproperties"),
      form.kind === "object" ? field("Other direction", "The property that says the same, the other way round: \"carries\" for \"carried by\".", picker(form, "inverse", { single: true, ro, source: SOURCES.property }), "inverse") : null,
      field("Same as", "Properties that mean exactly the same, for example in another ontology: whatever has one has the other.", picker(form, "sameProperties", { ro, source: SOURCES.property }), "sameProperties"),
      field("Never together with", "Properties that never link the same two things: \"parent of\" and \"married to\".", picker(form, "disjointProperties", { ro, source: SOURCES.property }), "disjointProperties"),
      form.kind === "object" ? chainsField(form) : null));
  }
  sections.push(E.usedBySection(form));
  if (others.length) {
    sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Other languages"),
      others.map((l) => h("div", { class: "ed-lang" }, h("h3", {}, l ? E.langName(l) : "Without a language"),
        h("div", { class: "ed-grid2" }, field("Name", "", text("labels", l)), field("Other names", "", chips(form, l, ro, "otherNames"))),
        field("Definition", "", text("definitions", l, { long: true, rows: 2 })),
        form.comments[l] ? field("Comment", "", text("comments", l, { long: true, rows: 2 })) : null))));
  }
  sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Status"),
    field("Status", "", h("select", { disabled: ro, name: "status", onchange: (e) => { form.status = e.target.value; form.deprecated = form.status === "deprecated"; replaced.hidden = form.status !== "deprecated"; hint.textContent = statusHelp[form.status] || ""; markDirty(); } },
      form.status ? null : h("option", { value: "", selected: true }, "(none)"),
      Object.keys(E.S.statuses).map((k) => h("option", { value: k, selected: k === form.status }, k[0].toUpperCase() + k.slice(1)))), "status"),
    hint, replaced));
  if (form.kept.length) {
    const list = h("ul", { class: "ed-kept" });
    const drawKept = () => list.replaceChildren(...form.kept.map((k, i) => h("li", {}, h("span", {}, k.words),
      ro ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": `Remove: ${k.words}`, onclick: () => { form.kept.splice(i, 1); drawKept(); markDirty(); } }, "Remove"))));
    drawKept();
    sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Other facts"),
      h("p", { class: "ed-hint" }, `Statements this form has no field for, in words. They are saved as they are; change them in the file or in an ontology tool.`),
      list));
  }

  const page = `${isIndividual ? "i" : "o"}/${encodeURIComponent(E.editor.id)}.html`;
  const view = form.isNew ? null : h("a", { href: E.S.siteUrl ? E.S.siteUrl + page : "../" + page, target: "_blank", rel: "noopener", class: "small" }, "View on the website");
  $("#ed-content").replaceChildren(h("form", { class: "ed-form", onsubmit: (e) => { e.preventDefault(); saveItem(); } },
    form.isNew || form.kind !== "class" ? null : E.breadcrumbs(form.iri, (v) => (E.O.items.get(v)?.parents || []).filter((p) => E.O.items.has(p)), (v) => E.O.name(v), E.itemHref),
    E.kindLine(form.kind),
    h("div", { class: "ed-form-title" }, h("h1", {}, form.isNew ? `New ${E.what(form.kind)} in ${E.moduleTitle(form.module)}` : name || E.editor.id), statusMark(form)),
    h("p", { class: "ed-sub" }, form.isNew ? "Fill in at least a name; a definition helps everyone."
      : [E.moduleTitle(form.module), " · ", E.readLink(form.iri), view ? " · " : "", view]),
    E.liveSummary(),
    ...sections, sourceBox, effectsBox(), problems,
    ro ? h("p", { class: "muted" }, E.B ? `You can't change this ${E.what(form.kind)} here.` : ["Viewing only. ", h("a", { href: "#signin" }, "Sign in"), " to make changes."])
      : h("div", { class: "ed-actions" }, ...E.saveButtons(saveBtn, saveItem),
        h("button", { class: "ed-btn", type: "button", onclick: discard }, form.isNew ? "Cancel" : "Undo changes"),
        form.isNew || !isClass ? null : h("button", { class: "ed-btn", type: "button", onclick: () => E.go(`newclass=${form.module}&under=${encodeURIComponent(E.editor.id)}`) }, "+ Narrower class"),
        form.isNew || !isClass ? null : h("button", { class: "ed-btn", type: "button", onclick: () => E.go(`newproperty=${form.module}&domain=${encodeURIComponent(E.editor.id)}`) }, "+ Property"),
        status,
        form.isNew ? null : E.moreMenu([
          ["deprecated", "withdrawn"].includes(E.O.items.get(form.iri)?.status) ? null : { label: "Change identifier…", run: askRename },
          { label: "Copy link", run: E.copyLink },
          { label: `Delete ${E.what(form.kind)}…`, run: askDeleteItem, danger: true }]))));
  E.foldSections($(".ed-form"), itemSummaries(form, others));
  E.addHelp($(".ed-form"));
  trackVisits($(".ed-form"));
  updateFormState();
  E.renderTree();
}

/** An individual's form: the classes it is a member of, and its values (a property and a value per row).
 * Properties meant for its classes are offered first. */
function individualSections(form, ro, moduleField, field) {
  const rows = h("div", { class: "ed-values", dataset: { field: "values" } });
  const k = classIndex(E.O.g);
  const mine = () => new Set(form.types.flatMap((t) => k.up(t)));
  const suggested = () => E.O.sorted(E.O.properties().filter((p) => ["object", "datatype"].includes(p.kind)
    && E.O.g.objects({ t: "iri", v: p.iri }, NS.rdfs + "domain").some((d) => mine().has(d.v))
    && !form.values.some((x) => x.prop === p.iri)).map((p) => p.iri));
  const rangeOf = (prop) => (E.O.g.objects({ t: "iri", v: prop }, NS.rdfs + "range").find((o) => o.t === "iri") || {}).v || "";
  const valueControl = (x) => {
    const kind = E.O.items.get(x.prop)?.kind;
    if (kind === "object" || (x.o && x.o.t === "iri")) {
      const box = { v: x.o && x.o.t === "iri" ? x.o.v : "" };
      return picker(box, "v", { single: true, ro, source: SOURCES.individual, onchange: () => { x.o = box.v ? { t: "iri", v: box.v } : null; markDirty(); } });
    }
    const dt = (x.o && x.o.dt) || (rangeOf(x.prop) && E.O.isDatatype(rangeOf(x.prop)) && rangeOf(x.prop) !== NS.xsd + "string" ? rangeOf(x.prop) : "");
    const kindName = dt ? E.S.datatypeNames[dt] || dt.split("#").pop() : "text";
    return h("input", { class: "ed-input", value: x.o ? x.o.v : "", disabled: ro, "aria-label": `Value (${kindName})`, placeholder: kindName,
      oninput: (e) => { x.o = { t: "lit", v: e.target.value.trim(), lang: (x.o && x.o.lang) || "", dt }; markDirty(); } });
  };
  const draw = () => {
    rows.replaceChildren(...form.values.map((x, i) => h("div", { class: "ed-value", dataset: { field: `value-${i}` } },
      h("div", { class: "ed-rule-prop" }, picker(x, "prop", { single: true, ro, source: SOURCES.property, onchange: () => { x.o = null; draw(); markDirty(); } })),
      h("div", { class: "ed-rule-value" }, x.prop ? valueControl(x) : h("span", { class: "muted small" }, "Choose a property first")),
      ro ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": "Remove value", onclick: () => { form.values.splice(i, 1); draw(); markDirty(); } }, "Remove"))));
    const offer = ro ? [] : suggested();
    hints.replaceChildren(...(offer.length ? ["For its classes: ", ...offer.flatMap((p, i) => [i ? ", " : "",
      h("button", { class: "ed-btn link", type: "button", onclick: () => { form.values.push({ prop: p, o: null }); draw(); markDirty(); } }, E.O.name(p))])] : []));
  };
  const hints = h("p", { class: "ed-hint" });
  draw();
  return [
    h("section", { class: "ed-section" }, h("h2", {}, "What it is"),
      moduleField,
      field("Is a", "The classes it is a member of: a carrier, a transport mode.", picker(form, "types", { ro, source: SOURCES.class, onchange: () => draw() }), "types"),
      field("Same as", "Other names for the same thing, such as the same individual in another dataset.", picker(form, "sameAs", { ro, source: SOURCES.individual }), "sameAs"),
      field("Different from", "Individuals that are surely not this one, even if they look alike. Reasoners don't assume that two names mean two things.",
        picker(form, "differentFrom", { ro, source: SOURCES.individual }), "differentFrom")),
    h("section", { class: "ed-section" }, h("h2", {}, "Values"),
      h("p", { class: "ed-hint" }, "What is known about it: a property, and its value. A relationship links to another individual."),
      rows, hints,
      ro ? null : h("button", { class: "ed-btn", type: "button", onclick: () => { form.values.push({ prop: "", o: null }); draw(); markDirty(); } }, "+ Add value")),
  ];
}

/** The problems of the open class or property. Errors that were already there before this change (in a
 * file written elsewhere) don't block saving: they are warnings, so people can still fix other things. */
export function ontoProblems() {
  const file = E.editor.form.isNew ? null : E.editor.file;
  const problems = [...E.O.check(E.editor.form, E.editor.id, file), ...(E.editor.form.checks ? E.SHP.check(E.editor.form.checks, E.O) : [])];
  if (!E.editor.original) return problems;
  if (!E.editor.before) E.editor.before = new Set(E.O.check(E.editor.original, E.editor.id, file).filter((p) => p.level === "error").map((p) => p.message));
  return problems.map((p) => (p.level === "error" && E.editor.before.has(p.message)
    ? { ...p, level: "warning", message: `${p.message} (This was already so before your change.)` } : p));
}

/** Groups of classes that never overlap (owl:AllDisjointClasses in a module's _ontology.ttl) with `v` in them. */
function disjointGroups(v) {
  if (!v) return null;
  const groups = [];
  for (const x of E.O.g.subjects(NS.rdf + "type", { t: "iri", v: NS.owl + "AllDisjointClasses" })) {
    for (const m of E.O.g.objects(x, NS.owl + "members")) {
      const members = E.O.g.list(m).filter((c) => c.t === "iri").map((c) => c.v);
      if (members.includes(v)) groups.push(members.filter((c) => c !== v));
    }
  }
  return groups.length ? h("p", { class: "ed-hint" }, "Also never overlaps, in a group of classes written in the module's _ontology.ttl: ",
    groups.map((g, i) => [i ? "; " : "", g.map((c, j) => [j ? ", " : "", E.itemHref(c) ? h("a", { href: E.itemHref(c) }, E.O.name(c)) : E.O.name(c)])])) : null;
}

/** A field of lists, each a row of chips: chains (properties one after the other), keys (properties that
 * together identify a member) and divisions (the classes a class is divided into). `say(list)` puts a row
 * in words. */
function listsField(form, key, { label, hint, source, repeat = false, what, add, say, empty }) {
  const box = h("div", { class: "ed-rules" });
  const prefix = { chains: "chain", keys: "key", divisions: "division" }[key];
  const draw = () => box.replaceChildren(...form[key].map((_, k) => {
    const words = h("p", { class: "ed-expr-words muted small" });
    const update = () => { words.textContent = say(form[key][k]); }; // the picker replaces the list: read it afresh
    update();
    return h("div", { class: "ed-expr", dataset: { field: `${prefix}-${k}` } },
      h("div", { class: key === "chains" ? "ed-chain" : null }, picker(form[key], k, { ro: E.editor.readOnly, repeat, source, onchange: () => { update(); markDirty(); } })),
      h("div", { class: "ed-expr-foot" }, words, E.editor.readOnly ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": `Remove ${what}`,
        onclick: () => { form[key].splice(k, 1); draw(); markDirty(); } }, "Remove")));
  }));
  draw();
  return h("div", { class: "ed-field", dataset: { field: key } }, h("span", {}, label), h("span", { class: "ed-hint" }, hint),
    box, form[key].length || E.editor.readOnly ? null : empty ? h("span", { class: "muted small" }, empty) : null,
    E.editor.readOnly ? null : h("button", { class: "ed-btn", type: "button", onclick: () => { form[key].push([]); draw(); markDirty(); } }, add));
}

/** "Follows from": property chains. "has vehicle, then has driver" for "has driver of shipment" says: if a
 * shipment has a vehicle, and that vehicle has a driver, the shipment has that driver too. */
function chainsField(form) {
  const name = (form.labels[E.S.defaultLanguage] || "").trim() || "this property";
  const L = (i) => String.fromCharCode(65 + i);
  return listsField(form, "chains", { label: "Follows from", what: "chain", add: "+ Add a chain", source: SOURCES.property, repeat: true,
    hint: "Properties one after the other that imply this one: \"has vehicle\", then \"has driver\" gives a shipment's driver.",
    say: (chain) => (chain.length < 2 ? "Choose two or more properties, in order."
      : `Means: if A ${chain.map((p, i) => `${i ? `, and ${L(i)} ` : ""}${E.O.name(p)} ${L(i + 1)}`).join("")}, then A ${name} ${L(chain.length)}.`) });
}

/** "Identified by": keys (owl:hasKey). */
function keysField(form, name) {
  return listsField(form, "keys", { label: "Identified by", what: "key", add: "+ Add a key", source: SOURCES.property,
    hint: "Properties whose values together identify a member: two members with the same values are the same thing.",
    say: (key) => (!key.length ? "Choose one or more properties." : `Means: no two different ${name || "members"}s have the same ${key.map((p) => E.O.name(p)).join(" and ")}.`) });
}

/** "Is divided into": a disjoint union (owl:disjointUnionOf). */
function divisionsField(form, name) {
  return listsField(form, "divisions", { label: "Is divided into", what: "division", add: "+ Divide into kinds", source: SOURCES.class,
    hint: "Kinds that together make up this class, without overlap: every member is exactly one of them.",
    say: (parts) => (parts.length < 2 ? "Choose two or more classes."
      : `Means: every ${name || "member"} is exactly one of ${parts.map((c) => E.O.name(c)).join(", ")}; each of them is a kind of ${name || "this class"}.`) });
}

export function changedFields(before, after) {
  return Object.keys(FIELD_WORDS).filter((k) => sameJson(before[k]) !== sameJson(after[k])).map((k) => FIELD_WORDS[k]);
}

export async function saveItem() {
  if (!E.editor || E.editor.readOnly || E.editor.saving) return;
  if (!E.editor.dirty && !E.editor.form.isNew) return E.nothingToSave();
  E.editor.attempted = true;
  const { form } = E.editor;
  if (ontoProblems().some((p) => p.level === "error")) {
    E.editor.dirty = true;
    updateFormState();
    (E.editor.errorSummaryEl || E.editor.problemsEl).scrollIntoView({ block: "center" });
    E.editor.errorSummaryEl?.focus({ preventScroll: true });
    return;
  }
  const isNew = !!form.isNew;
  const id = E.editor.id;
  const target = { ...E.O.tidy(form), iri: isNew ? E.O.iriFor(form.kind, id) : form.iri };
  const changes = E.O.fileChanges(isNew ? null : E.O.items.get(form.iri), E.editor.file, target, id)
    .filter((c) => !(c.path === E.editor.file.path && c.text === E.editor.file.text));
  if (form.checks) { // the class's checks live in a shapes file of their own
    for (const c of E.SHP.fileChanges(form.checks, E.editor.original ? E.editor.original.checks : null, target.iri, id)) {
      changes.push({ path: c.path, text: c.text, sha: form.checks.isNew ? null : E.editor.shapeSha });
    }
  }
  const name = form.labels[E.S.defaultLanguage] || id;
  if (!changes.length) {
    E.editor.dirty = false;
    updateFormState();
    return E.nothingToSave();
  }
  const moved = !isNew && form.module !== form.home;
  const fields = isNew ? [] : changedFields(E.editor.original, form).filter((f) => !(moved && f === "module"));
  const message = isNew ? `Add ${E.what(form.kind)} "${name}"`
    : moved ? `Move ${E.what(form.kind)} "${name}" to ${E.moduleTitle(form.module)}${fields.length ? ` and change ${fields.join(", ")}` : ""}`
    : `Change ${fields.join(", ") || "details"} of ${E.what(form.kind)} "${name}"`;
  E.editor.saving = true;
  E.editor.saveBtn.disabled = true;
  E.saveStatus("Saving…");
  try {
    if (isNew && E.B.kind === "local" && await E.B.read(changes[0].path)) throw new ConflictError(`A file ${changes[0].path} already exists.`);
    // A new class's identifier may have been chosen after a draft was used: the drafts are about the saved IRI.
    const ai = (E.editor.aiUsed || []).map((u) => ({ ...u, entity: target.iri }));
    await E.B.commit(changes, message, ai, E.editor.aiDiscarded || []);
    E.editor.aiUsed = [];
    E.editor.aiDiscarded = [];
    for (const c of changes) E.V.setFile(c.path, c.text);
    E.editor.dirty = false;
    E.editor.saving = false;
    await E.refreshChanges();
    E.savedAt.set(target.iri, new Date());
    toast(isNew ? `Added "${name}".` : moved ? `Moved "${name}" to ${E.moduleTitle(form.module)}.` : `Saved "${name}".`);
    notice("");
    E.reportChecks(changes.map((c) => c.path));
    if (isNew || moved) E.go(`${form.kind === "individual" ? "individual" : "class"}=${encodeURIComponent(id)}`);
    else await openItem(target.iri);
  } catch (e) {
    E.editor.saving = false;
    if (e instanceof ConflictError) {
      notice(e.message, true);
      if (!isNew) { E.editor.dirty = false; await openItem(form.iri); } else updateFormState();
      return;
    }
    E.saveStatus("");
    E.editor.saveBtn.disabled = false;
    failed("Could not save", e);
  }
}

async function askDeleteItem() {
  if (!E.editor || E.editor.form.isNew) return;
  if (E.editor.dirty) return E.saveFirst();
  const item = E.O.items.get(E.editor.form.iri);
  const name = E.O.name(item.iri);
  const dlg = $("#ed-dialog");
  const close = (label) => h("button", { class: "ed-btn", type: "button", onclick: () => dlg.close() }, label);
  let verdict, original;
  try {
    original = await E.B.original(item.path);
    verdict = E.dataVerdict(item.iri, name) || E.O.deletable(item, [...E.snapshotFiles.values(), ...(original ? [original.text] : [])]);
  } catch (e) {
    return failed(`Could not check the ${E.what(item.kind)}`, e);
  }
  if (!verdict.ok) {
    dlg.replaceChildren(h("h2", {}, `"${name}" can't be deleted`), h("p", {}, verdict.reason),
      h("p", { class: "small muted" }, "Only classes and properties that were never approved, and that nothing else and no data refers to, can be deleted."),
      h("div", { class: "ed-actions" }, close("Close")));
  } else {
    const del = h("button", { class: "ed-btn primary danger", type: "button", onclick: async () => {
      del.disabled = true;
      try {
        const changes = E.O.deletion(item, E.editor.file);
        await E.B.commit(changes, `Delete ${E.what(item.kind)} "${name}"`);
        for (const c of changes) E.V.setFile(c.path, c.text);
        dlg.close();
        E.editor = null;
        await E.refreshChanges();
        toast(`Deleted "${name}".`);
        E.go(`onto=${item.module}`);
      } catch (e) {
        dlg.close();
        failed("Could not delete", e);
        if (e instanceof ConflictError) openItem(item.iri);
      }
    } }, "Delete");
    dlg.replaceChildren(h("h2", {}, `Delete "${name}"?`),
      h("p", {}, !original ? "It is new in your changes, so this removes it completely."
        : E.B.kind === "github" ? "It is removed in your changes. Until they are accepted, Undo in Your changes brings it back."
        : "Its file is removed from your project folder. Until you commit, Undo in Your changes brings it back."),
      h("div", { class: "ed-actions" }, del, close("Cancel")));
  }
  if (!dlg.open) dlg.showModal();
}
