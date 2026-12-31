// The two views of a word in the editor: The term and The class, or The term and one particular thing ("The company"), as on
// the website (twoviews.js says how they belong together). The tabs at the top of a term's or class's form, and what a view shows when there is no term or class yet.

import { an } from "./fields.js";
import { go, itemHref, pageHash, renderTree } from "./nav.js";
import { curie, PAGE_KINDS } from "./page.js";
import { helpLink, renderMessage } from "./parts.js";
import { essentials } from "./prefs.js";
import { saveStatus, unsavedWords } from "./saving.js";
import { canWrite, editor, hasOntology, moduleTitle, O, parked, V } from "./state.js";
import { classesAbove, linkedWith, termsAbove, VIEW_WORDS, viewWord } from "./twoviews.js";
import { $, h, toast } from "./ui.js";

const nameOf = (v) => (V.terms.has(v) ? V.label(v) : O.name(v));
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const other = (kind) => (kind === "term" ? "class" : "term");
const idOf = (v) => (V.terms.get(v) || O.items.get(v)).id;

/** What the view is about, for the line above the name: "Term: what people mean by this word". */
export const viewWords = (kind) => (VIEW_WORDS[kind] ? h("span", { class: "ed-kind-means" }, `: ${VIEW_WORDS[kind]}`) : null);

async function copyIdentifier(v) {
  try { await navigator.clipboard.writeText(v); toast("Copied."); } catch { toast(v); }
}

/** The identifier under a name, short, with a button that copies the whole of it. */
export const ident = (v) => h("p", { class: "ed-ident" }, h("code", {}, curie(V, v)),
  h("button", { type: "button", class: "ed-btn link small", title: "Copy the full identifier", "aria-label": "Copy the full identifier",
    onclick: () => copyIdentifier(v) }, "Copy"));

/** What kind of thing the form is about, as the first word of the line under its name (its explanation goes with it: formhelp.js). */
export const kindWord = (kind) => h("span", { class: "ed-kind", title: VIEW_WORDS[kind] || null }, PAGE_KINDS[kind] || "Property");

/** What More actions has for each form: its identifier, and its page on the website. */
export const aboutActions = (v, url) => [{ label: "Copy the identifier", run: () => copyIdentifier(v) },
  { label: "View on the website", run: () => { window.open(url, "_blank", "noopener"); } }];

/**
 * The tabs of a word: The term and The class, or the thing. `kind` is the view that is open, `name` its name and `linked` the keys on
 * the other side. `add` is the address where the other one can be made, if it can. null when there is only one view.
 */
export function viewTabs(kind, name, linked, add = "", word = kind) {
  if (!linked.length && !add) return null;
  const plain = linked.length === 1 && same(nameOf(linked[0]), name); // the same word: no need to say which
  const here = h("a", { class: "on", "aria-current": "page", href: location.hash, onclick: (e) => e.preventDefault() }, `The ${word}`, openDot());
  const there = linked.map((v) => h("a", { href: `#${pageHash(v)}&edit` }, `The ${viewWord(O, v)}${plain ? "" : ` ${nameOf(v)}`}`, parked.some((x) => x.form.iri === v) ? dot() : null));
  const made = parked.find((x) => x.form.isNew); // begun, and not saved yet
  if (made) there.push(h("a", { href: `#${made.at}` }, `The ${other(kind)}`, dot()));
  else if (!linked.length) there.push(h("a", { href: `#${add}`, class: "ed-view-add", title: `${name || "This word"} has no ${other(kind)} yet` }, `+ The ${other(kind)}`));
  return h("nav", { class: "ed-viewswitch ed-word-views", "aria-label": "Views of this word" }, kind === "term" ? [here, ...there] : [...there, here]);
}

/** A dot on the tab of a view with changes that aren't saved. */
const dot = () => h("span", { class: "ed-dot s-draft ed-tab-dot", role: "img", "aria-label": "not saved", title: "Changes that aren't saved yet" });
/** The one on the open view's tab, which follows the typing (formview.js updateFormState). */
function openDot() {
  if (!editor) return null;
  editor.dotEl = dot();
  editor.dotEl.hidden = !editor.dirty;
  return editor.dotEl;
}

