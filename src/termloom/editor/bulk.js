// Changes to many terms at once: merge two terms, move a term with its narrower terms to another module,
// and find and replace in names, synonyms and definitions. Each returns the file changes ({ path, text },
// text null to delete) for one commit, plus words for the person to check first. Nothing is saved here.

import { NS, iri, lit, termKey } from "./turtle.js";
import { closureOf } from "./model.js";
import { replaceMember } from "./groups.js";

const SKOS = (n) => NS.skos + n;
const STATUS = NS.adms + "status";
const DEPRECATED = NS.owl + "deprecated";
const REPLACED_BY = NS.dcterms + "isReplacedBy";
const BOOLEAN = NS.xsd + "boolean";

/** The groups that hold term `from`: with `into`, each has `into` in its place (an ordered group's in the same
 * place), in Draft `d`. Returns { held: [group IRIs], paths: the files they are in }; the loops that update what
 * points to `from` leave those statements alone (`ofGroup`). */
function swapInGroups(V, d, from, into) {
  const held = V.groupsHolding(from).filter((g) => writable(V, V.groups.get(g).path));
  for (const g of into ? held : []) {
    const path = V.groups.get(g).path;
    const next = replaceMember(d.get(path), g, from, [into]);
    if (next) d.set(path, next);
  }
  return { held, paths: new Set(held.map((g) => V.groups.get(g).path)) };
}
/** Whether triple `t` of file `path` says a group's member (skos:member, or an item of its list). */
const ofGroup = (inGroups, path, [s, p]) => inGroups.paths.has(path) && (p.v === SKOS("member") || (s.t === "bnode" && p.v === NS.rdf + "first"));

const NAMES = new Set([SKOS("prefLabel"), SKOS("altLabel"), SKOS("hiddenLabel")]);

/** Files the editor may change: term and ontology files, not a module's own files such as _scheme.ttl. */
export function writable(V, path) {
  const m = V.moduleOfPath(path);
  if (!m || !path.endsWith(".ttl")) return false;
  const parts = path.slice(m.path.length + 1).split("/");
  return !parts[0].startsWith("_") || (["_ontology", "_individuals", "_groups"].includes(parts[0]) && parts.length === 2) || (parts.length === 1 && parts[0] === "_ontology.ttl");
}

/** The files being changed: read from V the first time, then kept here. */
class Draft {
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

  /** The changes, for the files whose text changed. */
  changes() {
    const out = [];
    for (const [path, triples] of this.files) {
      const before = this.V.files.get(path);
      const text = triples.length ? this.V.write(triples, this.prefixes.get(path)) : null;
      if (text !== (before ? before.text : null)) out.push({ path, text });
    }
    return out;
  }
}

const has = (triples, s, p, o) => triples.some(([x, q, y]) => x.v === s && q.v === p && termKey(y) === termKey(o));
const names = (triples, s, p) => triples.filter(([x, q, o]) => x.v === s && q.v === p && o.t === "lit" && !o.dt);

/** Merge term `from` into term `into`: `from` becomes deprecated and replaced by `into`; its names become
 * other names of `into`; whatever pointed to `from` (narrower terms, related terms, classes) now points to
 * `into`. Returns { changes, moved: [subjects that now point to `into`], names: [names added], problems }. */
