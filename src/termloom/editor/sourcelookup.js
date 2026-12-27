// Filling in a source from its DOI, ISBN or web address (lookups.sources in ontology.yaml), only when somebody clicks: doi.org
// knows DOIs, Open Library knows ISBNs, and a web page says it itself. A browser may not read another website, so a page is read
// by the editor on this computer (adapters/web_page.py). What they answer is untrusted: texts for a form, which a person reads.
//
//   recognise(text)                  what somebody pasted: {doi} | {isbn} | {url} | {wrong: why}, or null for any other text
//   lookUp(what, {fetchFn, readPage})  the fields that were found: {from, data}; an Error says why there are none
//   fill(data, found, free)          {data, other: the fields that already said something else}
import { INSIDE } from "./sourcechecks.js";
import { one, SOURCE_FIELDS } from "./sourcefiles.js";
import { injection } from "./usage.js";

export const isbnRight = (s) => (s.length === 13 ? /^97[89]\d{10}$/.test(s) && [...s].reduce((n, c, i) => n + Number(c) * (i % 2 ? 3 : 1), 0) % 10 === 0
  : /^\d{9}[\dX]$/.test(s) && [...s].reduce((n, c, i) => n + (c === "X" ? 10 : Number(c)) * (10 - i), 0) % 11 === 0);

/** @returns {{doi?: string, isbn?: string, url?: string, wrong?: string} | null} */
export function recognise(text) {
  const t = String(text ?? "").trim();
  const doi = /^(?:doi:\s*|(?:https?:\/\/)?(?:dx\.|www\.)?doi\.org\/)?(10\.\d{4,9}\/\S+)$/i.exec(t);
  if (doi) {
    let d = doi[1].replace(/[.,;]+$/, "");
    if (/^http|^(?:dx\.|www\.)?doi\.org/i.test(t)) try { d = decodeURIComponent(d); } catch { /* a % that is only a % */ }
    return { doi: d };
  }
  const isbn = /^(isbn(?:-1[03])?[\s:]*)?([\d][\d\s-]{8,16}[\dx])$/i.exec(t);
  if (isbn) {
    const s = isbn[2].replace(/[\s-]/g, "").toUpperCase();
    if (isbnRight(s)) return { isbn: isbn[2].replace(/\s+/g, "-").toUpperCase() };
    if (isbn[1] || /^97[89]\d{10}$/.test(s)) return { wrong: "This isn't a right ISBN: one of its digits must be wrong." };
  }
  if (/^https?:\/\/[^\s/]+\S*$/i.test(t)) return { url: t };
  if (/^www\.[^\s/]+\.\S+$/i.test(t)) return { url: `https://${t}` };
  return null;
}

// -- texts and dates of others ------------------------------------------------------------------------------------------------

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
/** A text of somebody else as one plain line. */
export function plain(v) {
  const s = [].concat(v ?? []).find((x) => typeof x === "string" || typeof x === "number") ?? "";
  return String(s).replace(/<\/?[a-z][^<>]*>/gi, "").replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (all, d, x, name) => {
    const n = d ? Number(d) : x ? parseInt(x, 16) : 0;
    return name ? ENTITIES[name.toLowerCase()] ?? all : n > 31 && n < 0x110000 ? String.fromCodePoint(n) : " ";
  }).replace(/[\s\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g, " ").trim().slice(0, 300);
}
const two = (n) => String(n).padStart(2, "0");
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** A date as a source has it, 2026-12-27, 2026-12 or 2026; "" when it can't be read for certain. */
export function dateOf(v) {
  const t = plain(v);
  const iso = /^(\d{4})(?:[-/](\d{1,2})(?:[-/](\d{1,2}))?)?(?:[T\s].*)?$/.exec(t);
  if (iso) return [iso[1], ...[iso[2], iso[3]].filter(Boolean).map(two)].join("-");
  const month = MONTHS.indexOf((/[a-z]{3,}/i.exec(t)?.[0] || "").slice(0, 3).toLowerCase()) + 1, year = /\b(1[5-9]|20)\d\d\b/.exec(t)?.[0], day = /\b(\d{1,2})(?:st|nd|rd|th)?\b/.exec(t)?.[1];
  return !year ? "" : month ? `${year}-${two(month)}${day ? `-${two(day)}` : ""}` : year;
}
const nameOf = (x) => {
  if (!x || typeof x !== "object") return "";
  const family = plain(x.family), given = plain(x.given), whole = plain(x.literal || x.name);
  return family && given ? `${family}, ${given}` : organisation(whole || family);
};
export const organisation = (s) => (/,\s/.test(s) ? `{${s}}` : s);
/** "Wayne C. Booth" as "Booth, Wayne C."; a name that has a comma already stays. Only for people. */
const familyFirst = (s) => { const m = /^(.*\S)\s+(\S+)$/.exec(s); return !m || s.includes(",") || /\b(?:inc|ltd|llc|van|von|de|der|den|di|da|la|le|jr\.?|sr\.?|ii|iii)\b/i.test(s) ? s : `${m[2]}, ${m[1]}`; };
const tidy = (data) => Object.fromEntries(Object.entries(data).map(([k, v]) => [k, Array.isArray(v) ? [...new Set(v.filter(Boolean))].slice(0, 30) : v]).filter(([, v]) => v && v.length));

