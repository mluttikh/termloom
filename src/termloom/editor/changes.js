// What changed between two versions of the project, once, for everything that says so: the pull request's summary, who
// approves it (routing.py), the release notes and a proposal's preview. It compares what the files say, statement by
// statement, never their words: a rule is the same when all its parts are, however the files are written. For each
// thing that changed it gives its fields' old and new values in words, and why the change is minor or major.
//
// **Minor** changes add to what is there without changing what it means: other names, examples, notes, related terms,
// mappings, translations, a new draft term or individual, a new group. **Major** changes change meaning or structure, or
// what AI assistants are told: a name or definition in the main language, a broader term or class, rules (also those
// about no single class), usage rules in any language, a status, removing a term or a member of a group, a new class or
// property, and everything termloom has no field for. fields.js says it per field (`change`, `told`).
//
//   describeChanges(files, old, options)   [{subject, kind, entity, label, curie, parents, definition, fields, reasons}]
//
// With `items`, for the Review room (reviewroom.js), each also has `id`, `paths` and `changes`: what a reviewer can accept
// or leave out on its own, each with the statements it takes away and adds, and its own reasons (see itemsOf).
//
// Pure, without the DOM; Python runs it in V8 (forpython.js).
import { NS, compareStrings, parse } from "./turtle.js";
import { ruleWords } from "./expressions.js";
import { changed as fieldWord, fieldOf, labelOf, withArticle } from "./fields.js";
import { isGroup } from "./groups.js";
import { Graph } from "./store.js";

