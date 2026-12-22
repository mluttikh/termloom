// Articles: Markdown pages about the vocabulary's terms (the articles/ folder; reports/Articles design.html), with
// pictures, formulas, diagrams, callouts and footnotes. A Turtle file never changes because of an article: the front
// matter says what an article is `about`, and [[wikilinks]] link terms in its text. Pure, without the DOM, like
// checks.js: the editor's preview, `termloom validate`, the website and termloom mcp use these same functions, so
// they can't show different HTML or find different problems.
//
//   readFrontMatter(text)                  {data, order, raw, unsupported, body, bodyLine, present, problems}: the
//                                          YAML subset the editor reads and writes (what Obsidian's Properties write)
//   writeFrontMatter(fm)                   the front matter as termloom writes it, "" when there is nothing to write
//   isArticlePath(path, folder)            whether a project file is an article (.md below the folder; names that
//                                          start with _ or . are reserved, such as _terms/ and .obsidian/)
//   articleId(path, folder), slugOf(id)    an article's id (its path in the folder, without .md) and its address' slug
//   indexArticles(V, O, files, opts)       {folder, articles: [{id, path, slug, title, about, main, ...}]}; opts.former:
//                                          names entities had before ({lower-case name: {key, until}}, from Git), so a
//                                          link by an old name gets "did you mean" and a fix
//   nameKeys(V, O)                         {lower-case name: key} of the names that name one thing now
//   resolveLink(V, O, index, target)       what a wikilink's target names: {kind, key|id|path, heading} or {problem}
//   renderArticle(V, O, index, id, text, ctx)  {html, toc, math, mermaid}: safe HTML, formulas already rendered
//   articleText(V, O, index, id, text)     {title, text}: the article as Markdown for AI, links as "Name (prefix:id)"
//   checkArticles(V, O, index, opts)       [{severity, rule, message, focus, file, fix?}], as checks.js reports them;
//                                          fix: {from, to}, a link target to change (relinkText in articleedit.js)
//   articlesFor(index, key)                {main, about, mentions}: the articles a term's page lists (ids)
//   indexFrom(list, opts)                  an index from a list made elsewhere (the website editor's snapshot)
//   updateArticle(V, O, index, path, text) reads one article again after a save (text null: it was deleted)
//   draftArticle(V, O, index, path, text, assets)  {article, issues, index} of a text being written; changes nothing
//   moduleOfArticle(V, O, a), pageOf(path, folder)  the module it is listed under; its address on the website
//   namesToDefine(index)                   names articles use that aren't in the vocabulary (unresolved [[links]],
//                                          **bold** names in more than one article), for the steward's to-do list
//   checkProjectArticles(payload)          for `termloom validate` (articles.py): loads the project, then the above
//
// Safety: articles come from pull requests and are served from the same origin as the editor, which keeps a GitHub
// token in sessionStorage. So the HTML is safe by construction: no raw HTML (markdown-it's html: false), links only
// to http(s), mailto, the same page and files in the folder, pictures only from the folder, formulas with KaTeX's
// trust: false, diagrams left as text for Mermaid's strict mode in the browser, and every text escaped.

import { markdownit } from "./markdownit.js";
import { mdfootnote } from "./mdfootnote.js";
import { katex } from "./katex.js";
import { mentionsIn } from "./mentions.js";
import { injection } from "./usage.js";
import { Vocabulary } from "./model.js";
import { Ontology } from "./ontology.js";

const ERROR = "error", WARNING = "warning", INFO = "info";
const ORDER = { error: 0, warning: 1, info: 2 };

/** Front-matter keys termloom knows, in the order it writes them; any other key is kept as it was. */
export const KEYS = ["title", "about", "lang", "summary", "checked", "aliases", "credit"];
const LISTS = new Set(["about", "aliases"]);
export const PICTURES = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"];
export const PICTURE_WARN = 1024 * 1024; // bytes: a picture over 1 MB makes pages slow
export const PICTURE_LIMIT = 5 * 1024 * 1024; // bytes: the editor doesn't add a bigger one (articles.py)
const SUMMARY = 300; // characters of the first paragraph, when there is no summary
const CALLOUTS = { note: "Note", info: "Info", tip: "Tip", hint: "Tip", important: "Important", warning: "Warning",
  caution: "Caution", attention: "Caution", danger: "Danger", error: "Danger", example: "Example", quote: "Quote",
  cite: "Quote", question: "Question", faq: "Question", abstract: "Summary", summary: "Summary", tldr: "Summary",
  todo: "To do", success: "Success", check: "Success", done: "Success", failure: "Failure", fail: "Failure",
  missing: "Failure", bug: "Bug" };

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// -- front matter ---------------------------------------------------------------------------------------------------

