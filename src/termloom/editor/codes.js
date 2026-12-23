// Business codes: a term's skos:notation, such as ROAD for Road transport. A code belongs to a code system,
// written as the notation's datatype, as SKOS intends: "ROAD"^^acme:transport-codes. A code system is a
// datatype the project declares (rdfs:Datatype, with a name), usually in its module's _scheme.ttl:
//
//   acme:transport-codes a rdfs:Datatype ;
//       rdfs:label "Transport codes"@en ;
//       rdfs:isDefinedBy acme:shipping .
//
// A code without a datatype (or with an XML Schema one) is in no system. Codes are what data stores for a
// term: the ontology digest carries them, and data tools make their code lists from them. The checks: a code
// is used by one term in its system, and a term beside or below coded terms has a code too (checks.js).
//
// The same rules as termloom's Python code (src/termloom/model/codes.py). Pure: no document, no fetch.

import { NS, lit, compareStrings } from "./turtle.js";

export const NOTATION = NS.skos + "notation";
const RDF_TYPE = NS.rdf + "type";
const DATATYPE = NS.rdfs + "Datatype";
const LABEL = NS.rdfs + "label";
const PREF_LABEL = NS.skos + "prefLabel";
const DEFINITION = NS.skos + "definition";
const COMMENT = NS.rdfs + "comment";
const MODULE_LINK = NS.rdfs + "isDefinedBy";
const NOT_SYSTEMS = [NS.owl + "onDatatype", NS.owl + "equivalentClass", NS.owl + "unionOf", NS.owl + "oneOf"];

/** The code system of a notation (a literal): its datatype, or "" for none (XML Schema types are none). */
export function systemOf(o) {
  const dt = (o && o.dt) || "";
  return !dt || dt.startsWith(NS.xsd) || dt === NS.rdf + "langString" ? "" : dt;
}

/** Codes in the order everything shows them: by system, then by code. */
export function sortCodes(codes) {
  return [...codes].sort((a, b) => compareStrings(a.system, b.system) || compareStrings(a.code, b.code));
}

/** The codes among literals (the objects of skos:notation): [{code, system}], sorted, without repeats. */
export function codesFrom(objects) {
  const seen = new Set();
  const out = [];
  for (const o of objects) {
    if (!o || o.t !== "lit" || !o.v.trim()) continue;
    const c = { code: o.v, system: systemOf(o) };
    const k = `${c.system}\u0000${c.code}`;
    if (!seen.has(k)) { seen.add(k); out.push(c); }
  }
  return sortCodes(out);
}

/** A term's codes in a store (store.js Graph). */
export function codesOf(g, key) {
  return codesFrom(g.objects({ t: "iri", v: key }, NOTATION));
}

/** The literal that writes a code: [code, system] as {t: "lit", v, lang, dt}. */
export function codeLiteral(code, system = "") {
  return lit(code.trim(), "", system || "");
}

/** Whether `v` is a code system in store `g`: a named datatype of the project's (under its base IRI) that is
 * not a restricted or combined one (those are kinds of value, such as "a whole number of at least 0"). */
export function isCodeSystem(g, v, baseIri) {
  if (!v || !v.startsWith(baseIri)) return false;
  const s = { t: "iri", v };
  return g.has(s, RDF_TYPE, { t: "iri", v: DATATYPE }) && !NOT_SYSTEMS.some((p) => g.objects(s, p).length);
}

/** The code systems a store declares: [{iri, id, labels: {lang: text}, definition, module}], by IRI. `settings`
 * gives the base IRI, the modules and the main language. */
export function codeSystems(g, settings) {
  const base = settings.baseIri;
  const schemes = new Map(settings.modules.map((m) => [base + m.id, m.id]));
  const out = [];
  for (const s of g.subjects(RDF_TYPE, { t: "iri", v: DATATYPE })) {
    if (s.t !== "iri" || !isCodeSystem(g, s.v, base)) continue;
    const texts = (p) => g.objects(s, p).filter((o) => o.t === "lit");
    const labels = {};
    for (const o of [...texts(LABEL), ...texts(PREF_LABEL)]) if (!((o.lang || "") in labels)) labels[o.lang || ""] = o.v;
    const definition = [...texts(DEFINITION), ...texts(COMMENT)].find((o) => (o.lang || "") === settings.defaultLanguage || !o.lang);
    const module = g.objects(s, MODULE_LINK).map((o) => schemes.get(o.v)).find(Boolean) || "";
    out.push({ iri: s.v, id: s.v.slice(base.length), labels, definition: definition ? definition.v : "", module });
  }
  return out.sort((a, b) => compareStrings(a.iri, b.iri));
}

/** A code system's name in `lang` (falling back to the main language, then to its identifier). */
export function systemName(system, lang, main) {
  if (!system) return "";
  return system.labels[lang] || system.labels[main] || system.labels[""] || Object.values(system.labels)[0] || system.id;
}

// -- in the spreadsheet: "ROAD (Transport codes); R (Short codes); X" ---------------------------------------

/** How the sheet names each system: its name if no other system has it, else its identifier. {iri: text} */
export function systemRefs(systems, main) {
  const count = new Map();
  for (const s of systems) { const n = systemName(s, main, main).toLowerCase(); count.set(n, (count.get(n) || 0) + 1); }
  return Object.fromEntries(systems.map((s) => {
    const n = systemName(s, main, main);
    return [s.iri, count.get(n.toLowerCase()) === 1 ? n : s.id];
  }));
}

/** A term's codes as one cell: "CODE (system)" for a code in a system, "CODE" for one in none; sorted. A system
 * the project doesn't declare is written by its IRI. */
export function codesCell(codes, refs) {
  return codes.map((c) => (c.system ? `${c.code} (${refs[c.system] || c.system})` : c.code)).sort(compareStrings).join("; ");
}

/** The codes of a cell (its items, split as the sheet splits lists): [{code, system}] or, for a system it
 * can't find, {error}. `resolve(text)` gives a system's IRI for what the cell calls it, or null. */
export function parseCodes(items, resolve) {
  const out = [];
  for (const item of items) {
    const m = /^(.*?)\s*\(([^()]*)\)$/.exec(item);
    if (!m) { out.push({ code: item, system: "" }); continue; }
    const system = resolve(m[2].trim());
    if (!system) return { error: m[2].trim() };
    if (m[1].trim()) out.push({ code: m[1].trim(), system });
  }
  const seen = new Set();
  return { codes: sortCodes(out.filter((c) => { const k = `${c.system}\u0000${c.code}`; return seen.has(k) ? false : (seen.add(k), true); })) };
}

/** A resolver for systems by what a person may call them: name (any language), identifier, prefix:identifier
 * or IRI. */
export function systemResolver(systems, settings) {
  const byText = new Map();
  for (const s of systems) {
    for (const k of [s.iri, s.id, `${settings.prefix}:${s.id}`]) byText.set(k.toLowerCase(), s.iri);
  }
  const names = new Map();
  for (const s of systems) for (const n of Object.values(s.labels)) {
    const k = n.toLowerCase();
    names.set(k, names.has(k) && names.get(k) !== s.iri ? null : s.iri);
  }
  return (text) => {
    const k = text.trim().toLowerCase();
    return byText.get(k) || names.get(k) || (/^https?:\/\/\S+$/.test(text.trim()) ? text.trim() : null);
  };
}
