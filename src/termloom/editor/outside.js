// What another version of an ontology that the project uses read-only (external/) means for the project: what is gone,
// retired, renamed or described differently there, and which of the project's own things refer to it.
//
//   outsideChanges({before, after, was, now, files, prefixes, lang})   one entry for each ontology that is different
//   touchedText(t)                                                     "is gone. Used by: Launch town."
//
// Used by `termloom external update` and the pull request's summary (changes/outside.py), and by the Review room. Pure.
import { NS, compareStrings, iri, parse } from "./turtle.js";
import { Graph } from "./store.js";

const RDFS = (n) => NS.rdfs + n;
const SKOS = (n) => NS.skos + n;
const OWL = (n) => NS.owl + n;
const RDF_TYPE = NS.rdf + "type";
const SCHEMA = "https://schema.org/";
const NAMES = [SKOS("prefLabel"), RDFS("label")];
const TEXTS = [SKOS("definition"), RDFS("comment")];
const ABOVE = [RDFS("subClassOf"), RDFS("subPropertyOf"), SKOS("broader")];
const REPLACED = [NS.dcterms + "isReplacedBy", SCHEMA + "supersededBy"]; // "use this one instead"
const KINDS = new Map([[OWL("Class"), "class"], [RDFS("Class"), "class"], [SKOS("Concept"), "concept"], [OWL("ObjectProperty"), "object"],
  [OWL("DatatypeProperty"), "datatype"], [OWL("AnnotationProperty"), "annotation"], [NS.rdf + "Property", "property"]]);
const LEVELS = ["gone", "retired", "other"];
const named = (t) => t.t === "iri";

/** A graph of files: Turtle, or their triples when they are read already. */
const graphOf = (texts) => {
  const g = new Graph();
  for (const text of Object.values(texts)) {
    if (!text) continue;
    try { for (const t of typeof text === "string" ? parse(text).triples : text) g.add(t); } catch { /* validate says so */ }
  }
  return g;
};

/** The first text of `preds` in the language `lang`, else without a language, else any. */
function textOf(g, node, preds, lang) {
  for (const p of preds) {
    const all = g.objects(node, p).filter((o) => o.t === "lit");
    if (!all.length) continue;
    const pick = [lang, ""].map((l) => all.filter((o) => (o.lang || "") === l)).find((x) => x.length) || all;
    return pick.map((o) => o.v).sort(compareStrings)[0];
  }
  return "";
}

/** One version of all the outside ontologies together. An item is something with a type: a name alone is of something that an
 * earlier version had (files/external.py). */
class Version {
  constructor(texts, entries, lang) {
    this.g = graphOf(texts);
    this.entries = entries;
    this.lang = lang;
    this.items = new Map(); // IRI -> the namespace of its ontology
    this.kinds = new Map();
    for (const [s, p, o] of this.g.triples) {
      if (p.v !== RDF_TYPE || !named(s) || !KINDS.has(o.v)) continue;
      const e = this.entryFor(s.v);
      if (e) { this.items.set(s.v, e.namespace); if (!this.kinds.has(s.v)) this.kinds.set(s.v, KINDS.get(o.v)); }
    }
  }
  entryFor(v) {
    return this.entries.filter((e) => v.startsWith(e.namespace)).reduce((a, e) => (!a || e.namespace.length > a.namespace.length ? e : a), null);
  }
  name(v) { return textOf(this.g, iri(v), NAMES, this.lang) || (this.items.has(v) ? v.slice(this.items.get(v).length) : ""); }
  definition(v) { return textOf(this.g, iri(v), TEXTS, this.lang); }
  links(v, ...preds) { return [...new Set(preds.flatMap((p) => this.g.objects(iri(v), p)).filter(named).map((o) => o.v))].sort(compareStrings); }
  above(v) {
    const found = new Set(), todo = [v];
    while (todo.length) for (const p of this.links(todo.pop(), ...ABOVE)) if (!found.has(p)) { found.add(p); todo.push(p); }
    found.delete(v);
    return found;
  }
  retired(v) { return this.links(v, ...REPLACED).length > 0 || this.g.objects(iri(v), OWL("deprecated")).some((o) => o.v === "true" || o.v === "1"); }
}

/** What the project refers to in the outside ontologies: Map IRI -> Set of its own things that do. */
function usedBy(g, version) {
  const out = new Map();
  const owner = (node) => {
    const seen = new Set();
    while (node && node.t === "bnode" && !seen.has(node.v)) { seen.add(node.v); node = g.pointingTo(node)[0]?.[0]; }
    return node && named(node) ? node.v : "";
  };
  for (const [s, p, o] of g.triples) {
    for (const v of [p.v, named(o) ? o.v : ""]) {
      if (!v || !version.entryFor(v)) continue;
      const by = owner(s);
      if (by) (out.get(v) || out.set(v, new Set()).get(v)).add(by);
    }
  }
  return out;
}

/**
 * `before` and `after`: {path: Turtle} of all outside ontologies in both versions; `was` and `now`: their entries in
 * ontology.yaml ({prefix, namespace, title, version, file}); `files`: {path: Turtle, or triples} of the project, whose references count.
 * Returns, for each ontology that is in both: {title, file, before, after (versions), counts: {new, gone, retired}, touched:
 * [{iri, curie, name, level: "gone" | "retired" | "other", what: [in words], usedBy: [names], texts: [the definition before,
 * now] or null}]}. One whose own file is the same is only there when something that the project uses is different: an ontology
 * may say something about a class of another.
 */
