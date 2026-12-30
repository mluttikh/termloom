// The ontology's screens: a module's classes and properties, their connections and map, and the form of a class,
// property or individual.

import { classesOfValue, isUnder, termsUnder, under, valueIndex } from "./values.js";
import { differs } from "./follow.js";
import { ConflictError } from "./backends.js";
import { askRename } from "./bulkview.js";
import { dataVerdict } from "./checking.js";
import { chips } from "./chips.js";
import { consequences } from "./consequences.js";
import { facetDatatype } from "./expressions.js";
import { checksSection, expressionBox, facetRows, inheritedRules, newRule, unread } from "./expressionview.js";
import { readView } from "./facets.js";
import { pictureSaving, saveViewDialog } from "./facetsview.js";
import { an, TITLES } from "./fields.js";
import { addHelp } from "./formhelp.js";
import { assistBox, discard, effectsBox, HOW_MANY, howManyField, itemChanges, liveSummary, markDirty, trackVisits, updateFormState,
  usedBySection } from "./formview.js";
import { changedFields, renderInspector, statusMark } from "./inspectorview.js";
import { kindOf } from "./lens.js";
import { lensView } from "./lensview.js";
import { mapTree } from "./map.js";
import { mapView } from "./mapview.js";
import { slugify } from "./model.js";
import { moduleHead } from "./modulehead.js";
import { addTerm, go, itemHref, pageCtx, pageHash, readLink, renderTree } from "./nav.js";
import { CHARACTERISTICS, classId, classIndex, KIND_NAMES, propertyId } from "./ontology.js";
import { PAGE_KINDS } from "./page.js";
import { breadcrumbs, copyLink, foldSections, kindLine, moreMenu, plural, renderMessage } from "./parts.js";
import { termFor, topFor, twins } from "./onevalue.js";
import { askOneValue, thingQuestion } from "./onevalueview.js";
import { placeHelp } from "./placeview.js";
import { remember, slowWay } from "./prefs.js";
import { asText, atTheText, rulesSwitch, rulesTextField } from "./rulesview.js";
import { changesNow, refreshChanges, removedOf, saveButtons, savedNote, saveFirst,
  saveThen } from "./saving.js";
import { saveWord } from "./saveword.js";
import { formTabs, ident, viewWords } from "./secondview.js";
import { sourceList } from "./sourcelist.js";
import { B, canWrite, changed, editor, langName, moduleOf, moduleTitle, O, S, setState, SHP, snapshotFiles, V, views,
  what } from "./state.js";
import { NS } from "./turtle.js";
import { classesAbove } from "./twoviews.js";
import { $, clone, failed, h, notice, plainError, toast } from "./ui.js";
import { picker, SOURCES } from "./widgets.js";
import { follow, takeBack, termTexts } from "./word.js";

const saying = (text, kind = "say") => h("li", { role: "presentation", class: `ed-suggest-${kind}` }, text);

/** The class that a class is a kind of: as `class`, and with a foundation (termloom external foundation) where to start in it. */
const SUPERCLASS = {
  ...SOURCES.class,
  starts: () => (O.starts || []).flatMap(([, list]) => list),
  startRows: (option) => [saying("Type to search all classes, or start from one of these. Not sure? Leave it empty."),
    ...O.starts.flatMap(([title, list]) => [saying(title, "group"), ...list.map(option)])],
  nothing: (typed) => saying(`Nothing found for “${typed}”. Try a more general word, or leave it out: a class doesn't need a place.`),
  // Under a chosen class of the foundation: its formal definition, and its way up.
  explain: (i) => {
    if (!O.starts?.length || O.items.has(i) || !O.external.has(i)) return null;
    const { definition } = O.external.get(i), up = O.wayUp(i).map((k) => O.name(k));
    return h("p", { class: "ed-hint ed-chosen" }, h("strong", {}, O.name(i)), definition ? `: ${definition}` : "", up.length ? h("span", {}, `A kind of ${up.join(" → ")}`) : null);
  },
};

/** What a class's, property's or individual's folded sections hold (foldSections). */
function itemSummaries(form, others) {
  const has = (x) => (x || "").trim() !== "";
  return {
    "Other languages": () => others.map((l) => (has(form.labels[l]) ? l || "no language" : `${l || "no language"} missing`)).join(" · "),
    "Other facts": () => plural(form.kept.length, "statement"),
    Members: () => {
      const under = form.defined?.find(isUnder), members = form.iri ? O.membersOf(form.iri) : [];
      return under?.value ? `the terms under ${O.name(under.value.v)}` : members.length ? plural(members.length, "member") : "none";
    },
  };
}
/** A class's members: the term that its values are under, and what is in it now. */
function membersSection(form, ro, field, readAgain) {
  const at = () => form.defined.findIndex(isUnder);
  const box = { v: form.defined[at()]?.value?.v || "" };
  // As it is in the form: also with a term that isn't saved yet.
  const saved = new Set((valueIndex(O.g).of.get(form.iri) || []).filter((v) => valueIndex(O.g).types.get(v).some((x) => x.cls === form.iri && x.top)));
  const members = O.sorted(new Set([...(form.iri ? O.membersOf(form.iri) : []).filter((v) => !saved.has(v)), ...(box.v ? termsUnder(O.g, box.v) : [])]));
  const top = box.v || ro || !form.iri ? "" : topFor(V, O, form.iri);
  const twice = box.v && !ro && form.iri ? twins(V, O, form.iri, { values: true }) : [];
  const choose = (v) => {
    const k = at();
    readAgain("defined"); // the numbers of the definitions change
    if (k >= 0) form.defined.splice(k, 1);
    if (v) form.defined.push(under(v));
    renderItemForm();
    showMembers("nearest");
    markDirty();
  };
  const fixed = ro || asText(); // the text above has it too: change it there
  return h("section", { class: "ed-section" }, h("h2", {}, "Members"),
    ro && !box.v ? null : field("Its values are the terms under", ["For a class that is a list of words, such as the transport modes. Every term under this one is a value of the class, also one that is added later.",
      asText() && !ro ? " Change it in the text above, at EquivalentTo." : ""].join(""),
    picker(box, "v", { single: true, ro: fixed, source: SOURCES.term, onchange: () => choose(box.v) }), "valuesUnder"),
    top && !fixed ? h("p", { class: "ed-hint" }, `${twins(V, O, form.iri).length === 1 ? "Its individual is a term" : "Its individuals are all terms"} too, under ${V.label(top)}. `,
      h("button", { class: "ed-btn link", type: "button", onclick: () => choose(top) }, "Use the terms as its values")) : null,
    twice.length ? h("p", { class: "ed-hint" }, `${twice.length === 1 ? "1 value exists" : `${twice.length} values exist`} twice, as a term and as an individual. `,
      h("button", { class: "ed-btn link", type: "button", onclick: () => askOneValue(twice, () => { proposed = { cls: form.iri, top: "" }; openItem(form.iri); }) }, twice.length === 1 ? "Make it one…" : "Make them one…")) : null,
    members.length ? h("ul", { class: "ed-members" }, members.map((v) => h("li", {}, h("a", { href: itemHref(v) || SOURCES.term.href(v) }, O.name(v)), box.v && O.items.has(v) ? h("span", { class: "muted small" }, " (individual)") : null)))
      : form.isNew ? null : h("p", { class: "muted small" }, "No members yet."),
    canWrite && !ro && box.v ? h("button", { class: "ed-btn", type: "button",
      onclick: () => addTerm({ module: V.terms.get(box.v).module, broader: [box.v], onAdded: () => { renderItemForm(); showMembers("nearest"); } }) }, "+ Value") : null,
    !form.isNew && canWrite && !box.v ? h("a", { class: "ed-btn", href: `#newindividual=${encodeURIComponent(form.module)}&type=${encodeURIComponent(editor.id)}` }, "+ Individual") : null);
}
const KIND_HINT = { object: "Links one thing to another, such as a shipment to its carrier.", datatype: "Holds a value, such as a weight, a date or a code." };

