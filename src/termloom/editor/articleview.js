// Articles in the editor (design: reports/Articles design.html, part 3): the Articles tab in the sidebar, the list of a
// module's articles, the article screen (what it is about and its other front matter as fields, the text with a
// toolbar and a live preview, [[ completion, pictures by paste or drop, its problems, "Still correct"), the article
// section of a term's page, and an article's changes in the Review room. The text is plain Markdown; the preview is
// articles.js renderArticle, as on the website, so they can't differ.
//
// app.js calls setupArticles once with what it shares (the vocabulary, the backend, navigation), then the rest.
// On this computer the snapshot has the articles' texts; on the website only their index, and a text is read when its
// article is opened (design D13).

import { $, h, toast, notice, failed, day } from "./ui.js";
import { blobSha, ConflictError, articleFile, isPicture } from "./backends.js";
import { rank } from "./find.js";
import { articlesHtml } from "./page.js";
import { indexArticles, indexFrom, updateArticle, draftArticle, renderArticle, articlesFor, moduleOfArticle, pageOf,
  isArticlePath, resolveLink, svgProblem, curieOf, PICTURE_LIMIT, PICTURE_WARN, readFrontMatter, namesToDefine, nameKeys } from "./articles.js";
import { TOOLS, applyTool, linkQuery, linkChoices, completeLink, pictureExtension, pictureTarget, composeArticle,
  fieldsOf, articlePathFor, newArticleText, textDiff, relinkText } from "./articleedit.js";
import { caretPoint } from "./caret.js";

let E = null; // what app.js shares: {S, V, O, B(), canWrite(), go, pageHash, changed(), refreshChanges, renderTree,
// setEditor, dialog, closeButton, moreMenu, moduleTitle, MOD}
const X = { on: false, index: null, texts: new Map(), stale: {}, blobs: new Map(), loading: new Map(), former: {} };
const VIEW_KEY = "termloom.editor.articleView";
const GUIDE = "https://mluttikh.github.io/termloom/guides/stewards/articles/";

/** Called once, with the snapshot: the articles' index (and texts, on this computer). */
export function setupArticles(env, snapshot) {
  E = env;
  const a = snapshot.articles;
  X.on = !!(E.S.articles && E.S.articles.path && a);
  if (!X.on) return;
  // Names a link may still use after a rename: those of the entities as the editor opened (a rename in this session),
  // and the ones Git knows (the build's, or on this computer loadStale's).
  X.former = Object.fromEntries(Object.entries(nameKeys(E.V, E.O)).map(([n, key]) => [n, { key, until: "" }]));
  Object.assign(X.former, a.former || {});
  if (a.texts) {
    for (const [p, t] of Object.entries(a.texts)) X.texts.set(p, t);
    reindex(a.folder, a.assets || {});
  } else X.index = indexFrom(a.index, { folder: a.folder, assets: a.assets || {}, former: X.former });
  X.stale = a.stale || {};
}

/** The index made again from the texts (on this computer, where the editor has them all). */
function reindex(folder, assets) {
  X.index = indexArticles(E.V, E.O, Object.fromEntries([...X.texts].map(([p, t]) => [p, { text: t }])), { folder, assets, former: X.former });
}

export const articlesOn = () => X.on;
export const isArticleFile = (path) => X.on && articleFile(E.S, path);

/** A changed file from the backend (overlay): an article's new text, or a picture there (text "") or gone (null). */
export function overlayArticle(path, text) {
  if (!X.on) return;
  if (isPicture(path)) {
    if (text === null) delete X.index.assets[path];
    else X.index.assets[path] = X.index.assets[path] || { size: 0 };
    return;
  }
  if (text === null) X.texts.delete(path); else X.texts.set(path, text);
  updateArticle(E.V, E.O, X.index, path, text);
}

/** What may be out of date, from the backend when the snapshot doesn't have it (on this computer, from Git). */
export function loadStale() {
  X.staleRead = (async () => {
    const B = E.B();
    if (!X.on || !B || !B.stale || !X.index.articles.length) return;
    try {
      const found = await B.stale(); // {stale, former}, from Git
      if (!found) return;
      X.stale = found.stale || {};
      if (found.former && Object.keys(found.former).length) {
        Object.assign(X.former, found.former);
        reindex(X.index.folder, X.index.assets);
      }
      E.renderTree();
    } catch (e) { /* no Git: no marks */ }
  })();
  return X.staleRead;
}

/** Once what may be out of date is known (the Workspace's To do waits for it). */
export const staleKnown = () => X.staleRead || Promise.resolve();

const byId = (id) => X.index.articles.find((a) => a.id === id);
const siteRoot = () => E.S.siteUrl || "../"; // for links to the published website
const BUILT = "../"; // the website this editor was built with (edit/ is in it): texts and pictures as published
const moduleOf = (a) => moduleOfArticle(E.V, E.O, a);
const entityName = (key) => (E.V.terms.has(key) ? E.V.label(key) : E.O.items.has(key) ? E.O.name(key)
  : ((E.S.modules || []).find((m) => E.S.baseIri + m.id === key) || {}).title || key);
const hashOf = (key) => { const x = E.pageHash(key); return x ? `#${x}` : null; };
const articleHash = (id) => `#article=${encodeURIComponent(id)}`;
const sorted = (list) => [...list].sort((x, y) => x.title.localeCompare(y.title) || (x.id < y.id ? -1 : 1));

