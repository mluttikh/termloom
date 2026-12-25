// SHACL rules ("checks on data") as the class form edits them. A class's checks are the property shapes of
// its node shape: the shape with sh:targetClass <class>, in one of the shapes folders (shapes/ by default).
// A new one goes in <first shapes folder>/<ClassId>.ttl with the IRI <base_iri>shapes/<ClassId>.
//
// A row is one property shape: { prop, min, max, value, limits, values, pattern, message, severity }; limits: [{ f, v }],
// as those of a property's kind of value ("minInclusive", 0). What the row
// has no field for (sh:uniqueLang, sh:name, ...) is kept with it, and a property shape the form can't edit
// (a path that isn't one property, a nested shape, ...) is kept as it is, shown in words.

import { NS, iri, lit, bnode, termKey, compareStrings } from "./turtle.js";
import { readExpression } from "./expressions.js";
import { closureOf } from "./model.js";

const SH = (n) => NS.sh + n;
const RDF_TYPE = NS.rdf + "type";
const RDF_FIRST = NS.rdf + "first";
const RDF_REST = NS.rdf + "rest";
const RDF_NIL = NS.rdf + "nil";
const INT = NS.xsd + "integer";
export const SEVERITIES = { "": "Error", [SH("Warning")]: "Warning", [SH("Info")]: "Note" };
// The fields of a row; other statements about a property shape are kept as they are.
const ROW_FIELDS = [SH("path"), SH("minCount"), SH("maxCount"), SH("datatype"), SH("class"), SH("in"), SH("pattern"), SH("message"), SH("severity")];
// Limits on the value; "exactly n characters" is written as both lengths.
const LIMITS = ["minInclusive", "minExclusive", "maxInclusive", "maxExclusive", "minLength", "maxLength"];
ROW_FIELDS.push(...LIMITS.map(SH));
const rowKey = (r) => JSON.stringify([r.prop, r.min, r.max, r.value, (r.limits || []).map((x) => [x.f, x.v?.v]), r.values, r.pattern, r.message, r.severity]);

function objects(triples, s, p) {
  return triples.filter(([x, q]) => termKey(x) === termKey(s) && q.v === p).map((t) => t[2]);
}

function list(triples, head) {
  const out = [];
  const seen = new Set();
  let node = head;
  while (node && !(node.t === "iri" && node.v === RDF_NIL) && !seen.has(termKey(node))) {
    seen.add(termKey(node));
    const first = objects(triples, node, RDF_FIRST)[0];
    if (first) out.push(first);
    node = objects(triples, node, RDF_REST)[0];
  }
  return out;
}

export class Shapes {
  /** V: the Vocabulary; its files include the shape files (snapshot.json). */
  constructor(V) {
    this.V = V;
    this.s = V.s;
  }

  get dirs() { return (this.s.shapes && this.s.shapes.dirs) || ["shapes"]; }
  get ns() { return (this.s.shapes && this.s.shapes.ns) || this.s.baseIri + "shapes/"; }

  isShapeFile(path) { return this.dirs.some((d) => path.startsWith(d + "/")); }

  /** The node shape of class `v`: { path, node }, or null. */
  find(v) {
    for (const [path, f] of this.V.files) {
      if (!this.isShapeFile(path) || f.error) continue;
      const t = f.triples.find(([, p, o]) => p.v === SH("targetClass") && o.t === "iri" && o.v === v);
      if (t) return { path, node: t[0] };
    }
    return null;
  }

  /** The checks of class `v` as the form edits them: { path, node, rows, isNew }. */
  toForm(v, id) {
    const found = this.find(v);
    if (!found) return { path: "", node: null, rows: [], isNew: true, id };
    const triples = this.V.files.get(found.path).triples;
    const name = (r) => (r.fixed ? "\uffff" + r.fixed : (this.V.ontology ? this.V.ontology.name(r.prop) : r.prop).toLowerCase());
    // In the order of their properties' names (the file's order is the writer's, not the author's).
    const rows = objects(triples, found.node, SH("property")).map((ps) => this.readRow(triples, ps))
      .sort((a, b) => compareStrings(name(a), name(b)));
    return { path: found.path, node: found.node, rows, isNew: false, id };
  }