// -- DOI ------------------------------------------------------------------------------------------------------------------------

/** The kinds of CSL and of Crossref: [type, genre]. */
export const CSL = {
  book: ["book"], monograph: ["book"], "edited-book": ["book"], "reference-book": ["book"], chapter: ["book", "chapter"], "book-chapter": ["book", "chapter"], "reference-entry": ["article", "encyclopedia entry"],
  "article-journal": ["paper"], "journal-article": ["paper"], "paper-conference": ["paper", "conference paper"], "proceedings-article": ["paper", "conference paper"],
  "posted-content": ["paper", "preprint"], preprint: ["paper", "preprint"], thesis: ["paper", "thesis"], dissertation: ["paper", "thesis"], "peer-review": ["paper", "peer review"], review: ["paper", "peer review"],
  "journal-issue": ["paper", "journal issue"], report: ["report"], "report-component": ["report"], standard: ["standard"], dataset: ["dataset"], software: ["software"],
  "article-magazine": ["article", "magazine article"], "article-newspaper": ["article", "newspaper article"], "post-weblog": ["article", "blog post"], "entry-encyclopedia": ["article", "encyclopedia entry"], "entry-dictionary": ["article", "dictionary entry"],
  webpage: ["webpage"], motion_picture: ["media", "video"], broadcast: ["media", "video"], song: ["media", "sound recording"], map: ["media", "map"], figure: ["media", "figure"], graphic: ["media", "picture"],
  speech: ["talk"], legislation: ["law"], patent: ["document", "patent"], interview: ["person", "interview"],
};