/** An article's text: kept, or read (from the backend, or the website's copy when not signed in). */
async function textOf(a) {
  if (X.texts.has(a.path)) return X.texts.get(a.path);
  if (!X.loading.has(a.path)) {
    X.loading.set(a.path, (async () => {
      const B = E.B();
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
  const B = E.B();
  if (B && B.rawUrl) return B.rawUrl(path);
  if (X.blobs.has(path)) return X.blobs.get(path);
  if (B && E.changed().has(path)) {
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

const linkCtx = (pending, redraw) => ({
  href: hashOf, articleHref: (id) => articleHash(id), assetHref: (p) => assetHref(p, pending, redraw) || null,
});

let katexCss = false;
function needKatex() {
  if (katexCss) return;
  katexCss = true;
  document.head.append(h("link", { rel: "stylesheet", href: "katex/katex.css" }));
}

let mermaidLoad = null;
/** Draws the diagrams in `box` with Mermaid (loaded the first time, as the website's pages load it). */
function drawDiagrams(box) {
  const m = E.S.articles && E.S.articles.mermaid;
  const nodes = [...box.querySelectorAll("pre.mermaid:not([data-processed])")];
  if (!m || !nodes.length) return;
  mermaidLoad ||= new Promise((resolve, reject) => {
    const s = h("script", { src: m.src });
    if (m.sri) { s.integrity = m.sri; s.crossOrigin = "anonymous"; }
    s.onload = () => {
      window.mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "default" });
      resolve(window.mermaid);
    };
    s.onerror = () => { mermaidLoad = null; reject(new Error("Mermaid couldn't be loaded")); };
    document.head.append(s);
  });
  mermaidLoad.then((mm) => mm.run({ nodes })).catch(() => {}); // a diagram that can't be drawn stays text
}

/** Changes the text area's text to `text` with [start, end] selected, as typing would: the browser's Undo takes it
 * back. Only the part that differs is replaced. */
function replaceText(area, text, start, end) {
  const old = area.value;
  let a = 0;
  while (a < old.length && a < text.length && old[a] === text[a]) a++;
  let b = 0;
  while (b < old.length - a && b < text.length - a && old[old.length - 1 - b] === text[text.length - 1 - b]) b++;
  area.focus();
  area.setSelectionRange(a, old.length - b);
  const middle = text.slice(a, text.length - b);
  let done = false;
  try { done = document.execCommand("insertText", false, middle); } catch { done = false; }
  if (!done || area.value !== text) area.value = text;
  area.setSelectionRange(start, end);
}

// -- the sidebar and the list ---------------------------------------------------------------------------------------

/** The sidebar's rows for a module's articles (and those of no module), or the search hits. */
export function articleRows(module, query) {
  const changed = E.changed();
  const row = (a) => ({ kind: "article", v: "article:" + a.id, id: a.id, title: a.title, stale: X.stale[a.id] || "", changed: changed.has(a.path), depth: 0 });
  const q = query.trim();
  if (q) {
    const hits = searchArticles(q, 200);
    return hits.length ? hits.map((a) => ({ ...row(a), sub: E.moduleTitle(moduleOf(a)) })) : [{ note: "No articles found." }];
  }
  const mine = sorted(X.index.articles.filter((a) => moduleOf(a) === module));
  const general = sorted(X.index.articles.filter((a) => !moduleOf(a)));
  const rows = mine.length ? mine.map(row) : [{ note: "No articles yet.", action: E.canWrite() ? { label: "Write the first", href: `#newarticle=${encodeURIComponent(module)}` } : null }];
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
  return searchArticles(q, 3).map((a) => ({ title: a.title, sub: `article${moduleOf(a) ? ` · ${E.moduleTitle(moduleOf(a))}` : ""}`, run: () => E.go(`article=${encodeURIComponent(a.id)}`) }));
}

/** The page of a module's articles (the Articles tab). */
export function renderArticles(moduleId) {
  E.renderTree();
  const changed = E.changed();
  const onlyStale = /(?:^#|&)stale(?:&|$)/.test(location.hash);
  const mine = sorted(X.index.articles.filter((a) => moduleOf(a) === moduleId));
  const general = sorted(X.index.articles.filter((a) => !moduleOf(a)));
  const stale = [...mine, ...general].filter((a) => X.stale[a.id]);
  const item = (a) => h("li", {},
    h("a", { href: articleHash(a.id) }, h("strong", {}, a.title)),
    changed.has(a.path) ? h("span", { class: "ed-tag" }, "changed") : null,
    X.stale[a.id] ? h("span", { class: "chip stale", title: X.stale[a.id] }, "may be out of date") : null,
    a.summary ? h("p", { class: "muted small" }, a.summary) : null,
    a.about.length ? h("p", { class: "small" }, "About ", ...a.about.flatMap((k, i) => [i ? ", " : "", hashOf(k) ? h("a", { href: hashOf(k) }, entityName(k)) : entityName(k)])) : null);
  const list = (xs) => h("ul", { class: "ed-article-list" }, xs.filter((a) => !onlyStale || X.stale[a.id]).map(item));
  $("#ed-content").replaceChildren(
    h("p", { class: "ed-crumbs" }, h("a", { href: `#module=${encodeURIComponent(moduleId)}` }, E.moduleTitle(moduleId))),
    h("h1", {}, "Articles"),
    h("p", { class: "ed-sub" }, "Longer explanations of the terms, with pictures, formulas and diagrams. An article explains a definition and never replaces it. ",
      h("a", { href: GUIDE, target: "_blank", rel: "noopener" }, "How to write one")),
    h("div", { class: "ed-page-bar" },
      E.canWrite() ? h("button", { class: "ed-btn primary", type: "button", onclick: () => newArticleDialog(moduleId) }, "+ New article") : null,
      stale.length ? h("a", { href: `#articles=${encodeURIComponent(moduleId)}${onlyStale ? "" : "&stale"}`, class: "small" },
        onlyStale ? "Show all" : `Show only the ${stale.length} that may be out of date`) : null),
    mine.length ? list(mine) : h("p", { class: "muted" }, `No article is about a term of ${E.moduleTitle(moduleId)} yet.`),
    ...(general.length ? [h("h2", {}, "Not in a module"), h("p", { class: "muted small" }, "Articles whose main subject isn't a term of a module, such as a topic of their own."), list(general)] : []));
}

// -- to do: articles that may be out of date, names that aren't terms ---------------------------------------------------

/** The Workspace's To do cards about articles (none when there is nothing to do). */
export function articleTodo() {
  if (!X.on) return [];
  const stale = X.index.articles.filter((a) => X.stale[a.id]).length;
  const names = namesToDefine(X.index).length;
  const card = (n, title, hint) => h("a", { class: "ed-queue", href: "#articletodo" },
    h("span", { class: "ed-queue-n" }, n.toLocaleString("en")), h("span", {}, h("strong", {}, title), h("small", { class: "muted" }, hint)));
  return [
    stale ? card(stale, stale === 1 ? "Article may be out of date" : "Articles may be out of date", "A term they explain changed since they were checked.") : null,
    names ? card(names, names === 1 ? "Name in articles that isn't a term" : "Names in articles that aren't terms", "Used in articles, but not in the vocabulary: add them, or link the term meant.") : null,
  ].filter(Boolean);
}

/** The page the cards open: the articles to check, and the names articles use that aren't terms. */
export function renderArticleTodo() {
  E.renderTree();
  const stale = sorted(X.index.articles.filter((a) => X.stale[a.id]));
  const names = namesToDefine(X.index);
  const byId = (id) => X.index.articles.find((a) => a.id === id);
  const articleLinks = (ids) => ids.flatMap((id, i) => [i ? ", " : "", h("a", { href: articleHash(id) }, byId(id).title)]);
  $("#ed-content").replaceChildren(
    h("p", { class: "ed-crumbs" }, h("a", { href: "#workspace" }, "Workspace")),
    h("h1", {}, "Articles to look at"),
    h("p", { class: "ed-sub" }, "What the articles need: a check after a term they explain changed, and the names they use that the vocabulary doesn't have. ",
      h("a", { href: GUIDE + "#may-be-out-of-date", target: "_blank", rel: "noopener" }, "How this works")),
    h("h2", {}, `May be out of date (${stale.length})`),
    stale.length ? h("ul", { class: "ed-article-list" }, stale.map((a) => h("li", {},
      h("a", { href: articleHash(a.id) }, h("strong", {}, a.title)), h("p", { class: "muted small" }, X.stale[a.id]))))
      : h("p", { class: "muted" }, "None: every article was written or checked after the last change to the terms it explains."),
    h("p", { class: "muted small" }, "Open one, read it against the terms, and click Still correct when it holds; or change it."),
    h("h2", {}, `Names that aren't terms (${names.length})`),
    ...(names.length ? [
      h("p", { class: "muted small" }, "Written as a [[link]] that leads nowhere, or in bold in more than one article. When the vocabulary needs the term, add it; when it has it under another name, add that name as a synonym or link the term in the article."),
      h("ul", { class: "ed-article-list" }, names.map((n) => {
        const mod = moduleOf(byId(n.articles[0])) || E.S.modules[0]?.id || "";
        return h("li", {}, h("strong", {}, n.name), n.link ? h("span", { class: "ed-tag", title: "Written as a [[link]] that leads nowhere" }, "[[link]]") : null,
          h("p", { class: "small" }, `In ${n.articles.length === 1 ? "" : n.articles.length + " articles: "}`, ...articleLinks(n.articles)),
          E.canWrite() && mod ? h("a", { class: "ed-btn small", href: `#new=${encodeURIComponent(mod)}&name=${encodeURIComponent(n.name)}` }, "Add as a term…") : null);
      }))]
      : [h("p", { class: "muted" }, "None: the articles use the vocabulary's names.")]));
}

// -- a new article --------------------------------------------------------------------------------------------------

const takenPaths = () => new Set([...X.index.articles.map((a) => a.path), ...E.changed().keys()]);

/** "+ New article": its title, then the article screen. */
export function newArticleDialog(moduleId, about = "") {
  const title = h("input", { class: "ed-input", placeholder: "Pallet sizes and loading metres", "aria-label": "Title" });
  const err = h("p", { class: "ed-error", role: "alert" });
  E.dialog(h("form", { onsubmit: (e) => {
    e.preventDefault();
    if (!title.value.trim()) { err.textContent = "Give the article a title."; return; }
    $("#ed-dialog").close();
    E.go(`newarticle=${encodeURIComponent(moduleId)}&title=${encodeURIComponent(title.value.trim())}${about ? `&about=${encodeURIComponent(about)}` : ""}`);
  } },
  h("h2", {}, "New article"),
  h("p", { class: "small muted" }, "An article explains terms at more length than a definition can: with examples, pictures, formulas and diagrams. It is saved as a Markdown file in ",
    h("code", {}, `${X.index.folder}/${moduleId}/`), "."),
  h("label", { class: "ed-field" }, h("span", {}, "Title"), title),
  err, h("div", { class: "ed-actions" }, h("button", { class: "ed-btn primary", type: "submit" }, "Write it"), E.closeButton())));
  title.focus();
}

/** The article screen for a new article: about a term ("Write an article"), or with a title. */
export function openNewArticle(moduleId, { about = "", title = "" } = {}) {
  const t = about && (E.V.terms.get(E.S.baseIri + about) || E.V.terms.get(about));
  const item = about && !t && E.O.items.get(about);
  const name = title || (t ? E.V.label(t.iri) : item ? E.O.name(item.iri) : "");
  const path = articlePathFor(X.index.folder, moduleId, t && !title ? t.id : item && !title ? item.id || name : name, takenPaths());
  const ref = t ? t.id : item ? curieOf(E.V, item.iri) : about;
  articleScreen({ path, text: newArticleText({ title: name, about: about ? [ref] : [] }), isNew: true, module: moduleId });
}

// -- the article screen ---------------------------------------------------------------------------------------------

/** Opens the article `id`: the screen to write it, or its page when it can't be changed here. */
export async function openArticle(id) {
  const a = byId(id);
  if (!a) {
    $("#ed-content").replaceChildren(h("h1", {}, "Article not found"), h("p", {}, `There is no article "${id}".`));
    return;
  }
  const at = location.hash;
  $("#ed-content").replaceChildren(h("h1", {}, a.title), h("p", { class: "muted", "aria-busy": "true" }, "Loading the article…"));
  let text;
  try { text = await textOf(a); } catch (e) { failed("The article couldn't be read", e); return; }
  if (location.hash !== at) return;
  if (text === null) { $("#ed-content").replaceChildren(h("h1", {}, a.title), h("p", {}, "The article's text couldn't be read.")); return; }
  articleScreen({ path: a.path, text, isNew: false, module: moduleOf(a) });
}

function viewMode() {
  const v = localStorage.getItem(VIEW_KEY);
  return ["write", "preview", "both"].includes(v) ? v : window.innerWidth >= 1100 ? "both" : "write";
}

/** The screen: fields, toolbar, text and preview, problems, Save. */
function articleScreen({ path, text, isNew, module }) {
  const { S, V, O } = E;
  const id = path.slice(X.index.folder.length + 1).replace(/\.md$/i, "");
  const ro = !E.canWrite();
  const read = fieldsOf(text);
  const fm = read.fm;
  const fields = { ...read.fields };
  const pending = new Map(); // pictures added here, saved with the text: path -> {base64, size, url, text?}
  let original = isNew ? null : text;
  const state = { article: true, dirty: isNew, readOnly: ro, form: { iri: "article:" + id }, saveBtn: null };
  state.subject = () => `the article "${titleNow()}"`;
  state.save = () => save();
  E.setEditor(state);

  const area = h("textarea", { class: "ed-article-text", spellcheck: "true", "aria-label": "The article's text, in Markdown", readonly: ro });
  area.value = read.body;
  const titleNow = () => fields.title.trim() || (/^#\s+(.+)$/m.exec(area.value) || [])[1]?.trim() || id.split("/").pop();
  const heading = h("h1", {}, titleNow());
  const status = h("span", { class: "muted small", role: "status" });
  const preview = h("div", { class: "ed-article-preview article-body", "aria-label": "Preview" });
  const problems = h("div", { class: "ed-article-problems", "aria-live": "polite" });
  const dirty = () => { state.dirty = true; status.textContent = "Not saved yet"; heading.textContent = titleNow(); schedule(); };

  // What it is about: chips, and a field to add a term, class or module.
  const aboutBox = h("div", { class: "ed-chips" });
  const aboutInput = h("input", { type: "text", placeholder: "Add a term…", autocomplete: "off", role: "combobox", "aria-autocomplete": "list", "aria-expanded": "false", "aria-label": "Add a term it is about", disabled: ro });
  const aboutMenu = h("ul", { class: "ed-suggest", role: "listbox", hidden: true });
  let aboutHits = [], aboutActive = 0;
  const keyOf = (t) => { const r = resolveLink(V, O, X.index, t); return r.key || ""; };
  function drawAbout() {
    aboutBox.replaceChildren(...fields.about.map((t, n) => {
      const key = keyOf(t);
      return h("span", { class: `ed-chip${n === 0 ? " main" : ""}`, title: n === 0 ? "The main subject: the article shows on its page" : null },
        key && hashOf(key) ? h("a", { href: hashOf(key) }, entityName(key)) : key ? entityName(key) : h("span", { class: "ed-bad" }, t),
        ro ? null : h("button", { type: "button", "aria-label": `Remove ${key ? entityName(key) : t}`, onclick: () => { fields.about.splice(n, 1); drawAbout(); dirty(); } }, "×"));
    }), ro ? "" : aboutInput, aboutMenu);
  }
  function suggestAbout() {
    aboutHits = linkChoices(V, O, null, aboutInput.value, 8).filter((c) => !fields.about.includes(c.target));
    aboutActive = 0;
    aboutMenu.replaceChildren(...aboutHits.map((c, n) => h("li", { role: "option", class: n === aboutActive ? "active" : null,
      onmousedown: (e) => { e.preventDefault(); pickAbout(c); } }, c.name, h("small", {}, c.sub))));
    aboutMenu.hidden = !aboutHits.length;
  }
  function pickAbout(c) {
    fields.about.push(c.target);
    aboutInput.value = "";
    aboutMenu.hidden = true;
    drawAbout();
    dirty();
    aboutBox.querySelector("input")?.focus();
  }
  aboutInput.addEventListener("input", suggestAbout);
  aboutInput.addEventListener("blur", () => setTimeout(() => { aboutMenu.hidden = true; }, 100));
  aboutInput.addEventListener("keydown", (e) => {
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && aboutHits.length) {
      e.preventDefault();
      aboutActive = (aboutActive + (e.key === "ArrowDown" ? 1 : aboutHits.length - 1)) % aboutHits.length;
      [...aboutMenu.children].forEach((li, n) => li.classList.toggle("active", n === aboutActive));
    } else if (e.key === "Enter") { e.preventDefault(); if (aboutHits[aboutActive]) pickAbout(aboutHits[aboutActive]); }
    else if (e.key === "Escape") aboutMenu.hidden = true;
    else if (e.key === "Backspace" && !aboutInput.value && fields.about.length) { fields.about.pop(); drawAbout(); dirty(); }
  });
  drawAbout();

  const field = (key, label, hint, attrs = {}) => {
    const input = h(attrs.rows ? "textarea" : "input", { class: "ed-input", value: Array.isArray(fields[key]) ? fields[key].join(", ") : fields[key], readonly: ro, ...attrs,
      oninput: (e) => { fields[key] = Array.isArray(fields[key]) ? e.target.value.split(",").map((x) => x.trim()).filter(Boolean) : e.target.value; dirty(); } });
    if (attrs.rows) input.value = fields[key];
    return h("label", { class: "ed-field" }, h("span", {}, label), hint ? h("span", { class: "ed-hint" }, hint) : null, input);
  };
  const languages = S.languages || [];
  const langSelect = languages.length > 1 ? h("label", { class: "ed-field ed-art-lang" }, h("span", {}, "Language"),
    h("select", { class: "ed-input", disabled: ro, onchange: (e) => { fields.lang = e.target.value; dirty(); } },
      h("option", { value: "" }, `${E.langName(S.defaultLanguage)} (the vocabulary's)`),
      ...languages.filter((l) => l !== S.defaultLanguage).map((l) => h("option", { value: l, selected: fields.lang === l }, E.langName(l))))) : null;
  const more = h("details", { class: "ed-art-more" }, h("summary", {}, "Title, summary, other names and credit"),
    field("title", "Title", "Only when it isn't the first # heading of the text."),
    field("summary", "Summary", "One or two sentences for lists, search and AI assistants. Without one, the first paragraph is used.", { rows: 2 }),
    field("aliases", "Other names", "Separated by commas. [[Links]] by these names lead to this article."),
    field("credit", "Credit", "Where the pictures come from, and their licence."));

  // The toolbar, the text and the preview.
  let mode = viewMode();
  const panes = h("div", { class: `ed-article-panes ${mode}` }, area, preview);
  const setMode = (m) => {
    mode = m;
    localStorage.setItem(VIEW_KEY, m);
    panes.className = `ed-article-panes ${m}`;
    for (const b of modeButtons.children) b.setAttribute("aria-pressed", String(b.dataset.mode === m));
    if (m !== "write") draw();
  };
  const modeButtons = h("div", { class: "ed-tabs ed-art-modes", role: "group", "aria-label": "Show" },
    ...[["write", "Write"], ["preview", "Preview"], ["both", "Both"]].map(([m, label]) => h("button", { type: "button", "data-mode": m, "aria-pressed": String(m === mode), onclick: () => setMode(m) }, label)));
  const tool = (name) => {
    const t = TOOLS[name];
    return h("button", { type: "button", class: `ed-tool ed-tool-${name}`, title: t.keys ? `${t.title} (${E.MOD}${t.keys})` : t.title, disabled: ro,
      onmousedown: (e) => e.preventDefault(), onclick: () => (name === "picture" ? pickFile() : use(name)) }, t.label);
  };
  const toolbar = ro ? null : h("div", { class: "ed-art-toolbar", role: "toolbar", "aria-label": "Formatting" },
    ...["bold", "italic", "heading"].map(tool), h("span", { class: "ed-tool-gap" }),
    ...["term", "link", "list", "numbered"].map(tool), h("span", { class: "ed-tool-gap" }),
    ...["picture", "formula", "diagram", "callout", "table"].map(tool));
  function use(name) {
    const r = applyTool(area.value, area.selectionStart, area.selectionEnd, name);
    replaceText(area, r.text, r.start, r.end);
    dirty();
    if (name === "term") complete();
  }

  // [[ completion: terms first, then classes and properties, then articles.
  const menu = h("ul", { class: "ed-suggest ed-art-complete", role: "listbox", hidden: true });
  let choices = [], active = 0, query = null;
  function complete() {
    query = ro ? null : linkQuery(area.value, area.selectionStart);
    choices = query && query.query.trim() ? linkChoices(V, O, X.index, query.query, 8) : [];
    active = 0;
    if (!choices.length) { menu.hidden = true; return; }
    menu.replaceChildren(...choices.map((c, n) => h("li", { role: "option", class: n === active ? "active" : null,
      onmousedown: (e) => { e.preventDefault(); choose(c); } }, c.name, h("small", {}, c.sub))));
    const p = caretPoint(area, query.from);
    const box = panes.getBoundingClientRect();
    const top = p.top - box.top - window.scrollY;
    Object.assign(menu.style, { left: `${Math.max(0, p.left - box.left - window.scrollX)}px`, top: `${top + p.height + 4}px`, bottom: "auto", right: "auto" });
    menu.hidden = false;
    if (menu.getBoundingClientRect().bottom > window.innerHeight) { // no room below the caret: above it
      Object.assign(menu.style, { top: `${top - menu.offsetHeight - 4}px` });
    }
  }
  function choose(c) {
    const r = completeLink(area.value, query.from, area.selectionStart, c);
    menu.hidden = true;
    replaceText(area, r.text, r.caret, r.caret);
    dirty();
  }
  area.addEventListener("input", () => { dirty(); complete(); });
  area.addEventListener("click", () => { menu.hidden = true; });
  area.addEventListener("blur", () => setTimeout(() => { menu.hidden = true; }, 150));
  area.addEventListener("keydown", (e) => {
    if (!menu.hidden && choices.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        active = (active + (e.key === "ArrowDown" ? 1 : choices.length - 1)) % choices.length;
        [...menu.children].forEach((li, n) => li.classList.toggle("active", n === active));
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); return choose(choices[active]); }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); menu.hidden = true; return; }
    }
    const mod = E.MOD === "⌘" ? e.metaKey : e.ctrlKey;
    if (mod && !e.altKey && !e.shiftKey && !ro) {
      const k = e.key.toLowerCase();
      const name = k === "b" ? "bold" : k === "i" ? "italic" : k === "k" ? "term" : "";
      if (name) { e.preventDefault(); e.stopPropagation(); use(name); }
    }
  });

  // Pictures: pasted, dropped or chosen; their text for people who can't see them is asked first.
  const fileInput = h("input", { type: "file", accept: "image/png,image/jpeg,image/gif,image/webp,image/svg+xml", hidden: true,
    onchange: () => { for (const f of fileInput.files) addPicture(f); fileInput.value = ""; } });
  const pickFile = () => fileInput.click();
  area.addEventListener("paste", (e) => {
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith("image/"));
    if (!files.length || ro) return;
    e.preventDefault();
    for (const f of files) addPicture(f);
  });
  area.addEventListener("dragover", (e) => { if (!ro && [...(e.dataTransfer?.types || [])].includes("Files")) e.preventDefault(); });
  area.addEventListener("drop", (e) => {
    const files = [...(e.dataTransfer?.files || [])];
    if (!files.length || ro) return;
    e.preventDefault();
    for (const f of files) addPicture(f);
  });
  async function addPicture(file) {
    const ext = pictureExtension(file.name, file.type);
    if (!ext) return notice(`${file.name} can't be added: only PNG, JPEG, GIF, WebP and SVG pictures can.`, true);
    if (file.size > PICTURE_LIMIT) return notice(`${file.name} is ${(file.size / 1048576).toFixed(1)} MB: pictures can be at most 5 MB. Make it smaller first.`, true);
    let svg;
    if (ext === ".svg") {
      svg = await file.text();
      const why = svgProblem(svg);
      if (why) return notice(`${file.name} can't be added: ${why}. Save it again without that, or as a PNG.`, true);
    }
    const at = area.selectionStart;
    const url = URL.createObjectURL(file);
    const alt = h("input", { class: "ed-input", "aria-label": "What the picture shows", placeholder: "A Euro pallet seen from above, with its sizes" });
    const err = h("p", { class: "ed-error", role: "alert" });
    E.dialog(h("form", { onsubmit: async (e) => {
      e.preventDefault();
      const text = alt.value.trim().replace(/[[\]]/g, "");
      if (!text) { err.textContent = "Say what the picture shows, for people who can't see it."; return; }
      const target = pictureTarget(path, ext, new Set([...Object.keys(X.index.assets), ...pending.keys(), ...E.changed().keys()]));
      const base64 = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(",")[1] || "");
        r.onerror = () => reject(r.error);
        r.readAsDataURL(file);
      });
      pending.set(target.path, { base64, size: file.size, url, text: svg, ref: target.ref });
      $("#ed-dialog").close();
      const md = `![${text}](${target.ref})`;
      const before = area.value.slice(0, at), after = area.value.slice(at);
      const lead = !before || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
      const caret = at + lead.length + md.length + 2;
      replaceText(area, before + lead + md + "\n\n" + after.replace(/^\n+/, ""), caret, caret);
      dirty();
    } },
    h("h2", {}, "Add a picture"),
    h("img", { src: url, alt: "", class: "ed-art-picture" }),
    file.size > PICTURE_WARN ? h("p", { class: "ed-field-msg warning" }, `This picture is ${(file.size / 1048576).toFixed(1)} MB: pages load faster with pictures under 1 MB.`) : null,
    h("label", { class: "ed-field" }, h("span", {}, "What it shows"), h("span", { class: "ed-hint" }, "For people who can't see it, and for search and AI assistants."), alt),
    err, h("div", { class: "ed-actions" }, h("button", { class: "ed-btn primary", type: "submit" }, "Add the picture"), E.closeButton())));
    alt.focus();
  }

  // The preview and the problems, when typing pauses.
  let timer = 0;
  function schedule() { clearTimeout(timer); timer = setTimeout(draw, 250); }
  function textNow() { return composeArticle(fm, fields, area.value); }
  function draw() {
    const now = textNow() || "\n";
    const assets = Object.fromEntries([...pending].map(([p, x]) => [p, { size: x.size, text: x.text }]));
    const d = draftArticle(V, O, X.index, path, now, assets);
    if (mode !== "write" && d.article) {
      const r = renderArticle(V, O, d.index, d.article.id, now, linkCtx(pending, draw));
      preview.innerHTML = r.html || '<p class="muted">Nothing to show yet.</p>';
      if (r.math) needKatex();
      drawDiagrams(preview);
    }
    const list = d.issues;
    problems.replaceChildren(...(list.length ? [h("p", { class: "small" }, list.length === 1 ? "1 problem:" : `${list.length} problems:`),
      h("ul", {}, list.map((i) => h("li", { class: `ed-field-msg ${i.severity}` }, i.message.replace(/^Article "[^"]*": /, ""),
        i.fix && !ro ? [" ", h("button", { type: "button", class: "ed-btn small", onclick: () => relink(i.fix) }, `Link [[${i.fix.to}]]`)] : null)))] : []));
  }

  /** A link by a name the term no longer has: every such link in the text gets the target it has now. */
  function relink({ from, to }) {
    area.value = relinkText(area.value, from, to);
    dirty();
    draw();
  }

  // Saving: the text and the pictures it shows, in one commit.
  const saveBtn = h("button", { class: "ed-btn primary", type: "button", disabled: ro, onclick: () => save() }, isNew ? "Save the article" : "Save");
  state.saveBtn = saveBtn;
  async function save({ message = "", checked = "" } = {}) {
    if (ro) return;
    if (checked) fields.checked = checked;
    const now = textNow();
    if (!now.trim()) return notice("Write something first.", true);
    const B = E.B();
    if (!B) return E.go("signin");
    const pictures = [...pending].filter(([, x]) => now.includes(`(${x.ref})`)); // those it still shows
    saveBtn.disabled = true;
    saveBtn.textContent = "Saving…";
    try {
      const changes = [{ path, text: now, sha: original !== null ? await blobSha(original) : null },
        ...pictures.map(([p, x]) => ({ path: p, base64: x.base64, sha: null }))];
      const title = titleNow();
      await B.commit(changes, message || `${isNew ? "Add" : "Change"} the article "${title}"`);
      X.texts.set(path, now);
      for (const [p, x] of pictures) { X.index.assets[p] = { size: x.size, text: x.text }; X.blobs.set(p, x.url); }
      updateArticle(V, O, X.index, path, now);
      if (checked) delete X.stale[id];
      original = now;
      state.dirty = false;
      pending.clear();
      toast(isNew ? `Saved the article "${title}".` : checked ? "Marked as still correct." : "Saved.");
      const wasNew = isNew;
      isNew = false;
      await E.refreshChanges();
      if (wasNew) E.go(`article=${encodeURIComponent(id)}`);
      else { status.textContent = `Saved ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`; drawStale(); }
    } catch (e) {
      e instanceof ConflictError ? notice("This article was changed elsewhere in the meantime. Reload the editor; copy your text first if you want to keep it.", true) : failed("Could not save", e);
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = isNew ? "Save the article" : "Save";
    }
  }

  // May be out of date: why, and "Still correct" to say it was checked.
  const staleBox = h("div");
  function drawStale() {
    const why = X.stale[id];
    staleBox.replaceChildren(...(why ? [h("div", { class: "notice warn small ed-art-stale" }, `May be out of date: ${why}. `,
      ro ? "" : h("button", { class: "ed-btn", type: "button", title: "Sets checked to today's date: the mark goes until the next change",
        onclick: () => save({ checked: new Date().toISOString().slice(0, 10), message: `Check the article "${titleNow()}": still correct` }) }, "Still correct"))] : []));
  }
  drawStale();

  const a = byId(id);
  const siteHref = a && !isNew ? siteRoot() + pageOf(path, X.index.folder) : "";
  const actions = h("div", { class: "ed-actions ed-art-actions" }, ro ? null : saveBtn, status,
    E.moreMenu([
      siteHref ? { label: "View on the website", run: () => window.open(siteHref, "_blank", "noopener") } : null,
      a && a.main && hashOf(a.main) ? { label: `Go to ${entityName(a.main)}`, run: () => E.go(hashOf(a.main).slice(1)) } : null,
      !ro && !isNew ? { label: "Delete this article…", danger: true, run: () => askDelete() } : null,
    ]));
  async function askDelete() {
    const art = byId(id);
    const dir = path.slice(0, path.lastIndexOf("/") + 1);
    const own = (art ? art.assets : []).filter((p) => p.startsWith(`${dir}assets/`) && !X.index.articles.some((b) => b !== art && b.assets.includes(p)));
    const go = h("button", { class: "ed-btn primary danger", type: "button", onclick: async () => {
      go.disabled = true;
      try {
        const B = E.B();
        const pictures = (await Promise.all(own.map(async (p) => { const f = await B.read(p); return f ? { path: p, text: null, sha: f.sha } : null; }))).filter(Boolean);
        await B.commit([{ path, text: null, sha: await blobSha(original) }, ...pictures], `Delete the article "${titleNow()}"`);
        X.texts.delete(path);
        updateArticle(V, O, X.index, path, null);
        for (const p of own) delete X.index.assets[p];
        state.dirty = false;
        $("#ed-dialog").close();
        await E.refreshChanges();
        toast(`Deleted the article "${titleNow()}".`);
        E.go(`articles=${encodeURIComponent(module || E.S.modules[0]?.id || "")}`);
      } catch (e) { $("#ed-dialog").close(); failed("Could not delete", e); }
    } }, "Delete the article");
    E.dialog(h("h2", {}, "Delete this article?"),
      h("p", {}, `"${titleNow()}" (`, h("code", {}, path), `) is deleted${own.length ? `, with ${own.length === 1 ? "its picture" : `its ${own.length} pictures`}` : ""}. The terms it is about don't change.`),
      h("p", { class: "muted small" }, "Until your changes are accepted, Undo in Your changes puts it back."),
      h("div", { class: "ed-actions" }, go, E.closeButton()));
  }

  $("#ed-content").replaceChildren(h("div", { class: "ed-article" },
    h("p", { class: "ed-crumbs" }, h("a", { href: `#articles=${encodeURIComponent(module)}` }, `Articles${module ? ` · ${E.moduleTitle(module)}` : ""}`)),
    heading,
    h("p", { class: "ed-sub" }, h("code", {}, path), isNew ? " · new, not saved yet" : E.changed().has(path) ? " · changed in your draft" : "",
      " · explains the terms; their definitions decide"),
    staleBox,
    ro && !E.B() && E.S.mode !== "local" ? h("p", { class: "muted small" }, "Viewing only. ", h("a", { href: "#signin" }, "Sign in"), " to change it.") : null,
    h("div", { class: "ed-section ed-art-meta" },
      h("div", { class: "ed-art-row" }, h("div", { class: "ed-field ed-art-about" }, h("span", {}, "About"),
        h("span", { class: "ed-hint" }, "The terms it explains. The first is its main subject: the article shows on that term's page."), aboutBox), langSelect),
      ro ? null : more),
    ro ? null : h("div", { class: "ed-art-bar" }, toolbar, modeButtons),
    ro ? preview : h("div", { class: "ed-art-editor" }, panes, menu), fileInput,
    problems, actions));
  if (ro) { mode = "preview"; preview.classList.add("ro"); }
  status.textContent = isNew ? "Not saved yet" : "";
  draw();
  // The names Git knows a term had (on this computer, read after the editor opened): its problems again with them.
  staleKnown().then(() => { if (problems.isConnected) draw(); });
  if (!ro && isNew) area.focus();
}

