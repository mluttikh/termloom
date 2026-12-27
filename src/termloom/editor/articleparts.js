// Articles where other screens show them: the Articles tab in the sidebar, search, To do, the article section of a
// term's page, and Your changes. app.js calls setupArticles once, with the snapshot. On this computer the snapshot has
// the articles' texts; on the website only their index, and a text is read when its article is opened (design D13).
// articles.js, with Markdown and formulas, loads when a text is read or shown.

import { articlesFor, indexFrom, moduleArticlesFirst, moduleOfArticle, nameKeys, namesToDefine, pageOf, versionsOf } from "./articleindex.js";
import { articleFile, isPicture } from "./backends.js";
import { rank } from "./find.js";
import { load, loaded } from "./loading.js";
import { go, pageHash, renderTree } from "./nav.js";
import { articlesHtml } from "./page.js";
import { B, canWrite, changed, langName, moduleTitle, O, S, V } from "./state.js";
import { darkTheme, h } from "./ui.js";


export const X = { on: false, index: null, texts: new Map(), stale: {}, staleChanges: {}, edited: {}, blobs: new Map(), loading: new Map(), former: {} };

/** Called once, with the snapshot: the articles' index (and texts, on this computer). */
export async function setupArticles(snapshot) {
  const a = snapshot.articles;
  X.on = !!(S.articles && S.articles.path && a);
  if (!X.on) return;
  // Names a link may still use after a rename: those of the entities as the editor opened (a rename in this session),
  // and the ones Git knows (the build's, or on this computer loadStale's).
  X.former = Object.fromEntries(Object.entries(nameKeys(V, O)).map(([n, key]) => [n, { key, until: "" }]));
  Object.assign(X.former, a.former || {});
  if (a.texts) {
    for (const [p, t] of Object.entries(a.texts)) X.texts.set(p, t);
    await reindex(a.folder, a.assets || {}, a.tables || []);
  } else X.index = indexFrom(a.index, { folder: a.folder, assets: a.assets || {}, former: X.former, tables: a.tables || [], lang: S.defaultLanguage });
  X.stale = a.stale || {};
  X.staleChanges = a.staleChanges || {};
  X.edited = a.edited || {}; // {article id: when its text changed since it was checked}
}

/** The index made again from the texts (on this computer, where the editor has them all). */
async function reindex(folder, assets, tables) {
  const { indexArticles } = await load("articles");
  X.index = indexArticles(V, O, Object.fromEntries([...X.texts].map(([p, t]) => [p, { text: t }])), { folder, assets, former: X.former, tables });
}

export const articlesOn = () => X.on;

export const isArticleFile = (path) => X.on && articleFile(S, path);

/** A changed file from the backend (overlay): an article's new text, or a picture there (text "") or gone (null). */
export async function overlayArticle(path, text) {
  if (!X.on) return;
  if (isPicture(path)) {
    if (text === null) delete X.index.assets[path];
    else X.index.assets[path] = X.index.assets[path] || { size: 0 };
    return;
  }
  if (text === null) X.texts.delete(path); else X.texts.set(path, text);
  (await load("articles")).updateArticle(V, O, X.index, path, text);
}

/** What may be out of date, from the backend when the snapshot doesn't have it (on this computer, from Git). */
export function loadStale() {
  X.staleRead = (async () => {
    if (!X.on || !B || !B.stale || !X.index.articles.length) return;
    try {
      const found = await B.stale(); // {stale, staleChanges, former}, from Git
      if (!found) return;
      X.stale = found.stale || {};
      X.staleChanges = found.staleChanges || {};
      X.edited = found.edited || {};
      if (found.former && Object.keys(found.former).length) {
        Object.assign(X.former, found.former);
        await reindex(X.index.folder, X.index.assets, X.index.tables);
      }
      renderTree();
    } catch (e) { /* no Git: no marks */ }
  })();
  return X.staleRead;
}

/** Once what may be out of date is known (the Workspace's To do waits for it). */
export const staleKnown = () => X.staleRead || Promise.resolve();

/** The titles of the articles that explain an entity (its translations too): those to check when its meaning changes. */
export const explainedIn = (key) => (X.on && key ? sorted(X.index.articles.filter((a) => a.about.includes(key))).map((a) => a.title) : []);