export function renderOntoWelcome(moduleId) {
  renderTree();
  const n = O.classes(moduleId).length, p = O.properties(moduleId).length, ni = O.individuals(moduleId).length;
  $("#ed-content").replaceChildren(h("div", { class: "ed-welcome" },
    h("h1", {}, `Ontology of ${moduleTitle(moduleId)}`),
    h("p", { class: "ed-sub" }, n || p ? `${n} classes, ${p} properties${ni ? ` and ${ni} individuals` : ""}. Pick one on the left, or add a new one.`
      : "No classes or properties yet. A class describes a kind of thing that data can be about; a property, what that data says about it."),
    h("p", {}, "The terms say what words mean. The ontology says how the data is shaped: which kinds of things there are (classes), how they link and which values they have (properties), and the rules they follow, such as \"every shipment has exactly one shipper\". A class usually models a term: open the term and choose ", h("em", {}, "Model as a class"), "."),
    h("div", { class: "ed-actions" },
      canWrite ? h("a", { class: "ed-btn primary", href: `#newclass=${encodeURIComponent(moduleId)}` }, "+ New class") : null,
      canWrite ? h("a", { class: "ed-btn", href: `#newproperty=${encodeURIComponent(moduleId)}` }, "+ New property") : null,
      canWrite && n ? h("a", { class: "ed-btn", href: `#newindividual=${encodeURIComponent(moduleId)}` }, "+ New individual") : null,
      n ? h("a", { class: "ed-btn", href: `#map=${encodeURIComponent(moduleId)}&classes` }, "See them on the map") : null)));
}

/** A saved view of a Connections picture: its title, what it is for, and the picture as it was saved. */
export function renderConnectionsView(path, v) {
  renderTree();
  setState({ editor: null });
  const focus = v.connections.focus;
  const known = kindOf(V, O, focus);
  const lens = known && lensView(V, O, focus, { href: pageCtx().href, go: (k) => go(pageHash(k)), diff: changed.size ? changesNow : null,
    initial: v.connections, stateKey: path, title: v.title, ...pictureSaving(path) });
  $("#ed-content").replaceChildren(...[
    h("p", { class: "small muted" }, "Saved view · ", h("code", {}, path)),
    h("h1", {}, v.title),
    v.description ? h("p", { class: "ed-sub" }, v.description) : null,
    lens || h("p", { class: "ed-error" }, known ? "There is nothing connected to show." : `The picture is about ${focus}, which is no longer in the project. Delete the view, or save a new one.`),
    known ? h("p", { class: "small" }, h("a", { href: `#${pageHash(focus)}` }, `Go to the page of ${V.terms.has(focus) ? V.label(focus) : O.name(focus)}`)) : null].filter(Boolean));
}

/** The Map (map.js, mapview.js): every term, or every class, of the project as an icicle, starting at
 * this module. Selecting one shows its Lens under the map. */
export async function renderMap(moduleId, what, { at = "", colour = "", view: path = null } = {}) {
  renderTree();
  setState({ editor: null });
  // With changes not yet official, the map opens on what they do (compared with the official version).
  let compared = null;
  if (changed.size) {
    const hash = location.hash;
    $("#ed-content").replaceChildren(h("h1", {}, "Map"), h("p", { class: "muted" }, "Comparing with the official version…"));
    compared = await changesNow().catch(() => null);
    if (location.hash !== hash) return; // gone elsewhere meanwhile
  }
  const tree = mapTree(V, O, { what, ...(compared ? { changes: compared.changes, removed: removedOf(compared) } : {}) });
  const start = Math.max(0, at ? tree.keys.indexOf(at) : tree.keys.findIndex((k, i) => tree.kind[i] === "m" && k === moduleId));
  const saved = path && views.has(path) ? readView(views.get(path)) : null;
  // Save as a view: where it is zoomed in, and the colours.
  const saveBtn = canWrite && B ? h("button", { class: "ed-btn", type: "button", onclick: () => {
    const st = view.mapState();
    const key = st.zoomed > 0 ? tree.keys[st.zoomed] : "";
    saveViewDialog({ map: { of: what, at: key, colour: st.mode } }, { path, title: saved?.title || `The ${what}${key ? ` under ${tree.names[st.zoomed]}` : ""}`, what: "this map, as it is now" });
  } }, path ? "Update this view…" : "Save as a view…") : null;
  const hashOf = (i) => pageHash(tree.keys[i]);
  const view = mapView(tree, {
    start, noun: what, colour, tools: saveBtn ? [saveBtn] : [],
    href: (i) => (hashOf(i) ? `#${hashOf(i)}` : null),
    open: (i) => hashOf(i) && go(hashOf(i)),
    detail: (i) => lensView(V, O, tree.keys[i], { href: pageCtx().href, go: (k) => go(pageHash(k)), diff: compared ? changesNow : null, ...pictureSaving() }),
  });
  const other = what === "terms" ? "classes" : "terms";
  const hasClasses = O.classes().length > 0;
  $("#ed-content").replaceChildren(...[
    saved ? h("p", { class: "small muted" }, "Saved view · ", h("code", {}, path)) : null,
    !saved && moduleOf(moduleId).id ? moduleHead(moduleId, "map") : h("h1", {}, saved ? saved.title : "Map"),
    saved?.description ? h("p", { class: "ed-sub" }, saved.description) : null,
    h("p", { class: "ed-sub" }, `Every ${what === "terms" ? "term" : "class"} of the project: the modules on the left, then their top ones, and so on to the right; the taller a branch, the more is below it. Click one to zoom in, the one on the left to go back; select one to see its connections below. `,
      hasClasses ? h("a", { href: `#map=${encodeURIComponent(moduleId)}${other === "classes" ? "&classes" : ""}` }, `Show the ${other}`) : null),
    view].filter(Boolean));
}