// -- the article section of a term's page ---------------------------------------------------------------------------

/** The section on the page of `key` (page.js articlesHtml), as far as it can be drawn now (the main article's summary
 * in place of its text), or null. `fill(articleEl)` then reads the main article's text and draws it fully, with Edit. */
export function articleSection(key) {
  if (!X.on) return null;
  const f = articlesFor(X.index, key);
  if (!f.main && !f.about.length && !f.mentions.length) return null;
  const entry = (id) => { const a = byId(id); return { title: a.title, href: articleHash(id), summary: a.summary, stale: X.stale[id] || "" }; };
  const out = { main: null, about: f.about.map(entry), mentions: f.mentions.slice(0, 5).map((id) => ({ title: byId(id).title, href: articleHash(id) })), more: Math.max(0, f.mentions.length - 5) };
  if (f.main) {
    const a = byId(f.main);
    out.main = { title: a.title, href: articleHash(a.id), lead: X.texts.has(a.path) ? "" : `<p>${escapeHtml(a.summary)}</p>`, rest: "", stale: X.stale[a.id] || "", lang: a.lang !== E.S.defaultLanguage ? a.lang : "" };
    if (X.texts.has(a.path)) Object.assign(out.main, mainParts(a, key, X.texts.get(a.path)));
  }
  return out;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function mainParts(a, key, text) {
  const r = renderArticle(E.V, E.O, X.index, a.id, text, { ...linkCtx(null, null), self: key, dropTitle: true, shift: 1, idPrefix: "article-" });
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
    if (!X.texts.has(a.path)) {
      const text = await textOf(a).catch(() => null);
      if (text === null || location.hash !== at) return;
      const fresh = h("div");
      fresh.innerHTML = articlesHtml(articleSection(key));
      section.replaceWith(fresh.firstElementChild);
      return fillArticleSection(page, key, { editable });
    }
    const main = section.querySelector(".article-main");
    if (main && editable) main.querySelector("p.small:last-child")?.append(" · ", h("a", { href: articleHash(a.id) }, "Edit the article"));
    drawDiagrams(section);
  } else if (section && editable && E.canWrite()) {
    section.append(h("p", { class: "small" }, h("a", { href: `#newarticle=${encodeURIComponent(moduleOfKey(key))}&about=${encodeURIComponent(idOfKey(key))}` }, "Write an article about it")));
  }
}

