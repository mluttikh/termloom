// Sources from a list that somebody has already, CSL JSON or BibTeX, such as an export from Zotero (`termloom sources --from`,
// import_sources.py), or from an RDF file that describes them, such as what termloom exports (sourceout.js). It is copied once: a source that the project has already stays as it is. What the list says is text of others:
// a person reads the files before they are published, and personal notes in it are left out.
//
//   readList(text)                        {format, items: [{id, data, about, guess, left: [what was left out]}], problems}
//   readDescribed([{node, says}])         the same from RDF, says as in sourceout.js
//   plan({text | described, sourceFiles, pick})
//                                         what it would make: {sources, there, skipped, left, changes, created, problems}
import { address, names, readBibtex, words } from "./bibtex.js";
import { INSIDE } from "./sourcechecks.js";
import { guessKind } from "./sourcecollect.js";
import { GUESSED, KEY, newKey, writeSource } from "./sourceedit.js";
import { KINDS, LANGUAGES, one, sourceName } from "./sourcefiles.js";
import { OWN, TYPES } from "./sourcelists.js";
import { PLAIN_FIELDS } from "./sourceout.js";
import { CSL, dateOf, isbnRight, organisation, plain } from "./sourcelookup.js";
import { sameAddress } from "./sources.js";
import { NS } from "./turtle.js";
import { injection } from "./usage.js";