/** A source's fields from what doi.org answers (CSL JSON). */
export function fromCsl(x, doi) {
  const known = CSL[x.type], [type, genre] = known || ["paper"], inside = plain([].concat(x["container-title"] ?? []).at(type === "paper" && !genre ? 0 : -1)); // of a chapter: the series, then the book
  const parts = (x.issued?.["date-parts"]?.[0] || []).filter((n) => /^\d+$/.test(String(n)));
  const title = plain(x.title), sub = plain(x.subtitle);
  const arxiv = /^10\.48550\/arxiv\./i.test(doi);
  return tidy({ type, genre: arxiv ? "preprint" : genre, title: sub && !title.includes(sub) ? `${title}: ${sub}` : title,
    authors: (Array.isArray(x.author) ? x.author : []).map(nameOf), editors: (Array.isArray(x.editor) ? x.editor : []).map(nameOf),
    publisher: type === "paper" && inside ? "" : plain(x.publisher), date: parts.length ? [parts[0], ...parts.slice(1, 3).map(two)].join("-") : "",
    language: /^[a-z]{2}(?:-|$)/i.test(plain(x.language)) ? plain(x.language).slice(0, 2).toLowerCase() : "", version: ["software", "dataset", "report", "standard"].includes(type) ? plain(x.version) : "",
    in: inside, volume: plain(x.volume), issue: plain(x.issue), pages: plain(x.page), isbn: type === "book" ? plain(x.ISBN).replace(/^.*\//, "") : "", doi });
}

// -- ISBN -----------------------------------------------------------------------------------------------------------------------

/** A book's fields from what Open Library answers for it. */
export function fromOpenLibrary(x, isbn) {
  const title = plain(x.title), sub = plain(x.subtitle), names = (v) => (Array.isArray(v) ? v : []).map((a) => plain(a?.name));
  return tidy({ type: "book", title: sub && !title.includes(sub) ? `${title}: ${sub}` : title, authors: names(x.authors).map(familyFirst), publisher: names(x.publishers)[0] || "", date: dateOf(x.publish_date), isbn });
}

// -- a web page -----------------------------------------------------------------------------------------------------------------

/** The things a page describes in its structured data (JSON-LD). */
function things(texts) {
  const out = [];
  const add = (x) => { if (Array.isArray(x)) x.slice(0, 50).forEach(add); else if (x && typeof x === "object") { out.push(x); if (x["@graph"]) add(x["@graph"]); } };
  for (const t of texts || []) try { add(JSON.parse(t)); } catch { /* not JSON: the page says it in another way */ }
  return out;
}
const ARTICLES = { NewsArticle: "newspaper article", ReportageNewsArticle: "newspaper article", BlogPosting: "blog post" };

/** A source's fields from what a page says about itself (web_page.py). today: the day it was read. */
export function fromPage(page, url, today) {
  const m = (...names) => names.map((n) => plain(page.meta?.[n])).find(Boolean) || "";
  const all = things(page.data), of = (...types) => all.find((x) => [].concat(x["@type"] ?? []).some((t) => types.includes(t)));
  const thing = of(...Object.keys(ARTICLES), "Article", "TechArticle", "ScholarlyArticle", "Report", "WebPage") || {};
  const who = (v) => [].concat(v ?? []).map((a) => (typeof a === "string" ? plain(a) : a && ([].concat(a["@type"] ?? []).includes("Organization") ? organisation(plain(a.name)) : familyFirst(plain(a.name)))));
  const paper = m("citation_title"), journal = m("citation_journal_title", "citation_conference_title"), genre = ARTICLES[[].concat(thing["@type"] ?? []).find((t) => t in ARTICLES)] || "";
  const site = m("og:site_name") || plain(thing.publisher?.name) || plain(of("WebSite")?.name);
  const type = paper && (journal || m("citation_doi")) ? "paper" : genre ? "article" : "webpage";
  const authors = (page.meta?.citation_author || []).map((x) => familyFirst(plain(x)));
  const doi = recognise(m("citation_doi"))?.doi || "";
  const lang = (page.lang || m("citation_language", "og:locale") || plain(thing.inLanguage)).slice(0, 2).toLowerCase();
  const title = paper || plain(thing.headline) || m("og:title", "dc.title", "dcterms.title") || plain(page.title);
  return tidy({ type, genre, title, authors: authors.length ? authors : type === "webpage" ? [] : who(thing.author), publisher: type === "webpage" ? site || m("citation_publisher", "dc.publisher") : "",
    date: dateOf(m("citation_publication_date", "citation_date", "article:published_time", "dcterms.issued", "dc.date") || thing.datePublished), language: /^[a-z]{2}$/.test(lang) ? lang : "", url, doi,
    in: type === "paper" ? journal : type === "article" ? site : "", volume: m("citation_volume"), issue: m("citation_issue"),
    pages: [m("citation_firstpage"), m("citation_lastpage")].filter(Boolean).join("-"), accessed: type === "webpage" ? today : "" });
}

/** The page's own title, when the source has another one (termloom sources --check), or "". Without the website's name behind it, and
 * not when it reads like an instruction to an assistant. */
export function otherTitle({ page, data }) {
  const site = [one(data.publisher), plain(page.meta?.["og:site_name"]?.[0])].filter(Boolean).map((x) => x.toLowerCase());
  const said = String(fromPage(page, "", "").title || ""), at = said.search(/\s[|–—-]\s(?!.*\s[|–—-]\s)/), title = at > 0 && site.includes(said.slice(at + 3).trim().toLowerCase()) ? said.slice(0, at) : said;
  const bare = (s) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim(), a = bare(title), b = bare(one(data.title));
  return !a || injection(title) || ` ${a} `.includes(` ${b} `) && b.includes(" ") || ` ${b} `.includes(` ${a} `) ? "" : title;
}

// -- asking ---------------------------------------------------------------------------------------------------------------------

/** Ask about `what` (recognise). readPage: (url) => a page's own words, or null where it can't be read (the website's editor). */
export async function lookUp(what, { fetchFn = (/** @type {string} */ u, /** @type {RequestInit} */ i) => fetch(u, i), readPage = null, today = "" } = {}) {
  if (what.wrong) throw new Error(what.wrong);
  if (what.url) {
    if (INSIDE.test(what.url)) throw new Error("This looks like an address within your company, so termloom doesn't look it up. Fill in the rest yourself.");
    if (!readPage) throw new Error("A browser may not read another website. Fill in the rest yourself, or do this in the editor on your computer (termloom edit).");
    const data = fromPage(await readPage(what.url), what.url, today);
    if (!data.title) throw new Error("The page doesn't say what it is called.");
    return { from: "The page", data };
  }
  const from = what.doi ? "doi.org" : "Open Library";
  const ask = async (url, accept) => {
    let r;
    try {
      r = await fetchFn(url, { headers: { Accept: accept }, credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(15000) });
    } catch (e) { throw new Error(`${from} didn't answer. Try again later, or fill it in yourself.`, { cause: e }); }
    if (r.status === 404) return null;
    if (r.status === 429) throw new Error(`${from} is busy. Wait a minute and try again.`);
    if (!r.ok) throw new Error(`${from} answered with error ${r.status}. Try again later, or fill it in yourself.`);
    try { return await r.json(); } catch { return null; }
  };
  const isbn = (what.isbn || "").replace(/-/g, "");
  const x = what.doi ? await ask(`https://doi.org/${encodeURIComponent(what.doi).replace(/%2F/g, "/")}`, "application/vnd.citationstyles.csl+json")
    : (await ask(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`, "application/json"))?.[`ISBN:${isbn}`];
  const data = x && typeof x === "object" ? (what.doi ? fromCsl(x, what.doi) : fromOpenLibrary(x, what.isbn)) : {};
  if (!data.title) throw new Error(`${from} doesn't know this ${what.doi ? "DOI" : "ISBN"}. Fill in the rest yourself.`);
  return { from, data };
}

/** The fields with what was found in those that were empty. free: fields that may be replaced, as nobody chose them. */
export function fill(data, found, free = []) {
  const out = { ...data }, other = [];
  for (const k of SOURCE_FIELDS) {
    if (!(k in found) || one(out[k]) === one(found[k])) continue;
    if (!one(out[k]) || free.includes(k)) out[k] = found[k];
    else if (k !== "accessed") other.push(k);
  }
  return { data: out, other };
}
