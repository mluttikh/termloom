// The screens of articles (design: reports/Articles design.html, part 3): the list of a module's articles, the article
// screen (what it is about and its other front matter as fields, the text with a toolbar and a live preview, [[
// completion, pictures by paste or drop, its problems, "I checked this"), and an article's changes in the Review room.
// The text is plain Markdown; the preview is articles.js renderArticle, as on the website, so they can't differ.
// What other screens show of articles is in articleparts.js.

import { applyTool, articlePathFor, completeLink, completeSource, composeArticle, fieldsOf, insertBlock, insertSource, linkChoices, linkQuery, liveChoices, liveText, newArticleText,
  pictureExtension, pictureMarkdown, pictureTarget, relinkText, renameInDiagrams, showsPicture, sourceQuery, textDiff, TOOLS } from "./articleedit.js";
import { curieOf, indexFrom, moduleArticlesFirst, namesToDefine, pageOf, PICTURE_LIMIT, PICTURE_WARN, resolveLink } from "./articleindex.js";
import { articleHash, byId, drawDiagrams, hashOf, linkCtx, loadStale, moduleOf, needKatex, sorted, staleKnown, textOf,
  X } from "./articleparts.js";
import { draftArticle, renderArticle, svgProblem, updateArticle } from "./articles.js";
import { blobSha, ConflictError } from "./backends.js";
import { caretPoint } from "./caret.js";
import { go, renderTree } from "./nav.js";
import { closeButton, dialog, moreMenu, whyLink } from "./parts.js";
import { wordDiff } from "./reviewroom.js";
import { load } from "./loading.js";
import { refreshChanges } from "./saving.js";
import { findSources } from "./sourceedit.js";
import { sourceName } from "./sourcefiles.js";
import { B, canWrite, changed, langName, moduleTitle, O, S, setState, V } from "./state.js";
import { $, day, failed, h, MOD, notice, toast } from "./ui.js";

const VIEW_KEY = "termloom.editor.articleView";
const GUIDE = "https://mluttikh.github.io/termloom/guides/stewards/articles/";
const siteRoot = () => S.siteUrl || "../"; // for links to the published website
const entityName = (key) => (V.terms.has(key) ? V.label(key) : O.items.has(key) ? O.name(key)
  : ((S.modules || []).find((m) => S.baseIri + m.id === key) || {}).title || key);

/** Now, for `checked`: today's date, with the time when it was checked today already (`was`), so that it changes. */
function checkedNow(was) {
  const d = new Date(), two = (n) => String(n).padStart(2, "0");
  const day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  return String(was || "").startsWith(day) ? `${day}T${two(d.getHours())}:${two(d.getMinutes())}` : day;
}

/** Who checked an article and when, in words: the same line as on its page (article.html). */
function checkedLine(checked, by, edited) {
  if (!checked) return "Not checked yet.";
  const when = day(checked);
  return `Checked${by ? ` by ${by}` : ""} ${/^(to|yester)day$/.test(when) ? when : `on ${when || checked}`}.${edited ? ` Since then the text ${edited}.` : ""}`;
}

/** What changed in the terms an article explains: each text before and after, one change marked by word. */
const whatChanged = (list) => h("div", { class: "ed-art-changes" }, list.map((c) => h("div", {}, h("strong", {}, `${c.name}: ${c.field}`),
  c.was.length === 1 && c.now.length === 1 ? h("p", { class: "ed-diff" }, wordDiff(c.was[0], c.now[0]).map((x) => (x.op === "same" ? x.text
    : h(x.op, { title: x.op === "del" ? "Taken out" : "Put in" }, x.text))))
    : [...c.was.map((t) => h("p", { class: "ed-diff" }, h("del", { title: "Taken out" }, t))), ...c.now.map((t) => h("p", { class: "ed-diff" }, h("ins", { title: "Put in" }, t)))])));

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

