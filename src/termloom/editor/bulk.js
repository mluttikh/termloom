// Changes to many terms at once: merge two terms, move terms to another module with the classes that model them,
// and find and replace in names, synonyms and definitions. Each returns the file changes ({ path, text },
// text null to delete) for one commit, plus words for the person to check first. Nothing is saved here. What happens
// to a term itself is a named edit (edits.js), made as its form does; what points to the term is updated here.

import { schemeIri } from "./modules.js";
import { NS, iri, lit, termKey } from "./turtle.js";
import { closureOf } from "./model.js";
import { Draft, Edits } from "./edits.js";
import { replaceMember } from "./groups.js";
import { movedAnswers } from "./guideanswers.js";
import { heldBy } from "./released.js";

const SKOS = (n) => NS.skos + n;
const STATUS = NS.adms + "status";
const DEPRECATED = NS.owl + "deprecated";
const REPLACED_BY = NS.dcterms + "isReplacedBy";
const YES = lit("true", "", NS.xsd + "boolean");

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

/** Files the editor may change: term and ontology files, not a module's own files such as _scheme.ttl. */
export function writable(V, path) {
  const m = V.moduleOfPath(path);
  if (!m || !path.endsWith(".ttl")) return false;
  const parts = path.slice(m.path.length + 1).split("/");
  return !parts[0].startsWith("_") || (["_ontology", "_individuals", "_groups"].includes(parts[0]) && parts.length === 2) || (parts.length === 1 && parts[0] === "_ontology.ttl");
}

const has = (triples, s, p, o) => triples.some(([x, q, y]) => x.v === s && q.v === p && termKey(y) === termKey(o));
const names = (triples, s, p) => triples.filter(([x, q, o]) => x.v === s && q.v === p && o.t === "lit" && !o.dt);

/** Merge term `from` into term `into`: `from` becomes deprecated and replaced by `into`; its names become
 * other names of `into`; whatever pointed to `from` (narrower terms, related terms, classes) now points to
 * `into`. When nothing holds `from` (released.js) it goes altogether, unless `signpost` asks to keep it. Returns { changes,
 * moved: [subjects that now point to `into`], names: [names added], signpost: whether `from` stays, held: why it has to, problems }. */
