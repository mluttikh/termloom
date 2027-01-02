// The vocabulary as the editor sees it: files parsed into triples, an index of terms, and the mapping
// between a term's triples and the edit form. Mirrors termloom's conventions (src/termloom/changes/authoring.py):
// one term per file, only skos:broader stored, skos:topConceptOf when a term has no broader term,
// status as an ADMS status, owl:deprecated true for deprecated terms.

import { heldBy } from "./released.js";
import { schemeIri } from "./modules.js";
import { NS, iri, lit, parse, serialize, prefixesFor, termKey, compareStrings } from "./turtle.js";
import { Graph, Lookup } from "./store.js";
import { FIELDS, changed, withArticle } from "./fields.js";
import { rank } from "./find.js";
import { NOTATION, codesFrom, codeLiteral, codeSystems, systemOf, systemName } from "./codes.js";
import { LIMITS, length, injection } from "./usage.js";
import { writingProblems } from "./writing.js";
import { ALLOWED } from "./aiready.js";
import { MAX_EXPERTS, handle as expertHandle, iriOf as expertIri } from "./experts.js";
import { nameForSource, replacementFor, shortName, sourceAt, sourceIri, sourceWords } from "./sourcefiles.js";
import { followTerms } from "./follow.js";
import { definitionMayWait, termRules } from "./termrules.js";
import { GROUP, ORDERED_GROUP, MEMBER, MEMBER_LIST, describeGroup, applyGroup, setMember, replaceMember } from "./groups.js";

const SKOS = (n) => NS.skos + n;
const RDF_TYPE = NS.rdf + "type";
const STATUS = NS.adms + "status";
const DEPRECATED = NS.owl + "deprecated";
const REPLACED_BY = NS.dcterms + "isReplacedBy";
const NOTHING = Object.freeze([]);
/** `list`, or one shared empty list: most terms have no codes and no replacement (20,000 terms, less memory). */
const none = (list) => (list.length ? list : NOTHING);
const SEE_ALSO = NS.rdfs + "seeAlso";
const USAGE_NOTE = NS.cmnsav + "usageNote"; // a usage rule: one per text, any number per language
// Where its definition comes from: a text (a standard, a contract) or a web address, as SOURCE.
export const SOURCE = NS.dcterms + "source";
/** The form's fields whose values are sources, with their property: where the definition's words come from, and what it is based on. */
export const SOURCE_LISTS = { quotedFrom: NS.cmnsav + "directSource", sources: SOURCE };
/** Whether a source is a web address (written as a link) rather than a text. */
export const isWebAddress = (value) => /^https?:\/\/\S+$/.test(String(value || "").trim());
/** A source as a form has it, {value, iri, lang}: a link or a text, kept as it is until it is changed (then a web address is a link). One
 * of the project's sources is a link too, shown as people write it: "@en-13698-1, clause 3.1". null: not one that a form can show. */