const moduleOfKey = (key) => (E.V.terms.get(key) || E.O.items.get(key) || {}).module || E.S.modules[0]?.id || "";
const idOfKey = (key) => (E.V.terms.has(key) ? E.V.terms.get(key).id : key);

/** The "Write an article" action of a term without a main article (its More actions menu), or null. */
export function writeAction(key) {
  if (!X.on || !E.canWrite() || articlesFor(X.index, key).main) return null;
  return { label: "Write an article about it", run: () => E.go(`newarticle=${encodeURIComponent(moduleOfKey(key))}&about=${encodeURIComponent(idOfKey(key))}`) };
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

// -- the Review room ------------------------------------------------------------------------------------------------

/** A proposal's changed articles: for each, what changed in its text (by word) beside how it reads now. */
export function articleChanges(list, review = null) {
  if (!list || !list.length) return null;
  const { V, O } = E;
  const index = X.index || indexFrom([], { folder: (E.S.articles || {}).path || "articles" });
  return [h("h2", {}, `Articles (${list.length})`),
    h("p", { class: "ed-sub" }, "Articles explain terms and don't change them. What changed in each text is marked; beside it, the article as it will read."),
    ...list.map((x) => {
      const title = (x.after ? fieldsOf(x.after).fields.title || (/^#\s+(.+)$/m.exec(x.after) || [])[1] : "") || x.path.split("/").pop().replace(/\.md$/i, "");
      const kind = x.status === "added" ? "new" : x.status === "removed" ? "deleted" : x.was ? `moved from ${x.was}` : "changed";
      const diff = h("pre", { class: "ed-art-diff" }, textDiff(x.before, x.after).map((d) => (d.op === "=" ? d.text : h(d.op === "+" ? "ins" : "del", {}, d.text))));
      let shown = h("p", { class: "muted" }, "Deleted.");
      if (x.after !== null) {
        const d = draftArticle(V, O, index, x.path, x.after);
        shown = h("div", { class: "article-body ed-article-preview" });
        if (d.article) {
          const r = renderArticle(V, O, d.index, d.article.id, x.after, { href: hashOf, articleHref: articleHash, assetHref: () => null });
          shown.innerHTML = r.html;
          if (r.math) needKatex();
          setTimeout(() => drawDiagrams(shown), 0);
        }
      }
      return h("section", { class: "ed-review-entity article" },
        h("h3", {}, title, h("span", { class: "ed-badge" }, "article"), h("small", { class: "muted" }, ` ${x.path} · ${kind}`)),
        review ? review.decide(x, title) : null,
        h("div", { class: "ed-art-review" }, diff, shown),
        review ? review.thread(x, title) : null);
    })];
}

export { readFrontMatter };