export function mergePlan(V, from, into, { signpost = false, data = [] } = {}) {
  const problems = [];
  const a = V.terms.get(from);
  const b = V.terms.get(into);
  if (!a || !b) problems.push("Both terms must exist.");
  else if (from === into) problems.push("Choose another term to merge into.");
  else if (V.ancestors(into).has(from)) problems.push(`"${V.label(into)}" is below "${V.label(from)}"; merge them the other way round, or move it first.`);
  if (problems.length) return { changes: [], moved: [], names: [], problems };
  for (const path of [a.path, b.path]) if (!writable(V, path) || V.files.get(path).error) problems.push(`The file ${path} can't be changed here.`);
  if (problems.length) return { changes: [], moved: [], names: [], problems };
  const edits = new Edits(V), d = edits.draft;

  // `into` gets the names of `from`, unless it has them already: a name in a language it has no name in becomes its
  // name there, others become other names, and search-only names stay that.
  const added = [];
  const at = d.get(a.path);
  for (const [property, field] of [["prefLabel", "otherName"], ["altLabel", "otherName"], ["hiddenLabel", "searchName"]]) {
    for (const [, , { v: text, lang = "" }] of names(at, from, SKOS(property))) {
      const named = property !== "prefLabel" || names(d.get(b.path), into, SKOS("prefLabel")).some(([, , x]) => (x.lang || "") === lang);
      const other = !named && names(d.get(b.path), into, SKOS("altLabel")).some(([, , x]) => (x.lang || "") === lang && x.v.toLowerCase() === text.toLowerCase());
      if (other) continue;
      const made = edits.apply(named ? { edit: "addText", term: into, field, lang, text } : { edit: "rename", term: into, lang, to: text, keepOldName: false });
      if (made && field === "otherName") added.push(text);
    }
  }
  const stuck = [...V.files].some(([path, f]) => (!writable(V, path) || f.error) && f.triples.some(([s, , o]) => o.v === from && s.v !== from));
  const held = heldBy(V, data, from) || (stuck ? "files" : "");
  const stays = !!held || signpost;
  if (stays) {
    edits.apply({ edit: "setStatus", term: from, to: "deprecated" });
    edits.apply({ edit: "setList", term: from, field: "replacement", to: [into] });
  }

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
  if (!stays) {
    const mine = new Set(closureOf(d.get(a.path), iri(from)));
    d.set(a.path, d.get(a.path).filter((t) => !mine.has(t)));
  }
  return { changes: d.changes(), moved, names: added, groups: groups.held, signpost: stays, held, problems };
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
  const edits = new Edits(V), d = edits.draft;
  const ups = V.terms.get(from).broader;
  edits.apply({ edit: "setStatus", term: from, to: status });
  edits.apply({ edit: "setList", term: from, field: "replacement", to: into ? [into] : [] });
  const why = reason.trim();
  if (why) {
    edits.apply({ edit: "addText", term: from, field: "historyNote", lang: V.s.defaultLanguage,
      text: `${status === "withdrawn" ? "Withdrawn" : "Deprecated"}${today ? ` on ${today}` : ""}: ${why}` });
  }
  // The form marks a deprecated term for other tools; a term withdrawn here gets the mark too.
  if (!has(d.get(a.path), from, DEPRECATED, YES)) d.set(a.path, [...d.get(a.path), [iri(from), iri(DEPRECATED), YES]]);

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
          const scheme = iri(schemeIri(V.s, V.terms.get(s.v).module));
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

/** What is in the ontology for these terms: the classes, properties and individuals that are linked to them. */
export function linkedTo(O, terms) {
  const wanted = new Set(terms);
  return [...O.items.values()].filter((x) => x.term && wanted.has(x.term)).map((x) => x.iri);
}

/** Move `keys` (terms, classes, properties and individuals) to module `moduleId`, with what the ontology has for the terms, unless
 * `classes` is false. Each keeps its identifier and everything it says; its file goes to the other module's folder. What is there
 * already stays. `guide`: the guide's answers, {path: text}, which go along (guideanswers.js). Returns { changes, terms, items (the
 * others), problems }. */
export function movePlan(V, O, keys, moduleId, { classes = true, guide = {} } = {}) {
  const module = V.s.modules.find((m) => m.id === moduleId);
  if (!module) return { changes: [], terms: [], items: [], problems: [`Unknown module "${moduleId}".`] };
  const at = (v) => V.terms.get(v) || O.items.get(v);
  const all = [...new Set([...keys, ...(classes ? linkedTo(O, keys.filter((k) => V.terms.has(k))) : [])])].filter(at);
  const going = all.filter((v) => at(v).module !== moduleId);
  const terms = going.filter((v) => V.terms.has(v)), items = going.filter((v) => !V.terms.has(v));
  const problems = [];
  if (!going.length) problems.push(all.length === 1 ? `"${V.terms.has(all[0]) ? V.label(all[0]) : O.name(all[0])}" is in that module already.` : "They are in that module already.");
  const d = new Draft(V);
  const taken = new Set([...V.files.keys()].map((p) => p.toLowerCase()));
  for (const v of going) {
    const x = at(v), isTerm = V.terms.has(v), model = isTerm ? V : O;
    const name = isTerm ? V.label(v) : O.name(v);
    if (!writable(V, x.path) || V.files.get(x.path).error) { problems.push(`The file of "${name}" (${x.path}) can't be changed here.`); continue; }
    const target = isTerm ? V.pathFor(moduleId, x.id) : O.pathFor(moduleId, x.id, x.kind);
    if (taken.has(target.toLowerCase())) { problems.push(`The file ${target} already exists in that module.`); continue; }
    taken.add(target.toLowerCase());
    if (problems.length) continue;
    const triples = d.get(x.path);
    const mine = closureOf(triples, iri(v));
    const gone = new Set(mine);
    d.set(x.path, triples.filter((t) => !gone.has(t)));
    const form = { ...model.toForm(v, mine, x.module), module: moduleId };
    d.set(target, model.applyForm(mine, form), V.files.get(x.path).prefixes);
  }
  return { changes: problems.length ? [] : [...d.changes(), ...movedAnswers(guide, going, moduleId)], terms, items, problems };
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
  const swap = (text) => {
    const next = text.replace(re, (found) => (matchCase ? replace : sameCase(found, replace)));
    return next === text ? text : next.replace(/\s+/g, " ").trim();
  };
  const edits = new Edits(V), d = edits.draft;
  const newNames = new Map(); // lang + name -> iri, to find clashes
  for (const t of [...V.terms.values()].filter((x) => x.module === moduleId)) {
    const file = V.files.get(t.path);
    if (!writable(V, t.path) || file.error) continue;
    const term = t.iri;
    /** The texts of a field that change: [[lang, before, after]]. */
    const found = (field, property) => {
      const out = !fields.includes(field) ? [] : names(file.triples, term, SKOS(property)).map(([, , o]) => [o.lang || "", o.v, swap(o.v)]).filter(([, a, b]) => a !== b);
      for (const [lang, before, after] of out) items.push({ iri: term, field, lang, before, after });
      return out;
    };
    const labels = found("labels", "prefLabel"), synonyms = found("synonyms", "altLabel"), definitions = found("definitions", "definition");
    for (const lang of new Set(synonyms.map(([l]) => l))) {
      const all = names(file.triples, term, SKOS("altLabel")).filter(([, , o]) => (o.lang || "") === lang);
      edits.apply({ edit: "setList", term, field: "otherName", lang, to: all.map(([, , o]) => swap(o.v)).filter(Boolean) });
    }
    for (const [lang, from, to] of definitions) edits.apply({ edit: "setText", term, field: "definition", lang, from, to });
    // The names last: the new one is no longer another name, and the old one becomes one, so people still find the term.
    for (const [lang, from, to] of labels) {
      if (to) edits.apply({ edit: "rename", term, lang, from, to, keepOldName: keepOld });
      else problems.push(`"${from}" would have no name left.`);
    }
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
 * IRI. When something holds the old IRI (released.js), or `signpost` asks for it, it stays in its file as a tombstone: its
 * type, names, definition and module, deprecated, replaced by the new IRI, with a history note "Renamed on <today>: …",
 * so data, links and other ontologies that still use it learn the new one. Otherwise it goes without a trace. Returns
 * { changes, to, path (its new file), home (its old file, the tombstone's), moved: [subjects updated],
 * kept: [{ s, p, path }], signpost: whether the old IRI stays, held: why it has to, problems }.
 */
export function renamePlan(V, O, from, newId, { today = "", signpost = false, data = [] } = {}) {
  const problems = [];
  const none = (extra = []) => ({ changes: [], to: "", path: "", home: "", moved: [], kept: [], signpost: false, held: "", problems: [...problems, ...extra] });
  const term = V.terms.get(from);
  const item = term ? null : O && O.items.get(from);
  if (!term && !item) return none(["There is no such term, class, property or individual."]);
  const id = (newId || "").trim();
  const home = (term || item).path;
  const module = (term || item).module;
  const what = term ? "term" : item.kind === "class" ? "class" : item.kind === "individual" ? "individual" : "property";
  if (!id) return none();
  if (id === (term || item).id) return none(["That is its identifier already."]);
  // What may not be changed here still says the old IRI afterwards, so that has to stay.
  const shapes = (V.s.shapes && V.s.shapes.dirs) || ["shapes"];
  const rules = (p) => p.endsWith(".ttl") && shapes.some((x) => p.startsWith(x + "/")); // SHACL rules use it too
  const uses = (t) => t.some((x) => x.t === "iri" && x.v === from);
  const kept = [];
  for (const [p, f] of V.files) {
    if (p === home || (!f.error && (writable(V, p) || rules(p)))) continue;
    for (const [s, q] of f.triples.filter(uses)) kept.push({ s: s.v, p: q.v, path: p });
  }
  const held = heldBy(V, data, from) || (kept.length ? "files" : "");
  const stays = !!held || signpost;
  const caseOnly = id.toLowerCase() === (term || item).id.toLowerCase();
  if (caseOnly && stays) {
    return none(["Only upper/lower case would change, and the old identifier has to stay beside the new one: on Windows and macOS their files would be the same file. Choose another identifier."]);
  }
  if (id.startsWith("_")) problems.push("The identifier can't start with an underscore: names starting with _ are reserved for module files.");
  else if (!ID_RE.test(id)) problems.push("The identifier may only contain letters, digits, dashes, dots and underscores.");
  if (["deprecated", "withdrawn"].includes((term || item).status)) problems.push(`This ${what} is ${(term || item).status}: it keeps its identifier.`);
  if (!writable(V, home) || V.files.get(home).error) problems.push(`The file ${home} can't be changed here.`);
  if (problems.length) return none();
  const to = term ? V.s.baseIri + id : O.iriFor(item.kind, id);
  const path = term ? V.pathFor(module, id) : O.pathFor(module, id, item.kind);
  if (term) {
    const clash = [...V.termIds.get(id.toLowerCase())].filter((v) => v !== from).map((v) => V.terms.get(v))[0];
    if (clash) problems.push(clash.id === id ? `There is already a term with the identifier "${id}".`
      : `There is already a term "${clash.id}" (${V.label(clash.iri)}). Identifiers that differ only in upper/lower case are not allowed.`);
    if (V.s.modules.some((m) => m.id === id)) problems.push(`There is a module with the identifier "${id}": the term's web address would be the same.`);
  } else {
    const group = (i) => (i.kind === "individual") === (item.kind === "individual");
    const clash = [...O.itemIds.get(id.toLowerCase())].filter((v) => v !== from).map((v) => O.items.get(v)).filter(group)[0];
    if (clash) problems.push(clash.id === id ? `There is already ${item.kind === "individual" ? "an individual" : "a class or property"} with the identifier "${id}".`
      : `There is already "${clash.id}" (${O.name(clash.iri)}); identifiers that differ only in upper/lower case are not allowed.`);
  }
  if (!problems.length && [...V.lowerPaths.get(path.toLowerCase())].some((p) => !(caseOnly && p === home))) problems.push(`The file ${path} already exists.`);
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
  stub.push([iri(from), iri(STATUS), iri(V.s.statuses.deprecated)], [iri(from), iri(DEPRECATED), YES],
    [iri(from), iri(REPLACED_BY), iri(to)],
    [iri(from), iri(SKOS("historyNote")), lit(`Renamed${today ? ` on ${today}` : ""}: the identifier is now ${id}.`, lang)]);
  d.set(home, [...old.filter((t) => !keys.has(t)).map(swapAll), ...(stays ? stub : [])]);
  d.set(path, mine.map(swapAll), V.files.get(home).prefixes);

  const moved = [];
  for (const [p, f] of V.files) {
    if (p === home || (!writable(V, p) && !rules(p)) || f.error || !f.triples.some(uses)) continue;
    const triples = d.get(p).map(swapAll);
    const named = [...new Set(f.triples.filter(([s]) => s.t === "iri").map(([s]) => s.v))];
    for (const [s] of f.triples.filter(uses)) {
      for (const v of s.t === "iri" ? [s.v] : named) if (!moved.includes(v)) moved.push(v); // a rule (blank node): the file's own
    }
    d.set(p, triples);
  }
  return { changes: d.changes(), to, path, home, moved, kept, signpost: stays, held, problems };
}