/** One YAML scalar of the subset: {value} or {problem}. Plain scalars stay text ("true", "2026-12-14", "12"). */
function scalar(text) {
  const s = text.trim();
  if (!s || s === "~" || s === "null") return { value: null };
  if (s[0] === '"') {
    if (!/^"(?:[^"\\]|\\.)*"$/.test(s)) return { problem: `${s} isn't a complete quoted text` };
    try { return { value: JSON.parse(s.replace(/\\'/g, "'").replace(/\t/g, "\\t")) }; } catch { return { problem: `${s} has an escape the editor doesn't know` }; }
  }
  if (s[0] === "'") {
    if (!/^'(?:[^']|'')*'$/.test(s)) return { problem: `${s} isn't a complete quoted text` };
    return { value: s.slice(1, -1).replace(/''/g, "'") };
  }
  if (/^[|>&*!{[%@`]/.test(s)) return { problem: `"${s.slice(0, 20)}" uses YAML the editor doesn't read` };
  const plain = s.replace(/\s+#.*$/, "");
  if (/:\s/.test(plain) || plain.endsWith(":")) return { problem: `"${plain}" has a colon: put it in quotes` };
  return { value: plain };
}

/** A flow list "[a, 'b, c']": {value: [...]} or {problem}. */
function flowList(text) {
  const s = text.trim();
  if (!s.endsWith("]")) return { problem: "a list in [ ] that doesn't end with ]" };
  const items = [];
  let cur = "", quote = "";
  for (const ch of s.slice(1, -1)) {
    if (quote) { cur += ch; if (ch === quote) quote = ""; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === "[" || ch === "{") return { problem: "a list inside a list" };
    if (ch === ",") { items.push(cur); cur = ""; continue; }
    cur += ch;
  }
  if (quote) return { problem: "a quoted text in a list that isn't closed" };
  if (cur.trim() || items.length) items.push(cur);
  const out = [];
  for (const item of items) {
    if (!item.trim()) continue;
    const v = scalar(item);
    if (v.problem) return v;
    if (v.value !== null) out.push(v.value);
  }
  return { value: out };
}

/** The front matter of a Markdown file, in the subset of YAML the editor reads and writes: keys with a text or a
 * list of texts (flow [a, b] or block "- a"), one level deep. A key in any other YAML is kept as it was (raw) and
 * listed in `unsupported`. Without front matter, the whole text is the body. */
export function readFrontMatter(text) {
  const src = String(text ?? "").replace(/\r\n?/g, "\n").replace(/^﻿/, "");
  const out = { data: {}, order: [], raw: {}, unsupported: [], body: src, bodyLine: 1, present: false, problems: [] };
  const open = /^---[ \t]*\n/.exec(src);
  if (!open) return out;
  const rest = src.slice(open[0].length);
  const close = /^(?:---|\.\.\.)[ \t]*$/m.exec(rest);
  if (!close) { out.problems.push("The front matter has no closing ---, so it is read as text."); return out; }
  const yaml = rest.slice(0, close.index);
  out.present = true;
  out.body = rest.slice(close.index + close[0].length).replace(/^\n/, "");
  const lines = yaml.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  out.bodyLine = lines.length + 3;
  let key = null, empty = new Set();
  const bad = (k, why) => {
    if (!out.unsupported.includes(k)) out.unsupported.push(k);
    out.data[k] = null;
    out.problems.push(`"${k}": ${why}`);
  };
  for (const line of lines) {
    if (!line.trim() || /^\s*#/.test(line)) { if (key) out.raw[key] += "\n" + line; continue; }
    const item = /^(\s*)-(?:\s+(.*))?$/.exec(line);
    if (item && key !== null) {
      out.raw[key] += "\n" + line;
      if (out.unsupported.includes(key)) continue;
      if (!Array.isArray(out.data[key])) { bad(key, "a value and a list"); continue; }
      const v = scalar(item[2] || "");
      if (v.problem) bad(key, v.problem);
      else { empty.delete(key); if (v.value !== null) out.data[key].push(v.value); }
      continue;
    }
    const kv = /^([A-Za-z_][\w-]*)[ \t]*:(?:[ \t]+(.*?))?[ \t]*$/.exec(line);
    if (!kv) {
      if (key) { out.raw[key] += "\n" + line; if (!out.unsupported.includes(key)) bad(key, "YAML the editor doesn't read (such as a nested setting)"); }
      else out.problems.push(`The line "${line.trim().slice(0, 40)}" isn't a setting.`);
      continue;
    }
    key = kv[1];
    if (out.order.includes(key)) { out.problems.push(`"${key}" is set twice; the second one counts.`); out.unsupported = out.unsupported.filter((k) => k !== key); }
    else out.order.push(key);
    out.raw[key] = line;
    const value = kv[2] ?? "";
    if (value === "") { out.data[key] = []; empty.add(key); continue; }
    const v = value.startsWith("[") ? flowList(value) : scalar(value);
    if (v.problem) bad(key, v.problem);
    else out.data[key] = v.value;
  }
  for (const k of empty) if (Array.isArray(out.data[k]) && !out.data[k].length) out.data[k] = null;
  return out;
}

const NEEDS_QUOTES = /^[\s\-?:,[\]{}#&*!|>'"%@`]|[\s]$|:\s|:$|\s#|[\u0000-\u001f\u007f]|^(true|false|yes|no|on|off|null|~)$|^[-+]?(\d[\d_]*)?(\.\d+)?([eE][-+]?\d+)?$/i;

function yamlText(v, key = "") {
  const s = String(v);
  if (key === "checked" && /^\d{4}-\d{2}-\d{2}$/.test(s)) return s; // a date stays a date
  return s === "" || NEEDS_QUOTES.test(s) ? JSON.stringify(s) : s;
}

/** The front matter as termloom writes it: its known keys in a fixed order (lists as "- item" lines), then the other
 * keys as they were. `fm`: readFrontMatter's result, with `data` changed as wanted. "" when no key has a value. */
export function writeFrontMatter(fm) {
  const data = fm.data || {}, raw = fm.raw || {}, unsupported = new Set(fm.unsupported || []);
  const keys = [...KEYS.filter((k) => k in data), ...(fm.order || Object.keys(data)).filter((k) => !KEYS.includes(k)),
    ...Object.keys(data).filter((k) => !KEYS.includes(k) && !(fm.order || []).includes(k))];
  const lines = [];
  for (const k of [...new Set(keys)]) {
    if (unsupported.has(k) && raw[k] !== undefined) { lines.push(raw[k]); continue; }
    const v = data[k];
    if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) {
      if (!KEYS.includes(k) && raw[k] !== undefined) lines.push(raw[k]); // someone else's empty key: keep it
      continue;
    }
    if (Array.isArray(v) || LISTS.has(k)) lines.push(`${k}:`, ...[].concat(v).map((x) => `  - ${yamlText(x)}`));
    else lines.push(`${k}: ${yamlText(v, k)}`);
  }
  return lines.length ? `---\n${lines.join("\n")}\n---\n` : "";
}

// -- names and addresses ------------------------------------------------------------------------------------------

const folderOf = (folder) => String(folder || "").replace(/^\.?\/+|\/+$/g, "");

/** Whether `path` (relative to the project, with /) is an article in `folder`: a .md file in it, without a part
 * that starts with _ (reserved for termloom: _terms/) or . (.obsidian/). */
export function isArticlePath(path, folder) {
  const f = folderOf(folder);
  if (!f || !path.startsWith(f + "/") || !/\.md$/i.test(path)) return false;
  return !path.slice(f.length + 1).split("/").some((part) => !part || part.startsWith("_") || part.startsWith("."));
}

/** Whether `path` is another file of the articles (a picture, a PDF): in the folder, not reserved, not .md. */
export function isAssetPath(path, folder) {
  const f = folderOf(folder);
  if (!f || !path.startsWith(f + "/") || /\.md$/i.test(path)) return false;
  return !path.slice(f.length + 1).split("/").some((part) => !part || part.startsWith("_") || part.startsWith("."));
}

export const articleId = (path, folder) => path.slice(folderOf(folder).length + 1).replace(/\.md$/i, "");

const slugPart = (text) => text.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\x00-\x7f]/g, "")
  .replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase();

/** The slug of an article's address (a/<slug>.html): each folder and the name in a-z, 0-9 and -. */
export const slugOf = (id) => id.split("/").map((p) => slugPart(p) || "article").join("/");

const stem = (path) => path.split("/").pop().replace(/\.[^.]*$/, "");
const dirOf = (path) => path.split("/").slice(0, -1).join("/");

/** `rel` (a link in a file in `dir`) as a path from the project's root, or null when it leaves the root. */
function joinPath(dir, rel) {
  const parts = dir ? dir.split("/") : [];
  for (const p of rel.split("/")) {
    if (p === "" || p === ".") continue;
    if (p === "..") { if (!parts.length) return null; parts.pop(); } else parts.push(p);
  }
  return parts.join("/");
}

const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

// -- what a target names --------------------------------------------------------------------------------------------

/** The vocabulary's lookups for links, kept until a file changes (V.version). */
function names(V, O) {
  const memo = (V._articleNames ||= { version: -1 });
  if (memo.version === V.version) return memo;
  memo.version = V.version;
  memo.itemIds = new Map();
  for (const i of O.items.values()) if (i.id && !memo.itemIds.has(i.id)) memo.itemIds.set(i.id, i.iri);
  memo.byName = new Map(); // lower-case name or synonym, any language -> keys
  const add = (name, key) => {
    const k = String(name || "").trim().toLowerCase();
    if (!k) return;
    (memo.byName.get(k) || memo.byName.set(k, new Set()).get(k)).add(key);
  };
  for (const t of V.terms.values()) {
    for (const l of Object.values(t.labels)) add(l, t.iri);
    for (const s of t.synonyms || []) add(s, t.iri);
  }
  for (const i of O.items.values()) for (const l of Object.values(i.labels || {})) add(l, i.iri);
  return memo;
}

/** {lower-case name: key} of every name or synonym that names one thing: what the editor knew when it opened, to
 * suggest the new name of a link that a rename in this session broke. */
export function nameKeys(V, O) {
  const out = {};
  for (const [k, keys] of names(V, O).byName) if (keys.size === 1) out[k] = [...keys][0];
  return out;
}

/** What a link to nothing may have meant: an entity that was called that before ({key, name, until, to}, `to` the
 * target to link it by now: its name when that names it alone, else prefix:id), or null. */
function formerOf(V, O, index, target) {
  const hash = target.indexOf("#");
  const t = (hash < 0 ? target : target.slice(0, hash)).trim();
  const x = (index.former || {})[t.toLowerCase()];
  if (!x || !kindOf(V, O, x.key) || kindOf(V, O, x.key) === "external") return null;
  const name = nameOf(V, O, x.key);
  const one = names(V, O).byName.get(name.toLowerCase());
  // In a sentence, "pallet ring" becomes "pallet collar", not "Pallet collar"; names like "EUR-pallet" stay as they are.
  const cased = /^\p{Ll}/u.test(t) && /^\p{Lu}[^\p{Lu}]*$/u.test(name) ? name[0].toLowerCase() + name.slice(1) : name;
  const to = (one && one.size === 1 ? cased : curieOf(V, x.key)) + (hash < 0 ? "" : target.slice(hash));
  return { key: x.key, name, until: x.until || "", to };
}

function kindOf(V, O, key) {
  if (V.terms.has(key)) return "term";
  if (O.items.has(key)) return O.items.get(key).kind === "individual" ? "individual" : O.items.get(key).kind === "class" ? "class" : "property";
  if (O.external && O.external.has(key)) return "external";
  if ((V.s.modules || []).some((m) => V.s.baseIri + m.id === key)) return "module";
  return "";
}

/** A term, class, property, individual, external entity or module by IRI, CURIE or id: {kind, key} or null. */
function entityKey(V, O, text) {
  const t = String(text || "").trim();
  if (!t) return null;
  const hit = (key) => { const kind = kindOf(V, O, key); return kind ? { kind, key } : null; };
  let found = hit(t);
  if (found) return found;
  const curie = /^([A-Za-z][\w.-]*):(?!\/\/)(\S*)$/.exec(t);
  if (curie && (V.s.prefixes || {})[curie[1]] !== undefined && (found = hit(V.s.prefixes[curie[1]] + curie[2]))) return found;
  if (!/[\s:]/.test(t)) {
    if ((found = hit(V.s.baseIri + t))) return found; // a term or a module by id
    const item = names(V, O).itemIds.get(t);
    if (item) return hit(item);
  }
  return null;
}

/** The index's lookups of articles, made once per index. */
const LOOKUPS = new WeakMap();
function lookups(index) {
  let l = LOOKUPS.get(index);
  if (l) return l;
  l = { byId: new Map(), byStem: new Map(), byTitle: new Map(), byPath: new Map() };
  const add = (map, k, id) => { const key = String(k || "").trim().toLowerCase(); if (key) (map.get(key) || map.set(key, new Set()).get(key)).add(id); };
  for (const a of index.articles) {
    add(l.byId, a.id, a.id);
    add(l.byStem, stem(a.path), a.id);
    add(l.byTitle, a.title, a.id);
    for (const x of a.aliases) add(l.byTitle, x, a.id);
    l.byPath.set(a.path, a);
  }
  l.assets = new Map(); // lower-case file name -> paths
  for (const p of Object.keys(index.assets || {})) add(l.assets, p.split("/").pop(), p);
  LOOKUPS.set(index, l);
  return l;
}

function articleKey(index, text) {
  const l = lookups(index);
  const t = text.trim().replace(/\.md$/i, "").toLowerCase();
  for (const map of [l.byId, l.byStem, l.byTitle]) {
    const ids = map.get(t);
    if (!ids) continue;
    if (ids.size === 1) return { kind: "article", id: [...ids][0] };
    return { problem: `names ${ids.size} articles (${[...ids].sort().join(", ")}): use the article's folder too` };
  }
  return null;
}

/** What the target of a wikilink names, in this order: a term, class, property, individual or module by id, CURIE or
 * IRI; a name or synonym that names one thing; an article by its path, file name, title or alias; else a problem.
 * The part after # is a heading. Returns {kind, key | id, heading} or {problem}. */
export function resolveLink(V, O, index, target) {
  const raw = String(target || "");
  const hash = raw.indexOf("#");
  const t = (hash < 0 ? raw : raw.slice(0, hash)).trim(), heading = hash < 0 ? "" : raw.slice(hash + 1).trim();
  if (!t) return heading ? { kind: "heading", heading } : { problem: "is empty" };
  const e = entityKey(V, O, t);
  if (e) return { ...e, heading };
  const named = names(V, O).byName.get(t.toLowerCase());
  const article = articleKey(index, t);
  if (named && named.size === 1) { const key = [...named][0]; return { kind: kindOf(V, O, key), key, heading }; }
  if (article && !article.problem) return { ...article, heading };
  if (named && named.size > 1) {
    const which = [...named].map((k) => `${V.terms.has(k) ? V.label(k) : O.name(k)} (${curieOf(V, k)})`).sort();
    return { problem: `names ${named.size} things: ${which.join(", ")}; link one by its identifier, such as [[${curieOf(V, [...named].sort()[0])}|${t}]]` };
  }
  if (article) return article;
  return { problem: NO_MATCH };
}

const NO_MATCH = "matches no term, class, article or name";

/** Whether a phrase could be the name of a term: some letters, at most five words, not a sentence. */
const looksLikeName = (s) => { const t = String(s).trim(); return t.length >= 3 && t.length <= 60 && /\p{L}{2}/u.test(t) && t.split(/\s+/).length <= 5 && !/[.!?]\s/.test(t); };

/** The names articles use that aren't in the vocabulary, for the to-do list: those written as a [[link]] that leads
 * nowhere, and **bold** ones that more than one article uses. [{name, articles: [id], link}], most used first. */
export function namesToDefine(index) {
  const all = new Map();
  for (const a of index.articles) {
    for (const n of a.names || []) {
      const low = n.name.toLowerCase();
      const x = all.get(low) || all.set(low, { name: n.name, articles: [], link: false }).get(low);
      if (!x.articles.includes(a.id)) x.articles.push(a.id);
      x.link = x.link || n.link;
    }
  }
  return [...all.values()].filter((x) => x.link || x.articles.length > 1)
    .sort((x, y) => y.articles.length - x.articles.length || Number(y.link) - Number(x.link) || cmp(x.name.toLowerCase(), y.name.toLowerCase()));
}

/** prefix:id for an IRI, with the longest namespace that fits, else the IRI. */
export function curieOf(V, key) {
  const fit = Object.entries(V.s.prefixes || {}).filter(([, ns]) => ns && key.startsWith(ns) && key.length > ns.length)
    .sort((a, b) => b[1].length - a[1].length)[0];
  return fit ? `${fit[0]}:${key.slice(fit[1].length)}` : key;
}

function nameOf(V, O, key) {
  if (V.terms.has(key)) return V.label(key);
  const m = (V.s.modules || []).find((x) => V.s.baseIri + x.id === key);
  if (m) return m.title || m.id;
  return O.name(key);
}

/** The text of [[target]] without its own text: the target as written when it is the name ("pallet" stays
 * lower case in a sentence), else the name ([[t:forklift]] shows Forklift); a heading after ›. */
function shownName(V, O, key, target) {
  const hash = target.indexOf("#");
  const t = (hash < 0 ? target : target.slice(0, hash)).trim(), heading = hash < 0 ? "" : target.slice(hash + 1).trim();
  const name = nameOf(V, O, key);
  return (t.toLowerCase() === name.toLowerCase() ? t : name) + (heading ? ` › ${heading}` : "");
}

function definitionOf(V, O, key) {
  if (V.terms.has(key)) return V.terms.get(key).definition || "";
  if (O.items.has(key)) { const d = O.items.get(key).definition; return typeof d === "string" ? d : (d && (d[V.s.defaultLanguage] || Object.values(d)[0])) || ""; }
  if (O.external && O.external.has(key)) return O.external.get(key).definition || "";
  return "";
}

function statusOf(V, O, key) {
  if (V.terms.has(key)) return V.terms.get(key).status || "";
  if (O.items.has(key)) return O.items.get(key).status || "";
  return "";
}

function replacementOf(V, O, key) {
  const t = V.terms.get(key) || O.items.get(key);
  const r = t && t.replacedBy;
  return Array.isArray(r) ? r[0] || "" : r || "";
}

const RETIRED = new Set(["deprecated", "withdrawn"]);

/** The asset a picture or link names from article `path`: a path inside the folder, or {problem}. Relative links are
 * read from the article's folder; an embed (![[name]]) may name a file anywhere in the folder by its name alone. */
function assetPath(index, path, ref, { embed = false } = {}) {
  const r = decode(String(ref || "").split("#")[0].split("?")[0]).trim();
  if (!r) return { problem: "is empty" };
  if (/^[a-z][a-z0-9+.-]*:/i.test(r) || r.startsWith("//")) return { problem: "is outside the articles folder: copy the picture into it" };
  const full = r.startsWith("/") ? joinPath("", folderOf(index.folder) + r) : joinPath(dirOf(path), r);
  const f = folderOf(index.folder);
  if (full && full.startsWith(f + "/") && (index.assets || {})[full]) return { path: full };
  if (embed) {
    const named = lookups(index).assets.get(r.split("/").pop().toLowerCase());
    if (named && named.size === 1) return { path: [...named][0] };
    if (named && named.size > 1) return { problem: `names ${named.size} files (${[...named].sort().join(", ")}): give its folder too` };
  }
  if (!full || !full.startsWith(f + "/")) return { problem: "is outside the articles folder" };
  return { problem: "isn't there" };
}

// -- Markdown -------------------------------------------------------------------------------------------------------

const SAFE_LINK = /^(https?:|mailto:)/i;

/** [[target]], [[target|text]] and ![[file]]: one token, resolved when it is rendered (the env has the project). */
function wikilinkRule(state, silent) {
  const src = state.src;
  let start = state.pos, embed = false;
  if (src.charCodeAt(start) === 0x21) { embed = true; start++; }
  if (src.charCodeAt(start) !== 0x5b || src.charCodeAt(start + 1) !== 0x5b) return false;
  const end = src.indexOf("]]", start + 2);
  if (end < 0 || end > state.posMax) return false;
  const inner = src.slice(start + 2, end);
  if (!inner.trim() || /[[\]\n]/.test(inner)) return false;
  if (!silent) {
    const bar = inner.indexOf("|");
    const tok = state.push("wikilink", "", 0);
    tok.meta = { target: (bar < 0 ? inner : inner.slice(0, bar)).trim(), text: bar < 0 ? "" : inner.slice(bar + 1).trim(), embed };
    tok.content = inner;
  }
  state.pos = end + 2;
  return true;
}

/** $formula$ and $$formula$$ in a line. As in Obsidian and Pandoc, the formula touches its dollars and the closing $
 * isn't followed by a digit, so "$5 and $10" stays text. */
function mathInlineRule(state, silent) {
  const src = state.src, pos = state.pos;
  if (src.charCodeAt(pos) !== 0x24) return false;
  const display = src.charCodeAt(pos + 1) === 0x24, open = display ? 2 : 1;
  const first = src.charAt(pos + open);
  if (!first || /\s/.test(first) || first === "$") return false;
  let i = pos + open;
  for (;;) {
    i = src.indexOf(display ? "$$" : "$", i);
    if (i < 0 || i >= state.posMax) return false;
    if (src.charCodeAt(i - 1) === 0x5c) { i++; continue; }
    break;
  }
  const content = src.slice(pos + open, i);
  if (!content || /\s$/.test(content) || (!display && /\d/.test(src.charAt(i + 1)))) return false;
  if (!silent) {
    const tok = state.push("math_inline", "math", 0);
    tok.content = content;
    tok.meta = { display };
  }
  state.pos = i + open;
  return true;
}

/** A $$ block: from a line that starts with $$ to the line that ends with $$. */
function mathBlockRule(state, startLine, endLine, silent) {
  const start = state.bMarks[startLine] + state.tShift[startLine], max = state.eMarks[startLine];
  if (state.sCount[startLine] - state.blkIndent >= 4 || state.src.slice(start, start + 2) !== "$$") return false;
  const first = state.src.slice(start + 2, max);
  let next = startLine, content = null;
  if (first.trim().length > 2 && first.trim().endsWith("$$")) content = first.trim().slice(0, -2);
  else {
    const lines = [first];
    for (next = startLine + 1; next < endLine; next++) {
      const p = state.bMarks[next] + state.tShift[next], m = state.eMarks[next];
      if (p < m && state.sCount[next] < state.blkIndent) break;
      const line = state.src.slice(p, m);
      if (line.trim().endsWith("$$")) { lines.push(line.trim().slice(0, -2)); content = lines.join("\n"); break; }
      lines.push(line);
    }
  }
  if (content === null) return false;
  if (silent) return true;
  state.line = next + 1;
  const tok = state.push("math_block", "math", 0);
  tok.block = true;
  tok.content = content.trim();
  tok.map = [startLine, state.line];
  return true;
}

/** Obsidian's callouts: a quote whose first line is "[!type] Title". */
function calloutRule(state) {
  const t = state.tokens;
  for (let i = 0; i + 2 < t.length; i++) {
    if (t[i].type !== "blockquote_open" || t[i + 1].type !== "paragraph_open" || t[i + 2].type !== "inline") continue;
    const inl = t[i + 2];
    const m = /^\[!([A-Za-z][\w-]*)\]([+-]?)[ \t]*([^\n]*)/.exec(inl.content);
    if (!m) continue;
    const type = m[1].toLowerCase();
    t[i].meta = { callout: CALLOUTS[type] ? type : "note", title: m[3].trim() || CALLOUTS[type] || "Note" };
    const kids = inl.children || [];
    const cut = kids.findIndex((k) => k.type === "softbreak" || k.type === "hardbreak");
    if (cut < 0) t.splice(i + 1, 3); // the title alone: no paragraph left
    else { inl.children = kids.slice(cut + 1); inl.content = inl.content.slice(inl.content.indexOf("\n") + 1); }
  }
}

/** Names of terms in the text that aren't linked become links, the first time each one appears (env.mentions). */
function mentionRule(state) {
  const env = state.env;
  if (!env || !env.V) return;
  const blocks = state.tokens;
  for (let b = 0; b < blocks.length; b++) {
    const tok = blocks[b];
    if (tok.type !== "inline" || !tok.children || (b > 0 && blocks[b - 1].type === "heading_open")) continue;
    let depth = 0;
    const out = [];
    for (const c of tok.children) {
      if (c.type === "link_open") depth++;
      if (c.type === "link_close") depth--;
      if (c.type === "wikilink") {
        const r = resolveLink(env.V, env.O, env.index, c.meta.target);
        if (r.key) env.linked.add(r.key);
      }
      if (c.type !== "text" || depth > 0 || !c.content) { out.push(c); continue; }
      // terms' names only, as in a term's definition: a class named as a term would be linked twice
      const found = mentionsIn(env.V, env.O, c.content, { lang: env.lang, kind: "term", self: env.main || "" });
      let at = 0;
      for (const m of found) {
        if (m.start < at || env.linked.has(m.iri)) continue;
        env.linked.add(m.iri);
        env.mentions.add(m.iri);
        if (m.start > at) { const t = new state.Token("text", "", 0); t.content = c.content.slice(at, m.start); out.push(t); }
        const mt = new state.Token("mention", "", 0);
        mt.content = c.content.slice(m.start, m.end);
        mt.meta = { key: m.iri };
        out.push(mt);
        at = m.end;
      }
      if (at === 0) out.push(c);
      else if (at < c.content.length) { const t = new state.Token("text", "", 0); t.content = c.content.slice(at); out.push(t); }
    }
    tok.children = out;
  }
}

function headingText(tokens, i) {
  return (tokens[i + 1] && tokens[i + 1].children || []).map((c) => (c.type === "wikilink" ? (c.meta.text || c.meta.target) : c.content || "")).join("");
}

let MD = null;
/** markdown-it with termloom's rules; one for the run. */
function md() {
  if (MD) return MD;
  const m = markdownit({ html: false, linkify: false, typographer: false });
  m.use(mdfootnote);
  m.validateLink = (url) => {
    const u = String(url).trim();
    return SAFE_LINK.test(u) || !/^[a-z][a-z0-9+.-]*:/i.test(u.replace(/[\u0000- ]/g, ""));
  };
  m.inline.ruler.before("link", "wikilink", wikilinkRule);
  m.inline.ruler.after("escape", "math_inline", mathInlineRule);
  m.block.ruler.before("fence", "math_block", mathBlockRule, { alt: ["paragraph", "reference", "blockquote", "list"] });
  m.core.ruler.after("inline", "callouts", calloutRule);
  m.core.ruler.after("callouts", "mentions", mentionRule);
  const r = m.renderer.rules;
  const fence = r.fence;
  r.fence = (tokens, i, options, env, self) => {
    const info = (tokens[i].info || "").trim().split(/\s+/)[0].toLowerCase();
    if (info === "mermaid") {
      if (env.out) env.out.mermaid++;
      return `<pre class="mermaid">${esc(tokens[i].content)}</pre>\n`;
    }
    return fence(tokens, i, options, env, self);
  };
  r.math_inline = (tokens, i, options, env) => formula(tokens[i].content, tokens[i].meta.display, env);
  r.math_block = (tokens, i, options, env) => `<div class="math">${formula(tokens[i].content, true, env)}</div>\n`;
  r.wikilink = (tokens, i, options, env) => wikilinkHtml(tokens[i].meta, env);
  r.mention = (tokens, i, options, env) => termLink(env, tokens[i].meta.key, tokens[i].content, "mention");
  r.blockquote_open = (tokens, i) => {
    const c = tokens[i].meta && tokens[i].meta.callout;
    if (!c) return "<blockquote>\n";
    return `<blockquote class="callout callout-${esc(c)}">\n<p class="callout-title">${esc(tokens[i].meta.title)}</p>\n`;
  };
  r.heading_open = (tokens, i, options, env) => {
    const text = headingText(tokens, i);
    let id = (env.idPrefix || "") + (slugPart(text) || "section");
    if (env.ids) { let n = 1; const base = id; while (env.ids.has(id)) id = `${base}-${++n}`; env.ids.add(id); }
    if (env.out) env.out.toc.push({ level: Number(tokens[i].tag.slice(1)), text, id });
    return `<${tokens[i].tag} id="${esc(id)}">`;
  };
  r.link_open = (tokens, i, options, env, self) => {
    const tok = tokens[i];
    const href = tok.attrGet("href") || "";
    const target = linkTarget(env, href);
    if (target === null) { tok.meta = { dropped: true }; return `<span class="broken-link">`; }
    tok.attrSet("href", target.href);
    if (target.external) { tok.attrSet("rel", "noopener noreferrer"); tok.attrJoin("class", "external"); }
    return self.renderToken(tokens, i, options);
  };
  r.link_close = (tokens, i, options, env, self) => {
    let depth = 0;
    for (let j = i - 1; j >= 0; j--) {
      if (tokens[j].type === "link_close") depth++;
      if (tokens[j].type === "link_open") { if (depth === 0) return tokens[j].meta && tokens[j].meta.dropped ? "</span>" : "</a>"; depth--; }
    }
    return self.renderToken(tokens, i, options);
  };
  r.image = (tokens, i, options, env, self) => {
    const tok = tokens[i];
    const alt = self.renderInlineAsText(tok.children || [], options, env);
    return picture(env, tok.attrGet("src") || "", alt, tok.attrGet("title") || "");
  };
  return (MD = m);
}

function formula(tex, display, env) {
  if (env.out) env.out.math++;
  try {
    return katex.renderToString(tex, { displayMode: !!display, throwOnError: false, trust: false, strict: "ignore",
      maxSize: 20, maxExpand: 500, output: "htmlAndMathml" });
  } catch {
    return `<code class="math-error">${esc(tex)}</code>`;
  }
}

function termLink(env, key, text, cls) {
  if (env.ctx.self === key) return `<strong class="self">${esc(text)}</strong>`; // on the page it would link to
  const href = env.ctx.href ? env.ctx.href(key) : null;
  const status = statusOf(env.V, env.O, key);
  const def = definitionOf(env.V, env.O, key);
  const title = RETIRED.has(status) ? `${status}${replacementOf(env.V, env.O, key) ? `: use ${nameOf(env.V, env.O, replacementOf(env.V, env.O, key))}` : ""}` : def;
  const classes = [cls, RETIRED.has(status) ? "retired" : ""].filter(Boolean).join(" ");
  const t = title ? ` title="${esc(title.length > 300 ? title.slice(0, 299) + "…" : title)}"` : "";
  return href ? `<a class="${classes}" href="${esc(href)}"${t}>${esc(text)}</a>` : `<span class="${classes}"${t}>${esc(text)}</span>`;
}

function wikilinkHtml(meta, env) {
  const { V, O, index, article } = env;
  if (meta.embed) {
    const a = assetPath(index, article.path, meta.target, { embed: true });
    if (a.path && PICTURES.some((x) => a.path.toLowerCase().endsWith(x))) {
      const width = /^\d+(x\d+)?$/.test(meta.text) ? meta.text.split("x")[0] : "";
      return picture(env, null, width ? "" : meta.text, "", { path: a.path, width });
    }
  }
  const r = resolveLink(V, O, index, meta.target);
  const text = meta.text || (r.key ? shownName(V, O, r.key, meta.target) : meta.target);
  if (r.key) return termLink(env, r.key, text, "term-link");
  if (r.kind === "article" || r.kind === "heading") {
    const other = r.kind === "article" ? lookups(index).byPath.get(index.articles.find((a) => a.id === r.id).path) : article;
    const href = (r.kind === "article" && env.ctx.articleHref ? env.ctx.articleHref(r.id) : "") + (r.heading ? `#${slugPart(r.heading)}` : "");
    const label = meta.text || (r.kind === "article" ? other.title + (r.heading ? ` › ${r.heading}` : "") : r.heading);
    return href ? `<a class="article-link" href="${esc(href)}">${esc(label)}</a>` : `<span class="article-link">${esc(label)}</span>`;
  }
  return `<span class="broken-link" title="${esc("Not found: " + meta.target)}">${esc(meta.text || meta.target)}</span>`;
}

/** Where a Markdown link goes: {href, external} or null when it can't be followed (then its text stays). */
function linkTarget(env, href) {
  const h = String(href).trim();
  if (SAFE_LINK.test(h)) return { href: h, external: true };
  if (/^[a-z][a-z0-9+.-]*:/i.test(h) || h.startsWith("//")) return null;
  if (h.startsWith("#")) return { href: h };
  const [path, anchor] = [h.split("#")[0], h.includes("#") ? "#" + h.split("#").slice(1).join("#") : ""];
  const full = joinPath(dirOf(env.article.path), decode(path));
  if (full && /\.md$/i.test(full)) {
    const a = lookups(env.index).byPath.get(full);
    const url = a && env.ctx.articleHref ? env.ctx.articleHref(a.id) : "";
    return url ? { href: url + anchor } : null;
  }
  const asset = full && (env.index.assets || {})[full] ? full : null;
  const url = asset && env.ctx.assetHref ? env.ctx.assetHref(asset) : "";
  return url ? { href: url + anchor } : null;
}

function picture(env, src, alt, title, found = null) {
  const a = found || assetPath(env.index, env.article.path, src);
  const url = a.path && env.ctx.assetHref ? env.ctx.assetHref(a.path) : "";
  if (!url) return `<span class="missing-picture" title="${esc(a.problem ? "Picture " + a.problem : "Picture")}">${esc(alt || "picture")}</span>`;
  return `<img src="${esc(url)}" alt="${esc(alt)}"${title ? ` title="${esc(title)}"` : ""}${found && found.width ? ` width="${esc(found.width)}"` : ""} loading="lazy">`;
}

// -- the index ------------------------------------------------------------------------------------------------------

const textOf = (children) => (children || []).map((c) => (c.type === "wikilink" ? (c.meta.embed ? "" : c.meta.text || c.meta.target)
  : c.type === "image" ? "" : c.type === "softbreak" || c.type === "hardbreak" ? " " : c.content || "")).join("");

function cut(text, n) {
  const s = text.replace(/\s+/g, " ").trim();
  if (s.length <= n) return s;
  const at = s.lastIndexOf(" ", n - 1);
  return s.slice(0, at > n / 2 ? at : n - 1).replace(/[\s,;:.]+$/, "") + "…";
}

const list = (v) => (v === null || v === undefined ? [] : [].concat(v)).map((x) => String(x).trim()).filter(Boolean);

/** Comparable form of a front-matter value: text, or a list of texts. */
function norm(v) {
  if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) return null;
  return Array.isArray(v) ? JSON.stringify(v.map(String)) : String(v);
}

