// OWL class expressions: read from a graph, written as triples, and as text in Manchester syntax. A port of
// termloom's src/termloom/model/expressions.py: the same model, reader, writer, parser and printer, with the same
// messages; tests/expression-cases.json keeps the two identical. An expression is:
//
//   "https://…/Vehicle"                                  a named class or datatype (a string)
//   { t: "and" | "or", items: [x, …] }                   all of / any of
//   { t: "not", item: x }                                not
//   { t: "oneOf", items: [term, …] }                     one of these individuals (or values)
//   { t: "facets", base, facets: [{ f, v: term }, …] }   a kind of value with limits: xsd:integer[>= 18]
//   { t: "restriction", prop, inverse, how, n, value }   a rule about a property; how is some, only, value,
//                                                        self, min, max or exactly
//   { t: "fixed", node, triples, words }                 something else, kept exactly as it is
//
// where a term is { t: "iri", v } or { t: "lit", v, lang, dt }. A restriction's value is "" for owl:Thing (some,
// only) or for no class at all (min, max, exactly).

import { isUnder, topOf } from "./values.js";
import { NS, iri, lit, bnode, termKey } from "./turtle.js";

const OWL = (n) => NS.owl + n;
const RDF_TYPE = NS.rdf + "type";
const RDF_FIRST = NS.rdf + "first";
const RDF_REST = NS.rdf + "rest";
const RDF_NIL = NS.rdf + "nil";
const XSD = (n) => NS.xsd + n;
export const HOWS = ["some", "only", "value", "self", "min", "max", "exactly"];
const COUNTS = { min: "minCardinality", max: "maxCardinality", exactly: "cardinality" };
const QUALIFIED = { min: "minQualifiedCardinality", max: "maxQualifiedCardinality", exactly: "qualifiedCardinality" };

export class ExpressionError extends Error {
  offset = 0; // where in the text, when tokenize() finds it
}

// Limits on a kind of value (XML Schema facets), as Manchester syntax writes them.
export const FACETS = { ">=": "minInclusive", ">": "minExclusive", "<=": "maxInclusive", "<": "maxExclusive", length: "length",
  minLength: "minLength", maxLength: "maxLength", pattern: "pattern", langRange: "langRange" };
export const FACET_SYMBOLS = Object.fromEntries(Object.entries(FACETS).map(([k, v]) => [v, k]));
const COUNT_FACETS = ["length", "minLength", "maxLength"];
const TEXT_FACETS = ["pattern", "langRange"];
/** The datatype of a facet's value: a count for lengths, plain text for patterns, else the base's. */
export const facetDatatype = (base, f) => (COUNT_FACETS.includes(f) ? XSD("nonNegativeInteger") : TEXT_FACETS.includes(f) ? "" : base);

// -- reading -------------------------------------------------------------------------------------------

function preds(g, node) {
  const out = new Map();
  for (const [, p, o] of g.about(node)) (out.get(p.v) || out.set(p.v, []).get(p.v)).push(o);
  return out;
}

function list(g, head) {
  const out = [];
  const seen = new Set();
  let node = head;
  while (node && !(node.t === "iri" && node.v === RDF_NIL)) {
    if (seen.has(termKey(node))) return null;
    seen.add(termKey(node));
    const first = g.value(node, RDF_FIRST);
    if (!first) return null;
    out.push(first);
    node = g.value(node, RDF_REST);
  }
  return node ? out : null;
}

const term = (o) => (o.t === "iri" ? { t: "iri", v: o.v } : o.t === "lit" ? { t: "lit", v: o.v, lang: o.lang || "", dt: o.dt || "" } : null);
const count = (o) => (o && o.t === "lit" && /^\d+$/.test(o.v) ? Number(o.v) : null);

