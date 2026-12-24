// Where data uses an entity, and what a change does to it: the binding manifests of the data sources
// (data/<source>.bindings.json, data.py), as snapshot.json gives them to the editor and `termloom diff` to
// the engine:
//
//   [{name, label: "logistics-mart 1.0.0", uses: {iri: [{table, column, how, code}]}, wanted: [...],
//     answers: {request id: {asked, term | no}}}]
//
// A source whose names the published editor may not show (publish counts or impact-only) has `counts`
// ({iri: places}) instead of `uses`. `how` is is | about | code | codes, as in data.py.
//
//   usesOf(data, iri)                    [{label, places: ["mart.dim_warehouse.warehouse_type (code XD)"], columns, tables, count}]
//   usedBy(use)                          "2 columns in logistics-mart 1.0.0: mart.dim_warehouse.warehouse_type (code XD), …"
//   dataEffects(before, after, self, data, {name, lang})   the lines for the Consequence panel and the pull request
//   requests(data, standing)             the terms data teams ask for (a manifest's `wanted`), with the answers
//
// Pure.
import { answerTo, requestId } from "./answers.js";
import { NS } from "./turtle.js";

const SHOWN = 5; // places a line names before it says how many more there are (data.py SHOWN)
const RETIRED = new Set(["http://purl.org/adms/status/Deprecated", "http://purl.org/adms/status/Withdrawn"]);
const STATUS = NS.adms + "status";
const NAMES = [NS.skos + "prefLabel", NS.rdfs + "label"];
const DEFINITIONS = [NS.skos + "definition", NS.rdfs + "comment"];
const NOTATION = NS.skos + "notation";
const counted = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;

const place = (u) => {
  const where = u.column ? `${u.table}.${u.column}` : u.table;
  return u.code ? `${where} (code ${u.code})` : where;
};

/** Where each source uses an entity: its places by name (or only how many), in the manifest's order. */
export function usesOf(data, iri) {
  const out = [];
  for (const s of data || []) {
    if (s.uses) {
      const found = s.uses[iri] || [];
      if (!found.length) continue;
      const columns = new Set(found.filter((u) => u.column).map((u) => `${u.table}.${u.column}`));
      const tables = new Set(found.filter((u) => !u.column).map((u) => u.table));
      out.push({ source: s.name, label: s.label, places: [...new Set(found.map(place))], uses: found,
        columns: columns.size, tables: tables.size, count: columns.size + tables.size });
    } else if (s.counts && s.counts[iri]) {
      out.push({ source: s.name, label: s.label, places: [], uses: [], columns: 0, tables: 0, count: s.counts[iri] });
    }
  }
  return out;
}