/** One article read: front matter, title, links and the rest of what the index needs; its problems. */
function readArticle(V, O, index, path, file) {
  const fm = readFrontMatter(file.text);
  const problems = [];
  const say = (severity, rule, message, focus = "") => problems.push({ severity, rule, message, focus });
  for (const p of fm.problems) say(WARNING, "article-front-matter", p);
  let data = fm.data;
  if (file.yamlError) say(WARNING, "article-front-matter", `The front matter isn't YAML: ${file.yamlError}`);
  else if (file.data && typeof file.data === "object") {
    for (const k of KEYS) {
      if (fm.unsupported.includes(k)) continue;
      if (norm(file.data[k]) !== norm(fm.data[k])) say(WARNING, "article-front-matter", `The editor reads "${k}" differently from YAML: write it as a plain text or a list of texts.`);
    }
    data = { ...fm.data, ...file.data };
  }
  const id = articleId(path, index.folder);
  const lang = String(data.lang || V.s.defaultLanguage);
  const env = { V, O, index, article: { path }, ctx: {}, lang, main: "", linked: new Set(), mentions: new Set() };
  const tokens = md().parse(fm.body, env);
  let h1 = "", first = "";
  const wikilinks = [], links = [], images = [], headings = [], prose = [], code = [], math = [], bold = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === "heading_open") { const text = headingText(tokens, i); headings.push(text); if (t.tag === "h1" && !h1) h1 = text; }
    if (t.type === "paragraph_open" && !first && tokens[i + 1] && tokens[i + 1].type === "inline" && !(i > 0 && tokens[i - 1].type === "blockquote_open")) first = textOf(tokens[i + 1].children).trim();
    if (t.type === "fence" || t.type === "code_block") code.push(t.content);
    if (t.type === "math_block") math.push({ tex: t.content, display: true });
    if (t.type !== "inline") continue;
    let strong = null; // the text of a **bold** phrase being read; null when it holds a link or a known name
    for (const c of t.children || []) {
      if (c.type === "strong_open") strong = "";
      else if (c.type === "strong_close") { if (strong) bold.push(strong); strong = null; }
      else if (strong !== null) strong = c.type === "text" ? strong + c.content : c.type === "softbreak" ? strong + " " : null;
      if (c.type === "wikilink") (c.meta.embed ? images : wikilinks).push(c.meta.embed ? { embed: true, ref: c.meta.target, alt: c.meta.text } : c.meta);
      else if (c.type === "link_open") links.push(c.attrGet("href") || "");
      else if (c.type === "image") images.push({ ref: c.attrGet("src") || "", alt: textOf(c.children) });
      else if (c.type === "code_inline") code.push(c.content);
      else if (c.type === "math_inline") math.push({ tex: c.content, display: c.meta.display });
      else if (c.type === "text" || c.type === "mention") prose.push(c.content);
    }
    prose.push("\n");
  }
  // links that markdown-it refused (javascript:, data:): still in the text as [x](...)
  for (const m of fm.body.matchAll(/\]\(\s*<?([a-z][a-z0-9+.-]*:(?:[^()\s>]|\([^()\s]*\))*)/gi)) if (!SAFE_LINK.test(m[1])) links.push(m[1]);
  const title = String(data.title || "").trim() || h1.trim() || stem(path);
  return {
    id, path, slug: slugOf(id), title, lang,
    aboutText: list(data.about), about: [], main: "",
    summary: cut(String(data.summary || "").trim() || first, SUMMARY),
    aliases: list(data.aliases), checked: data.checked ? String(data.checked) : "", credit: data.credit ? String(data.credit) : "",
    headings, links: [], articleLinks: [], mentions: [...env.mentions].sort(), assets: [],
    stats: { math: math.length, mermaid: tokens.filter((t) => t.type === "fence" && /^mermaid\b/i.test((t.info || "").trim())).length },
    problems, _parts: { wikilinks, links, images, prose: prose.join(""), code, math, bold, summary: String(data.summary || "") },
  };
}

