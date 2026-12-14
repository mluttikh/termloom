// The website's entity pages, made with the editor's own page (page.js) when the site is built: termloom
// build calls load() once with the project, then render() for the pages, a few hundred at a time (engine.py).

import { Vocabulary } from "./model.js";
import { Ontology } from "./ontology.js";
import { entity, pageHtml, entityJson, entityText } from "./page.js";
import { toJsonLd } from "./turtle.js";
import { lensFigure, lensModel, lensLayout, lensSvgFile, lensMermaid, edgesOf } from "./lens.js";
import { mapTree, mapData } from "./map.js";
import { beforeModel, changesBetween } from "./compare.js";
import { networkGraph, networkLayout, networkData } from "./network.js";
import { search as agentSearch, neighbours as agentNeighbours } from "./agent.js";
import { withhold } from "./usage.js";
import { indexArticles, renderArticle, articlesFor, articleText, curieOf } from "./articles.js";

let V = null, O = null, urls = {}, site = "", diff = null, provenance = [];
// The articles (articles.js): {index, texts: {path: text}, url: {id: "a/x.html"}, assets: {path: "a/x.png"},
// info: {id: {updated, stale}}}, or null when the project has none.
let A = null;

/** Load the project: the editor's settings, its files {path: text}, the external ontologies (external.json)
 * each entity's page {key: "c/pallet.html"} and the site's address (site_url), if known. Returns the files the editor's parser can't read. */
export function load({ settings, files, external, urls: pageUrls, site: siteUrl = "", before = {}, provenance: records = [], articles = null }) {
  V = new Vocabulary(settings, files);
  provenance = records; // what AI drafted (provenance.py): marked on the pages while it holds
  O = new Ontology(V);
  O.setExternal(external);
  urls = pageUrls;
  site = siteUrl;
  // A website for a proposal: its files as they were (`before`), so Lens and the Map show what it does.
  diff = null;
  if (Object.keys(before || {}).length) {
    const was = beforeModel(V, O, before);
    diff = { before: was, changes: changesBetween(was, { V, O }, Object.keys(before)) };
  }
  A = articles ? loadArticles(articles) : null;
  return { unreadable: [...V.files].filter(([, f]) => f.error).map(([path]) => path) };
}

/** The Map's data: {"map/terms.js": script, "map/classes.js": script (when there are classes)}. Each script
 * calls TermloomMap(tree) (map.js mapData). dates: {key: "2026-12-01"}, when each last changed. */
export function mapFiles({ dates = {} }) {
  const out = {};
  for (const what of ["terms", "classes"]) {
    if (what === "classes" && !O.classes().length) continue;
    const data = mapData(mapTree(V, O, { what, dates, ...(diff ? { changes: diff.changes, removed: removedOf(diff) } : {}) }), urls);
    out[`map/${what}.js`] = `TermloomMap(${JSON.stringify(data)});\n`;
  }
  return out;
}

/** The Network's data (site.network): network/data.js, a script that hands it to the page. */
export function networkFiles({ dates = {} }) {
  const graph = networkGraph(V, O, { edgesOf, dates });
  const data = networkData(graph, networkLayout(graph), urls);
  return { "network/data.js": `TermloomNetwork(${JSON.stringify(data)});\n` };
}

/** The website's saved pictures (views/<name>.json with connections): for each {name, title, connections},
 * {figure (as on the pages), svg (a file of its own, linked to the website when its address is known),
 * mermaid, focus (the entity's name)}, or null when the entity isn't in the project. */
export function pictureFiles({ views }) {
  const out = {};
  const href = (k) => (urls[k] ? `../${urls[k]}` : null);
  const absolute = (k) => (site && urls[k] ? site + urls[k] : null);
  for (const { name, title, connections: c } of views) {
    const opts = { open: c.open || [], hidden: c.hidden || [], ...(diff || {}) };
    const model = lensModel(V, O, c.focus, opts);
    if (!model) { out[name] = null; continue; }
    out[name] = {
      figure: lensFigure(V, O, c.focus, { href, id: `view-${name}`, ...opts }),
      svg: lensSvgFile(model, lensLayout(model), { href: absolute, title }),
      mermaid: lensMermaid(model),
      focus: model.nodes[0].name,
    };
  }
  return out;
}