/** What the open form can do (formview.js): save it, draw it again, open it again as it is saved, and its problems. */
const FORM = { save: () => saveWord(), draw: () => renderItemForm(), reopen: () => openItem(editor.form.iri), problems: () => ontoProblems(),
  key: (x) => x.form.iri || O.iriFor(x.form.kind, x.id), path: (x) => (x.form.isNew || x.form.module !== x.form.home ? O.pathFor(x.form.module, x.id || "new", x.form.kind) : x.file.path),
  changes: itemChanges, problemsOf: (x) => ontoProblems(x), words: savedWords };

/** Open a form again as it was left for the word's other view (word.js), with what changed there since. */
function restore(fits) {
  const kept = takeBack(fits);
  if (!kept) return false;
  setState({ editor: kept });
  follow(kept);
  renderItemForm();
  return true;
}

let proposed = null; // where a class's values could be, for when its form opens: { cls, top }

/** The new individual isn't a thing: to its class, whose values can be the terms under the term's broader term; or to the term. */
function termIsEnough(t) {
  const cls = editor.form.types.find((c) => O.items.has(c)), name = V.label(t);
  editor.dirty = false; // the individual isn't made
  if (!cls) return go(pageHash(t));
  const top = valueIndex(O.g).tops.get(cls)?.[0];
  if (classesOfValue(O.g, t).includes(cls)) toast(`"${name}" is a value of ${O.name(cls)} already.`);
  else if (top) {
    toast(`Put "${name}" under "${V.label(top)}": then it is a value of ${O.name(cls)}.`);
    return go(`${pageHash(t)}&edit`);
  }
  proposed = { cls, top: top ? "" : V.terms.get(t).broader[0] || "" };
  go(`${pageHash(cls)}&edit`);
}

/** Open the section Members and go to it. */
function showMembers(block = /** @type {ScrollLogicalPosition} */ ("center")) {
  const box = [...document.querySelectorAll(".ed-form .ed-section")].find((x) => x.querySelector("h2")?.textContent === "Members");
  if (box instanceof HTMLDetailsElement) box.open = true;
  box?.scrollIntoView({ block });
}

export async function openItem(v) {
  remember(v);
  if (restore((x) => x.kind !== "term" && x.form.iri === v)) return;
  const item = O.items.get(v);
  renderTree();
  $("#ed-content").replaceChildren(h("p", { class: "muted" }, `Loading ${O.name(v)}…`));
  let file;
  try {
    const live = B ? await B.read(item.path) : null;
    const text = live ? live.text : V.files.get(item.path).text;
    if (live && live.text !== V.files.get(item.path)?.text) { V.setFile(item.path, live.text); renderTree(); }
    const parsed = V.files.get(item.path);
    file = { path: item.path, sha: live ? live.sha : null, text, prefixes: parsed.prefixes, triples: parsed.triples, error: parsed.error };
  } catch (e) {
    return renderMessage(`Could not load the ${what(item.kind)}`, plainError(e));
  }
  const form = O.toForm(v, file.triples, item.module);
  let shapeSha = null;
  if (form.kind === "class") {
    try {
      const found = SHP.find(v);
      if (found && B) { // its checks as they are now, so a change made elsewhere isn't overwritten
        const live = await B.read(found.path);
        if (live && live.text !== V.files.get(found.path).text) V.setFile(found.path, live.text);
        shapeSha = live ? live.sha : null;
      }
    } catch (e) {
      return renderMessage("Could not load the class's checks", plainError(e));
    }
    form.checks = SHP.toForm(v, item.id);
  }
  const editable = ["class", "object", "datatype", "individual"].includes(form.kind);
  const original = clone(form), start = proposed?.cls === v && proposed.top && !form.defined?.some(isUnder);
  if (start) form.defined.push(under(proposed.top));
  setState({ editor: { onto: true, kind: what(form.kind), form, original, file, id: item.id, dirty: !!start, shapeSha, readOnly: !canWrite || !!file.error || !editable, ...FORM } });
  follow(editor);
  renderItemForm();
  if (proposed?.cls === v) showMembers();
  proposed = null;
  if (file.error) notice(`This file can't be changed here: ${file.error}`, true);
  else if (!editable) notice(`${KIND_NAMES[form.kind]} properties can't be changed in the editor; change the file instead.`);
}

export function openNewItem(moduleId, kind, opts) {
  if (kind === "class" && opts.term && restore((x) => x.form.isNew && x.form.term === opts.term)) return;
  const form = O.newForm(moduleId, kind, opts);
  if (kind === "class" && form.term && !form.superclasses.length) form.superclasses = classesAbove(V, O, form.term);
  if (kind === "class") form.checks = { path: "", node: null, rows: [], isNew: true };
  const name = form.labels[S.defaultLanguage] || "";
  setState({ editor: { onto: true, kind: what(kind), form, original: null, file: { path: "", sha: null, text: "", prefixes: {}, triples: [] },
    id: name ? (kind === "class" ? classId(name) : kind === "individual" ? slugify(name) : propertyId(name)) : "", idTouched: false, dirty: !!name, readOnly: !canWrite, ...FORM } });
  follow(editor);
  renderItemForm();
}

