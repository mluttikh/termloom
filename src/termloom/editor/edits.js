// Named edits: a change to a term as data, such as { edit: "rename", term, lang: "en", to: "Load pallet" }. A suggestion
// from the website, an issue, an AI draft and an AI assistant's proposal all become edits, and are made here, on the
// term's form (model.js toForm, applyForm): the file is the same as when someone types the change in the editor.
//
//   rename        lang, to, from, keepOldName                  a new name; "" removes a translation. The old one stays as
//                                                              another name: in the main language unless keepOldName is
//                                                              false, in another only when it is true
//   setText       field, lang, to, from                        the text of a field with one per language; "" removes it.
//                                                              `from`: the one it replaces, when a term has more
//   addText       field, lang, text                            one of a list: another name, an example, a source (which
//   removeText                                                 has no language), an expert (@name)
//   addLink       field, to                                    a broader or related term
//   removeLink
//   move          to: [terms]                                  its broader terms, all of them; [] makes it a top term
//   setList       field, lang, to: [values]                    all the values of a field, as a spreadsheet's cell lists them
//   setStatus     to                                           "draft", "approved", ...
//   setGroups     to: [groups]                                 the groups it is in, all of them (in the groups' own files)
//   addTerm       module, name, definition, otherNames,        a new draft term; it has no `term`. `id`: its identifier,
//                 example, source, broader: [terms], id        when not from its name
//
// `term`, and the `to` of links and moves, are IRIs; `field` is an id of fields.js. The files stay the record: a list of
// edits says how to change them, and is never kept instead. Pure, without the DOM; Python runs it in V8 (forpython.js).
import { schemeIri } from "./modules.js";
import { NS, compareStrings } from "./turtle.js";
import { LINK_KINDS, slugify, textsOf } from "./model.js";
import { handle as expertHandle, iriOf as expertIri } from "./experts.js";
import { followTerms } from "./follow.js";
import { setMember } from "./groups.js";
import { typedSource } from "./sourcefiles.js";
import { SOURCE_FIELDS, TITLES, fieldNamed, labelOf, propertyOf, withArticle } from "./fields.js";

const RELATED = NS.skos + "related";
const STATUS = NS.adms + "status";
const isWebAddress = (s) => /^https?:\/\/\S+$/.test(s);
const isSource = (field) => SOURCE_FIELDS.includes(field);
const onOneLine = (s) => s.split(/\s+/).filter(Boolean).join(" ");
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

const namesOf = (form, lang) => [...textsOf(form, "labels", lang), ...(form.synonyms[lang] || []), ...(form.searchNames[lang] || [])];
/** Put `text`, one of the texts a term has in a field with one per language, in the field itself. */
function takeFirst(form, key, lang, text) {
  const all = textsOf(form, key, lang);
  if (all.includes(text)) [form[key][lang], form.extra[key][lang]] = [text, all.filter((x) => x !== text)];
}

/** An edit that can't be made; the message is for the person who asked for it. `editable`: whether other words in the
 * suggestion could make it work. */
export class EditError extends Error {
  constructor(message, editable = true) {
    super(message);
    this.editable = editable;
    /** @type {number | undefined} its place in a list of edits (scriptedits.js) */
    this.at = undefined;
  }
}

/** The files being changed: read from V the first time, then kept here. */
export class Draft {
  constructor(V) {
    this.V = V;
    this.files = new Map(); // path -> triples
    this.prefixes = new Map();
  }

  get(path) {
    if (!this.files.has(path)) {
      const f = this.V.files.get(path);
      this.files.set(path, f ? [...f.triples] : []);
      this.prefixes.set(path, f ? f.prefixes : {});
    }
    return this.files.get(path);
  }

  set(path, triples, prefixes = null) {
    this.get(path);
    this.files.set(path, triples);
    if (prefixes) this.prefixes.set(path, prefixes);
  }

  /** The changes, for the files whose text changed, and the classes that have the definition of a term in them (follow.js). */
  changes() {
    const out = [];
    for (const [path, triples] of this.files) {
      const before = this.V.files.get(path);
      const text = triples.length ? this.V.write(triples, this.prefixes.get(path)) : null;
      if (text !== (before ? before.text : null)) out.push({ path, text });
    }
    return followTerms(this.V, out);
  }
}

// -- making edits ------------------------------------------------------------------------------------