/** The expression at `node` of graph `g` (ontology.js's Graph), or null if it uses something the model lacks. */
export function readExpression(g, node) {
  if (node.t === "iri") return node.v;
  if (node.t !== "bnode") return null;
  const ps = preds(g, node);
  const types = new Set((ps.get(RDF_TYPE) || []).map((t) => t.v));
  ps.delete(RDF_TYPE);
  if ([...ps.values()].some((v) => v.length !== 1)) return null;
  const singles = new Map([...ps].map(([p, v]) => [p, v[0]]));
  if ([...types].every((t) => t === NS.rdfs + "Datatype") && singles.size === 2 && singles.has(OWL("onDatatype")) && singles.has(OWL("withRestrictions"))) {
    const base = singles.get(OWL("onDatatype"));
    const items = list(g, singles.get(OWL("withRestrictions")));
    if (base.t !== "iri" || !items || !items.length) return null;
    const facets = [];
    for (const r of items) {
      const rp = g.about(r);
      const f = rp.length === 1 && rp[0][1].v.startsWith(NS.xsd) ? rp[0][1].v.slice(NS.xsd.length) : "";
      if (!FACET_SYMBOLS[f] || rp[0][2].t !== "lit") return null;
      facets.push({ f, v: term(rp[0][2]) });
    }
    return { t: "facets", base: base.v, facets };
  }
  if ([...types].every((t) => t === OWL("Class") || t === NS.rdfs + "Datatype") && singles.size === 1) {
    const [[p, o]] = [...singles];
    if (p === OWL("intersectionOf") || p === OWL("unionOf")) {
      const items = list(g, o);
      if (!items || items.length < 2) return null;
      const xs = items.map((i) => readExpression(g, i));
      return xs.some((x) => x === null) ? null : { t: p === OWL("intersectionOf") ? "and" : "or", items: xs };
    }
    if (p === OWL("complementOf") || p === OWL("datatypeComplementOf")) {
      const x = readExpression(g, o);
      return x === null ? null : { t: "not", item: x };
    }
    if (p === OWL("oneOf")) {
      const items = list(g, o);
      const terms = (items || []).map(term);
      return !terms.length || terms.some((t) => !t) ? null : { t: "oneOf", items: terms };
    }
    return null;
  }
  if (![...types].every((t) => t === OWL("Restriction")) || !singles.has(OWL("onProperty"))) return null;
  let prop = singles.get(OWL("onProperty"));
  singles.delete(OWL("onProperty"));
  let inverse = false;
  if (prop.t === "bnode") {
    const pp = preds(g, prop);
    const inv = pp.get(OWL("inverseOf"));
    if (pp.size !== 1 || !inv || inv.length !== 1 || inv[0].t !== "iri") return null;
    prop = inv[0];
    inverse = true;
  }
  if (prop.t !== "iri") return null;
  const r = { t: "restriction", prop: prop.v, inverse, how: "", n: 1, value: "" };
  if (singles.size === 1) {
    const [[p, o]] = [...singles];
    if (p === OWL("someValuesFrom") || p === OWL("allValuesFrom")) {
      const x = readExpression(g, o);
      if (x === null) return null;
      return { ...r, how: p === OWL("someValuesFrom") ? "some" : "only", value: x === OWL("Thing") ? "" : x };
    }
    if (p === OWL("hasValue")) {
      const v = term(o);
      return v ? { ...r, how: "value", value: v } : null;
    }
    if (p === OWL("hasSelf")) return o.v === "true" ? { ...r, how: "self" } : null;
    for (const [how, q] of Object.entries(COUNTS)) if (p === OWL(q) && count(o) !== null) return { ...r, how, n: count(o) };
    return null;
  }
  if (singles.size === 2) {
    const on = singles.get(OWL("onClass")) || singles.get(OWL("onDataRange"));
    singles.delete(OWL("onClass"));
    singles.delete(OWL("onDataRange"));
    if (!on || singles.size !== 1) return null;
    const [[p, o]] = [...singles];
    for (const [how, q] of Object.entries(QUALIFIED)) {
      if (p === OWL(q) && count(o) !== null) {
        const x = readExpression(g, on);
        return x === null ? null : { ...r, how, n: count(o), value: x };
      }
    }
  }
  return null;
}

// -- writing -------------------------------------------------------------------------------------------