export function renderItemForm() {
  if (editor) editor.howMany = null; // made again by howManyField for a relationship
  const { form } = editor;
  renderInspector(form.isNew ? null : form.iri, editor.file.path, { form: true });
  const lang = S.defaultLanguage;
  const ro = editor.readOnly;
  const isClass = form.kind === "class";
  const isIndividual = form.kind === "individual";
  const name = form.labels[lang] || "";
  // Other languages, and texts without a language tag (common in files written elsewhere).
  const untagged = ["labels", "definitions", "comments"].some((k) => form[k][""]) || (form.otherNames[""] || []).length;
  const others = [...S.languages.filter((l) => l !== lang), ...(untagged ? [""] : [])];
  const toId = isClass ? classId : isIndividual ? slugify : propertyId;

  const text = (fieldName, l, opts = {}) => {
    const props = { class: "ed-input", value: form[fieldName][l] || "", disabled: ro, name: `${fieldName}-${l}`,
      oninput: (e) => {
        form[fieldName][l] = e.target.value;
        if (fieldName === "labels" && l === lang) thing?.refresh();
        if (fieldName === "labels" && l === lang && form.isNew && !editor.idTouched) { editor.id = toId(e.target.value); idInput.value = editor.id; }
        markDirty();
      } };
    return opts.long ? h("textarea", { ...props, rows: opts.rows || 3 }, form[fieldName][l] || "") : h("input", props);
  };
  const thing = isIndividual && form.isNew && !ro ? thingQuestion(form, { no: termIsEnough, yes: (t) => {
    editor.isThing = true;
    form.term ||= t;
    markDirty();
    renderItemForm();
  } }) : null;
  const double = isIndividual && !form.isNew && !ro ? form.types.flatMap((c) => twins(V, O, c, { values: true })).find(([v]) => v === form.iri) : null;
  /** The definition of a class with a term: the term's, until somebody writes one of its own (follow.js). */
  const theirs = isClass && form.term ? termTexts(form.term).definitions : {};
  const sameName = isClass && !ro && !!form.term && !!name.trim() && termTexts(form.term).labels[lang]?.trim() === name.trim();
  const own = form.ownDefinition || !form.definitions[lang]?.trim() || !theirs[lang]?.trim() || differs(form.definitions, theirs);
  const defined = (l, opts) => (own ? text("definitions", l, opts) : h("p", { class: "ed-from-term", lang: l || null }, form.definitions[l] || ""));
  const redraw = () => { markDirty(); renderItemForm(); };
  const whose = () => {
    if (!isClass || !form.term || !theirs[lang]?.trim() || !form.definitions[lang]?.trim()) return null;
    const term = h("a", { href: `#term=${encodeURIComponent(V.terms.get(form.term).id)}` }, V.label(form.term));
    const button = (label, run) => (ro ? null : h("button", { type: "button", class: "ed-btn link small", onclick: () => { run(); redraw(); } }, label));
    const separate = () => { form.ownDefinition = true; };
    const follow = () => { form.ownDefinition = false; form.definitions = { ...form.definitions, ...theirs }; };
    if (!own) return h("p", { class: "ed-hint ed-whose" }, "From the term ", term, ": it changes with it. ", button("Write a separate definition", separate));
    if (form.ownDefinition) return h("p", { class: "ed-hint ed-whose" }, "Of its own: it stays as it is when the definition of the term ", term, " changes. ", button("Use the term's definition", follow));
    return h("div", { class: "ed-whose" }, h("p", { class: "ed-hint" }, "The term ", term, " has another definition: ", h("q", {}, theirs[lang])),
      h("p", { class: "ed-hint" }, button("Use the term's definition", follow), " ", button("Keep this one: it is meant to be different", separate)));
  };
  const field = (label, hint, control, key) => h("label", { class: "ed-field", dataset: key ? { field: key } : {} }, h("span", {}, label), hint ? h("span", { class: "ed-hint" }, hint) : null, control);
  const idInput = h("input", { class: "ed-input", value: editor.id, disabled: ro || !form.isNew, name: "id",
    oninput: (e) => { editor.id = e.target.value.trim(); editor.idTouched = true; markDirty(); } });

  const detailsBox = h("details", { class: "ed-section" },
    h("summary", {}, h("strong", {}, "Technical details")),
    h("div", { class: "ed-grid2", style: "margin-top:12px" },
      field("Identifier", form.isNew ? `Part of the ${what(form.kind)}'s web address; can't be changed later.` : `Part of the ${what(form.kind)}'s web address.`, idInput, "id"),
      field("File", "", h("input", { class: "ed-input", value: editor.file.path || "(new file)", disabled: true }))));
  const problems = h("ul", { class: "ed-problems", "aria-live": "polite" });
  editor.problemsEl = problems;
  const saveBtn = h("button", { class: "ed-btn primary", type: "button", onclick: (e) => { slowWay(e, "save"); saveThen(saveWord); } }, form.isNew ? `Add ${what(form.kind)}` : "Save");
  const status = h("span", { class: "ed-status", role: "status" }, savedNote(form.iri));
  editor.saveBtn = saveBtn;
  editor.saveLabel = saveBtn.textContent;
  editor.statusEl = status;
  $("#ed-sb-save").textContent = status.textContent;

  const statusHelp = { draft: "Still being worked on.", approved: "Agreed and ready to use.", deprecated: "No longer to be used.", withdrawn: "Taken back; it was never right." };
  const hint = h("p", { class: "ed-hint" }, statusHelp[form.status] || "");
  const replaced = h("div", { hidden: form.status !== "deprecated" },
    field(TITLES.replacement, `The ${what(form.kind)} to use instead.`, picker(form, "replacedBy", { single: true, ro, source: isClass ? SOURCES.class : isIndividual ? SOURCES.individual : SOURCES.property }), "replacedBy"));
  const moduleField = S.modules.length > 1 ? field(TITLES.module, form.isNew ? "" : "Moving keeps the identifier, so data that uses it stays valid.",
    h("select", { disabled: ro, name: "module", onchange: (e) => { form.module = e.target.value; markDirty(); } },
      S.modules.map((m) => h("option", { value: m.id, selected: m.id === form.module }, m.title))), "module") : null;

  const sections = [];
  sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Name and definition"),
    isClass || isIndividual ? null : field("Kind", "", h("select", { disabled: ro || !form.isNew, name: "kind", onchange: (e) => { form.kind = e.target.value; form.typeIri = NS.owl + (form.kind === "object" ? "ObjectProperty" : "DatatypeProperty"); form.range = ""; markDirty(); renderItemForm(); } },
      ["object", "datatype"].map((k) => h("option", { value: k, selected: k === form.kind }, `${PAGE_KINDS[k]}: ${KIND_HINT[k].split(",")[0].toLowerCase()}`))), "kind"),
    field(TITLES.name, isClass ? "A kind of thing, in the singular: Shipment, Pallet." : isIndividual ? "The name of this one thing: Speedy Freight, Warehouse Utrecht." : "What it says about a thing: has carrier, gross weight.", text("labels", lang), "label"),
    thing,
    double ? h("p", { class: "ed-hint ed-whose" }, "The term ", h("a", { href: SOURCES.term.href(double[1]) }, V.label(double[1])), " is this value already. ",
      h("button", { class: "ed-btn link small", type: "button", onclick: () => askOneValue([double], () => go(pageHash(double[1]))) }, "Make it one…")) : null,
    sameName ? h("p", { class: "ed-hint ed-whose" }, "The same as the term's: it changes with it.") : null,
    field(isIndividual ? "Description" : "Definition", isClass ? "What every member of this class is." : isIndividual ? "What it is, if the name doesn't say." : "What the property means.", defined(lang, { long: true }), "definition"),
    whose(),
    isClass && !ro && own ? assistBox() : null,
    form.quotedFrom.length ? field(TITLES.quotedFrom, "The definition has the words of this source.", sourceList(form, ro, "quotedFrom"), "quotedFrom") : null,
    ro && !form.sources.length ? null : field(TITLES.source, isClass ? "Where does this definition come from? Leave it out when the term that it models already says it."
      : isIndividual ? "Where does this come from? A standard, a list, or what somebody told you." : "Where does this definition come from? A standard, a contract, or what somebody told you.",
      sourceList(form, ro, "sources", { quiet: true }), "sources"),
    field(TITLES.otherName, "Other names people use for it. Press Enter after each.", chips(form, lang, ro, "otherNames"), "otherNames"),
    field(TITLES.comment, "Notes for people who use it in data: how, and when not.", text("comments", lang, { long: true, rows: 2 }), "comments"),
    isClass || isIndividual ? field(TITLES.modelledTerm, isClass ? "The term in the vocabulary that this class puts into data. Its name and definition are a good start."
      : "The term in the vocabulary that names this one thing: the term Speedy Freight for the carrier Speedy Freight.", picker(form, "term", { single: true, ro, source: SOURCES.term }), "term") : null));

  if (isIndividual) {
    sections.push(...individualSections(form, ro, moduleField, field));
  } else if (isClass) {
    /** Their numbers change: a text with a mistake can't stay with its rule. */
    const readAgain = (kind) => form[kind === "rule" ? "rules" : kind].forEach((_, k) => unread(`${kind}-${k}`, null));
    const rulesBox = h("div", { class: "ed-rules", dataset: { field: "rules" } });
    const drawRules = () => rulesBox.replaceChildren(...form.rules.map((r, k) => expressionBox(form.rules, k, { ro, field: `rule-${k}`,
      remove: () => { readAgain("rule"); form.rules.splice(k, 1); drawRules(); markDirty(); } })));
    drawRules();
    const definedBox = h("div", { class: "ed-rules", dataset: { field: "defined" } });
    const drawDefined = () => definedBox.replaceChildren(...form.defined.flatMap((d, k) => (isUnder(d) ? [] : [expressionBox(form.defined, k, { ro, field: `defined-${k}`, what: "definition",
      remove: () => { readAgain("defined"); form.defined.splice(k, 1); drawDefined(); markDirty(); } })]))); // where its values are has a field of its own
    drawDefined();
    const inherited = inheritedRules(form.iri);
    const fromAbove = inherited.length ? h("div", { class: "ed-inherited" }, h("h3", {}, "From broader classes"),
      h("ul", {}, inherited.map(([owner, words]) => h("li", {}, words, h("span", { class: "muted small" }, " · from ", h("a", { href: itemHref(owner) }, O.name(owner))))))) : null;
    const switched = rulesSwitch(renderItemForm);
    const superclasses = picker(form, "superclasses", { ro, source: SUPERCLASS });
    const place = ro ? null : placeHelp(form, (k) => {
      if (!form.superclasses.includes(k)) form.superclasses.push(k);
      superclasses.redraw();
      markDirty();
    });
    if (asText()) sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Place, definition, rules and keys"), moduleField, switched, rulesTextField(form, ro), disjointGroups(form.iri), fromAbove));
    else sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Place among the classes"),
      moduleField, switched,
      field(TITLES.superclass, "Broader classes: every member of this class is also a member of these.", superclasses, "superclasses"),
      place,
      field(TITLES.equivalentClass, "Classes with exactly the same members, for example the same class in another ontology.", picker(form, "equivalent", { ro, source: SOURCES.class }), "equivalent"),
      field(TITLES.disjointClass, "Classes that can't share a member with this one: nothing is both.", picker(form, "disjoint", { ro, source: SOURCES.class }), "disjoint"),
      disjointGroups(form.iri),
      divisionsField(form, name)),
    h("section", { class: "ed-section" }, h("h2", {}, "Full definition (equivalent class)"),
      h("p", { class: "ed-hint" }, `What makes something ${an(name || "member")}, and nothing else: for example, "Vehicle and has driver: at least one Person". `
        + "A reasoner then counts everything that fits as a member, even if nobody said so."),
      definedBox,
      ro ? null : h("button", { class: "ed-btn", type: "button", onclick: () => { form.defined.push({ t: "and", items: [form.superclasses[0] || "", newRule()] }); drawDefined(); markDirty(); } }, "+ Add a full definition"),
      h("p", { class: "ed-hint", dataset: { mark: "and-or-not" } }, "What \"all of\", \"any of\" and \"not\" mean")),
    h("section", { class: "ed-section" }, h("h2", {}, "Rules"),
      h("p", { class: "ed-hint" }, `What is true of every ${name || "member"}: for example, "has shipper: exactly 1 Shipper".`),
      rulesBox,
      ro ? null : h("button", { class: "ed-btn", type: "button", onclick: () => { form.rules.push(newRule()); drawRules(); markDirty(); } }, "+ Add rule"),
      h("p", { class: "ed-hint", dataset: { mark: "some-only" } }, "The difference between \"at least one\" and \"only\""),
      fromAbove),
    h("section", { class: "ed-section" }, h("h2", {}, "Keys"), keysField(form, name)));
    if (form.checks) sections.push(checksSection(form, ro, name));
    if (form.iri || canWrite) sections.push(membersSection(form, ro, field, readAgain));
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
        S.datatypeChoices.map(([v, n]) => h("option", { value: v, selected: v === form.range }, n)),
        form.range && !S.datatypeChoices.some(([v]) => v === form.range) ? h("option", { value: form.range, selected: true }, O.name(form.range)) : null)
      : picker(form, "range", { single: true, ro, source: SOURCES.class });
    sections.push(h("section", { class: "ed-section" }, h("h2", {}, "How it is used"),
      moduleField,
      field(TITLES.domain, "The class that has this property, such as Shipment for \"has carrier\". Anything that has it counts as a member.", picker(form, "domain", { ro, source: SOURCES.class }), "domain"),
      field(TITLES.range, form.kind === "datatype" ? "The kind of value it holds: text, a number, a date."
        : "The class it links to, such as Carrier for \"has carrier\". Anything it links to counts as a member.", rangeControl, "range"),
      form.kind === "datatype" ? limitsBox : null,
      form.kind === "object" ? howManyField(form, ro) : null,
      h("fieldset", { class: "ed-checks", dataset: { field: "characteristics" } }, h("legend", {}, "Characteristics"),
        Object.entries(CHARACTERISTICS).filter(([k, c]) => c.kinds.includes(form.kind) && !(form.kind === "object" && HOW_MANY.includes(k))).map(([k, c]) => h("label", { class: "ed-check" },
          h("input", { type: "checkbox", checked: !!form.characteristics[k], disabled: ro, onchange: (e) => { form.characteristics[k] = e.target.checked; markDirty(); } }),
          h("span", {}, h("strong", {}, c.label), " ", h("span", { class: "ed-hint" }, `${c.means}${c.example || ""}.`))))),
      field(TITLES.superproperty, "Broader properties: whatever has this property also has these.", picker(form, "superproperties", { ro, source: SOURCES.property }), "superproperties"),
      form.kind === "object" ? field(TITLES.inverse, "The property that says the same, the other way round: \"carries\" for \"carried by\".", picker(form, "inverse", { single: true, ro, source: SOURCES.property }), "inverse") : null,
      field("Equivalent to", "Properties that mean exactly the same, for example in another ontology: whatever has one has the other.", picker(form, "sameProperties", { ro, source: SOURCES.property }), "sameProperties"),
      field("Disjoint with", "Properties that never link the same two things: \"parent of\" and \"married to\".", picker(form, "disjointProperties", { ro, source: SOURCES.property }), "disjointProperties"),
      form.kind === "object" ? chainsField(form) : null));
  }
  sections.push(usedBySection(form));
  if (others.length) {
    sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Other languages"),
      others.map((l) => h("div", { class: "ed-lang" }, h("h3", {}, l ? langName(l) : "Without a language"),
        h("div", { class: "ed-grid2" }, field(TITLES.name, "", text("labels", l)), field(TITLES.otherName, "", chips(form, l, ro, "otherNames"))),
        field(TITLES.definition, "", defined(l, { long: true, rows: 2 })),
        form.comments[l] ? field(TITLES.comment, "", text("comments", l, { long: true, rows: 2 })) : null))));
  }
  sections.push(h("section", { class: "ed-section" }, h("h2", {}, "Status"),
    field(TITLES.status, "", h("select", { disabled: ro, name: "status", onchange: (e) => { form.status = e.target.value; form.deprecated = form.status === "deprecated"; replaced.hidden = form.status !== "deprecated"; hint.textContent = statusHelp[form.status] || ""; markDirty(); } },
      form.status ? null : h("option", { value: "", selected: true }, "(none)"),
      Object.keys(S.statuses).map((k) => h("option", { value: k, selected: k === form.status }, k[0].toUpperCase() + k.slice(1)))), "status"),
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

  const page = `${isIndividual ? "i" : "o"}/${encodeURIComponent(editor.id)}.html`;
  const view = form.isNew ? null : h("a", { href: S.siteUrl ? S.siteUrl + page : "../" + page, target: "_blank", rel: "noopener", class: "small" }, "View on the website");
  $("#ed-content").replaceChildren(h("form", { class: "ed-form", onsubmit: (e) => { e.preventDefault(); saveWord(); } },
    form.isNew || form.kind !== "class" ? null : breadcrumbs(form.iri, (v) => (O.items.get(v)?.parents || []).filter((p) => O.items.has(p)), (v) => O.name(v), itemHref),
    kindLine(form.kind, viewWords(form.kind)),
    h("div", { class: "ed-form-title" }, h("h1", {}, form.isNew ? (isClass && form.term ? `New class for the term ${V.label(form.term)}` : `New ${what(form.kind)} in ${moduleTitle(form.module)}`) : name || editor.id), statusMark(form)),
    form.isNew ? null : ident(form.iri),
    h("p", { class: "ed-sub" }, form.isNew ? "Fill in at least a name; a definition helps everyone."
      : [moduleTitle(form.module), " · ", readLink(form.iri), view ? " · " : "", view]),
    isClass || isIndividual ? formTabs(form, name, ro) : null,
    liveSummary(),
    ...sections, detailsBox, effectsBox(consequences), problems,
    ro ? h("p", { class: "muted" }, B ? `You can't change this ${what(form.kind)} here.` : ["Viewing only. ", h("a", { href: "#signin" }, "Sign in"), " to make changes."])
      : h("div", { class: "ed-actions" }, ...saveButtons(saveBtn, saveWord),
        h("button", { class: "ed-btn", type: "button", onclick: discard }, form.isNew ? "Cancel" : "Undo changes"),
        form.isNew || !isClass ? null : h("button", { class: "ed-btn", type: "button", onclick: () => go(`newclass=${form.module}&under=${encodeURIComponent(editor.id)}`) }, "+ Narrower class"),
        form.isNew || !isClass ? null : h("button", { class: "ed-btn", type: "button", onclick: () => go(`newproperty=${form.module}&domain=${encodeURIComponent(editor.id)}`) }, "+ Property"),
        status,
        form.isNew ? null : moreMenu([
          ["deprecated", "withdrawn"].includes(O.items.get(form.iri)?.status) ? null : { label: "Change identifier…", run: askRename },
          isIndividual && !["deprecated", "withdrawn"].includes(form.status) ? { label: "Use a term instead…",
            run: () => askOneValue([[form.iri, termFor(V, O, form.iri)]], (plan) => go(pageHash(plan.done[0][1]))) } : null,
          { label: "Copy link", run: copyLink },
          { label: `Delete ${what(form.kind)}…`, run: askDeleteItem, danger: true }]))));
  foldSections($(".ed-form"), itemSummaries(form, others));
  addHelp($(".ed-form"), form.kind);
  trackVisits($(".ed-form"));
  updateFormState();
  renderTree();
}

/** An individual's form: the classes it is a member of, and its values (a property and a value per row).
 * Properties meant for its classes are offered first. */
function individualSections(form, ro, moduleField, field) {
  const rows = h("div", { class: "ed-values", dataset: { field: "values" } });
  const k = classIndex(O.g);
  const mine = () => new Set(form.types.flatMap((t) => k.up(t)));
  const suggested = () => O.sorted(O.properties().filter((p) => ["object", "datatype"].includes(p.kind)
    && O.g.objects({ t: "iri", v: p.iri }, NS.rdfs + "domain").some((d) => mine().has(d.v))
    && !form.values.some((x) => x.prop === p.iri)).map((p) => p.iri));
  const rangeOf = (prop) => (O.g.objects({ t: "iri", v: prop }, NS.rdfs + "range").find((o) => o.t === "iri") || {}).v || "";
  const valueControl = (x) => {
    const kind = O.items.get(x.prop)?.kind;
    if (kind === "object" || (x.o && x.o.t === "iri")) {
      const box = { v: x.o && x.o.t === "iri" ? x.o.v : "" };
      return picker(box, "v", { single: true, ro, source: SOURCES.individual, onchange: () => { x.o = box.v ? { t: "iri", v: box.v } : null; markDirty(); } });
    }
    const dt = (x.o && x.o.dt) || (rangeOf(x.prop) && O.isDatatype(rangeOf(x.prop)) && rangeOf(x.prop) !== NS.xsd + "string" ? rangeOf(x.prop) : "");
    const kindName = dt ? S.datatypeNames[dt] || dt.split("#").pop() : "text";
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
      h("button", { class: "ed-btn link", type: "button", onclick: () => { form.values.push({ prop: p, o: null }); draw(); markDirty(); } }, O.name(p))])] : []));
  };
  const hints = h("p", { class: "ed-hint" });
  draw();
  return [
    h("section", { class: "ed-section" }, h("h2", {}, "What it is"),
      moduleField,
      field("Is a", "The classes it is a member of: a carrier, a warehouse.", picker(form, "types", { ro, source: SOURCES.class, onchange: () => draw() }), "types"),
      field(TITLES.sameAs, "Other names for the same thing, such as the same individual in another dataset.", picker(form, "sameAs", { ro, source: SOURCES.individual }), "sameAs"),
      field(TITLES.differentFrom, "Individuals that are surely not this one, even if they look alike. Reasoners don't assume that two names mean two things.",
        picker(form, "differentFrom", { ro, source: SOURCES.individual }), "differentFrom")),
    h("section", { class: "ed-section" }, h("h2", {}, "Values"),
      h("p", { class: "ed-hint" }, "What is known about it: a property, and its value. A relationship links to another individual."),
      rows, hints,
      ro ? null : h("button", { class: "ed-btn", type: "button", onclick: () => { form.values.push({ prop: "", o: null }); draw(); markDirty(); } }, "+ Add value")),
  ];
}