  readRow(triples, ps) {
    const own = triples.filter(([x]) => termKey(x) === termKey(ps));
    const words = (o) => (o.t === "iri" ? this.V.ontology?.name(o.v) || o.v : o.t === "lit" ? `"${o.v}"` : "…");
    const path = objects(triples, ps, SH("path"))[0];
    const keep = { fixed: own.map(([, p, o]) => `${p.v.split(/[#/]/).pop()} ${words(o)}`).join("; "), node: ps,
      triples: [...own, ...own.filter(([, , o]) => o.t === "bnode").flatMap(([, , o]) => closureOf(triples, o))] };
    if (!path || path.t !== "iri") return keep;
    const one = (p) => objects(triples, ps, p)[0];
    const int = (p) => { const o = one(p); return o && /^\d+$/.test(o.v) ? Number(o.v) : ""; };
    const inList = one(SH("in"));
    const values = inList ? list(triples, inList) : [];
    if (values.some((x) => x.t === "bnode")) return keep;
    const value = (one(SH("datatype")) || one(SH("class")) || { v: "" }).v;
    if (objects(triples, ps, SH("datatype")).length + objects(triples, ps, SH("class")).length > 1) return keep;
    const r = {
      prop: path.v, min: int(SH("minCount")), max: int(SH("maxCount")), value,
      limits: LIMITS.flatMap((f) => objects(triples, ps, SH(f)).filter((v) => v.t === "lit").map((v) => ({ f, v }))),
      values: values.map((x) => (x.t === "iri" ? { t: "iri", v: x.v } : { t: "lit", v: x.v, lang: x.lang || "", dt: x.dt || "" })),
      pattern: (one(SH("pattern")) || { v: "" }).v, message: (one(SH("message")) || { v: "" }).v, severity: (one(SH("severity")) || { v: "" }).v,
      named: ps.t === "iri" ? ps.v : "",
      // Statements the row has no field for: kept, with the property shape.
      extra: own.filter(([, p]) => !ROW_FIELDS.includes(p.v)),
    };
    r.extra.push(...r.extra.filter(([, , o]) => o.t === "bnode").flatMap(([, , o]) => closureOf(triples, o)));
    r.orig = { node: ps, triples: [...own, ...own.filter(([, , o]) => o.t === "bnode").flatMap(([, , o]) => closureOf(triples, o))], key: rowKey(r) };
    return r;
  }

  /** The triples of the node shape and its property shapes, for class `v`. */
  formTriples(form, v, node) {
    const out = [[node, iri(RDF_TYPE), iri(SH("NodeShape"))], [node, iri(SH("targetClass")), iri(v)]];
    for (const r of form.rows) {
      if (r.fixed || (r.orig && r.orig.key === rowKey(r))) { // kept as it was
        out.push([node, iri(SH("property")), r.orig ? r.orig.node : r.node], ...(r.orig ? r.orig.triples : r.triples));
        continue;
      }
      if (!r.prop) continue;
      const ps = r.named ? iri(r.named) : bnode();
      out.push([node, iri(SH("property")), ps]);
      const put = (p, o) => out.push([ps, iri(p), o]);
      put(SH("path"), iri(r.prop));
      if (r.min !== "" && r.min !== null && Number(r.min) > 0) put(SH("minCount"), lit(String(Math.floor(Number(r.min))), "", INT));
      if (r.max !== "" && r.max !== null && Number(r.max) >= 0) put(SH("maxCount"), lit(String(Math.floor(Number(r.max))), "", INT));
      const isClass = r.value && !this.V.ontology?.isDatatype(r.value);
      if (r.value) put(isClass ? SH("class") : SH("datatype"), iri(r.value));
      for (const { f, v } of isClass ? [] : r.limits || []) {
        if (!v || v.v === "") continue;
        for (const p of f === "length" ? ["minLength", "maxLength"] : [f]) put(SH(p), p.endsWith("Length") ? lit(v.v, "", INT) : v);
      }
      if (r.values && r.values.length) {
        let head = bnode();
        put(SH("in"), head);
        r.values.forEach((x, i) => {
          out.push([head, iri(RDF_FIRST), x.t === "iri" ? iri(x.v) : lit(x.v, x.lang || "", x.dt || "")]);
          const next = i === r.values.length - 1 ? iri(RDF_NIL) : bnode();
          out.push([head, iri(RDF_REST), next]);
          head = next;
        });
      }
      if (r.pattern) put(SH("pattern"), lit(r.pattern));
      if (r.message) put(SH("message"), lit(r.message, this.s.defaultLanguage));
      if (r.severity) put(SH("severity"), iri(r.severity));
      // Kept statements: those about the property shape move to the new node; those of blank nodes stay.
      const oldNode = r.orig ? r.orig.node : null;
      for (const t of r.extra || []) out.push(oldNode && termKey(t[0]) === termKey(oldNode) ? [ps, t[1], t[2]] : t);
    }
    return out;
  }