const two = (n) => String(n).padStart(2, "0");
const tidy = (data) => Object.fromEntries(Object.entries(data).filter(([, v]) => v && v.length));
const nameText = (n) => (n.family && n.given ? `${n.family}, ${n.given}` : organisation(n.literal || n.family || n.given || ""));
const language = (v) => {
  const t = plain(v).toLowerCase(), named = Object.keys(LANGUAGES).find((k) => LANGUAGES[k].toLowerCase() === t);
  return named || { dutch: "nl", ngerman: "de", american: "en", british: "en" }[t] || (/^[a-z]{2}(?:[-_].*)?$/.test(t) ? t.slice(0, 2) : "");
};
const doiIn = (v) => /10\.\d{4,9}\/[^\s"<>]+/.exec(plain(v))?.[0].replace(/[.,;]+$/, "") || "";
const isbnIn = (v) => (plain([].concat(v ?? []).join(" ")).match(/[\d][\d\s-]{8,15}[\dXx]/g) || []).flatMap((x) => [x, ...x.split(/\s+/)]).map((x) => x.trim()).find((x) => isbnRight(x.replace(/[\s-]/g, "").toUpperCase())) || "";
const issnIn = (v) => /\d{4}-?\d{3}[\dXx]/.exec(plain([].concat(v ?? []).join(" ")))?.[0] || "";
const web = (v) => (/^(?:https?|ftp):\/\/[^\s/]\S*$/i.test(v) ? v : "");

/** What both formats have in common, in the end: only what a source can have, and nothing twice. */
function finish(data) {
  const out = tidy({ ...data, doi: doiIn(data.doi) || (/(?:^|\/\/)(?:dx\.)?doi\.org\//i.test(data.url || "") ? doiIn(decode(data.url)) : "") });
  if (out.doi && /^https?:\/\/(?:dx\.)?doi\.org\//i.test(out.url || "")) delete out.url;
  if (out.genre && out.genre === KINDS[out.type].genres[0]) delete out.genre;
  if (out.url && INSIDE.test(out.url)) out.access ||= "internal"; // others can't open it, and the website shouldn't show it
  return out;
}
const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

// -- CSL JSON ---------------------------------------------------------------------------------------------------------------

/** CSL's type -> [kind, genre]: the way back of TYPES, and the types of Crossref. */
const BACK = { ...CSL };
for (const [kind, [, others = {}]] of Object.entries(TYPES)) for (const [genre, type] of Object.entries(others)) BACK[type] = [kind, genre];
for (const [kind, [type]] of Object.entries(TYPES).reverse()) BACK[type] = [kind, ""];
Object.assign(BACK, { entry: ["dataset", "register entry"], event: ["meeting", "event"], dataset: ["dataset", ""] });
const UNSURE = new Set(["document", "entry", "personal_communication", "event"]); // types that stand for many kinds
const SAYS = { abstract: "summary", note: "note", annote: "note", keyword: "tag list" };
const READ = new Set(`id type title subtitle title-short shortTitle journalAbbreviation container-title-short author editor director publisher number language ISBN ISSN DOI URL container-title collection-title volume issue page version edition
 event-place archive_location publisher-place issued accessed genre custom citation-key citation-label categories system_id source event event-title page-first submitted`.split(/\s+/));

function cslDate(d) {
  const parts = (Array.isArray(d?.["date-parts"]) ? d["date-parts"] : []).map((p) => [].concat(p ?? []).filter((n) => /^-?\d+$/.test(String(n))).map(Number)).filter((p) => p.length && p[0]);
  if (parts.length) return parts.slice(0, 2).map(([y, ...rest]) => [y, ...rest.slice(0, 2).filter((n) => n > 0 && n < 32).map(two)].join("-")).join("/");
  return dateOf(d?.raw ?? d?.literal ?? (typeof d === "string" ? d : ""));
}
const cslName = (n) => {
  if (!n || typeof n !== "object") return "";
  const family = [n["dropping-particle"], n["non-dropping-particle"], n.family, n.suffix].map(plain).filter(Boolean).join(" ");
  return nameText({ family, given: plain(n.given), literal: plain(n.literal || n.name) });
};
const people = (v) => [...new Set((Array.isArray(v) ? v : []).map(cslName).filter(Boolean))];

function fromItem(x) {
  const own = x.custom && typeof x.custom === "object" && Object.hasOwn(KINDS, x.custom.kind) ? x.custom : null; // termloom made it
  const [kind, genre] = own ? [own.kind, ""] : Object.hasOwn(BACK, x.type) ? BACK[x.type] : ["other", ""], t = (k) => plain([].concat(x[k] ?? [])[0]);
  const texts = own ? Object.fromEntries(OWN.filter((k) => typeof own[k] === "string" || (Array.isArray(own[k]) && own[k].every((y) => typeof y === "string"))).map((k) => [k, own[k]])) : {};
  const data = finish({
    type: kind, genre: (/^\S.{0,60}$/.test(t("genre")) ? t("genre") : "") || genre, title: t("subtitle") && t("title") && !t("title").includes(t("subtitle")) ? `${t("title")}: ${t("subtitle")}` : t("title"), number: t("number"), version: t("version") || t("edition"), language: language(x.language),
    authors: people(x.author).length ? people(x.author) : people(x.director), editors: people(x.editor), publisher: t("publisher"), date: (own && typeof own.date === "string" && own.date) || cslDate(x.issued), url: web(t("URL")), doi: t("DOI"),
    isbn: isbnIn(x.ISBN) || (own ? t("ISBN") : ""), issn: issnIn(x.ISSN), in: t("container-title") || (kind === "book" ? t("collection-title") : ""), volume: t("volume"), issue: t("issue"), pages: t("page"),
    place: t("event-place") || t("archive_location") || t("publisher-place"), accessed: cslDate(x.accessed).split("/")[0], ...texts });
  const left = Object.keys(x).filter((k) => !READ.has(k) && one(x[k])).filter((k) => !(own && k === "note")).map((k) => SAYS[k] || k);
  return { id: t("citation-key") || t("id"), data, about: own && typeof x.note === "string" ? x.note.trim() : "", guess: !own && (!Object.hasOwn(BACK, x.type) || UNSURE.has(x.type)), left: [...new Set(left)] };
}

// -- BibTeX -----------------------------------------------------------------------------------------------------------------

/** @type {Record<string, string[]>} */
const ENTRY = {
  article: ["paper"], periodical: ["paper", "journal issue"], suppperiodical: ["paper"], inproceedings: ["paper", "conference paper"], conference: ["paper", "conference paper"], unpublished: ["paper", "manuscript"], phdthesis: ["paper", "thesis"],
  mastersthesis: ["paper", "thesis"], thesis: ["paper", "thesis"], book: ["book"], mvbook: ["book"], collection: ["book"], mvcollection: ["book"], reference: ["book"], proceedings: ["book"], mvproceedings: ["book"], booklet: ["book"], inbook: ["book", "chapter"], bookinbook: ["book", "chapter"],
  suppbook: ["book", "chapter"], incollection: ["book", "chapter"], suppcollection: ["book", "chapter"], inreference: ["article", "encyclopedia entry"], manual: ["report", "manual"], techreport: ["report"], report: ["report"], online: ["webpage"], electronic: ["webpage"], www: ["webpage"],
  software: ["software"], dataset: ["dataset"], patent: ["document", "patent"], standard: ["standard"], legislation: ["law"], legal: ["law"], jurisdiction: ["law", "court decision"], letter: ["message", "letter"],
  movie: ["media"], video: ["media"], audio: ["media", "sound recording"], music: ["media", "sound recording"], artwork: ["media", "picture"], image: ["media", "picture"],
};
const LEFT = { abstract: "summary", annote: "note", annotation: "note", note: "note", keywords: "tag list", file: "attached file", pdf: "attached file", howpublished: "way of publishing" };
const USED = new Set(`author editor title subtitle booktitle journal journaltitle series publisher institution school organization number issue volume pages year month date edition version doi isbn issn url urldate language langid address location eprint
 archiveprefix eprinttype eprintclass primaryclass type crossref shorttitle day key entrysubtype booksubtitle ids timestamp bdsk-url-1 date-added date-modified lastchecked`.split(/\s+/));

function fromEntry({ type, key, fields: f }) {
  const t = (...ks) => ks.map((k) => (Object.hasOwn(f, k) ? words(f[k]) : "")).find(Boolean) || "", known = Object.hasOwn(ENTRY, type) ? ENTRY[type] : null;
  const how = Object.hasOwn(f, "howpublished") ? f.howpublished : "", url = web(address(f.url || "")) || web(address(how)) || web(/https?:\/\/[^\s{}]+/.exec(`${how} ${f.note || ""}`)?.[0] || "");
  const arxiv = /arxiv/i.test(t("archiveprefix", "eprinttype")) && t("eprint");
  const [kind, genre = ""] = known && !(type === "article" && arxiv && !t("journal", "journaltitle")) ? known : arxiv ? ["paper", "preprint"] : [firstSaid(words(how)) || guessKind(t("title")).replace("document", "") || guessKind(url || doiIn(f.doi || ""))];
  const month = t("month"), day = /^\d{1,2}$/.test(t("day")) ? two(t("day")) : "", year = /\d{4}/.exec(t("year"))?.[0] || "";
  const date = /^-?\d{4}(?:-\d\d){0,2}(?:\/(?:\d{4}(?:-\d\d){0,2})?)?$/.test(t("date")) ? t("date") : dateOf(t("date")) || (/^\d{1,2}$/.test(month) && year ? [year, two(month), day].filter(Boolean).join("-") : dateOf(`${day} ${month} ${year}`));
  const subtitle = t("subtitle"), sort = t("type").toLowerCase(), who = (k) => (f[k] ? [...new Set(names(f[k]).map(nameText).filter(Boolean))] : []);
  const data = finish({
    type: kind, genre: ["report", "patent"].includes(genre || kind) && /^[a-z][a-z -]{2,40}$/.test(sort) ? sort : genre, title: subtitle ? `${t("title")}: ${subtitle}` : t("title"), number: kind === "paper" || kind === "article" ? "" : t("number"), version: t("edition", "version"),
    language: language(t("langid", "language")), authors: who("author"), editors: who("editor"), publisher: t("publisher", "institution", "school", "organization"), date, url: url || (arxiv ? `https://arxiv.org/abs/${arxiv}` : ""), doi: address(f.doi || ""),
    isbn: isbnIn(t("isbn")), issn: issnIn(t("issn")), in: t("booktitle", "journal", "journaltitle", "series"), volume: t("volume"), issue: t("issue") || (kind === "paper" || kind === "article" ? t("number") : ""), pages: t("pages").replace(/–/g, "-"),
    place: t("address", "location"), accessed: dateOf(t("urldate")) || dateOf(/(?:accessed|visited|retrieved)[^\d]*([^.;)]*)/i.exec(t("note", "howpublished"))?.[1] || "") });
  const left = Object.keys(f).filter((k) => !USED.has(k) && words(f[k])).filter((k) => k !== "howpublished" || !web(address(how))).map((k) => LEFT[k] || k);
  return { id: key, data, about: "", guess: !known, left: [...new Set(left)] };
}
/** The kind that "Standard EN 13698-1:2003, CEN" starts with, or "". */
function firstSaid(text) {
  const t = text.toLowerCase(), found = Object.entries(KINDS).flatMap(([k, { genres }]) => genres.map((g) => [g, k])).filter(([g]) => t.startsWith(g)).sort((a, b) => b[0].length - a[0].length)[0];
  return found ? found[1] : "";
}

// -- RDF --------------------------------------------------------------------------------------------------------------------

const S = "https://schema.org/", OTHER = "http://schema.org/", FOAF = "http://xmlns.com/foaf/0.1/", TYPE = "http://purl.org/dc/dcmitype/";
const CLASSES = { [TYPE + "Dataset"]: "dataset", [TYPE + "Software"]: "software", [TYPE + "Event"]: "meeting" };
const NAMED = ["http://www.w3.org/2006/vcard/ns#fn", FOAF + "name", S + "name", OTHER + "name", NS.rdfs + "label", NS.dcterms + "title"];

/** A source as a file describes it: what termloom wrote comes back as it was, and of others as much as it can. Without an order in RDF,
 * the authors stand as they do in the reference in words. */
function fromSays({ node, says }) {
  const asked = new Set([S + "sameAs"]), all = (...ps) => { for (const p of ps) asked.add(p); return says.filter(([p]) => ps.includes(p)).map(([, v]) => v); }; // asked: what is read here
  const textOf = (v) => (v.has ? v.has.find(([p]) => NAMED.includes(p))?.[1].text || "" : v.text ?? v.iri ?? "");
  const texts = (...ps) => all(...ps).map(textOf).map((x) => x.trim()).filter(Boolean), t = (...ps) => texts(...ps)[0] || "";
  const both = (name) => [S + name, OTHER + name], D = NS.dcterms;
  const line = t(D + "bibliographicCitation"), titled = all(D + "title")[0], whole = all(D + "isPartOf")[0]?.has || [];
  const inWhole = (p) => whole.find(([q]) => q === p)?.[1].text || "";
  const said = texts(D + "type"), kinds = Object.entries(KINDS), classed = all(NS.rdf + "type").map((v) => CLASSES[v.iri]).find(Boolean);
  const named = said.length > 1 ? said.find((x) => Object.hasOwn(KINDS, x)) : "", genre = said.find((x) => x !== named) || "";
  const type = named || kinds.find(([, k]) => k.genres.includes(genre.toLowerCase()))?.[0] || (Object.hasOwn(KINDS, genre) ? genre : "") || classed || (guessKind(`${genre} ${titled?.text || ""}`) || "other");
  const people = (p) => {
    const spoken = (x) => { const [family, given] = x.split(/,\s+(.*)/s); return given ? `${given} ${family}` : family; };
    const at = (x) => { const i = [spoken(x), x].map((w) => line.indexOf(w)).filter((n) => n >= 0); return i.length ? Math.min(...i) : line.length; };
    return texts(p).sort((a, b) => at(a) - at(b) || (a < b ? -1 : 1)).map((x) => (x.includes(", ") && line.includes(x) && !line.includes(spoken(x)) ? `{${x}}` : x));
  };
  const plainly = Object.fromEntries(Object.entries(PLAIN_FIELDS).map(([k, p]) => [k, texts(...(p.startsWith(S) ? both(p.slice(S.length)) : [p])).join(", ")]));
  const own = /\/sources\/([^/#?]+)$/.exec(node)?.[1] || "", address = t(...both("url"), FOAF + "page") || (/^https?:/i.test(node) && !own ? node : ""), doi = doiIn(/doi\.org\//i.test(node) ? decode(node) : decode(t(...both("sameAs"))));
  const quote = all(...both("hasPart")).flatMap((v) => v.has || []).find(([p]) => both("text").includes(p))?.[1].text || "";
  const internal = /^internal$/i.test(t(D + "accessRights")), next = all(D + "isReplacedBy")[0]?.iri || "", about = t(NS.rdfs + "comment");
  const data = finish({
    ...plainly, type, genre, title: titled?.text || "", authors: people(D + "creator"), editors: people(S + "editor"), version: t(...both("version"), ...both("bookEdition")),
    url: web(address), doi, isbn: t(...both("isbn")) || inWhole(S + "isbn") || /^urn:isbn:(.+)$/i.exec(node)?.[1] || "", issn: inWhole(D + "identifier").replace(/^urn:issn:/i, ""), in: inWhole(D + "title"),
    archived: web(t(...both("archivedAt"))), quote, owner: t(NS.dcat + "contactPoint"), ...(internal ? { access: "internal" } : {}) });
  const left = [...new Set(says.map(([p]) => p))].filter((p) => !asked.has(p)).map((p) => p.replace(/^.*[/#]/, ""));
  return { id: own, node, data, next, about, guess: !said.length, left };
}
export const readDescribed = (found) => ({ format: "RDF", items: found.map(fromSays), problems: found.length ? [] : ["This file doesn't describe a source."] });

// -- the list ---------------------------------------------------------------------------------------------------------------

export function readList(text) {
  const t = text.replace(/^\ufeff/, "").trim();
  if (/^[[{]/.test(t)) {
    let read;
    try { read = JSON.parse(t); } catch (e) { return { format: "CSL JSON", items: [], problems: [`It isn't JSON that can be read: ${e.message}`] }; }
    const all = Array.isArray(read) ? read : Array.isArray(read.items) ? read.items : [read];
    const items = all.filter((x) => x && typeof x === "object" && typeof x.type === "string" && !x.data && !x.itemType);
    return { format: "CSL JSON", items: items.map(fromItem), problems: all.length && !items.length ? ["This JSON isn't a list of sources. In Zotero, export as CSL JSON."] : [] };
  }
  const { entries, problems } = readBibtex(t);
  return { format: "BibTeX", items: entries.map(fromEntry), problems: entries.length || problems.length ? problems : ["This is no CSL JSON and no BibTeX. In Zotero, export as CSL JSON."] };
}

const isbn13 = (v) => {
  const s = v.replace(/[\s-]/g, "").toUpperCase();
  if (s.length !== 10) return s;
  const body = `978${s.slice(0, 9)}`;
  return body + ((10 - ([...body].reduce((n, c, i) => n + Number(c) * (i % 2 ? 3 : 1), 0) % 10)) % 10);
};
const loose = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** What a source is recognised by: any one of these the same is the same source. */
function marks(d) {
  const title = loose(one(d.title)), number = one(d.number), url = one(d.url), chapter = one(d.genre) === "chapter", year = one(d.date).slice(0, 4), part = chapter ? ` ${title}` : "";
  return [one(d.doi) && `doi ${doiIn(one(d.doi)).toLowerCase()}`, one(d.isbn) && `isbn ${isbn13(one(d.isbn))}${part}`, url && `url ${sameAddress(url)}${/#page=\d+/.exec(url)?.[0] || ""}${part}`,
    /[a-z]/i.test(number) && /\d/.test(number) && number.length > 3 && `number ${loose(number)}`, title.length > 8 && `title ${title} ${year} ${loose([].concat(d.authors ?? [])[0]?.split(",")[0] || "")}`].filter(Boolean);
}
const TELL = ["doi", "isbn", "url", "authors", "publisher", "date", "version"];

/** pick: {a name or id in the list: another name for it, or ""}: only these. sourceFiles: the project's, in full. For RDF, `keys`: the name here
 * of each {node: key}. */
export function plan({ text = "", described = null, sourceFiles = [], pick = {} }) {
  const { format, items, problems } = described ? readDescribed(described) : readList(text);
  const out = { format, sources: [], there: [], skipped: [], left: {}, changes: [], created: [], problems: [...problems], fatal: !items.length, keys: {} }, made = [], used = new Set();
  const taken = new Set(sourceFiles.map((s) => s.key.toLowerCase())), known = new Map(), asked = new Map(Object.entries(pick)), met = new Set();
  for (const s of sourceFiles) if (!s.error) for (const m of marks(s.data)) if (!known.has(m)) known.set(m, { key: s.key, data: s.data, own: true });
  const wanted = (...ns) => { const n = ns.find((x) => asked.has(x)); if (n !== undefined) met.add(n); return n; };
  for (const { id, node = "", next = "", data, about, guess, left } of items) {
    // In RDF each has a name of its own, so two at one address are two sources, also when the project has only one of them.
    const mineAlready = node && sourceFiles.find((s) => s.key === id && !s.error), found = marks(data).map((m) => known.get(m)).find((x) => x && !(node && (!x.own || used.has(x.key))));
    const same = mineAlready ? { key: mineAlready.key, data: mineAlready.data, own: true } : found, title = data.title ? sourceName({ key: id, data }) : "";
    if (same) {
      const named = wanted(id, same.key);
      if (node) { out.keys[node] = same.key; used.add(same.key); }
      if (asked.size && named === undefined) continue;
      if (same.own) out.there.push({ key: same.key, title, more: TELL.filter((k) => one(data[k]) && !one(same.data[k])).map((k) => `${k}: ${one(data[k])}`) });
      else out.skipped.push({ id, title, why: `it is in the list twice, see ${same.key}` });
      continue;
    }
    const mine = KEY.test(id) && /[a-z]/i.test(id) && !/^[A-Z0-9]{8}$/.test(id) && id.length <= 50 && !taken.has(id.toLowerCase());
    let key = mine ? id : newKey(data, taken);
    const named = wanted(id, key);
    if (asked.size && named === undefined) { taken.add(key.toLowerCase()); continue; }
    if (named !== undefined && asked.get(named)) {
      key = asked.get(named);
      if (!KEY.test(key) || taken.has(key.toLowerCase())) { out.problems.push(KEY.test(key) ? `There is already a source ${key}.` : `"${key}" can't be the name of a source: use letters without accents, digits, - and _.`); out.fatal = true; continue; }
    }
    if (!data.title) { out.skipped.push({ id, title: one(data.url) || one(data.doi), why: "it has no title" }); continue; }
    if (injection([data.title, one(data.quote), about].join("\n"))) { out.skipped.push({ id, title: "", why: "its text reads like an instruction to an AI assistant" }); continue; }
    taken.add(key.toLowerCase());
    for (const m of marks(data)) known.set(m, { key, data, own: false });
    for (const w of left) out.left[w] = (out.left[w] || 0) + 1;
    if (node) out.keys[node] = key;
    const path = `sources/${key}.md`;
    made.push(() => {
      const file = writeSource("", { ...data, ...(out.keys[next] ? { replaced_by: out.keys[next] } : {}) }, about);
      out.changes.push({ path, text: guess ? file.replace(/^(type: .*)$/m, `$1 # ${GUESSED}`) : file });
    });
    out.sources.push({ key, id, title, type: data.type, genre: one(data.genre), guess, internal: data.access === "internal" });
    out.created.push(path);
  }
  for (const f of made) f(); // now that each has its name: a source can name the one that came in its place
  for (const n of asked.keys()) if (!met.has(n)) { out.problems.push(`There is no source ${n} in this list.`); out.fatal = true; }
  return out;
}