const open = () => editor;
/** The problems of the open class or property. Errors that were already there before this change (in a
 * file written elsewhere) don't block saving: they are warnings, so people can still fix other things. */
export function ontoProblems(editor = open()) {
  const file = editor.form.isNew ? null : editor.file;
  const unread = Object.entries(editor.unread || {}).map(([field, { message, now }]) => ({ level: "error", field, message, now }));
  const problems = [...O.check(editor.form, editor.id, file), ...(editor.form.checks ? SHP.check(editor.form.checks, O) : [])];
  if (!editor.original) return [...unread, ...atTheText(problems, editor)];
  if (!editor.before) editor.before = new Set(O.check(editor.original, editor.id, file).filter((p) => p.level === "error").map((p) => p.message));
  return [...unread, ...atTheText(problems.map((p) => (p.level === "error" && editor.before.has(p.message)
    ? { ...p, level: "warning", message: `${p.message} (This was already so before your change.)` } : p)), editor)];
}

/** Groups of classes that never overlap (owl:AllDisjointClasses in a module's _ontology.ttl) with `v` in them. */
function disjointGroups(v) {
  if (!v) return null;
  const groups = [];
  for (const x of O.g.subjects(NS.rdf + "type", { t: "iri", v: NS.owl + "AllDisjointClasses" })) {
    for (const m of O.g.objects(x, NS.owl + "members")) {
      const members = O.g.list(m).filter((c) => c.t === "iri").map((c) => c.v);
      if (members.includes(v)) groups.push(members.filter((c) => c !== v));
    }
  }
  return groups.length ? h("p", { class: "ed-hint" }, "Also disjoint, in a group of classes written in the module's _ontology.ttl: ",
    groups.map((g, i) => [i ? "; " : "", g.map((c, j) => [j ? ", " : "", itemHref(c) ? h("a", { href: itemHref(c) }, O.name(c)) : O.name(c)])])) : null;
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
      h("div", { class: key === "chains" ? "ed-chain" : null }, picker(form[key], k, { ro: editor.readOnly, repeat, source, onchange: () => { update(); markDirty(); } })),
      h("div", { class: "ed-expr-foot" }, words, editor.readOnly ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": `Remove ${what}`,
        onclick: () => { form[key].splice(k, 1); draw(); markDirty(); } }, "Remove")));
  }));
  draw();
  return h("div", { class: "ed-field", dataset: { field: key } }, h("span", {}, label), h("span", { class: "ed-hint" }, hint),
    box, form[key].length || editor.readOnly ? null : empty ? h("span", { class: "muted small" }, empty) : null,
    editor.readOnly ? null : h("button", { class: "ed-btn", type: "button", onclick: () => { form[key].push([]); draw(); markDirty(); } }, add));
}