/** Makes edits, one after the other: each sees what the earlier ones did. `loops`: a term may go under one below it,
 * because a later edit may move that one; the caller checks the hierarchy at the end. */
export class Edits {
  constructor(V, { loops = false } = {}) {
    this.V = V;
    this.loops = loops;
    this.added = new Map(); // the terms that addTerm made: IRI -> { iri, path, module }
    this.draft = new Draft(V);
    this.lang = V.s.defaultLanguage;
  }

  /** Make `edit`. Returns it with what it replaced (`from`), or null when the term already is so. Throws an EditError. */
  apply(edit) {
    if (edit.edit === "addTerm") return this.addTerm(edit);
    const make = { rename: this.rename, setText: this.setText, addText: this.addText, removeText: this.removeText,
      addLink: this.addLink, removeLink: this.removeLink, move: this.move,
      setList: this.setList, setStatus: this.setStatus, setGroups: this.setGroups }[edit.edit];
    if (!make) throw new EditError(`There is no edit called '${edit.edit}'.`, false);
    const t = this.V.terms.get(edit.term) || this.added.get(edit.term);
    if (!t) throw new EditError("The term's file can't be found.");
    if (this.V.files.get(t.path)?.error) throw new EditError(`${t.path} can't be read: ${this.V.files.get(t.path).error}`, false);
    const triples = this.draft.get(t.path);
    const module = t.module || this.moduleOf(t.iri, triples);
    const read = () => this.V.toForm(t.iri, triples, module);
    const made = make.call(this, read(), edit, read());
    if (!made) return null;
    this.draft.set(t.path, this.V.applyForm(this.draft.get(t.path), made.form));
    return made.edit;
  }

  changes() { return this.draft.changes(); }

  /** The module of a term whose file is in no module's folder: the one it says it is in. */
  moduleOf(term, triples) {
    const said = new Set(triples.filter(([s, p]) => s.v === term && p.v === NS.skos + "inScheme").map(([, , o]) => o.v));
    const found = this.V.s.modules.find((m) => said.has(schemeIri(this.V.s, m)));
    if (!found) throw new EditError("The term's file isn't in the folder of a module.", false);
    return found.id;
  }

  rename(form, edit, before) {
    const { lang, to } = edit;
    for (const x of edit.from ? [form, before] : []) takeFirst(x, "labels", lang, edit.from);
    const from = form.labels[lang] || "";
    if (!to && lang === this.lang) throw new EditError("the name in the main language can't be removed, only changed.");
    if (from === to) return null;
    form.labels[lang] = to;
    const next = this.V.renamed(form, before, { keepOldName: edit.keepOldName !== false });
    if (edit.keepOldName && lang !== this.lang && from && !namesOf(next, lang).some((x) => same(x, from))) (next.synonyms[lang] ||= []).push(from);
    const kept = (next.synonyms[lang] || []).some((x) => x === from) && !(before.synonyms[lang] || []).includes(from);
    return { form: next, edit: { ...edit, from, keepOldName: kept } };
  }

  setText(form, edit) {
    const { field, lang, to } = edit;
    const f = fieldNamed(field), key = f.form;
    const first = form[key][lang] || "", others = form.extra[key][lang] || [];
    const from = edit.from || first;
    if (from === to) return null;
    if (from === first) form[key][lang] = to;
    else if (others.includes(from)) form.extra[key][lang] = others.map((x) => (x === from ? to : x));
    else throw new EditError(`The term has no ${f.one} "${from}".`);
    return { form, edit: { ...edit, from } };
  }

  addText(form, edit) {
    const { field, lang = "" } = edit;
    let text = edit.text;
    if (isSource(field)) { // a web address is a link; a text has no language (a title, a standard)
      const have = form[fieldNamed(field).form];
      if (have.some((x) => same(x.value, text))) return null;
      have.push(typedSource(this.V.s, text));
    } else if (field === "expert") {
      text = this.expert(text);
      if (form.experts.includes(text)) return null;
      form.experts.push(text);
    } else {
      const key = fieldNamed(field).form;
      // Another name isn't the name too, and a search-only name isn't one that readers see.
      const have = [...(form[key][lang] || []), ...(field === "otherName" ? textsOf(form, "labels", lang) : field === "searchName" ? namesOf(form, lang) : [])];
      if (have.some((x) => same(x, text))) return null;
      (form[key][lang] ||= []).push(text);
    }
    return { form, edit: { ...edit, text } };
  }

