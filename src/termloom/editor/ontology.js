// The ontology as the editor sees it: OWL classes and properties in <module>/_ontology/<Id>.ttl and
// individuals in <module>/_individuals/<id>.ttl, their forms, rules in words and the checks while editing.
// Mirrors src/termloom/model/ontology.py (identifiers, datatypes in words, describe, values), consistency.py
// (classes that can never have members) and validate.py (_individual_checks).

import { heldBy } from "./released.js";
import { schemeIri } from "./modules.js";
import { ADAPTED, differs, termDefinitions } from "./follow.js";
import { NS, iri, lit, bnode, parse, termKey, compareStrings } from "./turtle.js";
import { an, fieldOf, labelOf } from "./fields.js";
import { checkSources, closureOf, readSource, SOURCE_LISTS, sourceObjects } from "./model.js";
import { Graph, Lookup } from "./store.js";
import { normalize, rank, words as wordsOf } from "./find.js";
import { valueIndex } from "./values.js";
import { readExpression, writeExpression, expressionText, parseExpression, incomplete, restrictionsIn, partsOf, facetDatatype, ruleWords } from "./expressions.js";

const RDF_TYPE = NS.rdf + "type";
const RDF_FIRST = NS.rdf + "first";
const RDF_REST = NS.rdf + "rest";
const OWL = (n) => NS.owl + n;
const RDFS = (n) => NS.rdfs + n;
const SKOS = (n) => NS.skos + n;
const STATUS = NS.adms + "status";
const DEPRECATED = OWL("deprecated");
const REPLACED_BY = NS.dcterms + "isReplacedBy";
const CONCEPT_LINK = NS.dcterms + "subject";
const MODULE_LINK = RDFS("isDefinedBy");
const FUNCTIONAL = OWL("FunctionalProperty");
const COMMENT = RDFS("comment");
const PREF_LABEL = SKOS("prefLabel");
const ALT_LABEL = SKOS("altLabel");
const BOOLEAN = NS.xsd + "boolean";

/** Whether an item is only an old identifier: retired, with what replaced it. */
export const isReplaced = (i) => ["deprecated", "withdrawn"].includes(i.status) && i.replacedBy.length > 0;

export const CLASS_TYPES = [OWL("Class"), RDFS("Class")];
export const KINDS = { [OWL("ObjectProperty")]: "object", [OWL("DatatypeProperty")]: "datatype", [OWL("AnnotationProperty")]: "annotation", [NS.rdf + "Property"]: "property" };
const KIND_TYPE = { object: OWL("ObjectProperty"), datatype: OWL("DatatypeProperty"), annotation: OWL("AnnotationProperty") };
export const KIND_NAMES = { class: "Class", object: "Relationship", datatype: "Value", annotation: "Annotation", property: "Property", individual: "Individual" };
const NAMED_INDIVIDUAL = OWL("NamedIndividual");

// What a value of a datatype looks like: the same patterns as VALUE_PATTERNS in termloom/ontology.py
// (tests/value-cases.json holds the cases both are tested with).
const INT = "[+-]?\\d+", DEC = "[+-]?(\\d+(\\.\\d*)?|\\.\\d+)", TZ = "(Z|[+-]\\d{2}:\\d{2})?";
const DATE = "-?\\d{4,}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])", TIME = "([01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d(\\.\\d+)?";
const XSD = (n) => NS.xsd + n;
export const VALUE_PATTERNS = {
  [XSD("integer")]: INT, [XSD("int")]: INT, [XSD("long")]: INT, [XSD("short")]: INT,
  [XSD("nonNegativeInteger")]: "\\+?\\d+", [XSD("positiveInteger")]: "\\+?0*[1-9]\\d*",
  [XSD("decimal")]: DEC, [XSD("double")]: DEC + "([eE][+-]?\\d+)?|INF|-INF|NaN", [XSD("float")]: DEC + "([eE][+-]?\\d+)?|INF|-INF|NaN",
  [XSD("boolean")]: "true|false|1|0",
  [XSD("date")]: DATE + TZ, [XSD("dateTime")]: DATE + "T" + TIME + TZ, [XSD("time")]: TIME + TZ, [XSD("gYear")]: "-?\\d{4,}" + TZ,
  [XSD("duration")]: "-?P(?=\\d|T\\d)(\\d+Y)?(\\d+M)?(\\d+D)?(T(?=\\d)(\\d+H)?(\\d+M)?(\\d+(\\.\\d+)?S)?)?",
  [XSD("anyURI")]: "\\S+",
};
const COMPATIBLE = {
  [XSD("integer")]: [XSD("decimal"), XSD("double"), XSD("float")], [XSD("nonNegativeInteger")]: [XSD("integer"), XSD("decimal")],
  [XSD("positiveInteger")]: [XSD("nonNegativeInteger"), XSD("integer"), XSD("decimal")], [XSD("int")]: [XSD("integer"), XSD("decimal")],
  [XSD("long")]: [XSD("integer"), XSD("decimal")], [XSD("decimal")]: [XSD("double"), XSD("float")], [XSD("string")]: [NS.rdf + "langString"],
};

/** Does `value` (as typed) look like a value of `datatype`? Unknown datatypes: anything fits. */
export function fits(value, datatype) {
  const p = VALUE_PATTERNS[datatype];
  return !p || new RegExp(`^(?:${p})$`).test(value);
}

// Property characteristics the property form has a checkbox for (OWL types), with which kinds allow them: the
// standard name, what it means (also on the property's page), and an example for the form.
export const CHARACTERISTICS = {
  functional: { type: FUNCTIONAL, kinds: ["object", "datatype"], label: "Functional", means: "A thing has it once, or not at all" },
  inverseFunctional: { type: OWL("InverseFunctionalProperty"), kinds: ["object"], label: "Inverse functional", means: "No two things have it to the same thing", example: ", like a tracking number's parcel" },
  transitive: { type: OWL("TransitiveProperty"), kinds: ["object"], label: "Transitive", means: "If A has it to B, and B to C, then A has it to C", example: ", like \"part of\"" },
  symmetric: { type: OWL("SymmetricProperty"), kinds: ["object"], label: "Symmetric", means: "If A has it to B, B has it to A", example: ", like \"next to\"" },
  asymmetric: { type: OWL("AsymmetricProperty"), kinds: ["object"], label: "Asymmetric", means: "If A has it to B, B never has it to A", example: ", like \"inside\"" },
  irreflexive: { type: OWL("IrreflexiveProperty"), kinds: ["object"], label: "Irreflexive", means: "Nothing has it to itself", example: ", like \"parent of\"" },
  reflexive: { type: OWL("ReflexiveProperty"), kinds: ["object"], label: "Reflexive", means: "Everything has it to itself", example: ", like \"knows of\". Rarely right: it holds for every thing there is" },
};

// How statements the forms have no field for are named, when they are listed as "kept as written".
const PREDICATE_WORDS = {
  [RDF_TYPE]: "is a", [OWL("equivalentProperty")]: "equivalent to", [OWL("propertyDisjointWith")]: "disjoint with", [OWL("propertyChainAxiom")]: "property chain",
};
const predicateWords = (p) => PREDICATE_WORDS[p] || (fieldOf(p) && labelOf(fieldOf(p)).toLowerCase());
// Statements of an individual that its form's own fields make: everything else (but blank nodes) is a value.
const INDIVIDUAL_FIELDS = new Set([RDF_TYPE, RDFS("label"), PREF_LABEL, ALT_LABEL, SKOS("definition"), COMMENT, STATUS, DEPRECATED, REPLACED_BY, MODULE_LINK,
  OWL("sameAs"), OWL("differentFrom"), CONCEPT_LINK, ...Object.values(SOURCE_LISTS)]);

/** All plain texts of `s` for `p`, per language: {lang: [values]}. */
function groupTexts(g, s, p) {
  const out = {};
  for (const o of g.objects(s, p).filter((x) => x.t === "lit" && !x.dt)) (out[o.lang || ""] ||= []).push(o.v);
  return out;
}
// Types the forms have no checkbox for, in words (reflexive and irreflexive: on a class or individual's file).
const TYPE_WORDS = { [OWL("ReflexiveProperty")]: "everything has it to itself", [OWL("IrreflexiveProperty")]: "nothing has it to itself",
  [OWL("NamedIndividual")]: "an individual", [OWL("Thing")]: "a thing" };
// The statements the check for classes that can never have members reads (consistency below).
const LOGICAL = new Set([RDF_TYPE, RDFS("subClassOf"), OWL("equivalentClass"), OWL("disjointUnionOf"), OWL("disjointWith"), OWL("members"),
  RDF_FIRST, RDF_REST, OWL("onProperty"), OWL("onClass"), OWL("someValuesFrom"), OWL("allValuesFrom"), RDFS("domain"), RDFS("range"), RDFS("subPropertyOf"),
  ...["minCardinality", "minQualifiedCardinality", "maxCardinality", "maxQualifiedCardinality", "cardinality", "qualifiedCardinality"].map(OWL)]);
const tripleKey = (t) => termKey(t[0]) + " " + t[1].v + " " + termKey(t[2]);

/** 'Pallet jack' -> 'PalletJack'; 'has weight' -> 'hasWeight' (as termloom add class and add-property). */
function words(label) {
  return label.normalize("NFKD").replace(/[^\x00-\x7f]/g, "").split(/[^A-Za-z0-9]+/).filter(Boolean);
}
export function classId(label) {
  return words(label).map((w) => w[0].toUpperCase() + w.slice(1)).join("") || "Thing";
}
export function propertyId(label) {
  const w = words(label);
  if (!w.length) return "property";
  return w[0][0].toLowerCase() + w[0].slice(1) + w.slice(1).map((x) => x[0].toUpperCase() + x.slice(1)).join("");
}

export { Graph };

