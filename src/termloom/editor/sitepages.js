// The website's entity pages, made with the editor's own page (page.js) when the site is built: termloom
// build calls load() once with the project, then render() for the pages, a few hundred at a time (engine.py).

import { neighbours as agentNeighbours, search as agentSearch } from "./agent.js";
import { articlesFor, curieOf, indexFrom, moduleOfArticle, readFrontMatter, versionsOf } from "./articleindex.js";
import { articleText, indexArticles, renderArticle, renderNote } from "./articles.js";
import { beforeModel, changesBetween } from "./compare.js";
import { similarNames } from "./duplicates.js";
import { rank } from "./find.js";
import { BAND, edgesOf, lensLayout, lensMermaid, lensModel, lensSvgFile } from "./lens.js";
import { lensFigure } from "./lenspage.js";
import { fillLive } from "./live.js";
import { mapData, mapTree } from "./map.js";
import { Vocabulary } from "./model.js";
import { networkData, networkGraph, networkLayout } from "./network.js";
import { Ontology } from "./ontology.js";
import { entity, entityJson, entityText, nameOf, pageHtml } from "./page.js";
import { KINDS, sourceBase, sourceByKey, sourceGenre, sourceName } from "./sourcefiles.js";
import { searchSources, shareSources, sourceForAgent as agentSource } from "./sourceagent.js";
import { outwardNames, SOURCE_PREFIXES } from "./sourceout.js";
import { addressKey, sourcesOf } from "./sources.js";
import { bnode, iri, lit, NS, prefixesFor, serialize, toJsonLd } from "./turtle.js";
import { injection, withhold } from "./usage.js";

let V = null, O = null, urls = {}, site = "", diff = null, provenance = [], chats = [];
// The articles (articles.js): {index, texts: {path: text}, url: {id: "a/x.html"}, assets: {path: "a/x.png"},
// info: {id: {updated, stale}}}, or null when the project has none.
let A = null;
// The project's sources as files that leave name them (sourceout.js), by their IRI here.
let outward = new Map(), outwardAt = new Map(); // by our name for it, and by its address

/** Load the project: the editor's settings, its files {path: text}, the external ontologies (external.json)
 * each entity's page {key: "c/pallet.html"} and the site's address (site_url), if known. Returns the files the editor's parser can't read. */
