// Articles without their Markdown: the front matter, what a name or a link means, the articles of a term, and addresses.
// articles.js reads and draws the text itself. Pure, without the DOM.
//
//   readFrontMatter(text)                  {data, order, raw, unsupported, body, bodyLine, present, problems}: the
//                                          YAML subset the editor reads and writes (what Obsidian's Properties write)
//   writeFrontMatter(fm)                   the front matter as termloom writes it, "" when there is nothing to write
//   isArticlePath(path, folder)            whether a project file is an article (.md below the folder; names that
//                                          start with _ or . are reserved, such as _terms/ and .obsidian/)
//   articleId(path, folder), slugOf(id)    an article's id (its path in the folder, without .md) and its address' slug
//   nameKeys(V, O)                         {lower-case name: key} of the names that name one thing now
//   resolveLink(V, O, index, target)       what a wikilink's target names: {kind, key|id|path, heading} or {problem}
//                                          (kind "table": a table or column of the data, [[data:train-stop]])
//   moduleArticlesFirst(V, list)           the list with the articles about a whole module first
//   splitLink(inner)                       {target, text} of what is between [[ and ]]
//   articlesFor(index, key, term)          {main, about, mentions}: the articles a term's page lists (ids); term: the
//                                          one a class or individual models, whose articles its page lists too
//   versionsOf(index, id)                  the article and its translations, the original first
//   indexFrom(list, opts)                  an index from a list made elsewhere (the website editor's snapshot)
//   moduleOfArticle(V, O, a), pageOf(path, folder)  the module it is listed under; its address on the website
//   namesToDefine(index)                   names articles use that aren't in the vocabulary (unresolved [[links]],
//                                          **bold** names in more than one article), for the steward's to-do list

import { schemeIri } from "./modules.js";
import { NS } from "./turtle.js";

/** Front-matter keys termloom knows, in the order it writes them; any other key is kept as it was. */
export const KEYS = ["title", "about", "lang", "translates", "summary", "checked", "checked_by", "aliases", "unlinked", "credit"];
const LISTS = new Set(["about", "aliases", "unlinked"]);
export const PICTURES = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"];
export const PICTURE_WARN = 1024 * 1024; // bytes: a picture over 1 MB makes pages slow
export const PICTURE_LIMIT = 5 * 1024 * 1024; // bytes: the editor doesn't add a bigger one (articles.py)

export const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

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

export const folderOf = (folder) => String(folder || "").replace(/^\.?\/+|\/+$/g, "");

/** Whether `path` (relative to the project, with /) is an article in `folder`: a .md file in it, without a part
 * that starts with _ (reserved for termloom: _terms/) or . (.obsidian/). */
export function isArticlePath(path, folder) {
  const f = folderOf(folder);
  if (!f || !path.startsWith(f + "/") || !/\.md$/i.test(path)) return false;
  return !path.slice(f.length + 1).split("/").some((part) => !part || part.startsWith("_") || part.startsWith("."));
}

export const articleId = (path, folder) => path.slice(folderOf(folder).length + 1).replace(/\.md$/i, "");

export const slugPart = (text) => text.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\x00-\x7f]/g, "")
  .replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase();

/** The slug of an article's address (a/<slug>.html): each folder and the name in a-z, 0-9 and -. */
export const slugOf = (id) => id.split("/").map((p) => slugPart(p) || "article").join("/");

export const stem = (path) => path.split("/").pop().replace(/\.[^.]*$/, "");

export const dirOf = (path) => path.split("/").slice(0, -1).join("/");

/** `rel` (a link in a file in `dir`) as a path from the project's root, or null when it leaves the root. */
export function joinPath(dir, rel) {
  const parts = dir ? dir.split("/") : [];
  for (const p of rel.split("/")) {
    if (p === "" || p === ".") continue;
    if (p === "..") { if (!parts.length) return null; parts.pop(); } else parts.push(p);
  }
  return parts.join("/");
}

export const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

// -- what a target names --------------------------------------------------------------------------------------------

