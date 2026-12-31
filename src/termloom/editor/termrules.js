// The rules for terms: how many of each field a term may have, and which it needs, from the vocabulary's own
// SHACL shapes (the node shapes with sh:targetClass skos:Concept, in the shapes folders). The form takes its
// shape from them (one box or a list, "required", + Add up to the most), and checks.js checks them as you type.
// Everything else in the shapes (patterns, classes, SPARQL) is left to `termloom check`.
//
// The editor's Rules for terms screen changes them (screenRows, writeRules): only the simple rules it
// recognises, of the fields whose rules change; other rules are listed in words and left as they are.
//
// spreadsheet.py has the same reader (term_rules): a test keeps them the same.
//
// Per field: sh:uniqueLang true or sh:maxCount 1 makes it one per language ("single"); sh:minCount 1 or more,
// required; sh:maxCount n, at most n (in all languages together); sh:severity, how bad it is when broken (none:
// an error, as in SHACL). sh:deactivated true turns a shape off. Where the shapes say nothing about how many,
// the defaults below hold.

import { NS, termKey, iri, lit } from "./turtle.js";

const SH = (n) => NS.sh + n;
const SKOS = (n) => NS.skos + n;
const SEVERITY = { [SH("Violation")]: "error", [SH("Warning")]: "warning", [SH("Info")]: "info" };
const RANK = { info: 0, warning: 1, error: 2 };
// What a rule the screen can change says; a rule that says more is left as it is.
const SIMPLE = new Set([SH("path"), SH("uniqueLang"), SH("minCount"), SH("maxCount"), SH("severity"), SH("message"), SH("deactivated")]);

/** The form's fields by the property they write. */
export const FIELD_PATHS = {
  labels: SKOS("prefLabel"), synonyms: SKOS("altLabel"), searchNames: SKOS("hiddenLabel"), definitions: SKOS("definition"),
  scopeNotes: SKOS("scopeNote"), examples: SKOS("example"), usage: NS.cmnsav + "usageNote", notes: SKOS("note"),
  history: SKOS("historyNote"), editorial: SKOS("editorialNote"), sources: NS.dcterms + "source", broader: SKOS("broader"),
  related: SKOS("related"), replacedBy: NS.dcterms + "isReplacedBy",
};

/** Where the shapes say nothing about how many: one name per language (SKOS, an error), one definition and one
 * scope note per language (a warning: imports often have more, and the editor helps join them). */
const DEFAULTS = { labels: ["error"], definitions: ["warning"], scopeNotes: ["warning"] };

/** A field's rule: { single, severity (of single and max), max, min, minSeverity, declared, shapes }. `declared`:
 * the shapes say how many (an active or deactivated sh:uniqueLang or sh:maxCount); `shapes`: their IRIs. */
function blank(field) {
  const d = DEFAULTS[field];
  return { single: !!d, severity: d ? d[0] : "error", max: null, min: 0, minSeverity: "error", declared: false, shapes: [] };
}

/** Whether a draft may still wait for its definition: a definition is needed, and no shape says itself how bad it is without one
 * (checks.js, validate.py: a warning for a draft, an error once approved). */
export function definitionMayWait(shapeFiles) {
  const needs = conceptShapes(shapeFiles).filter((s) => s.path === SKOS("definition") && s.min && !s.off);
  return needs.length > 0 && needs.every((s) => !s.graded);
}

/** The property shapes of the node shapes for terms (sh:targetClass skos:Concept) in shape files ({path: [[s, p, o],
 * ...]}), whose path is one property: [{ id, path, unique, min, max, severity, graded (the shape says how bad it is itself), message,
 * off }], in file order. */
export function conceptShapes(shapeFiles) {
  const triples = Object.values(shapeFiles).flat();
  const by = new Map(); // subject -> [[p, o]]
  for (const [s, p, o] of triples) {
    const k = termKey(s);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push([p.v, o]);
  }
  const values = (node, p) => (by.get(termKey(node)) || []).filter(([q]) => q === p).map(([, o]) => o);
  const one = (node, p) => values(node, p)[0];
  const yes = (node, p) => values(node, p).some((o) => o.v === "true" || o.v === "1");
  const count = (node, p) => { const o = one(node, p); const n = o ? parseInt(o.v, 10) : NaN; return Number.isFinite(n) ? n : null; };
  const out = [], seen = new Set();
  for (const [s, p, o] of triples) {
    if (p.v !== SH("targetClass") || o.v !== SKOS("Concept") || seen.has(termKey(s))) continue;
    seen.add(termKey(s));
    for (const ps of values(s, SH("property"))) {
      const path = one(ps, SH("path"));
      if (!path || path.t !== "iri") continue;
      const own = (by.get(termKey(ps)) || []).map(([p]) => p);
      out.push({ id: ps.t === "iri" ? ps.v : "", path: path.v, unique: yes(ps, SH("uniqueLang")), min: count(ps, SH("minCount")),
        max: count(ps, SH("maxCount")), severity: SEVERITY[(one(ps, SH("severity")) || {}).v] || "error", graded: !!one(ps, SH("severity")),
        message: (one(ps, SH("message")) || {}).v || "", off: yes(s, SH("deactivated")) || yes(ps, SH("deactivated")),
        node: ps, owner: s, simple: !yes(s, SH("deactivated")) && own.every((p) => SIMPLE.has(p)), says: (by.get(termKey(ps)) || []) });
    }
  }
  return out;
}