/** What a proposal removes: [{key, name, kind}]. */
function removedOf({ before, changes }) {
  return [...changes].filter(([, d]) => d === "removed").map(([key]) => ({ key, name: before.O.name(key), kind: before.V.terms.has(key) ? "term" : before.O.items.get(key)?.kind }));
}

// -- for termloom mcp (agent.js): the same entities and pages, asked for one at a time ---------------

/** The entities matching `text` (agent.js search), each with its name and its definition in the main language. */
export function search({ text, kinds, statuses, module, limit }) {
  return agentSearch(V, O, text, { kinds, statuses, module, limit }).map((hit) => {
    const d = entity(V, O, hit.key);
    const lang = V.s.defaultLanguage;
    return { ...hit, name: nameOfKey(hit.key), page: urls[hit.key] || "", definition: d ? (d.definitions[lang] || Object.values(d.definitions)[0] || "") : "" };
  });
}

/** Each entity's page data, as <page>.json has it (page.js entityJson), with its text (entityText) and the
 * entities it names, with the relation: [{json, text, neighbours}] or null for a key that isn't one. */
export function describe({ keys }) {
  return keys.map((key) => {
    const d = entity(V, O, key, { provenance });
    if (!d) return null;
    const page = urls[key] || "";
    // What agents read: never a text that reads like an instruction to them (validate reports it as an error).
    const withheld = withhold(d);
    const json = entityJson(d, { V, O, page });
    if (withheld.length) json.withheld = withheld;
    return { json, text: entityText(d, { V, O, page: page && site + page }), neighbours: agentNeighbours(d) };
  });
}

/** The names of entities, as the pages show them: {key: name}; an entity the project doesn't have is left out. */
export function names({ keys }) {
  const out = {};
  for (const k of keys) { const n = nameOfKey(k); if (n) out[k] = n; }
  return out;
}

/** An entity by its identifier, its IRI or its exact name (any language), or null. */
export function resolve({ text }) {
  const t = String(text || "").trim();
  if (!t) return null;
  if (V.terms.has(t) || O.items.has(t)) return t;
  if (V.terms.has(V.s.baseIri + t)) return V.s.baseIri + t;
  for (const i of O.items.values()) if (i.id === t) return i.iri;
  const low = t.toLowerCase();
  for (const x of V.terms.values()) if (x.id === t || Object.values(x.labels).some((l) => l.toLowerCase() === low)) return x.iri;
  for (const i of O.items.values()) if (Object.values(i.labels).some((l) => l.toLowerCase() === low)) return i.iri;
  return null;
}

function nameOfKey(k) {
  if (V.terms.has(k)) return V.label(k);
  if (O.items.has(k) || (O.external && O.external.has(k))) return O.name(k);
  return "";
}

/** Forget the project (after the last render), so its memory can be given back. */
export function unload() {
  V = O = diff = A = null;
  provenance = [];
  urls = {};
}

/**
 * The entities a page shows (other than itself), and the broader classes of the classes among them: if one
 * of them changes, the page may change too (an incremental build renders it again).
 */
function dependencies(d) {
  const out = new Set();
  const walk = (x) => {
    if (typeof x === "string") { if (x !== d.key && urls[x]) out.add(x); }
    else if (Array.isArray(x)) for (const y of x) walk(y);
    else if (x && typeof x === "object") for (const y of Object.values(x)) walk(y);
  };
  walk(d);
  for (const k of [...out]) if (O.items.get(k)?.kind === "class") for (const a of O.ancestors(k)) if (urls[a] && a !== d.key) out.add(a);
  return [...out].sort();
}

/**
 * Each page, or null for a key that isn't a term, class, property or individual: {html: its <article>, deps: the entities it shows (keys), ttl: its file, json:
 * its data (page.js entityJson), jsonld: its file (the page's Turtle) as JSON-LD, text: it in words (for llms-full.txt)}.
 * pages: [{key, history, repo, file, slots}], as pageHtml takes them. Pages are one folder deep (c/, o/, i/).
 */