/** The vocabulary's lookups for links, kept until a file changes (V.version). */
export function names(V, O) {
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

/** The one thing that `name` names, by a name or synonym in any language, or "". A term and what models it (a class,
 * property or individual that says so) often have one name: then it is the term. */
export function nameKey(V, O, name) {
  const keys = names(V, O).byName.get(String(name || "").trim().toLowerCase());
  if (!keys) return "";
  if (keys.size === 1) return [...keys][0];
  const terms = [...keys].filter((k) => V.terms.has(k));
  return terms.length === 1 && [...keys].every((k) => k === terms[0] || (O.items.get(k) || {}).term === terms[0]) ? terms[0] : "";
}

/** What an id, prefix:id, IRI or name names: {kind, key} or null. A bare word that is both a term's name and the id of
 * the class that models it ("Station") is the term, as it is in lower case. */
export function namedEntity(V, O, text) {
  const e = entityKey(V, O, text), key = nameKey(V, O, text);
  if (e && !(key && !String(text).includes(":") && V.terms.has(key) && (O.items.get(e.key) || {}).term === key)) return e;
  return key ? { kind: kindOf(V, O, key), key } : null;
}

/** What is between [[ and ]]: {target, text}. In a table the line is often written as \|, as Obsidian does. */
export function splitLink(inner) {
  const m = /^(.*?)\\?\|(.*)$/s.exec(inner);
  return m ? { target: m[1].trim(), text: m[2].trim() } : { target: inner.trim(), text: "" };
}

/** {lower-case name: key} of every name or synonym that names one thing: what the editor knew when it opened, to
 * suggest the new name of a link that a rename in this session broke. */
export function nameKeys(V, O) {
  const out = {};
  for (const k of names(V, O).byName.keys()) { const key = nameKey(V, O, k); if (key) out[k] = key; }
  return out;
}

export function kindOf(V, O, key) {
  if (V.terms.has(key)) return "term";
  if (O.items.has(key)) return O.items.get(key).kind === "individual" ? "individual" : O.items.get(key).kind === "class" ? "class" : "property";
  if (O.external && O.external.has(key)) return "external";
  if ((V.s.modules || []).some((m) => schemeIri(V.s, m) === key)) return "module";
  return "";
}

/** A term, class, property, individual, external entity or module by IRI, CURIE or id: {kind, key} or null. */
export function entityKey(V, O, text) {
  const t = String(text || "").trim();
  if (!t) return null;
  const hit = (key) => { const kind = kindOf(V, O, key); return kind ? { kind, key } : null; };
  let found = hit(t);
  if (found) return found;
  const curie = /^([A-Za-z][\w.-]*):(?!\/\/)(\S*)$/.exec(t);
  if (curie && (V.s.prefixes || {})[curie[1]] !== undefined && (found = hit(V.s.prefixes[curie[1]] + curie[2]))) return found;
  if (!/[\s:]/.test(t)) {
    if ((found = hit(V.s.baseIri + t) || hit(schemeIri(V.s, t)))) return found; // a term or a module by id
    const item = names(V, O).itemIds.get(t);
    if (item) return hit(item);
  }
  return null;
}

const MEANING = [["name", [NS.skos + "prefLabel", NS.rdfs + "label"]], ["definition", [NS.skos + "definition"]],
  ["usage rule", [NS.cmnsav + "usageNote"]], ["scope note", [NS.skos + "scopeNote"]], ["broader", [NS.skos + "broader", NS.rdfs + "subClassOf", NS.rdfs + "subPropertyOf"]],
  ["domain", [NS.rdfs + "domain"]], ["range", [NS.rdfs + "range"]]];
const THINGS = new Set(["broader", "domain", "range"]);

/** Which parts of an entity's meaning differ between two graphs, in words: what makes the articles about it "may be out
 * of date" (model/articles.py out_of_date). Its name counts in the main language only; "facts" are its relations of the
 * project's own (in `ns`), "status" is being retired. */
export function meaningChanges(before, after, key, lang, ns = "") {
  const s = { t: "iri", v: key };
  const texts = (g, field, preds) => preds.flatMap((p) => g.objects(s, p)).filter((o) => (THINGS.has(field) ? o.t === "iri" : o.t === "lit"))
    .filter((o) => field !== "name" || !o.lang || o.lang === lang).map((o) => `${o.lang || ""} ${o.v}`).sort().join("\n");
  const facts = (g) => g.about(s).filter((t) => t[1].v.startsWith(ns)).map((t) => `${t[1].v} ${t[2].v}`).sort().join("\n");
  const retired = (g) => g.objects(s, NS.adms + "status").some((o) => /\/(Deprecated|Withdrawn)$/.test(o.v))
    || g.objects(s, NS.owl + "deprecated").some((o) => o.v === "true");
  return [...MEANING.filter(([field, preds]) => texts(before, field, preds) !== texts(after, field, preds)).map(([field]) => field),
    ...(ns && facts(before) !== facts(after) ? ["facts"] : []), ...(retired(before) !== retired(after) ? ["status"] : [])];
}

/** The index's lookups of articles, made once per index. */
export const LOOKUPS = new WeakMap();

export function lookups(index) {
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

export function articleKey(index, text) {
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
 * IRI; a name or synonym that names one thing, or a term and what models it (the term); an article by its path, file name, title or alias; else a problem.
 * The part after # is a heading. Returns {kind, key | id, heading} or {problem}. */
export function resolveLink(V, O, index, target) {
  const raw = String(target || "");
  const hash = raw.indexOf("#");
  const t = (hash < 0 ? raw : raw.slice(0, hash)).trim(), heading = hash < 0 ? "" : raw.slice(hash + 1).trim();
  if (!t) return heading ? { kind: "heading", heading } : { problem: "is empty" };
  const e = namedEntity(V, O, t);
  if (e) return { ...e, heading };
  if (DATA_LINK.test(t)) return tableOf(index, t.replace(DATA_LINK, "").trim());
  const named = names(V, O).byName.get(t.toLowerCase());
  const article = articleKey(index, t);
  if (article && !article.problem) return { ...article, heading };
  if (named && named.size > 1) {
    const which = [...named].map((k) => `${V.terms.has(k) ? V.label(k) : O.name(k)} (${curieOf(V, k)})`).sort();
    return { problem: `names ${named.size} things: ${which.join(", ")}; link one by its identifier, such as [[${curieOf(V, [...named].sort()[0])}|${t}]]` };
  }
  if (article) return article;
  return { problem: NO_MATCH };
}

const DATA_LINK = /^data:/i;

/** The table or column that [[data:…]] names: a table by its name (with or without its schema) or its title, in any
 * spelling ("fct_train_stop", "train-stop", "Train stop"), then .column; source/ before it says which data source.
 * In one source an exact name goes before a title. Between sources nothing does: a source that is added later must not
 * change what an article shows, so a name that fits tables of two sources is a problem.
 * {kind: "table", source, table, column, name, title, href, card} or {problem}. index.tables: data.py for_articles.
 * @returns {any} */
function tableOf(index, text) {
  const all = index.tables || [];
  if (!all.length) return { problem: "names a table, but the project has no data source to look in" };
  const slash = text.indexOf("/");
  const source = slash > 0 ? all.find((s) => s.source === text.slice(0, slash).trim()) : null;
  if (slash > 0 && !source) return { problem: `names a data source that the project doesn't have (it has ${all.map((s) => s.source).join(", ")})` };
  const rest = source ? text.slice(slash + 1).trim() : text;
  const from = source ? [source] : all;
  const find = (name) => {
    const want = slugPart(name);
    if (!want) return [];
    return from.flatMap((s) => {
      const hits = s.tables.filter((t) => [t.name, t.name.split(".").pop(), t.title].some((x) => slugPart(x || "") === want));
      const exact = hits.filter((t) => t.name === name);
      return (exact.length === 1 ? exact : hits).map((t) => ({ s, t }));
    });
  };
  let hits = find(rest), column = "";
  const dot = rest.lastIndexOf(".");
  if (!hits.length && dot > 0) { hits = find(rest.slice(0, dot)); column = rest.slice(dot + 1).trim(); }
  if (!hits.length) {
    const closed = from.filter((s) => s.hidden).map((s) => s.source);
    return { problem: `names no table of the data${closed.length ? ` that the website shows (it doesn't show the tables of ${closed.join(", ")})` : ""}` };
  }
  if (hits.length > 1) return { problem: `names ${hits.length} tables: write ${hits.map((x) => `[[data:${x.s.source}/${x.t.name}]]`).join(" or ")}` };
  const { s, t } = hits[0];
  const found = { kind: "table", source: s.source, table: t.name, column: "", name: t.name, title: t.title || t.name, href: t.href, card: t.card || "" };
  if (!column) return found;
  const c = t.columns.find((x) => x.name.toLowerCase() === column.toLowerCase());
  if (!c) return { problem: `names no column of the table ${t.name}: it has no ${column}` };
  return { ...found, column: c.name, name: `${t.name}.${c.name}`, title: c.title || c.name, href: c.href || t.href };
}

/** The articles with those about a whole module first: the ones to read first. The rest stays in its order. */
export function moduleArticlesFirst(V, list) {
  const whole = new Set((V.s.modules || []).map((m) => schemeIri(V.s, m)));
  return [...list.filter((a) => whole.has(a.main)), ...list.filter((a) => !whole.has(a.main))];
}

export const NO_MATCH = "matches no term, class, article or name";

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

export function nameOf(V, O, key) {
  if (V.terms.has(key)) return V.label(key);
  const m = (V.s.modules || []).find((x) => schemeIri(V.s, x) === key);
  if (m) return m.title || m.id;
  return O.name(key);
}

/** The text of [[target]] without its own text: the target as written when it is the name ("pallet" stays
 * lower case in a sentence), else the name ([[t:forklift]] shows Forklift); a heading after ›. */
export function shownName(V, O, key, target) {
  const hash = target.indexOf("#");
  const t = (hash < 0 ? target : target.slice(0, hash)).trim(), heading = hash < 0 ? "" : target.slice(hash + 1).trim();
  const name = nameOf(V, O, key);
  return (t.toLowerCase() === name.toLowerCase() ? t : name) + (heading ? ` › ${heading}` : "");
}

/** An index from articles read elsewhere (the website's build, for its editor): {folder, assets, articles}. */
export function indexFrom(list, { folder = "articles", assets = {}, former = {}, tables = [], lang = "" } = {}) {
  return { folder: folderOf(folder), assets, former, tables, lang, articles: (list || []).map((a) => ({ problems: [], ...a })).sort((x, y) => cmp(x.path, y.path)) };
}

/** The module an article is listed under: its main subject's, else its first folder when that is a module's id. */
export function moduleOfArticle(V, O, a) {
  const m = a.main && (V.terms.get(a.main) || O.items.get(a.main));
  if (m && m.module) return m.module;
  const mod = (V.s.modules || []).find((x) => schemeIri(V.s, x) === a.main);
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

/** The article and its translations (`translates` in the front matter), the original first: one text in more languages. */
export function versionsOf(index, id) {
  const a = index.articles.find((x) => x.id === id);
  const first = (a && a.translationOf) || id;
  return index.articles.filter((x) => x.id === first || x.translationOf === first)
    .sort((x, y) => Number(x.id !== first) - Number(y.id !== first) || cmp(x.lang, y.lang));
}

/** The articles a term's page lists: its main article (the first, by path, that has it first in "about"), the other
 * articles about it, and those that only link to it or mention it. {main: id|"", about: [id], mentions: [id]}.
 * Of an article with translations only one is listed: the one in the vocabulary's language (index.lang), else the
 * original. `term`: the term that a class, property or individual models; the articles about that term are listed too. */
export function articlesFor(index, key, term = "") {
  const taken = new Set();
  const rank = (a) => (a.lang === index.lang ? 0 : a.translationOf ? 2 : 1);
  const pick = (list) => {
    const by = new Map(); // original's id -> the version to list
    for (const a of list) {
      const of = a.translationOf || a.id, was = by.get(of);
      if (!taken.has(of) && (!was || rank(a) < rank(was))) by.set(of, a);
    }
    for (const of of by.keys()) taken.add(of);
    return [...by.values()];
  };
  const all = pick(index.articles.filter((a) => a.about.includes(key)));
  const main = all.find((a) => a.main === key);
  const ofTerm = term ? pick(index.articles.filter((a) => a.about.includes(term))) : [];
  const about = [...all.filter((a) => a !== main), ...ofTerm.filter((a) => a.main === term), ...ofTerm.filter((a) => a.main !== term)];
  const mentions = pick(index.articles.filter((a) => a.links.includes(key) || a.mentions.includes(key)));
  return { main: main ? main.id : "", about: about.map((a) => a.id), mentions: mentions.map((a) => a.id) };
}