/** The rules for terms in shape files: {field: rule}, for every field of FIELD_PATHS. */
export function termRules(shapeFiles) {
  const worse = (a, b) => (RANK[a] >= RANK[b] ? a : b);
  const fieldOf = Object.fromEntries(Object.entries(FIELD_PATHS).map(([k, v]) => [v, k]));
  const rules = Object.fromEntries(Object.keys(FIELD_PATHS).map((k) => [k, blank(k)]));
  const set = new Set(); // fields whose count the shapes decide (the defaults give way)
  for (const ps of conceptShapes(shapeFiles)) {
    const field = fieldOf[ps.path];
    if (!field) continue;
    const r = rules[field];
    if (ps.unique || ps.max !== null) {
      if (!set.has(field)) { set.add(field); Object.assign(r, { single: false, severity: "info", declared: true }); }
      if (ps.id) r.shapes.push(ps.id);
      if (!ps.off) {
        if (ps.unique || ps.max === 1) r.single = true;
        if (ps.max !== null) r.max = r.max === null ? ps.max : Math.min(r.max, ps.max);
        r.severity = worse(r.severity, ps.severity);
      }
    }
    if (ps.min && !ps.off) { // the largest minCount, with its severity (the worse of two with the same)
      if (ps.min > r.min) Object.assign(r, { min: ps.min, minSeverity: ps.severity });
      else if (ps.min === r.min) r.minSeverity = worse(r.minSeverity, ps.severity);
      if (ps.id && !r.shapes.includes(ps.id)) r.shapes.push(ps.id);
    }
  }
  Object.assign(rules.labels, { single: true, severity: "error" }); // one name per language: SKOS (S14), whatever the shapes say
  for (const r of Object.values(rules)) {
    if (!r.single && r.max === null) r.severity = "error";
    r.shapes = [...new Set(r.shapes)].sort();
  }
  return rules;
}

// -- the Rules for terms screen ----------------------------------------------------------------------------

/** The fields on the screen, in its order: [field, name, kind, one, many, the rule's name part]. "text": one per
 * language, several or at most n; "list" and "link": any number or at most n (links have no language). The
 * name is one per language (SKOS), "fixed". */
export const SCREEN_FIELDS = [
  ["labels", "Name", "fixed", "name", "names", "Name"],
  ["definitions", "Definition", "text", "definition", "definitions", "Definition"],
  ["scopeNotes", "Scope note", "text", "scope note", "scope notes", "ScopeNote"],
  ["synonyms", "Other names", "list", "other name", "other names", "OtherName"],
  ["examples", "Examples", "list", "example", "examples", "Example"],
  ["usage", "Usage rules", "list", "usage rule", "usage rules", "UsageRule"],
  ["sources", "Sources", "list", "source", "sources", "Source"],
  ["broader", "Broader terms", "link", "broader term", "broader terms", "BroaderTerm"],
  ["related", "Related terms", "link", "related term", "related terms", "RelatedTerm"],
];

/** The screen's rows from the shape files: [{ field, name, kind, many ("one", "any" or "max"), max, severity,
 * required, requiredSeverity, fixed (why it can't be changed here, or "") }], and `others`: the rules for terms the
 * screen doesn't change, [{ id, path, words }]. */
export function screenRows(shapeFiles) {
  const rules = termRules(shapeFiles);
  const shapes = conceptShapes(shapeFiles);
  const rows = SCREEN_FIELDS.map(([field, name, kind]) => {
    const r = rules[field];
    const path = FIELD_PATHS[field];
    const locked = shapes.filter((s) => s.path === path && !s.off && !s.simple && (s.unique || s.min || s.max !== null));
    // One in all (sh:maxCount 1) is "at most 1"; one per language (sh:uniqueLang, or the default) is "one".
    const many = r.max !== null ? "max" : r.single ? "one" : "any";
    return {
      field, name, kind, many, max: r.max, severity: many === "any" ? "warning" : r.severity,
      required: r.min > 0, requiredSeverity: r.min > 0 ? r.minSeverity : "error",
      fixed: kind === "fixed" ? "SKOS allows one name per language." : locked.length ? `A rule this screen doesn't change says how many: ${locked.map((s) => s.id ? short(s.id) : "a rule without a name").join(", ")}.` : "",
    };
  });
  // The rules the screen leaves alone: those that say more than how many, and those of other properties.
  const onScreen = new Set(SCREEN_FIELDS.filter(([, , kind]) => kind !== "fixed").map(([f]) => FIELD_PATHS[f]));
  const others = shapes.filter((s) => !s.simple || !onScreen.has(s.path)).map((s) => ({ id: s.id, path: s.path, words: words(s) }));
  return { rows, others };
}