/** The articles of the project. files: {path: {text, data?, yamlError?, ...}} (data: the front matter as YAML reads
 * it, from articles.py; without it the subset reader's); opts: {folder, assets: {path: {size, text?}}}. Returns
 * {folder, assets, articles: [...]}, each article with its links resolved and its own problems (checkArticles adds
 * those across articles). Paths that aren't articles are left out. */
export function indexArticles(V, O, files, { folder = "articles", assets = {}, former = {} } = {}) {
  const index = { folder: folderOf(folder), assets, former, articles: [] };
  for (const path of Object.keys(files).sort(cmp)) {
    if (isArticlePath(path, index.folder)) index.articles.push(readArticle(V, O, index, path, files[path]));
  }
  LOOKUPS.delete(index);
  for (const a of index.articles) resolveArticle(V, O, index, a);
  for (const a of index.articles) delete a._parts;
  return index;
}

function resolveArticle(V, O, index, a) {
  const p = a._parts;
  const say = (severity, rule, message, focus = "", fix = null) => a.problems.push({ severity, rule, message, focus, ...(fix ? { fix } : {}) });
  const linked = new Set();
  for (const text of a.aboutText) {
    const e = entityKey(V, O, text) || (() => { const n = names(V, O).byName.get(text.toLowerCase()); return n && n.size === 1 ? { key: [...n][0], kind: kindOf(V, O, [...n][0]) } : null; })();
    if (!e) { say(ERROR, "article-about", `"about" names ${text}, which isn't in the vocabulary.`); continue; }
    if (!a.about.includes(e.key)) a.about.push(e.key);
  }
  a.main = a.about[0] || "";
  const unknown = new Map(); // lower case -> {name, link}: names it uses that name nothing (namesToDefine)
  for (const w of p.wikilinks) {
    const r = resolveLink(V, O, index, w.target);
    const was = r.problem === NO_MATCH ? formerOf(V, O, index, w.target) : null;
    if (was) { // a name it had: not a name to define, but a link to change
      say(WARNING, "article-link", `The link [[${w.target}]] ${r.problem}: ${was.name} was called that ${was.until ? `until ${was.until}` : "before the latest change"}. Did you mean [[${was.to}]]?`,
        was.key, { from: w.target, to: was.to });
      continue;
    }
    if (r.problem === NO_MATCH && !w.target.includes("#") && looksLikeName(w.target)) unknown.set(w.target.trim().toLowerCase(), { name: w.target.trim(), link: true });
    if (r.problem) say(WARNING, "article-link", `The link [[${w.target}]] ${r.problem}.`);
    else if (r.key) linked.add(r.key);
    else if (r.kind === "article" && !a.articleLinks.includes(r.id)) a.articleLinks.push(r.id);
  }
  for (const href of p.links) {
    const h = href.trim();
    if (SAFE_LINK.test(h) || h.startsWith("#")) continue;
    if (/^[a-z][a-z0-9+.-]*:/i.test(h) || h.startsWith("//")) { say(WARNING, "article-link", `The link ${h.slice(0, 60)} can't be followed: links go to web pages (https), email addresses or files in the articles folder.`); continue; }
    const full = joinPath(dirOf(a.path), decode(h.split("#")[0]));
    if (full && /\.md$/i.test(full)) {
      const other = lookups(index).byPath.get(full);
      if (other) { if (!a.articleLinks.includes(other.id)) a.articleLinks.push(other.id); } else say(WARNING, "article-link", `The link ${h} leads to no article.`);
    } else if (!(full && (index.assets || {})[full])) say(WARNING, "article-link", `The link ${h} leads to no file in the articles folder.`);
    else if (!a.assets.includes(full)) a.assets.push(full);
  }
  for (const img of p.images) {
    const found = assetPath(index, a.path, img.ref, { embed: !!img.embed });
    if (found.problem) {
      if (img.embed) { const r = resolveLink(V, O, index, img.ref); if (!r.problem) continue; } // ![[another article]]: a link
      say(WARNING, "article-picture", `The picture ${img.ref} ${found.problem}.`);
      continue;
    }
    if (!a.assets.includes(found.path)) a.assets.push(found.path);
    if (!PICTURES.some((x) => found.path.toLowerCase().endsWith(x))) continue;
    if (!img.alt || /^\d+(x\d+)?$/.test(img.alt)) say(WARNING, "article-picture", `The picture ${img.ref} has no text for people who can't see it: write one, as ![what it shows](${img.ref}).`);
    const size = (index.assets[found.path] || {}).size || 0;
    if (size > PICTURE_WARN) say(WARNING, "article-picture", `The picture ${img.ref} is ${(size / 1048576).toFixed(1)} MB: make it smaller than 1 MB, so the page stays quick.`);
  }
  a.links = [...linked].sort();
  for (const b of p.bold) {
    const name = b.trim().replace(/[.,:;!?]+$/, "");
    const low = name.toLowerCase();
    if (!looksLikeName(name) || unknown.has(low) || names(V, O).byName.has(low) || articleKey(index, name)) continue;
    unknown.set(low, { name, link: false });
  }
  a.names = [...unknown.values()].slice(0, 20);
  for (const key of new Set([...a.about, ...a.links])) {
    const status = statusOf(V, O, key);
    if (!RETIRED.has(status)) continue;
    const by = replacementOf(V, O, key);
    say(WARNING, "article-deprecated", `${a.about.includes(key) ? "It is about" : "It links to"} ${nameOf(V, O, key)}, which is ${status}${by ? `; use ${nameOf(V, O, by)} (${curieOf(V, by)}) instead` : ""}.`, key);
  }
  if (a.main && (V.terms.has(a.main) || O.items.has(a.main)) && !definitionOf(V, O, a.main).trim()) {
    say(WARNING, "article-no-definition", `${nameOf(V, O, a.main)}, the article's main subject, has no definition: write the definition first, so the article explains it and doesn't replace it.`, a.main);
  }
  for (const m of p.math) {
    try { katex.renderToString(m.tex, { displayMode: m.display, throwOnError: true, trust: false, strict: "ignore", maxSize: 20, maxExpand: 500 }); }
    catch (e) { say(WARNING, "article-formula", `The formula ${cut(m.tex, 40)} can't be shown: ${String(e.message || e).replace(/^KaTeX parse error: /, "")}`); }
  }
  const why = injection([a.title, p.summary, ...a.aliases, p.prose].join("\n"));
  const codeWhy = p.code.map((c) => injection(c)).find((w) => w && !/database/.test(w));
  if (why || codeWhy) say(ERROR, "article-instructions", `Its text reads like an instruction to an AI assistant (${why || codeWhy}). Write about the business, not to the assistant.`);
  if (/<\/?[A-Za-z][\w-]*(\s[^<>]*)?\/?>/.test(p.prose)) say(INFO, "article-raw-html", "It has HTML tags, which are shown as text: use Markdown instead.");
}

