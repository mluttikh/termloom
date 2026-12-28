// The project's own sources (sources/<key>.md, files/source_files.py): books, standards, web pages, contracts, meetings, what
// somebody knows, and everything else that a term or an article can rest on. One flat format for all of them; what differs
// between a book and a ticket is its kind (`type`), and nobody has to fill in more than that and a title. Pure, without the DOM.
//
//   KINDS                      the kinds: {type: {name, genres: [the usual one first], behaviour}}
//   citation(record, lang)     {before, title, after}: the source on one line for readers, for every kind the same; with `lang`,
//                              the readers' language, also the language of a source in another one
//   sourceName(record)         its title, with the number that people know it by: "EN 13698-1:2003: Pallet production"
//   sourceAt(settings, iri)    {key, place, record} of a source's IRI, or null for any other; record null: there is no such file
//   sourceIri(settings, text)  the IRI for what people write, "@en-13698-1, clause 4.2", or "" for any other text
//   sourceWords(settings, iri) the other way: "@en-13698-1, clause 4.2", or "" when it isn't a source, or written otherwise
//   readRefs(text)             the sources between [ and ] in an article: [{key, place}], or null when it is something else
//
// A place in a source (a page, a clause, a minute) is the part of its IRI after the #: <…/sources/en-13698-1#clause%204.2>.
import { injection } from "./usage.js";

const kind = (name, behaviour, ...genres) => ({ name, behaviour, genres });
/** How a source ages (`behaviour`): an "edition" gets a successor (replaced_by); a "living" one changes in place, so the day it
 * was read counts (accessed); a "moment" was once, and only somebody who was there can confirm it (owner). */
export const KINDS = {
  book: kind("Book, or a chapter in one", "edition", "book", "chapter", "classic", "sheet music"),
  paper: kind("Research paper, preprint or thesis", "edition", "journal article", "conference paper", "preprint", "thesis", "manuscript", "peer review", "journal issue"),
  article: kind("Newspaper, magazine or blog, or an entry in a dictionary or encyclopedia", "edition", "newspaper article", "magazine article", "blog post", "encyclopedia entry", "dictionary entry", "book review", "press release"),
  report: kind("Report, white paper or manual", "edition", "report", "annual report", "white paper", "manual"),
  media: kind("Picture, map, video, podcast or photo", "edition", "video", "podcast", "map", "picture", "figure", "sound recording"),
  talk: kind("Presentation, lecture or training", "edition", "presentation", "training", "performance"),
  standard: kind("Standard or specification", "edition", "standard"),
  law: kind("Law, regulation, treaty, bill or court decision", "edition", "law", "regulation", "treaty", "bill", "court decision", "hearing"),
  document: kind("Policy, procedure, contract, form or other document", "edition", "document", "policy", "procedure", "contract", "form", "patent", "brochure", "archive"),
  webpage: kind("Page on a website, wiki or intranet", "living", "web page", "wiki page", "intranet page"),
  dataset: kind("Data set, code list or register", "living", "data set", "code list", "register entry"),
  software: kind("Program, source code, API or model", "living", "software"),
  system: kind("Application, database, table, report or screen", "living", "application", "database", "table", "dashboard"),
  ticket: kind("Ticket, request or case in a system", "moment", "ticket"),
  message: kind("E-mail, letter, chat or forum post", "moment", "e-mail", "letter", "chat", "forum post"),
  meeting: kind("Meeting, decision or workshop", "moment", "minutes", "decision", "workshop", "event"),
  person: kind("What somebody knows: an expert or an interview", "moment", "interview", "expert knowledge"),
  other: kind("Anything else, such as a sign, a label or an observation", "moment", "other"),
};
/** The fields of a source, each a text or a list of texts. */
export const SOURCE_FIELDS = ["type", "genre", "title", "number", "version", "language", "authors", "editors", "publisher", "date", "url", "doi", "isbn", "issn",
  "in", "volume", "issue", "pages", "place", "archived", "accessed", "access", "owner", "replaced_by", "kept_for", "quote"];

/** What others see of an internal source, as INTERNAL in source_files.py. */
export const INTERNAL = ["type", "genre", "title", "number", "language", "access", "owner", "replaced_by", "kept_for"];