export function mergePlan(V, from, into) {
  const problems = [];
  const a = V.terms.get(from);
  const b = V.terms.get(into);
  if (!a || !b) problems.push("Both terms must exist.");
  else if (from === into) problems.push("Choose another term to merge into.");
  else if (V.ancestors(into).has(from)) problems.push(`"${V.label(into)}" is below "${V.label(from)}"; merge them the other way round, or move it first.`);
  if (problems.length) return { changes: [], moved: [], names: [], problems };
  for (const path of [a.path, b.path]) if (!writable(V, path) || V.files.get(path).error) problems.push(`The file ${path} can't be changed here.`);
  if (problems.length) return { changes: [], moved: [], names: [], problems };
  const d = new Draft(V);

  // `into` gets the names of `from` as other names, in each language, unless it has them already.
  const bt = d.get(b.path);
  const at = d.get(a.path);
  const added = [];
  const known = (lang) => new Set([...names(bt, into, SKOS("prefLabel")), ...names(bt, into, SKOS("altLabel"))]
    .filter(([, , o]) => (o.lang || "") === lang).map(([, , o]) => o.v.toLowerCase()));
  for (const [, p, o] of [...names(at, from, SKOS("prefLabel")), ...names(at, from, SKOS("altLabel"))]) {
    const lang = o.lang || "";
    if (known(lang).has(o.v.toLowerCase())) continue;
    // A name in a language `into` has no name in becomes its name there; others become other names.
    const named = names(bt, into, SKOS("prefLabel")).some(([, , x]) => (x.lang || "") === lang);
    bt.push([iri(into), iri(p.v === SKOS("prefLabel") && !named ? p.v : SKOS("altLabel")), lit(o.v, lang)]);
    added.push(o.v);
  }
  // Its search-only names stay search-only names of `into`, unless `into` has them as a name already.
  const anyName = (lang) => new Set(["prefLabel", "altLabel", "hiddenLabel"].flatMap((p) => names(bt, into, SKOS(p)))
    .filter(([, , o]) => (o.lang || "") === lang).map(([, , o]) => o.v.toLowerCase()));
  for (const [, , o] of names(at, from, SKOS("hiddenLabel"))) {
    if (!anyName(o.lang || "").has(o.v.toLowerCase())) bt.push([iri(into), iri(SKOS("hiddenLabel")), lit(o.v, o.lang || "")]);
  }
  d.set(b.path, bt);

  // `from` is deprecated, replaced by `into`.
  let ft = d.get(a.path).filter(([x, p]) => !(x.v === from && (p.v === STATUS || p.v === REPLACED_BY || p.v === DEPRECATED)));
  ft.push([iri(from), iri(STATUS), iri(V.s.statuses.deprecated)], [iri(from), iri(DEPRECATED), lit("true", "", BOOLEAN)],
    [iri(from), iri(REPLACED_BY), iri(into)]);
  d.set(a.path, ft);

  // Everything else that pointed to `from` points to `into`; a statement that would point `into` to itself goes.
  // Its groups have `into` in its place.
  const groups = swapInGroups(V, d, from, into);
  const moved = [];
  for (const [path, f] of V.files) {
    if (!f.triples.some(([s, , o]) => o.v === from && s.v !== from) || !writable(V, path) || f.error) continue;
    const triples = d.get(path);
    const out = [];
    for (const t of triples) {
      const [s, p, o] = t;
      if (o.v !== from || s.v === from || ofGroup(groups, path, t)) { out.push(t); continue; }
      if (s.v === into) continue; // into broader/related from: would be a loop or point to itself
      if (!moved.includes(s.v)) moved.push(s.v);
      const nt = [s, p, iri(into)];
      if (!has(out, s.v, p.v, nt[2]) && !has(triples, s.v, p.v, nt[2])) out.push(nt);
    }
    d.set(path, out);
  }
  return { changes: d.changes(), moved, names: added, groups: groups.held, problems };
}

/**
 * Deprecate (or withdraw) term `from`, keeping its page: it gets the status, owl:deprecated true, the
 * reason as a history note, and the replacement if there is one. What pointed to it is updated: with a
 * replacement, it points to that (as Merge does, without moving names); without one, its narrower terms
 * go up to its broader terms (or become top terms), and related links to it go. Other statements about it
 * (classes that model it, mappings) are kept, listed in `kept`, for a person to decide. Returns
 * { changes, moved: [{s, how}], kept: [{s, p}], problems }.
 */