/** The page of a module's articles (the Articles tab). */
export function renderArticles(moduleId) {
  renderTree();
  const onlyStale = /(?:^#|&)stale(?:&|$)/.test(location.hash);
  const mine = moduleArticlesFirst(V, sorted(X.index.articles.filter((a) => moduleOf(a) === moduleId)));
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
    h("p", { class: "ed-crumbs" }, h("a", { href: `#module=${encodeURIComponent(moduleId)}` }, moduleTitle(moduleId))),
    h("h1", {}, "Articles"),
    h("p", { class: "ed-sub" }, "Longer explanations of the terms, with pictures, formulas and diagrams. An article explains a definition and never replaces it. ",
      h("a", { href: GUIDE, target: "_blank", rel: "noopener" }, "How to write one")),
    h("div", { class: "ed-page-bar" },
      canWrite ? h("button", { class: "ed-btn primary", type: "button", onclick: () => newArticleDialog(moduleId) }, "+ New article") : null,
      stale.length ? h("a", { href: `#articles=${encodeURIComponent(moduleId)}${onlyStale ? "" : "&stale"}`, class: "small" },
        onlyStale ? "Show all" : `Show only the ${stale.length} that may be out of date`) : null),
    mine.length ? list(mine) : h("p", { class: "muted" }, `No article is about a term of ${moduleTitle(moduleId)} yet.`),
    ...(general.length ? [h("h2", {}, "Not in a module"), h("p", { class: "muted small" }, "Articles whose main subject isn't a term of a module, such as a topic of their own."), list(general)] : []));
}

/** The page the cards open: the articles to check, and the names articles use that aren't terms. */
export function renderArticleTodo() {
  renderTree();
  const stale = sorted(X.index.articles.filter((a) => X.stale[a.id]));
  const edited = sorted(X.index.articles.filter((a) => X.edited[a.id]));
  const never = sorted(X.index.articles.filter((a) => !a.checked));
  const names = namesToDefine(X.index);
  const byId = (id) => X.index.articles.find((a) => a.id === id);
  const articleLinks = (ids) => ids.flatMap((id, i) => [i ? ", " : "", h("a", { href: articleHash(id) }, byId(id).title)]);
  $("#ed-content").replaceChildren(
    h("p", { class: "ed-crumbs" }, h("a", { href: "#workspace" }, "Workspace")),
    h("h1", {}, "Articles to look at"),
    h("p", { class: "ed-sub" }, "What the articles need: a check after a term they explain or their own text changed, and the names they use that the vocabulary doesn't have. ",
      h("a", { href: GUIDE + "#may-be-out-of-date", target: "_blank", rel: "noopener" }, "How this works")),
    h("h2", {}, `May be out of date (${stale.length})`),
    stale.length ? h("ul", { class: "ed-article-list" }, stale.map((a) => h("li", {},
      h("a", { href: articleHash(a.id) }, h("strong", {}, a.title)), h("p", { class: "muted small" }, X.stale[a.id]))))
      : h("p", { class: "muted" }, "None: the terms that the articles explain mean the same as when each article was written or last checked."),
    h("p", { class: "muted small" }, "Open one, read it against the terms, change what no longer holds, and click I checked this.",
      stale.length && S.github ? [" Or ask somebody who knows the subject: ", h("a", { href: `${siteRoot()}check-articles.html`, target: "_blank", rel: "noopener" }, "the website asks it one article at a time"), ", also on a phone."] : ""),
    ...(edited.length ? [h("h2", {}, `The text changed since the check (${edited.length})`),
      h("ul", { class: "ed-article-list" }, edited.map((a) => h("li", {}, h("a", { href: articleHash(a.id) }, h("strong", {}, a.title)),
        h("p", { class: "muted small" }, checkedLine(a.checked, a.checkedBy, X.edited[a.id])))))] : []),
    h("h2", {}, `Names that aren't terms (${names.length})`),
    ...(names.length ? [
      h("p", { class: "muted small" }, "Written as a [[link]] that leads nowhere, or in bold in more than one article. When the vocabulary needs the term, add it; when it has it under another name, add that name as a synonym or link the term in the article."),
      h("ul", { class: "ed-article-list" }, names.map((n) => {
        const mod = moduleOf(byId(n.articles[0])) || S.modules[0]?.id || "";
        return h("li", {}, h("strong", {}, n.name), n.link ? h("span", { class: "ed-tag", title: "Written as a [[link]] that leads nowhere" }, "[[link]]") : null,
          h("p", { class: "small" }, `In ${n.articles.length === 1 ? "" : n.articles.length + " articles: "}`, ...articleLinks(n.articles)),
          canWrite && mod ? h("a", { class: "ed-btn small", href: `#new=${encodeURIComponent(mod)}&name=${encodeURIComponent(n.name)}` }, "Add as a term…") : null);
      }))]
      : [h("p", { class: "muted" }, "None: the articles use the vocabulary's names.")]),
    ...(never.length ? [h("details", { class: "ed-art-never" }, h("summary", {}, `Never checked (${never.length})`),
      h("p", { class: "muted small" }, "Nobody said yet that they read these and that they hold. That is no problem by itself."),
      h("ul", { class: "ed-article-list" }, never.map((a) => h("li", {}, h("a", { href: articleHash(a.id) }, a.title)))))] : []));
}