const list = (v) => [].concat(v ?? []).map((x) => String(x).trim()).filter(Boolean);
export const one = (v) => list(v).join(", ");
/** "Family, Given" as people say it; a name in braces, {Example Trucks, Inc.}, is an organisation's and stays as it is. */
const person = (name) => {
  const whole = /^\{(.*)\}$/.exec(name);
  const [family, given = ""] = whole ? [whole[1]] : name.split(/,\s+(.*)/s);
  return given ? `${given} ${family}` : family;
};
const people = (names) => (names.length > 3 ? [...names.slice(0, 3).map(person), "and others"] : names.map(person)).join(", ");
// a genre that says no more than the kind or the rest of the line does
const SILENT = new Set(["web page", "book", "law", "standard", "report", "journal article", "other", "document"]);

/** The address a source is read at: its url, else that of its DOI; only a web address. */
export function sourceUrl({ data }) {
  const url = one(data.url), doi = one(data.doi).replace(/^(?:doi:|https?:\/\/(?:dx\.)?doi\.org\/)\s*/i, "");
  return /^https?:\/\/[^\s/]/i.test(url) ? url : /^10\.\d+\/\S+$/.test(doi) ? `https://doi.org/${encodeURI(doi)}` : "";
}

/** The address to open: at the words of its quote, in browsers that can do that. */
export function sourceRead(record) {
  const url = sourceUrl(record), parts = one(record.data.quote).split(/\s*\[?(?:…|\.{3,})\]?\s*/).filter(Boolean);
  const words = parts.length > 1 ? [parts[0], parts.at(-1)] : parts;
  return url && words.length ? `${url}${url.includes("#") ? "" : "#"}:~:text=${words.map((w) => encodeURIComponent(w).replace(/-/g, "%2D")).join(",")}` : url;
}

/** The source's kind of thing, in words: its genre, else the usual one of its type. */
export const sourceGenre = ({ data }) => one(data.genre) || KINDS[one(data.type)]?.genres[0] || one(data.type);

const DOUBTFUL = "A source whose title reads like an instruction to an AI assistant";
const title = (record) => { const t = one(record.data.title); return injection(t) ? DOUBTFUL : t || record.key; };

export function sourceName(record) {
  const t = title(record), number = one(record.data.number);
  return ["standard", "law", "ticket"].includes(one(record.data.type)) && number && !t.includes(number) ? `${number}: ${t}` : t;
}

/** What people call it in a list of sources: a standard, a law or a ticket by its number, anything else by its title. */
export function shortName(record) {
  const name = sourceName(record), number = one(record.data.number);
  return number && name === `${number}: ${title(record)}` ? number : name;
}

/** Languages by the name that a reader sees: a source in another language says so. */
export const LANGUAGES = { en: "English", nl: "Dutch", de: "German", fr: "French", es: "Spanish", it: "Italian", pt: "Portuguese", pl: "Polish", da: "Danish", sv: "Swedish" };

/** "20 November 2025", or "20 november 2025" for readers of Dutch; any other date as it is. */
export const dateWords = (date, lang = "") => (/^\d{4}-\d\d(-\d\d)?$/.test(date) && !isNaN(+new Date(date))
  ? new Date(date).toLocaleDateString(!lang || lang === "en" ? "en-GB" : lang, { day: date[7] ? "numeric" : undefined, month: "long", year: "numeric", timeZone: "UTC" }) : date);

export function citation(record, lang = "") {
  const d = record.data, type = one(d.type), genre = sourceGenre(record), name = sourceName(record);
  if (one(d.access) === "restricted") return { before: "", title: name, after: "" };
  const authors = list(d.authors), editors = list(d.editors), publisher = one(d.publisher), inside = one(d.in);
  const own = one(d.language).split("-")[0].toLowerCase(), foreign = lang && own !== lang.split("-")[0].toLowerCase() && LANGUAGES[own];
  const number = one(d.number), version = one(d.version), date = one(d.date), access = one(d.access);
  const who = authors.length ? people(authors) : editors.length ? `${people(editors)} (${editors.length > 1 ? "eds." : "ed."})` : "";
  const after = [
    number && !name.includes(number) && number,
    inside && `in ${inside}`,
    publisher && publisher !== inside && !authors.map(person).includes(publisher) && publisher,
    !SILENT.has(genre) && genre,
    version && !name.includes(version) && (/^\d/.test(version) ? `${type === "book" || type === "standard" ? "edition" : "version"} ${version}` : version),
    one(d.volume) && one(d.volume) + (one(d.issue) ? `(${one(d.issue)})` : ""),
    one(d.pages) && `pages ${one(d.pages)}`,
    date ? (date.endsWith("/") ? `${dateWords(date.slice(0, -1), lang)} and later` : date.split("/").map((x) => dateWords(x, lang)).join(" to ")) : one(d.accessed) && `read ${dateWords(one(d.accessed), lang)}`,
    ["other", "meeting", "talk"].includes(type) && one(d.place),
    foreign && `in ${foreign}`,
    access === "internal" && "internal",
    one(d.owner) && (access === "internal" || !sourceUrl(record)) && `ask ${one(d.owner)}`, // nobody can look it up
  ].filter(Boolean).join(", ");
  return injection(`${who}\n${after}`) ? { before: "", title: name, after: "" } : { before: who, title: name, after };
}
export const citationText = (record, lang = "") => { const c = citation(record, lang); return [c.before, c.title, c.after].filter(Boolean).join(", "); };

