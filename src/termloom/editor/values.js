// The values of a class: terms that are its members, such as Open procedure of the class Procedure type. A class says
// where its values are with a full definition, "everything under this term" (skos:broaderTransitive value <the term>), so
// a term that is added there is a value at once. A term can also say itself which class it is a value of (rdf:type).
// Mirrored by value_types in model/ontology.py, which writes the class of every value into what is published.

import { NS, compareStrings } from "./turtle.js";

export const UNDER = NS.skos + "broaderTransitive";
const RDF_TYPE = NS.rdf + "type";
const CONCEPT = NS.skos + "Concept";
const node = (v) => ({ t: "iri", v });
const named = (t) => t.t === "iri";
const push = (m, k, v) => (m.get(k) || m.set(k, []).get(k)).push(v);

/** Whether expression `x` (expressions.js) says "everything under a term". */
export const isUnder = (x) => !!x && typeof x === "object" && x.how === "value" && x.prop === UNDER && !x.inverse;
/** "Everything under the term `v`", as an expression. */
export const under = (v) => ({ prop: UNDER, how: "value", n: "", value: v ? node(v) : "" });

/** The term that a full definition (a node of store `g`) takes the values under, or "". */
export function topOf(g, x) {
  const p = x.t === "bnode" && g.value(x, NS.owl + "onProperty");
  const top = p && p.v === UNDER && g.value(x, NS.owl + "hasValue");
  return top && named(top) ? top.v : "";
}

/** The terms under `top`, at every level. */
export function termsUnder(g, top) {
  const found = new Set(), stack = [top];
  while (stack.length) {
    for (const s of g.subjects(NS.skos + "broader", node(stack.pop()))) {
      if (named(s) && s.v !== top && !found.has(s.v)) { found.add(s.v); stack.push(s.v); }
    }
  }
  return found;
}

/** Which terms are values of which classes, kept with the store until it changes: {tops: class -> the terms it takes its
 * values under, of: class -> its own values, types: term -> [{cls, top}], top "" when the term says it itself}. */
export function valueIndex(g) {
  return g.memo("values", () => {
    const tops = new Map(), of = new Map(), types = new Map();
    const add = (cls, v, top) => {
      if ((types.get(v) || []).some((x) => x.cls === cls)) return;
      push(types, v, { cls, top });
      push(of, cls, v);
    };
    for (const [s, , x] of g.withPredicate(NS.owl + "equivalentClass")) {
      const top = named(s) && topOf(g, x);
      if (!top) continue;
      push(tops, s.v, top);
      for (const v of termsUnder(g, top)) add(s.v, v, top);
    }
    const classes = new Set([NS.owl + "Class", NS.rdfs + "Class"].flatMap((t) => g.subjects(RDF_TYPE, node(t))).filter(named).map((s) => s.v));
    for (const cls of classes) for (const s of g.subjects(RDF_TYPE, node(cls))) if (named(s) && g.has(s, RDF_TYPE, node(CONCEPT))) add(cls, s.v, "");
    for (const xs of types.values()) xs.sort((a, b) => compareStrings(a.cls, b.cls));
    return { tops, of, types };
  });
}
/** The classes that term `v` is a value of (directly: not their broader classes). */
export const classesOfValue = (g, v) => (valueIndex(g).types.get(v) || []).map((x) => x.cls);