export function deprecatePlan(V, from, { into = "", status = "deprecated", reason = "", today = "" } = {}) {
  const problems = [];
  const a = V.terms.get(from);
  if (!a) problems.push("The term must exist.");
  else if (into && !V.terms.has(into)) problems.push("The replacement must be a term.");
  else if (into === from) problems.push("A term can't replace itself.");
  else if (into && V.ancestors(into).has(from)) problems.push(`"${V.label(into)}" is below "${V.label(from)}"; move it first, or choose another replacement.`);
  if (!["deprecated", "withdrawn"].includes(status)) problems.push("The status must be deprecated or withdrawn.");
  if (!problems.length && (!writable(V, a.path) || V.files.get(a.path).error)) problems.push(`The file ${a.path} can't be changed here.`);
  if (problems.length) return { changes: [], moved: [], kept: [], problems };
  const d = new Draft(V);
  const lang = V.s.defaultLanguage;
  const own = (x) => x.v === from;

  let ft = d.get(a.path).filter(([x, p]) => !(own(x) && (p.v === STATUS || p.v === REPLACED_BY || p.v === DEPRECATED)));
  ft.push([iri(from), iri(STATUS), iri(V.s.statuses[status])], [iri(from), iri(DEPRECATED), lit("true", "", BOOLEAN)]);
  if (into) ft.push([iri(from), iri(REPLACED_BY), iri(into)]);
  const why = reason.trim();
  if (why) ft.push([iri(from), iri(SKOS("historyNote")), lit(`${status === "withdrawn" ? "Withdrawn" : "Deprecated"}${today ? ` on ${today}` : ""}: ${why}`, lang)]);
  d.set(a.path, ft);

  const ups = ft.filter(([x, p, o]) => own(x) && p.v === SKOS("broader") && o.t === "iri").map(([, , o]) => o.v);
  const groups = swapInGroups(V, d, from, into); // without a replacement it stays in them, and the checks say so
  const moved = [], kept = [];
  for (const [path, f] of V.files) {
    if (!f.triples.some(([s, , o]) => o.v === from && s.v !== from)) continue;
    if (!writable(V, path) || f.error) {
      for (const [s, p, o] of f.triples) if (o.v === from && s.v !== from) kept.push({ s: s.v, p: p.v });
      continue;
    }
    const triples = d.get(path);
    const out = [];
    for (const t of triples) {
      const [s, p, o] = t;
      if (o.v !== from || s.v === from || ofGroup(groups, path, t)) { out.push(t); continue; }
      if (into) {
        if (s.v === into) continue; // would point the replacement to itself
        const nt = [s, p, iri(into)];
        if (!has(out, s.v, p.v, nt[2]) && !has(triples, s.v, p.v, nt[2])) out.push(nt);
        moved.push({ s: s.v, how: p.v === SKOS("broader") ? "broader" : p.v === SKOS("related") ? "related" : "other" });
      } else if (p.v === SKOS("broader")) { // a narrower term goes up a level
        for (const up of ups) if (!has(triples, s.v, p.v, iri(up)) && !has(out, s.v, p.v, iri(up))) out.push([s, p, iri(up)]);
        const otherUp = triples.some(([x, q, y]) => x.v === s.v && q.v === SKOS("broader") && y.v !== from);
        if (!ups.length && !otherUp && V.terms.get(s.v)?.module) {
          const scheme = iri(V.s.baseIri + V.terms.get(s.v).module);
          if (!has(triples, s.v, SKOS("topConceptOf"), scheme)) out.push([s, iri(SKOS("topConceptOf")), scheme]);
        }
        moved.push({ s: s.v, how: "broader" });
      } else if (p.v === SKOS("related")) {
        moved.push({ s: s.v, how: "related" });
      } else {
        out.push(t);
        kept.push({ s: s.v, p: p.v });
      }
    }
    d.set(path, out);
  }
  return { changes: d.changes(), moved, kept, groups: groups.held, problems };
}

/** A term and its narrower terms in the same module, top first. */
export function branchOf(V, top) {
  const module = V.terms.get(top)?.module;
  const out = [];
  const walk = (i) => {
    if (out.includes(i)) return;
    out.push(i);
    for (const k of V.childrenOf(i)) if (V.terms.get(k).module === module) walk(k);
  };
  walk(top);
  return out;
}

