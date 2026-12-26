// Finding the same thing in another vocabulary: the external ontologies kept in the project (no outside
// service involved), and, only if the project switched them on (lookups in ontology.yaml), Wikidata and
// Skosmos vocabularies. Those receive the name being looked up, and only when someone clicks.

import { NS, iri } from "./turtle.js";

const SKOS = (n) => NS.skos + n;
export const MATCH_KINDS = [
  ["exactMatch", "Same as"], ["closeMatch", "Close match"], ["broadMatch", "Broader match"],
  ["narrowMatch", "Narrower match"], ["relatedMatch", "Related match"],
].map(([k, label]) => ({ iri: SKOS(k), key: k, label }));
const MATCH_IRIS = new Set(MATCH_KINDS.map((k) => k.iri));

/** Where terms can be looked up: [{ id, title, kind: local|wikidata|skosmos, outside, ... }]. */
export function lookupSources(S, O) {
  const out = [];
  const counts = new Map();
  for (const e of (O.external || new Map()).values()) if (e.kind === "concept" || e.kind === "class") counts.set(e.source, (counts.get(e.source) || 0) + 1);
  for (const e of S.external || []) {
    if (counts.get(e.prefix)) out.push({ id: e.prefix, title: e.title || e.prefix, kind: "local", outside: false, prefix: e.prefix });
  }
  const lk = S.lookups || {};
  if (lk.wikidata) out.push({ id: "wikidata", title: "Wikidata", kind: "wikidata", outside: true });
  for (const v of lk.vocabularies || []) {
    out.push({ id: `skosmos:${v.vocab}`, title: v.title || v.vocab, kind: "skosmos", outside: true, url: v.url, vocab: v.vocab, lang: v.lang || "" });
  }
  return out;
}