export function isData(x, isDt) {
  if (typeof x === "string") return isDt(x);
  const t = x.t || "restriction";
  if (t === "oneOf") return x.items.every((i) => i.t === "lit");
  if (t === "facets") return true;
  if (t === "and" || t === "or") return x.items.length > 0 && x.items.every((i) => isData(i, isDt));
  if (t === "not") return isData(x.item, isDt);
  return false;
}

const node = (t) => (t.t === "iri" ? iri(t.v) : lit(t.v, t.lang || "", t.lang ? "" : t.dt || ""));

/** Push the expression's triples to `out`; returns its node (an IRI for a named class). */
export function writeExpression(x, out, isDt) {
  if (typeof x === "string") return iri(x);
  const t = x.t || "restriction";
  if (t === "fixed") {
    out.push(...x.triples);
    return x.node;
  }
  const b = bnode();
  const put = (p, o) => out.push([b, iri(p), o]);
  const listOf = (items) => {
    let head = bnode();
    const first = head;
    items.forEach((item, k) => {
      out.push([head, iri(RDF_FIRST), item]);
      const next = k === items.length - 1 ? iri(RDF_NIL) : bnode();
      out.push([head, iri(RDF_REST), next]);
      head = next;
    });
    return first;
  };
  if (t === "facets") {
    put(RDF_TYPE, iri(NS.rdfs + "Datatype"));
    put(OWL("onDatatype"), iri(x.base));
    put(OWL("withRestrictions"), listOf(x.facets.map((f) => {
      const r = bnode();
      out.push([r, iri(NS.xsd + f.f), node(f.v)]);
      return r;
    })));
    return b;
  }
  if (t === "and" || t === "or" || t === "not" || t === "oneOf") {
    const data = isData(x, isDt);
    put(RDF_TYPE, iri(data ? NS.rdfs + "Datatype" : OWL("Class")));
    if (t === "not") {
      put(OWL(data ? "datatypeComplementOf" : "complementOf"), writeExpression(x.item, out, isDt));
      return b;
    }
    const items = t === "oneOf" ? x.items.map(node) : x.items.map((i) => writeExpression(i, out, isDt));
    let head = bnode();
    put(OWL(t === "oneOf" ? "oneOf" : t === "and" ? "intersectionOf" : "unionOf"), head);
    items.forEach((item, k) => {
      out.push([head, iri(RDF_FIRST), item]);
      const next = k === items.length - 1 ? iri(RDF_NIL) : bnode();
      out.push([head, iri(RDF_REST), next]);
      head = next;
    });
    return b;
  }
  put(RDF_TYPE, iri(OWL("Restriction")));
  let prop = iri(x.prop);
  if (x.inverse) {
    const inv = bnode();
    out.push([inv, iri(OWL("inverseOf")), prop]);
    prop = inv;
  }
  put(OWL("onProperty"), prop);
  const value = x.value || "";
  if (x.how === "some" || x.how === "only") {
    put(OWL(x.how === "some" ? "someValuesFrom" : "allValuesFrom"), value ? writeExpression(value, out, isDt) : iri(OWL("Thing")));
  } else if (x.how === "value") {
    put(OWL("hasValue"), node(value));
  } else if (x.how === "self") {
    put(OWL("hasSelf"), lit("true", "", XSD("boolean")));
  } else if (COUNTS[x.how]) {
    const n = lit(String(Math.max(0, Math.floor(Number(x.n) || 0))), "", XSD("nonNegativeInteger"));
    if (value && value !== OWL("Thing")) {
      put(OWL(QUALIFIED[x.how]), n);
      put(OWL(isData(value, isDt) ? "onDataRange" : "onClass"), writeExpression(value, out, isDt));
    } else put(OWL(COUNTS[x.how]), n);
  } else throw new ExpressionError(`Unknown kind of rule '${x.how}'.`);
  return b;
}

// -- Manchester syntax ---------------------------------------------------------------------------------

