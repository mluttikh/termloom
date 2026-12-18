// The rules for terms: how many of each field a term may have, and which it needs, from the vocabulary's own
// SHACL shapes (the node shapes with sh:targetClass skos:Concept, in the shapes folders). The form takes its
// shape from them (one box or a list, "required", + Add up to the most), and checks.js checks them as you type.
// Everything else in the shapes (patterns, classes, SPARQL) is left to `termloom validate`.
//
// spreadsheet.py has the same reader (term_rules): a test keeps them the same.
//
// Per field: sh:uniqueLang true or sh:maxCount 1 makes it one per language ("single"); sh:minCount 1 or more,
// required; sh:maxCount n, at most n (in all languages together); sh:severity, how bad it is when broken (none:
// an error, as in SHACL). sh:deactivated true turns a shape off. Where the shapes say nothing about how many,
// the defaults below hold.

import { NS, termKey } from "./turtle.js";

const SH = (n) => NS.sh + n;
const SKOS = (n) => NS.skos + n;
const SEVERITY = { [SH("Violation")]: "error", [SH("Warning")]: "warning", [SH("Info")]: "info" };
const RANK = { info: 0, warning: 1, error: 2 };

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

/** The property shapes of the node shapes for terms (sh:targetClass skos:Concept) in shape files ({path: [[s, p, o],
 * ...]}), whose path is one property: [{ id, path, unique, min, max, severity, message, off }], in file order. */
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
      out.push({ id: ps.t === "iri" ? ps.v : "", path: path.v, unique: yes(ps, SH("uniqueLang")), min: count(ps, SH("minCount")),
        max: count(ps, SH("maxCount")), severity: SEVERITY[(one(ps, SH("severity")) || {}).v] || "error",
        message: (one(ps, SH("message")) || {}).v || "", off: yes(s, SH("deactivated")) || yes(ps, SH("deactivated")) });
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