/** Move `top` and its narrower terms (in its module) to module `moduleId`. Each keeps its identifier and
 * its broader terms; files go to the other module's folder. Returns { changes, terms, problems }. */
export function moveBranchPlan(V, top, moduleId) {
  const terms = branchOf(V, top);
  const problems = [];
  const t0 = V.terms.get(top);
  if (!V.s.modules.some((m) => m.id === moduleId)) problems.push(`Unknown module "${moduleId}".`);
  else if (t0.module === moduleId) problems.push("The term is in that module already.");
  const d = new Draft(V);
  const taken = new Set([...V.files.keys()].map((p) => p.toLowerCase()));
  for (const i of terms) {
    const t = V.terms.get(i);
    if (!writable(V, t.path) || V.files.get(t.path).error) { problems.push(`The file of "${V.label(i)}" (${t.path}) can't be changed here.`); continue; }
    const target = V.pathFor(moduleId, t.id);
    if (taken.has(target.toLowerCase())) { problems.push(`The file ${target} already exists in that module.`); continue; }
    taken.add(target.toLowerCase());
    if (problems.length) continue;
    const triples = d.get(t.path);
    const mine = closureOf(triples, iri(i));
    const keys = new Set(mine);
    d.set(t.path, triples.filter((x) => !keys.has(x)));
    const form = V.toForm(i, mine, t.module);
    form.module = moduleId;
    d.set(target, V.applyForm(mine, form), V.files.get(t.path).prefixes);
  }
  return { changes: problems.length ? [] : d.changes(), terms, problems };
}