export function outsideChanges({ before, after, was, now, files, prefixes = {}, lang = "en" }) {
  const a = new Version(before, was, lang), b = new Version(after, now, lang), own = graphOf(files), used = usedBy(own, b);
  const curie = (v) => {
    const [p, ns] = Object.entries(prefixes).filter(([, x]) => x && v.startsWith(x)).reduce((m, x) => (!m[1] || x[1].length > m[1].length ? x : m), ["", ""]);
    return ns ? `${p}:${v.slice(ns.length)}` : v;
  };
  const name = (v) => (b.items.has(v) ? b.name(v) : a.name(v)) || textOf(own, iri(v), NAMES, lang) || curie(v);
  const said = (v) => `${name(v)} (${curie(v)})`;
  const names = (list) => list.map(name).sort(compareStrings).join(", ");

  const instead = (v) => {
    const by = b.links(v, ...REPLACED).filter((x) => b.items.has(x));
    if (by.length) return `; use ${by.map(said).join(" or ")} instead`;
    const same = [...b.items].filter(([x, ns]) => x !== v && ns === a.items.get(v) && b.kinds.get(x) === a.kinds.get(v)
      && b.name(x).toLowerCase() === a.name(v).toLowerCase() && !b.retired(x));
    return same.length === 1 ? `; another one has that name now, ${curie(same[0][0])}: check that it means the same` : "";
  };
  const difference = (v, left) => {
    if (!b.items.has(v)) return { level: "gone", what: [`is gone${instead(v)}`], texts: null };
    const what = [], old = a.definition(v), text = b.definition(v), redefined = Boolean(old && text && old !== text);
    if (left) what.push(`is retired: it is still there, but its makers advise against using it${instead(v)}`);
    if (a.name(v) !== b.name(v)) what.push(`has another name now: ${b.name(v)}`);
    if (redefined) what.push("has another definition");
    if (a.kinds.get(v) !== b.kinds.get(v)) what.push("is another kind of thing now");
    else {
      const [x, y] = [a.above(v), b.above(v)], lost = [...x].filter((k) => !y.has(k)), more = [...y].filter((k) => !x.has(k));
      if (lost.length) what.push(`is no longer a kind of ${names(lost)}`);
      if (more.length) what.push(`is now also a kind of ${names(more)}`);
      for (const [words, ...preds] of [["domain (what it belongs to)", RDFS("domain"), SCHEMA + "domainIncludes"], ["range (what it links to)", RDFS("range"), SCHEMA + "rangeIncludes"]]) {
        const [p, q] = [a.links(v, ...preds), b.links(v, ...preds)];
        if (p.join(" ") !== q.join(" ")) what.push(`has another ${words}: ${names(p) || "anything"} → ${names(q) || "anything"}`);
      }
    }
    return what.length ? { level: left ? "retired" : "other", what, texts: redefined ? [old, text] : null } : null;
  };

  const out = [], done = new Set();
  for (const e of now) {
    const old = was.find((x) => x.namespace === e.namespace);
    if (!old || done.has(e.namespace)) continue;
    done.add(e.namespace);
    const mine = [a, b].map((x) => new Set([...x.items].filter(([, ns]) => ns === e.namespace).map(([v]) => v)));
    const left = new Set([...mine[1]].filter((v) => mine[0].has(v) && b.retired(v) && !a.retired(v)));
    const touched = [];
    for (const v of mine[0]) {
      if (!used.has(v)) continue;
      const d = difference(v, left.has(v));
      if (d) touched.push({ iri: v, curie: curie(v), name: a.name(v), ...d, usedBy: [...used.get(v)].map(name).sort((x, y) => compareStrings(x.toLowerCase(), y.toLowerCase())) });
    }
    touched.sort((x, y) => LEVELS.indexOf(x.level) - LEVELS.indexOf(y.level) || compareStrings(x.name.toLowerCase(), y.name.toLowerCase()) || compareStrings(x.iri, y.iri));
    if (!touched.length && (old.version || "") === (e.version || "") && now.filter((x) => x.namespace === e.namespace).every((x) => (before[x.file] ?? null) === (after[x.file] ?? null))) continue;
    out.push({ title: e.title || e.prefix, file: e.file, before: old.version || "", after: e.version || "",
      counts: { new: [...mine[1]].filter((v) => !mine[0].has(v)).length, gone: [...mine[0]].filter((v) => !mine[1].has(v)).length, retired: left.size }, touched });
  }
  return out;
}

/** "16 new, 62 gone", of everything in the ontology. */
export function countsText(counts) {
  const words = { new: "new", gone: "gone", retired: "newly retired" };
  return Object.entries(words).filter(([k]) => counts[k]).map(([k, w]) => `${counts[k].toLocaleString("en")} ${w}`).join(", ") || "nothing new, gone or retired";
}

/** What is different about something that the project uses, after its name. */
export function touchedText(t) {
  const n = t.usedBy.length;
  return `${t.what.join(". It ")}. Used by: ${t.usedBy.slice(0, 5).join(", ")}${n > 5 ? ` and ${n - 5} more` : ""}.`;
}

/** The same with its words, for Python: each change has `counted`, and each thing `text`. */
export function outsideInWords(asked) {
  return outsideChanges(asked).map((c) => ({ ...c, counted: countsText(c.counts), touched: c.touched.map((t) => ({ ...t, text: touchedText(t) })) }));
}
