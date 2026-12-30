// Canonical Turtle for the browser editor: a parser for the Turtle that `termloom check --fix` writes, and a
// serializer that produces exactly the same bytes as termloom's Python formatter (src/termloom/files/turtle.py),
// so files saved from the browser pass the format check. The two are tested against each other.
//
// Terms: { t: "iri", v }, { t: "lit", v, lang?, dt? } or { t: "bnode", v }. A graph is a list of
// [subject, predicate, object]. Blank nodes get ids that are unique in this page, so triples of different
// files never share one by accident.

export const NS = {
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  rdfs: "http://www.w3.org/2000/01/rdf-schema#",
  xsd: "http://www.w3.org/2001/XMLSchema#",
  skos: "http://www.w3.org/2004/02/skos/core#",
  owl: "http://www.w3.org/2002/07/owl#",
  dcterms: "http://purl.org/dc/terms/",
  adms: "http://www.w3.org/ns/adms#",
  sh: "http://www.w3.org/ns/shacl#",
  dcat: "http://www.w3.org/ns/dcat#",
  cmnsav: "https://www.omg.org/spec/Commons/AnnotationVocabulary/",
};
const RDF_TYPE = NS.rdf + "type";
const RDF_FIRST = NS.rdf + "first";
const RDF_REST = NS.rdf + "rest";
const RDF_NIL = NS.rdf + "nil";
const XSD = (n) => NS.xsd + n;

const named = new Map();
/** The term for IRI `v`. There is one object per IRI, shared by every file and graph, which keeps big
 * vocabularies small in memory: terms are never changed in place. */
export const iri = (v) => {
  let t = named.get(v);
  if (!t) named.set(v, (t = { t: "iri", v }));
  return t;
};
export const lit = (v, lang = "", dt = "") => (lang ? (dt ? { t: "lit", v, lang, dt } : { t: "lit", v, lang }) : dt ? { t: "lit", v, dt: iri(dt).v } : { t: "lit", v });
const locals = new Map(); // namespace -> local name -> term: prefixed names without building the IRI each time
function localIri(ns, local) {
  let m = locals.get(ns);
  if (!m) locals.set(ns, (m = new Map()));
  let t = m.get(local);
  if (!t) m.set(local, (t = iri(ns + local)));
  return t;
}
let bnodeCount = 0;
/** A new blank node. */
export const bnode = () => ({ t: "bnode", v: "g" + ++bnodeCount });

export class TurtleError extends Error {}

// -- parsing ----------------------------------------------------------------------------------------

