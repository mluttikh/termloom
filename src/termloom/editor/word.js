// A word that is a term and a class (or one particular thing) has two forms and one Save (saveword.js). A form with changes that somebody leaves for
// the word's other view is kept (`parked`, state.js) until it is saved or undone. What a term and a class do differently is on the form
// itself (`editor`): kind, changes(), words(), problemsOf(), path(), key().

import { followed } from "./follow.js";
import { classId } from "./ontology.js";
import { editor, O, parked, S, setState, V } from "./state.js";
import { NS } from "./turtle.js";

const CONCEPT_LINK = NS.dcterms + "subject";

/** A kept form that fits, to open again as it was left; null when there is none. */
export function takeBack(fits) {
  const view = parked.find(fits);
  if (!view) return null;
  setState({ parked: parked.filter((x) => x !== view) });
  return view;
}

/** The names and definitions of term `t` as they are now, also when its form isn't saved yet: {labels, definitions}. */
export function termTexts(t) {
  const open = [editor, ...parked].find((x) => x && x.kind === "term" && x.form.iri === t);
  const at = V.terms.get(t);
  const form = open ? open.form : at ? V.toForm(t, V.files.get(at.path).triples, at.module) : { labels: {}, definitions: {} };
  return { labels: { ...form.labels }, definitions: { ...form.definitions } };
}

/** Give the form of a class or individual (`view`) the name and definition of its term as they are now, where it had those of the term, so
 * that both views say the same before anything is saved. The same rule as follow.js has for the files. */
export function follow(view) {
  const { form, original } = view;
  if (!["class", "individual"].includes(form.kind) || !form.term) return;
  const now = termTexts(form.term);
  if (view.theirs?.term !== form.term) { // just opened, or another term was chosen: what the files say
    const t = V.terms.get(form.term);
    const saved = t ? V.toForm(form.term, V.files.get(t.path).triples, t.module) : now;
    view.theirs = { term: form.term, labels: { ...saved.labels }, definitions: { ...saved.definitions } };
  }
  const name = form.labels[S.defaultLanguage];
  for (const key of ["labels", "definitions"]) {
    if (key === "definitions" && form.ownDefinition) continue;
    for (const f of original ? [form, original] : [form]) f[key] = followed(f[key], view.theirs[key], now[key]);
  }
  view.theirs = { term: form.term, ...now };
  if (form.kind === "class" && form.isNew && !view.idTouched && form.labels[S.defaultLanguage] !== name) view.id = classId(form.labels[S.defaultLanguage] || "");
}

/** The file changes that save these forms, [{path, text, sha?}]: the term's first, then the class's, which has the last word
 * on its own file. */
export function wordChanges(list) {
  const all = [];
  const put = (changes) => { for (const c of changes) { const i = all.findIndex((x) => x.path === c.path); if (i < 0) all.push(c); else all[i] = c; } };
  for (const x of list) if (x.kind === "term") put(x.changes(x, x.form));
  for (const x of list) {
    if (x.kind === "term") continue;
    follow(x);
    const made = list.find((t) => t.kind === "term" && t.form.isNew && t.form.forClass === x.form.iri && x.form.iri); // the term made for it
    // Its term goes to another module, and takes it along (formview.js alongWith).
    const t = list.find((y) => y.kind === "term" && !y.form.isNew && y.form.iri === x.form.term && y.form.module !== y.form.home && !y.classesStay);
    const form = t && !x.form.isNew && x.form.module === x.form.home ? { ...x.form, module: t.form.module } : x.form;
    put(V.asIf([...all], () => x.changes(x, made ? { ...form, term: S.baseIri + (made.id || "new") } : form)));
  }
  return all;
}

/** The keys that the address `hash` is about, as a term or a class with those on the other side: a set. Empty for other pages. */
export function wordAt(hash) {
  const p = new URLSearchParams(hash.replace(/\+/g, "%2B"));
  const term = (id) => (id && (V.terms.get(S.baseIri + id) || V.terms.get(id))?.iri) || "";
  const item = (id, ns = S.ontologyNs) => (id && (O.items.get(ns + id) || O.items.get(id))?.iri) || "";
  const t = term(p.get("term") || p.get("noclass")), c = item((p.has("newclass") ? "" : p.get("class")) || p.get("noterm") || p.get("for")) || item(p.get("individual"), S.individualsNs);
  return { term: t, cls: c };
}

const linked = (term, cls) => O.g.objects({ t: "iri", v: cls }, CONCEPT_LINK).some((o) => o.v === term);

/** Whether the address `to` is another view of the word at `from`, so that unsaved changes can stay. Not when the term and
 * the class are in one file: each form writes its whole file. */
export function sameWord(from, to) {
  const a = wordAt(from), b = wordAt(to);
  const path = (v) => (V.terms.get(v) || O.items.get(v))?.path;
  const pair = (term, cls) => !!term && !!cls && linked(term, cls) && path(term) !== path(cls);
  return (!!a.term && a.term === b.term) || (!!a.cls && a.cls === b.cls) || pair(a.term, b.cls) || pair(b.term, a.cls);
}

/** Keep the open form, which has changes, while another view of its word opens. */
export function keepOpen(hash) {
  if (!editor?.dirty) return;
  editor.at = /^(term|class|individual)=/.test(hash) ? `${hash.replace(/&(edit|read)\b.*$/, "")}&edit` : hash;
  setState({ parked: [...parked, editor] });
}