  /** The file changes that save the checks `form` of class `v` (with identifier `id`); [] if nothing changed. */
  fileChanges(form, original, v, id) {
    if (original && JSON.stringify(original.rows.map(rowKey)) === JSON.stringify(form.rows.map(rowKey))
      && original.rows.length === form.rows.length) return [];
    if (form.isNew) {
      if (!form.rows.length) return [];
      const node = iri(this.ns + id);
      let path = `${this.dirs[0]}/${id}.ttl`;
      for (let n = 2; this.V.files.has(path); n++) path = `${this.dirs[0]}/${id}-${n}.ttl`; // a file of that name holds other shapes
      return [{ path, text: this.V.write(this.formTriples(form, v, node), { shapes: this.ns }), sha: null }];
    }
    const f = this.V.files.get(form.path);
    // What the checks were made of: the node shape, its property shapes and the blank nodes they lead to.
    const key = (t) => `${termKey(t[0])} ${t[1].v} ${termKey(t[2])}`;
    const mine = new Set();
    for (const t of f.triples) if (termKey(t[0]) === termKey(form.node)) mine.add(key(t));
    for (const r of original ? original.rows : []) for (const t of r.orig ? r.orig.triples : r.triples || []) mine.add(key(t));
    const rest = f.triples.filter((t) => !mine.has(key(t)));
    const next = form.rows.length || rest.length ? [...rest, ...(form.rows.length ? this.formTriples(form, v, form.node) : [])] : [];
    return [{ path: form.path, text: next.length ? this.V.write(next, f.prefixes) : null, sha: null, shapeFile: true }];
  }

  /** Rows made from the class's rules and the properties used for it: a first draft of its checks. */
  fromRules(O, v) {
    const rows = [];
    const add = (prop, fields) => {
      let r = rows.find((x) => x.prop === prop);
      if (!r) rows.push((r = { prop, min: "", max: "", value: "", limits: [], values: [], pattern: "", message: "", severity: "", extra: [] }));
      Object.assign(r, Object.fromEntries(Object.entries(fields).filter(([, x]) => x !== "" && x !== undefined)));
    };
    for (const p of O.properties()) {
      const domains = O.g.objects(iri(p.iri), NS.rdfs + "domain").filter((o) => o.t === "iri").map((o) => o.v);
      if (!domains.includes(v)) continue;
      const ranges = O.g.objects(iri(p.iri), NS.rdfs + "range");
      const range = (ranges.find((o) => o.t === "iri") || {}).v || "";
      // A kind of value with limits: whole number, at least 0.
      const limited = range ? null : ranges.filter((o) => o.t === "bnode").map((o) => readExpression(O.g, o)).find((x) => x && x.t === "facets");
      const functional = O.g.has(iri(p.iri), RDF_TYPE, iri(NS.owl + "FunctionalProperty"));
      add(p.iri, limited ? { value: limited.base, max: functional ? 1 : "", pattern: limited.facets.find((x) => x.f === "pattern")?.v.v || "",
        limits: limited.facets.filter((x) => x.f === "length" || LIMITS.includes(x.f)).map((x) => ({ ...x })) }
        : { value: range, max: functional ? 1 : "" });
    }
    for (const b of O.g.objects(iri(v), NS.rdfs + "subClassOf").filter((o) => o.t === "bnode")) {
      const r = O.readRule(O.g, b);
      if (r.fixed || !r.prop) continue;
      if (r.how === "some") add(r.prop, { min: 1, value: r.value });
      else if (r.how === "only") add(r.prop, { value: r.value });
      else if (r.how === "min") add(r.prop, { min: Number(r.n), value: r.value });
      else if (r.how === "max") add(r.prop, { max: Number(r.n), value: r.value });
      else if (r.how === "exactly") add(r.prop, { min: Number(r.n), max: Number(r.n), value: r.value });
    }
    return rows.sort((a, b) => compareStrings(O.name(a.prop).toLowerCase(), O.name(b.prop).toLowerCase()));
  }

  /** Problems with the rows: { level, field, message }. */
  check(form, O) {
    const problems = [];
    form.rows.forEach((r, i) => {
      const field = `check-${i}`;
      if (r.fixed) return;
      if (!r.prop) return problems.push({ level: "error", field, message: "Choose a property for this check, or remove it." });
      const n = (x) => (x === "" || x === null ? null : Number(x));
      if (n(r.min) !== null && !(n(r.min) >= 0)) problems.push({ level: "error", field, message: "Give a number of 0 or more." });
      if (n(r.min) !== null && n(r.max) !== null && n(r.min) > n(r.max)) {
        problems.push({ level: "error", field, message: `${O.name(r.prop)}: at least ${r.min} and at most ${r.max} can never both be true.` });
      }
      const limits = (r.limits || []).filter((x) => x.v && x.v.v !== "");
      const bad = limits.length && O.isDatatype(r.value) ? O.facetProblem(r.value, limits) : "";
      if (bad) problems.push({ level: "error", field, message: bad });
      if (r.pattern) {
        try { new RegExp(r.pattern); } catch (e) { problems.push({ level: "error", field, message: `The pattern isn't valid: ${e.message}` }); }
      }
    });
    return problems;
  }
}