export const byId = (id) => X.index.articles.find((a) => a.id === id);

const BUILT = "../"; // the website this editor was built with (edit/ is in it): texts and pictures as published

export const moduleOf = (a) => moduleOfArticle(V, O, a);

export const hashOf = (key) => { const x = pageHash(key); return x ? `#${x}` : null; };

export const articleHash = (id) => `#article=${encodeURIComponent(id)}`;

export const sorted = (list) => [...list].sort((x, y) => x.title.localeCompare(y.title) || (x.id < y.id ? -1 : 1));

/** An article's text: kept, or read (from the backend, or the website's copy when not signed in). */
export async function textOf(a) {
  if (X.texts.has(a.path)) return X.texts.get(a.path);
  if (!X.loading.has(a.path)) {
    X.loading.set(a.path, (async () => {
      let text = null;
      if (B) { const f = await B.read(a.path); text = f ? f.text : null; }
      else {
        const r = await fetch(BUILT + pageOf(a.path, X.index.folder).replace(/\.html$/, ".md"), { cache: "no-store" });
        text = r.ok ? await r.text() : null;
      }
      if (text !== null) X.texts.set(a.path, text);
      X.loading.delete(a.path);
      return text;
    })());
  }
  return X.loading.get(a.path);
}

// -- addresses of pictures, for the preview -------------------------------------------------------------------------

/** A picture's address for an <img>: one added on this screen (its bytes), on this computer the server's copy, a
 * picture changed in this session its bytes from GitHub (read once, then `redraw`), else the website's copy. */
function assetHref(path, pending, redraw) {
  if (pending && pending.has(path)) return pending.get(path).url;
  if (B && B.rawUrl) return B.rawUrl(path);
  if (X.blobs.has(path)) return X.blobs.get(path);
  if (B && changed.has(path)) {
    X.blobs.set(path, "");
    B.read(path).then((f) => {
      if (!f || !f.base64) return;
      const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0));
      X.blobs.set(path, URL.createObjectURL(new Blob([bytes], { type: path.toLowerCase().endsWith(".svg") ? "image/svg+xml" : "" })));
      if (redraw) redraw();
    }).catch(() => {});
    return "";
  }
  return BUILT + pageOf(path, X.index.folder).split("/").map(encodeURIComponent).join("/");
}

/** The page of a table of the data: on its own website, or on this vocabulary's when that has an address. */
export const dataAddress = (href) => (/^https?:/.test(href) ? href : S.siteUrl ? `${S.siteUrl.replace(/\/$/, "")}/${href}` : null);

export const linkCtx = (pending, redraw) => ({
  href: hashOf, articleHref: (id) => articleHash(id), assetHref: (p) => assetHref(p, pending, redraw) || null,
  dataHref: dataAddress,
});

let katexCss = false;

export function needKatex() {
  if (katexCss) return;
  katexCss = true;
  document.head.append(h("link", { rel: "stylesheet", href: "katex/katex.css" }));
}

let mermaidLoad = null;

/** Draws the diagrams in `box` with Mermaid (loaded the first time, as the website's pages load it). */
export function drawDiagrams(box) {
  const m = S.articles && S.articles.mermaid;
  const nodes = [...box.querySelectorAll("pre.mermaid:not([data-processed])")];
  if (!m || !nodes.length) return;
  mermaidLoad ||= new Promise((resolve, reject) => {
    const s = h("script", { src: m.src });
    if (m.sri) { s.integrity = m.sri; s.crossOrigin = "anonymous"; }
    s.onload = () => {
      window.mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: darkTheme() ? "dark" : "default" });
      resolve(window.mermaid);
    };
    s.onerror = () => { mermaidLoad = null; reject(new Error("Mermaid couldn't be loaded")); };
    document.head.append(s);
  });
  mermaidLoad.then((mm) => mm.run({ nodes })).catch(() => {}); // a diagram that can't be drawn stays text
}

// -- the sidebar and the list ---------------------------------------------------------------------------------------