export function load({ settings, files, external, urls: pageUrls, site: siteUrl = "", before = {}, provenance: records = [], articles = null, chats: aiChats = [] }) {
  V = new Vocabulary(settings, files);
  const names = outwardNames(settings);
  outward = new Map(names.map((x) => [sourceBase(settings) + x.key, x]));
  outwardAt = new Map(names.flatMap((x) => x.at.map((a) => [a, x])));
  provenance = records; // what AI drafted (provenance.py): marked on the pages while it holds
  O = new Ontology(V);
  O.setExternal(external);
  urls = pageUrls;
  site = siteUrl;
  chats = aiChats; // site.ai_chats: the AI chats a page offers to ask about it (needs the site's address)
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

// -- for termloom ai serve (agent.js): the same entities and pages, asked for one at a time ---------------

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

/** The terms whose names or other names are nearly these (duplicates.js, the editor's near-duplicate guard),
 * in any module, the same name too: [{iri, name, module, matched, why, status, definition}], closest first. */
export function similar({ names, limit = 5 }) {
  const lang = V.s.defaultLanguage;
  return similarNames(V, O, names, { kind: "term", limit }).map((x) => {
    const d = entity(V, O, x.iri);
    return { ...x, status: V.terms.get(x.iri)?.status || "", definition: d ? (d.definitions[lang] || Object.values(d.definitions)[0] || "") : "" };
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
  if (V.groups.has(k)) return nameOf(V, O, k);
  if (O.items.has(k) || (O.external && O.external.has(k))) return O.name(k);
  return "";
}

/** Forget the project (after the last render), so its memory can be given back. */
export function unload() {
  V = O = diff = A = null;
  provenance = [];
  urls = {};
  outward = new Map();
  outwardAt = new Map();
}

/**
 * The entities a page shows (other than itself), and the broader classes of the classes among them: if one
 * of them changes, the page may change too (an incremental build renders it again).
 */
function dependencies(d, seen = new Set()) {
  const out = new Set([...seen].filter((k) => k !== d.key && urls[k]));
  const walk = (x) => {
    if (typeof x === "string") { if (x !== d.key && urls[x]) out.add(x); }
    else if (Array.isArray(x)) for (const y of x) walk(y);
    else if (x && typeof x === "object") for (const y of Object.values(x)) walk(y);
  };
  walk(d);
  for (const k of [...out]) if (O.items.get(k)?.kind === "class") for (const a of O.ancestors(k)) if (urls[a] && a !== d.key) out.add(a);
  return [...out].sort();
}

/** Where a page's other forms are, beside it, and the AI chats that may be asked about it (by their address). */
const CHATS = {
  claude: ["Claude", "https://claude.ai/new?q="],
  chatgpt: ["ChatGPT", "https://chatgpt.com/?q="],
};
function formatsOf(d, url) {
  const stem = url.split("/").pop().replace(/\.html$/, "");
  const out = { md: `${stem}.md`, ttl: `${stem}.ttl`, jsonld: `${stem}.jsonld`, json: `${stem}.json` };
  if (site && chats.length) {
    const ask = `Read ${site}${url.replace(/\.html$/, ".md")}, the page about \u201c${nameOfKey(d.key)}\u201d in our vocabulary, and answer my questions about it.`;
    out.chats = chats.filter((c) => CHATS[c]).map((c) => ({ name: CHATS[c][0], href: CHATS[c][1] + encodeURIComponent(ask) }));
  }
  return out;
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
    const left = file ? withFoundation(file.triples, leaving(file.triples)) : null, prefixes = { ...V.s.prefixes, ...(file?.prefixes || {}) };
    if (left) for (const [k, ns] of Object.entries(SOURCE_PREFIXES)) if (!Object.values(prefixes).includes(ns)) prefixes[k] ||= ns;
    const data = left ? serialize(left, prefixesFor(prefixes), V.s.languages || []) : file?.text || "";
    const seen = new Set(); // what its picture shows: its siblings too; and its article's live parts (deps)
    const section = articleSection(p.key, seen);
    const html = pageHtml(d, {
      V, O, href, words: true, views: true,
      home: { href: "../index.html", label: "Home" },
      moduleHref: (m) => `../m/${m.id}.html${d.kind === "term" || d.kind === "group" ? "" : "#classes"}`,
      history: p.history || [], historyMore: p.repo ? p.repo.history : "",
      repo: p.repo || null, file: p.file || "", source: data,
      formats: urls[p.key] ? formatsOf(d, urls[p.key]) : null,
      slots: { connections: lensFigure(V, O, p.key, { href, context: true, band: BAND, seen, ...(diff || {}) }), ...(p.slots || {}) },
      articles: section,
    });
    const page = urls[p.key] || "";
    const about = subjectOf(p.key); // the articles about it, as schema:subjectOf (only with the site's address)
    const focus = (d.things || []).map((k) => [iri(d.key), iri(FOCUS), iri(k)]); // the one thing it is the word for (ontology.py focus)
    return {
      html,
      math: section ? section.math : 0,
      mermaid: section ? section.mermaid : 0,
      ttl: data + (focus.length ? `\n# Built: the thing itself (its own file has the link to this term)\n${focus.map(statement).join("\n")}\n` : "") + (about.length ? `\n# Built: articles about it (not in the vocabulary's files)\n${about.map(statement).join("\n")}\n` : ""),
      json: JSON.stringify(entityJson(d, { V, O, page, sourceName: (x) => outward.get(x.split("#")[0])?.iri }), null, 1) + "\n",
      jsonld: JSON.stringify(toJsonLd([...(left || file?.triples || []), ...focus, ...about], { ...prefixes, ...(focus.length ? { foaf: SOURCE_PREFIXES.foaf } : {}), schema: SCHEMA() }), null, 1) + "\n",
      text: entityText(d, { V, O, page: page && site + page }),
      deps: dependencies(d, seen),
    };
  });
}

const statement = ([s, p, o]) => `<${s.v}> <${p.v}> ${o.t === "iri" ? `<${o.v}>` : JSON.stringify(o.v)} .`;
const FOCUS = SOURCE_PREFIXES.foaf + "focus";
const QUOTED = NS.cmnsav + "directSource";
/** A file's triples as they leave the project: its sources by their own address and in words, and what they are. The same as Outward in
 * source_graph.py; null when it names none. */
function leaving(triples) {
  const out = [], todo = [];
  let changed = false;
  for (const t of triples) {
    const [s, p, o] = t, source = p.v === NS.dcterms + "source" || p.v === QUOTED, end = p.v === QUOTED ? " (quoted)" : "";
    const [own, place = ""] = o.t === "iri" ? o.v.split(/#(.*)/s) : [""];
    const plain = source && o.t === "iri" && !outward.has(own) ? outwardAt.get(addressKey(o.v)) : null; // the address of one, not its name here
    if (!(source && o.t === "lit") && !outward.has(own) && !plain) { out.push(t); continue; }
    changed = true;
    const inWords = (v, lang = "") => out.push([s, iri(SOURCE_PREFIXES.dc + "source"), lit(v, lang)]);
    if (o.t === "lit") { inWords(o.v + end, o.lang); continue; }
    const x = plain || outward.get(own), words = x.words;
    if (x.iri) { out.push([s, p, iri(x.iri)]); todo.push(x); }
    if (source) inWords(x.iri ? [words, plain ? "" : spaced(place)].filter(Boolean).join(", ") + end : words);
  }
  const seen = new Set();
  const say = (node, says) => {
    for (const [p, v] of says) {
      const o = v.iri ? iri(v.iri) : v.has ? bnode() : lit(v.text, v.lang);
      out.push([node, iri(p), o]);
      if (v.has) say(o, v.has);
    }
  };
  for (const x of todo) { // it grows while we read it: those that came in the place of one
    if (seen.has(x)) continue;
    seen.add(x);
    say(iri(x.iri), x.says);
    const next = outward.get(sourceBase(V.s) + x.next);
    if (next?.iri) { out.push([iri(x.iri), iri(NS.dcterms + "isReplacedBy"), iri(next.iri)]); todo.push(next); }
  }
  return changed ? out : null;
}
/** With the names of the foundation's classes that a file refers to, and of those above them (foundation_out.py does so for the
 * downloads). `left`: the triples as they leave, or null when they are the file's own; so is the result. */
function withFoundation(triples, left) {
  const seen = new Set(), out = [];
  const todo = triples.flatMap((t) => t.filter((x) => x.t === "iri").map((x) => x.v)).filter((v) => O.inFoundation(v));
  for (const v of todo) { // it grows while we read it
    if (seen.has(v)) continue;
    seen.add(v);
    const e = O.external.get(v), property = e.kind !== "class";
    out.push([iri(v), iri(NS.rdf + "type"), iri(NS.owl + (property ? `${e.kind[0].toUpperCase()}${e.kind.slice(1)}Property` : "Class"))],
      [iri(v), iri(NS.rdfs + "label"), lit(e.label, "en")]);
    for (const p of e.parents) {
      out.push([iri(v), iri(NS.rdfs + (property ? "subPropertyOf" : "subClassOf")), iri(p)]);
      if (O.inFoundation(p)) todo.push(p);
    }
  }
  return out.length ? [...(left || triples), ...out] : left;
}
function spaced(place) {
  try { place = decodeURIComponent(place); } catch { /* a % that is only a % */ }
  return place.replace(/\s+/g, " ").trim();
}

// -- articles (articles.js) ----------------------------------------------------------------------------------------

const MENTIONS_SHOWN = 5; // on a term's page: the articles that mention it, most recently changed first
const SCHEMA = () => (V.s.prefixes && V.s.prefixes.schema) || "https://schema.org/";

/** The articles from articles.py: {folder, articles: {path: {text, data|yamlError}}, assets: {path: {size}},
 * urls: {id: "a/x.html"}, assetUrls: {path: "a/x.png"}, info: {id: {updated, stale}}}. */
function loadArticles({ folder, articles, assets = {}, tables = [], urls: pages = {}, assetUrls = {}, info = {} }) {
  const index = indexArticles(V, O, articles, { folder, assets, tables });
  const texts = Object.fromEntries(Object.entries(articles).map(([path, f]) => [path, f.text]));
  return { index, texts, url: pages, assets: assetUrls, info, byId: new Map(index.articles.map((a) => [a.id, a])) };
}

/** The links of article HTML on a page `root` (such as "../") below the site's root. */
function articleLinks(root) {
  return {
    href: (k) => (urls[k] ? root + urls[k] : null),
    articleHref: (id) => (A.url[id] ? root + A.url[id] : null),
    assetHref: (path) => (A.assets[path] ? root + A.assets[path].split("/").map(encodeURIComponent).join("/") : null),
    dataHref: (href) => (/^https?:/.test(href) ? href : root + href),
    cardHref: (card) => root + card,
  };
}

const updated = (id) => (A.info[id] && A.info[id].updated) || "";
const staleOf = (id) => (A.info[id] && A.info[id].stale) || "";
/** Whether somebody who knows the subject read it: for agents, as the line on the article's page says it. */
const checkOf = (a) => (a.checked ? { checked: a.checked, ...(a.checkedBy ? { checked_by: a.checkedBy } : {}),
  ...(A.info[a.id]?.edited ? { text_since_check: A.info[a.id].edited } : {}) } : { checked: "not yet" });

/** The article's other languages, as links: [{title, href, lang, language}]. */
const translationsOf = (id, links) => versionsOf(A.index, id).filter((x) => x.id !== id && A.url[x.id])
  .map((x) => ({ title: x.title, href: links.articleHref(x.id), lang: x.lang, language: (V.s.languageNames || {})[x.lang] || x.lang }));

/** The term that a class, property or individual models, or "": the articles about it are listed on its page too. */
const termOf = (key) => (O.items.get(key) || {}).term || "";

/** The article section of an entity's page (page.js articlesHtml), or null when no article is about it or mentions it. */
function articleSection(key, seen = new Set()) {
  if (!A) return null;
  const f = articlesFor(A.index, key, termOf(key));
  if (!f.main && !f.about.length && !f.mentions.length) return null;
  const links = articleLinks("../");
  const entry = (id) => { const a = A.byId.get(id); return { title: a.title, href: links.articleHref(id), summary: a.summary, stale: staleOf(id) }; };
  const out = { main: null, about: f.about.map(entry), mentions: [], more: 0, math: 0, mermaid: 0 };
  if (f.main) {
    const a = A.byId.get(f.main);
    const r = renderArticle(V, O, A.index, a.id, A.texts[a.path], { ...links, self: key, dropTitle: true, shift: 1, idPrefix: "article-" });
    out.main = { title: a.title, href: links.articleHref(a.id), lead: r.lead, rest: r.rest, stale: staleOf(a.id), lang: a.lang !== V.s.defaultLanguage ? a.lang : "", translations: translationsOf(a.id, links) };
    for (const k of r.shows) seen.add(k); // its live parts: the page changes with them (deps)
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

function nameOfAny(k) {
  const mod = (V.s.modules || []).find((x) => V.s.baseIri + x.id === k);
  return mod ? mod.title || mod.id : nameOfKey(k) || k;
}

/** The article pages, for ids: [{id, html, toc, math, mermaid, about: [{key, name, href, kind}], backlinks: [{title,
 * href}], translations: [{title, href, lang, language}], json, text, markdown (its file, with
 * the live parts filled in), sections (renderArticle)}] (null for an id that isn't one). Links are relative to the page (a/<slug>.html). */
export function articlePages({ ids }) {
  return ids.map((id) => {
    const a = A && A.byId.get(id);
    if (!a || !A.url[id]) return null;
    const root = "../".repeat(A.url[id].split("/").length - 1);
    const links = articleLinks(root);
    const r = renderArticle(V, O, A.index, id, A.texts[a.path], { ...links, dropTitle: true, sections: true, parts: true });
    const about = a.about.map((k) => ({ key: k, name: nameOfAny(k), href: links.href(k) || ((V.s.modules || []).some((m) => V.s.baseIri + m.id === k) ? `${root}m/${k.slice(V.s.baseIri.length)}.html` : null),
      deprecated: ["deprecated", "withdrawn"].includes((V.terms.get(k) || O.items.get(k) || {}).status) }));
    const backlinks = A.index.articles.filter((b) => b.articleLinks.includes(id) && (b.translationOf || b.id) !== (a.translationOf || a.id)).map((b) => ({ title: b.title, href: links.articleHref(b.id) }));
    const absolute = site ? site + A.url[id].replace(/\.html$/, "") : "";
    const json = { title: a.title, url: A.url[id], lang: a.lang, ...(a.translationOf ? { translationOf: a.translationOf } : {}), summary: a.summary, about: a.about, main: a.main, links: a.links,
      mentions: a.mentions, articles: a.articleLinks, updated: updated(id), stale: staleOf(id), ...checkOf(a), markdown: A.url[id].replace(/\.html$/, ".md") };
    const t = articleText(V, O, A.index, id, A.texts[a.path]);
    return { id, html: r.html, toc: r.toc, math: r.math, mermaid: r.mermaid, about, backlinks, translations: translationsOf(id, links), json: JSON.stringify(json, null, 1) + "\n",
      text: t.text, markdown: fillLive(V, O, A.index, A.texts[a.path], a.lang), sections: r.sections, parts: r.parts, iri: absolute, mainCurie: a.main ? curieOf(V, a.main) : "" };
  });
}

// -- articles for agents (termloom ai serve, context packs) -----------------------------------------------------------------
//
// An agent gets an article's text only when it asks for that article (get_article); otherwise its title, summary and
// what it is about. Served are the articles whose main subject is served (approved, or without a status; drafts when
// asked for; retired ones with a notice) and topic articles (about a module, or about nothing). An article whose text
// reads like instructions to an assistant (validate: article-instructions) is never served.

const RETIRED = ["deprecated", "withdrawn"];
const SEARCHED_TEXT = 20000; // characters of an article's text that search_articles looks in

/** The status of an entity ("" when none is set), or null for what isn't one (a module, an external term). */
function statusOfKey(k) {
  const t = V.terms.get(k);
  if (t) return t.status || "";
  const i = O.items.get(k);
  if (i) return i.status || (i.deprecated ? "deprecated" : "");
  return null;
}

const agentText = (a) => articleText(V, O, A.index, a.id, A.texts[a.path]).text;

/** Whether agents may read the article, with these statuses of its main subject served (retired ones always). */
function servedArticle(a, statuses) {
  if (!a.main) return true;
  const s = statusOfKey(a.main);
  if (s !== null && !statuses.includes(s) && !RETIRED.includes(s)) return false;
  if (!("withheld" in a)) a.withheld = injection([a.title, a.summary, ...a.aliases, agentText(a)].join("\n")); // kept: the index is loaded once
  return !a.withheld;
}

/** What an agent is told about an article whose main subject isn't approved, or "". */
function articleNotice(a) {
  const s = a.main ? statusOfKey(a.main) : null;
  if (s === "draft") return `Its main subject, ${nameOfAny(a.main)}, is a draft: not yet approved, so it may still change.`;
  if (RETIRED.includes(s)) return `Its main subject, ${nameOfAny(a.main)}, is ${s}: what it explains is no longer to be used.`;
  return "";
}

function articleBrief(a) {
  const out = { id: a.id, title: a.title, summary: a.summary, about: a.about.map((k) => ({ iri: k, name: nameOfAny(k) })),
    lang: a.lang, module: moduleOfArticle(V, O, a) };
  if (a.translationOf) out.translation_of = a.translationOf;
  if (staleOf(a.id)) out.stale = staleOf(a.id);
  Object.assign(out, checkOf(a));
  const note = articleNotice(a);
  if (note) out.notice = note;
  return out;
}

/** The articles about an entity, for get_term: {main: {id, title, summary, stale?}, more: [{id, title}], mentioned_in:
 * how many others link to it or mention it}, or null when none does. */
export function articlesAbout({ key, statuses }) {
  if (!A) return null;
  const f = articlesFor(A.index, key, termOf(key));
  const served = (id) => servedArticle(A.byId.get(id), statuses);
  const main = f.main && served(f.main) ? A.byId.get(f.main) : null;
  const more = f.about.filter(served).map((id) => ({ id, title: A.byId.get(id).title }));
  const mentioned = f.mentions.filter(served).length;
  if (!main && !more.length && !mentioned) return null;
  return { ...(main ? { main: { id: main.id, title: main.title, summary: main.summary, ...(staleOf(main.id) ? { stale: staleOf(main.id) } : {}) } } : {}),
    more, mentioned_in: mentioned };
}

/** Articles that match `text` (titles, other names, headings, then summaries and text), best first. about: an entity's
 * key (only articles about it); module: a module's id. [article brief + matched]. */
export function searchArticles({ text, about = "", module = "", statuses, limit = 10 }) {
  if (!A) return [];
  const keep = A.index.articles.filter((a) => servedArticle(a, statuses) && (!about || a.about.includes(about))
    && (!module || moduleOfArticle(V, O, a) === module));
  const byId = new Map(keep.map((a) => [a.id, a]));
  const candidates = keep.map((a) => [a.id, [a.title, ...a.aliases, ...a.headings.filter((h) => h !== a.title)], a.id,
    [a.summary, agentText(a).slice(0, SEARCHED_TEXT)].join("\n")]);
  const hits = String(text || "").trim() ? rank(text, candidates, (id) => byId.get(id).title, limit)
    : keep.slice(0, limit).map((a) => ({ key: a.id, tier: 0, via: "" })); // no words: the articles about it, by path
  return hits.map((h) => ({ ...articleBrief(byId.get(h.key)),
    ...(h.via ? { matched: h.tier === 6 ? "in the text" : h.tier === 4 ? "its path" : `heading or other name: ${h.via}` } : {}) }));
}

/** What changed in the terms an article explains, since it was last checked: [{term, field, before, after}], without texts
 * that read like instructions. */
const changesFor = (id) => (A.info[id]?.changes || []).map((c) => ({ term: c.name, iri: c.key, field: c.field,
  before: c.was.filter((x) => !injection(x)), after: c.now.filter((x) => !injection(x)) }));

/** What the vocabulary says about the terms an article is about, links to or mentions, to compare it with:
 * [{name, curie, status?, definition, usage_rules?}]. */
function toCompare(a) {
  return [...new Set([...a.about, ...a.links, ...a.mentions])].flatMap((key) => {
    const d = entity(V, O, key);
    if (!d) return [];
    withhold(d);
    const of = (all) => all?.[a.lang] || all?.[V.s.defaultLanguage] || Object.values(all || {})[0], status = statusOfKey(key), rules = of(d.usage);
    return [{ name: nameOfAny(key), curie: curieOf(V, key), ...(status && status !== "approved" ? { status } : {}), definition: of(d.definitions) || "",
      ...(rules?.length ? { usage_rules: rules } : {}) }];
  }).slice(0, 60);
}

/** One article for an agent: {id, title, about: [{iri, name, curie}], lang, updated, stale?, notice?, text: Markdown
 * (articles.js articleText; `source`: as its file has it)}, with `definitions` what the vocabulary says of its terms, or {error} when there is none or it isn't served. */
export function articleForAgent({ id, statuses, source = false, definitions = false }) {
  if (!A) return { error: "This vocabulary has no articles." };
  const want = String(id || "").trim().replace(/\.md$/i, "").replace(/^\/+/, "");
  const a = A.byId.get(want) || A.index.articles.find((x) => x.path === id || x.path.endsWith("/" + want + ".md")
    || A.url[x.id] === want || A.url[x.id] === want + ".html");
  if (!a) return { error: `There is no article '${id}'.` };
  if (!servedArticle(a, statuses)) {
    return { error: a.withheld ? `The article '${a.id}' is withheld: ${a.withheld}.` : `The article '${a.id}' is about a draft. Ask with include_drafts to read it.` };
  }
  const changed = changesFor(a.id);
  const out = { ...articleBrief(a), about: a.about.map((k) => ({ iri: k, name: nameOfAny(k), curie: curieOf(V, k) })), ...(changed.length ? { changes: changed } : {}), ...(definitions ? { definitions: toCompare(a) } : {}) };
  if (updated(a.id)) out.updated = updated(a.id).slice(0, 10);
  if (A.url[a.id]) out.page = site ? site + A.url[a.id] : A.url[a.id];
  out.text = source ? readFrontMatter(A.texts[a.path]).body.trimStart() : agentText(a);
  return out;
}

/** Every article for other tools (api.py Project.articles): what its file and Git say of it, and `text`, ordinary Markdown.
 * `withheld`: why assistants don't get it. */
export function articlesToShare() {
  if (!A) return [];
  return A.index.articles.map((a) => {
    const why = injection([a.title, a.summary, ...a.aliases, agentText(a)].join("\n"));
    const { stale, checked, checked_by, text_since_check } = articleBrief(a), status = a.main ? statusOfKey(a.main) : null;
    return { id: a.id, path: a.path, title: a.title, summary: a.summary, lang: a.lang, module: moduleOfArticle(V, O, a) || "", about: a.about,
      ...(a.main ? { main: a.main } : {}), ...(status ? { status } : {}), ...(a.translationOf ? { translation_of: a.translationOf } : {}),
      ...(updated(a.id) ? { updated: updated(a.id) } : {}), ...(a.checked ? { checked, ...(checked_by ? { checked_by } : {}) } : {}),
      ...(text_since_check ? { text_since_check } : {}), ...(stale ? { stale, ...(A.info[a.id].since ? { stale_since: A.info[a.id].since } : {}) } : {}), ...(why ? { withheld: why } : {}), ...(A.url[a.id] ? { page: A.url[a.id] } : {}),
      pictures: a.assets, text: articleText(V, O, A.index, a.id, A.texts[a.path], { links: true }).text };
  });
}

/** For sources.html (sources.js): what the vocabulary rests on, with the pages of what names it, and of a source with a file
 * its text as HTML. credits: ontology.yaml's sources. */
export function sources({ credits }) {
  const { sources: all, notes } = sourcesOf(V, O, A && A.index, credits);
  const page = (a) => ({ ...a, href: A.url[a.id] || "" });
  const moduleOf = (id) => ({ title: (V.s.modules.find((m) => m.id === id) || {}).title || id, href: `m/${id}.html` });
  const index = A ? A.index : indexFrom([]);
  const about = (key) => {
    const { data, text } = sourceByKey(V.s, key), next = typeof data.replaced_by === "string" ? sourceByKey(V.s, data.replaced_by) : null;
    const html = text && renderNote(V, O, index, text, { href: (k) => (urls[k] ? `../${urls[k]}` : null), articleHref: (id) => (A && A.url[id] ? `../${A.url[id]}` : "") });
    return { data, html, genre: sourceGenre({ data }), kind: KINDS[data.type]?.name || "", next: next && { key: next.key, title: sourceName(next) } };
  };
  return { notes: notes.map((n) => ({ ...n, articles: n.articles.map(page) })),
    sources: all.map((x) => ({ ...x, ...(x.key ? about(x.key) : {}), modules: x.modules.map(moduleOf), entities: x.entities.map((e) => ({ ...e, href: urls[e.key] || "" })), articles: x.articles.map(page) })) };
}

// The sources for AI assistants and other tools (sourceagent.js).
const allSources = () => sourcesOf(V, O, A && A.index, []).sources;
const sourcePage = (key) => `${site}sources/${key}.html`;
export const sourcesForAgent = ({ text, limit }) => searchSources(V, allSources(), { text, limit });
export const sourceForAgent = ({ name, statuses }) => agentSource(V, allSources(), name, { status: statusOfKey, statuses, url: sourcePage });
export const sourcesToShare = () => shareSources(V, allSources(), sourcePage);

/** For the context packs: {key: {id, title}} of the served main articles. */
export function mainArticles({ statuses }) {
  const out = {};
  // a term's main article is the one its page shows (articlesFor), served or not
  if (A) for (const key of new Set(A.index.articles.map((x) => x.main).filter(Boolean))) {
    const a = A.byId.get(articlesFor(A.index, key).main);
    if (a && servedArticle(a, statuses)) out[a.main] = { id: a.id, title: a.title };
  }
  return out;
}