export const KEYWORDS = new Set(["and", "or", "not", "some", "only", "value", "min", "max", "exactly", "self", "inverse"]);
const TOKEN = new RegExp(String.raw`\s*(?:([(){},\[\]])|<([^>\s]*)>|(<=|>=|<|>)|'([^']*)'|"((?:[^"\\]|\\.)*)"(?:@([A-Za-z][A-Za-z0-9-]*)|\^\^(<[^>\s]*>|[A-Za-z_][\w.-]*:[\w.-]*))?|([+-]?\d+(?:\.\d+)?)(?![\w:])|([A-Za-z_][\w.-]*(?::[\w.-]*)?)|(\S))`, "y");

/** [kind, text, extra, offset] tokens; extra is a literal's language (@en) or datatype (^^xsd:date), offset where it starts in
 * the text. An ExpressionError has the `offset` of the mistake. */
export function tokenize(text) {
  const out = [];
  const src = text.trimEnd();
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < src.length) {
    const start = TOKEN.lastIndex;
    const m = TOKEN.exec(src);
    if (!m || TOKEN.lastIndex === start) break;
    const offset = start + m[0].length - m[0].trimStart().length;
    const [, open, full, compare, quoted, string, lang, dt, number, name, bad] = m;
    if (open !== undefined) out.push(["open", open, "", offset]);
    else if (full !== undefined) out.push(["iri", full, "", offset]);
    else if (compare !== undefined) out.push(["compare", compare, "", offset]);
    else if (quoted !== undefined) out.push(["quoted", quoted, "", offset]);
    else if (string !== undefined) out.push(["string", string.replace(/\\(.)/g, "$1"), lang ? "@" + lang : dt ? "^^" + dt : "", offset]);
    else if (number !== undefined) out.push(["number", number, "", offset]);
    else if (name !== undefined) out.push(KEYWORDS.has(name.toLowerCase()) ? ["keyword", name.toLowerCase(), "", offset] : ["name", name, "", offset]);
    else if ("'\"<".includes(bad)) throw Object.assign(new ExpressionError(`A closing ${bad} is missing.`), { offset });
    else throw Object.assign(new ExpressionError(bad === "…" ? "Replace … with a name." : `Unexpected '${bad}'.`), { offset });
  }
  return out;
}

