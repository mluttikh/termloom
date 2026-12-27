// A source's file (sources/<key>.md) in the editor: reading it, writing it back with everything that wasn't changed as it was, and
// what others may see of it, as files/source_files.py does it. Pure, without the DOM.
//
//   readSource(path, text)          {key, path, data, text, unread: [fields only the file can show], error}
//   writeSource(text, data, body)   the file with these fields and text; text "": a new file
//   shownSource(source)             what the website, the lists and AI assistants get: {key, data, text}
//   findSources(files, text)        the sources that somebody means who types this
//   newKey(source, taken)           a name for its file, from its number, title or address
//   FITS[type]                      the fields that a form shows first for a kind; the others can be added
import { readFrontMatter } from "./articleindex.js";
import { one, SOURCE_FIELDS, sourceName, sourceUrl } from "./sourcefiles.js";
import { recognise } from "./sourcelookup.js";
import { sameAddress } from "./sources.js";

export const KEY = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
/** What termloom writes behind a field that it guessed (sourcecollect.js), until somebody saves the form. */
export const GUESSED = "a guess: change it if it is wrong";
export const UNNAMED = "nobody named it yet: write its title";
/** The fields with a text for each: a person or organisation. */
export const PEOPLE = ["authors", "editors"];

const INTERNAL = ["type", "genre", "title", "language", "access", "owner", "replaced_by", "kept_for"]; // as INTERNAL in source_files.py

export const FITS = {
  book: ["authors", "publisher", "version", "date", "isbn"],
  paper: ["authors", "in", "date", "doi", "url"],
  article: ["authors", "in", "date", "url"],
  report: ["authors", "publisher", "date", "url"],
  media: ["authors", "publisher", "date", "url"],
  talk: ["authors", "date", "place", "url"],
  standard: ["number", "publisher", "version", "date", "url"],
  law: ["number", "publisher", "date", "url"],
  document: ["number", "publisher", "version", "date", "url"],
  webpage: ["url", "publisher", "accessed", "archived", "quote"],
  dataset: ["url", "publisher", "version", "accessed"],
  software: ["url", "publisher", "version"],
  system: ["in", "url"],
  ticket: ["number", "in", "date", "url"],
  message: ["authors", "date", "in"],
  meeting: ["date", "place"],
  person: ["date"],
  other: ["place", "date", "url"],
};