/** `ref` resolved against `base` (RFC 3986, section 5.2), without normalising either, as rdflib does. */
export function resolveIri(ref, base) {
  if (!base || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(ref)) return ref;
  const m = /^([A-Za-z][A-Za-z0-9+.-]*:)?(\/\/[^/?#]*)?([^?#]*)(\?[^#]*)?(#.*)?$/.exec(base);
  const [, scheme = "", authority = "", path = "", query = ""] = m || [];
  if (ref === "") return scheme + authority + path + query;
  if (ref.startsWith("#")) return scheme + authority + path + query + ref;
  if (ref.startsWith("//")) return scheme + removeDots(ref);
  if (ref.startsWith("?")) return scheme + authority + path + ref;
  const [refPath, rest = ""] = /^([^?#]*)(.*)$/.exec(ref).slice(1);
  if (refPath.startsWith("/")) return scheme + authority + removeDots(refPath) + rest;
  const dir = authority && !path ? "/" : path.slice(0, path.lastIndexOf("/") + 1);
  return scheme + authority + removeDots(dir + refPath) + rest;
}

function removeDots(path) {
  const out = [];
  const parts = path.split("/");
  parts.forEach((seg, k) => {
    const last = k === parts.length - 1;
    if (seg === ".") { if (last) out.push(""); return; }
    if (seg === "..") { if (out.length > 1 || (out.length === 1 && out[0] !== "")) out.pop(); if (last) out.push(""); return; }
    out.push(seg);
  });
  return out.join("/");
}

const ESCAPES = { t: "\t", b: "\b", n: "\n", r: "\r", f: "\f", '"': '"', "'": "'", "\\": "\\" };

const PNAME = /([A-Za-z][A-Za-z0-9_.-]*)?:((?:[A-Za-z0-9_\-:%·-￿]|\\[\\_~.\-!$&'()*+,;=/?#@%]|\.(?=[A-Za-z0-9_\-:%·-￿]))*)/uy;

export function parse(text) {
  const prefixes = {};
  const triples = [];
  const labelled = new Map(); // _:label -> blank node
  let base = "";
  let i = 0;
  const n = text.length;

  const fail = (msg) => {
    const line = text.slice(0, i).split("\n").length;
    throw new TurtleError(`${msg} (line ${line})`);
  };
  function skip() {
    for (;;) {
      for (; i < n; i++) {
        const c = text.charCodeAt(i);
        if (c !== 32 && c !== 10 && c !== 9 && c !== 13 && !((c > 127 || c === 11 || c === 12) && /\s/.test(text[i]))) break;
      }
      if (text[i] === "#") { while (i < n && text[i] !== "\n") i++; continue; }
      return;
    }
  }
  function expect(ch) {
    skip();
    if (text[i] !== ch) fail(`Expected "${ch}"`);
    i++;
  }
  function iriRef() {
    const end = text.indexOf(">", i);
    if (end < 0) fail("Unclosed <IRI>");
    const v = resolveIri(unescapeUchar(text.slice(i + 1, end)), base);
    i = end + 1;
    return v;
  }
  function unescapeUchar(s) {
    return s.replace(/\\u([0-9A-Fa-f]{4})|\\U([0-9A-Fa-f]{8})/g, (_, a, b) => String.fromCodePoint(parseInt(a || b, 16)));
  }
  function pname() {
    PNAME.lastIndex = i;
    const m = PNAME.exec(text);
    if (!m) fail("Expected a term");
    const p = m[1] || "";
    if (!(p in prefixes)) fail(`Unknown prefix "${p}:"`);
    i += m[0].length;
    return m[2].includes("\\") ? iri(prefixes[p] + m[2].replace(/\\(.)/g, "$1")) : localIri(prefixes[p], m[2]);
  }
  function string() {
    const q = text[i];
    const long = text.startsWith(q.repeat(3), i);
    i += long ? 3 : 1;
    // Runs without escapes are copied whole: a string built a character at a time takes far more memory.
    let out = "";
    let from = i;
    for (;;) {
      if (i >= n) fail("Unclosed string");
      const c = text[i];
      if (c === "\\") {
        out += text.slice(from, i);
        const e = text[i + 1];
        if (e === "u" || e === "U") {
          const len = e === "u" ? 4 : 8;
          const hex = text.slice(i + 2, i + 2 + len);
          if (!/^[0-9A-Fa-f]+$/.test(hex) || hex.length !== len) fail("Bad \\u escape");
          out += String.fromCodePoint(parseInt(hex, 16));
          i += 2 + len;
        } else if (e in ESCAPES) {
          out += ESCAPES[e];
          i += 2;
        } else fail("Bad escape");
        from = i;
        continue;
      }
      if (long ? text.startsWith(q.repeat(3), i) && text[i + 3] !== q : c === q) {
        out += text.slice(from, i);
        i += long ? 3 : 1;
        return out;
      }
      if (!long && (c === "\n" || c === "\r")) fail("Line break in a short string");
      i++;
    }
  }
  function term(allowLiteral) {
    skip();
    const c = text[i];
    if (c === "<") return iri(iriRef());
    if (c === "[") {
      i++;
      const b = bnode();
      skip();
      if (text[i] !== "]") predicateObjects(b);
      expect("]");
      return b;
    }
    if (c === "(") {
      i++;
      const items = [];
      for (;;) {
        skip();
        if (text[i] === ")") { i++; break; }
        if (i >= n) fail("Unclosed (");
        items.push(term(true));
      }
      if (!items.length) return iri(RDF_NIL);
      const nodes = items.map(() => bnode());
      nodes.forEach((node, k) => {
        triples.push([node, iri(RDF_FIRST), items[k]]);
        triples.push([node, iri(RDF_REST), k + 1 < nodes.length ? nodes[k + 1] : iri(RDF_NIL)]);
      });
      return nodes[0];
    }
    if (text.startsWith("_:", i)) {
      const m = /^_:([A-Za-z0-9_](?:[A-Za-z0-9_.-]*[A-Za-z0-9_-])?)/.exec(text.slice(i));
      if (!m) fail("Bad blank node label");
      i += m[0].length;
      if (!labelled.has(m[1])) labelled.set(m[1], bnode());
      return labelled.get(m[1]);
    }
    if (allowLiteral && (c === '"' || c === "'")) {
      const v = string();
      if (text[i] === "@") {
        const m = /^@([A-Za-z]+(?:-[A-Za-z0-9]+)*)/.exec(text.slice(i));
        if (!m) fail("Bad language tag");
        i += m[0].length;
        return lit(v, m[1]);
      }
      if (text.startsWith("^^", i)) {
        i += 2;
        const dt = text[i] === "<" ? iriRef() : pname().v;
        return dt === XSD("string") ? lit(v) : lit(v, "", dt);
      }
      return lit(v);
    }
    if (allowLiteral) {
      const m = /^[+-]?(?:\d+\.\d*[eE][+-]?\d+|\.?\d+[eE][+-]?\d+|\d*\.\d+|\d+)/.exec(text.slice(i));
      if (m) {
        i += m[0].length;
        const s = m[0];
        if (/[eE]/.test(s)) return lit(s, "", XSD("double"));
        if (s.includes(".")) return lit(s, "", XSD("decimal"));
        return lit(s, "", XSD("integer"));
      }
      const b = /^(true|false)(?![A-Za-z0-9_:-])/.exec(text.slice(i));
      if (b) { i += b[0].length; return lit(b[1], "", XSD("boolean")); }
    }
    return pname();
  }
  for (;;) {
    skip();
    if (i >= n) break;
    const dir = /^(@prefix|PREFIX|prefix)\b/.exec(text.slice(i));
    if (dir) {
      i += dir[0].length;
      skip();
      const m = /^([A-Za-z][A-Za-z0-9_.-]*)?:/.exec(text.slice(i));
      if (!m) fail("Bad prefix");
      i += m[0].length;
      skip();
      if (text[i] !== "<") fail("Expected <IRI>");
      prefixes[m[1] || ""] = iriRef();
      if (dir[1] === "@prefix") expect(".");
      continue;
    }
    const baseDir = /^(@base|BASE|base)\b/.exec(text.slice(i));
    if (baseDir) {
      i += baseDir[0].length;
      skip();
      if (text[i] !== "<") fail("Expected <IRI>");
      base = iriRef();
      if (baseDir[1] === "@base") expect(".");
      continue;
    }
    const anonymous = text[i] === "[";
    const s = term(false);
    skip();
    if (!(anonymous && text[i] === ".")) predicateObjects(s); // "[ ... ] ." needs no more
    expect(".");
  }
  return { prefixes, triples: dedupe(triples) };

  function predicateObjects(s) {
    for (;;) {
      skip();
      let p;
      if (text[i] === "a" && /[\s<"'_\[(]/.test(text[i + 1] || "")) { i++; p = iri(RDF_TYPE); } else p = term(false);
      for (;;) {
        triples.push([s, p, term(true)]);
        skip();
        if (text[i] === ",") { i++; continue; }
        break;
      }
      skip();
      if (text[i] === ";") {
        while (text[i] === ";") { i++; skip(); }
        if (text[i] === "." || text[i] === "]") return;
        continue;
      }
      return;
    }
  }
}

// An IRI's key is the IRI itself (it can't start with "_:" or a quote), so that keys cost nothing.
function key(term) {
  if (term.t === "iri") return term.v;
  if (term.t === "bnode") return "_:" + term.v;
  return `"${term.v}"@${term.lang || ""}^${term.dt || ""}`;
}

export function termKey(term) {
  return key(term);
}

export function dedupe(triples) {
  const seen = new Map(); // subject key -> predicate -> object keys
  return triples.filter(([s, p, o]) => {
    const a = key(s);
    let byP = seen.get(a);
    if (!byP) seen.set(a, (byP = new Map()));
    let os = byP.get(p.v);
    if (!os) byP.set(p.v, (os = new Set()));
    const k = key(o);
    if (os.has(k)) return false;
    os.add(k);
    return true;
  });
}

// -- serializing ------------------------------------------------------------------------------------

const INDENT = "    ";
const s_ = NS.skos, r_ = NS.rdfs, d_ = NS.dcterms, o_ = NS.owl, sh_ = NS.sh;
export const PREDICATE_ORDER = [
  RDF_TYPE, s_ + "prefLabel", r_ + "label", d_ + "title", s_ + "altLabel", s_ + "hiddenLabel", s_ + "definition", NS.cmnsav + "directSource", NS.cmnsav + "adaptedFrom", d_ + "source",
  d_ + "description", r_ + "comment", s_ + "scopeNote", NS.cmnsav + "usageNote", s_ + "example", s_ + "broader", r_ + "subClassOf",
  s_ + "narrower", s_ + "related", s_ + "topConceptOf", s_ + "hasTopConcept", s_ + "inScheme", s_ + "exactMatch",
  s_ + "closeMatch", s_ + "broadMatch", s_ + "narrowMatch", s_ + "relatedMatch", r_ + "seeAlso", NS.adms + "status",
  o_ + "deprecated", d_ + "isReplacedBy", s_ + "notation", s_ + "note", s_ + "editorialNote", s_ + "changeNote",
  s_ + "historyNote", d_ + "creator", d_ + "contributor", NS.dcat + "contactPoint", d_ + "created", d_ + "modified", sh_ + "targetClass",
  sh_ + "path", sh_ + "name", sh_ + "description",
];
const PRED_RANK = new Map(PREDICATE_ORDER.map((p, i) => [p, i]));
const HEADER_TYPES = new Map([[o_ + "Ontology", 0], [s_ + "ConceptScheme", 1]]);
const PN_LOCAL = /^(?:[A-Za-z0-9_](?:[A-Za-z0-9_.\-]*[A-Za-z0-9_\-])?)?$/;
const INTEGER = /^[+-]?\d+$/;
const DECIMAL = /^[+-]?\d*\.\d+$/;

// Python compares strings by code point; JavaScript by UTF-16 unit. Same order except for
// characters above U+FFFF, which this mapping puts after U+E000-U+FFFF, as Python does.
function unit(c) {
  return c >= 0xe000 ? c - 0x800 : c >= 0xd800 ? c + 0x2000 : c;
}
export function compareStrings(a, b) {
  const len = Math.min(a.length, b.length);
  for (let k = 0; k < len; k++) {
    const x = a.charCodeAt(k), y = b.charCodeAt(k);
    if (x !== y) return unit(x) - unit(y);
  }
  return a.length - b.length;
}
function compareKeys(a, b) {
  for (let k = 0; k < Math.min(a.length, b.length); k++) {
    const x = a[k], y = b[k];
    const c = typeof x === "number" ? x - y : compareStrings(x, y);
    if (c) return c;
  }
  return a.length - b.length;
}

function escape(text, long) {
  text = text.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  if (!long) text = text.replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t");
  return text;
}
function quote(lex) {
  return lex.includes("\n") ? '"""' + escape(lex, true) + '"""' : '"' + escape(lex, false) + '"';
}

/** Canonical Turtle for `triples`, using `prefixes` ({name: namespace}) and the project's `languages`.
 * A port of termloom's Python writer (src/termloom/files/turtle.py), blank nodes included: the same graph gives
 * the same bytes. Keep the two in step; tests/test_editor.py compares them on every file of the demo. */
export function serialize(triples, prefixes, languages = []) {
  triples = dedupe(triples);
  if (!triples.length) return "";
  const pfx = Object.entries(prefixes).sort((a, b) => (b[1].length - a[1].length) || compareStrings(a[0], b[0]));
  let used = new Set();
  let labels = new Map(); // blank node id -> _:bN, for blank nodes that can't be written inline
  const langRank = new Map(languages.map((l, k) => [l, k]));

  const name = (v, record = true) => {
    for (const [p, ns] of pfx) {
      if (v.startsWith(ns)) {
        const local = v.slice(ns.length);
        if (PN_LOCAL.test(local)) {
          if (record) used.add(p);
          return `${p}:${local}`;
        }
      }
    }
    return `<${v}>`;
  };
  const render = (o) => {
    if (o.t === "iri") return name(o.v);
    const lex = o.v, dt = o.dt || "";
    if (o.lang) return quote(lex) + "@" + o.lang;
    if (!dt || dt === XSD("string")) return quote(lex);
    if (dt === XSD("boolean") && (lex === "true" || lex === "false")) return lex;
    if (dt === XSD("integer") && INTEGER.test(lex)) return lex;
    if (dt === XSD("decimal") && DECIMAL.test(lex)) return lex;
    return quote(lex) + "^^" + name(dt);
  };

  const bySubject = new Map(); // key -> { term, preds: Map(predicate -> objects) }
  const refs = new Map(); // blank node id -> times it is an object
  for (const [s, p, o] of triples) {
    if (s.t === "lit" || p.t !== "iri") throw new TurtleError("Only IRIs and blank nodes can be subjects, and only IRIs predicates.");
    const k = key(s);
    if (!bySubject.has(k)) bySubject.set(k, { term: s, preds: new Map() });
    const preds = bySubject.get(k).preds;
    if (!preds.has(p.v)) preds.set(p.v, []);
    preds.get(p.v).push(o);
    if (o.t === "bnode") refs.set(o.v, (refs.get(o.v) || 0) + 1);
  }
  const predsOf = (t) => (bySubject.get(key(t)) || { preds: new Map() }).preds;
  const inlinable = (b) => refs.get(b.v) === 1;
  const label = (b) => {
    if (!labels.has(b.v)) labels.set(b.v, `_:b${labels.size}`);
    return labels.get(b.v);
  };
  const saved = (fn) => {
    const u = new Set(used), l = new Map(labels);
    const out = fn();
    used = u;
    labels = l;
    return out;
  };

  // The items, if `b` heads a well-formed RDF list that can be written inline as ( ... ).
  const asList = (b) => {
    const items = [];
    const seen = new Set();
    let node = b;
    while (!(node.t === "iri" && node.v === RDF_NIL)) {
      if (node.t !== "bnode" || seen.has(node.v)) return null;
      seen.add(node.v);
      const preds = predsOf(node);
      const pairs = [...preds.entries()].flatMap(([p, os]) => os.map(() => p)).sort(compareStrings);
      if (pairs.length !== 2 || pairs[0] !== RDF_FIRST || pairs[1] !== RDF_REST) return null;
      if (node.v !== b.v && refs.get(node.v) !== 1) return null;
      items.push(preds.get(RDF_FIRST)[0]);
      node = preds.get(RDF_REST)[0];
    }
    return items;
  };
  const obj = (o, indent, stack) => {
    if (o.t !== "bnode") return render(o);
    if (stack.has(o.v) || !inlinable(o)) return label(o);
    const inner = new Set(stack).add(o.v);
    const items = asList(o);
    if (items) return collection(items, indent, inner);
    const body = predicateLines(o, indent + 1, inner);
    if (!body.length) return "[]";
    return "[\n" + body.join(" ;\n") + "\n" + INDENT.repeat(indent) + "]";
  };
  const collection = (items, indent, stack) => {
    if (!items.length) return "()";
    if (!items.some((x) => x.t === "bnode")) return "( " + items.map((x) => obj(x, indent, stack)).join(" ") + " )";
    const pad = INDENT.repeat(indent + 1);
    return "(\n" + items.map((x) => pad + obj(x, indent + 1, stack)).join("\n") + "\n" + INDENT.repeat(indent) + ")";
  };
  const objectKey = (o, rendered) => {
    if (o.t === "iri") return [0, 0, rendered];
    if (o.t === "bnode") return [2, 0, rendered];
    const lang = o.lang || "";
    return [1, langRank.has(lang) ? langRank.get(lang) : langRank.size, lang + "\x00" + rendered];
  };
  // Sort on a stable rendering (indent 0, labels and prefixes as they are), then render in place.
  const probe = (o, stack) => (o.t === "bnode" ? saved(() => obj(o, 0, stack)) : obj(o, 0, stack));
  const pkey = (p) => [PRED_RANK.has(p) ? PRED_RANK.get(p) : PRED_RANK.size, name(p, false)];
  const predicateLines = (s, indent, stack) => {
    const pad = INDENT.repeat(indent);
    const preds = predsOf(s);
    const lines = [];
    for (const p of [...preds.keys()].sort((a, b) => compareKeys(pkey(a), pkey(b)))) {
      const verb = p === RDF_TYPE ? "a" : name(p);
      const keyed = preds.get(p).map((o) => ({ o, k: objectKey(o, probe(o, stack)) }));
      keyed.sort((a, b) => compareKeys(a.k, b.k));
      const first = obj(keyed[0].o, indent, stack);
      const rest = keyed.slice(1).map((x) => pad + INDENT + obj(x.o, indent + 1, stack));
      lines.push(pad + verb + " " + [first, ...rest].join(",\n"));
    }
    return lines;
  };
  const subjectKey = (s) => {
    const types = (predsOf(s).get(RDF_TYPE) || []).filter((o) => o.t === "iri").map((o) => o.v);
    const rank = Math.min(9, ...types.map((t) => (HEADER_TYPES.has(t) ? HEADER_TYPES.get(t) : 9)));
    if (s.t === "bnode") return [rank, 1, saved(() => predicateLines(s, 1, new Set([s.v])).join("\n"))];
    return [rank, 0, s.v];
  };

  const top = [...bySubject.values()].map((x) => x.term).filter((s) => !(s.t === "bnode" && inlinable(s)));
  const keyed = top.map((s) => ({ s, k: subjectKey(s) })).sort((a, b) => compareKeys(a.k, b.k));
  const blocks = keyed.map(({ s }) => {
    const head = s.t === "iri" ? name(s.v) : label(s);
    return head + "\n" + predicateLines(s, 1, new Set([s.v])).join(" ;\n") + " .\n";
  });
  const header = Object.entries(prefixes)
    .sort((a, b) => compareStrings(a[0], b[0]) || compareStrings(a[1], b[1]))
    .filter(([p]) => used.has(p))
    .map(([p, ns]) => `@prefix ${p}: <${ns}> .\n`).join("");
  return header + (header && blocks.length ? "\n" : "") + blocks.join("\n");
}

/** Prefixes for writing a file, as `termloom check --fix` chooses them: the project's, plus the file's own others. */
export function prefixesFor(projectPrefixes, filePrefixes = {}) {
  const out = { ...projectPrefixes };
  const known = new Set(Object.values(out));
  for (const [p, ns] of Object.entries(filePrefixes)) {
    if (p && !(p in out) && !known.has(ns)) out[p] = ns;
  }
  return out;
}

/** Re-format a Turtle text the way `termloom check --fix` would. */
export function format(text, projectPrefixes, languages) {
  const { prefixes, triples } = parse(text);
  return serialize(triples, prefixesFor(projectPrefixes, prefixes), languages);
}

/**
 * Triples as JSON-LD (an object): one node per subject in "@graph", with the prefixes in use as the
 * "@context", IRIs in their short form where a prefix fits, and blank nodes as "_:<id>".
 */
export function toJsonLd(triples, prefixes = {}) {
  const used = {};
  const byLength = Object.entries(prefixes).sort((a, b) => b[1].length - a[1].length);
  const short = (v) => {
    for (const [p, ns] of byLength) {
      const local = v.slice(ns.length);
      if (p && v.startsWith(ns) && /^[A-Za-z_][\w.-]*$/.test(local) && !local.endsWith(".")) { used[p] = ns; return `${p}:${local}`; }
    }
    return v;
  };
  const blanks = new Map(); // blank nodes by their order in the file, not the parser's count across files
  const id = (term) => {
    if (term.t !== "bnode") return short(term.v);
    if (!blanks.has(term.v)) blanks.set(term.v, `_:b${blanks.size}`);
    return blanks.get(term.v);
  };
  const nodes = new Map();
  for (const [s, p, o] of triples) {
    const key = id(s);
    if (!nodes.has(key)) nodes.set(key, { "@id": key });
    const node = nodes.get(key);
    let prop, value;
    if (p.v === NS.rdf + "type" && o.t !== "lit") { prop = "@type"; value = id(o); }
    else {
      prop = short(p.v);
      value = o.t === "lit" ? (o.lang ? { "@value": o.v, "@language": o.lang } : o.dt ? { "@value": o.v, "@type": short(o.dt) } : o.v) : { "@id": id(o) };
    }
    node[prop] = node[prop] === undefined ? value : [].concat(node[prop], [value]);
  }
  return { "@context": Object.fromEntries(Object.entries(used).sort()), "@graph": [...nodes.values()] };
}