export function render({ pages }) {
  const href = (k) => (urls[k] ? `../${urls[k]}` : null);
  return pages.map((p) => {
    const d = entity(V, O, p.key, { provenance });
    if (!d) return null;
    const file = V.files.get(d.path);
    const section = articleSection(p.key);
    const html = pageHtml(d, {
      V, O, href,
      home: { href: "../index.html", label: "Home" },
      moduleHref: (m) => `../m/${m.id}.html${d.kind === "term" ? "" : "#classes"}`,
      history: p.history || [], historyMore: p.repo ? p.repo.history : "",
      repo: p.repo || null, file: p.file || "", source: file?.text || "",
      slots: { connections: lensFigure(V, O, p.key, { href, ...(diff || {}) }), ...(p.slots || {}) },
      articles: section,
    });
    const page = urls[p.key] || "";
    const about = subjectOf(p.key); // the articles about it, as schema:subjectOf (only with the site's address)
    return {
      html,
      math: section ? section.math : 0,
      mermaid: section ? section.mermaid : 0,
      ttl: (file?.text || "") + (about.length ? `\n# Built: articles about it (not in the vocabulary's files)\n${about.map(([s, pr, o]) => `<${s.v}> <${pr.v}> <${o.v}> .`).join("\n")}\n` : ""),
      json: JSON.stringify(entityJson(d, { V, O, page }), null, 1) + "\n",
      jsonld: JSON.stringify(toJsonLd([...(file ? file.triples : []), ...about], { ...V.s.prefixes, ...(file?.prefixes || {}), schema: SCHEMA() }), null, 1) + "\n",
      text: entityText(d, { V, O, page: page && site + page }),
      deps: dependencies(d),
    };
  });
}

// -- articles (articles.js) ----------------------------------------------------------------------------------------

const MENTIONS_SHOWN = 5; // on a term's page: the articles that mention it, most recently changed first
const SCHEMA = () => (V.s.prefixes && V.s.prefixes.schema) || "https://schema.org/";

/** The articles from articles.py: {folder, articles: {path: {text, data|yamlError}}, assets: {path: {size}},
 * urls: {id: "a/x.html"}, assetUrls: {path: "a/x.png"}, info: {id: {updated, stale}}}. */
function loadArticles({ folder, articles, assets = {}, urls: pages = {}, assetUrls = {}, info = {} }) {
  const index = indexArticles(V, O, articles, { folder, assets });
  const texts = Object.fromEntries(Object.entries(articles).map(([path, f]) => [path, f.text]));
  return { index, texts, url: pages, assets: assetUrls, info, byId: new Map(index.articles.map((a) => [a.id, a])) };
}

/** The links of article HTML on a page `root` (such as "../") below the site's root. */
function articleLinks(root) {
  return {
    href: (k) => (urls[k] ? root + urls[k] : null),
    articleHref: (id) => (A.url[id] ? root + A.url[id] : null),
    assetHref: (path) => (A.assets[path] ? root + A.assets[path].split("/").map(encodeURIComponent).join("/") : null),
  };
}

const updated = (id) => (A.info[id] && A.info[id].updated) || "";
const staleOf = (id) => (A.info[id] && A.info[id].stale) || "";

/** The article section of an entity's page (page.js articlesHtml), or null when no article is about it or mentions it. */
function articleSection(key) {
  if (!A) return null;
  const f = articlesFor(A.index, key);
  if (!f.main && !f.about.length && !f.mentions.length) return null;
  const links = articleLinks("../");
  const entry = (id) => { const a = A.byId.get(id); return { title: a.title, href: links.articleHref(id), summary: a.summary, stale: staleOf(id) }; };
  const out = { main: null, about: f.about.map(entry), mentions: [], more: 0, math: 0, mermaid: 0 };
  if (f.main) {
    const a = A.byId.get(f.main);
    const r = renderArticle(V, O, A.index, a.id, A.texts[a.path], { ...links, self: key, dropTitle: true, shift: 1, idPrefix: "article-" });
    out.main = { title: a.title, href: links.articleHref(a.id), lead: r.lead, rest: r.rest, stale: staleOf(a.id), lang: a.lang !== V.s.defaultLanguage ? a.lang : "" };
    out.math = r.math;
    out.mermaid = r.mermaid;
  }
  const mentions = [...f.mentions].sort((x, y) => (updated(y) < updated(x) ? -1 : updated(y) > updated(x) ? 1 : 0) || (A.byId.get(x).title < A.byId.get(y).title ? -1 : 1));
  out.mentions = mentions.slice(0, MENTIONS_SHOWN).map((id) => ({ title: A.byId.get(id).title, href: links.articleHref(id) }));
  out.more = Math.max(0, mentions.length - MENTIONS_SHOWN);
  return out;
}