  removeText(form, edit) {
    const { field, lang = "" } = edit;
    const name = this.V.label(edit.term);
    if (field === "expert") {
      const who = this.expert(edit.text);
      if (!form.experts.includes(who)) throw new EditError(`${edit.text} isn't an expert of ${name}.`);
      form.experts = form.experts.filter((x) => x !== who);
      return { form, edit: { ...edit, text: who } };
    }
    if (isSource(field)) {
      const f = fieldNamed(field), left = form[f.form].filter((x) => !same(x.value, edit.text));
      if (left.length === form[f.form].length) throw new EditError(`${name} has no ${f.one} "${edit.text}".`);
      form[f.form] = left;
      return { form, edit };
    }
    const f = fieldNamed(field), have = form[f.form][lang] || [];
    const left = have.filter((x) => !same(x, edit.text));
    if (left.length === have.length) throw new EditError(`${name} has no ${f.one} "${edit.text}" in '${lang}'.`);
    form[f.form][lang] = left;
    return { form, edit };
  }

  /** An expert as the form has it (@name), from what someone wrote. */
  expert(text) {
    const who = expertIri(text, this.V.s.githubWeb);
    if (!who) throw new EditError(`'${text}' isn't a GitHub user or team. Write @name.`);
    return expertHandle(who, this.V.s.githubWeb);
  }

  addLink(form, edit) {
    const { field, term, to } = edit;
    if (field === "broader") this.checkPlace(term, to);
    else if (to === term) throw new EditError(`'${this.V.label(to)}' is the term itself.`);
    if (form[field].includes(to) || (field === "related" && this.saysRelated(to, term))) return null;
    form[field].push(to);
    return { form, edit };
  }

  removeLink(form, edit) {
    const { field, term, to } = edit;
    const other = field === "related" && this.saysRelated(to, term); // the other term's file may say so, or both
    if (!form[field].includes(to) && !other) throw new EditError(`'${this.V.label(to)}' isn't ${withArticle(fieldNamed(field))} of ${this.V.label(term)}.`);
    if (other) this.draft.set(other, this.draft.get(other).filter(([s, p, o]) => !(s.v === to && p.v === RELATED && o.v === term)));
    form[field] = form[field].filter((x) => x !== to);
    return { form, edit };
  }

  move(form, edit) {
    for (const x of edit.to) this.checkPlace(edit.term, x);
    const from = form.broader;
    if (from.length === edit.to.length && from.every((x) => edit.to.includes(x))) return null;
    form.broader = [...new Set(edit.to)];
    return { form, edit: { ...edit, from } };
  }

  /** Values that stay are left as they are written in the file: a cell has a text of several lines on one. */
  setList(form, edit) {
    const { field, lang = "" } = edit, f = fieldNamed(field), key = f.form;
    const to = [...new Set(field === "expert" ? edit.to.map((x) => this.expert(x)) : edit.to)];
    const list = (have, shown = (x) => x) => [...have.filter((x) => to.includes(shown(x))), ...to.filter((x) => !have.some((y) => shown(y) === x))];
    let from;
    if (isSource(field)) { // a text in another language isn't in the cell
      const shown = (x) => x.iri || ["", this.lang].includes(x.lang);
      from = form[key].filter(shown).map((x) => x.value);
      form[key] = [...form[key].filter((x) => !shown(x) || to.includes(onOneLine(x.value))),
        ...to.filter((x) => !from.some((y) => onOneLine(y) === x)).map((x) => typedSource(this.V.s, x))];
    } else if (propertyOf(f) in LINK_KINDS) { // a page about it, or the same thing in another vocabulary
      const kind = propertyOf(f), links = form.links.filter((x) => x.kind === kind);
      from = links.map((x) => x.url);
      form.links = [...form.links.filter((x) => x.kind !== kind), ...to.map((url) => ({ kind, url }))];
    } else if (field === "code") { // { code, system }
      from = form.codes;
      form.codes = edit.to;
    } else if (f.perLanguage) {
      from = [form[key][lang], ...(form.extra[key][lang] || [])].filter(Boolean);
      const [first = "", ...others] = list(from, onOneLine);
      form[key][lang] = first;
      form.extra[key][lang] = others;
    } else if (f.text) {
      from = form[key][lang] || [];
      form[key][lang] = f.sheet?.cell === "names" ? to : list(from, onOneLine);
    } else {
      from = form[key];
      form[key] = to;
    }
    return { form, edit: { ...edit, from } };
  }