/** The sidebar's rows for a module's articles (and those of no module), or the search hits. */
export function articleRows(module, query) {
  const row = (a) => ({ kind: "article", v: "article:" + a.id, id: a.id, title: a.title, stale: X.stale[a.id] || "", changed: changed.has(a.path), depth: 0 });
  const q = query.trim();
  if (q) {
    const hits = searchArticles(q, 200);
    return hits.length ? hits.map((a) => ({ ...row(a), sub: moduleTitle(moduleOf(a)) })) : [{ note: "No articles found." }];
  }
  const mine = moduleArticlesFirst(V, sorted(X.index.articles.filter((a) => moduleOf(a) === module)));
  const general = sorted(X.index.articles.filter((a) => !moduleOf(a)));
  const rows = mine.length ? mine.map(row) : [{ note: "No articles yet.", action: canWrite ? { label: "Write the first", href: `#newarticle=${encodeURIComponent(module)}` } : null }];
  if (general.length) rows.push({ head: "Not in a module" }, ...general.map(row));
  return rows;
}

/** A sidebar row of an article. */
export function drawArticleRow(r, current) {
  const cls = [current ? "current" : "", r.changed ? "changed" : ""].join(" ").trim() || null;
  return h("div", { class: "ed-row", role: "treeitem", "aria-level": "1", "aria-selected": String(current), style: "padding-left: 16px" },
    h("a", { href: articleHash(r.id), class: cls, title: r.stale ? `May be out of date: ${r.stale}` : null }, r.title),
    r.stale ? h("span", { class: "ed-stale", title: `May be out of date: ${r.stale}` }, "check") : null,
    r.sub ? h("small", { class: "muted" }, ` · ${r.sub}`) : null);
}

function searchArticles(q, limit) {
  const entries = X.index.articles.map((a) => [a.id, [a.title, ...a.aliases], a.id, a.summary || ""]);
  return rank(q, entries, (id) => byId(id).title, limit).map((x) => byId(x.key)).filter(Boolean);
}

/** For the palette (⌘K): articles whose title, other name or summary match. */
export function articleHits(q) {
  if (!X.on || !q) return [];
  return searchArticles(q, 3).map((a) => ({ title: a.title, sub: `article${moduleOf(a) ? ` · ${moduleTitle(moduleOf(a))}` : ""}`, run: () => go(`article=${encodeURIComponent(a.id)}`) }));
}

// -- to do: articles to check again, names that aren't terms ---------------------------------------------------

/** The Workspace's To do cards about articles (none when there is nothing to do). */
export function articleTodo() {
  if (!X.on) return [];
  const stale = X.index.articles.filter((a) => X.stale[a.id] || X.edited[a.id]).length;
  const names = namesToDefine(X.index).length;
  const card = (n, title, hint) => h("a", { class: "ed-queue", href: "#articletodo" },
    h("span", { class: "ed-queue-n" }, n.toLocaleString("en")), h("span", {}, h("strong", {}, title), h("small", { class: "muted" }, hint)));
  return [
    stale ? card(stale, stale === 1 ? "Article to check again" : "Articles to check again", "A term they explain, or their own text, changed since somebody checked them.") : null,
    names ? card(names, names === 1 ? "Name in articles that isn't a term" : "Names in articles that aren't terms", "Used in articles, but not in the vocabulary: add them, or link the term meant.") : null,
  ].filter(Boolean);
}

// -- the article section of a term's page ---------------------------------------------------------------------------

/** The section on the page of `key` (page.js articlesHtml), as far as it can be drawn now (the main article's summary
 * in place of its text), or null. `fill(articleEl)` then reads the main article's text and draws it fully, with Edit. */
export function articleSection(key) {
  if (!X.on) return null;
  const f = articlesFor(X.index, key, (O.items.get(key) || {}).term);
  if (!f.main && !f.about.length && !f.mentions.length) return null;
  const entry = (id) => { const a = byId(id); return { title: a.title, href: articleHash(id), summary: a.summary, stale: X.stale[id] || "" }; };
  const out = { main: null, about: f.about.map(entry), mentions: f.mentions.slice(0, 5).map((id) => ({ title: byId(id).title, href: articleHash(id) })), more: Math.max(0, f.mentions.length - 5) };
  if (f.main) {
    const a = byId(f.main);
    out.main = { title: a.title, href: articleHash(a.id), lead: canDraw(a) ? "" : `<p>${escapeHtml(a.summary)}</p>`, rest: "", stale: X.stale[a.id] || "", lang: a.lang !== S.defaultLanguage ? a.lang : "",
      translations: versionsOf(X.index, a.id).filter((x) => x !== a).map((x) => ({ title: x.title, href: articleHash(x.id), lang: x.lang, language: langName(x.lang) })) };
    if (canDraw(a)) Object.assign(out.main, mainParts(a, key, X.texts.get(a.path)));
  }
  return out;
}

