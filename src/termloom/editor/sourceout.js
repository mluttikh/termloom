// What a source is called in the files that leave the project (source_graph.py, sitepages.js), so that they can be read without its
// website: by the source's own address, else by a name in the vocabulary, and in words. And what the file says of it: every field, in the
// words of Dublin Core and schema.org (sourceimport.js reads it back). Pure, without the DOM.
//
//   outwardNames(settings)   [{key, iri: "" for a restricted source, words, next: the key of the one that came in its place, says}]
//                            says: [[property, value]], a value being {iri}, {text, lang} or {has: [[property, value]]} for a part without a name
//                            at: its addresses (addressKey in sources.js), for a term that names one of these and not the source
//   SOURCE_PREFIXES          those of the properties
import { citationText, KINDS, one, sourceBase, sourceGenre, sourceName, sourceUrl } from "./sourcefiles.js";
import { plainText } from "./sourcelists.js";
import { addressKey } from "./sources.js";
import { NS } from "./turtle.js";
import { injection } from "./usage.js";

export const SOURCE_PREFIXES = { dc: "http://purl.org/dc/elements/1.1/", dcmitype: "http://purl.org/dc/dcmitype/", fabio: "http://purl.org/spar/fabio/", foaf: "http://xmlns.com/foaf/0.1/", vcard: "http://www.w3.org/2006/vcard/ns#" };
/** For Python. */
export const outwardPrefixes = () => SOURCE_PREFIXES;
const D = NS.dcterms, S = "https://schema.org/", FOAF = SOURCE_PREFIXES.foaf, TYPE = SOURCE_PREFIXES.dcmitype;
/** What a kind is besides a source: a document, or something else. */
const CLASS = { ...Object.fromEntries(["book", "paper", "article", "report", "standard", "law", "document", "webpage", "message"].map((k) => [k, FOAF + "Document"])),
  dataset: TYPE + "Dataset", software: TYPE + "Software", system: TYPE + "Software", meeting: TYPE + "Event" };
/** The fields that are only a text. */
export const PLAIN_FIELDS = { authors: D + "creator", editors: S + "editor", publisher: D + "publisher", number: D + "identifier", date: D + "date", language: D + "language",
  volume: S + "volumeNumber", issue: S + "issueNumber", pages: S + "pagination", place: S + "location", accessed: SOURCE_PREFIXES.fabio + "hasAccessDate" };

/** The ISBN with 13 digits, or "" when it isn't one. */
export function isbn13(text) {
  const x = text.replace(/[\s-]/g, "").toUpperCase();
  const sum = (digits, weight) => [...digits].reduce((n, c, i) => n + (c === "X" ? 10 : +c) * weight(i), 0);
  if (/^97[89]\d{10}$/.test(x)) return sum(x, (i) => (i % 2 ? 3 : 1)) % 10 ? "" : x;
  if (!/^\d{9}[\dX]$/.test(x) || sum(x, (i) => 10 - i) % 11) return "";
  const start = `978${x.slice(0, 9)}`;
  return start + ((10 - (sum(start, (i) => (i % 2 ? 3 : 1)) % 10)) % 10);
}