/** Reads a text, or its tokens. After an error, `at` is the token that it is about (past the last one when something is missing). */
export class Parser {
  constructor(text, resolve) {
    this.tokens = typeof text === "string" ? tokenize(text) : text;
    this.i = 0;
    this.at = 0;
    this.resolve = resolve;
  }
  peek(offset = 0) {
    if (!offset) this.at = this.i;
    return this.tokens[this.i + offset] || ["end", "", ""];
  }
  take() { const t = this.peek(); this.i += 1; return t; }
  isKw(word, offset = 0) { const [k, v] = this.peek(offset); return k === "keyword" && v === word; }
  expect(kind, v, what) {
    const [k, val] = this.peek();
    if (k !== kind || val !== v) throw new ExpressionError(k === "end" ? `${what} is missing.` : `Expected ${what.toLowerCase()}, not '${val}'.`);
    this.take();
  }
  parse() {
    if (!this.tokens.length) throw new ExpressionError("Write a class expression, such as: Vehicle and (hasWheel min 4 Wheel).");
    const x = this.or();
    if (this.peek()[0] !== "end") throw new ExpressionError(`Unexpected '${this.peek()[1]}'. Join parts with 'and' or 'or'.`);
    return x;
  }
  or() {
    const items = [this.and()];
    while (this.isKw("or")) { this.take(); items.push(this.and()); }
    return items.length === 1 ? items[0] : { t: "or", items };
  }
  and() {
    const items = [this.not()];
    while (this.isKw("and")) { this.take(); items.push(this.not()); }
    return items.length === 1 ? items[0] : { t: "and", items };
  }
  not() {
    if (this.isKw("not")) { this.take(); return { t: "not", item: this.not() }; }
    return this.primary();
  }
  name(prop) {
    const [k, v] = this.take();
    if (k === "end") throw new ExpressionError(prop ? "A property is missing." : "The expression stops too early.");
    if (!["name", "quoted", "iri"].includes(k)) throw new ExpressionError(`Expected a ${prop ? "property" : "class"}, not '${v}'.`);
    if (k === "iri") return v;
    const found = this.resolve(v, prop ? "property" : "class");
    if (!found) throw new ExpressionError(`There is no ${prop ? "property" : "class or individual"} '${v}'.`);
    return found;
  }
  primary() {
    const [k, v] = this.peek();
    if (k === "open" && v === "(") {
      this.take();
      const x = this.or();
      this.expect("open", ")", "A closing bracket");
      return x;
    }
    if (k === "open" && v === "{") {
      this.take();
      const items = [this.item()];
      while (this.peek()[0] === "open" && this.peek()[1] === ",") { this.take(); items.push(this.item()); }
      this.expect("open", "}", "A closing }");
      return { t: "oneOf", items };
    }
    if (this.isKw("inverse")) {
      this.take();
      const bracket = this.peek()[0] === "open" && this.peek()[1] === "(";
      if (bracket) this.take();
      const prop = this.name(true);
      if (bracket) this.expect("open", ")", "A closing bracket");
      return this.restriction(prop, true);
    }
    if (k === "end") throw new ExpressionError("The expression stops too early.");
    if (["keyword", "open", "string", "number"].includes(k)) throw new ExpressionError(`Expected a class, not '${v}'.`);
    const [nk, nv] = this.peek(1);
    if (nk === "keyword" && HOWS.includes(nv)) return this.restriction(this.name(true), false);
    const found = this.name(false);
    if (this.peek()[0] === "open" && this.peek()[1] === "[") return this.facets(found);
    return found;
  }
  facets(base) {
    this.take();
    const facets = [];
    for (;;) {
      let [k, v] = this.take();
      const symbol = k === "compare" || k === "name" ? v : "";
      if (!FACETS[symbol]) {
        throw new ExpressionError(k !== "end" ? "Expected a limit: >=, >, <=, <, length, minLength, maxLength or pattern." : "A closing ] is missing.");
      }
      const f = FACETS[symbol];
      facets.push({ f, v: this.facetValue(base, f) });
      [k, v] = this.take();
      if (k === "open" && v === "]") return { t: "facets", base, facets };
      if (!(k === "open" && v === ",")) throw new ExpressionError(k === "end" ? "A closing ] is missing." : `Expected , or ], not '${v}'.`);
    }
  }
  facetValue(base, f) {
    const [k, v, extra] = this.peek();
    if (k === "number" || (k === "string" && !extra)) {
      this.take();
      if (COUNT_FACETS.includes(f) && !/^\d+$/.test(v)) throw new ExpressionError(`Expected a whole number after '${FACET_SYMBOLS[f]}'.`);
      return { t: "lit", v, lang: "", dt: facetDatatype(base, f) };
    }
    if (k === "string") return this.item();
    throw new ExpressionError(k === "end" ? "A value is missing." : `Expected a value, not '${v}'.`);
  }
  restriction(prop, inverse) {
    const [k, how] = this.take();
    if (k !== "keyword" || !HOWS.includes(how)) {
      throw new ExpressionError(`Expected some, only, value, min, max or exactly after '${prop.split(/[#/]/).pop()}'.`);
    }
    const r = { t: "restriction", prop, inverse, how, n: 1, value: "" };
    if (how === "some" || how === "only") {
      r.value = this.not();
      if (r.value === OWL("Thing")) r.value = "";
    } else if (how === "value") {
      r.value = this.item();
    } else if (COUNTS[how]) {
      const [nk, nv] = this.take();
      if (nk !== "number" || !/^\d+$/.test(nv)) throw new ExpressionError(`Expected a number after '${how}'.`);
      r.n = Number(nv);
      const [fk, fv] = this.peek();
      if (["name", "quoted", "iri"].includes(fk) || (fk === "open" && "({".includes(fv)) || this.isKw("not") || this.isKw("inverse")) {
        r.value = this.not();
        if (r.value === OWL("Thing")) r.value = "";
      }
    }
    return r;
  }
  item() {
    const [k, v, extra] = this.take();
    if (k === "string") {
      if (extra.startsWith("@")) return { t: "lit", v, lang: extra.slice(1), dt: "" };
      if (extra.startsWith("^^")) {
        const d = extra.slice(2);
        const dt = d.startsWith("<") ? d.slice(1, -1) : this.resolve(d, "datatype");
        if (!dt) throw new ExpressionError(`Unknown datatype '${d}'.`);
        return { t: "lit", v, lang: "", dt };
      }
      return { t: "lit", v, lang: "", dt: "" };
    }
    if (k === "number") return { t: "lit", v, lang: "", dt: XSD(v.includes(".") ? "decimal" : "integer") };
    if (k === "name" && (v === "true" || v === "false")) return { t: "lit", v, lang: "", dt: XSD("boolean") };
    if (k === "iri") return { t: "iri", v };
    if (k === "name" || k === "quoted") {
      const found = this.resolve(v, "individual");
      if (!found) throw new ExpressionError(`There is no individual '${v}'.`);
      return { t: "iri", v: found };
    }
    throw new ExpressionError(k === "end" ? "A value is missing." : `Expected an individual or a value, not '${v}'.`);
  }
}