/** Whether an article's text can be drawn now: it is read, and articles.js is loaded. */
const canDraw = (a) => X.texts.has(a.path) && !!loaded("articles");
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function mainParts(a, key, text) {
  const r = loaded("articles").renderArticle(V, O, X.index, a.id, text, { ...linkCtx(null, null), self: key, dropTitle: true, shift: 1, idPrefix: "article-" });
  if (r.math) needKatex();
  return { lead: r.lead, rest: r.rest };
}

/** After the page is drawn: the main article's text (read if needed), its diagrams, and Edit; "Write an article"
 * where none is about it yet. */
export async function fillArticleSection(page, key, { editable }) {
  if (!X.on) return;
  const section = page.querySelector(".part-articles");
  const f = articlesFor(X.index, key);
  if (section && f.main) {
    const a = byId(f.main);
    const at = location.hash;
    if (!canDraw(a)) {
      const [text] = await Promise.all([textOf(a), load("articles")]).catch(() => [null]);
      if (text === null || location.hash !== at) return;
      const fresh = h("div");
      fresh.innerHTML = articlesHtml(articleSection(key));
      section.replaceWith(fresh.firstElementChild);
      return fillArticleSection(page, key, { editable });
    }
    const main = section.querySelector(".article-main");
    if (main && editable) main.querySelector("p.small:last-child")?.append(" · ", h("a", { href: articleHash(a.id) }, "Edit the article"));
    drawDiagrams(section);
  } else if (section && editable && canWrite) {
    section.append(h("p", { class: "small" }, h("a", { href: `#newarticle=${encodeURIComponent(moduleOfKey(key))}&about=${encodeURIComponent(idOfKey(key))}` }, "Write an article about it")));
  }
}

const moduleOfKey = (key) => (V.terms.get(key) || O.items.get(key) || {}).module || S.modules[0]?.id || "";

const idOfKey = (key) => (V.terms.has(key) ? V.terms.get(key).id : key);

/** The "Write an article" action of a term without a main article (its More actions menu), or null. */
export function writeAction(key) {
  if (!X.on || !canWrite || articlesFor(X.index, key).main) return null;
  return { label: "Write an article about it", run: () => go(`newarticle=${encodeURIComponent(moduleOfKey(key))}&about=${encodeURIComponent(idOfKey(key))}`) };
}

// -- Your changes ---------------------------------------------------------------------------------------------------

/** How Your changes names a changed article or picture: {label, href}, or null for other files. */
export function describePath(path) {
  if (!isArticleFile(path)) return null;
  if (isPicture(path)) return { label: `picture ${path.split("/").pop()}`, href: null };
  const a = X.index.articles.find((x) => x.path === path);
  const title = a ? a.title : (/^#\s+(.+)$/m.exec(X.texts.get(path) || "") || [])[1] || path.split("/").pop().replace(/\.md$/i, "");
  return { label: `article "${title}"`, href: a ? articleHash(a.id) : null };
}

/** The files undone with an article: it and the changed pictures next to it that only it shows. */
export function undoGroup(path, changedPaths) {
  if (!isArticleFile(path) || isPicture(path)) return [path];
  const a = X.index.articles.find((x) => x.path === path);
  const dir = path.slice(0, path.lastIndexOf("/") + 1);
  const stem = path.slice(dir.length).replace(/\.md$/i, "");
  const mine = changedPaths.filter((p) => p !== path && isPicture(p) && p.startsWith(dir) &&
    ((a && a.assets.includes(p)) || p.startsWith(`${dir}assets/${stem}-`)) && !X.index.articles.some((b) => b !== a && b.assets.includes(p)));
  return [path, ...mine];
}