export function readSource(path, text) {
  const key = path.split("/").pop().replace(/\.md$/, "");
  const out = { key, path, data: {}, text: "", unread: [], error: "" };
  const fm = readFrontMatter(text);
  out.text = fm.body.trim();
  if (!fm.present) return { ...out, error: "the file has no fields between --- and ---" };
  const nested = fm.problems.find((p) => /isn't a setting/.test(p));
  if (nested) return { ...out, error: nested };
  for (const [k, v] of Object.entries(fm.data)) if (v !== null && v.length) out.data[k] = v;
  out.unread = fm.unsupported;
  return out;
}

export function shownSource({ key, data, text, error, unread = [] }) {
  const access = error || unread.includes("access") ? "restricted" : data.access ?? "public";
  if (access === "public") return { key, data, text };
  if (access === "internal") return { key, data: Object.fromEntries(INTERNAL.filter((k) => k in data).map((k) => [k, data[k]])), text: "" };
  return { key, data: { type: "other", title: "A restricted source", access: "restricted" }, text: "" };
}

/** A text as YAML reads it back, the same in Python and here: plain when nothing in it can mean something else. */
export const yaml = (text) => (/^[\p{L}\p{N}/][^\n]*$/u.test(text) && !/:(?:\s|$)|\s#|\s$|[\u0000-\u001f\u007f\u0085\u2028\u2029]|^(?:null|~)$/i.test(text) ? text : JSON.stringify(text).replace(/[\u007f\u0085\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`));
const lines = (k, v) => (Array.isArray(v) ? [`${k}:`, ...v.map((x) => `  - ${yaml(x)}`)].join("\n") : `${k}: ${yaml(v)}`);
const clean = (v) => (Array.isArray(v) ? v.map((x) => x.trim()).filter(Boolean) : String(v ?? "").trim());
const same = (a, b) => JSON.stringify([].concat(a ?? [])) === JSON.stringify([].concat(b ?? []));

export function writeSource(text, data, body) {
  const fm = readFrontMatter(text), was = readSource("sources/x.md", text);
  const blocks = new Map(); // field -> its lines
  for (const k of fm.order) {
    const v = clean(data[k]);
    if (was.unread.includes(k) || (!(k in data) && !(k in was.data))) { blocks.set(k, fm.raw[k]); continue; } // as it was
    const said = [` # ${GUESSED}`, ` # ${UNNAMED}`].reduce((t, x) => t.replace(new RegExp(`\\s*${x.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`), ""), fm.raw[k]);
    const remarks = fm.raw[k].split("\n").slice(1).filter((x) => /^\s*#/.test(x));
    if (v.length) blocks.set(k, same(v, was.data[k]) ? said : [lines(k, v), ...remarks].join("\n"));
  }
  const order = [...blocks.keys()];
  for (const k of SOURCE_FIELDS) {
    const v = clean(data[k]);
    if (blocks.has(k) || !v.length || was.unread.includes(k)) continue;
    const before = SOURCE_FIELDS.slice(0, SOURCE_FIELDS.indexOf(k)).filter((x) => order.includes(x)).map((x) => order.indexOf(x));
    order.splice(before.length ? Math.max(...before) + 1 : 0, 0, k);
    blocks.set(k, lines(k, v));
  }
  const head = /^---[ \t]*\n((?:[ \t]*(?:#[^\n]*)?\n)*)/.exec(String(text).replace(/\r\n?/g, "\n").replace(/^\ufeff/, ""))?.[1] || ""; // remarks above the first field
  const about = body.trim() === was.text && text ? fm.body : body.trim() && `${body.replace(/\r\n?/g, "\n").trim()}\n`;
  return `---\n${head}${order.map((k) => blocks.get(k)).join("\n")}\n---\n${about}${about && !about.endsWith("\n") ? "\n" : ""}`;
}

const SMALL = new Set("the a an of and or for in on to with by at from de het een van en of voor op met".split(" "));
/** A short name for its file that isn't in `taken` (a Set of names in lower case). */
export function newKey({ number = "", title = "", url = "" }, taken = new Set()) {
  const from = one(number) || one(title) || url.split("#")[0].replace(/^https?:\/\/(?:www\.)?/i, "").replace(/\.[a-z]{2,4}(?=\/|$)/i, "").replace(/\.\w{2,5}$/, "");
  const all = from.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (all.length > 1 && /^(?:the|an?|de|het|een)$/.test(all[0])) all.shift();
  const long = all.filter((w) => !SMALL.has(w)), named = !!(number.length || title.length), short = named ? long.slice(0, 5) : [long[0], ...long.slice(1).slice(-1)];
  const key = (all.length <= 4 && named ? all : short.length ? short : all).filter(Boolean).join("-").slice(0, 50).replace(/-+$/, "") || "source";
  let free = key;
  for (let n = 2; taken.has(free); n++) free = `${key}-${n}`;
  return free;
}

/** The project's sources with every word of `text` in their name, title, number or publisher; the best first. */
export function findSources(files, text, limit = 8) {
  // An address, a DOI or an ISBN: the source that has it, so that nobody makes it twice.
  const { url = "", doi = "", isbn = "" } = recognise(text) || {}, to = url || (doi && `https://doi.org/${doi}`), digits = (x) => x.replace(/[\s-]/g, "").toUpperCase();
  if (to || isbn) return files.filter((r) => (to ? !!sourceUrl(r) && sameAddress(sourceUrl(r)) === sameAddress(to) : digits(one(r.data.isbn)) === digits(isbn))).slice(0, limit);
  const words = text.toLowerCase().replace(/^@/, "").split(/\s+/).filter(Boolean);
  const score = (r) => {
    const name = sourceName(r).toLowerCase(), all = [r.key, name, ...["number", "publisher", "genre", "authors", "owner"].map((k) => one(r.data[k]))].join(" ").toLowerCase();
    return !words.every((w) => all.includes(w)) ? -1 : r.key.toLowerCase().startsWith(words[0] || "") || name.startsWith(words[0] || "") ? 2 : name.includes(words[0]) ? 1 : 0;
  };
  return files.map((r) => [r, score(r)]).filter(([, n]) => n >= 0).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([r]) => r);
}

/** The text of a source's file with another title. Its kind stays a guess when it was one: nobody looked at that. */
export function retitled({ text, source, title }) {
  const type = /^type:.*$/m.exec(text)?.[0];
  return writeSource(text, { ...source.data, title }, source.text).replace(/^type:.*$/m, (x) => type?.trimEnd() || x);
}

/** For Python's tests: each source written as a new file, and each file read. */
export const written = (sources) => sources.map(({ data, text }) => writeSource("", data, text));
export const readAll = (texts) => texts.map((t) => { const r = readSource("sources/x.md", t); return { ...r, shown: shownSource(r) }; });

/** Whether to ask where the definition of a term comes from, now that `form` is saved: it is new or changed (was: the form before, or null
 * for a new term), it says nothing of a source, and the term is in use. */
export function asksForSource(form, was, lang) {
  const definition = (x) => (x?.definitions[lang] || "").trim();
  return !!definition(form) && definition(form) !== definition(was) && !["deprecated", "withdrawn"].includes(form.status)
    && ![...form.sources, ...form.quotedFrom].some((x) => x.value.trim());
}