// -- a new article --------------------------------------------------------------------------------------------------

const takenPaths = () => new Set([...X.index.articles.map((a) => a.path), ...changed.keys()]);

/** "+ New article": its title, then the article screen. */
export function newArticleDialog(moduleId, about = "") {
  const title = h("input", { class: "ed-input", placeholder: "Pallet sizes and loading metres", "aria-label": "Title" });
  const err = h("p", { class: "ed-error", role: "alert" });
  dialog(h("form", { onsubmit: (e) => {
    e.preventDefault();
    if (!title.value.trim()) { err.textContent = "Give the article a title."; return; }
    $("#ed-dialog").close();
    go(`newarticle=${encodeURIComponent(moduleId)}&title=${encodeURIComponent(title.value.trim())}${about ? `&about=${encodeURIComponent(about)}` : ""}`);
  } },
  h("h2", {}, "New article"),
  h("p", { class: "small muted" }, "An article explains terms at more length than a definition can: with examples, pictures, formulas and diagrams. It is saved as a Markdown file in ",
    h("code", {}, `${X.index.folder}/${moduleId}/`), "."),
  h("label", { class: "ed-field" }, h("span", {}, "Title"), title),
  err, h("div", { class: "ed-actions" }, h("button", { class: "ed-btn primary", type: "submit" }, "Write it"), closeButton())));
  title.focus();
}

