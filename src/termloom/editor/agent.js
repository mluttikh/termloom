// What termloom's MCP server (termloom ai serve) asks of the project, beside the website's own pages: finding
// entities by what someone types, and what each one is connected to. The answers are about the same
// entities, with the same names, as the website's pages and its <page>.json (sitepages.js, page.js).
//
//   search(V, O, text, {kinds, statuses, module, limit})   [{key, kind, status, tier, via}], best first
//   neighbours(d)                                          [{relation, key}] of one entity page (page.js entity)
//
// Pure.
import { rank, reason } from "./find.js";

/** The kinds an agent asks for, and the kinds of entity each covers. */
export const KINDS = {
  term: ["term"],
  class: ["class"],
  property: ["object", "datatype", "annotation"],
  individual: ["individual"],
};

function* candidates(V, O, wanted) {
  if (wanted.has("term")) {
    const describe = (t) => {
      const own = V.label(t.iri);
      const names = [own, ...Object.values(t.labels).filter((l) => l !== own), ...t.synonyms];
      return [[...names, ...(t.searchNames || [])], t.id, t.definition, names.length];
    };
    for (const t of V.terms.values()) yield [t.iri, t, describe];
  }
  const describe = (i) => {
    const name = O.name(i.iri);
    return [[name, ...Object.values(i.labels).filter((l) => l !== name)], i.id, i.definition || ""];
  };
  for (const i of O.items.values()) if (wanted.has(i.kind)) yield [i.iri, i, describe];
}

/**
 * The entities that match `text` (find.js: names, other names, identifiers, definitions, a typo allowed),
 * best first. kinds: of KINDS (all by default); statuses: the statuses to keep ("" for none set);
 * module: a module's id. Each hit: {key, kind, status, module, tier, via: why it matched, or ""}.
 */
export function search(V, O, text, { kinds = Object.keys(KINDS), statuses = null, module = "", limit = 10 } = {}) {
  const wanted = new Set(kinds.flatMap((k) => KINDS[k] || []));
  const info = (key) => {
    const t = V.terms.get(key);
    if (t) return { kind: "term", status: t.status || "", module: t.module || "" };
    const i = O.items.get(key);
    return { kind: i.kind, status: i.status || (i.deprecated ? "deprecated" : ""), module: i.module || "" };
  };
  const keep = (key) => {
    if (V.terms.has(key) && V.isTombstone && V.isTombstone(V.terms.get(key))) return false; // the old IRI a rename left
    const x = info(key);
    return (!statuses || statuses.includes(x.status)) && (!module || x.module === module);
  };
  const nameOf = (key) => (V.terms.has(key) ? V.label(key) : O.name(key));
  // A few more than asked for, as some may be filtered out; all of them only when too many were.
  const pick = (cap) => {
    const hits = rank(text, candidates(V, O, wanted), nameOf, cap);
    const out = [];
    for (const hit of hits) {
      if (!keep(hit.key)) continue;
      out.push({ key: hit.key, ...info(hit.key), tier: hit.tier, via: reason(hit) });
      if (out.length >= limit) break;
    }
    return out.length < limit && hits.length >= cap ? null : out;
  };
  return pick(limit * 3 + 10) || pick(Infinity);
}

/** The fields of an entity page (page.js entity) that name other entities, and the relation each is. */
const RELATIONS = {
  broader: "broader", narrower: "narrower", related: "related", classes: "modelled by class",
  terms: "models the term", superclasses: "superclass", subclasses: "subclass", disjoint: "never overlaps",
  equivalent: "same as", members: "member", types: "type", domain: "domain", range: "range",
  superproperties: "superproperty", subproperties: "subproperty", inverse: "inverse", replacedBy: "replaced by",
  properties: "property", nonExamples: "not to be confused with", notConfusedWith: "not to be confused with",
  mentionedIn: "mentioned in",
};

/** Every entity an entity page names, with the relation: [{relation, key}], each pair once. */
export function neighbours(d) {
  const out = [];
  const seen = new Set();
  const walk = (relation, x) => {
    if (typeof x === "string") {
      if (/^(https?:|urn:)/.test(x) && x !== d.key && !seen.has(relation + " " + x)) { seen.add(relation + " " + x); out.push({ relation, key: x }); }
    } else if (Array.isArray(x)) for (const y of x) walk(relation, y);
    else if (x && typeof x === "object") for (const [k, y] of Object.entries(x)) if (k === "key" || k === "prop" || k === "filler" || k === "iri" || Array.isArray(y)) walk(relation, y);
  };
  for (const [field, relation] of Object.entries(RELATIONS)) if (d[field] !== undefined && d[field] !== null) walk(relation, d[field]);
  return out;
}