const short = (v) => v.replace(/^.*[/#]/, "");

/** A rule in words, for the rules the screen leaves alone. */
function words(s) {
  const parts = [];
  for (const [p, o] of s.says) {
    const k = short(p);
    if (k === "path" || k === "message") continue;
    if (k === "minCount") parts.push(`at least ${o.v}`);
    else if (k === "maxCount") parts.push(`at most ${o.v}`);
    else if (k === "uniqueLang") parts.push("one per language");
    else if (k === "severity") parts.push(`a ${short(o.v).toLowerCase() === "violation" ? "error" : short(o.v).toLowerCase()}`);
    else if (k === "deactivated") parts.push("turned off");
    else parts.push(`${k} ${o.t === "iri" ? short(o.v) : o.t === "lit" ? o.v : "…"}`);
  }
  return `${short(s.path)}: ${parts.join(", ") || "a rule"}${s.message ? ` ("${s.message}")` : ""}`;
}

const SEVERITY_IRI = { warning: SH("Warning"), info: SH("Info") };
const INT = NS.xsd + "integer";
const BOOL = NS.xsd + "boolean";
const same = (a, b) => a.many === b.many && (a.many !== "max" || a.max === b.max) && (a.many === "any" || a.severity === b.severity)
  && a.required === b.required && (!a.required || a.requiredSeverity === b.requiredSeverity);

/**
 * The file changes that give the shapes the rules `wanted` (rows as screenRows makes them; `before`: as they were).
 * `files`: {path: {triples, prefixes}} of the shape files; `ns`: the shapes namespace; `dir`: the first shapes folder;
 * `write(triples, prefixes)`: Turtle. Only the rows that changed are written: their simple rules are taken out and
 * written again (keeping the names and messages that still fit); the rest of the files stays as it is.
 * Returns [{ path, text }].
 */
export function writeRules(files, before, wanted, { ns, dir = "shapes", write }) {
  const shapeFiles = Object.fromEntries(Object.entries(files).map(([p, f]) => [p, f.triples]));
  const shapes = conceptShapes(shapeFiles);
  const changed = wanted.filter((w) => !w.fixed && !same(w, before.find((b) => b.field === w.field)));
  if (!changed.length) return [];
  const triples = Object.fromEntries(Object.entries(files).map(([p, f]) => [p, [...f.triples]]));
  const fileOf = (node) => Object.keys(triples).find((p) => triples[p].some(([s]) => termKey(s) === termKey(node)));
  // The node shape the new rules join: the first for terms, or a new one.
  let owner = shapes.find((s) => !s.off)?.owner || null;
  let home = owner ? fileOf(owner) : null;
  if (!owner) {
    owner = iri(ns + "ConceptShape");
    home = Object.keys(triples).find((p) => p === `${dir}/vocabulary.ttl`) || `${dir}/vocabulary.ttl`;
    triples[home] ||= [];
    triples[home].push([owner, iri(NS.rdf + "type"), iri(SH("NodeShape"))], [owner, iri(SH("targetClass")), iri(SKOS("Concept"))]);
  }
  const taken = new Set(Object.values(triples).flat().map(([s]) => termKey(s)));
  const fresh = (name) => { let v = ns + name; for (let n = 2; taken.has(termKey(iri(v))); n++) v = `${ns}${name}${n}`; taken.add(termKey(iri(v))); return iri(v); };
  for (const w of changed) {
    const [, , , one, many, part] = SCREEN_FIELDS.find(([f]) => f === w.field);
    const path = FIELD_PATHS[w.field];
    const old = shapes.filter((s) => s.path === path && s.simple);
    const countOnly = old.find((s) => (s.unique || s.max !== null) && !s.min && s.id);
    const minOnly = old.find((s) => s.min && !s.unique && s.max === null && s.id);
    const both = old.find((s) => s.min && (s.unique || s.max !== null) && s.id);
    for (const s of old) { // out: the rule, and the node shape's link to it
      for (const p of Object.keys(triples)) triples[p] = triples[p].filter(([x, q, o]) => termKey(x) !== termKey(s.node) && !(q.v === SH("property") && termKey(o) === termKey(s.node)));
      taken.delete(termKey(s.node));
    }
    const add = (node, says) => {
      triples[home].push([owner, iri(SH("property")), node], [node, iri(SH("path")), iri(path)], ...says.map(([p, o]) => [node, iri(p), o]));
    };
    const severity = (x) => (SEVERITY_IRI[x] ? [[SH("severity"), iri(SEVERITY_IRI[x])]] : []);
    // How many: one per language, or at most n; "several" of a field with a default (definition, scope note) is a
    // rule turned off, so that the default doesn't hold instead.
    const off = w.many === "any" && DEFAULTS[w.field];
    if (w.many !== "any" || off) {
      const unique = w.many === "one" || off;
      const keep = countOnly && (countOnly.unique === unique) && (unique || countOnly.max === w.max) ? countOnly.message : "";
      const message = keep || (unique ? `has more than one ${one} in a language. Join them into one.` : (w.max === 1 ? `has more than one ${one}.` : `has more than ${w.max} ${many}.`));
      const node = countOnly ? iri(countOnly.id) : fresh(unique ? `One${part}PerLanguage` : `Most${part}s`);
      taken.add(termKey(node));
      add(node, [[SH("message"), lit(message)], ...(off ? [[SH("deactivated"), lit("true", "", BOOL)]] : []),
        ...severity(w.severity), unique ? [SH("uniqueLang"), lit("true", "", BOOL)] : [SH("maxCount"), lit(String(w.max), "", INT)]]);
    }
    if (w.required) {
      const from = minOnly || both;
      const message = minOnly && minOnly.message ? minOnly.message : `has no ${one} yet.`;
      const node = from ? iri(from.id) : fresh(`Concept${part}`);
      taken.add(termKey(node));
      add(node, [[SH("message"), lit(message)], [SH("minCount"), lit(String(Math.max(1, from ? from.min : 1)), "", INT)], ...severity(w.requiredSeverity)]);
    }
  }
  return Object.keys(triples).filter((p) => !files[p] || triples[p].length !== files[p].triples.length || triples[p].some((x, i) => x !== files[p].triples[i]))
    .map((p) => ({ path: p, text: triples[p].length ? write(triples[p], (files[p] || {}).prefixes || { shapes: ns, sh: NS.sh, skos: NS.skos }) : null }));
}

/** What the rules `wanted` would mean for the terms, for the rows that change: [{ field, words }]. `terms`: the
 * terms' values, {iri: {path: {lang: n}}} (n: how many texts or links in that language; "" for links). */
export function impact(terms, before, wanted) {
  const out = [];
  for (const w of wanted) {
    const b = before.find((x) => x.field === w.field);
    if (w.fixed || same(w, b)) continue;
    const [, name, , one, many] = SCREEN_FIELDS.find(([f]) => f === w.field);
    const path = FIELD_PATHS[w.field];
    let doubled = 0, over = 0, missing = 0;
    for (const t of Object.values(terms)) {
      const byLang = t[path] || {};
      const total = Object.values(byLang).reduce((a, n) => a + n, 0);
      if (Object.entries(byLang).some(([l, n]) => l && n > 1)) doubled++;
      if (w.many === "max" && total > w.max) over++;
      if (!total) missing++;
    }
    const n = (k, s, p) => (k === 1 ? `1 term ${s}` : `${k ? k.toLocaleString("en") : "No"} terms ${p}`);
    const level = (x) => (x === "info" ? "a note" : `${x === "error" ? "an" : "a"} ${x}`);
    const parts = [];
    if (w.many === "one") parts.push(doubled ? `${n(doubled, "has", "have")} more than one ${one} in a language: ${doubled === 1 ? "it gets" : "they get"} ${level(w.severity)}.` : `No term has more than one ${one} in a language.`);
    if (w.many === "any" && b.many !== "any") parts.push(doubled ? `${n(doubled, "has", "have")} more than one ${one} in a language: that's fine now.` : `Any number of ${many} is fine.`);
    if (w.many === "max") parts.push(over ? `${n(over, "has", "have")} more than ${w.max}: ${over === 1 ? "it gets" : "they get"} ${level(w.severity)}.` : `No term has more than ${w.max}.`);
    if (w.required && !b.required) parts.push(missing ? `${n(missing, "has", "have")} no ${one}: ${missing === 1 ? "it gets" : "they get"} ${level(w.requiredSeverity)}.` : `Every term has one.`);
    if (!w.required && b.required) parts.push(`A ${one} is no longer required.`);
    if (!parts.length) parts.push("Only how bad it is changes.");
    out.push({ field: w.field, words: `${name}: ${parts.join(" ")}` });
  }
  return out;
}