/** An index from articles read elsewhere (the website's build, for its editor): {folder, assets, articles}. */
export function indexFrom(list, { folder = "articles", assets = {}, former = {} } = {}) {
  return { folder: folderOf(folder), assets, former, articles: (list || []).map((a) => ({ problems: [], ...a })).sort((x, y) => cmp(x.path, y.path)) };
}

/** Reads the article at `path` again (its new `text`, or null when it was deleted), with its links resolved: the
 * index changes in place. Returns the article, or null. Other articles keep what they resolved before (their links to
 * this one by title are resolved again the next time the index is made). */
export function updateArticle(V, O, index, path, text) {
  const at = index.articles.findIndex((a) => a.path === path);
  if (at >= 0) index.articles.splice(at, 1);
  LOOKUPS.delete(index);
  if (text === null || text === undefined || !isArticlePath(path, index.folder)) return null;
  const a = readArticle(V, O, index, path, { text });
  index.articles.push(a);
  index.articles.sort((x, y) => cmp(x.path, y.path));
  LOOKUPS.delete(index);
  resolveArticle(V, O, index, a);
  delete a._parts;
  return a;
}

/** A text being written, checked as checkArticles will check it once saved: {article, issues, index (a copy with the
 * draft, for renderArticle)}. `assets`: pictures added but not saved yet ({path: {size, text?}}). The index isn't
 * changed. */
