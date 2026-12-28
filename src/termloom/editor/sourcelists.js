// The project's sources (sourcefiles.js) as a list for other tools: CSL JSON, which Zotero, Pandoc and Quarto read, and BibTeX for
// LaTeX. A copy, never the original: BibTeX knows few kinds of source. What CSL has no field for is in `custom`, so that nothing gets
// lost. Of an internal source only what others may see, and no restricted ones. Pure, without the DOM.
//
//   toCsl(records)     [a CSL item for each]
//   toBibtex(records)  [{key, text}]: an entry for each
//   lists(records)     {csl, bibtex}, for the website (site_files.py)
import { citationText, KINDS, one, replacementFor, sourceAt, sourceGenre, sourceName, sourceUrl } from "./sourcefiles.js";
import { addressKey } from "./sources.js";
import { injection } from "./usage.js";

/** The types of CSL: of a kind, and of its genres that have another one.
 * @type {Record<string, [string, Record<string, string>?]>} */
export const TYPES = {
  book: ["book", { chapter: "chapter", classic: "classic", "sheet music": "musical_score" }],
  paper: ["article-journal", { "conference paper": "paper-conference", preprint: "article", thesis: "thesis", manuscript: "manuscript", "peer review": "review", "journal issue": "periodical" }],
  article: ["article-newspaper", { "magazine article": "article-magazine", "blog post": "post-weblog", "encyclopedia entry": "entry-encyclopedia", "dictionary entry": "entry-dictionary", "book review": "review-book" }],
  report: ["report"],
  media: ["motion_picture", { podcast: "broadcast", map: "map", picture: "graphic", figure: "figure", "sound recording": "song" }],
  talk: ["speech", { performance: "performance" }],
  standard: ["standard"],
  law: ["legislation", { regulation: "regulation", treaty: "treaty", bill: "bill", "court decision": "legal_case", hearing: "hearing" }],
  document: ["document", { patent: "patent", brochure: "pamphlet", archive: "collection" }],
  webpage: ["webpage"],
  dataset: ["dataset", { "register entry": "entry" }],
  software: ["software"],
  system: ["software", { database: "dataset", table: "dataset", dashboard: "dataset" }],
  ticket: ["entry"],
  message: ["personal_communication", { "forum post": "post" }],
  meeting: ["document", { workshop: "event", event: "event" }],
  person: ["interview", { "expert knowledge": "personal_communication" }],
  other: ["document"],
};
const PLAIN = { publisher: "publisher", number: "number", language: "language", isbn: "ISBN", issn: "ISSN", in: "container-title", volume: "volume", issue: "issue", pages: "page" };
export const OWN = ["archived", "access", "owner", "replaced_by", "quote"]; // CSL has no field for these

const list = (v) => [].concat(v ?? []).map((x) => String(x).trim()).filter(Boolean);
/** A name as its parts: {family, given}, or {literal} for an organisation and for a name without a comma. */
function nameParts(name) {
  const whole = /^\{(.*)\}$/s.exec(name), [, family = "", given = ""] = (!whole && /^([^,]+),\s+(\S.*)$/s.exec(name)) || [];
  return given ? { family, given } : { literal: whole ? whole[1] : name };
}
/** The days of a date, [[2026, 12, 27]], of a period two; null when it isn't a date. */
function days(text) {
  const parts = text.split("/").filter(Boolean).map((x) => /^(-?\d{1,4})(?:-(\d\d))?(?:-(\d\d))?$/.exec(x)?.slice(1).filter(Boolean).map(Number));
  return parts.length && parts.length < 3 && parts.every(Boolean) ? parts : null;
}
const bareDoi = (v) => one(v).replace(/^(?:doi:|https?:\/\/(?:dx\.)?doi\.org\/)\s*/i, "");
const title = (r) => (injection(one(r.data.title)) ? sourceName(r) : one(r.data.title) || r.key);
/** What the project says of it, with a link to a term by its words. */
export const plainText = (r) => (injection(r.text || "") ? "" : (r.text || "").replace(/\[\[(?:[^[\]|]*\|)?([^[\]|]+)\]\]/g, "$1").trim());
const shared = (records) => records.filter((r) => one(r.data.access) !== "restricted");

export const toCsl = (records) => shared(records).map((r) => {
  const d = r.data, kind = one(d.type) in TYPES ? one(d.type) : "other", genre = sourceGenre(r), [usual, others = {}] = TYPES[kind], version = one(d.version), place = one(d.place), date = one(d.date);
  const out = { id: r.key, type: others[genre.toLowerCase()] || usual, title: title(r) };
  if (one(d.genre) || KINDS[kind].genres[0] !== kind) out.genre = genre;
  for (const [field, name] of [["authors", "author"], ["editors", "editor"]]) if (list(d[field]).length) out[name] = list(d[field]).map(nameParts);
  for (const [field, name] of Object.entries(PLAIN)) if (one(d[field])) out[name] = one(d[field]);
  if (version) out[kind === "book" ? "edition" : "version"] = version;
  if (place) out[["talk", "meeting"].includes(kind) ? "event-place" : "archive_location"] = place;
  if (one(d.url)) out.URL = one(d.url);
  if (bareDoi(d.doi)) out.DOI = bareDoi(d.doi);
  for (const [text, name] of [[date, "issued"], [one(d.accessed), "accessed"]]) if (text) out[name] = days(text) ? { "date-parts": days(text) } : { literal: text };
  if (plainText(r)) out.note = plainText(r);
  out.custom = { kind, ...(date.endsWith("/") ? { date } : {}), ...Object.fromEntries(OWN.filter((k) => one(d[k])).map((k) => [k, d[k]])) };
  return out;
});