/** Manchester syntax to an expression. `resolve(name, kind)` gives the IRI of a name (an identifier,
 * prefix:name, or a 'quoted name') that must be a "property", "class" (or datatype), "individual" or
 * "datatype"; or null. Throws ExpressionError with a message for people. */
export function parseExpression(text, resolve) {
  return new Parser(text, resolve).parse();
}

function literalText(t, short) {
  const { v } = t;
  const dt = t.dt || "";
  if (dt === XSD("integer") && /^[+-]?\d+$/.test(v)) return v;
  if (dt === XSD("decimal") && /^[+-]?\d+\.\d+$/.test(v)) return v;
  if (dt === XSD("boolean") && (v === "true" || v === "false")) return v;
  const quoted = '"' + v.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
  if (t.lang) return `${quoted}@${t.lang}`;
  return dt && dt !== XSD("string") ? `${quoted}^^${short(dt)}` : quoted;
}

function facetText(base, f, short) {
  const { v } = f;
  if (!v.lang && (v.dt || "") === facetDatatype(base, f.f)) {
    return /^[+-]?\d+(\.\d+)?$/.test(v.v) ? v.v : '"' + v.v.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
  }
  return literalText(v, short);
}

/** An expression in Manchester syntax; `short(iri)` writes a name. null if part of it is kept as written. */
export function expressionText(x, short) {
  const wrap = (text, inner) => (inner ? `(${text})` : text);
  const go = (x, inner) => {
    if (typeof x === "string") return short(x);
    const t = x.t || "restriction";
    if (t === "fixed") return null;
    if (t === "and" || t === "or") {
      const parts = x.items.map((i) => go(i, true));
      return parts.includes(null) ? null : wrap(parts.join(` ${t} `), inner);
    }
    if (t === "not") {
      const body = go(x.item, true);
      return body === null ? null : `not ${body}`;
    }
    if (t === "oneOf") return "{" + x.items.map((i) => (i.t === "iri" ? short(i.v) : literalText(i, short))).join(", ") + "}";
    if (t === "facets") return `${short(x.base)}[${x.facets.map((f) => `${FACET_SYMBOLS[f.f]} ${facetText(x.base, f, short)}`).join(", ")}]`;
    const prop = (x.inverse ? "inverse " : "") + short(x.prop);
    const value = x.value || "";
    if (x.how === "self") return wrap(`${prop} Self`, inner);
    if (x.how === "value") return wrap(`${prop} value ${value.t === "iri" ? short(value.v) : literalText(value, short)}`, inner);
    const filler = value ? go(value, true) : null;
    if (value && filler === null) return null;
    if (x.how === "some" || x.how === "only") return wrap(`${prop} ${x.how} ${value ? filler : short(OWL("Thing"))}`, inner);
    return wrap(`${prop} ${x.how} ${x.n}` + (value ? ` ${filler}` : ""), inner);
  };
  return go(x, false);
}

// -- in words, and what is still missing ---------------------------------------------------------------

