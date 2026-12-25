// The editor's triple store, the core of the engine. Triples are indexed by subject and by predicate and
// object, and the indexes are patched file by file when a file changes: never rebuilt, so the work of a
// save is proportional to the file, not to the ontology. An overlay (`g.with(removed, added)`) is the
// store as it would be after an edit, without copying it: how the checks see an unsaved form.

import { NS, termKey } from "./turtle.js";

const RDF_FIRST = NS.rdf + "first";
const RDF_REST = NS.rdf + "rest";
const RDF_NIL = NS.rdf + "nil";
const NONE = Object.freeze([]);

// Literals are kept together per predicate, not by value: few lookups ask for a literal object, and one
// key per label and definition would double the memory a vocabulary takes.
const LITERALS = "\u0000literals";
const objectKey = (o) => (o.t === "lit" ? LITERALS : termKey(o));

function push(map, k, v) {
  const a = map.get(k);
  if (a) a.push(v);
  else map.set(k, [v]);
}

/** Remove triple `t` (the same object, not an equal one) from the list at `k`. */
function drop(map, k, t) {
  const a = map.get(k);
  if (!a) return false;
  const i = a.indexOf(t);
  if (i < 0) return false;
  if (a.length === 1) map.delete(k);
  else a.splice(i, 1);
  return true;
}

/** What every store can answer, from four lookups the stores implement: _sp(subjectKey, p), _po(p,
 * objectKey), _s(subjectKey) and _p(p), each giving triples. */
class Reader {
  /** Objects of `s` for predicate IRI `p`. */
  objects(s, p) { return this._sp(termKey(s), p).map((t) => t[2]); }
  /** Subjects with predicate IRI `p` and object `o`. */
  subjects(p, o) {
    const k = termKey(o);
    const a = this._po(p, objectKey(o));
    return (o.t === "lit" ? a.filter((t) => termKey(t[2]) === k) : a).map((t) => t[0]);
  }
  value(s, p) { const a = this._sp(termKey(s), p); return a.length ? a[0][2] : null; }
  has(s, p, o) { const k = termKey(o); return this._sp(termKey(s), p).some((t) => termKey(t[2]) === k); }
  /** The triples about `s`. */
  about(s) { return this._s(termKey(s)); }
  /** The triples with predicate IRI `p`. */
  withPredicate(p) { return this._p(p); }
  /** The triples whose object is IRI or blank node `o`. */
  pointingTo(o) {
    const k = objectKey(o);
    const out = [];
    for (const p of this.predicates()) out.push(...this._po(p, k));
    return out;
  }
  /** The members of the RDF list at `head` (stops at a loop). */
  list(head) {
    const out = [];
    const seen = new Set();
    let node = head;
    while (node && !(node.t === "iri" && node.v === RDF_NIL) && !seen.has(termKey(node))) {
      seen.add(termKey(node));
      const first = this.value(node, RDF_FIRST);
      if (first) out.push(first);
      node = this.value(node, RDF_REST);
    }
    return out;
  }
  /** This store with `removed` triples (the same objects) taken away and `added` ones added. */
  with(removed, added) { return new Overlay(this, removed, added); }
  /** Results of `compute(g)` kept with this store until it changes: for indexes over the whole graph. */
  /** Drop what memo() kept, when something it depends on outside the store changed (names, ...). */
  forget() { this._memo = null; }
  memo(name, compute) {
    if (!this._memo) this._memo = new Map();
    if (!this._memo.has(name)) this._memo.set(name, compute(this));
    return this._memo.get(name);
  }
}

export class Graph extends Reader {
  constructor(triples = []) {
    super();
    this.bySubject = new Map(); // subject key -> Map(predicate -> triples)
    this.byPredicate = new Map(); // predicate -> Map(object key -> triples)
    this.outside = null; // the ontologies used read-only, which classIndex reads too
    this.size = 0;
    for (const t of triples) this.add(t);
  }