/** One source's use in words: "1 table and 2 columns in logistics-mart 1.0.0: a, b and c". */
export function usedBy(use) {
  if (!use.places.length) return `${counted(use.count, "place")} in ${use.label}`;
  const what = [use.tables ? counted(use.tables, "table") : "", use.columns ? counted(use.columns, "column") : ""].filter(Boolean).join(" and ");
  const more = use.places.length - SHOWN;
  return `${what} in ${use.label}: ${use.places.slice(0, SHOWN).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}

const lits = (g, v, preds, lang) => {
  const all = preds.flatMap((p) => g.objects({ t: "iri", v }, p)).filter((o) => o.t === "lit");
  const mine = all.filter((o) => (o.lang || "").toLowerCase() === (lang || "").toLowerCase());
  return (mine.length ? mine : all.filter((o) => !o.lang)).map((o) => o.v).sort();
};
const retired = (g, v) => g.objects({ t: "iri", v }, STATUS).some((o) => RETIRED.has(o.v))
  || g.objects({ t: "iri", v }, NS.owl + "deprecated").some((o) => o.t === "lit" && o.v === "true");
const exists = (g, v) => g.objects({ t: "iri", v }, NS.rdf + "type").length > 0 || g.objects({ t: "iri", v }, NAMES[0]).length > 0 || g.objects({ t: "iri", v }, NAMES[1]).length > 0;
const replacements = (g, v) => g.objects({ t: "iri", v }, NS.dcterms + "isReplacedBy").filter((o) => o.t === "iri").map((o) => o.v);

/**
 * What a change to `self` does to the data that uses it. before, after: the graph now and as it would be.
 * name(iri): a name for the sentences; lang: the default language (the one the digest's texts are in).
 * Returns [{sign, text, why, focus}] as consequences() does: "!" for what the data team must act on,
 * "·" for what follows by itself.
 * @param {{name?: (iri: string) => string, lang?: string}} [options]
 */
export function dataEffects(before, after, self, data, { name, lang = "en" } = {}) {
  const found = usesOf(data, self);
  if (!found.length) return [];
  const nm = name || ((v) => v.split(/[/#]/).pop());
  const out = [];
  const one = (fn) => { for (const u of found) out.push(fn(u)); };
  if (exists(before, self) && !exists(after, self)) {
    one((u) => ({ sign: "!", text: `${nm(self)} is removed, but ${usedBy(u)} still use${u.count === 1 ? "s" : ""} it. Deprecate it instead, so the data team learns what to use in its place.`, why: [], focus: "" }));
    return out;
  }
  if (retired(after, self) && !retired(before, self)) {
    const instead = replacements(after, self);
    const then = instead.length ? `The data team is told to use ${instead.map(nm).join(" or ")} when it next pulls the digest.`
      : "Say what replaces it, so the data team knows what to use instead.";
    one((u) => ({ sign: "!", text: `${usedBy(u)} still use${u.count === 1 ? "s" : ""} ${nm(self)}. ${then}`, why: [], focus: instead[0] || "" }));
    return out;
  }
  // Codes: a code the data holds for it that is no longer one of its codes.
  const codesBefore = new Set(before.objects({ t: "iri", v: self }, NOTATION).map((o) => o.v));
  const codesAfter = new Set(after.objects({ t: "iri", v: self }, NOTATION).map((o) => o.v));
  for (const u of found) {
    const gone = [...new Set(u.uses.filter((x) => x.how === "code" && codesBefore.has(x.code) && !codesAfter.has(x.code)).map((x) => x.code))];
    for (const code of gone) {
      const at = [...new Set(u.uses.filter((x) => x.how === "code" && x.code === code).map((x) => `${x.table}.${x.column}`))];
      out.push({ sign: "!", text: `${u.label} holds the code ${code} for ${nm(self)}, in ${at.join(", ")}. Its checks fail when it next pulls the digest, until the data team changes the code too.`, why: [], focus: "" });
    }
  }
  // Its name or definition: what the data's generated descriptions repeat.
  const texts = [];
  if (lits(before, self, NAMES, lang).join("\n") !== lits(after, self, NAMES, lang).join("\n")) texts.push("name");
  if (lits(before, self, DEFINITIONS, lang).join("\n") !== lits(after, self, DEFINITIONS, lang).join("\n")) texts.push("definition");
  if (texts.length) {
    one((u) => ({ sign: "·", text: `The new ${texts.join(" and ")} reach${texts.length === 1 ? "es" : ""} ${usedBy(u)}, in the descriptions it generates when it next pulls the digest.`, why: [], focus: "" }));
  }
  return out;
}

/** The terms data teams ask for: [{source, label, id, key, place, description, name, answer}]. `key` is how an address
 * names it, `name` a first guess from the column's (or table's) own name, and `answer` {term} or {no}, or null while
 * it is open. standing(iri): what an answered term is now (answers.js). */
export function requests(data, standing = (iri) => iri) {
  const out = [];
  for (const s of data || []) {
    for (const w of s.wanted || []) {
      const where = w.column || w.table || "";
      const last = where.split(".").pop() || "";
      const words = last.replace(/^(dim|fct|fact|bridge)_/, "").replace(/_(key|id|code)$/, "").replace(/_/g, " ").trim();
      const id = requestId(w);
      out.push({ source: s.name, label: s.label, id, key: `${s.name}/${id}`, answer: answerTo(s.answers, w, standing), place: where, description: w.description || "",
        name: words ? words[0].toUpperCase() + words.slice(1) : "" });
    }
  }
  return out;
}