const isNamed = (t) => t && t.t === "iri";
const isTrue = (t) => t && t.t === "lit" && t.v === "true" && t.dt === BOOLEAN;
/** An expression without what the form keeps beside it, so that an unchanged one compares equal. */
const canon = (x) => {
  if (!x || typeof x === "string") return x || "";
  const t = x.t || "restriction";
  if (t === "fixed") return { t, key: termKey(x.node) };
  if (t === "and" || t === "or" || t === "oneOf") return { t, items: x.items.map(canon) };
  if (t === "not") return { t, item: canon(x.item) };
  if (t === "iri" || t === "lit") return { t, v: x.v, lang: x.lang || "", dt: x.dt || "" };
  if (t === "facets") return { t, base: x.base, facets: x.facets.map((f) => ({ f: f.f, v: f.v ? canon({ t: "lit", ...f.v }) : "" })) };
  return { t, prop: x.prop || "", inverse: !!x.inverse, how: x.how, n: ["min", "max", "exactly"].includes(x.how) ? Number(x.n) : 0,
    value: x.how === "self" ? "" : canon(x.value) };
};
const ruleKey = (r) => (r.fixed ? "fixed" : JSON.stringify(canon(r)));
/** Do two rules or definitions say the same? */
export const sameRule = (a, b) => !a.fixed && !b.fixed && ruleKey(a) === ruleKey(b);
// Fields whose values are lists of named things, each saved as an RDF list: [statement, kinds of form, fewest items].
const LIST_FIELDS = { chains: OWL("propertyChainAxiom"), keys: OWL("hasKey"), divisions: OWL("disjointUnionOf") };
const LIST_KINDS = { chains: ["object"], keys: ["class"], divisions: ["class"] };
const LIST_MIN = { chains: 2, keys: 1, divisions: 2 };
const KEYWORD_NAMES = new Set(["and", "or", "not", "some", "only", "value", "min", "max", "exactly", "self", "inverse"]);
const COUNT_HOWS = ["min", "max", "exactly"];
/** The named classes and datatypes an expression is made of (not those inside a nested rule). */
const namedIn = (x) => (!x ? [] : typeof x === "string" ? [x] : x.t === "and" || x.t === "or" ? x.items.flatMap(namedIn) : x.t === "not" ? namedIn(x.item) : []);
const int = (t) => (t && t.t === "lit" && /^\d+$/.test(t.v) ? Number(t.v) : null);

export class Ontology {
  /** V: the Vocabulary (model.js); its files hold the ontology files too. */
  constructor(V) {
    this.V = V;
    this.s = V.s;
    V.ontology = this;
    this.reindex();
  }

  get ns() { return this.s.ontologyNs; }
  get indNs() { return this.s.individualsNs || ""; }

  /** The classes, properties and terms of the external ontologies (external.json), used read-only. */
  setExternal(data) {
    const items = data && data.items || [];
    this.external = new Map(items.map((x) => [x.i, {
      iri: x.i, kind: x.k, label: x.l, others: x.a || [], plain: data.plain?.[x.i] || "", begin: data.begin?.[x.i], everyday: data.words?.[x.i] || [], code: x.c || "", definition: x.d || "", parents: x.p || [], domain: x.dm || [], range: x.r || [], source: x.s,
    }]));
    this.starts = data?.start || []; // with a foundation: where to start in it
    this.questions = data?.questions || null; // "Where does it belong?" (place.js)
    this.foundation = data?.foundation || {}; // its ontologies: {prefix: title and version}
    // What they say about their classes, for the checks while typing (classIndex).
    const classes = items.filter((x) => x.k === "class");
    this.outside = new Graph(classes.flatMap((x) => [...(x.p || []).map((p) => [iri(x.i), iri(RDFS("subClassOf")), iri(p)]),
      ...(x.x || []).map((c) => [iri(x.i), iri(OWL("disjointWith")), iri(c)])]));
    // And their names and relations, for the test cards and the check of a broader property. Of a foundation only: elsewhere a
    // domain may be schema.org's domainIncludes, which means "or".
    for (const x of items.filter((x) => x.s in this.foundation && x.k !== "concept")) {
      const add = (p, list) => { for (const v of list || []) this.outside.add([iri(x.i), iri(p), iri(v)]); };
      add(RDF_TYPE, [OWL({ class: "Class", datatype: "DatatypeProperty", annotation: "AnnotationProperty" }[x.k] || "ObjectProperty")]);
      for (const name of [x.l, ...(x.a || [])]) this.outside.add([iri(x.i), iri(RDFS("label")), { t: "lit", v: name, lang: "en" }]);
      if (x.k !== "class") { add(RDFS("subPropertyOf"), x.p); add(RDFS("domain"), x.dm); add(RDFS("range"), x.r); add(OWL("inverseOf"), x.n); }
    }
    if (this.g) { this.g.outside = this.outside; this.g.forget(); }
  }

  /** The title of the external ontology an IRI is from, or "". */
  externalTitle(v) {
    const e = this.external && this.external.get(v);
    return e ? ((this.s.external || []).find((x) => x.prefix === e.source) || {}).title || e.source : "";
  }

  /** What a class of an external ontology is, in one line: the plain explanation, or else the start of its definition. */
  externalMeaning(v) {
    const e = this.external && this.external.get(v);
    if (!e) return "";
    const text = e.plain || e.definition.replace(/^\(Elucidation\)\s*/, "");
    return text.length > 130 ? text.slice(0, 127).replace(/\s+\S*$/, "") + "…" : text;
  }

  inFoundation(v) { return (this.external?.get(v)?.source || "") in (this.foundation || {}); }

  /** The classes above a class, the nearest first: the way up to the most general one. Of several broader classes, the first. */
  wayUp(v) {
    const out = [], seen = new Set([v]);
    const known = (k) => this.items.get(k) || this.external?.get(k);
    for (let x = known(v); x;) {
      const up = x.parents.find((p) => !seen.has(p) && known(p));
      if (up) { seen.add(up); out.push(up); }
      x = up && known(up);
    }
    return out;
  }

  /** Rebuild the store and the index of classes, properties and individuals from every file. */
  reindex() {
    this.g = new Graph();
    this.g.outside = this.outside || null;
    this.items = new Map(); // iri -> { iri, id, path, kind, module, labels, definition, status, parents, term }
    this.kinds = new Map(); // iri -> Map(path -> kinds the file gives it), in file order
    this.itemIds = new Lookup(); // lower-case id -> iris
    this.itemNames = new Lookup(); // module and lower-case name in the default language -> iris
    const order = [];
    for (const [path, f] of this.V.files) {
      this.g.addAll(f.triples);
      for (const s of this.addKinds(path, f.triples)) order.push(s);
    }
    for (const s of new Set(order)) this.refreshItem(s);
  }

  /** Update the store and the index for a file whose triples were `before` and are `after`. */
  patch(path, before, after) {
    this.g.removeAll(before);
    this.g.addAll(after);
    const touched = new Set();
    for (const [s] of before) if (s.t === "iri") touched.add(s.v);
    for (const [s] of after) if (s.t === "iri") touched.add(s.v);
    for (const v of touched) {
      const k = this.kinds.get(v);
      if (k) { k.delete(path); if (!k.size) this.kinds.delete(v); }
    }
    this.addKinds(path, after);
    for (const v of touched) this.refreshItem(v);
  }

  /** Record what kind of item each subject of a file is ("class", "object", ..., "individual"). */
  addKinds(path, triples) {
    const out = [];
    for (const [s, p, o] of triples) {
      if (s.t !== "iri" || p.v !== RDF_TYPE || o.t !== "iri") continue;
      // Individuals: anything with a type in their namespace, or an owl:NamedIndividual in the ontology's.
      const individual = (this.indNs && s.v.startsWith(this.indNs)) || (s.v.startsWith(this.ns) && o.v === NAMED_INDIVIDUAL);
      if (!individual && !s.v.startsWith(this.ns)) continue;
      const kind = CLASS_TYPES.includes(o.v) ? "class" : KINDS[o.v] || (individual ? "individual" : null);
      if (!kind) continue;
      if (!this.kinds.has(s.v)) this.kinds.set(s.v, new Map());
      const byPath = this.kinds.get(s.v);
      if (!byPath.has(path)) byPath.set(path, []);
      byPath.get(path).push(kind);
      out.push(s.v);
    }
    return out;
  }

  /** Describe item `v` again: a class wins over a property, a property over an individual; else the first. */
  refreshItem(v) {
    const old = this.items.get(v);
    if (old) {
      this.itemIds.delete(old.id.toLowerCase(), v);
      this.itemNames.delete(this.nameKey(old.module, old.labels[this.s.defaultLanguage] || ""), v);
    }
    const byPath = this.kinds.get(v);
    if (!byPath) { this.items.delete(v); return; }
    let had = null;
    for (const path of [...byPath.keys()].sort((x, y) => this.V.order.get(x) - this.V.order.get(y))) {
      for (const kind of byPath.get(path)) {
        if (had && (had.kind === "class" || (had.kind !== "individual" && kind === "individual"))) continue;
        had = { kind, path };
      }
    }
    const item = this.describeItem(v, had.kind, had.path, !!this.V.files.get(had.path)?.error);
    this.items.set(v, item);
    this.itemIds.add(item.id.toLowerCase(), v);
    this.itemNames.add(this.nameKey(item.module, item.labels[this.s.defaultLanguage] || ""), v);
  }

  nameKey(module, label) { return `${module}\u0000${label.trim().toLowerCase()}`; }

  describeItem(v, kind, path, broken) {
    const s = iri(v);
    const texts = (p) => this.g.objects(s, p).filter((o) => o.t === "lit");
    const modules = this.g.objects(s, MODULE_LINK).map((o) => this.s.modules.find((m) => schemeIri(this.s, m) === o.v)).filter(Boolean);
    const folder = this.V.moduleOfPath(path);
    const definition = (texts(SKOS("definition")).find((o) => (o.lang || "") === this.s.defaultLanguage) || { v: "" }).v;
    const ns = kind === "individual" && this.indNs && v.startsWith(this.indNs) ? this.indNs : this.ns;
    return {
      iri: v, id: v.slice(ns.length), path, kind, editable: !broken,
      types: kind === "individual" ? this.g.objects(s, RDF_TYPE).filter((o) => isNamed(o) && o.v !== NAMED_INDIVIDUAL).map((o) => o.v) : [],
      module: (modules[0] || folder || {}).id || "",
      labels: Object.fromEntries((texts(RDFS("label")).length ? texts(RDFS("label")) : texts(PREF_LABEL)).reverse().map((o) => [o.lang || "", o.v])),
      definition,
      status: this.V.statusByIri[(this.g.value(s, STATUS) || {}).v] || "",
      parents: [...new Set([...this.g.objects(s, RDFS("subClassOf")).filter(isNamed).map((o) => o.v), ...(kind === "class" ? definedKinds(this.g, v) : [])])],
      term: (this.g.objects(s, CONCEPT_LINK).find(isNamed) || { v: "" }).v,
      replacedBy: this.g.objects(s, NS.dcterms + "isReplacedBy").filter(isNamed).map((o) => o.v),
    };
  }