// -- BibTeX -----------------------------------------------------------------------------------------------------------------

const TEX = { "\\": "\\textbackslash{}", "{": "\\textbraceleft{}", "}": "\\textbraceright{}", "~": "\\textasciitilde{}", "^": "\\textasciicircum{}" };
const tex = (s) => s.replace(/\s+/g, " ").trim().replace(/[\\{}~^]|[#$%&_]/g, (c) => TEX[c] || `\\${c}`);
/** An address: LaTeX takes it as it is, so only what would end the field is written otherwise. */
const verbatim = (s) => s.replace(/[\\{}\s]/g, (c) => encodeURIComponent(c));
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const texName = (name) => { const n = nameParts(name); return n.given && !n.given.includes(",") ? `${tex(n.family)}, ${tex(n.given)}` : `{${tex(n.given ? `${n.given} ${n.family}` : n.literal)}}`; };

/** The entry's type, and the field that `in` goes in: those that every style of BibTeX knows. */
function entryType(kind, genre, inside) {
  if (kind === "book") return genre === "chapter" ? ["incollection", "booktitle"] : ["book", "series"];
  if (genre === "thesis") return ["phdthesis", ""];
  if (genre === "conference paper") return ["inproceedings", "booktitle"];
  if ((kind === "paper" && genre !== "preprint" && inside) || (kind === "article" && inside)) return ["article", "journal"];
  return kind === "report" ? ["techreport", ""] : ["misc", ""];
}

export const toBibtex = (records) => shared(records).map((r) => {
  const d = r.data, kind = one(d.type) in KINDS ? one(d.type) : "other", genre = sourceGenre(r), inside = one(d.in), publisher = one(d.publisher), version = one(d.version), number = one(d.number);
  const [type, whole] = entryType(kind, genre.toLowerCase(), inside), date = one(d.date), parts = days(date), next = replacementFor({ sourceFiles: records }, r);
  const people = (v) => list(v).map(texName).join(" and "), edition = version && (/^\d/.test(version) && kind !== "book" ? `version ${version}` : version);
  const how = [[["other", "document"].includes(genre) || number.toLowerCase().startsWith(genre.toLowerCase()) ? "" : capital(genre), number].filter(Boolean).join(" "), inside && `in ${inside}`, publisher, edition, one(d.place)].filter(Boolean).join(", ");
  const notes = [one(d.quote) && `Quote: ${one(d.quote)}`, one(d.archived) && `Saved copy: ${one(d.archived)}`, next && `Replaced by ${sourceName(next)}`, one(d.owner) && `Ask: ${one(d.owner)}`].filter(Boolean).join(". ");
  const fields = {
    author: people(d.authors), editor: people(d.editors), title: `{${tex(title(r))}}`,
    ...(whole ? { [whole]: tex(inside) } : {}),
    ...(type === "misc" ? { howpublished: tex(how) } : { [{ techreport: "institution", phdthesis: "school" }[type] || "publisher"]: tex(publisher),
      [type === "book" || type === "incollection" ? "edition" : "version"]: tex(version), ...(type === "techreport" ? { type: tex(capital(genre)) } : {}), number: tex(number || (type === "article" ? one(d.issue) : "")) }),
    volume: tex(one(d.volume)), pages: tex(one(d.pages)).replace(/(\d)\s*[-–]\s*(?=\d)/g, "$1--"),
    year: parts ? String(parts[0][0]) : "", month: parts?.[0][1] && MONTHS[parts[0][1] - 1],
    date: parts && (parts.length > 1 || parts[0].length > 2 || date.endsWith("/")) ? date : "", // BibLaTeX: the day, or a period
    doi: verbatim(bareDoi(d.doi)), isbn: tex(one(d.isbn)), issn: tex(one(d.issn)), url: verbatim(one(d.url)), urldate: days(one(d.accessed))?.[0].length === 3 ? one(d.accessed) : "",
    language: tex(one(d.language)), abstract: tex(plainText(r)), annote: tex(notes),
  };
  const lines = Object.entries(fields).filter(([, v]) => v && v !== "{}").map(([k, v]) => `  ${k} = ${k === "month" ? v : `{${v}}`}`);
  return { key: r.key, text: `@${type}{${r.key},\n${lines.join(",\n")}\n}\n` };
});

export const lists = (records) => ({ csl: toCsl(records), bibtex: toBibtex(records) });

/** For Python: each source on one line. */
export const citations = (files) => files.map((f) => citationText(f));
/** The one source that has this web address, for a term that names the address and not the source. */
function atAddress(settings, iri) {
  if (!/^https?:/i.test(iri)) return null;
  const key = addressKey(iri), found = (settings.sourceFiles || []).filter((r) => one(r.data.access) !== "restricted" && sourceUrl(r) && addressKey(sourceUrl(r)) === key);
  return found.length === 1 ? { key: found[0].key, place: "", record: found[0] } : null;
}

/** For the digest: what an address says as a source, {text: one of the project's own in words, with the place in it, else the
 * address; url: where to read it, when that is known}. */
export const cited = ({ settings, iris }) => iris.map((iri) => {
  const at = sourceAt(settings, iri) || atAddress(settings, iri);
  if (!at) return { text: iri, ...(/^https?:/i.test(iri) ? { url: iri } : {}) };
  const { key, place, record: r } = at, url = r ? sourceUrl(r) : "";
  return { text: [r ? citationText(r, settings.defaultLanguage) : key, one(r?.data.access) === "restricted" ? "" : place].filter(Boolean).join(", "), ...(url ? { url } : {}) };
});