export function readSource(settings, o) {
  if (o.t === "iri") return { value: sourceWords(settings, o.v) || o.v, iri: true, lang: "" };
  return o.t === "lit" && !o.dt ? { value: o.v, iri: false, lang: o.lang || "" } : null;
}
/** What a form's list of sources is in the file: links and texts, each once and without the empty ones. */
export function sourceObjects(settings, list) {
  const out = new Map();
  for (const src of list || []) {
    const v = src.value.trim();
    if (v && !out.has(v)) out.set(v, src.iri ? iri(sourceIri(settings, v) || v) : lit(v, src.lang || ""));
  }
  return [...out.values()];
}
/** Warns of a form's sources that there is no file for, that another came in the place of, or that look like a link and aren't. */
export function checkSources(settings, form, warn, what) {
  for (const field of Object.keys(SOURCE_LISTS)) for (const src of form[field] || []) {
    const at = src.iri && sourceAt(settings, sourceIri(settings, src.value));
    if (at && !at.record) warn(field, `There is no source "${at.key}": the project has no file sources/${at.key}.md.`, "source-unknown");
    const next = at?.record && replacementFor(settings, at.record, nameForSource(settings, form.iri || ""));
    if (next && !Object.keys(SOURCE_LISTS).some((k) => (form[k] || []).some((x) => sourceAt(settings, sourceIri(settings, x.value))?.key === next.key))) warn(field, `${shortName(next)} came in the place of ${shortName(at.record)}. Does this ${what} still hold?`, "source-replaced");
    if (!src.iri && /^https?:\/\//i.test(src.value.trim()) && !isWebAddress(src.value)) warn(field, `"${src.value.trim()}" will be saved as text, not as a link: a web address has no spaces.`);
  }
}
const CONTACT = NS.dcat + "contactPoint"; // an expert: a GitHub user or team (experts.js)
const BOOLEAN = NS.xsd + "boolean";
const DATATYPE = NS.rdfs + "Datatype";

export const LINK_KINDS = {
  [SEE_ALSO]: "See also",
  [SKOS("exactMatch")]: "Same as",
  [SKOS("closeMatch")]: "Close match",
  [SKOS("broadMatch")]: "Broader match",
  [SKOS("narrowMatch")]: "Narrower match",
  [SKOS("relatedMatch")]: "Related match",
};
// One text per language: the name (SKOS allows one), the definition and the scope note (the vocabulary's rule;
// SKOS allows more). A term that has more anyway keeps the first (in sorted order) in the field and the others in
// form.extra[field][lang], which the form shows with a warning: nothing in the file is out of sight.
export const TEXT_FIELDS = { labels: SKOS("prefLabel"), definitions: SKOS("definition"), scopeNotes: SKOS("scopeNote") };
const EXAMPLE = SKOS("example"); // an example: one per text, any number per language
// Notes, by who reads them: one per text, any number per language. skos:changeNote isn't one of them: Git
// records changes, so the form shows a term's change notes without editing them (they stay in form.kept).
export const NOTE_FIELDS = { history: SKOS("historyNote"), notes: SKOS("note"), editorial: SKOS("editorialNote") };
const LIST_FIELDS = { examples: EXAMPLE, usage: USAGE_NOTE, ...NOTE_FIELDS };
// Everything the form manages; any other triple of the term is kept as it is.
const MANAGED = new Set([
  ...Object.values(TEXT_FIELDS), SKOS("altLabel"), SKOS("hiddenLabel"), ...Object.values(LIST_FIELDS), ...Object.values(SOURCE_LISTS), CONTACT, SKOS("broader"), SKOS("related"), SKOS("topConceptOf"),
  STATUS, DEPRECATED, REPLACED_BY, NOTATION, ...Object.keys(LINK_KINDS),
]);

/** The triples of `subject` and of the blank nodes it leads to (its restrictions, lists, ...): what moves
 * with it to another file, as termloom's Python code does (bundle._closure). */
export function closureOf(triples, subject) {
  const bySubject = new Map();
  for (const t of triples) {
    const k = t[0].t + ":" + t[0].v;
    if (!bySubject.has(k)) bySubject.set(k, []);
    bySubject.get(k).push(t);
  }
  const out = [];
  const seen = new Set();
  const todo = [subject.t + ":" + subject.v];
  while (todo.length) {
    const k = todo.pop();
    if (seen.has(k)) continue;
    seen.add(k);
    for (const t of bySubject.get(k) || []) {
      out.push(t);
      if (t[2].t === "bnode") todo.push("bnode:" + t[2].v);
    }
  }
  return out;
}

/** {language: text} of literals, the first in sorted order where a language has several (as forms and pages
 * show them). */
export function firstByLanguage(literals) {
  const out = {};
  for (const o of literals) {
    const l = o.lang || "";
    if (!(l in out) || compareStrings(o.v, out[l]) < 0) out[l] = o.v;
  }
  return out;
}

/** A form's replacements as a list (a form from before several replacements were possible has one text). */
export const replacements = (form) => (Array.isArray(form.replacedBy) ? form.replacedBy : form.replacedBy ? [form.replacedBy] : []).filter(Boolean);

/** A text field's texts in one language: the field's, then the others the term has (form.extra). */
/** The fields of a term's form. */
const TERM_FIELDS = FIELDS.filter((f) => f.form);
const filledIn = (form, field, lang) => textsOf(form, field, lang).some((x) => x.trim());
/** How many values a form has for a field, in all languages together. */
function countOf(form, field) {
  const filled = (xs) => xs.filter((x) => String(x).trim()).length;
  if (field in TEXT_FIELDS) {
    const langs = new Set([...Object.keys(form[field] || {}), ...Object.keys(form.extra?.[field] || {})]);
    return [...langs].reduce((n, l) => n + filled(textsOf(form, field, l)), 0);
  }
  if (field in SOURCE_LISTS) return (form[field] || []).filter((s) => s.value.trim()).length;
  if (field === "replacedBy") return replacements(form).length;
  const v = form[field];
  return Array.isArray(v) ? filled(v) : Object.values(v || {}).reduce((n, xs) => n + filled(xs), 0);
}
export const textsOf = (form, field, lang) => [form[field]?.[lang] || "", ...(form.extra?.[field]?.[lang] || [])];

export function slugify(text) {
  return text.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\x00-\x7f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "term";
}

export class Vocabulary {
  /** @param {import("./project-data").ProjectSettings} settings @param {Record<string, string>} files {path: text} */
  constructor(settings, files) {
    /** @type {any} */
    this.ontology = null; // the Ontology of these files, once it is made (ontology.js)
    this.s = settings;
    this.statusByIri = Object.fromEntries(Object.entries(settings.statuses).map(([k, v]) => [v, k]));
    this.files = new Map();
    this.order = new Map(); // path -> position, as in this.files: later files win
    this.nextOrder = 0;
    this.lowerPaths = new Lookup(); // lower-case path -> paths: files that would be one file on Windows and macOS
    this.reindex();
    for (const [path, text] of Object.entries(files)) this.setFile(path, text);
  }

  /** Set (or with null, delete) a file. The indexes are patched for what the file had and has: the work is
   * proportional to the file, not to the vocabulary. */
  setFile(path, text) {
    this.latest = (this.latest || 0) + 1;
    this.version = this.latest; // what is computed from all files can be kept until this changes
    const old = this.files.get(path) || null;
    let now = null;
    if (text === null) {
      this.files.delete(path);
      this.order.delete(path);
      this.lowerPaths.delete(path.toLowerCase(), path);
    } else {
      this.lowerPaths.add(path.toLowerCase(), path);
      try {
        const { prefixes, triples } = parse(text);
        now = { text, prefixes, triples, error: "" };
      } catch (e) {
        now = { text, prefixes: {}, triples: [], error: e.message };
      }
      if (!this.order.has(path)) this.order.set(path, this.nextOrder++);
      this.files.set(path, now);
    }
    this.patch(path, old ? old.triples : [], now ? now.triples : []);
    if (this.ontology) this.ontology.patch(path, old ? old.triples : [], now ? now.triples : []);
  }

  /** What `draw()` returns with the files as `changes` ([{ path, text }], a text of null: no file) would make them.
   * Then everything is as it was, and what was computed from all files still counts: a form does this at every pause
   * in the typing. While it runs, `trying` is the version it started from (mentions.js: the others' names are the same),
   * and `tried` what these files are about (contrasts.js: the others' texts are the same). */
  asIf(changes, draw) {
    const { version } = this;
    const before = changes.map(({ path }) => ({ path, text: this.files.get(path)?.text ?? null, at: this.order.get(path) }));
    // What reads every file, and stays the same unless these files say something about it: code systems, rules for terms.
    const systems = () => changes.some(({ path }) => this.files.get(path)?.triples.some(([, p, o]) => p.v === RDF_TYPE && o.v === DATATYPE));
    const { systemsAt, systems: hadSystems, rulesAt, rulesMemo } = this;
    let same = systemsAt === version && !systems();
    this.trying = version;
    this.tried = new Set();
    const about = () => { for (const { path } of changes) for (const [s] of this.files.get(path)?.triples || []) if (s.t === "iri") this.tried.add(s.v); };
    about();
    try {
      for (const { path, text } of changes) this.setFile(path, text);
      about();
      same &&= !systems();
      if (same) this.systemsAt = this.version;
      if (rulesAt === version && !changes.some(({ path }) => this.isShapeFile(path))) this.rulesAt = this.version;
      return draw();
    } finally {
      for (const { path, text, at } of before.reverse()) {
        if (at !== undefined) this.order.set(path, at); // a file that went and came back is where it was
        this.setFile(path, text);
      }
      Object.assign(this, { version, trying: null, tried: null, systemsAt, systems: hadSystems, rulesAt, rulesMemo });
    }
  }

  moduleOfPath(path) {
    return this.s.modules.find((m) => path.startsWith(m.path + "/")) || null;
  }

  /** Rebuild every index from the files (patch does it file by file). */
  reindex() {
    this.terms = new Map(); // iri -> {iri, id, path, module, labels, broader, status, definition, synonyms, searchNames, codes}
    this.children = new Map(); // iri -> narrower iris
    this.conceptFiles = new Map(); // iri -> paths of the files that say it is a concept
    this.termIds = new Lookup(); // lower-case id -> iris
    this.termNames = new Lookup(); // module, language and lower-case name -> iris
    this.sortedKids = new Map(); // iri -> narrower iris by name, kept until one of them changes
    this.rootsOf = new Map(); // module -> top terms, kept until a term changes
    this.groups = new Map(); // iri -> {iri, id, path, module, labels, definition, ordered, members, status, editable}: groups.js
    this.groupFiles = new Map(); // iri -> paths of the files that say it is a group
    for (const [path, f] of this.files) this.patch(path, [], f.triples);
    if (this.ontology) this.ontology.reindex();
  }

  /** Update the indexes for a file whose triples were `before` and are `after`. */
  patch(path, before, after) {
    const concepts = (triples) => new Set(triples.filter(([s, p, o]) => s.t === "iri" && p.v === RDF_TYPE && o.v === SKOS("Concept")).map(([s]) => s.v));
    const was = concepts(before), is = concepts(after);
    for (const s of was) {
      if (is.has(s)) continue;
      const paths = this.conceptFiles.get(s);
      paths.delete(path);
      if (!paths.size) this.conceptFiles.delete(s);
    }
    for (const s of is) {
      if (!this.conceptFiles.has(s)) this.conceptFiles.set(s, new Set());
      this.conceptFiles.get(s).add(path);
    }
    for (const s of new Set([...was, ...is])) this.refreshTerm(s);
    // Groups (skos:Collection): what each file says is one, as terms.
    const groups = (triples) => new Set(triples.filter(([s, p, o]) => s.t === "iri" && ((p.v === RDF_TYPE && (o.v === GROUP || o.v === ORDERED_GROUP))
      || p.v === MEMBER || p.v === MEMBER_LIST)).map(([s]) => s.v));
    const gWas = groups(before), gIs = groups(after);
    for (const s of gWas) {
      if (gIs.has(s)) continue;
      const paths = this.groupFiles.get(s);
      paths.delete(path);
      if (!paths.size) this.groupFiles.delete(s);
    }
    for (const s of gIs) (this.groupFiles.get(s) || this.groupFiles.set(s, new Set()).get(s)).add(path);
    for (const s of new Set([...gWas, ...gIs])) this.refreshGroup(s);
  }

  /** Describe group `s` again from the last file that says it is one (or forget it). Its members as that file
   * says them; the pages read them from the whole store (groups.js groupIndex). */
  refreshGroup(s) {
    const paths = [...(this.groupFiles.get(s) || [])];
    if (!paths.length) { this.groups.delete(s); return; }
    const path = paths.reduce((a, b) => (this.order.get(b) > this.order.get(a) ? b : a));
    const f = this.files.get(path);
    const module = this.moduleOfPath(path);
    const mine = new Graph(f.triples);
    const subject = iri(s);
    const texts = (p) => mine.objects(subject, p).filter((o) => o.t === "lit");
    const d = describeGroup(mine, subject);
    this.groups.set(s, {
      iri: s,
      id: s.startsWith(this.s.baseIri) ? s.slice(this.s.baseIri.length) : s,
      path,
      module: module ? module.id : "",
      labels: firstByLanguage(texts(SKOS("prefLabel"))),
      definition: firstByLanguage(texts(SKOS("definition")))[this.s.defaultLanguage] || "",
      ordered: d.ordered,
      members: d.members,
      status: this.statusByIri[mine.objects(subject, STATUS).filter((o) => o.t === "iri").map((o) => o.v)[0]] || "",
      editable: !f.error,
    });
  }

  /** The groups, by name: [group]. */
  groupList(moduleId = null) {
    const name = (x) => (x.labels[this.s.defaultLanguage] || Object.values(x.labels)[0] || x.id).toLowerCase();
    return [...this.groups.values()].filter((x) => moduleId === null || x.module === moduleId).sort((a, b) => compareStrings(name(a), name(b)));
  }

  /** The IRIs of the groups that have `v` as a member, by name (as their own files say them). */
  groupsHolding(v) {
    return this.groupList().filter((x) => x.members.includes(v)).map((x) => x.iri);
  }

  /** A group's name in a language, or its identifier. */
  groupName(v, lang = this.s.defaultLanguage) {
    const x = this.groups.get(v);
    return x ? x.labels[lang] || x.labels[""] || Object.values(x.labels)[0] || x.id : v;
  }

  /** Where a new group `id` of a module goes: <module>/_groups/<id>.ttl. */
  groupPath(moduleId, id) {
    const m = this.s.modules.find((x) => x.id === moduleId);
    return `${m.path}/_groups/${id}.ttl`;
  }

  /** The group form: { iri, id, module, path, labels, definitions: { lang: text }, ordered, members (in order),
   * before (the names and definitions as opened) }, or a new one for `moduleId`. */
  groupForm(v, moduleId = null) {
    if (!v) return { iri: "", id: "", isNew: true, module: moduleId, path: "", labels: {}, definitions: {}, ordered: false, members: [], before: null };
    const x = this.groups.get(v);
    const f = this.files.get(x.path);
    const texts = (p) => firstByLanguage(f.triples.filter(([s, q, o]) => s.v === v && q.v === p && o.t === "lit" && !o.dt).map((t) => t[2]));
    const labels = texts(SKOS("prefLabel")), definitions = texts(SKOS("definition"));
    return { iri: v, id: x.id, isNew: false, module: x.module, path: x.path, labels: { ...labels }, definitions: { ...definitions },
      ordered: x.ordered, members: [...x.members], before: { labels, definitions }, editable: x.editable };
  }

  /** The file change that saves group form `form`: [{ path, text }]. */
  groupChanges(form) {
    if (form.isNew) {
      const path = this.groupPath(form.module, form.id);
      return [{ path, text: this.write(applyGroup([], this.s.baseIri + form.id, form)), sha: null }];
    }
    const f = this.files.get(form.path);
    return [{ path: form.path, text: this.write(applyGroup(f.triples, form.iri, form, form.before), f.prefixes) }];
  }

  /** The file change that deletes group `v`: its file goes, unless something else is said in it. */
  groupDeletion(v) {
    const x = this.groups.get(v);
    const f = this.files.get(x.path);
    const mine = closureOf(f.triples, iri(v));
    const rest = f.triples.filter((t) => !mine.includes(t));
    return [{ path: x.path, text: rest.length ? this.write(rest, f.prefixes) : null }];
  }

  /** The changes to group files that make term `v` a member of exactly the groups `wanted` (IRIs), from
   * `had` (the groups it was in when its form was opened): [{ path, text }]. A group's file may hold several. */
  membershipChanges(v, wanted, had = this.groupsHolding(v)) {
    return this.groupFileChanges([...new Set([...wanted, ...had])].filter((g) => wanted.includes(g) !== had.includes(g))
      .map((g) => [g, (triples) => setMember(triples, g, v, wanted.includes(g))]));
  }

  /** The changes that put `by` (IRIs) in the place of term `old` in every group that holds it. */
  replaceInGroups(old, by) {
    return this.groupFileChanges(this.groupsHolding(old).map((g) => [g, (triples) => replaceMember(triples, g, old, by)]));
  }

  /** [[group IRI, change (triples -> triples or null)]] applied file by file: [{ path, text }] of the files that change. */
  groupFileChanges(edits) {
    const byPath = new Map();
    for (const [g, change] of edits) {
      const x = this.groups.get(g);
      const f = x && this.files.get(x.path);
      if (!f || f.error) continue;
      const now = byPath.has(x.path) ? byPath.get(x.path) : f.triples;
      const next = change(now);
      if (next) byPath.set(x.path, next);
    }
    return [...byPath].map(([path, triples]) => ({ path, text: this.write(triples, this.files.get(path).prefixes) }));
  }

  /** What is wrong with group form `form`, as the term form's checks say it: [{ level, field, message }]. */
  checkGroup(form) {
    const out = [];
    const err = (field, message) => out.push({ level: "error", field, message });
    const warn = (field, message) => out.push({ level: "warning", field, message });
    const lang = this.s.defaultLanguage;
    if (form.isNew) {
      const id = (form.id || "").trim();
      const v = this.s.baseIri + id;
      if (!id) err("id", "Give the group an identifier, such as load-carriers.");
      else if (id.startsWith("_")) err("id", "The identifier can't start with an underscore: names starting with _ are reserved for module files.");
      else if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(id)) err("id", "The identifier may only contain letters, digits, dashes, dots and underscores.");
      else if (this.terms.has(v) || this.groups.has(v) || this.termIds.get(id.toLowerCase()).size
        || (this.ontology && this.ontology.items.has(v))) err("id", `Something is already called ${id}: a group needs an identifier of its own.`);
      else if (this.lowerPaths.get(this.groupPath(form.module, id).toLowerCase()).size) err("id", `The file ${this.groupPath(form.module, id)} already exists.`);
    }
    if (!(form.labels[lang] || "").trim()) err("label", "Give the group a name, so its page and the terms in it can say what it is.");
    else {
      const name = form.labels[lang].trim().toLowerCase();
      const twin = this.groupList().find((x) => x.iri !== form.iri && (x.labels[lang] || "").toLowerCase() === name);
      if (twin) warn("label", `There is already a group called "${twin.labels[lang]}" (${twin.id}).`);
    }
    if (!form.members.length) warn("members", "It has no members yet.");
    const self = form.iri || this.s.baseIri + (form.id || "");
    for (const m of form.members) {
      if (!this.terms.has(m) && !this.groups.has(m)) err("members", `${m} isn't a term or a group of this vocabulary.`);
      else if (this.groups.has(m) && this.holds(m, self)) err("members", `${this.groupName(m)} holds this group already: a group can't hold itself.`);
      else if (["deprecated", "withdrawn"].includes(this.terms.get(m)?.status)) warn("members", `${this.label(m)} is ${this.terms.get(m).status}.`);
    }
    return out;
  }

  /** Whether group `a` holds `b`, directly or through groups in it. */
  holds(a, b, seen = new Set()) {
    if (a === b) return true;
    if (seen.has(a)) return false;
    seen.add(a);
    return (this.groups.get(a)?.members || []).some((m) => m === b || (this.groups.has(m) && this.holds(m, b, seen)));
  }

  /** The key of a term's name in a module and a language, for finding terms with the same name. */
  nameKey(module, lang, label) { return `${module}\u0000${lang}\u0000${label.trim().toLowerCase()}`; }

  /** Describe concept `s` again from the last file that says it is one (or forget it). */
  refreshTerm(s) {
    const old = this.terms.get(s);
    this.rootsOf.clear();
    if (old) for (const b of old.broader) this.sortedKids.delete(b);
    if (old) {
      this.termIds.delete(old.id.toLowerCase(), s);
      for (const [l, label] of Object.entries(old.labels)) this.termNames.delete(this.nameKey(old.module, l, label), s);
    }
    if (old) for (const b of old.broader) {
      const kids = this.children.get(b);
      const k = kids ? kids.indexOf(s) : -1;
      if (k >= 0) kids.splice(k, 1);
      if (kids && !kids.length) this.children.delete(b);
    }
    const paths = [...(this.conceptFiles.get(s) || [])];
    if (!paths.length) { this.terms.delete(s); return; }
    const path = paths.reduce((a, b) => (this.order.get(b) > this.order.get(a) ? b : a));
    const f = this.files.get(path);
    const module = this.moduleOfPath(path);
    const mine = f.triples.filter(([x]) => x.v === s && x.t === "iri");
    const texts = (p) => mine.filter(([, q, o]) => q.v === p && o.t === "lit");
    const iris = (p) => mine.filter(([, q, o]) => q.v === p && o.t === "iri").map(([, , o]) => o.v);
    const t = {
      iri: s,
      id: s.startsWith(this.s.baseIri) ? s.slice(this.s.baseIri.length) : s,
      path,
      module: module ? module.id : "",
      labels: firstByLanguage(texts(SKOS("prefLabel")).map(([, , o]) => o)),
      synonyms: texts(SKOS("altLabel")).map(([, , o]) => o.v),
      searchNames: texts(SKOS("hiddenLabel")).map(([, , o]) => o.v),
      definition: firstByLanguage(texts(SKOS("definition")).map(([, , o]) => o))[this.s.defaultLanguage] || "",
      broader: iris(SKOS("broader")),
      codes: none(codesFrom(mine.filter(([, q]) => q.v === NOTATION).map(([, , o]) => o))),
      status: this.statusByIri[iris(STATUS)[0]] || "",
      replacedBy: none(iris(REPLACED_BY)),
      top: iris(SKOS("topConceptOf")).length > 0,
      editable: !f.error,
    };
    this.terms.set(s, t);
    this.termIds.add(t.id.toLowerCase(), s);
    for (const [l, label] of Object.entries(t.labels)) this.termNames.add(this.nameKey(t.module, l, label), s);
    for (const b of t.broader) {
      this.sortedKids.delete(b);
      if (!this.children.has(b)) this.children.set(b, []);
      this.children.get(b).push(s);
    }
  }

  label(iriValue, lang = this.s.defaultLanguage) {
    const t = this.terms.get(iriValue);
    if (!t) return iriValue.startsWith(this.s.baseIri) ? iriValue.slice(this.s.baseIri.length) : iriValue;
    return t.labels[lang] || t.labels[this.s.defaultLanguage] || t.labels[""] || Object.values(t.labels)[0] || t.id;
  }

  sortByLabel(iris) {
    const keyed = [];
    for (const v of iris) keyed.push([this.label(v).toLowerCase(), v]);
    if (keyed.length < 2) return keyed.map((k) => k[1]);
    return keyed.sort((a, b) => compareStrings(a[0], b[0])).map((k) => k[1]);
  }

  /** A retired term with a replacement and no place in the tree, such as the old identifier of a renamed term. */
  isTombstone(t) {
    if (!t.replacedBy.length || t.broader.length || t.top) return false;
    return ["deprecated", "withdrawn"].includes(t.status)
      || this.files.get(t.path).triples.some(([s, p, o]) => s.v === t.iri && p.v === NS.owl + "deprecated" && o.v === "true");
  }

  /** Top terms of a module: terms without a broader term in the same module (as on the website). */
  roots(moduleId) {
    if (!this.rootsOf.has(moduleId)) {
      const inModule = [...this.terms.values()].filter((t) => t.module === moduleId);
      this.rootsOf.set(moduleId, Object.freeze(this.sortByLabel(inModule.filter((t) => !t.broader.some((b) => this.terms.get(b)?.module === moduleId) && !this.isTombstone(t)).map((t) => t.iri))));
    }
    return this.rootsOf.get(moduleId);
  }

  /** The narrower terms of a term, by name (kept: don't change the list). */
  childrenOf(iriValue) {
    let kids = this.sortedKids.get(iriValue);
    if (!kids) this.sortedKids.set(iriValue, (kids = Object.freeze(this.sortByLabel(this.children.get(iriValue) || []))));
    return kids;
  }

  ancestors(iriValue, broaderOverride = null) {
    const seen = new Set();
    const stack = [...(broaderOverride || this.terms.get(iriValue)?.broader || [])];
    while (stack.length) {
      const n = stack.pop();
      if (seen.has(n)) continue;
      seen.add(n);
      stack.push(...(this.terms.get(n)?.broader || []));
    }
    return seen;
  }

  /** Terms matching `query` (see find.js): [{key: iri, tier, via, searchOnly}], the best first. */
  find(query, limit = 30) {
    const describe = (t) => {
      const own = this.label(t.iri);
      const names = [own, ...Object.values(t.labels).filter((l) => l !== own), ...t.synonyms, ...t.codes.map((c) => c.code)];
      return [[...names, ...t.searchNames], t.id, t.definition, names.length];
    };
    const self = this;
    function* candidates() { for (const t of self.terms.values()) yield [t.iri, t, describe]; }
    return rank(query, candidates(), (v) => this.label(v), limit);
  }

  search(query, limit = 30) {
    return this.find(query, limit).map((x) => x.key);
  }

  /** Path for a new term file. */
  pathFor(moduleId, id) {
    const m = this.s.modules.find((x) => x.id === moduleId);
    if (m.layout === "by-letter") {
      // the same rule as Module.term_file in Python
      const folders = [...id.slice(0, m.letters ?? 1).toLowerCase()].map((c) => (/^[a-z0-9]$/.test(c) ? c : "_"));
      return `${m.path}/${folders.join("/") || "_"}/${id}.ttl`;
    }
    return `${m.path}/${id}.ttl`;
  }

  // -- business codes (codes.js) ----------------------------------------------------------------

  /** The code systems the files declare: [{iri, id, labels, definition, module}] (kept until a file changes). */
  codeSystems() {
    if (this.systemsAt === this.version) return this.systems;
    const declared = new Set();
    for (const f of this.files.values()) {
      for (const [s, p, o] of f.triples) if (s.t === "iri" && p.v === RDF_TYPE && o.v === DATATYPE && s.v.startsWith(this.s.baseIri)) declared.add(s.v);
    }
    const g = new Graph();
    if (declared.size) for (const f of this.files.values()) for (const t of f.triples) if (t[0].t === "iri" && declared.has(t[0].v) && !g.has(t[0], t[1].v, t[2])) g.add(t);
    this.systems = codeSystems(g, this.s);
    this.systemsAt = this.version;
    return this.systems;
  }

  /** The name of a code system ("" for none), as the editor shows it. */
  systemName(v, lang = this.s.defaultLanguage) {
    if (!v) return "";
    const s = this.codeSystems().find((x) => x.iri === v);
    return s ? systemName(s, lang, this.s.defaultLanguage) : v.startsWith(this.s.baseIri) ? v.slice(this.s.baseIri.length) : v;
  }

  /** The IRI a new code system called `name` gets. */
  systemIri(name) { return this.s.baseIri + slugify(name); }

  /** The terms that have `code` in `system` (in no system: in module `moduleId`). */
  termsWithCode(code, system, moduleId) {
    const out = [];
    for (const t of this.terms.values()) {
      if (t.codes.some((c) => c.code === code && c.system === system) && (system || t.module === moduleId)) out.push(t.iri);
    }
    return out;
  }

  /** The code systems the terms beside and above a term use, with why: [{system, why}]. `broader`: its broader
   * terms; `self`: its IRI (left out of the terms beside it). */
  expectedSystems(broader, self = "") {
    const out = new Map();
    for (const b of broader) {
      const t = this.terms.get(b);
      if (!t) continue;
      for (const c of t.codes) if (!out.has(c.system)) out.set(c.system, `${this.label(b)} has one`);
      for (const k of this.children.get(b) || []) {
        const kt = this.terms.get(k);
        if (k === self || !kt || ["deprecated", "withdrawn"].includes(kt.status)) continue;
        for (const c of kt.codes) if (!out.has(c.system)) out.set(c.system, `the other narrower terms of ${this.label(b)} have one`);
      }
    }
    return [...out].map(([system, why]) => ({ system, why })).sort((a, b) => compareStrings(a.system, b.system));
  }

  /** The code system a new code of a term most likely is in: one its neighbours use, else the only one. */
  likelySystem(broader, self = "") {
    const near = this.expectedSystems(broader, self).find((x) => x.system);
    if (near) return near.system;
    const all = this.codeSystems();
    return all.length === 1 ? all[0].iri : "";
  }

  /** A module's guidance (cmns-av:usageNote on its scheme, one text per language): "" when it has none. */
  guidance(moduleId, lang = this.s.defaultLanguage) {
    const m = this.s.modules.find((x) => x.id === moduleId);
    const file = m && this.files.get(`${m.path}/_scheme.ttl`);
    const scheme = schemeIri(this.s, moduleId);
    const found = (file ? file.triples : []).filter(([s, p, o]) => s.v === scheme && p.v === USAGE_NOTE && o.t === "lit");
    return (found.find(([, , o]) => (o.lang || "") === lang) || found.find(([, , o]) => !o.lang) || [, , { v: "" }])[2].v;
  }

  /** The change that sets a module's guidance in `lang` (empty: removes it): {path, text}. */
  guidanceChange(moduleId, lang, text) {
    const m = this.s.modules.find((x) => x.id === moduleId);
    const path = `${m.path}/_scheme.ttl`;
    const file = this.files.get(path);
    const scheme = schemeIri(this.s, moduleId);
    const triples = (file ? file.triples : [[iri(scheme), iri(RDF_TYPE), iri(SKOS("ConceptScheme"))]])
      .filter(([s, p, o]) => !(s.v === scheme && p.v === USAGE_NOTE && (o.lang || "") === lang));
    const value = text.replace(/\r\n?/g, "\n").trim();
    if (value) triples.push([iri(scheme), iri(USAGE_NOTE), lit(value, lang)]);
    return { path, text: this.write(triples, file ? file.prefixes : {}) };
  }

  /** The change that declares the new code systems a form uses, in its module's _scheme.ttl: {path, text} or
   * null. A new system is a row with `newName` (codes.js says what a code system is). */
  systemChanges(form) {
    const known = new Set(this.codeSystems().map((s) => s.iri));
    const fresh = new Map();
    for (const c of form.codes || []) {
      if (!c.newName || !c.newName.trim() || !c.code.trim()) continue;
      const v = this.systemIri(c.newName.trim());
      if (!known.has(v) && !fresh.has(v)) fresh.set(v, c.newName.trim());
    }
    if (!fresh.size) return null;
    const m = this.s.modules.find((x) => x.id === form.module);
    const path = `${m.path}/_scheme.ttl`;
    const file = this.files.get(path);
    const triples = file ? [...file.triples] : [];
    for (const [v, name] of fresh) {
      const s = iri(v);
      triples.push([s, iri(RDF_TYPE), iri(DATATYPE)], [s, iri(NS.rdfs + "label"), lit(name, this.s.defaultLanguage)],
        [s, iri(NS.rdfs + "isDefinedBy"), iri(schemeIri(this.s, form.module))]);
    }
    return { path, text: this.write(triples, file ? file.prefixes : {}) };
  }

  // -- the edit form ---------------------------------------------------------------------------

  /** Form values for term `iriValue` from the triples of its file. What the form can't show (a second name in
   * one language, `owl:deprecated false`, a top-term link to another scheme, ...) is in `form.kept` and saved
   * as it was. */
  toForm(iriValue, triples, moduleId) {
    const mine = triples.filter(([s]) => s.v === iriValue);
    const scheme = schemeIri(this.s, moduleId);
    const form = {
      iri: iriValue, module: moduleId, home: moduleId, labels: {}, synonyms: {}, searchNames: {}, definitions: {}, scopeNotes: {}, examples: {}, usage: {},
      history: {}, notes: {}, editorial: {}, changeNotes: [], quotedFrom: [], sources: [], experts: [], extra: { labels: {}, definitions: {}, scopeNotes: {} },
      broader: [], related: [], codes: [], status: "", replacedBy: [], links: [], top: false, placed: false, kept: [],
    };
    const keep = (t) => form.kept.push(t);
    for (const t of mine) {
      const [, p, o] = t;
      const lang = o.lang || "";
      const field = Object.keys(TEXT_FIELDS).find((f) => TEXT_FIELDS[f] === p.v);
      if (field) {
        if (o.t === "lit" && !o.dt) (form.extra[field][lang] ||= []).push(o.v); // sorted out below
        else keep(t);
      } else if (p.v === SKOS("altLabel") || p.v === SKOS("hiddenLabel")) {
        if (o.t === "lit" && !o.dt) (form[p.v === SKOS("altLabel") ? "synonyms" : "searchNames"][lang] ||= []).push(o.v);
        else keep(t);
      } else if (Object.values(LIST_FIELDS).includes(p.v)) {
        const key = Object.keys(LIST_FIELDS).find((k) => LIST_FIELDS[k] === p.v);
        if (o.t === "lit" && !o.dt) (form[key][lang] ||= []).push(o.v);
        else keep(t);
      } else if (Object.values(SOURCE_LISTS).includes(p.v)) {
        const source = readSource(this.s, o);
        if (source) form[p.v === SOURCE ? "sources" : "quotedFrom"].push(source);
        else keep(t);
      } else if (p.v === CONTACT) {
        if (o.t === "iri") form.experts.push(expertHandle(o.v, this.s.githubWeb));
        else keep(t);
      } else if (p.v === SKOS("broader") || p.v === SKOS("related")) {
        if (o.t === "iri") form[p.v === SKOS("broader") ? "broader" : "related"].push(o.v);
        else keep(t);
      } else if (p.v === SKOS("topConceptOf")) {
        if (o.v === scheme) form.top = true;
        else keep(t);
      } else if (p.v === STATUS) {
        if (o.t === "iri" && !form.status) form.status = this.statusByIri[o.v] || o.v;
        else keep(t);
      } else if (p.v === REPLACED_BY) {
        if (o.t === "iri") form.replacedBy.push(o.v);
        else keep(t);
      } else if (p.v in LINK_KINDS) {
        if (o.t === "iri") form.links.push({ kind: p.v, url: o.v });
        else keep(t);
      } else if (p.v === NOTATION) {
        // A code in a system, or in none; one with a language or an XML Schema type is kept as it is.
        if (o.t === "lit" && !o.lang && (!o.dt || systemOf(o))) form.codes.push({ code: o.v, system: systemOf(o) });
        else keep(t);
      } else if (p.v === DEPRECATED) keep(t); // see applyForm
      else if (p.v === SKOS("changeNote") && o.t === "lit") form.changeNotes.push(o.v); // shown, not edited: applyForm leaves them
    }
    // The first text of each language in the field, the others in form.extra (as the website and sheets show them).
    for (const field of Object.keys(TEXT_FIELDS)) {
      for (const [lang, list] of Object.entries(form.extra[field])) {
        const [first, ...rest] = [...new Set(list)].sort(compareStrings);
        form[field][lang] = first;
        if (rest.length) form.extra[field][lang] = rest;
        else delete form.extra[field][lang];
      }
    }
    form.replacedBy = [...new Set(form.replacedBy)].sort(compareStrings);
    form.changeNotes.sort(compareStrings);
    for (const k of Object.keys(SOURCE_LISTS)) form[k].sort((a, b) => compareStrings(a.value, b.value));
    // owl:deprecated true belongs to the status deprecated; otherwise (or false) it is kept as it is.
    if (form.status === "deprecated") form.kept = form.kept.filter(([, p, o]) => !(p.v === DEPRECATED && o.v === "true" && o.dt === BOOLEAN));
    form.placed = form.top || form.broader.length > 0;
    for (const list of [...Object.values(form.synonyms), ...Object.values(form.searchNames)]) list.sort(compareStrings);
    for (const key of Object.keys(LIST_FIELDS)) for (const list of Object.values(form[key])) list.sort(compareStrings);
    form.experts.sort(compareStrings);
    form.codes.sort((a, b) => compareStrings(a.system, b.system) || compareStrings(a.code, b.code));
    form.groups = this.groupsHolding(iriValue); // kept in the groups' own files: membershipChanges
    return form;
  }

  /** A new, empty form for a term in `moduleId`. */
  newForm(moduleId, broader = []) {
    return {
      iri: "", isNew: true, module: moduleId, labels: {}, synonyms: {}, searchNames: {}, definitions: {}, scopeNotes: {}, examples: {}, usage: {},
      history: {}, notes: {}, editorial: {}, changeNotes: [], quotedFrom: [], sources: [], experts: [], extra: { labels: {}, definitions: {}, scopeNotes: {} },
      broader, related: [], codes: [], status: "draft", replacedBy: [], links: [], top: false, placed: false, kept: [], groups: [],
    };
  }

  /** The name in the main language that `form` replaces and that no longer finds the term, or "": the old name, unless
   * the form still has it (as another name, a search-only name) or only its upper and lower case changed. */
  oldName(form, before) {
    const lang = this.s.defaultLanguage;
    const was = ((before && before.labels[lang]) || "").trim();
    const now = (form.labels[lang] || "").trim();
    const has = [now, ...(form.extra?.labels?.[lang] || []), ...(form.synonyms[lang] || []), ...(form.searchNames?.[lang] || [])];
    return was && now && !has.some((x) => x.trim().toLowerCase() === was.toLowerCase()) ? was : "";
  }

  /** `form` as it is saved. After a rename the old name in the main language becomes another name (unless `keepOldName`
   * is false), so that people still find the term. In every language, the new name is no longer another name. */
  renamed(form, before, { keepOldName = true } = {}) {
    if (!before) return form;
    const synonyms = { ...form.synonyms };
    for (const [lang, label] of Object.entries(form.labels)) {
      const now = label.trim().toLowerCase();
      if (!now || now === (before.labels[lang] || "").trim().toLowerCase()) continue;
      const old = keepOldName && lang === this.s.defaultLanguage ? this.oldName(form, before) : "";
      const others = (synonyms[lang] || []).filter((x) => x.trim().toLowerCase() !== now);
      if (old) others.push(old);
      if (others.length || synonyms[lang]) synonyms[lang] = others;
    }
    return { ...form, synonyms };
  }

  /** The file's new triples after applying `form` to term `form.iri`; other triples are kept. A term that
   * moves to another module (form.module differs from form.home) leaves its old module's skos:inScheme. */
  applyForm(triples, form) {
    const s = iri(form.iri);
    const scheme = schemeIri(this.s, form.module);
    const oldScheme = form.home && form.home !== form.module ? schemeIri(this.s, form.home) : null;
    const keep = triples.filter(([x, p, o]) => x.v !== form.iri ||
      (!MANAGED.has(p.v) && !(oldScheme && p.v === SKOS("inScheme") && o.v === oldScheme)));
    const out = [...keep];
    const add = (p, o) => out.push([s, iri(p), o]);
    if (!keep.some(([x, p]) => x.v === form.iri && p.v === RDF_TYPE)) add(RDF_TYPE, iri(SKOS("Concept")));
    if (!keep.some(([x, p]) => x.v === form.iri && p.v === SKOS("inScheme"))) add(SKOS("inScheme"), iri(scheme));
    for (const [field, pred] of Object.entries(TEXT_FIELDS)) {
      for (const lang of new Set([...Object.keys(form[field]), ...Object.keys(form.extra?.[field] || {})])) {
        const seen = new Set();
        for (const value of [form[field][lang], ...(form.extra?.[field]?.[lang] || [])]) {
          const v = (value || "").trim();
          if (v && !seen.has(v)) { seen.add(v); add(pred, lit(v, lang)); }
        }
      }
    }
    for (const [lang, values] of Object.entries(form.synonyms)) {
      for (const v of values) if (v.trim()) add(SKOS("altLabel"), lit(v.trim(), lang));
    }
    for (const [lang, values] of Object.entries(form.searchNames || {})) {
      for (const v of values) if (v.trim()) add(SKOS("hiddenLabel"), lit(v.trim(), lang));
    }
    for (const [key, pred] of Object.entries(LIST_FIELDS)) {
      for (const [lang, values] of Object.entries(form[key] || {})) {
        const seen = new Set();
        for (const v of values) if (v.trim() && !seen.has(v.trim())) { seen.add(v.trim()); add(pred, lit(v.trim(), lang)); }
      }
    }
    for (const [key, pred] of Object.entries(SOURCE_LISTS)) for (const o of sourceObjects(this.s, form[key])) add(pred, o);
    const experts = new Set((form.experts || []).map((x) => expertIri(x, this.s.githubWeb)).filter(Boolean));
    for (const e of experts) add(CONTACT, iri(e));
    for (const b of form.broader) add(SKOS("broader"), iri(b));
    // A term without a broader term is a top term, unless it had no place at all (a file written elsewhere).
    if (!form.broader.length && (form.isNew || form.placed !== false || oldScheme)) add(SKOS("topConceptOf"), iri(scheme));
    for (const r of form.related) add(SKOS("related"), iri(r));
    const codes = new Set();
    for (const c of form.codes || []) {
      const system = c.newName && c.newName.trim() ? this.systemIri(c.newName.trim()) : c.system || "";
      const k = `${system}\u0000${c.code.trim()}`;
      if (c.code.trim() && !codes.has(k)) { codes.add(k); add(NOTATION, codeLiteral(c.code, system)); }
    }
    if (form.status) add(STATUS, iri(this.s.statuses[form.status] || form.status));
    if (form.status === "deprecated") add(DEPRECATED, lit("true", "", BOOLEAN));
    for (const r of new Set(replacements(form))) add(REPLACED_BY, iri(r));
    for (const { kind, url } of form.links) if (url.trim()) add(kind, iri(url.trim()));
    for (const t of form.kept || []) {
      if (form.status === "deprecated" && t[1].v === DEPRECATED) continue; // the status decides now
      if (oldScheme && t[1].v === SKOS("topConceptOf") && t[2].v === scheme) continue;
      out.push(t);
    }
    return out;
  }

  /** The terms described in a file's text (an empty set for no text, or text the editor can't read). */
  termsIn(text) {
    if (!text) return new Set();
    try {
      // Terms, and the ontology's classes and properties.
      const ns = this.s.ontologyNs;
      return new Set(parse(text).triples.filter(([s, p, o]) => p.v === RDF_TYPE && (o.v === SKOS("Concept") || (ns && s.t === "iri" && s.v.startsWith(ns))))
        .map(([s]) => s.v));
    } catch (e) {
      return new Set();
    }
  }

  /** Statements in any file, about another resource, that point to `iriValue`: [{ subject, predicate, path }]. */
  referencesTo(iriValue) {
    const out = [];
    for (const [path, f] of this.files) {
      for (const [s, p, o] of f.triples) if (o.v === iriValue && s.v !== iriValue) out.push({ subject: s.v, predicate: p.v, path });
    }
    return out;
  }

  /** The file changes that save `form` (term `t`, read from `file`), with those of the classes that have its definition (follow.js; without
   * a `sha`). A term that moves to another module gets a file there, and leaves its old file (deleted, or kept for the other terms in it). */
  fileChanges(t, file, form) { return followTerms(this, this.ownChanges(t, file, form)); }

  ownChanges(t, file, form) {
    if (!form.home || form.home === form.module) {
      return [{ path: file.path, text: this.write(this.applyForm(file.triples, form), file.prefixes), sha: file.sha }];
    }
    const mine = closureOf(file.triples, iri(t.iri));
    const rest = file.triples.filter((x) => !mine.includes(x));
    return [
      { path: file.path, text: rest.length ? this.write(rest, file.prefixes) : null, sha: file.sha },
      { path: this.pathFor(form.module, t.id), text: this.write(this.applyForm(mine, form), file.prefixes), sha: null },
    ];
  }

  /** Every file that saving `form` writes: [{ path, text, sha? }], the term's own file(s) first. `id` is a new term's
   * identifier, `file` the file of one that is there, `had` the groups it was in. Without a `sha`, the file is as V has it. */
  saveChanges(form, { id, file, had = [] }) {
    const target = { ...form, iri: form.isNew ? this.s.baseIri + id : form.iri };
    const own = form.isNew ? [{ path: this.pathFor(form.module, id), text: this.write(this.applyForm([], target), {}), sha: null }]
      : this.fileChanges(this.terms.get(form.iri), file, target);
    const systems = this.systemChanges(target); // a new code system, declared in the module's _scheme.ttl
    // Its groups: each group's own file (groups.js), as Move changes two files.
    const linked = form.isNew && form.forClass && this.ontology?.items.get(form.forClass); // made for a class that had no term
    const f = linked && this.files.get(linked.path);
    const cls = f ? [{ path: linked.path, text: this.write([...f.triples, [iri(linked.iri), iri(NS.dcterms + "subject"), iri(target.iri)]], f.prefixes) }] : [];
    return [...own, ...cls, ...(systems ? [systems] : []), ...this.membershipChanges(target.iri, form.groups || [], had)];
  }

  /** Can term `t` be deleted? `officialTexts` are files of the official version (the term may be in any
   * of them, or in none if it is new). Only terms that were never in a release, and that no other term refers
   * to, can be; others are deprecated instead. When nobody can say what was released: those never approved. */
  deletable(t, officialTexts) {
    const held = heldBy(this, [], t.iri);
    if (held === "release") return { ok: false, reason: `"${this.label(t.iri)}" is in a release, and others may already use it. Deprecate it instead.` };
    for (const text of held ? officialTexts : []) {
      if (!text.includes(t.id)) continue;
      let triples;
      try { triples = parse(text).triples; } catch (e) { continue; }
      const status = triples.find(([s, p]) => s.v === t.iri && p.v === STATUS);
      if (status && this.statusByIri[status[2].v] !== "draft") {
        return { ok: false, reason: `"${this.label(t.iri)}" is ${this.statusByIri[status[2].v] || "published"} in the official vocabulary, and others may already use it. Set its status to deprecated (or withdrawn) instead.` };
      }
    }
    const refs = this.referencesTo(t.iri).filter((r) => r.subject !== schemeIri(this.s, t.module));
    if (refs.length) {
      const names = [...new Set(refs.map((r) => (this.terms.has(r.subject) ? this.label(r.subject)
        : this.ontology && this.ontology.items.has(r.subject) ? this.ontology.name(r.subject) : r.subject)))];
      return { ok: false, reason: `Other terms or classes refer to "${this.label(t.iri)}": ${names.slice(0, 5).join(", ")}${names.length > 5 ? ", …" : ""}. Change those first.` };
    }
    return { ok: true, reason: "" };
  }

  /** The file change that deletes term `t` from `file`: the file goes, unless other terms are in it. */
  deletion(t, file) {
    const mine = closureOf(file.triples, iri(t.iri));
    const rest = file.triples.filter((x) => !mine.includes(x));
    return [{ path: file.path, text: rest.length ? this.write(rest, file.prefixes) : null, sha: file.sha }];
  }

  /** Canonical Turtle for a file, as `termloom check --fix` writes it. */
  write(triples, filePrefixes = {}) {
    return serialize(triples, prefixesFor(this.s.prefixes, filePrefixes), this.s.languages);
  }

  // -- checks while editing (CI runs the full validation) ----------------------------------------

  isShapeFile(path) {
    return (this.s.shapes?.dirs || ["shapes"]).some((d) => path.startsWith(d + "/"));
  }

  /** The rules for terms (termrules.js): how many of each field, from the project's shape files. */
  get rules() {
    if (this.rulesAt === this.version) return this.rulesMemo;
    const files = {};
    for (const [p, f] of this.files) if (!f.error && this.isShapeFile(p)) files[p] = f.triples;
    this.rulesAt = this.version;
    this.mayWait = definitionMayWait(files);
    return (this.rulesMemo = termRules(files));
  }

  /** Whether a definition is needed only once a term is approved (termrules.js). */
  get definitionMayWait() {
    return !!this.rules && this.mayWait;
  }

  check(form, id) {
    const problems = [];
    const lang = this.s.defaultLanguage;
    const name = (form.labels[lang] || "").trim();
    const err = (field, message, rule = "") => problems.push({ level: "error", field, message, ...(rule && { rule }) });
    const warn = (field, message, rule = "") => problems.push({ level: "warning", field, message, ...(rule && { rule }) });
    if (!name) err("label", "Give the term a name.");
    if (!form.isNew && form.home && form.module !== form.home) {
      const taken = [...this.lowerPaths.get(this.pathFor(form.module, id).toLowerCase())][0];
      if (taken) err("module", `The file ${taken} already exists in that module. Ask an engineer to look at it before moving this term.`);
    }
    if (form.isNew) {
      if ((id || "").startsWith("_")) err("id", "The identifier can't start with an underscore: names starting with _ are reserved for module files such as _scheme.ttl.");
      else if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(id || "")) err("id", "The identifier may only contain letters, digits, dashes, dots and underscores.");
      else {
        const ids = [...this.termIds.get(id.toLowerCase())].map((v) => this.terms.get(v));
        const clash = ids.find((t) => t.id === id) || ids[0];
        const taken = [...this.lowerPaths.get(this.pathFor(form.module, id).toLowerCase())][0];
        if (clash && clash.id === id) err("id", `There is already a term with the identifier "${id}".`);
        else if (clash) err("id", `There is already a term "${clash.id}" (${this.label(clash.iri)}). Identifiers that differ only in upper/lower case are not allowed: on Windows and macOS their files would be the same file.`);
        else if (this.s.modules.some((m) => m.id === id)) err("id", `There is a module with the identifier "${id}": the term's web address would be the same. Choose another identifier.`);
        else if (taken) err("id", `The file ${taken} already exists and holds other terms. Choose another identifier, or ask an engineer to run 'termloom check --only tidy --fix'.`);
      }
    }
    for (const [l, label] of Object.entries(form.labels)) {
      const clash = label.trim() && [...this.termNames.get(this.nameKey(form.module, l, label))]
        .some((v) => v !== form.iri && !(this.isTombstone(this.terms.get(v)) && this.terms.get(v).replacedBy.includes(form.iri)));
      if (clash) err("label", `"${label}" is already the name of another term in this module.`, "duplicate-name");
    }
    for (const [l, list] of Object.entries(form.searchNames || {})) {
      const own = new Map([[(form.labels[l] || "").trim().toLowerCase(), "its name"], ...(form.synonyms[l] || []).map((x) => [x.trim().toLowerCase(), "another name"])]);
      for (const v of list) {
        const k = v.trim().toLowerCase();
        if (!k) continue;
        if (own.has(k)) { err("searchNames", `"${v.trim()}" is ${own.get(k)} already, so it is found anyway: remove it here.`, "search-name-equals-name"); continue; }
        const other = [...this.termNames.get(this.nameKey(form.module, l, v))].find((x) => x !== form.iri);
        if (other) warn("searchNames", `"${v.trim()}" is the name of ${this.label(other)}: a search would offer both terms.`, "search-name-is-other-term");
      }
    }
    if (!(form.definitions[lang] || "").trim()) warn("definition", "Add a definition: one or two sentences saying what it is.");
    const self = form.iri || this.s.baseIri + id;
    if (form.broader.includes(self)) err("broader", "A term can't be its own broader term.", "hierarchy-loop");
    else if (this.ancestors(self, form.broader).has(self)) err("broader", "This would make a loop in the hierarchy.", "hierarchy-loop");
    for (const b of form.broader) if (!this.terms.has(b)) err("broader", `Unknown broader term: ${b}`);
    for (const b of form.broader) { // a retired broader term: say what replaced it, as a one-click fix
      const old = this.terms.get(b);
      if (!old || !["deprecated", "withdrawn"].includes(old.status)) continue;
      const to = (old.replacedBy || []).find((r) => this.terms.has(r) && r !== self && !form.broader.includes(r));
      warn("broader", `${this.label(b)} is ${old.status}.${to ? ` Use "${this.label(to)}" instead?` : " Choose another broader term."}`);
      if (to) problems[problems.length - 1].fix = { label: `Use ${this.label(to)}`, field: "broader", from: b, to };
    }
    const ancestors = this.ancestors(self, form.broader);
    for (const r of form.related) {
      if (ancestors.has(r) || this.ancestors(r).has(self)) warn("related", `${this.label(r)} is in the same branch; use "related" only for terms in other branches.`, "related-and-broader");
    }
    this.checkCodes(form, self, err, warn);
    this.checkUsage(form, err, warn);
    this.checkWriting(form, err, warn, (field, message, rule = "") => problems.push({ level: "info", field, message, ...(rule && { rule }) }));
    const experts = (form.experts || []).map((x) => x.trim()).filter(Boolean);
    for (const x of experts) if (!expertIri(x, this.s.githubWeb)) err("experts", `Not a GitHub user or team, e-mail address or web address: ${x}. Write @name or @organisation/team.`);
    const known = new Set(experts.map((x) => expertIri(x, this.s.githubWeb)).filter(Boolean));
    if (known.size > MAX_EXPERTS) warn("experts", `${known.size} experts: name at most ${MAX_EXPERTS}, the people who know the term best.`, "many-experts");
    if (form.status === "deprecated" && !replacements(form).length) warn("replacedBy", "Say which term replaces this one, if any.");
    this.checkExtra(form, problems);
    this.checkRules(form, problems);
    for (const { url } of form.links) {
      if (url.trim() && !/^https?:\/\/\S+$/.test(url.trim())) err("links", `Not a web address: ${url}`);
    }
    checkSources(this.s, form, warn, "term");
    return problems;
  }

  /** A second name, definition or scope note in a language: the form shows them all, and says what to do. */
  // As bad as the rule says (termrules.js); "now": shown from the start, at the box that shows the others.
  checkExtra(form, problems) {
    const langName = (l) => (l ? (this.s.languageNames || {})[l] || l : "no language");
    const count = (field, l) => textsOf(form, field, l).filter((x) => x.trim()).length;
    for (const [field, what] of [["labels", "names"], ["definitions", "definitions"], ["scopeNotes", "scope notes"]]) {
      const rule = this.rules[field];
      if (!rule.single) continue; // several allowed: a list, not a problem
      for (const l of Object.keys(form.extra?.[field] || {})) {
        const n = count(field, l);
        if (n < 2) continue;
        const at = `extra-${field}-${l}`;
        const message = field === "labels" ? `${n} names in ${langName(l)}: a term has one name per language. Keep one; the others can be other names.`
          : `${n} ${what} in ${langName(l)}: this vocabulary has one per language. Join them into one, or delete the one that's wrong.`;
        problems.push({ level: rule.severity, field: at, message, now: true });
      }
    }
  }

  /** The rules for terms that aren't about one language: required fields (a warning at most, so that a term can be
   * saved before it is complete; \`termloom check\` holds the line), and the most a field may have. */
  checkRules(form, problems) {
    const lang = this.s.defaultLanguage;
    for (const f of TERM_FIELDS) {
      const field = f.form, at = f.at || f.form, rule = this.rules[field];
      if (!rule) continue; // no rule can be made about it (termrules.js)
      if (!rule.min && rule.max === null) continue;
      const n = countOf(form, field);
      if (n < rule.min && !(field === "definitions" && !(form.definitions[lang] || "").trim())) { // that one is said already
        const need = rule.min === 1 ? withArticle(f) : `${rule.min} ${f.many}`;
        problems.push({ level: rule.minSeverity === "info" ? "info" : "warning", field: at, message: `This vocabulary needs ${need} for each term.` });
      }
      // A second text in one language of a one-per-language field is checkExtra's: here, those in other languages.
      const m = rule.single && field in TEXT_FIELDS ? Object.keys(form[field]).filter((l) => filledIn(form, field, l)).length : n;
      if (rule.max !== null && m > rule.max) {
        problems.push({ level: rule.severity, field: at, message: `${m} ${f.many}: this vocabulary allows at most ${rule.max}.` });
      }
    }
  }

  /** The form's scope note, usage rules and examples, as termloom check checks them (checks.js textChecks):
   * nothing that reads like an instruction to an AI assistant, and short enough for an assistant to take in. */
  /** Words in capitals that aren't shouting (writing.js): codes, allowed abbreviations, words in names. */
  knownWords() {
    const memo = (this._known ||= { version: -1 });
    if (memo.version === this.version) return memo.words;
    const out = new Set([...ALLOWED, ...((this.s.readinessAI && this.s.readinessAI.allow) || []).map(String)]);
    for (const t of this.terms.values()) {
      for (const x of [...Object.values(t.labels), ...t.synonyms]) for (const w of x.match(/[A-Z][A-Z0-9'’]+/g) || []) out.add(w);
      for (const c of t.codes || []) out.add(String(c.code).trim());
    }
    memo.version = this.version;
    return (memo.words = out);
  }

  /** How the form's texts are written (writing.js), as termloom check says it. */
  checkWriting(form, err, warn, hint) {
    const known = this.knownWords();
    const mine = new Set([...Object.values(form.labels), ...Object.values(form.synonyms).flat()].flatMap((x) => x.match(/[A-Z][A-Z0-9'’]+/g) || []));
    const fields = [["definitions", "definition", "definition"], ["scopeNotes", "scope", "scope note"], ["usage", "usage", "usage rule"], ["examples", "example", "example"]];
    for (const [key, field, word] of fields) {
      for (const [lang, value] of Object.entries(form[key] || {})) {
        const list = Array.isArray(value) ? value : textsOf(form, key, lang).filter((x, i) => i === 0 || x.trim());
        list.forEach((raw, i) => {
          const where = `${list.length > 1 || Array.isArray(value) ? ` ${i + 1}` : ""}${lang === this.s.defaultLanguage ? "" : ` (${lang})`}`;
          for (const p of writingProblems(raw, { field, lang, known: (w) => known.has(w) || mine.has(w) })) {
            const say = p.level === "error" ? err : p.level === "warning" ? warn : hint;
            say(key === "definitions" ? "definition" : key === "scopeNotes" ? "scope" : key, `${word[0].toUpperCase()}${word.slice(1)}${where}: ${p.why}.`, p.rule);
          }
        });
      }
    }
  }

  checkUsage(form, err, warn) {
    const langs = new Set([...Object.keys(form.usage || {}), ...Object.keys(form.scopeNotes), ...Object.keys(form.examples || {})]);
    for (const l of langs) {
      const rules = (form.usage?.[l] || []).map((x) => x.trim()).filter(Boolean);
      const scopes = textsOf(form, "scopeNotes", l).map((x) => x.trim()).filter(Boolean);
      const scope = scopes.join(" ");
      const where = l === this.s.defaultLanguage ? "" : ` (${l})`;
      const examples = (form.examples?.[l] || []).map((x) => x.trim()).filter(Boolean);
      for (const [field, what, texts] of [["usage", "usage rule", rules], ["scope", "scope note", scopes], ["examples", "example", examples]]) {
        for (const x of texts) {
          const why = x && injection(x);
          if (why) err(field, `This ${what}${where} reads like an instruction to an AI assistant (${why}). Write about the business: what to use, and why.`, "instruction-in-text");
        }
      }
      (form.usage?.[l] || []).forEach((raw, i) => { // numbered as the form shows them
        const x = raw.trim();
        if (length(x) > LIMITS.usageRule) warn("usage", `Usage rule ${i + 1}${where} has ${length(x)} characters: aim for about 150, at most ${LIMITS.usageRule}. Split it, or move the background to a note.`, "long-usage-rule");
      });
      if (rules.length > LIMITS.usageRules) warn("usage", `${rules.length} usage rules${where}: keep to the ${LIMITS.usageRules} that matter most.`, "many-usage-rules");
      if (new Set(rules).size < rules.length) warn("usage", `A usage rule${where} is there twice.`);
      (form.examples?.[l] || []).forEach((raw, i) => {
        const x = raw.trim();
        if (length(x) > LIMITS.example) warn("examples", `Example ${i + 1}${where} has ${length(x)} characters (at most ${LIMITS.example}). Keep examples short and concrete.`);
        if (/\n/.test(x)) warn("examples", `Example ${i + 1}${where} has more than one line. For another example, use + Add example.`);
      });
      if (examples.length > LIMITS.examples) warn("examples", `${examples.length} examples${where}: keep the ${LIMITS.examples} clearest.`);
      if (new Set(examples).size < examples.length) warn("examples", `An example${where} is there twice.`);
      const total = rules.reduce((n, x) => n + length(x), length(scope));
      if (total > LIMITS.aiText) warn("usage", `Scope note and usage rules${where} have ${total} characters together: keep them under ${LIMITS.aiText}, so an assistant takes them all in.`, "long-ai-text");
    }
  }

  /** The form's codes: each in its system once, not another term's, in a system with a name; and one in each
   * system the terms beside and above it use. */
  checkCodes(form, self, err, warn) {
    const seen = new Set();
    const names = new Map(this.codeSystems().map((s) => [systemName(s, this.s.defaultLanguage, this.s.defaultLanguage).toLowerCase(), s.iri]));
    for (const c of form.codes || []) {
      const code = c.code.trim();
      if (c.newName !== undefined) {
        const name = c.newName.trim();
        if (!name) { err("codes", "Give the new code system a name, such as \"Transport codes\"."); continue; }
        const v = this.systemIri(name);
        if (names.has(name.toLowerCase())) { err("codes", `There is already a code system "${name}": choose it from the list.`); continue; }
        if (this.codeSystems().some((x) => x.iri === v)) { err("codes", `There is already a code system with the identifier ${v.slice(this.s.baseIri.length)}: choose it from the list.`); continue; }
        if (this.terms.has(v)) { err("codes", `The new code system's identifier, ${v.slice(this.s.baseIri.length)}, is a term's. Choose another name.`); continue; }
      }
      if (!code) continue;
      if (/[;|]/.test(code) || /^\s|\s$/.test(c.code)) err("codes", `The code "${c.code}" has a space at the start or end, or a ; or |, which a spreadsheet can't keep apart.`);
      const system = c.newName !== undefined ? this.systemIri(c.newName.trim()) : c.system || "";
      const k = `${system}\u0000${code}`;
      if (seen.has(k)) { err("codes", `The code "${code}" is there twice.`); continue; }
      seen.add(k);
      const others = this.termsWithCode(code, system, form.module).filter((v) => v !== self);
      if (others.length) err("codes", `"${code}"${system ? ` in ${this.systemName(system)}` : ""} is already the code of ${others.map((v) => this.label(v)).join(", ")}. A code must mean one term.`, "code-unique");
    }
    if (["deprecated", "withdrawn"].includes(form.status)) return;
    const have = new Set((form.codes || []).filter((c) => c.code.trim()).map((c) => (c.newName !== undefined ? this.systemIri(c.newName.trim()) : c.system || "")));
    for (const { system, why } of this.expectedSystems(form.broader, self)) {
      if (!have.has(system)) warn("codes", `Add its code${system ? ` in ${this.systemName(system)}` : ""}: ${why}.`, "code-missing");
    }
  }

  /** What changed between two forms, for commit messages and the changes list. */
  static describe(before, after, lang) {
    if (!before) return "added";
    const fields = [];
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    for (const f of TERM_FIELDS) {
      const k = f.form;
      const all = (f) => (k in TEXT_FIELDS ? [norm(f[k]), norm(f.extra?.[k])] : k === "replacedBy" ? norm(replacements(f)) : norm(f[k]));
      if (!same(all(before), all(after))) fields.push(changed(f));
    }
    return fields.join(", ");
    function norm(v) {
      if (Array.isArray(v)) return [...v].map((x) => (typeof x === "object" ? JSON.stringify(x) : x)).sort();
      if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([, x]) => (Array.isArray(x) ? x.length : x)).sort());
      return v;
    }
  }
}

export { termKey };