/** The article screen for a new article: about a term ("Write an article"), or with a title. */
export function openNewArticle(moduleId, { about = "", title = "" } = {}) {
  const t = about && (V.terms.get(S.baseIri + about) || V.terms.get(about));
  const item = about && !t && O.items.get(about);
  const name = title || (t ? V.label(t.iri) : item ? O.name(item.iri) : "");
  const path = articlePathFor(X.index.folder, moduleId, t && !title ? t.id : item && !title ? item.id || name : name, takenPaths());
  const ref = t ? t.id : item ? curieOf(V, item.iri) : about;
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
  const id = path.slice(X.index.folder.length + 1).replace(/\.md$/i, "");
  const ro = !canWrite;
  const read = fieldsOf(text);
  const fm = read.fm;
  const fields = { ...read.fields };
  const pending = new Map(); // pictures added here, saved with the text: path -> {base64, size, url, text?}
  let original = isNew ? null : text;
  const state = { article: true, dirty: isNew, readOnly: ro, form: { iri: "article:" + id }, saveBtn: null };
  state.subject = () => `the article "${titleNow()}"`;
  state.save = () => save();
  setState({ editor: state });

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
      h("option", { value: "" }, `${langName(S.defaultLanguage)} (the vocabulary's)`),
      ...languages.filter((l) => l !== S.defaultLanguage).map((l) => h("option", { value: l, selected: fields.lang === l }, langName(l))))) : null;
  // The article it translates: one in another language that isn't a translation itself.
  const originals = sorted(X.index.articles.filter((x) => x.id !== id && !x.translationOf));
  const translated = fields.translates ? byId(id)?.translationOf || fields.translates : "";
  const translates = languages.length > 1 && (originals.length || translated) ? h("label", { class: "ed-field" }, h("span", {}, "Translation of"),
    h("span", { class: "ed-hint" }, "The same article in another language. A term's page shows one of them, with a link to the other."),
    h("select", { class: "ed-input", disabled: ro, onchange: (e) => { fields.translates = e.target.value; dirty(); } },
      h("option", { value: "" }, "None: it is an article of its own"),
      translated && !originals.some((x) => x.id === translated) ? h("option", { value: translated, selected: true }, translated) : null,
      ...originals.map((x) => h("option", { value: x.id, selected: x.id === translated }, `${x.title} (${langName(x.lang)})`)))) : null;
  const more = h("details", { class: "ed-art-more" }, h("summary", {}, translates ? "Title, summary, translation and more" : "Title, summary, other names and credit"),
    field("title", "Title", "Only when it isn't the first # heading of the text."),
    field("summary", "Summary", "One or two sentences for lists, search and AI assistants. Without one, the first paragraph is used.", { rows: 2 }),
    translates,
    field("aliases", "Other names", "Separated by commas. [[Links]] by these names lead to this article."),
    field("unlinked", "Words not to link", "Separated by commas. Names of terms in the text become links by themselves; these words don't, such as one that means something else here."),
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
    return h("button", { type: "button", class: `ed-tool ed-tool-${name}`, title: t.keys ? `${t.title} (${MOD}${t.keys})` : t.title, disabled: ro,
      onmousedown: (e) => e.preventDefault(), onclick: () => (name === "picture" ? pickFile() : name === "live" ? addLive() : name === "source" ? addSource() : use(name)) }, t.label);
  };
  const toolbar = ro ? null : h("div", { class: "ed-art-toolbar", role: "toolbar", "aria-label": "Formatting" },
    ...["bold", "italic", "heading"].map(tool), h("span", { class: "ed-tool-gap" }),
    ...["term", "link", "source", "list", "numbered"].map(tool), h("span", { class: "ed-tool-gap" }),
    ...["picture", "formula", "diagram", "callout", "table"].map(tool), h("span", { class: "ed-tool-gap" }), tool("live"));
  function use(name) {
    const r = applyTool(area.value, area.selectionStart, area.selectionEnd, name);
    replaceText(area, r.text, r.start, r.end);
    dirty();
    if (name === "term") complete();
  }

  // [[ completion: terms first, then classes and properties, then articles. [@ completes a source.
  const menu = h("ul", { class: "ed-suggest ed-art-complete", role: "listbox", hidden: true });
  let choices = [], active = 0, query = null;
  function complete() {
    query = ro ? null : linkQuery(area.value, area.selectionStart);
    choices = query && query.query.trim() ? linkChoices(V, O, X.index, query.query, 8) : [];
    const named = ro || query ? null : sourceQuery(area.value, area.selectionStart);
    if (named) {
      query = named;
      choices = findSources(S.sourceFiles || [], named.query).filter((r) => r.key !== named.query).map((r) => ({ name: sourceName(r), sub: `@${r.key}`, source: r.key }));
    }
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
    const r = c.source ? completeSource(area.value, query.from, area.selectionStart, c.source) : completeLink(area.value, query.from, area.selectionStart, c);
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
    const mod = MOD === "⌘" ? e.metaKey : e.ctrlKey;
    if (mod && !e.altKey && !e.shiftKey && !ro) {
      const k = e.key.toLowerCase();
      const name = k === "b" ? "bold" : k === "i" ? "italic" : k === "k" ? "term" : "";
      if (name) { e.preventDefault(); e.stopPropagation(); use(name); }
    }
  });

  // A live part (live.js): which one, then of what.
  function addLive() {
    const start = area.selectionStart, end = area.selectionEnd;
    const part = h("select", { class: "ed-input", onchange: () => { word.value = ""; show(); word.focus(); } },
      [["definition", "The definition of a term, class or property"], ["list", "The narrower terms of a term, or the members of a group"],
        ["connections", "The Connections picture"], ...((X.index.tables || []).some((s) => s.tables.length) ? [["columns", "The columns of a table"]] : [])]
        .map(([v, label]) => h("option", { value: v }, label)));
    const word = h("input", { class: "ed-input", type: "search", autocomplete: "off", placeholder: "Type a name", oninput: () => show() });
    const found = h("ul", { class: "ed-live-found" });
    const insert = (c) => {
      $("#ed-dialog").close();
      const r = insertBlock(area.value, start, end, liveText(part.value, c.target));
      replaceText(area, r.text, r.start, r.end);
      dirty();
    };
    const show = () => {
      const list = word.value.trim() || part.value === "columns" ? liveChoices(V, O, X.index, part.value, word.value) : [];
      found.replaceChildren(...(list.length ? list.map((c) => h("li", {}, h("button", { type: "button", class: "ed-btn", onclick: () => insert(c) }, c.name, h("small", {}, ` ${c.sub}`))))
        : word.value.trim() ? [h("li", { class: "muted" }, part.value === "list" ? "Nothing with a list has that name." : "Nothing has that name.")] : []));
    };
    dialog(h("form", { onsubmit: (e) => { e.preventDefault(); found.querySelector("button")?.click(); } },
      h("h2", {}, "Show something from the vocabulary"),
      h("p", { class: "ed-hint" }, "The article always shows it as it is now, so there is no copy to keep up to date."),
      h("label", { class: "ed-field" }, h("span", {}, "What to show"), part),
      h("label", { class: "ed-field" }, h("span", {}, "Of what"), word),
      found, h("div", { class: "ed-actions" }, closeButton())));
    show();
    word.focus();
  }

  // A source of the project, with the place in it; one that isn't there yet can be made here.
  function addSource() {
    const end = area.selectionEnd, files = S.sourceFiles || [];
    let place = "";
    const insert = (key) => {
      const r = insertSource(area.value, end, key, place);
      if (!r) { wrong.textContent = "A place can't have [ or ] in it, or end with a comma."; wrong.hidden = false; return; }
      $("#ed-dialog").close();
      replaceText(area, r.text, r.start, r.end);
      dirty();
    };
    const wrong = h("p", { class: "ed-field-msg error", role: "alert", hidden: true });
    const word = h("input", { class: "ed-input", type: "search", name: "source", autocomplete: "off", placeholder: "Type a part of its title or number", oninput: () => show() });
    const where = h("input", { class: "ed-input", name: "place", autocomplete: "off", placeholder: "page 12, clause 3.1, step 3", oninput: () => { place = where.value.trim(); wrong.hidden = true; } });
    const found = h("ul", { class: "ed-live-found" });
    const show = () => {
      const typed = word.value.trim();
      found.replaceChildren(...findSources(files, typed, 20).map((r) => h("li", {}, h("button", { type: "button", class: "ed-btn", onclick: () => insert(r.key) }, sourceName(r), h("small", {}, ` @${r.key}`)))),
        h("li", {}, h("button", { type: "button", class: "ed-btn ed-create", onclick: () => load("source").then((x) => x.quickSource(typed.replace(/^@/, ""), insert), (e) => failed("Could not open the panel", e)) }, typed ? `+ New source "${typed.replace(/^@/, "")}"` : "+ New source")));
    };
    dialog(h("form", { onsubmit: (e) => { e.preventDefault(); found.querySelector("button")?.click(); } },
      h("h2", {}, "Name a source"),
      h("p", { class: "ed-hint" }, "It becomes a footnote with what readers need to find it."),
      h("label", { class: "ed-field" }, h("span", {}, "Place in it"), h("span", { class: "ed-hint" }, "If you know it: a page, a clause, a minute."), where),
      h("label", { class: "ed-field" }, h("span", {}, "Source"), word),
      found, wrong, h("div", { class: "ed-actions" }, closeButton())));
    show();
    word.focus();
  }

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
    const caption = h("input", { class: "ed-input", "aria-label": "Caption", placeholder: "Pallets at a dock. Photo: Ann Smit, CC BY 4.0" });
    const err = h("p", { class: "ed-error", role: "alert" });
    dialog(h("form", { onsubmit: async (e) => {
      e.preventDefault();
      if (!alt.value.trim()) { err.textContent = "Say what the picture shows, for people who can't see it."; return; }
      const target = pictureTarget(path, ext, new Set([...Object.keys(X.index.assets), ...pending.keys(), ...changed.keys()]));
      const base64 = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(",")[1] || "");
        r.onerror = () => reject(r.error);
        r.readAsDataURL(file);
      });
      pending.set(target.path, { base64, size: file.size, url, text: svg, ref: target.ref });
      $("#ed-dialog").close();
      const md = pictureMarkdown(alt.value, target.ref, caption.value);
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
    h("label", { class: "ed-field" }, h("span", {}, "Caption"), h("span", { class: "ed-hint" }, "Shown below the picture. Is it somebody else's photo? Then name its maker and the licence. May be empty."), caption),
    err, h("div", { class: "ed-actions" }, h("button", { class: "ed-btn primary", type: "submit" }, "Add the picture"), closeButton())));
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
      h("ul", {}, list.map((i) => h("li", { class: `ed-field-msg ${i.severity}` }, i.message.replace(/^Article "[^"]*": /, ""), whyLink(i.rule),
        i.fix && !ro ? [" ", h("button", { type: "button", class: "ed-btn small", onclick: () => relink(i.fix) }, i.fix.diagram ? `Change to "${i.fix.to}"` : `Link [[${i.fix.to}]]`)] : null)))] : []));
  }

  /** A link by a name the term or article no longer has, or that name in a diagram: all of them get the one it has now. */
  function relink({ from, to, diagram = false }) {
    area.value = (diagram ? renameInDiagrams : relinkText)(area.value, from, to);
    dirty();
    draw();
  }

  // Saving: the text and the pictures it shows, in one commit.
  const saveBtn = h("button", { class: "ed-btn primary", type: "button", onclick: () => save() }, isNew ? "Save the article" : "Save");
  state.saveBtn = saveBtn;
  async function save({ message = "", check = false } = {}) {
    if (ro) return;
    const said = { checked: fields.checked, checked_by: fields.checked_by };
    if (check) { fields.checked = checkedNow(fields.checked); fields.checked_by = by; }
    const now = textNow();
    if (!now.trim() || !B) {
      Object.assign(fields, said);
      return B ? notice("Write something first.", true) : go("signin");
    }
    const pictures = [...pending].filter(([, x]) => showsPicture(now, x.ref)); // those it still shows
    saveBtn.disabled = true;
    saveBtn.textContent = "Saving…";
    try {
      const changes = [{ path, text: now, sha: original !== null ? await blobSha(original) : null },
        ...pictures.map(([p, x]) => ({ path: p, base64: x.base64, sha: null }))];
      const title = titleNow(), before = (byId(id) || {}).title;
      await B.commit(changes, message || `${isNew ? "Add" : "Change"} the article "${title}"`);
      X.texts.set(path, now);
      for (const [p, x] of pictures) { X.index.assets[p] = { size: x.size, text: x.text }; X.blobs.set(p, x.url); }
      updateArticle(V, O, X.index, path, now);
      if (before && before !== title) loadStale(); // links by its old title say what it is called now
      if (check) { delete X.stale[id]; delete X.staleChanges[id]; delete X.edited[id]; }
      else if (fields.checked && original !== null && fieldsOf(original).body.trim() !== fieldsOf(now).body.trim()) X.edited[id] = "changed just now";
      original = now;
      state.dirty = false;
      pending.clear();
      toast(isNew ? `Saved the article "${title}".` : check ? `Saved: ${checkedLine(fields.checked, fields.checked_by, "")}` : X.stale[id] ? "Saved. It still says \"May be out of date\": click I checked this once it holds."
        : X.edited[id] ? "Saved. The text changed since it was checked: click I checked this when you have read all of it." : "Saved.");
      const wasNew = isNew;
      isNew = false;
      await refreshChanges();
      if (wasNew) go(`article=${encodeURIComponent(id)}`);
      else { status.textContent = `Saved ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`; drawStale(); }
    } catch (e) {
      Object.assign(fields, said);
      e instanceof ConflictError ? notice("This article was changed elsewhere in the meantime. Reload the editor; copy your text first if you want to keep it.", true) : failed("Could not save", e);
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = isNew ? "Save the article" : "Save";
    }
  }

  // Who checked it and when, why it may be out of date, and "I checked this".
  let by = ""; // who that is, as the backend knows them
  const checkBtn = h("button", { class: "ed-btn small", type: "button", title: "Saves the article with your name and today's date: you read it, and it holds. The text needn't change.",
    onclick: async () => {
      checkBtn.disabled = true;
      try { by ||= B ? await B.me().catch(() => "") : ""; await save({ check: true, message: `Check the article "${titleNow()}"` }); }
      finally { checkBtn.disabled = false; }
    } }, "I checked this");
  const staleBox = h("div");
  function drawStale() {
    const why = X.stale[id];
    if (isNew) return staleBox.replaceChildren();
    staleBox.replaceChildren(h("p", { class: "ed-art-check small muted" }, checkedLine(fields.checked, fields.checked_by, X.edited[id]), " ", ro ? "" : checkBtn), ...(why ? [h("div", { class: "notice warn small ed-art-stale" }, `May be out of date: ${why}.`),
      ...((X.staleChanges[id] || []).length ? [whatChanged(X.staleChanges[id])] : [])] : []));
  }
  drawStale();
  staleKnown().then(drawStale); // opened by its address: Git answers later

  const a = byId(id);
  const siteHref = a && !isNew ? siteRoot() + pageOf(path, X.index.folder) : "";
  const actions = h("div", { class: "ed-actions ed-art-actions" }, ro ? null : saveBtn, status,
    moreMenu([
      siteHref ? { label: "View on the website", run: () => window.open(siteHref, "_blank", "noopener") } : null,
      a && a.main && hashOf(a.main) ? { label: `Go to ${entityName(a.main)}`, run: () => go(hashOf(a.main).slice(1)) } : null,
      !ro && !isNew ? { label: "Delete this article…", danger: true, run: () => askDelete() } : null,
    ]));
  async function askDelete() {
    const art = byId(id);
    const dir = path.slice(0, path.lastIndexOf("/") + 1);
    const own = (art ? art.assets : []).filter((p) => p.startsWith(`${dir}assets/`) && !X.index.articles.some((b) => b !== art && b.assets.includes(p)));
    const go = h("button", { class: "ed-btn primary danger", type: "button", onclick: async () => {
      go.disabled = true;
      try {
        const pictures = (await Promise.all(own.map(async (p) => { const f = await B.read(p); return f ? { path: p, text: null, sha: f.sha } : null; }))).filter(Boolean);
        await B.commit([{ path, text: null, sha: await blobSha(original) }, ...pictures], `Delete the article "${titleNow()}"`);
        X.texts.delete(path);
        updateArticle(V, O, X.index, path, null);
        for (const p of own) delete X.index.assets[p];
        state.dirty = false;
        $("#ed-dialog").close();
        await refreshChanges();
        toast(`Deleted the article "${titleNow()}".`);
        go(`articles=${encodeURIComponent(module || S.modules[0]?.id || "")}`);
      } catch (e) { $("#ed-dialog").close(); failed("Could not delete", e); }
    } }, "Delete the article");
    dialog(h("h2", {}, "Delete this article?"),
      h("p", {}, `"${titleNow()}" (`, h("code", {}, path), `) is deleted${own.length ? `, with ${own.length === 1 ? "its picture" : `its ${own.length} pictures`}` : ""}. The terms it is about don't change.`),
      h("p", { class: "muted small" }, "Until your changes are accepted, Undo in Your changes puts it back."),
      h("div", { class: "ed-actions" }, go, closeButton()));
  }

  $("#ed-content").replaceChildren(h("div", { class: "ed-article" },
    h("p", { class: "ed-crumbs" }, h("a", { href: `#articles=${encodeURIComponent(module)}` }, `Articles${module ? ` · ${moduleTitle(module)}` : ""}`)),
    heading,
    h("p", { class: "ed-sub" }, h("code", {}, path), isNew ? " · new, not saved yet" : changed.has(path) ? " · changed in your draft" : "",
      " · explains the terms; their definitions decide"),
    staleBox,
    ro && !B && S.mode !== "local" ? h("p", { class: "muted small" }, "Viewing only. ", h("a", { href: "#signin" }, "Sign in"), " to change it.") : null,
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

// -- the Review room ------------------------------------------------------------------------------------------------

/** A proposal's changed articles: for each, what changed in its text (by word) beside how it reads now. */
export function articleChanges(list, review = null) {
  if (!list || !list.length) return null;
  const index = X.index || indexFrom([], { folder: (S.articles || {}).path || "articles" });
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
        h("h3", {}, title, h("span", { class: "badge" }, "article"), h("small", { class: "muted" }, ` ${x.path} · ${kind}`)),
        review ? review.decide(x, title) : null,
        h("div", { class: "ed-art-review" }, diff, shown),
        review ? review.thread(x, title) : null);
    })];
}
