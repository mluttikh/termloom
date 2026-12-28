// What a source is called in the files that leave the project (source_graph.py), so that they can be read without its website: by the
// source's own address, else by a name in the vocabulary, and in words. Pure, without the DOM.
//
//   names(settings)   [{key, iri: "" for a restricted source, words}]
import { citationText, one, sourceBase, sourceGenre, sourceUrl } from "./sourcefiles.js";

/** The ISBN with 13 digits, or "" when it isn't one. */
export function isbn13(text) {
  const x = text.replace(/[\s-]/g, "").toUpperCase();
  const sum = (digits, weight) => [...digits].reduce((n, c, i) => n + (c === "X" ? 10 : +c) * weight(i), 0);
  if (/^97[89]\d{10}$/.test(x)) return sum(x, (i) => (i % 2 ? 3 : 1)) % 10 ? "" : x;
  if (!/^\d{9}[\dX]$/.test(x) || sum(x, (i) => 10 - i) % 11) return "";
  const start = `978${x.slice(0, 9)}`;
  return start + ((10 - (sum(start, (i) => (i % 2 ? 3 : 1)) % 10)) % 10);
}

/** The source's own address: its DOI, else its web address, else the ISBN of a whole book. */
function ownAddress(record) {
  const d = record.data, url = sourceUrl({ data: { doi: d.doi } }) || sourceUrl({ data: { url: d.url } });
  if (url) return url.replace(/[\s<>"{}|\\^`]/g, (c) => encodeURIComponent(c)); // an IRI can't have these
  const isbn = one(d.type) === "book" && sourceGenre(record) !== "chapter" && !one(d.in) ? isbn13(one(d.isbn)) : "";
  return isbn && `urn:isbn:${isbn}`;
}

/** Each source (settings.sourceFiles, as others may see them). Two sources at one address keep a name in the vocabulary, or their titles
 * and versions would get mixed; so does one whose address is in the vocabulary itself. */
export function names(settings) {
  const files = settings.sourceFiles || [], own = files.map(ownAddress), times = new Map();
  for (const x of own) times.set(x, (times.get(x) || 0) + 1);
  return files.map((r, i) => ({
    key: r.key, words: citationText(r, settings.defaultLanguage),
    iri: one(r.data.access) === "restricted" ? "" : own[i] && times.get(own[i]) === 1 && !own[i].startsWith(settings.baseIri) ? own[i] : sourceBase(settings) + r.key,
  }));
}