const SKOS = (n) => NS.skos + n, OWL = (n) => NS.owl + n, RDFS = (n) => NS.rdfs + n, RDF = (n) => NS.rdf + n;
const TYPE = RDF("type"), FIRST = RDF("first"), REST = RDF("rest");
const CLASSES = [OWL("Class"), RDFS("Class")];
const PROPERTIES = ["ObjectProperty", "DatatypeProperty", "AnnotationProperty"].map(OWL).concat(RDF("Property"));
const TITLE = NS.dcterms + "title";
const node = (v) => ({ t: "iri", v });
const uniq = (xs) => [...new Set(xs)];
const listOf = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const localName = (v) => v.split(/[/#]/).pop() || v;

/** The items of a well-formed list, or null: the list has a loop, or its nodes say more than an item and the rest. */
function plainList(g, head) {
  const items = [], seen = new Set();
  let at = head;
  while (at.t === "bnode") {
    const says = g.about(at), first = says.find((t) => t[1].v === FIRST), rest = says.find((t) => t[1].v === REST);
    if (says.length !== 2 || !first || !rest || seen.has(at.v)) return null;
    seen.add(at.v);
    items.push(first[2]);
    at = rest[2];
  }
  return items.length && at.v === RDF("nil") ? items : null;
}

/** A value by all it says, so that the same rule written twice compares equal, and two different ones never do. */
export function exactly(g, o, seen = new Set()) {
  if (o.t === "iri") return `<${o.v}>`;
  if (o.t === "lit") return JSON.stringify(o.v) + (o.lang ? `@${o.lang.toLowerCase()}` : "") + (o.dt ? `^^${o.dt}` : "");
  if (seen.has(o.v)) return "[…]";
  const inside = new Set(seen).add(o.v);
  const items = plainList(g, o);
  if (items) return `(${items.map((x) => exactly(g, x, inside)).join(" ")})`;
  return `[${g.about(o).map(([, p, x]) => `${p.v} ${exactly(g, x, inside)}`).sort().join("; ")}]`;
}

/** One version of the project: its statements, and what to call things in it. */
class Version {
  constructor(g, files, { settings, modules, prefixes, names }) {
    this.g = g;
    this.files = files;
    this.s = settings;
    this.lang = settings.defaultLanguage;
    this.modules = modules;
    this.prefixes = prefixes;
    this.names = names;
    this.home = new Map(); // IRI -> the file it is in, for what changed: the first that says what it is
    this.paths = new Map(); // IRI -> every file that says something about it
    this.statusNames = new Map(Object.entries(settings.statuses).map(([name, v]) => [v, name]));
  }

  objects(s, p) { return this.g.objects(node(s), p); }

  name(v, names = {}) {
    let labels = this.objects(v, SKOS("prefLabel"));
    if (!labels.length) labels = [...this.objects(v, RDFS("label")), ...this.objects(v, TITLE)];
    labels = labels.filter((o) => o.t === "lit");
    if (!labels.length) return names[v] || localName(v);
    return (labels.find((o) => o.lang === this.lang) || labels.find((o) => !o.lang) || { v: labels.map((o) => o.v).sort(compareStrings)[0] }).v;
  }

  curie(v) {
    let best = null;
    for (const [p, ns] of Object.entries(this.prefixes)) if (v.startsWith(ns) && (!best || ns.length > best[1].length)) best = [p, ns];
    return best ? `${best[0]}:${v.slice(best[1].length)}` : v;
  }

  /** A value in words. `precise`: also the kind of each value in a rule, for two that read the same. */
  words(o, p = "", precise = false) {
    const kind = (x) => (x.dt ? ` (${localName(x.dt)})` : precise && !x.lang ? " (text)" : "");
    if (o.t === "lit") return `"${o.v}"${o.lang ? ` (${o.lang})` : precise ? kind(o) : ""}`;
    if (o.t === "bnode") {
      const name = (v) => this.name(v, this.names);
      if (p === SKOS("memberList")) return uniq(this.g.list(o).map((x) => (x.t === "iri" ? name(x.v) : x.t === "lit" ? x.v : ruleWords(this.g, x, name)))).join(", ");
      return ruleWords(this.g, o, name, precise ? (x) => x.v + kind(x) : undefined);
    }
    if (this.statusNames.has(o.v)) return this.statusNames.get(o.v);
    return this.g.about(o).length ? this.name(o.v) : this.curie(o.v);
  }

  /** What thing `s` is: "term", "class", ... */
  entity(s) {
    const types = this.objects(s, TYPE).map((o) => o.v), own = (ns) => Boolean(ns) && s.startsWith(ns);
    if (types.includes(SKOS("ConceptScheme"))) return "module";
    if (types.includes(SKOS("Concept"))) return "term";
    if (isGroup(this.g, node(s))) return "group";
    if (types.some((t) => CLASSES.includes(t))) return "class";
    if (types.some((t) => PROPERTIES.includes(t))) return "property";
    if (types.length && (own(this.s.individualsNs) || (types.includes(OWL("NamedIndividual")) && own(this.s.ontologyNs)))) return "individual";
    return "resource";
  }

  moduleOf(path) { return this.modules.find((m) => path.startsWith(`${m.path}/`)) || { id: "", title: "" }; }

  /** Everything it says about `s`: Map(property and exact value -> [property, value, triple]). An ordered group's items
   * are its members too (SKOS S36), without a triple of their own. */
  statements(s) {
    const out = new Map(), members = [];
    for (const t of this.g.about(node(s))) {
      const [, p, o] = t, key = `${p.v} ${exactly(this.g, o)}`;
      if (!out.has(key)) out.set(key, [p.v, o, t]);
      if (p.v === SKOS("memberList")) members.push(...this.g.list(o).filter((x) => x.t !== "bnode"));
    }
    for (const x of members) {
      const key = `${SKOS("member")} ${exactly(this.g, x)}`;
      if (!out.has(key)) out.set(key, [SKOS("member"), x, null]);
    }
    return out;
  }

  /** Triple `t` with all that its value says. */
  whole(t) {
    const out = [], seen = new Set(), todo = [t];
    for (let x = todo.pop(); x; x = todo.pop()) {
      out.push(x);
      if (x[2].t !== "bnode" || seen.has(x[2].v)) continue;
      seen.add(x[2].v);
      todo.push(...this.g.about(x[2]));
    }
    return out;
  }
}

/** The rules of a file about no single thing, such as "these classes never overlap": the blank nodes nothing in it points
 * to (and any that only point to each other). */
export function unnamedRules(g, triples) {
  const blank = new Map(triples.filter(([s]) => s.t === "bnode").map(([s]) => [s.v, s]));
  const reached = new Set();
  const reach = (o) => {
    const todo = [o];
    for (let x = todo.pop(); x; x = todo.pop()) {
      if (x.t !== "bnode" || reached.has(x.v)) continue;
      reached.add(x.v);
      todo.push(...g.about(x).map((t) => t[2]));
    }
  };
  for (const [s, , o] of triples) if (s.t === "iri") reach(o);
  const pointed = new Set(triples.map(([, , o]) => o).filter((o) => o.t === "bnode").map((o) => o.v));
  const out = [];
  for (const pass of [(v) => !pointed.has(v), () => true]) {
    for (const [v, x] of blank) if (!reached.has(v) && pass(v)) { out.push(x); reach(x); }
  }
  return out;
}

/** A rule about no single thing, as a sentence; "" for one termloom has no words for. */
function sentence(version, x) {
  const { g } = version, name = (v) => version.name(v, version.names), say = (o) => ruleWords(g, o, name);
  const types = g.objects(x, TYPE).map((o) => o.v);
  const members = [OWL("members"), OWL("distinctMembers")].flatMap((p) => g.objects(x, p)).flatMap((o) => g.list(o)).map(say);
  if (members.length) {
    if (types.includes(OWL("AllDisjointClasses")) || types.includes(OWL("AllDisjointProperties"))) return `${listOf(members)} never overlap`;
    if (types.includes(OWL("AllDifferent"))) return `${listOf(members)} are different`;
  }
  const said = [[RDFS("subClassOf"), "is a kind of"], [OWL("equivalentClass"), "is exactly the same as"], [OWL("disjointWith"), "never overlaps with"]]
    .flatMap(([p, words]) => g.objects(x, p).map((o) => `${say(x)} ${words} ${say(o)}`));
  return listOf(said);
}

/**
 * What changed. `files`: Map path -> {triples}, the project as it is; `old`: {path: Turtle, or null for a file that
 * wasn't there}, the files that changed as they were. Options: `settings` (engine.py settings), `modulesBefore` (the
 * modules as they were), `prefixes`, and `names`: {IRI: name} of things of other ontologies.
 *
 * Each change is {subject (its IRI; "" for a rule about no single thing), kind: "added" | "changed" | "removed", entity:
 * "term", "class", ..., label, curie, parents and definition (of something new), fields: [{id, name, many, old, new, main:
 * whether it changes in the main language}], reasons: [{level, text, module}], about: what such a rule is about ([IRI])}. `items`: see the top of this file.
 */
export function describeChanges(files, old, { settings, modulesBefore = settings.modules, prefixes = settings.prefixes, names = {}, items = false }) {
  const shape = (path) => (settings.shapes?.dirs || []).some((d) => path.split("/")[0] === d.split("/")[0]); // the SHACL rules are judged by file
  const now = new Map([...files].filter(([path]) => !shape(path)).map(([path, f]) => [path, f.triples]));
  const was = new Map(now), changed = Object.keys(old).filter((path) => !shape(path));
  for (const path of changed) {
    if (old[path] === null) was.delete(path);
    else was.set(path, parse(old[path]).triples);
  }
  const G = new Graph([...now.values()].flat());
  const pick = (from) => changed.flatMap((path) => from.get(path) || []);
  const B = new Version(G, now, { settings, modules: settings.modules, prefixes, names });
  const A = new Version(G.with(pick(now), pick(was)), was, { settings, modules: modulesBefore, prefixes, names });

  const subjects = new Set([...pick(was), ...pick(now)].filter(([s]) => s.t === "iri").map(([s]) => s.v));
  for (const X of [A, B]) {
    const typed = new Set();
    for (const path of [...X.files.keys()].sort(compareStrings)) {
      for (const [s, p] of X.files.get(path)) {
        if (s.t !== "iri" || !subjects.has(s.v)) continue;
        if (!X.home.has(s.v) || (p.v === TYPE && !typed.has(s.v))) X.home.set(s.v, path);
        if (p.v === TYPE) typed.add(s.v);
        const mine = X.paths.get(s.v);
        if (!mine) X.paths.set(s.v, [path]);
        else if (mine[mine.length - 1] !== path) mine.push(path);
      }
    }
  }
  const out = [];
  for (const s of [...subjects].sort(compareStrings)) {
    const a = A.statements(s), b = B.statements(s);
    const removed = [...a].filter(([k]) => !b.has(k)).map(([, x]) => x), added = [...b].filter(([k]) => !a.has(k)).map(([, x]) => x);
    const from = A.home.get(s) || "", to = B.home.get(s) || "";
    // The module's folder decides whose approval later changes need: a file moved to another one is a change.
    const moved = a.size > 0 && b.size > 0 && from !== to && (items || A.moduleOf(from).id !== B.moduleOf(to).id);
    if (!removed.length && !added.length && !moved) continue;
    const kind = !a.size ? "added" : !b.size ? "removed" : "changed", X = kind === "removed" ? A : B;
    const it = { subject: s, kind, entity: X.entity(s), label: X.name(s), curie: X.curie(s), parents: [], definition: "", fields: [], reasons: [] };
    if (kind === "added") {
      it.parents = added.filter(([p, o]) => p === SKOS("broader") || (p === RDFS("subClassOf") && o.t === "iri")).map(([, o]) => B.words(o)).sort(compareStrings);
      const texts = [SKOS("definition"), RDFS("comment")].flatMap((q) => added.filter(([p, o]) => p === q && o.t === "lit" && (!o.lang || o.lang === B.lang)));
      it.definition = texts.length ? texts[0][1].v : "";
    }
    const groups = kind === "changed" ? byField(removed, added) : [];
    it.fields = groups.map((f) => fieldChange(A, B, f)).sort((x, y) => compareStrings(x.name, y.name));
    if (moved && !groups.length) it.fields = [{ id: "file", name: "file", many: "files", old: [from], new: [to], main: true }];
    const place = kind === "changed" ? moveReasons(A, B, s, it) : [];
    it.reasons = kind === "changed" ? once([...place, ...reasonsOf(A, B, s, it, groups)]) : [wholeReason(X, s, it, added)];
    if (items) Object.assign(it, { id: s, paths: X.paths.get(s), changes: itemsOf(A, B, s, it, { removed, added, groups, moved: moved && [from, to], place }) });
    out.push(it);
  }
  return [...out, ...ruleChanges(A, B, changed, items)];
}

/** The changed statements by field: [{id, field, property, removed: [value], added: [value], went, came: their statements
 * in the same order}], by property. A class expression as a broader class is a rule. */
function byField(removed, added) {
  const out = new Map();
  for (const [side, list] of [["removed", removed], ["added", added]]) {
    for (const x of list) {
      const [p, o] = x, field = fieldOf(p), id = p === RDFS("subClassOf") && o.t === "bnode" ? "rule" : field?.id || p;
      if (!out.has(id)) out.set(id, { id, field, property: p, removed: [], added: [], went: [], came: [] });
      out.get(id)[side].push(o);
      out.get(id)[side === "removed" ? "went" : "came"].push(x);
    }
  }
  return [...out.values()].sort((x, y) => compareStrings(x.property, y.property) || compareStrings(x.id, y.id));
}

const inMain = (lang, o) => o.t !== "lit" || (o.lang || lang).toLowerCase() === lang.toLowerCase();

/** What values went and came, in words: [[old], [new]], in the order given. When some read the same, they differ in
 * something the words leave out: then it is said too. */
function bothInWords(A, B, property, removed, added) {
  const say = (X, list, precise) => list.map((o) => X.words(o, property, precise));
  let old = say(A, removed), new_ = say(B, added);
  if (old.some((x) => new_.includes(x))) {
    [old, new_] = [say(A, removed, true), say(B, added, true)];
    new_ = new_.map((x) => (old.includes(x) ? `${x} (its details differ)` : x));
  }
  return [old, new_];
}

function fieldChange(A, B, { id, field, property, removed, added }) {
  const name = id === "rule" ? "rule" : field ? field.one : B.curie(property);
  const [old, new_] = bothInWords(A, B, property, removed, added).map((xs) => xs.sort(compareStrings));
  return { id, name, many: field && id !== "rule" ? field.many : `${name}s`, old, new: new_, main: [...removed, ...added].some((o) => inMain(B.lang, o)) };
}

const isMajorStatus = (X, o) => ["approved", "deprecated", "withdrawn"].includes(X.statusNames.get(o.v));

/** Why something new, or something removed, is minor or major. */
function wholeReason(X, s, { kind, entity, label }, added) {
  const module = X.moduleOf(X.home.get(s) || "").id;
  if (kind === "removed") return { level: "major", text: `removes the ${entity} ${label}`, module };
  const status = added.filter(([p]) => p === NS.adms + "status").map(([, o]) => o).find((o) => isMajorStatus(X, o));
  if (!status && entity === "group") return { level: "minor", text: `adds the group ${label}`, module };
  if (!status && ["term", "individual"].includes(entity)) return { level: "minor", text: `adds the draft ${entity} ${label}`, module };
  return { level: "major", text: `adds the ${entity} ${label}${status ? ` as ${X.statusNames.get(status.v)}` : ""}`, module };
}

const once = (reasons) => reasons.filter((r, i) => reasons.findIndex((x) => x.text === r.text) === i);

/** Why a move to another module is major: the steward who loses it approves, and the one who gets it. */
function moveReasons(A, B, s, { label }) {
  const from = A.moduleOf(A.home.get(s) || ""), to = B.moduleOf(B.home.get(s) || "");
  if (from.id === to.id) return [];
  return [...(from.id ? [{ level: "major", text: `moves ${label} out of ${from.title}`, module: from.id }] : []),
    { level: "major", text: `moves ${label} (its place)`, module: to.id }];
}

/** Why the change of `s` is minor or major, field by field. */
function reasonsOf(A, B, s, { entity, label }, groups) {
  const module = B.moduleOf(B.home.get(s) || "").id;
  const out = [];
  const say = (level, text) => { out.push({ level, text, module }); };
  const has = (id) => groups.some((f) => f.id === id);
  const status = groups.find((f) => f.id === "status"), retires = status && [...status.added, ...status.removed].some((o) => isMajorStatus(B, o));
  for (const { id, field, property, added, removed } of groups) {
    const verb = !removed.length ? "adds" : !added.length ? "removes" : "changes", to = verb === "adds" ? "to" : "of";
    const what = id === "rule" ? "a rule" : !field ? B.curie(property) : field.list || verb === "adds" ? withArticle(field) : `the ${field.one}`;
    if (field?.told) { // it steers AI assistants: in every language, a steward approves
      say("major", `${verb} ${entity === "module" ? `the guidance of the module ${label}` : `${withArticle(field)} ${to} ${label}`}, which changes what AI assistants are told`);
    } else if (id === "member" && entity === "group") { // a system that uses the group loses a value when one goes
      for (const o of added) say("minor", `adds ${B.words(o)} to the group ${label}`);
      for (const o of removed) say("major", `takes ${A.words(o)} out of the group ${label}`);
    } else if (id === "order" && entity === "group") {
      if (!has("member")) say("minor", `changes the order of the group ${label}`); // else the members say it
    } else if (id !== "rule" && field?.change === "minor") {
      say("minor", `${verb} ${what} ${to} ${label}`);
    } else if (field?.change === "language") {
      if ([...added, ...removed].some((o) => inMain(B.lang, o))) say("major", `${verb} ${what} ${to} ${label}`);
      else say("minor", verb === "removes" ? `removes a translation of the ${field.one} of ${label}` : `translates the ${field.one} of ${label}`);
    } else if (id === "status") {
      say(retires ? "major" : "minor", `sets the status of ${label} to ${added.map((o) => B.words(o)).sort(compareStrings).join(", ") || "none"}`);
    } else if (id === "deprecated" && retires) {
      continue; // the status says it
    } else if (id === "broader" || id === "superclass") {
      say("major", `moves ${label} (its ${field.many})`);
    } else if (id === "topTerm" || id === "module") {
      if (id === "module" || !has("broader")) say("major", `moves ${label} (its place)`);
    } else {
      say("major", `${verb} ${what} ${to} ${label}`);
    }
  }
  return once(out);
}

/** What of a change a reviewer can accept or leave out on its own: [{id, op: "add" | "remove" | "change" | "move", name
 * (its field's, in a sentence), text, from and to (of a change, in words), details (of something new or removed: all it
 * says), level, reasons, told, removed and added: [{s, p, key, path, triples}], fixed: true when it can't be left out}].
 * A value that takes the place of another is one change, so that leaving it out puts the old one back; the values of a list
 * (names, codes, ...) are one by one; and the members of an ordered group go with their order. */
function itemsOf(A, B, s, it, { removed, added, groups, moved, place }) {
  const statement = (X) => ([p, o, t]) => ({ s, p, key: exactly(X.g, o), path: X.paths.get(s).find((path) => X.files.get(path).includes(t)), triples: X.whole(t) });
  const real = (list) => list.filter(([, , t]) => t);
  const item = (op, key, name, text, reasons, gone, come, more = {}) => ({ id: `${op} ${s} ${key}`, op, name, text, reasons,
    level: reasons.some((r) => r.level === "major") ? "major" : "minor", removed: gone.map(statement(A)), added: come.map(statement(B)), ...more });
  const label = (g) => (g.id === "rule" ? "Rule" : g.field ? labelOf(g.field) : B.curie(g.property));
  const bare = (o, words) => (o.t === "lit" && o.lang && words.startsWith(`"${o.v}" (${o.lang})`) ? `"${o.v}"${words.slice(`"${o.v}" (${o.lang})`.length)}` : words);
  const lang = (o) => (o.t === "lit" && o.lang ? ` (${o.lang})` : "");

  if (it.kind !== "changed") {
    const X = it.kind === "added" ? B : A, all = byField([], it.kind === "added" ? added : removed);
    const place = (g) => (g.id === "name" ? 0 : g.id === "definition" || g.id === "comment" ? 1 : g.id === "type" ? 3 : 2);
    const details = all.sort((x, y) => place(x) - place(y)).flatMap((g) => (g.id === "member" && all.some((x) => x.id === "order") ? []
      : g.added.map((o) => `${label(g)}${lang(o)}: ${bare(o, X.words(o, g.property))}`)));
    return [item(it.kind === "added" ? "add" : "remove", "", "", `${it.kind === "added" ? "Adds" : "Removes"} this ${it.entity}`, it.reasons,
      real(removed), real(added), { details })];
  }
  const out = [], ordered = groups.find((g) => g.id === "order");
  for (const g of groups) {
    if (ordered && g.id === "member") continue;
    const name = g.id === "rule" ? "rules" : g.field ? fieldWord(g.field) : B.curie(g.property);
    const [old, new_] = bothInWords(A, B, g.property, g.removed, g.added);
    const went = g.removed.map((o, i) => ({ o, of: g.went[i], words: bare(o, old[i]) })), came = g.added.map((o, i) => ({ o, of: g.came[i], words: bare(o, new_[i]) }));
    const units = [], single = !g.field?.list || g.id === "rule" || g.id === "superclass";
    for (const slot of uniq([...g.removed, ...g.added].map((o) => (g.field?.perLanguage ? lang(o) : "")))) {
      const [r, n] = [went, came].map((xs) => xs.filter((x) => !g.field?.perLanguage || lang(x.o) === slot));
      if (single && r.length === 1 && n.length === 1) units.push([r, n]);
      else units.push(...n.map((x) => [[], [x]]), ...r.map((x) => [[x], []]));
    }
    for (const [r, n] of units) {
      const x = n[0] || r[0];
      const with_ = g === ordered ? groups.filter((y) => y.id === "member") : [];
      const reasons = reasonsOf(A, B, s, it, [{ ...g, removed: r.map((y) => y.o), added: n.map((y) => y.o) }, ...with_]);
      const gone = real([...r.map((y) => y.of), ...with_.flatMap((y) => y.went)]);
      const come = real([...n.map((y) => y.of), ...with_.flatMap((y) => y.came)]);
      const head = g === ordered && it.entity === "group" ? "Members, in order" : `${label(g)}${r.length && n.length && lang(r[0].o) !== lang(n[0].o) ? "" : lang(x.o)}`;
      const more = g.field?.told ? { told: true } : {};
      if (r.length && n.length) {
        out.push(item("change", `${g.id}${lang(x.o)}`, name, `${head}: ${r[0].words} → ${n[0].words}`, reasons, gone, come, { ...more, from: r[0].words, to: n[0].words }));
      } else out.push(item(n.length ? "add" : "remove", `${g.property} ${exactly((n.length ? B : A).g, x.o)}`, name, `${head}: ${x.words}`, reasons, gone, come, more));
    }
  }
  if (moved) out.push(item("move", "", "file", `Moved from ${moved[0]} to ${moved[1]}`, place, [], [], { fixed: true }));
  const ORDER = { change: 0, add: 1, remove: 2, move: 3 };
  return out.sort((x, y) => ORDER[x.op] - ORDER[y.op] || compareStrings(x.text, y.text));
}

/** The rules about no single thing that the changed files gained and lost: every one is major, for its module. */
function ruleChanges(A, B, changed, items) {
  const rulesOf = (X) => {
    const out = new Map();
    for (const path of changed) {
      const module = X.moduleOf(path).id;
      for (const x of unnamedRules(X.g, X.files.get(path) || [])) out.set(`${module} ${exactly(X.g, x)}`, { X, x, module, path });
    }
    return out;
  };
  const a = rulesOf(A), b = rulesOf(B), out = [];
  for (const kind of ["added", "removed"]) {
    const [mine, others] = kind === "added" ? [b, a] : [a, b];
    for (const [key, { X, x, module, path }] of mine) {
      if (others.has(key)) continue;
      const said = sentence(X, x), type = X.g.objects(x, TYPE).map((o) => X.curie(o.v)).sort(compareStrings).join(", ");
      const label = said || `a rule termloom can't put in words${type ? ` (${type})` : ""}`;
      const triples = X.g.about(x).flatMap((t) => X.whole(t));
      const about = uniq(triples.map((t) => t[2]).filter((o) => o.t === "iri" && X.g.about(o).length).map((o) => o.v)).sort(compareStrings);
      const it = { subject: "", about, kind, entity: "rule", label, curie: "", parents: [], definition: "", fields: [],
        reasons: [{ level: "major", text: `${kind === "added" ? "adds" : "removes"} ${said ? `the rule that ${said}` : label}`, module }] };
      out.push(it);
      if (!items) continue;
      const statement = { s: "", p: "", key: exactly(X.g, x), path, triples };
      Object.assign(it, { id: `rule:${shortKey(key)}`, paths: [path], changes: [{ id: `${kind} rule ${key}`, op: kind === "added" ? "add" : "remove", name: "",
        text: `${kind === "added" ? "Adds" : "Removes"} this rule`, level: "major", reasons: it.reasons,
        removed: kind === "added" ? [] : [statement], added: kind === "added" ? [statement] : [] }] });
    }
  }
  return out.sort((x, y) => compareStrings(x.label, y.label));
}

/** A short key for a text, the same for the same text. */
export function shortKey(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