  setStatus(form, edit, before) {
    form.status = edit.to;
    form.kept = form.kept.filter(([, p]) => p.v !== STATUS); // a second status
    return { form, edit: { ...edit, from: before.status } };
  }

  setGroups(form, edit) {
    const { term, to } = edit, from = this.V.groupsHolding(term);
    for (const g of [...new Set([...from, ...to])].filter((x) => from.includes(x) !== to.includes(x)).sort(compareStrings)) {
      const path = this.V.groups.get(g).path;
      const next = setMember(this.draft.get(path), g, term, to.includes(g));
      if (next) this.draft.set(path, next);
    }
    return { form, edit: { ...edit, from } };
  }

  checkPlace(term, parent) {
    if (this.loops && parent !== term) return;
    if (parent !== term && !this.V.ancestors(parent).has(term)) return;
    throw new EditError(`'${this.V.label(parent)}' is ${parent === term ? "the term itself" : "below this term"}; putting the term under it would make a loop.`);
  }

  /** The file in which `a` says that it is related to `b`, or "". */
  saysRelated(a, b) {
    const t = this.V.terms.get(a);
    return t && this.draft.get(t.path).some(([s, p, o]) => s.v === a && p.v === RELATED && o.v === b) ? t.path : "";
  }

  addTerm(edit) {
    const V = this.V, lang = this.lang;
    const id = edit.id || slugify(edit.name);
    const [twin] = [...V.termIds.get(id.toLowerCase())];
    if (twin) throw new EditError(`There is already a term with the identifier '${V.terms.get(twin).id}'. Is it the same term?`);
    if (V.s.modules.some((m) => m.id === id)) throw new EditError(`There is a module with the identifier '${id}': the term's web address would be the same. Choose another identifier.`);
    const named = !edit.id && [...V.terms.values()].find((t) => Object.values(t.labels).some((x) => same(x, edit.name)));
    if (named) throw new EditError(`There is already a term called '${edit.name}' (${curie(V, named.iri)}).`);
    const path = V.pathFor(edit.module, id);
    if (this.draft.files.has(path) || [...V.lowerPaths.get(path.toLowerCase())].length) {
      throw new EditError(`The file ${path} already exists and holds other terms, so the new term can't get its own file. `
        + "Run 'termloom check --only tidy --fix' in the repository first, or add the term by hand.", false);
    }
    const form = V.newForm(edit.module, edit.broader || []);
    form.iri = V.s.baseIri + id;
    form.labels[lang] = edit.name;
    form.definitions[lang] = edit.definition || "";
    form.synonyms[lang] = [];
    for (const x of edit.otherNames || []) if (![edit.name, ...form.synonyms[lang]].some((y) => same(x, y))) form.synonyms[lang].push(x);
    if (edit.example) form.examples[lang] = [edit.example];
    if (edit.source) form.sources = [typedSource(this.V.s, edit.source)];
    this.draft.set(path, V.applyForm([], form));
    this.added.set(form.iri, { iri: form.iri, path, module: edit.module });
    return { ...edit, term: form.iri, otherNames: form.synonyms[lang] };
  }
}

function curie(V, value) {
  const [prefix, ns] = Object.entries(V.s.prefixes).filter(([, n]) => value.startsWith(n)).sort((a, b) => b[1].length - a[1].length)[0] || [];
  return ns ? `${prefix}:${value.slice(ns.length)}` : value;
}

// -- what people write ---------------------------------------------------------------------------------

/** Undo the feedback bot's protection against mentions, and drop wrapping quotes. */
function clean(text) {
  const s = (text || "").replaceAll("@\u200b", "@").trim();
  const end = { '"': '"', "'": "'", "“": "”", "‘": "’", "„": "“" }[s[0]];
  return s.length > 1 && end && s.endsWith(end) && !s.slice(1, -1).includes(s[0]) ? s.slice(1, -1).trim() : s;
}
const oneLine = (text) => clean(text).replace(/\s+/g, " ");