/** An expression in words, as Ontology.describe puts the same triples: "has driver: at least one Person". */
export function expressionWords(x, name) {
  const sub = (y) => {
    const text = expressionWords(y, name);
    return typeof y !== "string" && y && y.t !== "facets" && text.includes(" ") && !text.startsWith("one of") ? `(${text})` : text;
  };
  if (typeof x === "string") return x ? name(x) : "…";
  const t = x.t || "restriction";
  if (t === "fixed") return x.words || "an expression kept as written";
  if (t === "and" || t === "or") return x.items.map(sub).join(t === "and" ? " and " : " or ");
  if (t === "not") return `not ${sub(x.item)}`;
  if (t === "oneOf") return "one of " + x.items.map((i) => (i.t === "iri" ? name(i.v) : i.v)).join(", ");
  if (t === "facets") return facetWords(x.base, x.facets.map((f) => [f.f, f.v.v]), name);
  if (isUnder(x)) return `a term under ${x.value ? name(x.value.v) : "…"}`;
  const p = !x.prop ? "…" : x.inverse ? `(inverse of ${name(x.prop)})` : name(x.prop);
  const value = x.value || "";
  if (x.how === "some") return `${p}: at least one ${value ? sub(value) : name(OWL("Thing"))}`;
  if (x.how === "only") return `${p}: only ${value ? sub(value) : name(OWL("Thing"))}`;
  if (x.how === "value") return `${p}: ${!value ? "…" : value.t === "iri" ? name(value.v) : value.v}`;
  if (x.how === "self") return `${p}: itself`;
  const words = { min: "at least", max: "at most", exactly: "exactly" }[x.how];
  return `${p}: ${words} ${x.n}${value && value !== OWL("Thing") ? ` ${sub(value)}` : ""}`;
}

/** Whether `x`, one of the rules or full definitions `all` of a class, says "only" about a property for which none of them asks for at least
 * one: then it is also true of something that has none, which people often don't expect. */
export function onlyAlone(x, all) {
  const parts = (y) => (y && y.t === "and" ? y.items : [y]);
  const same = (a, b) => a.prop === b.prop && !a.inverse === !b.inverse;
  const has = (r) => ["some", "value", "self"].includes(r.how) || (["min", "exactly"].includes(r.how) && Number(r.n) > 0);
  const every = all.flatMap(parts);
  return parts(x).some((r) => r && r.how === "only" && r.prop && r.value && !every.some((y) => y && y.how && same(y, r) && has(y)));
}

const FACET_WORDS = { minInclusive: "at least %", minExclusive: "more than %", maxInclusive: "at most %", maxExclusive: "less than %",
  length: "exactly % characters", minLength: "at least % characters", maxLength: "at most % characters", pattern: "matching %", langRange: "in language %" };
/** A kind of value with limits in words, as describe() puts it: "whole number (at least 18, less than 65)". */
export function facetWords(base, facets, name) {
  return `${name(base)} (${facets.map(([f, v]) => FACET_WORDS[f].replace("%", v)).join(", ")})`;
}

/** The class expression at `node` of store `g` in plain words: "has driver: at least one Driver", "Truck or Van".
 * `name(iri)` names a class or property; `value(literal)` a value. */