  add(t) {
    const sk = termKey(t[0]);
    let m = this.bySubject.get(sk);
    if (!m) this.bySubject.set(sk, (m = new Map()));
    push(m, t[1].v, t);
    let q = this.byPredicate.get(t[1].v);
    if (!q) this.byPredicate.set(t[1].v, (q = new Map()));
    push(q, objectKey(t[2]), t);
    this.size++;
    this._memo = null;
  }

  /** Remove triple `t`, which must be the object that was added. */
  remove(t) {
    const sk = termKey(t[0]);
    const m = this.bySubject.get(sk);
    if (!m || !drop(m, t[1].v, t)) return;
    if (!m.size) this.bySubject.delete(sk);
    const q = this.byPredicate.get(t[1].v);
    drop(q, objectKey(t[2]), t);
    if (!q.size) this.byPredicate.delete(t[1].v);
    this.size--;
    this._memo = null;
  }

  addAll(triples) { for (const t of triples) this.add(t); }
  removeAll(triples) { for (const t of triples) this.remove(t); }

  _sp(sk, p) { return this.bySubject.get(sk)?.get(p) || NONE; }
  _po(p, ok) { return this.byPredicate.get(p)?.get(ok) || NONE; }
  _s(sk) {
    const m = this.bySubject.get(sk);
    return m ? [].concat(...m.values()) : NONE;
  }
  _p(p) {
    const m = this.byPredicate.get(p);
    return m ? [].concat(...m.values()) : NONE;
  }
  predicates() { return this.byPredicate.keys(); }

  /** Every triple (slow on a big store: prefer the lookups). */
  get triples() {
    const out = [];
    for (const m of this.bySubject.values()) for (const a of m.values()) out.push(...a);
    return out;
  }
}

/** A store seen with some triples taken away and others added, without changing it. */
class Overlay extends Reader {
  constructor(base, removed, added) {
    super();
    this.base = base;
    this.outside = base.outside;
    this.gone = new Set(removed);
    this.plus = new Graph(added);
    this.size = base.size - this.gone.size + this.plus.size;
  }
  _keep(a) { return this.gone.size && a.length ? a.filter((t) => !this.gone.has(t)) : a; }
  _join(a, b) { return b.length ? (a.length ? [...a, ...b] : b) : a; }
  _sp(sk, p) { return this._join(this._keep(this.base._sp(sk, p)), this.plus._sp(sk, p)); }
  _po(p, ok) { return this._join(this._keep(this.base._po(p, ok)), this.plus._po(p, ok)); }
  _s(sk) { return this._join(this._keep(this.base._s(sk)), this.plus._s(sk)); }
  _p(p) { return this._join(this._keep(this.base._p(p)), this.plus._p(p)); }
  *predicates() {
    const seen = new Set(this.base.predicates());
    yield* seen;
    for (const p of this.plus.predicates()) if (!seen.has(p)) yield p;
  }
  get triples() { return this._join(this._keep(this.base.triples), this.plus.triples); }
}

/** Keys to sets of values, for lookups such as "terms with this name": add and delete keep it current. A
 * key with one value holds it as it is (most do), which keeps a lookup over a big vocabulary small. */
export class Lookup {
  constructor() { this.map = new Map(); }
  add(k, v) {
    const had = this.map.get(k);
    if (had === undefined) this.map.set(k, v);
    else if (had instanceof Set) had.add(v);
    else if (had !== v) this.map.set(k, new Set([had, v]));
  }
  delete(k, v) {
    const had = this.map.get(k);
    if (had === v) this.map.delete(k);
    else if (had instanceof Set && had.delete(v) && had.size === 1) this.map.set(k, [...had][0]);
  }
  /** The values of `k`, as a Set. */
  get(k) {
    const had = this.map.get(k);
    return had === undefined ? NO_VALUES : had instanceof Set ? had : new Set([had]);
  }
}
const NO_VALUES = new Set();
