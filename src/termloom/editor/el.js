// An OWL EL reasoner, in the engine: what follows from the ontology, with the steps of why. It runs wherever
// the engine runs (termloom check, CI, the website build, the editor while you type), without Java.
//
// It saturates the classes with the completion rules of EL++ (Baader, Brandt and Lutz 2005; as ELK does):
// kinds of, "and", "some", fixed values (hasValue, as a class of one individual), what properties are used
// for and their values (domain and range), sub-properties, property chains and transitive properties, never
// overlap, the types and links of individuals, and "or" where it leads to a class (a full definition: whatever
// is one of the parts). Everything else ("only", another "or", "not", at most) is left out, so what it finds is sound but not everything a full OWL reasoner (termloom check --only reasoner: HermiT) finds.
//
// Each derived fact remembers the rule and the statements it came from, so why(x, y) gives the statements
// that make it so, in order, as sentences: the first derivation found, which is usually the shortest.
import { classIndex } from "./ontology.js";
import { valueIndex } from "./values.js";
import { NS, compareStrings } from "./turtle.js";
import { an } from "./fields.js";

const OWL = (n) => NS.owl + n;
const RDFS = (n) => NS.rdfs + n;
const RDF_TYPE = NS.rdf + "type";
const TOP = 0, BOT = 1;
const named = (t) => t && t.t === "iri";
const node = (v) => ({ t: "iri", v });
const SKIP_TYPES = new Set([OWL("NamedIndividual"), OWL("Class"), RDFS("Class"), OWL("Restriction"), OWL("ObjectProperty"),
  OWL("DatatypeProperty"), OWL("AnnotationProperty"), OWL("Ontology"), OWL("AllDisjointClasses"), NS.skos + "Concept",
  NS.skos + "ConceptScheme", OWL("TransitiveProperty"), OWL("FunctionalProperty"), OWL("InverseFunctionalProperty"),
  OWL("SymmetricProperty"), OWL("AsymmetricProperty"), OWL("ReflexiveProperty"), OWL("IrreflexiveProperty")]);