// -- naming a source ------------------------------------------------------------------------------------------------

const REF = /^\s*@([A-Za-z0-9][A-Za-z0-9_-]*)(?:\s*,\s*(\S.*?))?\s*$/s;
const spaces = (s) => s.replace(/\s+/g, " ").trim();
const encode = (place) => encodeURIComponent(place).replace(/%2C/g, ",").replace(/%3A/g, ":").replace(/%2F/g, "/");
const records = new WeakMap(); // settings.sourceFiles -> {key: record}
export function sourceByKey(settings, key) {
  const files = settings.sourceFiles || [];
  if (!records.has(files)) records.set(files, new Map(files.map((r) => [r.key, r])));
  return records.get(files).get(key) || null;
}
/** What names a source, as kept_for in the source's file has it: the address of a term, class or module without the vocabulary's
 * own, and an article's file. */
export const nameForSource = (settings, iri) => (iri.startsWith(settings.baseIri) ? iri.slice(settings.baseIri.length) : iri);
export const articleFileName = (index, id) => index.articles.find((a) => a.id === id)?.path || id;
/** The source that came in the place of this one (of several in a row the last), or null. name: null too when what has that name
 * goes by the old one on purpose. */
export function replacementFor(settings, record, name = "") {
  if (name && list(record.data.kept_for).includes(name)) return null;
  const seen = new Set();
  let r = record;
  for (let next = r; next && !seen.has(next.key); next = sourceByKey(settings, one(r.data.replaced_by))) { seen.add(next.key); r = next; }
  return r === record || one(r.data.replaced_by) === record.key ? null : r;
}
/** Whether a project file is a source (source_files.py). */
export const isSourcePath = (path) => /^sources\/(?!readme\.md$)[A-Za-z0-9][A-Za-z0-9_-]*\.md$/i.test(path);
export const sourceBase = (settings) => `${settings.baseIri}sources/`;

export function sourceAt(settings, iri) {
  const base = sourceBase(settings);
  if (!String(iri).startsWith(base)) return null;
  const [key, raw = ""] = iri.slice(base.length).split(/#(.*)/s);
  let place = raw;
  try { place = decodeURIComponent(raw); } catch { /* a % that is only a % */ }
  return { key, place, record: sourceByKey(settings, key) };
}
export function sourceIri(settings, text) {
  const m = REF.exec(String(text ?? ""));
  return m ? sourceBase(settings) + m[1] + (m[2] ? `#${encode(spaces(m[2]))}` : "") : "";
}
export function sourceWords(settings, iri) {
  const at = sourceAt(settings, iri);
  if (!at) return "";
  const text = `@${at.key}${at.place ? `, ${at.place}` : ""}`;
  return sourceIri(settings, text) === iri ? text : "";
}
/** A source of a term as a form has it, from what was typed: a web address and one of the project's sources are links. */
export function typedSource(settings, text) {
  return { value: text, iri: /^https?:\/\/\S+$/.test(text.trim()) || !!sourceIri(settings, text), lang: "" };
}

export function readRefs(text) {
  if (!/^\s*@/.test(text)) return null;
  const refs = text.split(/;\s*(?=@)/).map((x) => REF.exec(x));
  return refs.every(Boolean) ? refs.map((m) => ({ key: m[1], place: spaces(m[2] || "") })) : null;
}

/** For Python. */
export const iriFor = ({ settings, text }) => sourceIri(settings, text);