/** Names separated by semicolons or lines (or commas, when neither is used); a list of names as it is. */
function itemsOf(text) {
  const names = Array.isArray(text) ? text : clean(text).split(/[;\n]/.test(clean(text)) ? /[;\n]/ : ",");
  return [...new Set(names.map((x) => oneLine(x.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ""))).filter(Boolean))]; // without list bullets
}

/** The term someone means: its address, identifier, or a name in any language (also "Name (address)"). Its IRI. */
export function findTerm(V, text) {
  const ref = oneLine(text), base = V.s.baseIri;
  for (const rest of ref.split(base).slice(1)) { // each address in it
    const v = base + rest.match(/^[A-Za-z0-9_.-]*/)[0].replace(/\.+$/, "");
    if (V.terms.has(v)) return v;
  }
  const name = ref.replace(/\s*\(https?:\/\/[^)]*\)\s*$/, "").trim();
  const prefix = `${V.s.prefix || ""}:`;
  const id = prefix.length > 1 && name.toLowerCase().startsWith(prefix.toLowerCase()) ? name.slice(prefix.length) : name;
  const byId = [...V.termIds.get(id.toLowerCase())];
  if (byId.length === 1) return byId[0];
  const named = [...V.terms.values()].filter((t) => Object.values(t.labels).some((x) => same(x, name)));
  if (named.length === 1) return named[0].iri;
  const found = [...V.terms.values()].filter((t) => named.includes(t) || t.synonyms.some((x) => same(x, name)));
  if (found.length === 1) return found[0].iri;
  if (!found.length) throw new EditError(`There is no term called '${name}'.`);
  const names = found.map((t) => t.iri).sort(compareStrings).map((v) => `${V.label(v)} (${curie(V, v)})`).join(", ");
  throw new EditError(`'${name}' could mean more than one term: ${names}. Write the one that is meant.`);
}

// What a line of Suggest mode calls the fields (suggest.js writes them): the field's own name, and "synonym", as
// issues from before termloom 0.12 have it.
const LINE_FIELDS = Object.fromEntries([...["name", "definition", "scopeNote", "otherName", "example", "usageRule", "broader", "related", "expert", ...SOURCE_FIELDS]
  .map((id) => [fieldNamed(id).one, id]), ["synonym", "otherName"]]);
const LINE = new RegExp(`^(?:(add|remove) )?(${Object.keys(LINE_FIELDS).join("|")})(?: \\(([A-Za-z][A-Za-z0-9-]*)\\))?: (.+)$`, "i");

/** The changes listed in a suggestion from Suggest mode (suggest.js changeLines), as edits: [{ line, edit }]. A term in
 * them is still what the line calls it. Throws an EditError for a line it doesn't understand. */
export function parseLines(text) {
  const out = [];
  for (const raw of (text || "").replaceAll("@\u200b", "@").split(/\r\n|\r|\n/)) {
    const line = raw.replace(/^\s*[-*•]\s*/, "").trim();
    if (!line) continue;
    const m = line.match(LINE);
    if (!m) throw new EditError(`I don't understand the change *${line}*. Each line should look like \`- Definition (en): "..."\` or \`- Add other name (en): "..."\`.`);
    const op = (m[1] || "").toLowerCase(), field = LINE_FIELDS[m[2].toLowerCase()], lang = m[3] || "";
    const f = fieldNamed(field), link = field === "broader" || field === "related";
    if (!op !== Boolean(f.perLanguage) || (!lang && !link && field !== "expert" && !isSource(field))) throw new EditError(`I don't understand the change *${line}*.`);
    let value = m[4].trim();
    if (!op && value.toLowerCase() === "none") value = "";
    else {
      if (value.startsWith('"')) {
        try { value = JSON.parse(value); } catch { throw new EditError(`The text in *${line}* isn't quoted properly.`); }
      }
      value = oneLine(value);
      if (!value) throw new EditError(`The change *${line}* has no text.`);
    }
    out.push({ line, edit: field === "name" ? { edit: "rename", lang, to: value } : !op ? { edit: "setText", field, lang, to: value }
      : link ? { edit: `${op}Link`, field, to: value } : { edit: `${op}Text`, field, ...(lang ? { lang } : {}), text: value } });
  }
  if (!out.length) throw new EditError("The list of changes is empty.");
  return out;
}