  // -- names and lists ------------------------------------------------------------------------------

  /** The name of a class, property, term or datatype, for people. */
  name(v) {
    const item = this.items.get(v);
    if (item) return item.labels[this.s.defaultLanguage] || item.labels[""] || Object.values(item.labels)[0] || item.id;
    if (this.V.terms.has(v)) return this.V.label(v);
    if (this.s.datatypeNames[v]) return this.s.datatypeNames[v];
    if (this.external && this.external.has(v)) return this.external.get(v).label;
    const label = this.g.objects(iri(v), RDFS("label")).find((o) => o.t === "lit");
    if (label) return label.v;
    // prefix:name with the longest namespace that fits, else the whole IRI
    const fit = Object.entries(this.s.prefixes).filter(([, ns]) => v.startsWith(ns) && v.length > ns.length).sort((a, b) => b[1].length - a[1].length)[0];
    return fit ? `${fit[0]}:${v.slice(fit[1].length)}` : v;
  }

  sorted(iris) {
    const keyed = [];
    for (const v of iris) keyed.push([this.name(v).toLowerCase(), v]);
    return keyed.sort((a, b) => compareStrings(a[0], b[0])).map((k) => k[1]);
  }

  classes(moduleId = null) {
    return [...this.items.values()].filter((i) => i.kind === "class" && (moduleId === null || i.module === moduleId));
  }

  properties(moduleId = null) {
    return [...this.items.values()].filter((i) => i.kind !== "class" && i.kind !== "individual" && (moduleId === null || i.module === moduleId));
  }

  individuals(moduleId = null) {
    return [...this.items.values()].filter((i) => i.kind === "individual" && (moduleId === null || i.module === moduleId));
  }

  /** The members of class `v` (directly, or through a narrower class): individuals, and the terms that are its values. */
  membersOf(v) {
    const k = classIndex(this.g);
    return this.sorted([...this.individuals().filter((i) => !isReplaced(i) && i.types.some((t) => k.up(t).includes(v))).map((i) => i.iri), ...this.valuesOf(v)]);
  }

  /** Every term that is a value of a class (values.js). */
  values() {
    return [...valueIndex(this.g).types.keys()].filter((v) => this.V.terms.has(v));
  }

  /** The terms that are values of class `v` or of a narrower class (values.js), by name. */
  valuesOf(v) {
    const k = classIndex(this.g), out = new Set();
    for (const [cls, terms] of valueIndex(this.g).of) if (k.up(cls).includes(v)) for (const t of terms) if (this.V.terms.has(t)) out.add(t);
    return this.sorted(out);
  }

  /** Top classes of a module: without a broader class in the same module. */
  roots(moduleId) {
    // Not the old identifier of a renamed class (retired, replaced, and a kind of nothing): it isn't in the tree.
    const tombstone = (c) => ["deprecated", "withdrawn"].includes(c.status) && c.replacedBy.length && !c.parents.length;
    return this.sorted(this.classes(moduleId).filter((c) => !c.parents.some((p) => this.items.get(p)?.module === moduleId) && !tombstone(c)).map((c) => c.iri));
  }

  subclassesOf(v) {
    return this.subclassIndex().get(v) || [];
  }

  /** The narrower classes of every class, by name (Map class -> classes): kept with the store until it changes. */
  subclassIndex() {
    return this.g.memo("subclasses", () => {
      const m = new Map();
      for (const c of this.items.values()) {
        if (c.kind !== "class") continue;
        for (const p of c.parents) (m.get(p) || m.set(p, []).get(p)).push(c.iri);
      }
      for (const [k, v] of m) m.set(k, Object.freeze(this.sorted(v)));
      return m;
    });
  }

  /** Classes that model term `v`. */
  classesOfTerm(v) {
    return this.sorted(this.classes().filter((c) => c.term === v).map((c) => c.iri));
  }