/** `replace` written like `found`: all capitals, or a capital first letter, or as typed. */
function sameCase(found, replace) {
  if (found.length > 1 && found === found.toUpperCase() && found !== found.toLowerCase()) return replace.toUpperCase();
  if (found[0] && found[0] === found[0].toUpperCase() && found[0] !== found[0].toLowerCase()) return replace[0] ? replace[0].toUpperCase() + replace.slice(1) : replace;
  return replace;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Find and replace `find` by `replace` in the terms of a module. `fields`: any of "labels", "synonyms",
 * "definitions"; `keepOld`: a changed name stays as another name. Returns { changes, items: [{ iri, before,
 * after, field, lang }], problems }. */
export function replacePlan(V, moduleId, find, replace, { fields = ["labels"], matchCase = false, wholeWords = false, keepOld = true } = {}) {
  const problems = [];
  const items = [];
  if (!find) return { changes: [], items, problems };
  const re = new RegExp((wholeWords ? "(?<![\\p{L}\\p{N}])" : "") + escapeRe(find) + (wholeWords ? "(?![\\p{L}\\p{N}])" : ""), matchCase ? "gu" : "giu");
  const props = { labels: SKOS("prefLabel"), synonyms: SKOS("altLabel"), definitions: SKOS("definition") };
  const fieldOf = Object.fromEntries(Object.entries(props).map(([k, v]) => [v, k]));
  const wanted = new Set(fields.map((f) => props[f]));
  const d = new Draft(V);
  const newNames = new Map(); // lang + name -> iri, to find clashes
  for (const t of [...V.terms.values()].filter((x) => x.module === moduleId)) {
    if (!writable(V, t.path) || V.files.get(t.path).error) continue;
    const triples = d.get(t.path);
    let out = [];
    const renamed = [];
    for (const tr of triples) {
      const [s, p, o] = tr;
      if (s.v !== t.iri || !wanted.has(p.v) || o.t !== "lit" || o.dt) { out.push(tr); continue; }
      const value = o.v.replace(re, (found) => (matchCase ? replace : sameCase(found, replace))).replace(/\s+/g, " ").trim();
      if (value === o.v) { out.push(tr); continue; }
      items.push({ iri: t.iri, field: fieldOf[p.v], lang: o.lang || "", before: o.v, after: value });
      if (value) out.push([s, p, lit(value, o.lang || "")]);
      if (p.v === SKOS("prefLabel")) renamed.push([o, value]);
    }
    for (const [old, value] of renamed) {
      const lang = old.lang || "";
      // The new name is no longer another name; the old one becomes one, so people still find the term.
      out = out.filter(([s, p, o]) => !(s.v === t.iri && p.v === SKOS("altLabel") && (o.lang || "") === lang && o.v.toLowerCase() === value.toLowerCase()));
      // Not when only its upper and lower case changed, or when it is still one of the term's names.
      const still = out.some(([s, p, o]) => s.v === t.iri && NAMES.has(p.v) && o.t === "lit" && (o.lang || "") === lang && o.v.toLowerCase() === old.v.toLowerCase());
      if (keepOld && !still) out.push([iri(t.iri), iri(SKOS("altLabel")), lit(old.v, lang)]);
      if (!value) problems.push(`"${old.v}" would have no name left.`);
    }
    d.set(t.path, out);
  }
  // Names that two terms of the module would share.
  for (const t of [...V.terms.values()].filter((x) => x.module === moduleId)) {
    const triples = d.files.get(t.path) || V.files.get(t.path).triples;
    for (const [s, p, o] of triples) {
      if (s.v !== t.iri || p.v !== SKOS("prefLabel") || o.t !== "lit") continue;
      const k = (o.lang || "") + "\u0000" + o.v.toLowerCase();
      if (newNames.has(k) && newNames.get(k) !== t.iri && items.some((x) => x.iri === t.iri || x.iri === newNames.get(k))) {
        problems.push(`Two terms would be called "${o.v}".`);
      }
      newNames.set(k, t.iri);
    }
  }
  return { changes: problems.length ? [] : d.changes(), items, problems };
}

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

/**
 * Give term, class, property or individual `from` the identifier `newId`. Everything about it moves to the
 * new IRI and its new file, and what pointed to it (in the files the editor may change) points to the new
 * IRI. The old IRI stays, in its file, as a tombstone: its type, names, definition and module, deprecated, replaced by
 * the new IRI, with a history note "Renamed on <today>: …", so data, links and other ontologies that still
 * use it learn the new one. Returns { changes, to, path (its new file), home (its old file, the tombstone's),
 * moved: [subjects updated], kept: [{ s, p, path }], problems }.
 */
export function renamePlan(V, O, from, newId, { today = "" } = {}) {
  const problems = [];
  const none = (extra = []) => ({ changes: [], to: "", path: "", home: "", moved: [], kept: [], problems: [...problems, ...extra] });
  const term = V.terms.get(from);
  const item = term ? null : O && O.items.get(from);
  if (!term && !item) return none(["There is no such term, class, property or individual."]);
  const id = (newId || "").trim();
  const home = (term || item).path;
  const module = (term || item).module;
  const what = term ? "term" : item.kind === "class" ? "class" : item.kind === "individual" ? "individual" : "property";
  if (!id) return none();
  if (id === (term || item).id) return none(["That is its identifier already."]);
  if (id.toLowerCase() === (term || item).id.toLowerCase()) {
    return none(["Only upper/lower case would change: on Windows and macOS the old and the new file would be the same file. Choose another identifier."]);
  }
  if (id.startsWith("_")) problems.push("The identifier can't start with an underscore: names starting with _ are reserved for module files.");
  else if (!ID_RE.test(id)) problems.push("The identifier may only contain letters, digits, dashes, dots and underscores.");
  if (["deprecated", "withdrawn"].includes((term || item).status)) problems.push(`This ${what} is ${(term || item).status}: it keeps its identifier.`);
  if (!writable(V, home) || V.files.get(home).error) problems.push(`The file ${home} can't be changed here.`);
  if (problems.length) return none();
  const to = term ? V.s.baseIri + id : O.iriFor(item.kind, id);
  const path = term ? V.pathFor(module, id) : O.pathFor(module, id, item.kind);
  if (term) {
    const clash = [...V.termIds.get(id.toLowerCase())].map((v) => V.terms.get(v))[0];
    if (clash) problems.push(clash.id === id ? `There is already a term with the identifier "${id}".`
      : `There is already a term "${clash.id}" (${V.label(clash.iri)}). Identifiers that differ only in upper/lower case are not allowed.`);
  } else {
    const group = (i) => (i.kind === "individual") === (item.kind === "individual");
    const clash = [...O.itemIds.get(id.toLowerCase())].map((v) => O.items.get(v)).filter(group)[0];
    if (clash) problems.push(clash.id === id ? `There is already ${item.kind === "individual" ? "an individual" : "a class or property"} with the identifier "${id}".`
      : `There is already "${clash.id}" (${O.name(clash.iri)}); identifiers that differ only in upper/lower case are not allowed.`);
  }
  if (!problems.length && V.lowerPaths.get(path.toLowerCase()).size) problems.push(`The file ${path} already exists.`);
  if (!problems.length && [...V.files.values()].some((f) => f.triples.some(([s]) => s.v === to))) problems.push(`Something is already described as ${to}.`);
  if (problems.length) return none();

  const swap = (x) => (x.t === "iri" && x.v === from ? iri(to) : x);
  const swapAll = (t) => (t.some((x) => x.t === "iri" && x.v === from) ? [swap(t[0]), swap(t[1]), swap(t[2])] : t);
  const d = new Draft(V);
  const old = d.get(home);
  const mine = closureOf(old, iri(from));
  const keys = new Set(mine);
  // The tombstone: what says what it was (type, names, module), and what it is now.
  const own = mine.filter(([s]) => s.t === "iri" && s.v === from);
  const keep = term ? [NS.rdf + "type", SKOS("prefLabel"), SKOS("definition"), SKOS("inScheme")]
    : [NS.rdf + "type", NS.rdfs + "label", SKOS("prefLabel"), SKOS("definition"), NS.rdfs + "comment", NS.rdfs + "isDefinedBy"];
  const stub = own.filter(([, p, o]) => keep.includes(p.v) && o.t !== "bnode");
  const lang = V.s.defaultLanguage;
  stub.push([iri(from), iri(STATUS), iri(V.s.statuses.deprecated)], [iri(from), iri(DEPRECATED), lit("true", "", BOOLEAN)],
    [iri(from), iri(REPLACED_BY), iri(to)],
    [iri(from), iri(SKOS("historyNote")), lit(`Renamed${today ? ` on ${today}` : ""}: the identifier is now ${id}.`, lang)]);
  d.set(home, [...old.filter((t) => !keys.has(t)).map(swapAll), ...stub]);
  d.set(path, mine.map(swapAll), V.files.get(home).prefixes);

  const moved = [], kept = [];
  const shapes = (V.s.shapes && V.s.shapes.dirs) || ["shapes"];
  const rules = (p) => p.endsWith(".ttl") && shapes.some((x) => p.startsWith(x + "/")); // SHACL rules use it too
  for (const [p, f] of V.files) {
    if (p === home || !f.triples.some((t) => t.some((x) => x.t === "iri" && x.v === from))) continue;
    if ((!writable(V, p) && !rules(p)) || f.error) {
      for (const [s, q] of f.triples.filter((t) => t.some((x) => x.t === "iri" && x.v === from))) kept.push({ s: s.v, p: q.v, path: p });
      continue;
    }
    const triples = d.get(p).map(swapAll);
    const named = [...new Set(f.triples.filter(([s]) => s.t === "iri").map(([s]) => s.v))];
    for (const [s] of f.triples.filter((t) => t.some((x) => x.t === "iri" && x.v === from))) {
      for (const v of s.t === "iri" ? [s.v] : named) if (!moved.includes(v)) moved.push(v); // a rule (blank node): the file's own
    }
    d.set(p, triples);
  }
  return { changes: d.changes(), to, path, home, moved, kept, problems };
}