/** An edit that was made, as a line for the pull request: "Definition (en): old → new", "Add other name (en): skid". */
export function editLine(V, e) {
  if (e.edit === "rename" || e.edit === "setText") {
    return `${labelOf(fieldNamed(e.edit === "rename" ? "name" : e.field))} (${e.lang}): ${e.from || "(none)"} → ${e.to || "(none)"}`;
  }
  const op = e.edit.startsWith("add") ? "Add" : "Remove";
  return `${op} ${fieldNamed(e.field).one}${e.lang ? ` (${e.lang})` : ""}: ${e.edit.endsWith("Link") ? V.label(e.to) : e.text}`;
}

// -- a suggestion, planned -------------------------------------------------------------------------------

/** What an accepted suggestion does: { changes: [{ path, text }], title, details: [markdown lines] }. `s`: { kind:
 * "change" or "new-term", term, what (a key of WHAT), text, current (the definition the sender saw) }, and for a new term
 * { label, definition, synonyms, example }, with `term` its broader term. `source`: a source of the term, "@en-13698-1, clause 3". */
export function planSuggestion(V, s) {
  const edits = new Edits(V);
  let said;
  if (s.kind === "new-term") said = newTerm(V, edits, s);
  else {
    if (!V.terms.has(s.term)) throw new EditError("The term's file can't be found.");
    if (!Object.hasOwn(WHAT, s.what)) {
      throw new EditError(`Suggestions of the kind *${s.what || "unknown"}* can't be applied automatically (only `
        + "definition, name, other names, broader term, related terms, usage rule, several changes).", false);
    }
    said = WHAT[s.what](V, edits, s, V.label(s.term));
    if (s.source) edits.apply({ edit: "addText", term: s.term, field: "source", text: s.source });
  }
  return { changes: edits.changes(), ...said };
}

const WHAT = {
  definition(V, edits, { term, text, current }, name) {
    const lang = V.s.defaultLanguage, to = oneLine(text);
    const have = definitionsOf(V, term, lang);
    const from = suggestedFor(have, current);
    if (have.includes(to)) {
      throw new EditError(from === to ? "The suggested definition is the same as the current one."
        : "The term already has the suggested definition, beside the current one.");
    }
    edits.apply({ edit: "setText", term, field: "definition", lang, from, to });
    return { title: `Change the definition of "${name}"`, details: ["**Definition**", "", `- Before: ${from || "(none)"}`, `- After: ${to}`,
      ...have.filter((x) => x !== from).map((x) => `- Stays as it is: ${x}`)] };
  },

  name(V, edits, { term, text }, name) {
    const to = oneLine(text);
    if (to.length > 120) throw new EditError("The suggested name is very long; put only the new name in *Your suggestion*.");
    const made = edits.apply({ edit: "rename", term, lang: V.s.defaultLanguage, to });
    if (!made) throw new EditError("The suggested name is the same as the current one.");
    return { title: `Rename "${name}" to "${to}"`, details: ["**Name**", "", `- Before: ${made.from || "(none)"}`, `- After: ${to}`,
      ...(made.keepOldName ? ["- The old name stays as another name, so people still find the term under it."] : [])] };
  },

  synonyms(V, edits, { term, text }, name) {
    const added = addAll(V, edits, term, "otherName", itemsOf(text));
    if (!added.length) throw new EditError("The suggested other names are already there.");
    return { title: `Add ${added.length > 1 ? "other names" : "another name"} to "${name}"`, details: listed("otherName", added) };
  },

  usage(V, edits, { term, text }, name) { // one rule per line
    const rules = clean(text).split(/\r\n|\r|\n/).map(oneLine).filter(Boolean);
    const added = addAll(V, edits, term, "usageRule", rules);
    if (!added.length) throw new EditError(rules.length ? "The suggested usage rule is already there." : "Write the usage rule in *Your suggestion*.");
    return { title: `Add ${added.length > 1 ? "usage rules" : "a usage rule"} to "${name}"`, details: [...listed("usageRule", added),
      "", "A usage rule changes what AI assistants are told: the module's steward approves it."] };
  },

  broader(V, edits, { term, text }, name) {
    const to = itemsOf(text).map((x) => findTerm(V, x));
    if (!to.length) throw new EditError("Name the broader term in *Your suggestion*.");
    const made = edits.apply({ edit: "move", term, to });
    if (!made) throw new EditError("The term already has this place.");
    const after = to.map((x) => V.label(x));
    return { title: after.length === 1 ? `Move "${name}" under "${after[0]}"` : `Change the broader terms of "${name}"`,
      details: ["**Broader term**", "", `- Before: ${made.from.map((x) => V.label(x)).sort(compareStrings).join(", ") || "(none: a top term)"}`, `- After: ${after.join(", ")}`] };
  },

  related(V, edits, { term, text }, name) {
    const all = itemsOf(text).map((x) => findTerm(V, x)), others = all.filter((x) => x !== term); // the term itself, among others: left out
    const added = (others.length ? others : all).map((to) => edits.apply({ edit: "addLink", term, field: "related", to })).filter(Boolean).map((e) => V.label(e.to));
    if (!added.length) throw new EditError("These terms are already related.");
    return { title: `Relate "${name}" to ${added.map((x) => `"${x}"`).join(", ")}`, details: listed("related", added) };
  },

  several(V, edits, { term, text }, name) {
    const made = parseLines(text).map(({ line, edit }) => {
      try {
        if (edit.lang && !V.s.languages.includes(edit.lang)) throw new EditError(`the vocabulary has no language '${edit.lang}' (it has ${V.s.languages.join(", ")}).`);
        if (edit.field === "definition" && !edit.to && edit.lang === V.s.defaultLanguage) throw new EditError("the definition in the main language can't be removed, only changed.");
        return edits.apply({ ...edit, term, ...(edit.edit.endsWith("Link") ? { to: findTerm(V, edit.to) } : {}) });
      } catch (e) {
        throw e instanceof EditError ? new EditError(`*${line}*: ${e.message}`, e.editable) : e;
      }
    }).filter(Boolean);
    if (!made.length) throw new EditError("The term already looks like this: nothing changes.");
    return { title: `Change "${name}"${made.length > 1 ? ` (${made.length} changes)` : ""}`, details: ["**Changes**", "", ...made.map((e) => `- ${editLine(V, e)}`)] };
  },
};