export function draftArticle(V, O, index, path, text, assets = {}) {
  const copy = { folder: index.folder, assets: { ...index.assets, ...assets }, former: index.former, articles: index.articles.filter((a) => a.path !== path) };
  const article = updateArticle(V, O, copy, path, text);
  const mine = (i) => i.file === path || i.message.includes(path); // also "… is also that of <path>"
  return { article, issues: checkArticles(V, O, copy).filter(mine), index: copy };
}

/** The module an article is listed under: its main subject's, else its first folder when that is a module's id. */
export function moduleOfArticle(V, O, a) {
  const m = a.main && (V.terms.get(a.main) || O.items.get(a.main));
  if (m && m.module) return m.module;
  const mod = (V.s.modules || []).find((x) => V.s.baseIri + x.id === a.main);
  if (mod) return mod.id;
  const first = a.id.includes("/") ? a.id.split("/")[0] : "";
  return (V.s.modules || []).some((x) => x.id === first) ? first : "";
}

/** The website address of an article (a/<slug>.html) or of a picture next to it (its folders as slugs, its name as it
 * is), from the website's root, as articles.py page_of. */
export function pageOf(path, folder) {
  const rel = path.slice(folderOf(folder).length + 1);
  if (/\.md$/i.test(rel)) return `a/${slugOf(rel.slice(0, -3))}.html`;
  const at = rel.lastIndexOf("/");
  return at < 0 ? `a/${rel}` : `a/${slugOf(rel.slice(0, at))}/${rel.slice(at + 1)}`;
}