const norm = (s) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const singular = (w) => (w.length > 3 && w.endsWith("ies") ? w.slice(0, -3) + "y" : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
const words = (s) => norm(s).split(" ").filter(Boolean).map(singular);

/** How well `candidate` fits `name`: 0 (the same) to 1 (nothing in common). */
export function nameDistance(name, candidate) {
  const a = words(name), b = words(candidate);
  if (!a.length || !b.length) return 1;
  if (a.join(" ") === b.join(" ")) return 0;
  // Identifiers like "DeliveryNote": split camel case too.
  const split = (s) => words(s.replace(/([a-z])([A-Z])/g, "$1 $2"));
  if (split(name).join(" ") === split(candidate).join(" ")) return 0.05;
  const A = new Set(split(name)), Bs = new Set(split(candidate));
  const shared = [...A].filter((w) => Bs.has(w)).length;
  if (!shared) return 1;
  // Mostly: how much of the name the candidate covers; a little: how much of the candidate is the name.
  return 1 - (0.6 * shared) / A.size - (0.3 * shared) / Bs.size;
}

/** Items of external ontology `prefix` named like `names` (best first): [{ iri, label, description, score }]. */
export function suggestLocal(O, prefix, names, { limit = 5, max = 0.5 } = {}) {
  const hits = [];
  for (const e of (O.external || new Map()).values()) {
    if (e.source !== prefix || (e.kind !== "concept" && e.kind !== "class")) continue;
    const id = e.iri.split(/[/#]/).pop();
    const d = Math.min(...names.flatMap((n) => [nameDistance(n, e.label), nameDistance(n, id)]));
    if (d <= max) hits.push({ iri: e.iri, label: e.label, ...(e.code ? { id: e.code } : {}), description: e.definition, score: d, kind: e.kind });
  }
  hits.sort((x, y) => x.score - y.score || (x.label < y.label ? -1 : x.label > y.label ? 1 : 0));
  return hits.slice(0, limit);
}

function textIn(v, lang) {
  // Skosmos JSON-LD: "x", { lang, value }, { "@language", "@value" }, or a list of those.
  const list = (Array.isArray(v) ? v : v === undefined ? [] : [v]).map((x) => (typeof x === "string" ? { lang: "", value: x } : { lang: x.lang || x["@language"] || "", value: x.value || x["@value"] || "" }));
  return (list.find((x) => x.lang === lang) || list.find((x) => !x.lang) || list[0] || {}).value || "";
}

/** Look `name` up in an outside source, best fitting names first. `fetchFn` is fetch (a stand-in in tests). */
export async function lookupOutside(source, name, lang, fetchFn = fetch) {
  const found = await ask(source, name, lang, fetchFn);
  return found.map((x, i) => [x, i]).sort((a, b) => a[0].score - b[0].score || a[1] - b[1]).map(([x]) => x);
}

async function ask(source, name, lang, fetchFn) {
  const q = name.trim();
  if (!q) return [];
  if (source.kind === "wikidata") {
    const url = "https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&origin=*&type=item&limit=8"
      + `&language=${encodeURIComponent(lang)}&uselang=${encodeURIComponent(lang)}&search=${encodeURIComponent(q)}`;
    const r = await fetchFn(url);
    if (!r.ok) throw new Error(`Wikidata answered ${r.status}`);
    const data = await r.json();
    return (data.search || []).map((x) => ({ iri: x.concepturi || `http://www.wikidata.org/entity/${x.id}`, label: x.label || x.id,
      description: x.description || "", id: x.id, score: nameDistance(q, x.label || "") }));
  }
  if (source.kind === "skosmos") {
    const l = source.lang || lang;
    const base = source.url;
    const r = await fetchFn(`${base}${encodeURIComponent(source.vocab)}/search?query=${encodeURIComponent(q + "*")}&lang=${encodeURIComponent(l)}&unique=true&maxhits=8`);
    if (!r.ok) throw new Error(`${source.title} answered ${r.status}`);
    const data = await r.json();
    const results = (data.results || []).slice(0, 8).map((x) => ({ iri: x.uri, label: x.prefLabel || x.altLabel || x.uri, description: "", score: nameDistance(q, x.prefLabel || "") }));
    // Definitions: one more request for each of the first few.
    await Promise.all(results.slice(0, 5).map(async (x) => {
      try {
        const d = await fetchFn(`${base}${encodeURIComponent(source.vocab)}/data?uri=${encodeURIComponent(x.iri)}&format=application/ld%2Bjson`);
        if (!d.ok) return;
        const doc = await d.json();
        const node = (doc.graph || doc["@graph"] || []).find((n) => n.uri === x.iri || n["@id"] === x.iri) || {};
        x.description = textIn(node["skos:definition"] || node.definition, l) || textIn(node["skos:scopeNote"] || node.scopeNote, l);
      } catch (e) { /* a definition is a bonus */ }
    }));
    return results;
  }
  return [];
}

/** The term's links to other vocabularies: [{ kind, target }] (skos:exactMatch and friends). */
export function matchesOf(V, termIri) {
  const t = V.terms.get(termIri);
  const f = t && V.files.get(t.path);
  if (!f) return [];
  return f.triples.filter(([s, p, o]) => s.v === termIri && MATCH_IRIS.has(p.v) && o.t === "iri").map(([, p, o]) => ({ kind: p.v, target: o.v }));
}

/** File changes adding and removing links: `adds`/`removes`: [{ term, kind, target }]. Each term keeps
 * everything else; a link that is there already isn't added twice. Returns { changes, terms }. */
export function mappingPlan(V, adds, removes = []) {
  const byTerm = new Map();
  for (const [list, op] of [[adds, "add"], [removes, "remove"]]) {
    for (const x of list) {
      if (!byTerm.has(x.term)) byTerm.set(x.term, []);
      byTerm.get(x.term).push({ ...x, op });
    }
  }
  const files = new Map();
  const terms = [];
  for (const [term, ops] of byTerm) {
    const t = V.terms.get(term);
    if (!t) continue;
    const f = V.files.get(t.path);
    if (!f || f.error) continue;
    let triples = files.get(t.path) || [...f.triples];
    for (const o of ops) {
      const same = ([s, p, x]) => s.v === term && p.v === o.kind && x.t === "iri" && x.v === o.target;
      if (o.op === "remove") triples = triples.filter((tr) => !same(tr));
      else if (!triples.some(same)) triples.push([iri(term), iri(o.kind), iri(o.target)]);
    }
    files.set(t.path, triples);
    terms.push(term);
  }
  const changes = [];
  for (const [path, triples] of files) {
    const f = V.files.get(path);
    const text = V.write(triples, f.prefixes);
    if (text !== f.text && text !== V.write(f.triples, f.prefixes)) changes.push({ path, text });
  }
  return { changes, terms };
}