const listed = (field, values) => [`**${TITLES[field]} added**`, "", ...values.map((x) => `- ${x}`)];
const addAll = (V, edits, term, field, texts) =>
  texts.map((text) => edits.apply({ edit: "addText", term, field, lang: V.s.defaultLanguage, text })).filter(Boolean).map((e) => e.text);

function definitionsOf(V, term, lang) {
  const t = V.terms.get(term);
  const form = V.toForm(term, V.files.get(t.path).triples, t.module);
  return [form.definitions[lang], ...(form.extra.definitions[lang] || [])].filter(Boolean);
}

/** The definition a suggestion replaces: the one its sender saw (`current`), or the first when it doesn't say. */
function suggestedFor(definitions, current) {
  if (definitions.length < 2 || !clean(current)) return definitions[0] || "";
  const found = definitions.find((x) => oneLine(x) === oneLine(current));
  if (found) return found;
  throw new EditError(`The term has ${definitions.length} definitions, and *Current definition* is none of them. Put the definition to replace in that field: `
    + `${definitions.map((x) => `"${oneLine(x)}"`).join("; ")}.`);
}

function newTerm(V, edits, s) {
  const parent = s.term ? V.terms.get(s.term) : null;
  if (!parent && V.s.modules.length !== 1) throw new EditError("Fill in the *Broader term*, so the new term gets a place (and a module).");
  const module = V.s.modules.find((m) => (parent ? m.id === parent.module : true));
  if (!module) throw new EditError("The broader term's module can't be found.");
  // "Example or source": a web address is where it comes from.
  const made = edits.apply({ edit: "addTerm", module: module.id, name: oneLine(s.label), definition: oneLine(s.definition), otherNames: itemsOf(s.synonyms),
    [isWebAddress(clean(s.example)) ? "source" : "example"]: clean(s.example), ...(s.source ? { source: s.source } : {}), broader: parent ? [parent.iri] : [] });
  const line = (field, value) => (value ? [`- ${labelOf(fieldNamed(field))}: ${value}`] : []);
  return { title: `Add the term "${made.name}"`, details: [`**New term** in the *${module.title}* module, as a draft`, "",
    ...line("name", made.name), ...line("definition", made.definition), ...line("broader", parent ? V.label(parent.iri) : ""),
    ...(made.otherNames.length ? [`- ${TITLES.otherName}: ${made.otherNames.join(", ")}`] : []), ...line("example", made.example), ...line("source", made.source)] };
}