export function ruleWords(g, node, name, value = (x) => x.v) {
  if (node.t === "iri") return name(node.v);
  if (node.t === "lit") return value(node);
  const top = topOf(g, node);
  if (top) return `a term under ${name(top)}`;
  const sub = (n) => {
    const text = ruleWords(g, n, name, value);
    return n.t === "bnode" && text.includes(" ") && !text.startsWith("one of") && !g.value(n, OWL("onDatatype")) ? `(${text})` : text;
  };
  for (const [p, joiner] of [[OWL("intersectionOf"), " and "], [OWL("unionOf"), " or "]]) {
    const items = g.value(node, p);
    if (items) return g.list(items).map(sub).join(joiner);
  }
  const inverse = g.value(node, OWL("inverseOf"));
  if (inverse) return `the other direction of ${sub(inverse)}`;
  const c = g.value(node, OWL("complementOf")) || g.value(node, OWL("datatypeComplementOf"));
  if (c) return `not ${sub(c)}`;
  const base = g.value(node, OWL("onDatatype"));
  if (base) {
    const facets = g.list(g.value(node, OWL("withRestrictions"))).map((r) => g.about(r)[0])
      .filter(Boolean).map(([, p, o]) => [p.v.slice(NS.xsd.length), o.v]).filter(([f]) => f in FACET_WORDS);
    return facetWords(base.v, facets, name);
  }
  const one = g.value(node, OWL("oneOf"));
  if (one) return "one of " + g.list(one).map((m) => (m.t === "iri" ? name(m.v) : value(m))).join(", ");
  const prop = g.value(node, OWL("onProperty"));
  if (!prop) return "an unnamed class";
  const p = prop.t === "iri" ? name(prop.v) : `(inverse of ${name((g.value(prop, OWL("inverseOf")) || { v: "?" }).v)})`;
  const filler = g.value(node, OWL("onClass")) || g.value(node, OWL("onDataRange"));
  const of = filler ? ` ${sub(filler)}` : "";
  let x;
  if ((x = g.value(node, OWL("someValuesFrom")))) return `${p}: at least one ${sub(x)}`;
  if ((x = g.value(node, OWL("allValuesFrom")))) return `${p}: only ${sub(x)}`;
  if ((x = g.value(node, OWL("hasValue")))) return `${p}: ${x.t === "iri" ? name(x.v) : value(x)}`;
  if (g.value(node, OWL("hasSelf"))) return `${p}: itself`;
  for (const [preds, w] of [[["minCardinality", "minQualifiedCardinality"], "at least"], [["maxCardinality", "maxQualifiedCardinality"], "at most"], [["cardinality", "qualifiedCardinality"], "exactly"]]) {
    for (const q of preds) {
      const n = g.value(node, OWL(q));
      if (n) return `${p}: ${w} ${n.v}${of}`;
    }
  }
  return `${p}: (a restriction termloom can't put in words)`;
}

/** What is still missing in an expression, for people; "" when it is complete. */
export function incomplete(x) {
  if (typeof x === "string") return x ? "" : "Choose a class, or remove the empty part.";
  const t = x.t || "restriction";
  if (t === "fixed") return "";
  if (t === "and" || t === "or") {
    if (!x.items.length) return `Add something to "${t === "and" ? "all of" : "any of"}", or remove it.`;
    for (const i of x.items) { const m = incomplete(i); if (m) return m; }
    return "";
  }
  if (t === "not") return incomplete(x.item);
  if (t === "oneOf") return x.items.length ? "" : "Choose at least one individual for \"one of\".";
  if (t === "facets") {
    if (!x.base) return "Choose a kind of value for the limits.";
    if (!x.facets.length) return "Add a limit, or remove the limits.";
    return x.facets.some((f) => !f.v || f.v.v === "") ? "Give a value for each limit." : "";
  }
  if (!x.prop) return "Choose a property for this rule, or remove the rule.";
  if (!HOWS.includes(x.how)) return "Choose how many values this rule is about.";
  if (["min", "max", "exactly"].includes(x.how) && !(Number.isInteger(Number(x.n)) && Number(x.n) >= 0 && x.n !== "")) return "Give a number of 0 or more.";
  if (x.how === "value") return x.value && x.value.v !== "" ? "" : "Give the value.";
  return x.value && typeof x.value !== "string" ? incomplete(x.value) : "";
}

/** Every part of an expression, outermost first (fillers of rules included). */
export function partsOf(x) {
  if (!x || typeof x === "string") return x ? [x] : [];
  const t = x.t || "restriction";
  if (t === "and" || t === "or") return [x, ...x.items.flatMap(partsOf)];
  if (t === "not") return [x, ...partsOf(x.item)];
  if (t === "restriction") return [x, ...(x.how === "value" ? [] : partsOf(x.value))];
  return [x];
}

/** The restrictions in an expression, outermost first. */
export function restrictionsIn(x) {
  if (!x || typeof x === "string") return [];
  const t = x.t || "restriction";
  if (t === "and" || t === "or") return x.items.flatMap(restrictionsIn);
  if (t === "not") return restrictionsIn(x.item);
  if (t === "restriction") return [x, ...restrictionsIn(x.value)];
  return [];
}
