// A value that exists twice, as an individual and as a term, made one: the term is the value (values.js). What used the
// individual uses the term, its names become other names of the term, and the individual goes. An individual that others
// may use already stays in its file, retired and replaced by the term, as an old identifier does (bulk.js renamePlan).
// Gives the changes for one commit, and what a person has to know first. Saves nothing itself.

import { writable } from "./bulk.js";
import { Edits } from "./edits.js";
import { closureOf } from "./model.js";
import { NS, iri, lit, termKey } from "./turtle.js";
import { valueIndex } from "./values.js";

const LINK = NS.dcterms + "subject";
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const isRetired = (x) => ["deprecated", "withdrawn"].includes(x.status);

/** The term with the name of individual `v`: the one it is linked to, else the only one with one of its names, else "". */
export function termFor(V, O, v) {
  const item = O.items.get(v);
  const linked = O.g.objects(iri(v), LINK).find((o) => V.terms.has(o.v));
  if (linked) return linked.v;
  return termNamed(V, Object.values(item.labels));
}

/** The only term in use that has one of these names, or "". */
export function termNamed(V, names) {
  const found = [...V.terms.values()].filter((t) => !isRetired(t) && Object.values(t.labels).some((l) => names.some((n) => same(l, n))));
  return found.length === 1 ? found[0].iri : "";
}

/** The individuals of class `cls` that are also a term: [[individual, term]]. With `values`, only for terms that are values of it. */
export function twins(V, O, cls, { values = false } = {}) {
  const of = new Set(valueIndex(O.g).of.get(cls) || []);
  return O.individuals().filter((i) => i.types.includes(cls) && !isRetired(i)).map((i) => [i.iri, termFor(V, O, i.iri)]).filter(([, t]) => t && (!values || of.has(t)));
}

/** The term that the terms of all the individuals of class `cls` are under, when there is one: where its values could be. */
export function topFor(V, O, cls) {
  const all = O.individuals().filter((i) => i.types.includes(cls) && !isRetired(i));
  const pairs = twins(V, O, cls);
  if (!pairs.length || pairs.length < all.length || all.some((i) => factsOf(O, V, i.iri).length)) return "";
  const shared = pairs.map(([, t]) => V.terms.get(t).broader).reduce((a, b) => a.filter((x) => b.includes(x)));
  return shared[0] || "";
}

/** The properties of the ontology that individual `v` has a value of: what somebody recorded about it. */
export function factsOf(O, V, v) {
  const item = O.items.get(v);
  return [...new Set(O.toForm(v, V.files.get(item.path).triples, item.module).values.map((x) => x.prop).filter((p) => O.items.has(p)))];
}

/** `pairs`: [[individual, term]]. `keep`: the individuals that others may use already; they stay, retired. Returns { changes,
 * done: [[individual, term]], stay: [{ v, facts }] (it has facts of its own, so it is a thing), moved: [what uses the term now],
 * names: [names added], lost: [{ v, what }] (texts that the term doesn't take), kept: [files that can't be changed here], problems }. */
export function oneValuePlan(V, O, pairs, { keep = new Set(), today = "" } = {}) {
  const edits = new Edits(V), d = edits.draft, lang = V.s.defaultLanguage;
  const done = [], stay = [], names = [], lost = [], problems = [], into = new Map();
  for (const [v, t] of pairs) {
    const item = O.items.get(v), term = V.terms.get(t);
    if (item?.kind !== "individual" || !term) { problems.push("Choose the term that means the same."); continue; }
    const facts = factsOf(O, V, v);
    if (facts.length) { stay.push({ v, facts }); continue; }
    const shut = [item.path, term.path].find((p) => !writable(V, p) || V.files.get(p).error);
    if (shut) { problems.push(`The file ${shut} can't be changed here.`); continue; }
    into.set(v, t);
    done.push([v, t]);
  }
  for (const [v, t] of done) {
    const item = O.items.get(v), form = O.toForm(v, V.files.get(item.path).triples, item.module);
    const term = V.toForm(t, V.files.get(V.terms.get(t).path).triples, V.terms.get(t).module);
    const known = (l, name) => [term.labels[l], ...(term.synonyms[l] || []), ...(term.searchNames[l] || [])].some((x) => x && same(x, name));
    for (const [l, list] of [...Object.entries(form.labels).map(([l, x]) => [l, [x]]), ...Object.entries(form.otherNames)]) {
      for (const name of list) if (name?.trim() && !known(l, name) && edits.apply({ edit: "addText", term: t, field: "otherName", lang: l || lang, text: name })) names.push(name);
    }
    const left = [];
    for (const [l, text] of Object.entries(form.definitions)) {
      if (!text.trim() || same(text, term.definitions[l] || "")) continue;
      if (term.definitions[l]?.trim()) left.push("description");
      else edits.apply({ edit: "setText", term: t, field: "definition", lang: l, to: text });
    }
    if (Object.values(form.comments).some((x) => x.trim())) left.push("comment");
    if ([...form.sources, ...form.quotedFrom].length) left.push("sources");
    if ([...form.sameAs, ...form.differentFrom].length) left.push("links to other individuals");
    if (left.length) lost.push({ v, what: [...new Set(left)] });

    const old = d.get(item.path), mine = new Set(closureOf(old, iri(v)));
    const stub = !keep.has(v) ? [] : [...old.filter(([s, p]) => s.v === v && [NS.rdf + "type", NS.rdfs + "label", NS.skos + "prefLabel", NS.rdfs + "isDefinedBy"].includes(p.v)),
      [iri(v), iri(NS.adms + "status"), iri(V.s.statuses.deprecated)], [iri(v), iri(NS.owl + "deprecated"), lit("true", "", NS.xsd + "boolean")],
      [iri(v), iri(NS.dcterms + "isReplacedBy"), iri(t)],
      [iri(v), iri(NS.skos + "historyNote"), lit(`Replaced${today ? ` on ${today}` : ""}: the term "${V.label(t)}" is the value now.`, lang)]];
    d.set(item.path, [...old.filter((x) => !mine.has(x)), ...stub]);
  }

  const moved = [], kept = [];
  const uses = (x) => x.t === "iri" && into.has(x.v);
  const shapes = (V.s.shapes && V.s.shapes.dirs) || ["shapes"];
  for (const [path, f] of V.files) {
    const own = done.filter(([v]) => O.items.get(v).path === path).map(([v]) => v);
    const found = f.triples.filter(([s, , o]) => uses(o) && !into.has(s.v));
    if (!found.length) continue;
    if ((!writable(V, path) && !(path.endsWith(".ttl") && shapes.some((x) => path.startsWith(x + "/")))) || f.error) { kept.push(path); continue; }
    const seen = new Set();
    d.set(path, d.get(path).map((x) => (uses(x[2]) && !own.includes(x[0].v) ? [x[0], x[1], iri(into.get(x[2].v))] : x))
      .filter((x) => !(x[0].v === x[2].v && x[2].t === "iri") // the term linked to itself
        && !seen.has(x.map(termKey).join(" ")) && seen.add(x.map(termKey).join(" "))));
    for (const [s] of found) { const who = O.ownerOf(s) || path; if (!moved.includes(who)) moved.push(who); }
  }
  return { changes: done.length && !problems.length ? d.changes() : [], done, stay, names, lost, moved, kept, problems };
}