/** Property chains (owl:propertyChainAxiom). "has vehicle, then has driver" for "has driver of shipment" says: if a
 * shipment has a vehicle, and that vehicle has a driver, the shipment has that driver too. */
function chainsField(form) {
  const name = (form.labels[S.defaultLanguage] || "").trim() || "this property";
  const L = (i) => String.fromCharCode(65 + i);
  return listsField(form, "chains", { label: "Property chain", what: "chain", add: "+ Add a chain", source: SOURCES.property, repeat: true,
    hint: "Properties one after the other that imply this one: \"has vehicle\", then \"has driver\" gives a shipment's driver.",
    say: (chain) => (chain.length < 2 ? "Choose two or more properties, in order."
      : `Means: if A ${chain.map((p, i) => `${i ? `, and ${L(i)} ` : ""}${O.name(p)} ${L(i + 1)}`).join("")}, then A ${name} ${L(chain.length)}.`) });
}

/** Keys (owl:hasKey). */
function keysField(form, name) {
  return listsField(form, "keys", { label: TITLES.key, what: "key", add: "+ Add a key", source: SOURCES.property,
    hint: "Properties whose values together identify a member: two members with the same values are the same thing.",
    say: (key) => (!key.length ? "Choose one or more properties." : `Means: no two different ${name || "members"}s have the same ${key.map((p) => O.name(p)).join(" and ")}.`) });
}