const webAddress = (v) => sourceUrl({ data: { url: v } }).replace(/[\s<>"{}|\\^`]/g, (c) => encodeURIComponent(c)); // an IRI can't have these
const doiAddress = (d) => webAddress(sourceUrl({ data: { doi: d.doi } }));
const values = (v) => [].concat(v ?? []).map((x) => String(x).trim()).filter(Boolean);

/** Every field of a source but kept_for, which is about this project's own terms, and replaced_by (`next`). */
function says(record, name, main) {
  const d = record.data, kind = one(d.type), genre = sourceGenre(record), out = [];
  const lang = /^[a-z]{2,3}(-[a-z0-9]{1,8})*$/i.test(one(d.language)) ? one(d.language) : main; // of its title
  const add = (to, p, v, l = "") => { if (v) to.push([p, { text: v, lang: l }]); };
  const link = (p, v) => { if (webAddress(v)) out.push([p, { iri: webAddress(v) }]); else add(out, p, one(v)); };
  out.push([NS.rdf + "type", { iri: D + "BibliographicResource" }]);
  const other = genre === "table" ? TYPE + "Dataset" : CLASS[kind];
  if (other) out.push([NS.rdf + "type", { iri: other }]);
  add(out, D + "bibliographicCitation", citationText(record, main));
  const doubtful = injection([...Object.values(d).map(one), record.text || ""].join("\n")); // it reads like an instruction to an AI assistant
  add(out, D + "title", doubtful ? sourceName(record) : one(d.title) || record.key, lang);
  add(out, D + "type", genre);
  if (kind && kind !== genre && !KINDS[kind]?.genres.includes(genre)) add(out, D + "type", kind); // a genre of one's own doesn't say it
  if (one(d.access) === "internal") out.push([D + "accessRights", { has: [[NS.rdf + "type", { iri: D + "RightsStatement" }], [NS.rdfs + "label", { text: "internal", lang: "en" }]] }]);
  if (one(d.owner)) out.push([NS.dcat + "contactPoint", { has: [[SOURCE_PREFIXES.vcard + "fn", { text: one(d.owner), lang: "" }]] }]);
  if (doubtful) return out;
  const plain = (field, v) => (["authors", "editors"].includes(field) ? v.replace(/^\{(.*)\}$/s, "$1") : v);
  for (const [field, p] of Object.entries(PLAIN_FIELDS)) for (const v of values(d[field])) add(out, p, plain(field, v));
  add(out, S + (kind === "book" ? "bookEdition" : "version"), one(d.version));
  if (one(d.url) || one(d.doi)) link(S + "url", one(d.url) || doiAddress(d) || one(d.doi));
  if (one(d.doi) && doiAddress(d) !== name) link(S + "sameAs", doiAddress(d) || one(d.doi));
  if (one(d.archived)) link(S + "archivedAt", d.archived);
  if (one(d.quote)) out.push([S + "hasPart", { has: [[NS.rdf + "type", { iri: S + "Quotation" }], [S + "text", { text: one(d.quote), lang: "" }]] }]);
  const part = genre === "chapter" || ["paper", "article"].includes(kind), whole = []; // whose ISBN and ISSN it is: the book's or the journal's
  add(whole, D + "title", one(d.in), lang);
  add(whole, D + "identifier", one(d.issn) && `urn:issn:${one(d.issn)}`);
  add(part ? whole : out, S + "isbn", one(d.isbn));
  if (whole.length) out.push([D + "isPartOf", { has: whole }]);
  add(out, NS.rdfs + "comment", plainText(record), main);
  return out;
}

/** The source's own address: its DOI, else its web address, else the ISBN of a whole book. */
function ownAddress(record) {
  const d = record.data, url = doiAddress(d) || webAddress(d.url);
  if (url) return url;
  const isbn = one(d.type) === "book" && sourceGenre(record) !== "chapter" && !one(d.in) ? isbn13(one(d.isbn)) : "";
  return isbn && `urn:isbn:${isbn}`;
}

/** Each source (settings.sourceFiles, as others may see them). Two sources at one address keep a name in the vocabulary, or their titles
 * and versions would get mixed; so does one whose address is in the vocabulary itself. */
export function outwardNames(settings) {
  const files = settings.sourceFiles || [], own = files.map(ownAddress), times = new Map();
  for (const x of own) times.set(x, (times.get(x) || 0) + 1);
  const at = files.map((r) => (one(r.data.access) === "restricted" ? [] : [...new Set([webAddress(r.data.url), doiAddress(r.data)].filter(Boolean).map(addressKey))])), all = at.flat();
  return files.map((r, i) => {
    if (one(r.data.access) === "restricted") return { key: r.key, iri: "", words: citationText(r, settings.defaultLanguage), next: "", says: [], at: [] };
    const name = own[i] && times.get(own[i]) === 1 && !own[i].startsWith(settings.baseIri) ? own[i] : sourceBase(settings) + r.key;
    return { key: r.key, iri: name, words: citationText(r, settings.defaultLanguage), next: one(r.data.replaced_by), says: says(r, name, settings.defaultLanguage),
      at: at[i].filter((x) => all.filter((y) => y === x).length === 1) };
  });
}