/** schema:subjectOf triples for the articles about `key`, with their addresses on the site (none without it). */
function subjectOf(key) {
  if (!A || !site) return [];
  const iri = (v) => ({ t: "iri", v });
  return A.index.articles.filter((a) => a.about.includes(key) && A.url[a.id])
    .map((a) => [iri(key), iri(SCHEMA() + "subjectOf"), iri(site + A.url[a.id].replace(/\.html$/, ""))]);
}

/** The module an article is listed under: its main subject's, else its first folder when that is a module's id. */
function moduleOfArticle(a) {
  const m = a.main && (V.terms.get(a.main) || O.items.get(a.main));
  if (m && m.module) return m.module;
  const mod = (V.s.modules || []).find((x) => V.s.baseIri + x.id === a.main);
  if (mod) return mod.id;
  const first = a.id.includes("/") ? a.id.split("/")[0] : "";
  return (V.s.modules || []).some((x) => x.id === first) ? first : "";
}

/** Every article, for the index page, module pages and search: [{id, url, title, summary, lang, module, main (name),
 * about: [{key, name, href}], updated, stale, headings, aliases}], by title. */
export function articleList() {
  if (!A) return [];
  return A.index.articles.map((a) => ({
    id: a.id, url: A.url[a.id] || "", title: a.title, summary: a.summary, lang: a.lang, module: moduleOfArticle(a),
    main: a.main ? nameOfAny(a.main) : "",
    about: a.about.map((k) => ({ key: k, name: nameOfAny(k), href: urls[k] || "" })),
    updated: updated(a.id), stale: staleOf(a.id), headings: a.headings, aliases: a.aliases,
  })).sort((x, y) => (x.title.toLowerCase() < y.title.toLowerCase() ? -1 : x.title.toLowerCase() > y.title.toLowerCase() ? 1 : 0));
}

function nameOfAny(k) {
  const mod = (V.s.modules || []).find((x) => V.s.baseIri + x.id === k);
  return mod ? mod.title || mod.id : nameOfKey(k) || k;
}

/** The article pages, for ids: [{id, html, toc, math, mermaid, about: [{key, name, href, kind}], backlinks: [{title,
 * href}], json, text}] (null for an id that isn't one). Links are relative to the page (a/<slug>.html). */
export function articlePages({ ids }) {
  return ids.map((id) => {
    const a = A && A.byId.get(id);
    if (!a || !A.url[id]) return null;
    const root = "../".repeat(A.url[id].split("/").length - 1);
    const links = articleLinks(root);
    const r = renderArticle(V, O, A.index, id, A.texts[a.path], { ...links, dropTitle: true });
    const about = a.about.map((k) => ({ key: k, name: nameOfAny(k), href: links.href(k) || ((V.s.modules || []).some((m) => V.s.baseIri + m.id === k) ? `${root}m/${k.slice(V.s.baseIri.length)}.html` : null),
      deprecated: ["deprecated", "withdrawn"].includes((V.terms.get(k) || O.items.get(k) || {}).status) }));
    const backlinks = A.index.articles.filter((b) => b.articleLinks.includes(id)).map((b) => ({ title: b.title, href: links.articleHref(b.id) }));
    const absolute = site ? site + A.url[id].replace(/\.html$/, "") : "";
    const json = { title: a.title, url: A.url[id], lang: a.lang, summary: a.summary, about: a.about, main: a.main, links: a.links,
      mentions: a.mentions, articles: a.articleLinks, updated: updated(id), stale: staleOf(id), markdown: A.url[id].replace(/\.html$/, ".md") };
    const t = articleText(V, O, A.index, id, A.texts[a.path]);
    return { id, html: r.html, toc: r.toc, math: r.math, mermaid: r.mermaid, about, backlinks, json: JSON.stringify(json, null, 1) + "\n",
      text: t.text, iri: absolute, mainCurie: a.main ? curieOf(V, a.main) : "" };
  });
}