export class Reasoner {
  /** g: the graph (store.js). name(iri): a name for the sentences. */
  constructor(g, { name = (v) => v.split(/[/#]/).pop() } = {}) {
    this.g = g;
    this.name = name;
    this.ids = new Map([[OWL("Thing"), TOP], [OWL("Nothing"), BOT]]);
    this.iris = [OWL("Thing"), OWL("Nothing")]; // id -> iri ("" for the classes made for expressions)
    this.keys = new Map(); // an expression's key -> its id
    this.told = []; // id -> [[C, ax]]: id is a kind of C
    this.conj = []; // id -> [[B2, C, ax]]: id and B2 together are a kind of C
    this.exists = []; // id -> [[role, Y, ax]]: every id has role some Y
    this.back = new Map(); // role -> Map(id -> [[C, ax]]): what has role some id is a C
    this.supers = new Map(); // role -> Set of roles it is a kind of (itself too)
    this.chains = []; // [r, s, t, ax]: r then s gives t
    this.ranges = new Map(); // role -> [[class ids], ax]
    this.individuals = new Map(); // iri -> id of the class of just it
    this.S = []; // id -> Set of ids: what it is a kind of (once saturated)
    this.why_ = new Map(); // "x y" -> reason
    this.out = []; // id -> [[role, Y]]
    this.in = []; // id -> [[role, X]]
    this.edgeWhy = new Map(); // "x role y" -> reason
    this.queue = [];
    this.read();
  }

  // -- reading the ontology ---------------------------------------------------------------------------

  id(iri) {
    let i = this.ids.get(iri);
    if (i === undefined) { i = this.iris.length; this.ids.set(iri, i); this.iris.push(iri); }
    return i;
  }
  fresh(key) {
    let i = this.keys.get(key);
    if (i === undefined) { i = this.iris.length; this.keys.set(key, i); this.iris.push(""); }
    return i;
  }
  addTold(a, c, ax) { (this.told[a] ||= []).push([c, ax]); }
  addConj(a, b, c, ax) { (this.conj[a] ||= []).push([b, c, ax]); if (a !== b) (this.conj[b] ||= []).push([a, c, ax]); }
  addExists(a, r, y, ax) { (this.exists[a] ||= []).push([r, y, ax]); }
  addBack(r, y, c, ax) {
    let m = this.back.get(r);
    if (!m) this.back.set(r, (m = new Map()));
    (m.get(y) || m.set(y, []).get(y)).push([c, ax]);
  }
  nominal(a) {
    let i = this.individuals.get(a);
    if (i === undefined) { i = this.fresh("{" + a + "}"); this.individuals.set(a, i); }
    return i;
  }

  /** Words for a class expression. */
  words(x) {
    const g = this.g, nm = this.name;
    if (named(x)) return x.v === OWL("Thing") ? "anything" : nm(x.v);
    const p = g.value(x, OWL("onProperty"));
    const pn = named(p) ? nm(p.v) : "something";
    let f;
    if ((f = g.value(x, OWL("someValuesFrom")))) return named(f) && f.v === OWL("Thing") ? `${pn} something` : `${pn} some ${this.words(f)}`;
    if ((f = g.value(x, OWL("hasValue")))) return `${pn} ${named(f) ? nm(f.v) : `"${f.v}"`}`;
    if ((f = g.value(x, OWL("allValuesFrom")))) return `${pn} only ${this.words(f)}`;
    for (const [q, w] of [["minQualifiedCardinality", "at least"], ["minCardinality", "at least"], ["qualifiedCardinality", "exactly"],
      ["cardinality", "exactly"], ["maxQualifiedCardinality", "at most"], ["maxCardinality", "at most"]]) {
      const n = g.value(x, OWL(q));
      if (n) { const on = g.value(x, OWL("onClass")); return `${pn} ${w} ${n.v}${on ? ` ${this.words(on)}` : ""}`; }
    }
    if ((f = g.value(x, OWL("intersectionOf")))) return g.list(f).map((y) => this.words(y)).join(" and ");
    if ((f = g.value(x, OWL("unionOf")))) return g.list(f).map((y) => this.words(y)).join(" or ");
    if ((f = g.value(x, OWL("complementOf")))) return `not ${this.words(f)}`;
    if ((f = g.value(x, OWL("oneOf")))) return "one of " + g.list(f).map((y) => this.words(y)).join(", ");
    return "something";
  }

  /** The role of a restriction, or null for one this reasoner leaves out (an inverse). */
  role(x) {
    const p = this.g.value(x, OWL("onProperty"));
    return named(p) ? p.v : null;
  }

  /** The filler of a "some": a class made for (role, filler) that is also every range of the role, so the
   * values get the range's classes. */
  filler(r, y) {
    const rs = [...(this.supers.get(r) || [r])].filter((s) => this.ranges.has(s));
    if (!rs.length) return y;
    const f = this.fresh(`range ${r} ${y}`);
    if (!this.told[f]) {
      this.addTold(f, y, null);
      for (const s of rs) for (const [cs, ax] of this.ranges.get(s)) for (const c of cs) this.addTold(f, c, ax);
    }
    return f;
  }

  /** Ids that every member of expression x is (a weaker form of x: on the right of "is a kind of"). */
  sup(x) {
    const g = this.g;
    if (named(x)) return [this.id(x.v)];
    if (!x || x.t !== "bnode") return [];
    let f;
    if ((f = g.value(x, OWL("intersectionOf")))) return g.list(f).flatMap((y) => this.sup(y));
    if ((f = g.value(x, OWL("oneOf")))) { const items = g.list(f); return items.length === 1 && named(items[0]) ? [this.nominal(items[0].v)] : []; }
    const r = this.role(x);
    if (!r) return [];
    let y = null;
    if ((f = g.value(x, OWL("someValuesFrom")))) y = this.supOne(f);
    else if ((f = g.value(x, OWL("hasValue")))) y = named(f) ? this.nominal(f.v) : TOP;
    else {
      for (const q of ["minQualifiedCardinality", "minCardinality", "qualifiedCardinality", "cardinality"]) {
        const n = g.value(x, OWL(q));
        if (n && Number(n.v) >= 1) { const on = g.value(x, OWL("onClass")); y = on ? this.supOne(on) : TOP; break; }
      }
    }
    if (y === null) return [];
    const e = this.fresh(`some ${r} ${y}`);
    if (!this.exists[e]) this.addExists(e, r, this.filler(r, y), null);
    return [e];
  }
  /** One id for the right-hand side x (an "and" of its parts when there are several). */
  supOne(x) {
    const ids = this.sup(x);
    if (ids.length === 1) return ids[0];
    if (!ids.length) return TOP;
    const c = this.fresh("and " + ids.join(" "));
    if (!this.told[c]) for (const i of ids) this.addTold(c, i, null);
    return c;
  }

  /** An id that x is a kind of, made so that only x leads to it (on the left of "is a kind of"), or null
   * for an expression this reasoner leaves out. */
  sub(x) {
    const g = this.g;
    if (named(x)) return this.id(x.v);
    if (!x || x.t !== "bnode") return null;
    let f;
    if ((f = g.value(x, OWL("intersectionOf")))) {
      const parts = g.list(f).map((y) => this.sub(y));
      if (!parts.length || parts.includes(null)) return null;
      let acc = parts[0];
      for (const p of parts.slice(1)) {
        const c = this.fresh(`meet ${acc} ${p}`);
        if (!this.keys.has(`meet-done ${acc} ${p}`)) { this.keys.set(`meet-done ${acc} ${p}`, -1); this.addConj(acc, p, c, null); }
        acc = c;
      }
      return acc;
    }
    if ((f = g.value(x, OWL("unionOf")))) { // each part leads to it; a part that is left out only makes it find less
      const parts = g.list(f).map((y) => this.sub(y)).filter((p) => p !== null);
      if (!parts.length) return null;
      const c = this.fresh(`any ${parts.join(" ")}`);
      if (!this.keys.has(`any-done ${c}`)) { this.keys.set(`any-done ${c}`, -1); for (const p of parts) this.addTold(p, c, null); }
      return c;
    }
    if ((f = g.value(x, OWL("oneOf")))) { const items = g.list(f); return items.length === 1 && named(items[0]) ? this.nominal(items[0].v) : null; }
    const r = this.role(x);
    if (!r) return null;
    let y = null;
    if ((f = g.value(x, OWL("someValuesFrom")))) y = this.sub(f);
    else if ((f = g.value(x, OWL("hasValue")))) y = named(f) ? this.nominal(f.v) : TOP;
    else {
      const n = g.value(x, OWL("minQualifiedCardinality")) || g.value(x, OWL("minCardinality"));
      if (n && Number(n.v) === 1) { const on = g.value(x, OWL("onClass")); y = on ? this.sub(on) : TOP; }
    }
    if (y === null) return null;
    const c = this.fresh(`some-in ${r} ${y}`);
    if (!this.keys.has(`some-in-done ${r} ${y}`)) { this.keys.set(`some-in-done ${r} ${y}`, -1); this.addBack(r, y, c, null); }
    return c;
  }

  subClass(s, o) {
    const nm = this.name;
    const a = named(o) ? this.ax(() => `${this.words(s)} is a kind of ${nm(o.v)}.`, s.v) : this.ax(() => `Every ${this.words(s)}: ${this.words(o)}.`, named(s) ? s.v : "");
    this.kindOf(this.sub(s), this.sup(o), a);
  }
  /** Read the "is a kind of" statements of the named class with id b, once. */
  load(b) {
    if (this.loaded.has(b)) return;
    this.loaded.add(b);
    const v = this.iris[b];
    if (!v) return;
    const s = node(v);
    for (const o of this.g.objects(s, RDFS("subClassOf"))) this.subClass(s, o);
  }

  /** a is a kind of each of ids, because of ax. */
  kindOf(a, ids, ax) { if (a !== null) for (const c of ids) if (c !== a) this.addTold(a, c, ax); }

  read() {
    const g = this.g, nm = this.name;
    // A statement, for why: its sentence is written only when a why needs it.
    const ax = (text, focus) => ({ focus, get text() { return this.t || (this.t = text()); } });
    // Properties first: sub-properties, chains, ranges (the fillers of "some" need them).
    const sub = new Map();
    const addSub = (r, s) => (sub.get(r) || sub.set(r, new Set()).get(r)).add(s);
    const subAx = new Map();
    for (const [s, , o] of g.withPredicate(RDFS("subPropertyOf"))) if (named(s) && named(o)) { addSub(s.v, o.v); subAx.set(`${s.v} ${o.v}`, ax(() => `"${nm(s.v)}" is a kind of "${nm(o.v)}".`, s.v)); }
    for (const [s, , o] of g.withPredicate(OWL("equivalentProperty"))) if (named(s) && named(o)) { addSub(s.v, o.v); addSub(o.v, s.v); }
    const roles = new Set([...sub.keys(), ...[...sub.values()].flatMap((x) => [...x])]);
    for (const [s, , o] of g.withPredicate(OWL("propertyChainAxiom"))) {
      const parts = g.list(o).filter(named).map((x) => x.v);
      if (parts.length < 2 || !named(s)) continue;
      const a = ax(() => `"${parts.map(nm).join('" then "')}" gives "${nm(s.v)}".`, s.v);
      let r = parts[0];
      for (let i = 1; i < parts.length; i++) {
        const t = i === parts.length - 1 ? s.v : `${s.v}#chain${i}`;
        this.chains.push([r, parts[i], t, a]);
        roles.add(r); roles.add(parts[i]); roles.add(t);
        r = t;
      }
    }
    for (const s of g.subjects(RDF_TYPE, node(OWL("TransitiveProperty")))) if (named(s)) { this.chains.push([s.v, s.v, s.v, ax(() => `"${nm(s.v)}" is transitive: what something ${nm(s.v)}, ${nm(s.v)} it too.`, s.v)]); roles.add(s.v); }
    const closure = (r) => {
      const seen = new Set([r]), stack = [r];
      while (stack.length) for (const s of sub.get(stack.pop()) || []) if (!seen.has(s)) { seen.add(s); stack.push(s); }
      return seen;
    };
    this.closure = closure;
    this.subAx = subAx;
    for (const [s, , o] of g.withPredicate(RDFS("range"))) {
      if (!named(s)) continue;
      const ids = named(o) && !o.v.startsWith(NS.xsd) && o.v !== NS.rdfs + "Literal" ? this.sup(o) : [];
      if (ids.length) (this.ranges.get(s.v) || this.ranges.set(s.v, []).get(s.v)).push([ids, ax(() => `The values of "${nm(s.v)}" are always ${named(o) ? an(nm(o.v)) : this.words(o)}.`, s.v)]);
    }
    this.supersOf = (r) => this.supers.get(r) || this.supers.set(r, closure(r)).get(r);
    for (const r of [...roles, ...this.ranges.keys()]) this.supersOf(r);
    // Classes. A named class's own "is a kind of" statements are read when the class is first reached
    // (load): most of the ontology, and only what a question needs; the others now.
    this.ax = ax;
    this.loaded = new Set();
    for (const [s, , o] of g.withPredicate(RDFS("subClassOf"))) if (!named(s)) this.subClass(s, o);
    for (const [s, , o] of g.withPredicate(OWL("equivalentClass"))) {
      const a = ax(() => `${this.words(s)} is exactly ${named(o) ? nm(o.v) : this.words(o)}.`, named(s) ? s.v : "");
      this.kindOf(this.sub(s), this.sup(o), a);
      this.kindOf(this.sub(o), this.sup(s), a);
    }
    const apart = (x, y, a) => { const i = this.sub(x), j = this.sub(y); if (i !== null && j !== null && i !== j) this.addConj(i, j, BOT, a); };
    for (const [s, , o] of g.withPredicate(OWL("disjointWith"))) apart(s, o, ax(() => `${this.words(s)} and ${this.words(o)} never overlap.`, named(s) ? s.v : ""));
    for (const x of g.subjects(RDF_TYPE, node(OWL("AllDisjointClasses")))) {
      for (const m of g.objects(x, OWL("members"))) {
        const items = g.list(m);
        const a = ax(() => `${items.map((y) => this.words(y)).join(", ")} never overlap.`, named(items[0]) ? items[0].v : "");
        items.forEach((y, i) => items.slice(i + 1).forEach((z) => apart(y, z, a)));
      }
    }
    for (const [s, , o] of g.withPredicate(OWL("disjointUnionOf"))) {
      const items = g.list(o);
      const a = ax(() => `${this.words(s)} is divided into ${items.map((y) => this.words(y)).join(", ")}, which never overlap.`, named(s) ? s.v : "");
      for (const y of items) this.kindOf(this.sub(y), this.sup(s), a);
      items.forEach((y, i) => items.slice(i + 1).forEach((z) => apart(y, z, a)));
    }
    for (const [s, , o] of g.withPredicate(RDFS("domain"))) {
      if (!named(s)) continue;
      const a = ax(() => `Anything with "${nm(s.v)}" is ${named(o) ? an(nm(o.v)) : this.words(o)}.`, s.v);
      const c = this.fresh(`some-in ${s.v} ${TOP}`);
      if (!this.keys.has(`some-in-done ${s.v} ${TOP}`)) { this.keys.set(`some-in-done ${s.v} ${TOP}`, -1); this.addBack(s.v, TOP, c, null); }
      this.kindOf(c, this.sup(o), a);
    }
    // Individuals: each the class of just it.
    const isIndividual = (v) => g.objects(node(v), RDF_TYPE).some((o) => named(o) && o.v === OWL("NamedIndividual"));
    for (const s of g.subjects(RDF_TYPE, node(OWL("NamedIndividual")))) if (named(s)) this.nominal(s.v);
    for (const [s, , o] of g.withPredicate(RDF_TYPE)) {
      if (!named(s) || SKIP_TYPES.has(o.v) || !named(o) && o.t !== "bnode") continue;
      if (named(o) && !this.ids.has(o.v) && !g.objects(o, RDF_TYPE).some((t) => named(t) && (t.v === OWL("Class") || t.v === RDFS("Class"))) && !g.objects(o, RDFS("subClassOf")).length) continue;
      this.kindOf(this.nominal(s.v), this.sup(o), ax(() => `${nm(s.v)} is ${named(o) ? an(nm(o.v)) : this.words(o)}.`, s.v));
    }
    // The terms that are values of a class because of where they are (values.js).
    for (const [v, classes] of valueIndex(g).types) {
      for (const { cls, top } of classes) if (top) this.kindOf(this.nominal(v), this.sup(node(cls)), ax(() => `${nm(v)} is ${an(nm(cls))}: it is under the term ${nm(top)}.`, v));
    }
    const kinds = new Map();
    for (const t of ["ObjectProperty", "DatatypeProperty"]) for (const s of g.subjects(RDF_TYPE, node(OWL(t)))) if (named(s)) kinds.set(s.v, t);
    for (const [a] of this.individuals) {
      for (const [, p, o] of g.about(node(a))) {
        const kind = kinds.get(p.v);
        if (!kind) continue;
        const words = o.t === "lit" ? `"${o.v}"` : nm(o.v);
        const axiom = ax(() => `${nm(a)} ${nm(p.v)} ${words}.`, a);
        if (kind === "ObjectProperty" && named(o) && (isIndividual(o.v) || this.individuals.has(o.v))) {
          const b = this.nominal(o.v);
          this.addExists(this.nominal(a), p.v, b, axiom);
          for (const s of this.supersOf(p.v)) for (const [cs, rax] of this.ranges.get(s) || []) this.kindOf(b, cs, rax);
        } else {
          const e = this.fresh(`some ${p.v} ${TOP}`);
          if (!this.exists[e]) this.addExists(e, p.v, TOP, null);
          this.addTold(this.nominal(a), e, axiom);
        }
      }
    }
  }

  // -- saturating -------------------------------------------------------------------------------------

  init(x) {
    if (this.S[x]) return;
    this.S[x] = new Set();
    this.add(x, x, null);
    this.add(x, TOP, null);
  }
  add(x, b, reason) {
    const s = this.S[x];
    if (s.has(b)) return;
    s.add(b);
    if (reason) this.why_.set(x + " " + b, reason);
    this.queue.push(x, b);
  }
  link(x, r, y, reason) {
    const key = `${x} ${r} ${y}`;
    if (this.edgeWhy.has(key)) return;
    this.edgeWhy.set(key, reason);
    this.init(y);
    (this.out[x] ||= []).push([r, y]);
    (this.in[y] ||= []).push([r, x]);
    for (const s of this.supersOf(r)) {
      const m = this.back.get(s);
      if (m) for (const b of this.S[y]) for (const [c, ax] of m.get(b) || []) this.add(x, c, { ax, from: [[y, b]], edge: key, role: [r, s] });
    }
    if (this.S[y].has(BOT)) this.add(x, BOT, { from: [[y, BOT]], edge: key });
    for (const [a, b, t, ax] of this.chains) {
      if (this.supersOf(r).has(a)) for (const [s2, w] of [...(this.out[y] || [])]) if (this.supersOf(s2).has(b)) this.link(x, t, w, { ax, edges: [key, `${y} ${s2} ${w}`] });
      if (this.supersOf(r).has(b)) for (const [s2, z] of [...(this.in[x] || [])]) if (this.supersOf(s2).has(a)) this.link(z, t, y, { ax, edges: [`${z} ${s2} ${x}`, key] });
    }
  }
  run() {
    const q = this.queue;
    let i = 0;
    while (i < q.length) { // first in, first out: the shortest derivations are found first
      const x = q[i++], b = q[i++];
      this.load(b);
      if (i > 1 << 16 && i * 2 > q.length) { q.splice(0, i); i = 0; }
      for (const [c, ax] of this.told[b] || []) this.add(x, c, { ax, from: [[x, b]] });
      for (const [b2, c, ax] of this.conj[b] || []) if (this.S[x].has(b2)) this.add(x, c, { ax, from: [[x, b], [x, b2]] });
      for (const [r, y, ax] of this.exists[b] || []) this.link(x, r, y, { ax, from: [[x, b]] });
      for (const [r, z] of this.in[x] || []) {
        const key = `${z} ${r} ${x}`;
        for (const s of this.supersOf(r)) {
          const m = this.back.get(s);
          if (m) for (const [c, ax] of m.get(b) || []) this.add(z, c, { ax, from: [[x, b]], edge: key, role: [r, s] });
        }
        if (b === BOT) this.add(z, BOT, { from: [[x, BOT]], edge: key });
      }
    }
    q.length = 0;
  }
  /** Saturate iri (a class) or an individual: what it is a kind of, as ids. */
  of(iri) {
    const x = this.individuals.has(iri) ? this.individuals.get(iri) : this.id(iri);
    this.init(x);
    this.run();
    return x;
  }

  // -- answers ----------------------------------------------------------------------------------------

  /** The named classes iri is a kind of (for an individual: a member of), inferred too, without itself. */
  superclasses(iri) {
    const x = this.of(iri);
    if (x === null) return new Set();
    return new Set([...this.S[x]].map((i) => this.iris[i]).filter((v) => v && v !== iri && v !== OWL("Thing")));
  }
  /** Can iri never have members (or, for an individual, is it contradictory)? */
  never(iri) {
    const x = this.of(iri);
    return x !== null && this.S[x].has(BOT);
  }
  /** Is iri a kind (or member) of the class c? */
  isA(iri, c) {
    const x = this.of(iri), y = this.ids.get(c);
    return x !== null && y !== undefined && this.S[x].has(y);
  }

  /** Why iri is a kind of c (c: an iri, or owl:Nothing for why it can never have members): the statements
   * that together make it so, in order, as [{text, focus}]. */
  why(iri, c) {
    const x = this.of(iri);
    const y = c === OWL("Nothing") ? BOT : this.ids.get(c);
    if (x === null || y === undefined || !this.S[x].has(y)) return [];
    const steps = [], seen = new Set(), done = new Set();
    const addAx = (ax) => { if (ax && !seen.has(ax)) { seen.add(ax); steps.push({ text: ax.text, focus: ax.focus }); } };
    const fact = (a, b) => {
      const k = a + " " + b;
      if (done.has(k)) return;
      done.add(k);
      const r = this.why_.get(k);
      if (r) reason(r);
    };
    const edge = (key) => {
      if (done.has(key)) return;
      done.add(key);
      const r = this.edgeWhy.get(key);
      if (r) reason(r);
    };
    const reason = (r) => {
      if (r.edge) edge(r.edge); // the subject's own link first: it reads from the subject outwards
      for (const e of r.edges || []) edge(e);
      for (const [a, b] of r.from || []) fact(a, b);
      if (r.role && r.role[0] !== r.role[1]) for (const ax of this.roleSteps(r.role[0], r.role[1])) addAx(ax);
      addAx(r.ax);
    };
    fact(x, y);
    return steps;
  }

  /** The statements that make role r a kind of role s. */
  roleSteps(r, s) {
    const back = new Map([[r, null]]), queue = [r];
    const sub = (a) => [...(this.closure(a))].filter((b) => b !== a && this.subAx.has(`${a} ${b}`));
    while (queue.length) {
      const a = queue.shift();
      for (const b of sub(a).sort(compareStrings)) {
        if (back.has(b)) continue;
        back.set(b, a);
        if (b === s) {
          const out = [];
          for (let c = b; back.get(c) !== null; c = back.get(c)) out.unshift(this.subAx.get(`${back.get(c)} ${c}`));
          return out;
        }
        queue.push(b);
      }
    }
    return [];
  }

  /** Every named class that can never have members, sorted. */
  unsatisfiable(classes) {
    return classes.filter((c) => this.never(c)).sort(compareStrings);
  }
}

/** The classes that class `key` is a kind of although nothing says so directly: it follows from the rules. Only the nearest,
 * each with the steps of why: [{key, why: [text]}]. known(iri): whether it is a class to name. */
export function followed(g, key, { name, known }) {
  const r = g.memo("reasoner", () => new Reasoner(g, { name }));
  if (r.never(key)) return []; // it would be a kind of everything; validate says so
  const k = classIndex(g);
  const said = new Set(k.up(key));
  const found = [...r.superclasses(key)].filter((v) => !said.has(v) && known(v)).sort(compareStrings);
  const covered = (v) => found.some((x) => x !== v && r.isA(x, v) && (!r.isA(v, x) || x < v));
  return found.filter((v) => !covered(v)).map((v) => ({ key: v, why: r.why(key, v).map((s) => s.text) }));
}