/** A disjoint union (owl:disjointUnionOf). */
function divisionsField(form, name) {
  return listsField(form, "divisions", { label: "Disjoint union of", what: "division", add: "+ Divide into kinds", source: SOURCES.class,
    hint: "Kinds that together make up this class, without overlap: every member is exactly one of them.",
    say: (parts) => (parts.length < 2 ? "Choose two or more classes."
      : `Means: every ${name || "member"} is exactly one of ${parts.map((c) => O.name(c)).join(", ")}; each of them is a kind of ${name || "this class"}.`) });
}

/** What saving a class, property or individual says: the message of the change, and what is said after it. */
function savedWords(x, changes, both) {
  const { form, original, id } = x;
  const name = form.labels[S.defaultLanguage] || id, kind = what(form.kind), the = both ? `the ${kind} ` : "";
  if (form.isNew) return { moved: true, message: `Add ${kind} "${name}"`, said: `Added ${the}"${name}".` };
  const moved = form.module !== form.home;
  const fields = changedFields(original, form).filter((f) => !(moved && f === "module"));
  return { moved, message: moved ? `Move ${kind} "${name}" to ${moduleTitle(form.module)}${fields.length ? ` and change ${fields.join(", ")}` : ""}` : `Change ${fields.join(", ") || "details"} of ${kind} "${name}"`,
    said: moved ? `Moved ${the}"${name}" to ${moduleTitle(form.module)}.` : `Saved ${the}"${name}".` };
}