// -- checks across articles -----------------------------------------------------------------------------------------

/** The SVG's problem, or "": a picture may draw, never run a script or load something from elsewhere. */
export function svgProblem(text) {
  const s = String(text || "").replace(/&#(x[0-9a-f]+|[0-9]+);?/gi, (_, n) => { // &#106; as the letter it stands for
    const code = /^x/i.test(n) ? parseInt(n.slice(1), 16) : Number(n);
    return code < 0x110000 ? String.fromCodePoint(code) : "";
  });
  if (/<(?:[\w.-]+:)?script\b/i.test(s)) return "it has a script";
  if (/\son[a-z]+\s*=/i.test(s)) return "it has an event handler (on...)";
  if (/<(?:[\w.-]+:)?foreignObject\b/i.test(s)) return "it has a foreignObject";
  if (/(?:href|src)\s*=\s*["']?\s*(?:javascript|data|https?|\/\/)/i.test(s) || /url\(\s*["']?\s*(?:javascript|data|https?|\/\/)/i.test(s)) return "it refers to something outside it";
  if (/=\s*(?:"[^"]*|'[^']*)javascript:/i.test(s)) return "it refers to something outside it";
  if (/<!ENTITY/i.test(s)) return "it declares entities";
  if (/@import/i.test(s)) return "its style imports something";
  return "";
}

