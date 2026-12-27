// Give the sources that the project already uses a file of their own (`termloom sources`, collect_sources.py): the web
// addresses and titles that terms and footnotes repeat. It reads only what the project says; it doesn't go to a website. What it can't be
// sure of (what kind of thing it is, a title that nobody wrote) it marks in the file, and a footnote that says more than it
// understands keeps those words. An article changes only when its text for readers, apart from the footnotes, stays the same.
import { indexArticles, renderArticle } from "./articles.js";
import { readFrontMatter } from "./articleindex.js";
import { Draft } from "./edits.js";
import { Vocabulary } from "./model.js";
import { Ontology } from "./ontology.js";
import { shortUrl } from "./page.js";
import { INSIDE } from "./sourcechecks.js";
import { LANGUAGES, one, sourceBase, sourceIri } from "./sourcefiles.js";
import { sameAddress, sourcesOf } from "./sources.js";
import { NS, iri } from "./turtle.js";

const RELATIONS = [NS.dcterms + "source", NS.cmnsav + "directSource"];
const WEB = /^https?:\/\/[^\s/]/i;
const spaces = (s) => s.replace(/\s+/g, " ").trim();
const plain = (s) => spaces(s.replace(/\\([^\w\s])/g, "$1").replace(/(\*\*|__|\*|_|`)(?=\S)(.+?)(?<=\S)\1/g, "$2"));

// -- what kind of thing it is ------------------------------------------------------------------------------------------

/** The first that fits. An address says little: what it is on (a wiki, a ticket system) or the kind of file.
 * @type {[RegExp, string][]} */
const KIND = [
  [/(?:^|doi\.org\/|doi:)10\.\d{4,}\/|arxiv\.org\//i, "paper"],
  [/^(?:ISO|IEC|EN|NEN|DIN|RFC|BS|ANSI|IEEE)[ /-]?[A-Z/ -]*\d/, "standard"],
  [/[/.](?:rfc-editor\.org|w3\.org\/TR\/|iso\.org\/standard|nen\.nl\/)/i, "standard"],
  [/^ECLI:|wetten\.overheid\.nl|eur-lex\.europa|europa\.eu\/eli|officielebekendmakingen\.nl\/(?:stb|stcrt|trb)/i, "law"],
  [/wikipedia\.org|\/wiki\//i, "webpage"],
  [/[/.](?:youtube\.com|youtu\.be|vimeo\.com)\//i, "media"],
  [/[/.](?:stackoverflow\.com|stackexchange\.com|reddit\.com|teams\.microsoft\.com|slack\.com)\//i, "message"],
  [/\/browse\/[A-Z][A-Z0-9]+-\d+|\/issues\/\d+|service-now\.com/i, "ticket"],
  [/\/\/(?:github\.com|gitlab\.)/i, "software"],
  [/powerbi\.com|tableau/i, "system"],
  [/\.pptx?(?:$|[?#])/i, "talk"],
  [/\.(?:docx?|pdf)(?:$|[?#])/i, "document"],
  [/\.(?:xlsx?|csv)(?:$|[?#])|\/(?:datasets?|open-?data)\//i, "dataset"],
  [WEB, "webpage"],
];
export const guessKind = (text) => KIND.find(([re]) => re.test(text))?.[1] || "document";

// -- the words of a footnote -------------------------------------------------------------------------------------------

const MONTHS = ["jan(?:uary|uari)?", "feb(?:ruary|ruari)?", "mar(?:ch)?|maart|mrt", "apr(?:il)?", "may|mei", "june?|juni?", "july?|juli?", "aug(?:ust|ustus)?", "sep(?:t|tember)?", "o[ck]t(?:ober)?", "nov(?:ember)?", "dec(?:ember)?"];
/** "20 November 2025", "November 20, 2025", "nov. 2025", "2025-11-20" or "2025" as a source's date, else "". */
export function dateOf(text) {
  const t = text.trim();
  if (/^\d{4}(?:-\d\d(?:-\d\d)?)?$/.test(t)) return t;
  const m = /^(?:(\d{1,2})\s+)?([a-z]+)\.?(?:\s+(\d{1,2}),)?\s+(\d{4})$/i.exec(t);
  const month = m ? MONTHS.findIndex((x) => new RegExp(`^(?:${x})$`, "i").test(m[2])) + 1 : 0;
  const day = m && (m[1] || m[3]);
  if (!m || !month || Number(day || 1) > 31 || (m[1] && m[3])) return "";
  return [m[4], String(month).padStart(2, "0"), ...(day ? [day.padStart(2, "0")] : [])].join("-");
}
const READ = /^(?:read|accessed|retrieved|visited|consulted|gelezen|geraadpleegd|bekeken)(?:\s+(?:on|op))?:?\s+/i;
const PLACE = /^(?:pp?\.?\s*\d|pages?\s|pagina\s|blz\.?\s|clauses?\s|sections?\s|sec\.\s|chapters?\s|ch\.\s|hoofdstuk\s|paragraph\s|paragraaf\s|art(?:icles?|ikel|\.)\s|tables?\s|tabel\s|fig(?:ure|uur|\.)\s|sheets?\s|slides?\s|steps?\s|stap\s|annex\s|bijlage\s|appendix\s|under\s|§)/i;
const languageIn = (text) => {
  const m = /^(?:in\s+)(?:het\s+)?([a-z]+)$/i.exec(text.trim());
  const name = m && m[1].toLowerCase();
  return (name && ((name === "nederlands" && "nl") || (name === "engels" && "en") || (name === "duits" && "de") || (name === "frans" && "fr")
    || Object.keys(LANGUAGES).find((k) => LANGUAGES[k].toLowerCase() === name))) || "";
};

/** What a footnote with one link says: {url, title, facts: {publisher, date, accessed, language}, place, rest: the words that
 * stay in it}, or null when it isn't built like "Publisher, [title](address), date, place. More words." */
export function readNote(text) {
  const m = /^(.*?)(?:\[((?:[^[\]\\]|\\.)*)\]\(\s*(?:<([^<>\s]+)>|([^\s()]+(?:\([^\s()]*\)[^\s()]*)*))(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)|<(https?:\/\/[^<>\s]+)>|(?<![\w(<])(https?:\/\/[^\s<>()[\]]*[^\s<>()[\].,;:!?'"*_]))(.*)$/is.exec(text);
  if (!m) return null;
  const url = m[3] || m[4] || m[5] || m[6], before = m[1].trim(), after = m[7];
  if (!WEB.test(url) || /https?:\/\/|\]\(|\[/.test(before + after)) return null; // another link, a wikilink, another footnote
  const facts = {}, note = { url: url.replace(/\\([^\w\s])/g, "$1"), title: WEB.test(m[2] || "http://x") ? "" : plain(m[2]), facts, place: "", rest: "" };
  if (before) {
    const who = /^([^,;:.!?]*(?:\.[^\s,;:.!?]+)*[^,;:.!?]*)[,:]$/.exec(before); // "Rijden de Treinen," and "Treinreiziger.nl,"
    if (!who || who[1].split(/\s+/).length > 6 || /^(?:see|also|from|zie|based|according)\b/i.test(who[1])) return null;
    facts.publisher = plain(who[1]);
  }
  let rest = after;
  for (;;) {
    const part = /^\s*[,;(]\s*([^,;()]+?)\)?(?=\s*(?:[,;(]|\.?\s*$|\.\s))/s.exec(rest) || (/^\s*[,(]\s*((?:[a-z]+\.?\s+\d{1,2},\s+\d{4}))\)?/i.exec(rest));
    if (!part) break;
    const said = spaces(part[1]), whole = /^\s*[,(]\s*([a-z]+\.?\s+\d{1,2},\s+\d{4})\)?/i.exec(rest);
    const date = whole ? dateOf(whole[1]) : dateOf(said), read = READ.test(said) ? dateOf(said.replace(READ, "")) : "", language = languageIn(said);
    if (date && !facts.date) facts.date = date;
    else if (read && !facts.accessed) facts.accessed = read;
    else if (language && !facts.language) facts.language = language;
    else if (PLACE.test(said) && !note.place && !/[[\]@]/.test(said)) note.place = plain(said);
    else break;
    rest = rest.slice((date && whole ? whole : part)[0].length);
  }
  note.rest = rest.trim().replace(/^\.\s*/, "");
  if (note.rest && !/^\s*\./.test(rest)) note.rest = rest.trim(); // it goes on in the same sentence
  return note;
}

// -- the footnotes of an article ---------------------------------------------------------------------------------------

/** {start: line of its first text, notes: Map(label -> {from, to, text})} of the footnotes with one paragraph; code is left out. */
function footnotesIn(lines, start) {
  const notes = new Map(), code = new Set();
  let fence = "";
  for (let i = start; i < lines.length; i++) {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(lines[i]);
    if (fence || f) code.add(i);
    if (f && !fence) { fence = f[1]; continue; }
    if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !lines[i].trim().slice(f[1].length).trim()) fence = ""; continue; }
    const m = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]*(.*)$/.exec(lines[i]);
    if (!m) continue;
    let to = i + 1;
    while (to < lines.length && lines[to].trim() && !/^ {0,3}(?:\[\^[^\]\s]+\]:|`{3}|~{3}|#{1,6}\s|>|[-*+]\s|\d+[.)]\s|\|)/.test(lines[to])) to++;
    let next = to;
    while (next < lines.length && !lines[next].trim()) next++;
    const more = to < lines.length && (next === to ? !/^ {0,3}(?:\[\^|#)/.test(lines[to]) : /^(?: {4}|\t)/.test(lines[next])); // more than a paragraph
    notes.set(m[1], notes.has(m[1]) ? null : { from: i, to, more, text: [m[2], ...lines.slice(i + 1, to)].map((x) => x.trim()).join(" ").trim() });
    i = to - 1;
  }
  return { notes, code };
}

/** `[^label]` in a line, not between backticks, as what `to` gives for its label. */
const swapRefs = (line, to) => line.split(/((?<!`)(`+)(?!`).*?(?<!`)\2(?!`))/).filter((x, i) => i % 3 !== 2)
  .map((x, i) => (i % 2 ? x : x.replace(/(?:\[\^[^\]\s]+\])+/g, (run) => {
    const out = [];
    for (const [ref, label] of run.matchAll(/\[\^([^\]\s]+)\]/g)) {
      const name = to(label);
      if (name && out.at(-1)?.names) out.at(-1).names.push(name); // [^a][^b]: one footnote with both
      else out.push(name ? { names: [name] } : { ref });
    }
    return out.map((o) => (o.names ? `[${o.names.join("; ")}]` : o.ref)).join("");
  }))).join("");

/** An article's page without its footnotes and their numbers: what may not change. */
const withoutNotes = (html) => html.replace(/<hr class="footnotes-sep">[\s\S]*?<\/section>/g, "").replace(/\s*(?:<sup class="footnote-ref">[\s\S]*?<\/sup>)+/g, "\u0001").replace(/\s+/g, " ").trim();

// -- the plan ----------------------------------------------------------------------------------------------------------

const SMALL = new Set("the a an of and or for in on to with by at from de het een van en of voor op met".split(" "));
function keyFor(source, taken) {
  const from = source.number || source.title || source.url.split("#")[0].replace(/^https?:\/\/(?:www\.)?/i, "").replace(/\.[a-z]{2,4}(?=\/|$)/i, "").replace(/\.\w{2,5}$/, "");
  const all = from.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (all.length > 1 && /^(?:the|an?|de|het|een)$/.test(all[0])) all.shift();
  const long = all.filter((w) => !SMALL.has(w)), short = source.title || source.number ? long.slice(0, 5) : [long[0], ...long.slice(1).slice(-1)];
  const key = (all.length <= 4 && (source.title || source.number) ? all : short.length ? short : all).filter(Boolean).join("-").slice(0, 50).replace(/-+$/, "") || "source";
  let free = key;
  for (let n = 2; taken.has(free.toLowerCase()); n++) free = `${key}-${n}`;
  taken.add(free.toLowerCase());
  return free;
}
const yaml = (text) => (/^[\p{L}\p{N}/][^\n]*$/u.test(text) && !/: |:$| #|\s$/.test(text) && !/^(?:https?:)?.*[\t]/.test(text) ? text : JSON.stringify(text));
const most = (values) => { const n = new Map(); for (const v of values) n.set(v, (n.get(v) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || ""; };
const NAMES = { publisher: "publisher", date: "date", accessed: "day it was read", language: "language" };

/** @typedef {{ id: string, key: string, exists: boolean, file: any, url: string, title: string, titled: boolean, number: string, type: string, facts: Record<string, string>, internal: boolean, uses: number, entities: string[], articles: string[] }} Found */

/** What would change. sourceFiles: the project's sources in full; articles: {path: {text}}; pick: {key: name}, only these (with
 * the name that somebody wants for it, or ""); all: also what is used once.
 * {sources: [{key, exists, title, url, type, uses, entities, articles: titles}], changes: [{path, text}], created: [path], once: how
 * many more are used once, left: [{path, note, why}], checked: [titles of checked articles that change], problems: [text]}. */
export function collect({ settings, files, sourceFiles = [], articles = {}, folder = "articles", assets = {}, credits = [], pick = {}, all = false }) {
  const V = new Vocabulary({ ...settings, sourceFiles }, files), O = new Ontology(V);
  const options = { folder: folder || "articles", assets }, index = indexArticles(V, O, articles, options);
  const taken = new Set(sourceFiles.map((s) => s.key.toLowerCase()));
  const id = (url, text) => (url ? sameAddress(url) : `text ${spaces(text).toLowerCase()}`);

  // The footnotes of each article, by their label, as far as they are built like a source.
  const read = new Map();
  for (const a of index.articles) {
    const body = readFrontMatter(articles[a.path].text).body, lines = articles[a.path].text.split("\n");
    const { notes, code } = footnotesIn(lines, lines.length - body.split("\n").length);
    read.set(a.path, { a, lines, code, notes, start: lines.length - body.split("\n").length });
  }
  const said = [...read.values()].flatMap(({ notes }) => [...notes.values()].filter((n) => n && !n.more).map((n) => n.said = readNote(n.text))).filter(Boolean);

  /** @type {Map<string, Found>} */
  const found = new Map();
  for (const s of sourcesOf(V, O, index, credits).sources) {
    const file = s.key ? sourceFiles.find((f) => f.key === s.key) : null;
    if (s.key && !file) continue; // validate says that it isn't there
    const uses = s.modules.length + s.entities.length + s.articles.length;
    if (file) {
      if (one(file.data.access) === "restricted") continue;
      const x = { id: "", key: s.key, exists: true, file, url: s.url, title: s.title, titled: true, number: "", type: one(file.data.type), internal: false, uses, entities: s.entities.map((e) => e.name), articles: [],
        facts: Object.fromEntries(Object.keys(NAMES).map((k) => [k, one(file.data[k])])) };
      for (const i of [...(s.url ? [id(s.url)] : []), ...[file.data.number, file.data.title].filter((t) => typeof t === "string").map((t) => id("", t))]) if (!found.has(i)) found.set(i, x);
      continue;
    }
    if (!uses) continue; // only ontology.yaml names it
    const mine = id(s.url, s.title), notes = said.filter((n) => s.url && id(n.url) === mine);
    const number = !s.url && guessKind(s.title) === "standard" ? s.title : "";
    const names = notes.map((n) => n.title).filter(Boolean), given = credits.find((c) => s.url && c.url && id(c.url) === mine)?.title;
    const title = given || (names.length ? most(names).replace(/^./, (c) => c.toUpperCase()) : s.url && s.title !== shortUrl(s.url) ? s.title : s.url ? "" : s.title);
    found.set(mine, { id: mine, key: "", exists: false, file: null, url: s.url, title: title || shortUrl(s.url), titled: !!title && !number, number, type: guessKind(s.url || s.title), internal: INSIDE.test(s.url),
      facts: Object.fromEntries(Object.keys(NAMES).map((k) => [k, most(notes.map((n) => n.facts[k]).filter(Boolean))])), uses, entities: s.entities.map((e) => e.name), articles: [] });
  }
  const fresh = [...found.values()].filter((x) => !x.exists);
  for (const x of fresh) x.key = keyFor({ number: x.number, title: x.titled ? x.title : "", url: x.url }, taken);

  const problems = [];
  const wanted = Object.entries(pick);
  for (const [key, name] of wanted) {
    const x = fresh.find((s) => s.key === key);
    if (!x) problems.push(sourceFiles.some((s) => s.key === key) || [...found.values()].some((s) => s.key === key) ? `The source '${key}' has a file already.` : `There is no '${key}' in the list. Run 'termloom sources --all' to see every name.`);
    else if (name && !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name)) problems.push(`'${name}' can't be a name: use only letters without accents, digits, - and _.`);
    else if (name && [...sourceFiles, ...fresh.filter((s) => s !== x && !(s.key in pick && pick[s.key]))].some((s) => s.key.toLowerCase() === name.toLowerCase())) problems.push(`There is already a source '${name}'.`);
  }
  const names = wanted.map(([, name]) => name.toLowerCase()).filter(Boolean);
  if (new Set(names).size < names.length) problems.push("Two sources would get the same name.");
  if (problems.length) return { sources: [], changes: [], created: [], once: 0, left: [], checked: [], problems };
  const chosen = new Set([...found.values()].filter((x) => (wanted.length ? x.key in pick : x.exists || all || x.uses > 1)));
  const once = fresh.filter((x) => !chosen.has(x)).length;
  for (const x of fresh) if (pick[x.key]) x.key = pick[x.key];
  const sourceFor = (i) => { const x = found.get(i); return x && chosen.has(x) ? x : null; };

  // An address with a place on the page: it stays in the source's address when everybody names that place, else it goes with the name.
  const places = new Map();
  const place = (x, url) => { const p = url.split(/#(.*)/s)[1] || ""; return p && !/^[!/]/.test(p) ? p : ""; };
  const see = (url) => { const x = WEB.test(url) && sourceFor(id(url)); if (x) places.set(x, (places.get(x) || new Set()).add(place(x, url))); };
  for (const f of V.files.values()) for (const [, p, o] of f.triples || []) if (RELATIONS.includes(p.v)) see(o.v);
  for (const n of said) see(n.url);
  for (const [x, ps] of places) if (!x.exists && ps.size > 1) x.url = x.url.split("#")[0];
  const on = (x, url) => { const p = place(x, url); return p && p !== place(x, x.url) ? (/^page=\d+$/.test(p) ? `page ${p.slice(5)}` : `#${p}`) : ""; };

  const draft = new Draft(V), used = new Set();
  for (const [path, f] of V.files) {
    if (f.error || !f.triples?.some(([, p]) => RELATIONS.includes(p.v))) continue;
    const seen = new Set();
    const out = f.triples.map((t) => {
      const [s, p, o] = t;
      if (!RELATIONS.includes(p.v) || (o.t !== "iri" && (o.t !== "lit" || o.dt))) return t;
      const url = WEB.test(o.v.trim()) ? o.v.trim() : "", x = o.v.startsWith(sourceBase(V.s)) ? null : sourceFor(id(url, o.v));
      if (!x) return t;
      used.add(x);
      const at = url && on(x, url);
      return [s, p, iri(sourceIri(V.s, `@${x.key}${at ? `, ${at}` : ""}`))];
    }).filter(([s, p, o]) => {
      if (!RELATIONS.includes(p.v)) return true;
      const same = `${s.t} ${s.v} ${p.v} ${o.t} ${o.v} ${o.lang || ""}`; // two ways to write one address are one now
      return !seen.has(same) && seen.add(same);
    });
    if (out.some((t, i) => t !== f.triples[i])) draft.set(path, out);
  }

  const changes = draft.changes(), left = [], checked = [];
  const files2 = [...sourceFiles, ...[...chosen].filter((x) => !x.exists).map((x) => ({ key: x.key, data: { type: x.type, title: x.title }, text: "" }))];
  const V2 = new Vocabulary({ ...V.s, sourceFiles: files2 }, files), O2 = new Ontology(V2);
  for (const [path, { a, lines, code, notes, start }] of read) {
    const swaps = new Map(), stay = new Map(), mine = new Set();
    for (const [label, n] of notes) {
      if (!n) continue; // two footnotes with one name
      const whole = sourceFor(id("", plain(n.text).replace(/\.$/, ""))) || sourceFor(id("", plain(n.text)));
      const note = n.said || (whole ? { url: "", facts: {}, place: "", rest: "", title: "" } : null), x = whole || (note && sourceFor(id(note.url)));
      const linked = [...n.text.matchAll(/https?:\/\/[^\s<>()[\]]+/g)].some(([u]) => sourceFor(id(u.replace(/[.,;:!?'"*_]+$/, ""))));
      if (n.more || !x) { if (linked) left.push({ path, note: label, why: "it says more than the name and place of one source" }); continue; }
      const other = Object.keys(note.facts).find((k) => note.facts[k] && note.facts[k] !== x.facts[k]);
      if (other) { left.push({ path, note: label, why: x.exists && !x.facts[other] ? `${x.file.path} doesn't have its ${NAMES[other]}, ${note.facts[other]}` : `its ${NAMES[other]} is ${note.facts[other]}, and the source's is ${x.facts[other]}` }); continue; }
      const where = [note.url && on(x, note.url), note.place].filter(Boolean).join(", "), name = `@${x.key}${where ? `, ${where}` : ""}`;
      if (note.rest) stay.set(label, `[${name}]${/^[\p{Lu}\p{N}*_"'“]/u.test(note.rest) ? ". " : /^[,;:.)]/.test(note.rest) ? "" : " "}${note.rest}`);
      else swaps.set(label, name);
      mine.add(x);
    }
    if (!mine.size) continue;
    const gone = new Set(), out = [];
    for (const [label, n] of notes) if (n && (swaps.has(label) || stay.has(label))) for (let i = n.from; i < n.to; i++) gone.add(i);
    lines.forEach((line, i) => {
      const [label] = [...notes].find(([l, n]) => n && n.from === i && stay.has(l)) || [];
      if (label) out.push(`[^${label}]: ${stay.get(label)}`);
      else if (!gone.has(i)) out.push(i < start || code.has(i) ? line : swapRefs(line, (l) => swaps.get(l)));
      else if (gone.has(i) && !lines[i + 1]?.trim() && !out.at(-1)?.trim()) gone.add(i + 1); // no two empty lines
    });
    while (out.length > 1 && !out.at(-1).trim()) out.pop();
    const text = out.join("\n") + (articles[path].text.endsWith("\n") ? "\n" : "");
    const later = indexArticles(V2, O2, { ...articles, [path]: { ...articles[path], text } }, options);
    const page = (v, o, i, t) => withoutNotes(renderArticle(v, o, i, a.id, t, {}).html);
    if (page(V, O, index, articles[path].text) !== page(V2, O2, later, text)) { left.push({ path, note: "", why: "its text would change too" }); continue; }
    for (const x of mine) { used.add(x); x.articles.push(a.title); }
    changes.push({ path, text });
    if (a.checked) checked.push(a.title);
  }

  const sources = [...chosen].filter((x) => used.has(x));
  const created = [];
  for (const x of sources) {
    if (x.exists) continue;
    const path = `sources/${x.key}.md`;
    const field = (k, v, remark = "") => (v ? [`${k}: ${yaml(v)}${remark && `  # ${remark}`}`] : []);
    changes.push({ path, text: ["---", ...field("type", x.type, "a guess: change it if it is wrong"), ...field("title", x.title, x.titled ? "" : "nobody named it yet: write its title"),
      ...field("number", x.number), ...field("publisher", x.facts.publisher), ...field("date", x.facts.date), ...field("url", x.url), ...field("accessed", x.facts.accessed), ...field("language", x.facts.language),
      ...(x.internal ? ["access: internal  # its address looks like one within the company", "owner: \"\"  # whom to ask, such as the warehouse team"] : []), "---", ""].join("\n") });
    created.push(path);
  }
  return { sources: sources.map(({ key, exists, title, titled, url, type, uses, entities, articles: inside }) => ({ key, exists, title, titled, url, type, uses, entities, articles: inside })),
    changes, created, once, left, checked, problems };
}