async function askDeleteItem() {
  if (!editor || editor.form.isNew) return;
  if (editor.dirty) return saveFirst();
  const item = O.items.get(editor.form.iri);
  const name = O.name(item.iri);
  const dlg = $("#ed-dialog");
  const close = (label) => h("button", { class: "ed-btn", type: "button", onclick: () => dlg.close() }, label);
  let verdict, original;
  try {
    original = await B.original(item.path);
    verdict = dataVerdict(item.iri, name) || O.deletable(item, [...snapshotFiles.values(), ...(original ? [original.text] : [])]);
  } catch (e) {
    return failed(`Could not check the ${what(item.kind)}`, e);
  }
  if (!verdict.ok) {
    dlg.replaceChildren(h("h2", {}, `"${name}" can't be deleted`), h("p", {}, verdict.reason),
      h("p", { class: "small muted" }, "Only classes and properties that were never approved, and that nothing else and no data refers to, can be deleted."),
      h("div", { class: "ed-actions" }, close("Close")));
  } else {
    const del = h("button", { class: "ed-btn primary danger", type: "button", onclick: async () => {
      del.disabled = true;
      try {
        const changes = O.deletion(item, editor.file);
        await B.commit(changes, `Delete ${what(item.kind)} "${name}"`);
        for (const c of changes) V.setFile(c.path, c.text);
        dlg.close();
        setState({ editor: null });
        await refreshChanges();
        toast(`Deleted "${name}".`);
        go(`onto=${item.module}`);
      } catch (e) {
        dlg.close();
        failed("Could not delete", e);
        if (e instanceof ConflictError) openItem(item.iri);
      }
    } }, "Delete");
    dlg.replaceChildren(h("h2", {}, `Delete "${name}"?`),
      h("p", {}, !original ? "It is new in your changes, so this removes it completely."
        : B.kind === "github" ? "It is removed in your changes. Until they are accepted, Undo in Your changes brings it back."
        : "Its file is removed from your project folder. Until you commit, Undo in Your changes brings it back."),
      h("div", { class: "ed-actions" }, del, close("Cancel")));
  }
  if (!dlg.open) dlg.showModal();
}