/** The tabs on the form of a term, class or individual (formview.js): `ro` when it can't be changed. A term offers a class only in a
 * module with an ontology, and in Full view. */
export function formTabs(form, name, ro) {
  const kind = VIEW_WORDS[form.kind] ? form.kind : "term";
  if (kind === "individual") return form.isNew ? null : viewTabs(kind, nameOf(form.iri), linkedWith(V, O, kind, form.iri), "", viewWord(O, form.iri));
  if (form.isNew) { // made from the other view: the way back to it
    const from = kind === "class" ? form.term : form.forClass;
    return from ? viewTabs(kind, name, [from]) : null;
  }
  const may = canWrite && !ro && !["deprecated", "withdrawn"].includes(form.status) && (kind === "class" || (hasOntology(form.module) && !essentials()));
  return viewTabs(kind, nameOf(form.iri), linkedWith(V, O, kind, form.iri), may ? `no${other(kind)}=${encodeURIComponent(idOf(form.iri))}` : "");
}

/** The view that isn't there: a term without a class (`missing` is "class"), or a class without a term. It says when to make
 * one, and starts it; the file is only made when the new form is saved. */
export function renderMissing(missing, v) {
  const kind = other(missing), name = nameOf(v), item = V.terms.get(v) || O.items.get(v);
  const [there] = linkedWith(V, O, kind, v);
  if (there) return location.replace(`#${pageHash(there)}&edit`); // made in the meantime
  if (!canWrite) return renderMessage(`"${name}" has no ${missing}`, "Sign in to make one.");
  renderTree();
  if (parked.length) saveStatus(unsavedWords());
  const isClass = missing === "class";
  const above = isClass ? classesAbove(V, O, v) : termsAbove(V, O, v);
  const up = above.map((k, i) => [i ? " and " : "", h("a", { href: isClass ? itemHref(k) : `#${pageHash(k)}` }, nameOf(k))]).flat();
  const things = isClass ? O.individuals().filter((i) => i.term === v) : [];
  const start = isClass ? `newclass=${encodeURIComponent(item.module)}&term=${encodeURIComponent(item.id)}` : `new=${encodeURIComponent(item.module)}&for=${encodeURIComponent(item.id)}`;
  $("#ed-content").replaceChildren(h("div", { class: "ed-missing" },
    h("p", { class: "ed-kind" }, isClass ? "Class" : "Term", viewWords(missing)),
    h("div", { class: "ed-form-title" }, h("h1", {}, name)),
    h("p", { class: "ed-sub" }, moduleTitle(item.module)),
    viewTabsMissing(missing, v),
    h("section", { class: "ed-section" },
      h("h2", {}, `${name} has no ${missing}`, helpLink("In the ontology")),
      h("p", {}, isClass ? "Most words don't need one. Make a class when data has to describe such things: which properties they have, and what is always true of them."
        : "So people don't find it among the words. Make a term when they use this word, or could misread it."),
      things.length ? h("p", {}, things.length > 1 ? "It is already in the ontology as individuals: " : "It is already in the ontology as an individual, one particular thing: ",
        things.flatMap((i, n) => [n ? ", " : "", h("a", { href: itemHref(i.iri) }, O.name(i.iri))]), ". For a value that you pick from a list, that is enough.") : null,
      h("p", { class: "muted" }, `It starts with the name and definition of the ${kind}`, up.length ? [`, below the ${missing} `, ...up, "."] : ".",
        isClass && up.length ? ` Keep it there only if every ${name} is ${above.map((k) => an(nameOf(k))).join(" and ")}.` : ""),
      h("p", {}, h("button", { type: "button", class: "ed-btn primary", onclick: () => go(start) }, `Make the ${missing}`)),
      h("p", { class: "muted small" }, parked.length ? `Your changes to the ${kind} are kept, and saved together with it.` : "Nothing is saved until you save its form."))));
}

/** The tabs above the view that isn't there. */
function viewTabsMissing(missing, v) {
  const tabs = viewTabs(missing, nameOf(v), [v]);
  tabs.querySelector(".on").classList.add("ed-view-add");
  return tabs;
}
