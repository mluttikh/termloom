// A word that is both a term and a class has two pages: what people mean by it, and what is true of the things
// themselves. This says how the two belong together, for the views at the top of a page (page.js), and writes a class
// or property in formal notation. Pure: no document, no fetch.

import { NS } from "./turtle.js";
import { expressionText, readExpression } from "./expressions.js";
import { CHARACTERISTICS, definedKinds } from "./ontology.js";

const CONCEPT_LINK = NS.dcterms + "subject";
const RDFS = (x) => NS.rdfs + x, OWL = (x) => NS.owl + x;
const node = (v) => ({ t: "iri", v });
const named = (o) => o.t === "iri";

/** What a term or class is about, in the line above its name. */
export const VIEW_WORDS = {
  term: "what people mean by this word",
  class: "the things themselves, and what is true of every one of them",
};

/** The classes of a term, or the terms of a class: [key]. */
export function otherSide(V, d) {
  return d.kind === "term" ? d.classes : d.kind === "class" ? d.terms.filter((k) => V.terms.has(k)) : [];
}

/** The keys on the other side of `v`: the classes of a term (`kind` "term"), or the terms of a class. */
export function linkedWith(V, O, kind, v) {
  const found = kind === "term" ? O.g.subjects(CONCEPT_LINK, node(v)).filter((x) => O.items.get(x.v)?.kind === "class")
    : O.g.objects(node(v), CONCEPT_LINK).filter((x) => named(x) && V.terms.has(x.v));
  return [...new Set(found.map((x) => x.v))].sort((a, b) => (kind === "term" ? O.name(a).localeCompare(O.name(b)) : V.label(a).localeCompare(V.label(b))));
}

/** Where a new class of `term` could go, as its term is placed: the classes of its broader terms. To check: a narrower term
 * isn't always a kind of the broader one. */
export const classesAbove = (V, O, term) => [...new Set((V.terms.get(term)?.broader || []).flatMap((b) => linkedWith(V, O, "term", b)))];
/** The same for a new term of `cls`: the terms of its broader classes. */
export const termsAbove = (V, O, cls) => [...new Set((O.items.get(cls)?.parents || []).flatMap((b) => linkedWith(V, O, "class", b)))];

/** Whether both have the same definition: true, false, or null when one of them has none in the language `lang`. */
export function sameDefinition(O, a, b, lang) {
  const texts = (k) => O.g.objects(node(k), NS.skos + "definition").filter((o) => o.t === "lit" && (o.lang || lang) === lang).map((o) => o.v.replace(/\s+/g, " ").trim());
  const [x, y] = [texts(a), texts(b)];
  return x.length && y.length ? x.some((t) => y.includes(t)) : null;
}

/**
 * Where a term and its class sit differently in their trees: {up, down}, each {terms: [key], classes: [key]} of that side, or null
 * when they agree. A term above or below it that has no class is no difference: not every term becomes one.
 */
export function placement(V, O, term, cls) {
  const g = O.g;
  const termsOf = (c) => g.objects(node(c), CONCEPT_LINK).filter((o) => named(o) && V.terms.has(o.v)).map((o) => o.v);
  const hasClass = (t) => g.subjects(CONCEPT_LINK, node(t)).some((x) => O.items.get(x.v)?.kind === "class");
  const compare = (terms, classes) => {
    const covered = new Set(classes.flatMap(termsOf));
    const same = classes.every((c) => termsOf(c).some((t) => terms.includes(t))) && terms.every((t) => covered.has(t) || !hasClass(t));
    return same ? null : { terms, classes };
  };
  const above = [...new Set([...g.objects(node(cls), RDFS("subClassOf")).filter(named).map((o) => o.v), ...definedKinds(g, cls)])];
  return { up: compare((V.terms.get(term)?.broader || []).filter((b) => V.terms.has(b)), above),
    down: compare([...(V.children.get(term) || [])], [...O.subclassesOf(cls)]) };
}

/**
 * A class or property (`d`, from page.js entity()) in Manchester syntax, as Protégé writes it: {text, left}, where `left` counts
 * the rules that can't be written in it. null when there is nothing to say but its name. `short(iri)` writes a name.
 */
export function formalNotation(O, d, short) {
  const g = O.g, s = node(d.key);
  let left = 0;
  const lines = [];
  const section = (title, items) => { if (items.length) lines.push(`  ${title}:\n    ${items.join(",\n    ")}`); };
  const written = (nodes) => {
    const names = [], rest = [];
    for (const o of nodes) {
      const x = readExpression(g, o), text = x === null ? null : expressionText(x, short);
      if (text === null) left += 1;
      else (named(o) ? names : rest).push(text);
    }
    return [...new Set(names)].sort().concat([...new Set(rest)].sort());
  };
  const of = (p) => written(g.objects(s, p).filter((o) => o.t !== "lit"));
  const names = (keys) => keys.map(short).sort();
  const lists = (p, sep) => g.objects(s, p).map((x) => g.list(x)).filter((xs) => xs.length && xs.every(named)).map((xs) => xs.map((o) => short(o.v)).join(sep)).sort();
  if (d.kind === "class") {
    section("EquivalentTo", of(OWL("equivalentClass")));
    section("SubClassOf", of(RDFS("subClassOf")));
    section("DisjointWith", names(d.disjoint));
    for (const x of lists(OWL("disjointUnionOf"), ", ")) section("DisjointUnionOf", [x]); // one header each: a comma would make it one list
    for (const x of lists(OWL("hasKey"), " ")) section("HasKey", [x]);
  } else {
    section("Domain", of(RDFS("domain")));
    section("Range", of(RDFS("range")));
    section("Characteristics", Object.entries(CHARACTERISTICS).filter(([, c]) => g.has(s, NS.rdf + "type", node(c.type))).map(([, c]) => c.type.slice(NS.owl.length).replace(/Property$/, "")).sort());
    section("SubPropertyOf", names(d.superproperties));
    section("EquivalentTo", names(d.same));
    section("DisjointWith", names(d.disjointProperties));
    section("InverseOf", names(d.inverse));
    section("SubPropertyChain", lists(OWL("propertyChainAxiom"), " o "));
  }
  if (!lines.length && !left) return null;
  const frame = { class: "Class", object: "ObjectProperty", datatype: "DataProperty", annotation: "AnnotationProperty" }[d.kind] || "ObjectProperty";
  return { text: [`${frame}: ${short(d.key)}`, ...lines].join("\n"), left };
}