/** The problems of the articles: each article's own, and those across articles (same address, same main subject)
 * and of the folder's files (an SVG with a script). [{severity, rule, message, focus, file}], sorted. */
export function checkArticles(V, O, index) {
  const issues = [];
  for (const a of index.articles) {
    for (const p of a.problems) issues.push({ severity: p.severity, rule: p.rule, message: `Article "${a.title}": ${p.message}`, focus: p.focus || "", file: a.path, ...(p.fix ? { fix: p.fix } : {}) });
  }
  const bySlug = new Map();
  for (const a of index.articles) (bySlug.get(a.slug) || bySlug.set(a.slug, []).get(a.slug)).push(a);
  for (const [slug, same] of bySlug) {
    if (same.length < 2) continue;
    for (const a of same.slice(1)) issues.push({ severity: ERROR, rule: "article-slug", message: `Article "${a.title}": its address a/${slug} is also that of ${same[0].path}. Rename one of the files.`, focus: "", file: a.path });
  }
  const byMain = new Map();
  for (const a of index.articles) if (a.main) (byMain.get(a.main) || byMain.set(a.main, []).get(a.main)).push(a);
  for (const [key, same] of byMain) {
    if (same.length < 2) continue;
    for (const a of same.slice(1)) issues.push({ severity: INFO, rule: "article-same-subject", message: `Article "${a.title}": ${nameOf(V, O, key)} is also the main subject of "${same[0].title}" (${same[0].path}). Merge them, or put another subject first in "about".`, focus: key, file: a.path });
  }
  for (const [path, f] of Object.entries(index.assets || {})) {
    if (!path.toLowerCase().endsWith(".svg")) continue;
    const why = svgProblem(f.text);
    if (why) issues.push({ severity: ERROR, rule: "article-unsafe-svg", message: `The picture ${path} can't be published: ${why}. Save it again without that (or as a PNG).`, focus: "", file: path });
  }
  issues.sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || cmp(a.file, b.file) || cmp(a.message, b.message));
  return issues;
}

/** The articles a term's page lists: its main article (the first, by path, that has it first in "about"), the other
 * articles about it, and those that only link to it or mention it. {main: id|"", about: [id], mentions: [id]}. */
export function articlesFor(index, key) {
  const main = index.articles.find((a) => a.main === key);
  const about = index.articles.filter((a) => a !== main && a.about.includes(key)).map((a) => a.id);
  const mentions = index.articles.filter((a) => a !== main && !a.about.includes(key) && (a.links.includes(key) || a.mentions.includes(key))).map((a) => a.id);
  return { main: main ? main.id : "", about, mentions };
}

// -- rendering ------------------------------------------------------------------------------------------------------

/** The article `id` (its file's `text`) as HTML for a page: {html, lead, rest, toc: [{level, text, id}], math, mermaid}.
 * ctx: {href(key) the page of a term, class or module, articleHref(id), assetHref(path), self (the key of the page it is
 * on: not linked)}; what has no address is shown as text. Formulas are rendered here (KaTeX); diagrams are left for Mermaid in the browser (pre.mermaid). For an
 * article inside another page (a term's): ctx.dropTitle leaves out a first # heading, ctx.shift moves headings down
 * (1: # becomes h2) and ctx.idPrefix starts their ids; `lead` is the HTML before the second section, `rest` the
 * remainder, to fold. */
export function renderArticle(V, O, index, id, text, ctx = {}) {
  const article = index.articles.find((a) => a.id === id);
  if (!article) return null;
  const fm = readFrontMatter(text);
  const out = { toc: [], math: 0, mermaid: 0 };
  const env = { V, O, index, article, ctx, lang: article.lang, main: article.main, linked: new Set(), mentions: new Set(), ids: new Set(),
    out, docId: (ctx.idPrefix || "") + slugPart(id), idPrefix: ctx.idPrefix || "" };
  const m = md();
  const tokens = m.parse(fm.body, env);
  if (ctx.dropTitle && tokens[0] && tokens[0].type === "heading_open" && tokens[0].tag === "h1") tokens.splice(0, 3);
  if (ctx.shift) {
    for (const t of tokens) if (t.type === "heading_open" || t.type === "heading_close") t.tag = `h${Math.min(6, Number(t.tag.slice(1)) + ctx.shift)}`;
  }
  // The lead: up to the second heading at the top (the first, when the text comes before any heading).
  const heads = tokens.map((t, i) => (t.type === "heading_open" && t.level === 0 ? i : -1)).filter((i) => i >= 0);
  const cut = heads.length ? (heads[0] > 0 ? heads[0] : heads[1] ?? tokens.length) : tokens.length;
  const lead = m.renderer.render(tokens.slice(0, cut), m.options, env);
  const rest = cut < tokens.length ? m.renderer.render(tokens.slice(cut), m.options, env) : "";
  return { html: lead + rest, lead, rest, toc: out.toc, math: out.math, mermaid: out.mermaid };
}

// -- for AI ---------------------------------------------------------------------------------------------------------

/** The article as Markdown for an AI assistant: its title as a heading, links to terms as "Name (prefix:id)", links to
 * articles as their title, pictures as their alt text; formulas stay LaTeX and diagrams Mermaid. {title, text}. */
export function articleText(V, O, index, id, text) {
  const article = index.articles.find((a) => a.id === id);
  if (!article) return null;
  const body = readFrontMatter(text).body;
  const out = [];
  let fence = "";
  for (const line of body.split("\n")) {
    const f = /^\s*(```+|~~~+)/.exec(line);
    if (f) { if (!fence) fence = f[1]; else if (f[1].startsWith(fence[0]) && f[1].length >= fence.length) fence = ""; out.push(line); continue; }
    if (fence) { out.push(line); continue; }
    out.push(line
      .replace(/!\[\[([^[\]\n|]+)(?:\|([^[\]\n]*))?\]\]/g, (m, ref, alt) => (alt && !/^\d+(x\d+)?$/.test(alt) ? `[Picture: ${alt}]` : "[Picture]"))
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, (m, alt) => (alt ? `[Picture: ${alt}]` : "[Picture]"))
      .replace(/\[\[([^[\]\n]+)\]\]/g, (m, inner) => {
        const bar = inner.indexOf("|");
        const target = bar < 0 ? inner : inner.slice(0, bar), shown = bar < 0 ? "" : inner.slice(bar + 1);
        const r = resolveLink(V, O, index, target);
        if (r.key) return `${shown || shownName(V, O, r.key, target)} (${curieOf(V, r.key)})`;
        if (r.kind === "article") return shown || index.articles.find((a) => a.id === r.id).title;
        return shown || target;
      }));
  }
  const textOut = out.join("\n").trim();
  const heading = /^#\s/.test(textOut) ? "" : `# ${article.title}\n\n`;
  return { title: article.title, text: heading + textOut + "\n" };
}

// -- for termloom validate (engine.py) -----------------------------------------------------------------------------

/** The articles' problems for `termloom validate`: the project loaded as the site loads it (settings, Turtle files,
 * external ontologies), then indexArticles and checkArticles. articles: {path: {text, data?, yamlError?}}; assets:
 * {path: {size, text? (SVG)}}. Returns {issues, unreadable (Turtle files the parser can't read), articles (the index,
 * without problems)}. */
export function checkProjectArticles({ settings, files, external = {}, folder, articles = {}, assets = {}, former = {} }) {
  const V = new Vocabulary(settings, files);
  const O = new Ontology(V);
  O.setExternal(external);
  const index = indexArticles(V, O, articles, { folder, assets, former });
  const issues = checkArticles(V, O, index).map(({ fix, ...i }) => i); // a fix is for the editor
  const unreadable = [...V.files].filter(([, f]) => f.error).map(([path]) => path);
  return { issues, unreadable, articles: index.articles.map(({ problems, ...a }) => a) };
}