  /** Own classes, properties and individuals matching `query` (see find.js), then those of the external
   * ontologies (`external`; their concepts only when `kinds` asks for them): [{key, tier, via, external}]. */
  find(query, { kinds = null, limit = 30, external = true } = {}) {
    const self = this;
    const describe = (i) => {
      const name = self.name(i.iri);
      return [[name, ...Object.values(i.labels).filter((l) => l !== name)], i.id, i.definition || ""];
    };
    function* own() {
      for (const i of self.items.values()) if (!kinds || kinds.includes(i.kind)) yield [i.iri, i, describe];
    }
    // Everyday words as search-only names: "company" leads to Commercial Organization.
    const describeOutside = (e) => {
      const names = [e.label, ...e.others];
      return [[...names, ...e.everyday], e.iri.split(/[/#]/).pop(), `${e.code} ${e.definition}`.trim(), names.length];
    };
    function* outside() {
      for (const e of self.external.values()) {
        if (kinds ? !kinds.includes(e.kind) : e.kind === "concept") continue;
        yield [e.iri, e, describeOutside];
      }
    }
    const hits = rank(query, own(), (v) => this.name(v), limit);
    if (external && this.external && hits.length < limit) {
      for (const x of likely(query, rank(query, outside(), (v) => this.name(v), limit - hits.length), (v) => this.name(v))) hits.push({ ...x, external: true });
    }
    return hits;
  }

  search(query, options = {}) {
    return this.find(query, options).map((x) => x.key);
  }

  pathFor(moduleId, id, kind = "class") {
    const m = this.s.modules.find((x) => x.id === moduleId);
    return `${m.path}/${kind === "individual" ? "_individuals" : "_ontology"}/${id}.ttl`;
  }

  /** The IRI a new class, property or individual with identifier `id` gets. */
  iriFor(kind, id) {
    return (kind === "individual" ? this.indNs : this.ns) + id;
  }

  /** An IRI for what someone typed: prefix:name or a full IRI; null if it is neither. */
  expand(text) {
    const t = text.trim();
    if (/^(https?:\/\/|urn:)\S+$/.test(t)) return t;
    const m = /^([A-Za-z][\w.-]*):(\S+)$/.exec(t);
    return m && this.s.prefixes[m[1]] !== undefined ? this.s.prefixes[m[1]] + m[2] : null;
  }

  isDatatype(v) {
    return v.startsWith(NS.xsd) || v === NS.rdf + "langString" || v in this.s.datatypeNames;
  }

  // -- rules in words (as termloom.model.ontology.describe) -----------------------------------------------

  /** A class expression in words; `name(v)` gives a named class's or property's name. */
  describe(node, name = (v) => this.name(v), g = this.g) { return ruleWords(g, node, name); }

  // -- the forms --------------------------------------------------------------------------------------

  /** Form values for class or property `v` from the triples of its file. The form owns every statement about
   * `v`: what it has no field for is in `form.kept`, shown in words and saved as it was. */
  toForm(v, triples, moduleId) {
    const g = new Graph(triples);
    const s = iri(v);
    const types = g.objects(s, RDF_TYPE).map((o) => o.v);
    const individual = this.items.get(v)?.kind === "individual" || (!types.some((t) => CLASS_TYPES.includes(t) || KINDS[t])
      && (types.includes(NAMED_INDIVIDUAL) || (this.indNs && v.startsWith(this.indNs))));
    const typeIri = individual ? NAMED_INDIVIDUAL : types.find((t) => CLASS_TYPES.includes(t)) || types.find((t) => KINDS[t]) || OWL("ObjectProperty");
    const kind = individual ? "individual" : CLASS_TYPES.includes(typeIri) ? "class" : KINDS[typeIri];
    // Texts per language: the first goes in the field, more of the same language are listed (names) or kept.
    const texts = (p) => {
      const first = {}, more = {};
      for (const o of g.objects(s, p).filter((x) => x.t === "lit" && !x.dt)) {
        const lang = o.lang || "";
        if (!(lang in first)) first[lang] = o.v;
        else (more[lang] ||= []).push(o.v);
      }
      return [first, more];
    };
    const named = (p) => g.objects(s, p).filter(isNamed).map((o) => o.v);
    const one = (p) => (g.objects(s, p).find(isNamed) || { v: "" }).v;
    // Names: rdfs:label, or skos:prefLabel (and skos:altLabel) in files that name things the SKOS way.
    const labelPredicate = !g.objects(s, RDFS("label")).length && g.objects(s, PREF_LABEL).length ? PREF_LABEL : RDFS("label");
    const [labels, moreLabels] = texts(labelPredicate);
    const otherNames = labelPredicate === PREF_LABEL ? groupTexts(g, s, ALT_LABEL) : moreLabels;
    const sources = (p) => g.objects(s, p).map((o) => readSource(this.s, o)).filter(Boolean).sort((a, b) => compareStrings(a.value, b.value));
    const status = this.V.statusByIri[(g.objects(s, STATUS).find(isNamed) || {}).v] || "";
    const form = {
      iri: v, kind, typeIri, module: moduleId, home: moduleId, labelPredicate,
      // Whether the file says which module it belongs to; a file that doesn't is not changed to say so.
      moduleLink: g.objects(s, MODULE_LINK).some((o) => o.v === schemeIri(this.s, moduleId)),
      labels, otherNames, definitions: texts(SKOS("definition"))[0], comments: texts(COMMENT)[0], quotedFrom: sources(SOURCE_LISTS.quotedFrom), sources: sources(SOURCE_LISTS.sources),
      status, deprecated: g.objects(s, DEPRECATED).some(isTrue), replacedBy: one(REPLACED_BY), term: one(CONCEPT_LINK),
      // A class says when its definition isn't that of its term (follow.js).
      ownDefinition: kind === "class" && !!one(CONCEPT_LINK) && g.has(s, ADAPTED, iri(one(CONCEPT_LINK))),
      superclasses: named(RDFS("subClassOf")).sort(compareStrings), equivalent: named(OWL("equivalentClass")),
      defined: kind === "class" ? g.objects(s, OWL("equivalentClass")).filter((o) => o.t === "bnode").map((b) => this.expressionOf(g, b)) : [],
      disjoint: named(OWL("disjointWith")),
      domain: named(RDFS("domain")), range: one(RDFS("range")), superproperties: named(RDFS("subPropertyOf")), inverse: one(OWL("inverseOf")),
      sameProperties: kind === "class" || individual ? [] : named(OWL("equivalentProperty")),
      disjointProperties: kind === "class" || individual ? [] : named(OWL("propertyDisjointWith")),
      // Property chains whose links are all named properties; others are kept as written.
      rangeLimits: [], // limits on a value property's kind of value: [{ f: "minInclusive", v: term }]
      rangeOrig: null,
      chains: [], // properties one after the other (owl:propertyChainAxiom)
      keys: [], // properties that together identify a member (owl:hasKey)
      divisions: [], // classes a class is divided into (owl:disjointUnionOf)
      listsOrig: {}, // per field, the statements of each list as read, to save an unchanged one exactly as it was
      sameAs: individual ? named(OWL("sameAs")) : [], differentFrom: individual ? named(OWL("differentFrom")) : [],
      characteristics: Object.fromEntries(Object.entries(CHARACTERISTICS).map(([k, c]) => [k, types.includes(c.type) && c.kinds.includes(kind)])),
      rules: kind === "class" ? g.objects(s, RDFS("subClassOf")).filter((o) => o.t === "bnode").map((b) => this.ruleOf(g, b)) : [],
      // Individuals: the classes it is a member of, and its values (statements the fields above don't make).
      types: individual ? types.filter((t) => t !== NAMED_INDIVIDUAL) : [],
      declared: types.includes(NAMED_INDIVIDUAL),
      values: individual ? triples.filter(([x, p, o]) => x.t === "iri" && x.v === v && o.t !== "bnode" && !INDIVIDUAL_FIELDS.has(p.v))
        .map(([, p, o]) => ({ prop: p.v, o })) : [],
      kept: [],
    };
    const rangeNode = g.objects(s, RDFS("range")).find((o) => o.t === "bnode");
    const limited = rangeNode && !form.range ? readExpression(g, rangeNode) : null;
    if (limited && limited.t === "facets") {
      form.range = limited.base;
      form.rangeLimits = limited.facets;
      form.rangeOrig = { node: rangeNode, triples: closureOf(triples, rangeNode), key: JSON.stringify([limited.base, limited.facets]) };
    }
    for (const [field, p] of Object.entries(LIST_FIELDS)) {
      if (!LIST_KINDS[field].includes(kind)) continue;
      for (const head of g.objects(s, p)) {
        const items = head.t === "bnode" ? g.list(head) : [];
        if (!items.length || !items.every(isNamed)) continue;
        form[field].push(items.map((x) => x.v));
        (form.listsOrig[field] ||= []).push({ key: items.map((x) => x.v).join(" "), node: head, triples: closureOf(triples, head) });
      }
    }
    // Everything about `v` that the fields above don't produce is kept as it is.
    const produced = new Set(this.formTriples(form).map(tripleKey));
    for (const t of triples) {
      if (t[0].t !== "iri" || t[0].v !== v || produced.has(tripleKey(t))) continue;
      form.kept.push({ p: t[1].v, words: this.statementWords(g, t[1].v, t[2]), triples: [t, ...(t[2].t === "bnode" ? closureOf(triples, t[2]) : [])] });
    }
    return form;
  }

  /** A statement the form has no field for, in words: "is exactly: Truck and (has driver: at least one Person)". */
  statementWords(g, p, o) {
    const pred = predicateWords(p) || this.name(p);
    let obj;
    if (p === RDF_TYPE && TYPE_WORDS[o.v]) return TYPE_WORDS[o.v];
    if (o.t === "lit") obj = `"${o.v}"${o.lang ? ` (${this.s.languageNames?.[o.lang] || o.lang})` : ""}`;
    else if (o.t === "iri") obj = this.name(o.v);
    else if (g.value(o, RDF_FIRST)) obj = g.list(o).map((x) => (x.t === "iri" ? this.name(x.v) : this.describe(x, undefined, g))).join(p === OWL("propertyChainAxiom") ? ", then " : ", ");
    else obj = this.describe(o, undefined, g);
    return `${pred}: ${obj}`;
  }

  /** A rule as the form edits it: a restriction { prop, how, n, value } (with inverse: true for the other
   * direction), any other expression ({ t: "and", items }, ...), or { fixed: words } for one the form can't
   * edit, which is kept as it is. Every rule remembers its statements, to save it unchanged as it was. */
  ruleOf(g, b) {
    const r = this.readRule(g, b);
    // Saved unchanged, a rule keeps its exact statements (with or without "a owl:Restriction", ...).
    r.orig = { node: b, triples: closureOf(g.triples, b), key: ruleKey(r) };
    return r;
  }

  readRule(g, b) {
    const x = readExpression(g, b);
    if (x === null || typeof x === "string") return { fixed: this.describe(b, (v) => this.name(v), g) };
    if (x.t !== "restriction") return x;
    const { prop, how, n, value, inverse } = x;
    return inverse ? { prop, inverse, how, n, value } : { prop, how, n, value };
  }

  /** A full definition (an owl:equivalentClass expression), as the builder edits it. */
  expressionOf(g, b) {
    const x = readExpression(g, b) || { t: "fixed", node: b, triples: closureOf(g.triples, b), words: this.describe(b, (v) => this.name(v), g) };
    x.orig = { node: b, triples: closureOf(g.triples, b), key: JSON.stringify(canon(x)) };
    return x;
  }

  /** What is wrong with the limits on a kind of value, for people; "" when nothing is. */
  facetProblem(base, facets) {
    for (const f of facets) {
      const v = f.v ? f.v.v : "";
      if (["length", "minLength", "maxLength"].includes(f.f) && !/^\d+$/.test(v)) return `A number of characters is a whole number, not "${v}".`;
      if (f.f === "pattern") {
        try { new RegExp(v); } catch { return `"${v}" isn't a pattern that works.`; }
      }
      if (f.f.startsWith("min") && !f.f.endsWith("Length") || f.f.startsWith("max") && !f.f.endsWith("Length")) {
        const dt = f.v.dt || facetDatatype(base, f.f);
        if (!fits(v, dt)) return `"${v}" isn't ${/^[aeiou]/i.test(this.name(dt)) ? "an" : "a"} ${this.name(dt)}.`;
      }
    }
    const num = (f) => Number(facets.find((x) => x.f === f)?.v.v);
    if (num("minInclusive") > num("maxInclusive") || num("minLength") > num("maxLength")) return "The lower limit is above the upper limit, so no value fits.";
    return "";
  }

  /** Is `x` (a rule or a definition) unchanged since it was read? Then it is saved exactly as it was. */
  unchanged(x) {
    return !!x.orig && (x.fixed || x.t === "fixed" || x.orig.key === (x.t && x.t !== "restriction" ? JSON.stringify(canon(x)) : ruleKey(x)));
  }

  // -- Manchester syntax: names for the text view of an expression -----------------------------------------

  /** How an IRI is written in Manchester syntax: its identifier, prefix:name, or <IRI>. */
  manchesterName(v) {
    if (!v) return "…"; // a part not chosen yet
    const plain = (t) => /^[A-Za-z_][\w.-]*$/.test(t) && !KEYWORD_NAMES.has(t.toLowerCase()) && t !== "true" && t !== "false";
    const item = this.items.get(v);
    if (item && plain(item.id)) return item.id;
    const fit = Object.entries(this.s.prefixes).filter(([, ns]) => v.startsWith(ns) && v.length > ns.length).sort((a, b) => b[1].length - a[1].length)[0];
    if (fit && /^[A-Za-z_][\w.-]*$/.test(fit[0]) && /^[\w.-]+$/.test(v.slice(fit[1].length))) return `${fit[0]}:${v.slice(fit[1].length)}`;
    return `<${v}>`;
  }

  /** The IRI for a name in Manchester syntax: an identifier, prefix:name, IRI, or 'a name' of `kind`
   * (property, class, individual or datatype); null if there is none. */
  manchesterIri(text, kind) {
    const full = this.expand(text);
    if (full) return full;
    const fits = (i) => (kind === "property" ? !["class", "individual"].includes(i.kind) : kind === "individual" ? i.kind === "individual" : i.kind === "class");
    const items = [...this.items.values()].filter(fits);
    const byId = items.find((i) => i.id === text);
    if (byId) return byId.iri;
    const values = kind === "individual" ? this.values().map((v) => this.V.terms.get(v)) : []; // terms that are values of a class
    const value = values.find((t) => t.id === text);
    if (value) return value.iri;
    const q = text.trim().toLowerCase();
    if (kind === "class" || kind === "datatype") {
      const dt = (this.s.datatypeChoices || []).find(([, n]) => n.toLowerCase() === q);
      if (dt) return dt[0];
      if (kind === "datatype") return null;
    }
    const named = [...items.filter((i) => Object.values(i.labels).some((l) => l.trim().toLowerCase() === q)).map((i) => i.iri),
      ...values.filter((t) => this.V.label(t.iri).trim().toLowerCase() === q).map((t) => t.iri)];
    return named.length === 1 ? named[0] : null;
  }

  /** Text of an expression in Manchester syntax; null if part of it is kept as written. */
  expressionText(x) {
    return expressionText(x, (v) => this.manchesterName(v));
  }

  /** Manchester syntax to an expression; throws an ExpressionError with a message for people. */
  parseExpression(text) {
    return parseExpression(text, (t, kind) => this.manchesterIri(t, kind));
  }

  newForm(moduleId, kind, { parent = "", term = "", domain = "", range = "", type = "" } = {}) {
    const form = {
      iri: "", isNew: true, kind, typeIri: kind === "class" ? OWL("Class") : kind === "individual" ? NAMED_INDIVIDUAL : KIND_TYPE[kind], module: moduleId, labelPredicate: RDFS("label"),
      types: type ? [type] : [], declared: true, values: [],
      labels: {}, otherNames: {}, definitions: {}, comments: {}, quotedFrom: [], sources: [], status: "draft", deprecated: false, replacedBy: "", term: "",
      superclasses: parent ? [parent] : [], equivalent: [], defined: [], disjoint: [], domain: domain ? [domain] : [], range, superproperties: [], inverse: "", sameProperties: [], disjointProperties: [], chains: [], keys: [], divisions: [], sameAs: [], differentFrom: [], rangeLimits: [],
      characteristics: Object.fromEntries(Object.keys(CHARACTERISTICS).map((k) => [k, false])), rules: [], kept: [],
    };
    const t = term && this.V.terms.get(term);
    if (t) { // a class or individual that is a term: its names and definitions, as termloom add class --term
      form.term = t.iri;
      const tt = this.V.files.get(t.path).triples.filter(([s]) => s.v === t.iri);
      for (const [, p, o] of tt) {
        if (p.v === SKOS("prefLabel") && o.t === "lit") form.labels[o.lang || ""] = o.v;
        if (p.v === SKOS("definition") && o.t === "lit") form.definitions[o.lang || ""] = o.v;
      }
    }
    return form;
  }

  /** The file's new triples after applying `form`: the statements about the resource (and the blank nodes
   * they lead to) are replaced by the form's; other resources in the file stay as they are. */
  applyForm(triples, form) {
    const mine = triples.filter((x) => x[0].t === "iri" && x[0].v === form.iri);
    const gone = new Set([...mine, ...mine.filter((x) => x[2].t === "bnode").flatMap((x) => closureOf(triples, x[2]))]);
    const out = triples.filter((x) => !gone.has(x));
    out.push(...this.formTriples(form));
    for (const k of form.kept || []) out.push(...k.triples);
    return out;
  }

  /** The statements the form's fields make (not those it keeps as written). */
  formTriples(form) {
    const s = iri(form.iri);
    const out = [];
    const add = (p, o) => out.push([s, iri(p), o]);
    const isClass = form.kind === "class";
    if (form.kind === "individual") {
      if (form.declared !== false) add(RDF_TYPE, iri(NAMED_INDIVIDUAL));
      for (const t of form.types || []) add(RDF_TYPE, iri(t));
    } else add(RDF_TYPE, iri(form.typeIri || (isClass ? OWL("Class") : KIND_TYPE[form.kind])));
    for (const [k, c] of Object.entries(CHARACTERISTICS)) if (form.characteristics?.[k] && c.kinds.includes(form.kind)) add(RDF_TYPE, iri(c.type));
    const otherPredicate = form.labelPredicate === PREF_LABEL ? ALT_LABEL : form.labelPredicate;
    for (const [lang, v] of Object.entries(form.labels)) if (v) add(form.labelPredicate, lit(v, lang));
    for (const [lang, list] of Object.entries(form.otherNames || {})) for (const v of list) if (v) add(otherPredicate, lit(v, lang));
    for (const [lang, v] of Object.entries(form.definitions)) if (v) add(SKOS("definition"), lit(v, lang));
    for (const [lang, v] of Object.entries(form.comments || {})) if (v) add(COMMENT, lit(v, lang));
    for (const [key, p] of Object.entries(SOURCE_LISTS)) for (const o of sourceObjects(this.s, form[key])) add(p, o);
    if (form.status) add(STATUS, iri(this.s.statuses[form.status] || form.status));
    if (form.status === "deprecated" || form.deprecated) add(DEPRECATED, lit("true", "", BOOLEAN));
    if (form.replacedBy) add(REPLACED_BY, iri(form.replacedBy));
    if (form.module && (form.isNew || form.moduleLink !== false || form.module !== form.home)) add(MODULE_LINK, iri(schemeIri(this.s, form.module)));
    if (form.term) add(CONCEPT_LINK, iri(form.term));
    if (isClass && form.term && form.ownDefinition) add(ADAPTED, iri(form.term));
    if (isClass) {
      for (const c of form.superclasses) add(RDFS("subClassOf"), iri(c));
      for (const c of form.equivalent || []) add(OWL("equivalentClass"), iri(c));
      for (const c of form.disjoint) add(OWL("disjointWith"), iri(c));
      const isDt = (v) => this.isDatatype(v);
      for (const d of form.defined || []) {
        if (this.unchanged(d)) { // kept exactly as it was
          out.push(...d.orig.triples);
          add(OWL("equivalentClass"), d.orig.node);
        } else if (!incomplete(d)) add(OWL("equivalentClass"), writeExpression(d, out, isDt));
      }
      for (const r of form.rules) {
        if (this.unchanged(r)) { // kept as it was
          out.push(...r.orig.triples);
          add(RDFS("subClassOf"), r.orig.node);
          continue;
        }
        if (r.fixed || incomplete(r)) continue;
        add(RDFS("subClassOf"), writeExpression(r, out, isDt));
      }
    } else if (form.kind === "individual") {
      for (const x of form.values || []) if (x.prop && x.o && (x.o.t !== "lit" || x.o.v !== "")) add(x.prop, x.o);
    } else {
      for (const c of form.domain) add(RDFS("domain"), iri(c));
      const limits = form.kind === "datatype" ? (form.rangeLimits || []).filter((f) => f.v && f.v.v !== "") : [];
      if (form.range && limits.length) {
        if (form.rangeOrig && form.rangeOrig.key === JSON.stringify([form.range, limits])) {
          out.push(...form.rangeOrig.triples);
          add(RDFS("range"), form.rangeOrig.node);
        } else add(RDFS("range"), writeExpression({ t: "facets", base: form.range, facets: limits }, out, (v) => this.isDatatype(v)));
      } else if (form.range) add(RDFS("range"), iri(form.range));
      for (const c of form.superproperties) add(RDFS("subPropertyOf"), iri(c));
      if (form.inverse && form.kind === "object") add(OWL("inverseOf"), iri(form.inverse));
      for (const p of form.sameProperties || []) add(OWL("equivalentProperty"), iri(p));
      for (const p of form.disjointProperties || []) add(OWL("propertyDisjointWith"), iri(p));
    }
    if (form.kind === "individual") {
      for (const x of form.sameAs || []) add(OWL("sameAs"), iri(x));
      for (const x of form.differentFrom || []) add(OWL("differentFrom"), iri(x));
    }
    for (const [field, p] of Object.entries(LIST_FIELDS)) {
      if (!LIST_KINDS[field].includes(form.kind)) continue;
      const unused = [...(form.listsOrig?.[field] || [])];
      for (const items of form[field] || []) {
        if (items.length < LIST_MIN[field]) continue;
        const k = unused.findIndex((o) => o.key === items.join(" "));
        if (k >= 0) { // unchanged: as it was written
          const [o] = unused.splice(k, 1);
          add(p, o.node);
          out.push(...o.triples);
          continue;
        }
        let head = bnode();
        add(p, head);
        items.forEach((x, n) => {
          out.push([head, iri(NS.rdf + "first"), iri(x)]);
          const next = n === items.length - 1 ? iri(NS.rdf + "nil") : bnode();
          out.push([head, iri(NS.rdf + "rest"), next]);
          head = next;
        });
      }
    }
    return out;
  }

  /** `form` as it is saved: names and texts without spaces around them. */
  tidy(form) {
    if (form.ownDefinition && form.term && !differs(form.definitions, termDefinitions(this.V, form.term))) form = { ...form, ownDefinition: false }; // the same after all
    const trim = (o) => Object.fromEntries(Object.entries(o || {}).map(([l, v]) => [l, Array.isArray(v) ? v.map((x) => x.trim()).filter(Boolean) : v.trim()]));
    return { ...form, labels: trim(form.labels), otherNames: trim(form.otherNames), definitions: trim(form.definitions), comments: trim(form.comments) };
  }

  /** The file changes that save `form` for `item` (null for a new one), from `file`. */
  fileChanges(item, file, form, id) {
    if (!item) return [{ path: this.pathFor(form.module, id, form.kind), text: this.V.write(this.applyForm([], form), {}), sha: null }];
    if (!form.home || form.home === form.module) {
      return [{ path: file.path, text: this.V.write(this.applyForm(file.triples, form), file.prefixes), sha: file.sha }];
    }
    const mine = closureOf(file.triples, iri(item.iri));
    const rest = file.triples.filter((x) => !mine.includes(x));
    return [
      { path: file.path, text: rest.length ? this.V.write(rest, file.prefixes) : null, sha: file.sha },
      { path: this.pathFor(form.module, item.id, form.kind), text: this.V.write(this.applyForm(mine, form), file.prefixes), sha: null },
    ];
  }

  // -- checks while editing (validate runs the full rules) ---------------------------------------------

  /** Problems with `form`: { level, field, message }. `file`: the file it is in (for the consistency check). */
  check(form, id, file = null) {
    const problems = [];
    const lang = this.s.defaultLanguage;
    const err = (field, message, rule = "") => problems.push({ level: "error", field, message, ...(rule && { rule }) });
    const warn = (field, message, rule = "") => problems.push({ level: "warning", field, message, ...(rule && { rule }) });
    const what = form.kind === "class" ? "class" : form.kind === "individual" ? "individual" : "property";
    const self = form.iri || this.iriFor(form.kind, id);
    const group = (i) => (i.kind === "individual") === (form.kind === "individual"); // ids are per namespace
    if (!(form.labels[lang] || "").trim()) err("label", `Give the ${what} a name.`);
    if (form.isNew) {
      if ((id || "").startsWith("_")) err("id", "The identifier can't start with an underscore.");
      else if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(id || "")) err("id", "The identifier may only contain letters, digits, dashes, dots and underscores.");
      else {
        const ids = [...this.itemIds.get(id.toLowerCase())].map((v) => this.items.get(v)).filter(group);
        const clash = ids.find((i) => i.id === id) || ids[0];
        const path = this.pathFor(form.module, id, form.kind);
        if (clash && clash.id === id) err("id", `There is already ${form.kind === "individual" ? "an individual" : "a class or property"} with the identifier "${id}".`);
        else if (clash) err("id", `There is already "${clash.id}" (${this.name(clash.iri)}); identifiers that differ only in upper/lower case are not allowed.`);
        else if (this.V.lowerPaths.get(path.toLowerCase()).size) err("id", `The file ${path} already exists.`);
      }
    } else if (form.home && form.module !== form.home) {
      const path = this.pathFor(form.module, id, form.kind).toLowerCase();
      if (this.V.lowerPaths.get(path).size) err("module", "A file with this identifier already exists in that module.");
    }
    const name = (form.labels[lang] || "").trim().toLowerCase();
    const same = name && [...this.itemNames.get(this.nameKey(form.module, name))].map((v) => this.items.get(v))
      .find((i) => i.iri !== self && (i.kind === "class") === (form.kind === "class") && group(i));
    if (same) warn("label", `"${form.labels[lang]}" is already the name of another ${what} in this module.`, "duplicate-class-name");
    if (!(form.definitions[lang] || "").trim() && form.kind !== "individual") warn("definition", form.kind === "class" ? "Add a definition: what every member of this class is." : "Add a definition: what the property means.");
    checkSources(this.s, form, warn, what);
    const unknown = (v) => v.startsWith(this.ns) && !this.items.has(v) && v !== self;
    if (form.kind === "individual") {
      problems.push(...this.checkIndividual(form, self));
    } else if (form.kind === "class") {
      if (form.superclasses.includes(self)) err("superclasses", "A class can't be a kind of itself.", "class-loop");
      else if (this.ancestors(self, form.superclasses).has(self)) err("superclasses", "This would make a loop: the class would be a kind of itself.", "class-loop");
      for (const v of [...form.superclasses, ...form.disjoint]) if (unknown(v)) err("superclasses", `Unknown class: ${v}`);
      if (form.disjoint.includes(self)) err("disjoint", "A class can't be declared never to overlap with itself.");
      const parts = [...form.rules.map((r, k) => [`rule-${k}`, r]), ...(form.defined || []).map((d, k) => [`defined-${k}`, d])];
      for (const [field, x] of parts) {
        if (x.fixed || x.t === "fixed") continue;
        const missing = incomplete(x);
        if (missing) { err(field, missing); continue; }
        for (const r of restrictionsIn(x)) {
          const kind = this.items.get(r.prop)?.kind;
          const v = (r.how === "some" || r.how === "only" || COUNT_HOWS.includes(r.how)) ? namedIn(r.value) : [];
          const dt = v.find((x) => this.isDatatype(x)), cls = v.find((x) => !this.isDatatype(x));
          if (dt && kind === "object") err(field, `${this.name(r.prop)} links to things, so its value can't be ${this.name(dt)}.`);
          else if (cls && kind === "datatype") err(field, `${this.name(r.prop)} holds a value, so its value can't be the class ${this.name(cls)}.`);
          else if (dt && cls) err(field, `${this.name(r.prop)} can't have a value that is either a class or a kind of value: choose one.`);
          if (r.how === "self" && kind === "datatype") err(field, `${this.name(r.prop)} holds a value, so it can't link a thing to itself.`);
        }
      }
      for (const [field, x] of parts) {
        if (x.fixed || x.t === "fixed") continue;
        for (const f of partsOf(x).filter((y) => y && y.t === "facets")) {
          const bad = this.facetProblem(f.base, f.facets);
          if (bad) err(field, bad);
        }
      }
      for (const [k, key] of (form.keys || []).entries()) {
        if (!key.length) err(`key-${k}`, "Choose the properties that together identify a member, or remove the key.");
        for (const p of key) if (unknown(p)) err(`key-${k}`, `Unknown property: ${p}`);
      }
      for (const [k, parts] of (form.divisions || []).entries()) {
        if (parts.length < 2) err(`division-${k}`, "Divide the class into two or more classes.");
        if (parts.includes(self)) err(`division-${k}`, "A class can't be one of its own parts.");
        for (const c of parts) if (unknown(c)) err(`division-${k}`, `Unknown class: ${c}`);
      }
      for (const [k, d] of (form.defined || []).entries()) if (d === self) err(`defined-${k}`, "A class is always the same as itself; remove this definition.");
    } else {
      for (const v of form.domain) if (unknown(v)) err("domain", `Unknown class: ${v}`);
      const several = severalClasses(classIndex(this.g), form.domain, (v) => this.name(v));
      if (several) warn("domain", `${several.domain} ${several.fix}`, "several-domains");
      if (form.range && form.kind === "object" && this.isDatatype(form.range)) err("range", "The range of a relationship is a class: choose one, or make it a value property.", "range-kind");
      if (form.range && form.kind === "datatype" && !this.isDatatype(form.range)) err("range", "The range of a value property is a datatype, such as text or a date: choose one, or make it a relationship.", "range-kind");
      if (form.inverse && form.kind !== "object") err("inverse", "Only relationships have an inverse.");
      const limits = form.kind === "datatype" ? form.rangeLimits || [] : [];
      if (limits.length && !form.range) err("range", "Choose a range for the limits.");
      else if (limits.some((f) => !f.v || f.v.v === "")) err("range", "Give a value for each limit, or remove it.");
      else if (limits.length) { const bad = this.facetProblem(form.range, limits); if (bad) err("range", bad); }
      if (form.superproperties.includes(self)) err("superproperties", "A property can't be a subproperty of itself.");
      else if (form.superproperties.length) {
        const clash = broaderClash(this.afterSave(form, id, file).after, self, (v) => (v === self ? "this property" : this.name(v)), this.s.meanings);
        if (clash) warn("superproperties", `It ${clash}`, "broader-property");
      }
      const same = form.sameProperties || [], apart = form.disjointProperties || [];
      if (same.includes(self)) err("sameProperties", "A property is always equivalent to itself.");
      if (apart.includes(self)) err("disjointProperties", "A property can't be disjoint with itself.");
      for (const p of same.filter((x) => apart.includes(x))) err("disjointProperties", `${this.name(p)} can't be both equivalent to this property and disjoint with it.`);
      for (const p of [...same, ...apart]) {
        const k = this.items.get(p)?.kind;
        if (k && ["object", "datatype"].includes(k) && ["object", "datatype"].includes(form.kind) && k !== form.kind) {
          err(same.includes(p) ? "sameProperties" : "disjointProperties", `${this.name(p)} is a ${k === "object" ? "relationship" : "value property"}, and this one isn't.`);
        }
      }
      for (const [k, chain] of (form.chains || []).entries()) {
        if (chain.length < 2) err(`chain-${k}`, "A chain needs at least two properties, one after the other.");
        for (const p of chain) if (this.items.get(p)?.kind === "datatype") err(`chain-${k}`, `${this.name(p)} holds a value, so a chain can't go on from it.`);
      }
      const c = form.characteristics || {};
      if (c.reflexive && c.irreflexive) err("characteristics", "A property can't be both reflexive and irreflexive: everything, and nothing, would have it to itself.", "property-axioms");
      if (c.reflexive && c.asymmetric) err("characteristics", "A property can't be both reflexive and asymmetric: everything has it to itself, so both ways.", "property-axioms");
      if ((form.chains || []).some((ch) => ch.length > 1) && (c.functional || c.inverseFunctional || c.asymmetric || c.irreflexive)) {
        err("chains", "OWL reasoners can't use a property that has a chain and is functional, inverse functional, asymmetric or irreflexive.", "property-axioms");
      }
    }
    if (form.status === "deprecated" && !form.replacedBy) warn("replacedBy", `Say which ${what} replaces this one, if any.`);
    if (!problems.some((p) => p.level === "error") && form.kind !== "individual") problems.push(...this.consistency(form, id, file));
    return problems;
  }

  /** The checks of an individual: its classes and values (as validate.py's _individual_checks). */
  checkIndividual(form, self) {
    const problems = [];
    const err = (field, message, rule = "") => problems.push({ level: "error", field, message, ...(rule && { rule }) });
    const warn = (field, message, rule = "") => problems.push({ level: "warning", field, message, ...(rule && { rule }) });
    const k = classIndex(this.g);
    const types = form.types || [];
    if (!types.length) err("types", "Say which class it is a member of.");
    const same = form.sameAs || [], other = form.differentFrom || [];
    if (same.includes(self)) err("sameAs", "An individual is always the same as itself.");
    if (other.includes(self)) err("differentFrom", "An individual can't be different from itself.");
    for (const x of same.filter((y) => other.includes(y))) err("differentFrom", `${this.name(x)} can't be both the same as this individual and different from it.`, "individual-same");
    for (const t of types) if (t.startsWith(this.ns) && this.items.get(t)?.kind !== "class") err("types", `Unknown class: ${this.name(t)}`);
    types.forEach((a, i) => types.slice(i + 1).forEach((b) => {
      if (k.neverOverlap(a, b)) err("types", `It can't be ${an(this.name(a))} and ${an(this.name(b))}: those never overlap.`, "individual-classes");
    }));
    const never = new Set(this.neverMembers().map((p) => p.cls));
    for (const t of types) if (k.up(t).some((c) => never.has(c))) err("types", `${this.name(t)} can never have members; see that class's problem.`);
    const mine = new Set(types.flatMap((t) => k.up(t)));
    (form.values || []).forEach((x, i) => {
      const field = `value-${i}`;
      if (!x.prop) return err(field, "Choose a property for this value, or remove it.");
      const kind = this.items.get(x.prop)?.kind || (this.external?.get(x.prop)?.kind) || "";
      const pname = this.name(x.prop);
      if (!x.o || (x.o.t === "lit" && x.o.v === "")) return err(field, `Give a value for ${pname}, or remove it.`);
      if (kind === "object" && x.o.t === "lit") return err(field, `${pname} links to things: choose an individual.`);
      if (kind === "datatype" && x.o.t === "iri") return err(field, `${pname} holds a value, not a link.`);
      const rng = (this.g.objects(iri(x.prop), RDFS("range")).find(isNamed) || {}).v;
      if (x.o.t === "lit" && kind === "datatype" && rng) {
        const problem = valueProblem(x.o, rng, this.s.datatypeNames || {});
        if (problem) err(field, `The ${pname} ${problem}.`);
      }
      if (x.o.t === "iri" && this.indNs && x.o.v.startsWith(this.indNs) && x.o.v !== self && this.items.get(x.o.v)?.kind !== "individual") {
        err(field, `There is no individual ${this.name(x.o.v)}.`);
      }
      const domains = this.g.objects(iri(x.prop), RDFS("domain")).filter(isNamed).map((o) => o.v);
      const need = domains.filter((d) => !mine.has(d));
      if (types.length && need.length) warn(field, `${pname} is meant for ${an(need.map((d) => this.name(d)).join(", "))}, and this isn't one.`, "individual-fit");
      const target = x.o.t === "iri" ? this.items.get(x.o.v) : null;
      if (kind === "object" && rng && this.items.get(rng)?.kind === "class" && target?.kind === "individual" && target.types.length
        && !target.types.some((t) => k.up(t).includes(rng))) {
        warn(field, `${pname} links to ${an(this.name(rng))}; ${this.name(x.o.v)} isn't one.`, "individual-fit");
      }
    });
    return problems;
  }

  ancestors(v, override = null) {
    const seen = new Set();
    const stack = [...(override || this.items.get(v)?.parents || [])];
    while (stack.length) {
      const n = stack.pop();
      if (seen.has(n)) continue;
      seen.add(n);
      stack.push(...(this.items.get(n)?.parents || []));
    }
    return seen;
  }

  /** The classes that can never have members now ([{cls, text}]), kept until the ontology changes. */
  neverMembers() {
    return this.g.memo("neverMembers", (g) => unsatisfiable(g, this.classes().map((c) => c.iri), (v) => this.name(v), this.s.meanings));
  }

  /** The ontology as it would be once `form` is saved: {self, after (a view of the store with the change),
   * key (the change's logical statements: the same key, the same consequences)}. */
  afterSave(form, id, file) {
    const self = form.iri || this.ns + id;
    const stored = (file && this.V.files.get(file.path)?.triples) || [];
    const mine = this.applyForm(file ? file.triples : [], { ...form, iri: self });
    const shape = (triples) => triples.filter((t) => LOGICAL.has(t[1].v)).map(tripleKey).sort().join("\n");
    return { self, after: this.g.with(stored, mine), key: shape(mine), same: shape(mine) === shape(stored) };
  }

  /** Classes that can never have members once `form` is saved, and weren't before (or are the class itself).
   * Only the statements the check reads matter: if the form changes none of them (a name, a definition, a
   * status), the answer is the one from before, found without looking at the ontology again. */
  consistency(form, id, file) {
    const self = form.iri || this.ns + id;
    const stored = (file && this.V.files.get(file.path)?.triples) || [];
    const mine = this.applyForm(file ? file.triples : [], { ...form, iri: self });
    const before = new Map(this.neverMembers().map((p) => [p.cls, p.text]));
    const name = (v) => (v === self ? (form.labels[this.s.defaultLanguage] || id) : this.name(v));
    const say = (p) => ({ level: "error", field: "consistency", rule: "unsatisfiable-class", message: p.cls === self ? `This class ${p.text}` : `With this change, ${name(p.cls)} ${p.text}` });
    const shape = (triples) => triples.filter((t) => LOGICAL.has(t[1].v)).map(tripleKey).sort().join("\n");
    if (shape(mine) === shape(stored)) return before.has(self) ? [say({ cls: self, text: before.get(self) })] : [];
    const after = this.g.with(stored, mine);
    // A new class that only says what it is a kind of (and what it never overlaps with) constrains only
    // itself, since nothing is below it or refers to it yet: check it alone (a pattern adds many at once).
    const fresh = form.kind === "class" && !stored.length && !this.items.has(self)
      && !(form.defined || []).length && !(form.divisions || []).length && !this.g.pointingTo(iri(self)).length;
    if (fresh) {
      const k = classIndex(after);
      if (k.up(self).slice(1).some((p) => before.has(p))) return []; // a class above it already can't: said there
      const text = whyNever(after, k, self, name, this.s.meanings);
      return text ? [say({ cls: self, text: "can never have members: " + text })] : [];
    }
    const own = [...new Set([...this.classes().map((c) => c.iri), ...(form.kind === "class" ? [self] : [])])];
    return unsatisfiable(after, own, name, this.s.meanings).filter((p) => p.cls === self || before.get(p.cls) !== p.text).map(say);
  }

  // -- deleting -----------------------------------------------------------------------------------------

  /** The status of `item` in the official version (its texts), when others may already use it: anything but a draft. Else "". */
  officialStatus(item, officialTexts) {
    for (const text of officialTexts) {
      if (!text.includes(item.id)) continue;
      let triples;
      try { triples = parse(text).triples; } catch (e) { continue; }
      const status = triples.find(([s, p]) => s.v === item.iri && p.v === STATUS);
      if (status && this.V.statusByIri[status[2].v] !== "draft") return this.V.statusByIri[status[2].v] || "published";
    }
    return "";
  }

  /** Can `item` be deleted? As for terms: never in a release, and nothing else refers to it. */
  deletable(item, officialTexts) {
    const held = heldBy(this.V, [], item.iri);
    if (held === "release") return { ok: false, reason: `"${this.name(item.iri)}" is in a release, and others may already use it. Deprecate it instead.` };
    const status = held && this.officialStatus(item, officialTexts);
    if (status) return { ok: false, reason: `"${this.name(item.iri)}" is ${status} in the official ontology, and others may already use it. Set its status to deprecated (or withdrawn) instead.` };
    const users = new Set();
    for (const [s] of this.g.pointingTo(iri(item.iri))) {
      const owner = this.ownerOf(s);
      if (owner && owner !== item.iri) users.add(owner);
    }
    if (users.size) {
      const names = [...users].map((v) => this.name(v));
      return { ok: false, reason: `Other classes, properties or terms refer to "${this.name(item.iri)}": ${names.slice(0, 5).join(", ")}${names.length > 5 ? ", …" : ""}. Change those first.` };
    }
    return { ok: true, reason: "" };
  }

  /** The named resource a blank node belongs to (through rules and lists), or the IRI itself. */
  ownerOf(node) {
    const seen = new Set();
    while (node && node.t === "bnode" && !seen.has(node.v)) {
      seen.add(node.v);
      node = this.g.pointingTo(node)[0]?.[0];
    }
    return node && node.t === "iri" ? node.v : null;
  }

  deletion(item, file) {
    const mine = closureOf(file.triples, iri(item.iri));
    const rest = file.triples.filter((x) => !mine.includes(x));
    return [{ path: file.path, text: rest.length ? this.V.write(rest, file.prefixes) : null, sha: file.sha }];
  }
}

// -- classes that can never have members (as termloom/consistency.py) -----------------------------------

const MIN = ["minCardinality", "minQualifiedCardinality"].map(OWL);
const MAX = ["maxCardinality", "maxQualifiedCardinality"].map(OWL);
const EXACT = ["cardinality", "qualifiedCardinality"].map(OWL);

/** The classes that the full definition of class `v` makes it a kind of: "exactly a Train service that ..." makes it a
 * Train service, also when nothing says so apart (owl:equivalentClass with owl:intersectionOf). */
export function definedKinds(g, v) {
  const out = [];
  for (const x of g.objects(iri(v), OWL("equivalentClass"))) {
    if (x.t !== "bnode") continue;
    for (const head of g.objects(x, OWL("intersectionOf"))) for (const o of g.list(head)) if (isNamed(o) && o.v !== v) out.push(o.v);
  }
  return out;
}

/** The named class hierarchy and disjointness of a graph: up(c) (c and its broader classes, nearest first)
 * and neverOverlap(a, b), as consistency.Classes. Kept with the graph until it changes. What the ontologies used
 * read-only say (`g.outside`) counts too: a class can't be a kind of two of theirs that never overlap. */
export function classIndex(g) {
  return g.memo("classIndex", () => {
    const parents = new Map();
    const addParent = (a, b) => { if (!parents.has(a)) parents.set(a, new Set()); parents.get(a).add(b); };
    const graphs = g.outside ? [g, g.outside] : [g];
    const groups = [];
    for (const x of graphs) {
      for (const [s, , o] of x.withPredicate(RDFS("subClassOf"))) if (s.t === "iri" && o.t === "iri") addParent(s.v, o.v);
      for (const [s, , o] of x.withPredicate(OWL("equivalentClass"))) {
        if (s.t === "iri" && o.t === "iri") { addParent(s.v, o.v); addParent(o.v, s.v); }
        else if (s.t === "iri") for (const c of definedKinds(x, s.v)) addParent(s.v, c);
      }
      for (const [s, , o] of x.withPredicate(OWL("disjointUnionOf"))) {
        const parts = x.list(o);
        groups.push(parts);
        if (s.t === "iri") for (const part of parts) if (part.t === "iri") addParent(part.v, s.v); // each part is a kind of the whole
      }
      for (const c of x.subjects(RDF_TYPE, iri(OWL("AllDisjointClasses")))) for (const m of x.objects(c, OWL("members"))) groups.push(x.list(m));
    }
    const disjoint = new Map(); // class -> classes it never overlaps with (both ways)
    const never = (a, b) => {
      if (a === b) return;
      if (!disjoint.has(a)) disjoint.set(a, new Set());
      if (!disjoint.has(b)) disjoint.set(b, new Set());
      disjoint.get(a).add(b);
      disjoint.get(b).add(a);
    };
    for (const x of graphs) for (const [s, , o] of x.withPredicate(OWL("disjointWith"))) if (s.t === "iri" && o.t === "iri") never(s.v, o.v);
    for (const group of groups) {
      const named = group.filter(isNamed).map((x) => x.v);
      named.forEach((a, i) => named.slice(i + 1).forEach((b) => never(a, b)));
    }
    const ups = new Map();
    /** c and its broader classes, nearest first (the same array each time: don't change it). */
    const up = (c) => {
      let out = ups.get(c);
      if (out) return out;
      out = [c];
      const seen = new Set(out);
      for (let i = 0; i < out.length; i++) {
        for (const p of [...(parents.get(out[i]) || [])].sort(compareStrings)) {
          if (!seen.has(p)) { seen.add(p); out.push(p); }
        }
      }
      ups.set(c, out);
      return out;
    };
    const apart = (a, b) => disjoint.get(a)?.has(b) || false;
    const neverOverlap = (a, b) => {
      const bs = up(b);
      return up(a).some((x) => { const d = disjoint.get(x); return d && bs.some((y) => d.has(y)); });
    };
    return { up, neverOverlap, apart, parents, disjoint };
  });
}

/** "both A and B", "all of A, B and C": what is true of one thing. */
export const allOf = (names) => (names.length === 2 ? `both ${names[0]} and ${names[1]}` : `all of ${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/**
 * Several domains (or ranges) of one property, in words: {domain, range, fix}, or null when there is one. People fill
 * in two and mean "either", as schema.org's domainIncludes does; RDF means "both": whatever has the property is a
 * member of each. A class that another in the list is a kind of says nothing more, so it doesn't count.
 * `k`: classIndex(g).
 */
export function severalClasses(k, classes, name) {
  const list = [...new Set(classes)].filter(Boolean);
  const own = list.filter((c) => !list.some((x) => x !== c && k.up(x).includes(c) && (!k.up(c).includes(x) || x < c)));
  if (own.length < 2) return null;
  const words = allOf(own.map(name));
  const never = own.some((a, i) => own.slice(i + 1).some((b) => k.neverOverlap(a, b)));
  const shared = k.up(own[0]).find((c) => c !== OWL("Thing") && own.slice(1).every((x) => k.up(x).includes(c)));
  return {
    domain: never ? `Nothing can have this property: it would be ${words}, which never overlap.` : `Everything that has this property then counts as ${words}.`,
    range: never ? `This property can link to nothing: it would be ${words}, which never overlap.` : `Everything this property links to then counts as ${words}.`,
    fix: `If you mean either of them, choose ${shared ? `one class that covers them, such as ${name(shared)}` : "or make one class that covers them"}.`,
  };
}

/**
 * Whether property `p` can never be used because of what a broader property says: its domain (or range) and that of the broader one
 * never overlap. In words, or "". A broader property of an ontology used read-only (`g.outside`) counts too, and so does what the
 * inverse of a broader one says: its domain is the range of the other. `meaning`: what the most general classes mean, as in whyNever.
 */
export function broaderClash(g, p, name, meaning = {}) {
  const graphs = g.outside ? [g, g.outside] : [g], k = classIndex(g);
  const all = (v, q) => graphs.flatMap((x) => x.objects(iri(v), q)).filter(isNamed).map((o) => o.v);
  const from = (v, q) => graphs.flatMap((x) => x.subjects(q, iri(v))).filter(isNamed).map((s) => s.v);
  const said = (v) => name(v) + (meaning[v] ? ` (${meaning[v]})` : "");
  const sides = [["domain", "links from"], ["range", "links to"]];
  const mine = sides.map(([side]) => all(p, RDFS(side)));
  if (!mine.some((list) => list.length)) return "";
  const seen = new Set([p]), todo = [p];
  while (todo.length) {
    const at = todo.shift();
    const inverses = [...all(at, OWL("inverseOf")), ...from(at, OWL("inverseOf"))];
    for (const [i, [side, words]] of sides.entries()) {
      const other = sides[1 - i][0];
      const theirs = at === p ? [] : [...all(at, RDFS(side)), ...inverses.flatMap((v) => all(v, RDFS(other)))];
      for (const a of mine[i]) {
        for (const b of theirs) {
          if (!k.neverOverlap(a, b)) continue;
          const top = k.up(a).find((x) => k.up(b).some((y) => k.apart(x, y))), end = k.up(b).find((y) => k.apart(top, y));
          const every = (c, v) => (c === v ? "" : `every ${name(c)} is a kind of ${said(v)}`);
          const because = [every(a, top), every(b, end)].filter(Boolean).join(", ");
          return `${words} ${an(name(a))}, but it is a kind of "${name(at)}", which only ${words} ${an(name(b))}. Nothing can be both${because ? `: ${because}` : ""}.`;
        }
      }
    }
    for (const up of [...all(at, RDFS("subPropertyOf")), ...(at === p ? [] : [...all(at, OWL("equivalentProperty")), ...from(at, OWL("equivalentProperty"))])]) {
      if (!seen.has(up)) { seen.add(up); todo.push(up); }
    }
  }
  return "";
}

/** Why literal `o` isn't a value of datatype `rng` ("" if it is), as value_problem in ontology.py. */
export function valueProblem(o, rng, names = {}) {
  const word = (dt) => names[dt] || dt.split("#").pop();
  const dt = o.dt || (o.lang ? NS.rdf + "langString" : XSD("string"));
  if (dt === rng || (COMPATIBLE[dt] || []).includes(rng)) return fits(o.v, dt) ? "" : `is "${o.v}", which isn't a ${word(dt)}`;
  if ([XSD("string"), NS.rdf + "langString"].includes(dt) && ![XSD("string"), NS.rdf + "langString"].includes(rng)) return `is the text "${o.v}", but should be a ${word(rng)}`;
  return `is a ${word(dt)}, but should be a ${word(rng)}`;
}

// -- why a class can never have members ------------------------------------------------------------------

/** Each class's own rules (restrictions it is a subclass of, also as a part of its full definition), as {owner, prop, kind, n, filler}. */
export function ownRules(g, owner) {
  const out = [];
  const defined = g.objects(iri(owner), OWL("equivalentClass")).filter((x) => x.t === "bnode")
    .flatMap((x) => [x, ...g.objects(x, OWL("intersectionOf")).flatMap((head) => g.list(head))]);
  for (const r of [...g.objects(iri(owner), RDFS("subClassOf")), ...defined]) {
    if (r.t !== "bnode") continue;
    const prop = g.value(r, OWL("onProperty"));
    if (!isNamed(prop)) continue;
    const on = g.value(r, OWL("onClass"));
    const filler = isNamed(on) ? on.v : null;
    let x;
    if (isNamed((x = g.value(r, OWL("someValuesFrom"))))) out.push({ owner, prop: prop.v, kind: "some", n: 1, filler: x.v });
    if (isNamed((x = g.value(r, OWL("allValuesFrom"))))) out.push({ owner, prop: prop.v, kind: "only", n: 0, filler: x.v });
    for (const [preds, kinds] of [[MIN, ["min"]], [MAX, ["max"]], [EXACT, ["min", "max"]]]) {
      for (const q of preds) {
        const n = int(g.value(r, q));
        if (n !== null) for (const kind of kinds) out.push({ owner, prop: prop.v, kind, n, filler });
      }
    }
  }
  return out;
}

const ELSEWHERE = "see that class's problem.";

/** Why class `c` can never have members, in words, or "" (as consistency._why). */
function whyNever(g, k, c, name, meaning = {}) {
  const { up, neverOverlap, apart } = k;
  const ups = up(c);
  const said = (v) => name(v) + (meaning[v] ? ` (${meaning[v]})` : "");
  /** Which of its own broader classes brings a class further up along: Lorry, for Vehicle. */
  const own = [...(k.parents.get(c) || [])].sort(compareStrings);
  const via = (v) => (own.includes(v) ? v : own.find((p) => up(p).includes(v)) || v);
  const both = (a, b) => {
    const x = via(a), y = via(b);
    if (x === y || (x === a && y === b)) return `it is a kind of ${said(a)} and of ${said(b)}, which never overlap.`;
    const every = (p, v) => `every ${name(p)} is a kind of ${said(v)}`;
    return `it is a kind of ${name(x)} and of ${name(y)}, and nothing can be both: `
      + (x === a ? `${every(y, b)}, which never overlaps with ${said(a)}.` : y === b ? `${every(x, a)}, which never overlaps with ${said(b)}.` : `${every(x, a)}, ${every(y, b)}, and those never overlap.`);
  };
  for (let i = 0; i < ups.length; i++) {
    for (let j = i + 1; j < ups.length; j++) {
      const b = ups[j];
      if (apart(ups[i], b)) {
        return ups[i] === c ? `it is a kind of ${said(b)}, and also declared never to overlap with it.`
          : both(ups[i], b);
      }
    }
  }
  const { oneValue, ranges, rules: rulesOf } = g.memo("classRules", () => {
    const ranges = new Map();
    for (const [s, , o] of g.withPredicate(RDFS("range"))) if (s.t === "iri" && o.t === "iri") ranges.set(s.v, o.v);
    const cache = new Map();
    return {
      oneValue: new Set(g.subjects(RDF_TYPE, iri(FUNCTIONAL)).filter(isNamed).map((x) => x.v)),
      ranges,
      rules: (owner) => cache.get(owner) || cache.set(owner, ownRules(g, owner)).get(owner),
    };
  });
  const rules = ups.flatMap(rulesOf);
  if (!rules.length) return "";
  const from = (r) => (r.owner === c ? "" : ` (from ${name(r.owner)})`);
  for (const prop of [...new Set(rules.map((r) => r.prop))].sort(compareStrings)) {
    const mine = rules.filter((r) => r.prop === prop);
    const p = name(prop);
    const lowers = mine.filter((r) => r.kind === "min" || r.kind === "some");
    // What it must have can't exist itself: that class has the problem, and comparing it with others says nothing ("Lot and Lot never overlap").
    const broken = lowers.find((r) => r.filler && r.n > 0 && neverOverlap(r.filler, r.filler));
    if (broken) return `it must have at least one ${name(broken.filler)} as ${p}${from(broken)}, and ${name(broken.filler)} can never have members; ${ELSEWHERE}`;
    for (const lo of lowers) {
      const of = lo.filler ? ` ${name(lo.filler)}` : "";
      if (oneValue.has(prop) && lo.n > 1) return `${p} must have at least ${lo.n}${of}${from(lo)}, but ${p} has only one value.`;
      for (const hi of mine) {
        if (hi.kind === "max" && (hi.filler === null || hi.filler === lo.filler) && lo.n > hi.n) {
          return `${p} must have at least ${lo.n}${of}${from(lo)}, and at most ${hi.n}${from(hi)}.`;
        }
      }
    }
    for (const only of mine.filter((r) => r.kind === "only")) {
      for (const lo of lowers) {
        if (lo.filler && lo.n > 0 && neverOverlap(only.filler, lo.filler)) {
          return `every ${p} must be ${an(name(only.filler))}${from(only)}, but it must have at least one ${name(lo.filler)}${from(lo)}, and those never overlap.`;
        }
      }
    }
    const rng = ranges.get(prop);
    if (rng) {
      for (const lo of lowers) {
        if (lo.filler && lo.n > 0 && neverOverlap(rng, lo.filler)) {
          return `it must have at least one ${name(lo.filler)} as ${p}${from(lo)}, but the values of ${p} are always ${an(name(rng))}, and those never overlap.`;
        }
      }
    }
  }
  return "";
}

/** Classes among `classes` that can never have members: [{cls, text}], sorted, without those that only
 * inherit the problem of a broader class (as consistency.find). */
export function unsatisfiable(g, classes, name, meaning) {
  const k = classIndex(g);
  const found = new Map();
  for (const c of classes) {
    const text = whyNever(g, k, c, name, meaning);
    if (text) found.set(c, text);
  }
  // A broader class whose problem is only that it needs an impossible one doesn't hide the problem of that one below it.
  const points = (c) => found.get(c).endsWith(ELSEWHERE);
  return [...found.keys()].sort(compareStrings).filter((c) => !k.up(c).slice(1).some((p) => found.has(p) && (points(c) || !points(p))))
    .map((c) => ({ cls: c, text: "can never have members: " + found.get(c) }));
}

/** The hits in ontologies of others that are worth showing. They are large, so a guess is mostly wrong there: typos and
 * definitions count only when no name fits, and a typo is hardly ever in the first letter ("delay" isn't "relay"). */
function likely(query, hits, nameOf) {
  if (hits.some((x) => x.tier < 4)) return hits.filter((x) => x.tier <= 4);
  const first = wordsOf(normalize(query)).map((w) => w[0]);
  return hits.filter((x) => x.tier !== 5 || first.every((c) => wordsOf(normalize(x.via || nameOf(x.key))).some((w) => w[0] === c)));
}
