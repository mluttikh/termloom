// Articles: Markdown pages about the vocabulary's terms (the articles/ folder; reports/Articles design.html), with
// pictures, formulas, diagrams, callouts and footnotes. A Turtle file never changes because of an article: the front
// matter says what an article is `about`, and [[wikilinks]] link terms in its text. Pure, without the DOM, like
// checks.js: the editor's preview, `termloom validate`, the website and termloom mcp use these same functions, so
// they can't show different HTML or find different problems.
// What needs no Markdown (front matter, names, links and addresses) is in articleindex.js: the editor loads that at the
// start, and this file, with Markdown and formulas, when it shows an article (loading.js).
//
//   indexArticles(V, O, files, opts)       {folder, articles: [{id, path, slug, title, about, main, ...}]}; opts.former:
//                                          names entities had before ({lower-case name: {key, until}}, from Git), so a
//                                          link by an old name gets "did you mean" and a fix; opts.tables: the
//                                          data's tables, for [[data:…]] (data.py for_articles)
//   renderArticle(V, O, index, id, text, ctx)  {html, toc, math, mermaid}: safe HTML, formulas already rendered
//   articleText(V, O, index, id, text)     {title, text}: the article as Markdown for AI, links as "Name (prefix:id)"
//   checkArticles(V, O, index, opts)       [{severity, rule, message, focus, file, fix?}], as checks.js reports them;
//                                          fix: {from, to}, a link target to change (relinkText in articleedit.js)
//   updateArticle(V, O, index, path, text) reads one article again after a save (text null: it was deleted)
//   draftArticle(V, O, index, path, text, assets)  {article, issues, index} of a text being written; changes nothing
//   diagramNames(text), queryNames(text)   the names in a Mermaid diagram, and the columns and tables in a query, that
//                                          may be old: only one that Git knows (opts.former) is reported
//   checkProjectArticles(payload)          for `termloom validate` (articles.py): loads the project, then the above
//
// Safety: articles come from pull requests and are served from the same origin as the editor, which keeps a GitHub
// token in sessionStorage. So the HTML is safe by construction: no raw HTML (markdown-it's html: false), links only
// to http(s), mailto, the same page and files in the folder, pictures only from the folder, formulas with KaTeX's
// trust: false, diagrams left as text for Mermaid's strict mode in the browser, and every text escaped.

import { articleId, articleKey, cmp, curieOf, decode, dirOf, folderOf, isArticlePath, joinPath, KEYS,
  kindOf, lookups, LOOKUPS, namedEntity, nameKey, nameOf, names, NO_MATCH, PICTURE_WARN, PICTURES, readFrontMatter,
  resolveLink, shownName, slugOf, slugPart, splitLink, stem } from "./articleindex.js";
import { katex } from "./katex.js";
import { embedded, fillLive, liveHtml, livePart, partsOf } from "./live.js";
import { markdownit } from "./markdownit.js";
import { mdfootnote } from "./mdfootnote.js";
import { mentionsIn } from "./mentions.js";
import { Vocabulary } from "./model.js";
import { Ontology } from "./ontology.js";
import { citation, citationText, readRefs, replacementFor, shortName, sourceBase, sourceByKey, sourceRead } from "./sourcefiles.js";
import { injection } from "./usage.js";

const ERROR = "error", WARNING = "warning", INFO = "info";
const ORDER = { error: 0, warning: 1, info: 2 };
const SUMMARY = 300; // characters of the first paragraph, when there is no summary
const CALLOUTS = { note: "Note", info: "Info", tip: "Tip", hint: "Tip", important: "Important", warning: "Warning",
  caution: "Caution", attention: "Caution", danger: "Danger", error: "Danger", example: "Example", quote: "Quote",
  cite: "Quote", question: "Question", faq: "Question", abstract: "Summary", summary: "Summary", tldr: "Summary",
  todo: "To do", success: "Success", check: "Success", done: "Success", failure: "Failure", fail: "Failure",
  missing: "Failure", bug: "Bug" };
// The titles in other languages, for a callout without one; a language that isn't here gets the English ones.
const CALLOUTS_IN = {
  nl: { Note: "Opmerking", Info: "Informatie", Tip: "Tip", Important: "Belangrijk", Warning: "Waarschuwing", Caution: "Let op",
    Danger: "Gevaar", Example: "Voorbeeld", Quote: "Citaat", Question: "Vraag", Summary: "Samenvatting", "To do": "Nog te doen",
    Success: "Gelukt", Failure: "Mislukt", Bug: "Fout" },
  de: { Note: "Hinweis", Info: "Info", Tip: "Tipp", Important: "Wichtig", Warning: "Warnung", Caution: "Vorsicht", Danger: "Gefahr",
    Example: "Beispiel", Quote: "Zitat", Question: "Frage", Summary: "Zusammenfassung", "To do": "Zu erledigen", Success: "Erfolg",
    Failure: "Fehlgeschlagen", Bug: "Fehler" },
  fr: { Note: "Note", Info: "Info", Tip: "Astuce", Important: "Important", Warning: "Avertissement", Caution: "Attention",
    Danger: "Danger", Example: "Exemple", Quote: "Citation", Question: "Question", Summary: "Résumé", "To do": "À faire",
    Success: "Réussi", Failure: "Échec", Bug: "Bogue" },
  es: { Note: "Nota", Info: "Información", Tip: "Consejo", Important: "Importante", Warning: "Advertencia", Caution: "Precaución",
    Danger: "Peligro", Example: "Ejemplo", Quote: "Cita", Question: "Pregunta", Summary: "Resumen", "To do": "Por hacer",
    Success: "Logrado", Failure: "Fallo", Bug: "Error" },
};
const calloutTitle = (type, lang) => {
  const title = CALLOUTS[type] || "Note";
  return (CALLOUTS_IN[String(lang || "").toLowerCase().split("-")[0]] || {})[title] || title;
};

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

/** What a link to nothing may have meant: an entity that was called that before ({key, name, until, to}, `to` the
 * target to link it by now: its name when that names it alone, else prefix:id), or null. */
function formerOf(V, O, index, target) {
  const hash = target.indexOf("#");
  const t = (hash < 0 ? target : target.slice(0, hash)).trim();
  const x = (index.former || {})[t.toLowerCase()];
  const article = x && x.article && lookups(index).byId.has(x.article.toLowerCase()) ? index.articles.find((a) => a.id === x.article) : null;
  if (article) { // by its title now, when that names it alone and can stand in a link
    const named = !/[[\]|#]/.test(article.title) && !namedEntity(V, O, article.title) && (articleKey(index, article.title) || {}).id === article.id;
    return { key: "", name: `the article "${article.title}"`, until: x.until || "", to: (named ? article.title : article.id) + (hash < 0 ? "" : target.slice(hash)) };
  }
  if (!x || !kindOf(V, O, x.key) || kindOf(V, O, x.key) === "external") return null;
  const name = nameOf(V, O, x.key);
  // In a sentence, "pallet ring" becomes "pallet collar", not "Pallet collar"; names like "EUR-pallet" stay as they are.
  const cased = /^\p{Ll}/u.test(t) && /^\p{Lu}[^\p{Lu}]*$/u.test(name) ? name[0].toLowerCase() + name.slice(1) : name;
  const to = (nameKey(V, O, name) === x.key ? cased : curieOf(V, x.key)) + (hash < 0 ? "" : target.slice(hash));
  return { key: x.key, name, until: x.until || "", to };
}

/** The texts in a Mermaid diagram that may be names: of its boxes, arrows and participants. What is between brackets,
 * quotes, bars and arrows, each line on its own; other text comes along, which does no harm (nothing had that name). */
export function diagramNames(text) {
  return [...new Set(String(text).split(DIAGRAM_BREAK).map((s) => s.replace(/^.*\sas\s+/, "").trim()).filter(looksLikeName))];
}
const DIAGRAM_BREAK = /<br\s*\/?>|[[\](){}|";:\n<>]|-{2,}|={2,}|-\.|\.-/i;

/** The names in an SQL query that may be columns or tables: its words outside texts and comments, without functions and
 * the names the query gives itself. */
export function queryNames(text) {
  const sql = String(text).replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'/g, " ");
  const own = new Set([...sql.matchAll(/\bas\s+"?(\w+)|\b(\w+)"?\s+as\s*\(/gi)].map((m) => (m[1] || m[2]).toLowerCase()));
  return [...new Set([...sql.matchAll(/[A-Za-z_]\w*(?!\w*\s*\()/g)].map((m) => m[0]))].filter((w) => !own.has(w.toLowerCase()));
}

/** The names of the data's tables (with and without their schema) and columns, in lower case. */
function dataNames(index) {
  if (index._dataNames) return index._dataNames;
  const all = new Set((index.tables || []).flatMap((s) => s.tables.flatMap((t) => [t.name, t.name.split(".").pop(), ...t.name.split("."), ...t.columns.map((c) => c.name)])).map((n) => n.toLowerCase()));
  Object.defineProperty(index, "_dataNames", { value: all, enumerable: false });
  return all;
}

/** Whether a phrase could be the name of a term: some letters, at most five words, not a sentence. */
const looksLikeName = (s) => { const t = String(s).trim(); return t.length >= 3 && t.length <= 60 && /\p{L}{2}/u.test(t) && t.split(/\s+/).length <= 5 && !/[.!?]\s/.test(t); };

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

const PHOTO = /\.(jpe?g|webp)$/i; // drawings and screenshots are mostly PNG or SVG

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
    const tok = state.push("wikilink", "", 0);
    tok.meta = { ...splitLink(inner), embed };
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

const BAR = "\uE000"; // stands for the | of a link while tables are read (a character for private use)

/** A table cell ends at |, also inside [[target|text]]: before the blocks are read that | becomes BAR... */
function hideBars(state) {
  state.src = state.src.replace(/\[\[[^[\]\n|\\]+\|[^[\]\n|]*\]\]/g, (link) => link.replace("|", BAR));
}

/** ...and then a | again, before the text in them is read. */
function showBars(state) {
  const back = (s) => (s && s.includes(BAR) ? s.replaceAll(BAR, "|") : s);
  for (const t of state.tokens) { t.content = back(t.content); t.info = back(t.info); }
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
    t[i].meta = { callout: CALLOUTS[type] ? type : "note", title: m[3].trim() || calloutTitle(type, state.env && state.env.lang) };
    const kids = inl.children || [];
    const cut = kids.findIndex((k) => k.type === "softbreak" || k.type === "hardbreak");
    if (cut < 0) t.splice(i + 1, 3); // the title alone: no paragraph left
    else { inl.children = kids.slice(cut + 1); inl.content = inl.content.slice(inl.content.indexOf("\n") + 1); }
  }
}

/** A picture on its own with a title, ![what it shows](picture.jpg "Photo: Ann Smit, CC BY 4.0"), is a figure: its title
 * is the caption below it, with links and other Markdown. (A title is what Markdown has for this; elsewhere it shows
 * when you point at the picture.) */
function captionRule(state) {
  const out = [];
  const add = (type, tag, nesting) => { const t = new state.Token(type, tag, nesting); t.block = true; out.push(t); return t; };
  const t = state.tokens;
  for (let i = 0; i < t.length; i++) {
    const kids = t[i].type === "paragraph_open" && t[i + 1].type === "inline" ? t[i + 1].children || [] : [];
    const caption = kids.length === 1 && kids[0].type === "image" ? (kids[0].attrGet("title") || "").trim() : "";
    if (!caption) { out.push(t[i]); continue; }
    kids[0].attrs = kids[0].attrs.filter(([name]) => name !== "title");
    kids[0].meta = { caption };
    add("figure_open", "figure", 1).level = t[i].level;
    out.push(t[i + 1]);
    add("figcaption_open", "figcaption", 1);
    const text = add("inline", "", 0);
    text.content = caption;
    text.children = [];
    state.md.inline.parse(caption, state.md, state.env, text.children);
    add("figcaption_close", "figcaption", -1);
    add("figure_close", "figure", -1).level = t[i].level;
    i += 2; // the inline and paragraph_close
  }
  state.tokens = out;
}

/** The live parts (live.js): a ```termloom block, and ![[a term or table]] on a line of its own. */
function liveRule(state) {
  const env = state.env;
  if (!env || !env.V) return;
  const out = [], t = state.tokens;
  const add = (p, from) => { const x = new state.Token("live", "", 0); x.block = true; x.level = from.level; x.map = from.map; x.meta = p; out.push(x); };
  for (let i = 0; i < t.length; i++) {
    if (t[i].type === "fence" && /^termloom$/i.test((t[i].info || "").trim().split(/\s+/)[0])) { for (const p of partsOf(t[i].content)) add(p, t[i]); continue; }
    const kids = t[i].type === "paragraph_open" && t[i + 1].type === "inline" ? t[i + 1].children || [] : [];
    const p = kids.length === 1 && kids[0].type === "wikilink" && kids[0].meta.embed ? embedded(env.V, env.O, env.index, kids[0].meta.target) : null;
    if (!p) { out.push(t[i]); continue; }
    add(p, t[i]);
    i += 2; // the inline and paragraph_close
  }
  state.tokens = out;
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
        if (m.start < at || env.linked.has(m.iri) || (env.unlinked && env.unlinked.has(c.content.slice(m.start, m.end).toLowerCase()))) continue;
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

/** The project's sources in a text (sourcefiles.js): [@iso-445, clause 4.2], or several, [@a, p. 1; @b]. Anything else that begins
 * with [@ stays text. sourceNotes makes footnotes of them. */
function sourceRule(state, silent) {
  const { src, pos } = state;
  if (src[pos] !== "[" || !/[@\s]/.test(src[pos + 1] || "")) return false;
  const m = /^\[((?:[^[\]\\]|\\.)*)\](?!\(|\[[^@^])/.exec(src.slice(pos, state.posMax));
  const refs = m && readRefs(m[1].replace(/\\([[\]\\])/g, "$1"));
  if (!refs) return false;
  if (!silent) state.push("source_ref", "", 0).meta = { refs };
  state.pos += m[0].length;
  return true;
}

/** Each [@source] in the text becomes a footnote that names the source; the same source and place again, the same footnote. One
 * that is in a footnote already stays there. The footnotes are numbered as they come in the text. */
function sourceNotes(state) {
  const env = state.env, inNotes = [], inText = [];
  let depth = 0;
  for (const t of state.tokens) {
    if (t.type === "footnote_reference_open") depth++;
    if (t.type === "inline") (depth ? inNotes : inText).push(t);
    if (t.type === "footnote_reference_close") depth--;
  }
  if (!inText.some((t) => t.children.some((c) => c.type === "source_ref"))) return;
  const old = ((env.footnotes ||= {}).list ||= []), list = [], ids = new Map(); // of a footnote as it was, or of a source and place
  const at = (key, note) => { if (!ids.has(key)) { ids.set(key, list.length); list.push(note()); } return ids.get(key); };
  const number = (children) => {
    for (const c of children) {
      if (c.type === "footnote_ref") c.meta = { ...c.meta, id: at(c.meta.id, () => old[c.meta.id]) };
    }
  };
  for (const t of inText) {
    t.children = t.children.map((c, i, all) => {
      if (c.type === "footnote_ref") number([c]);
      if (c.type !== "source_ref") return c;
      if (all[i - 1]?.type === "text") all[i - 1].content = all[i - 1].content.trimEnd(); // its number goes against the word
      const id = at(JSON.stringify(c.meta.refs), () => ({ content: "", count: 0, tokens: [c] }));
      const ref = new state.Token("footnote_ref", "", 0);
      ref.meta = { id, subId: list[id].count++ };
      return ref;
    });
  }
  for (let i = 0; i < list.length; i++) if (list[i].tokens) number(list[i].tokens);
  for (const t of inNotes) number(t.children);
  env.footnotes.list = list;
}

/** What a footnote says of a source: its line, with a link to its page (or, without one, to where it can be read), and the place. */
function sourceHtml({ key, place }, env) {
  const record = sourceByKey(env.V.s, key);
  if (!record) return `<span class="broken-link" title="${esc(`Not found: sources/${key}.md`)}">@${esc(key)}</span>${place ? `, ${esc(place)}` : ""}`;
  const { before, title, after } = citation(record, env.lang || env.V.s.defaultLanguage);
  const href = (env.ctx.href && env.ctx.href(sourceBase(env.V.s) + key)) || sourceRead(record);
  const name = href ? `<a class="source-link" href="${esc(href)}">${esc(title)}</a>` : `<cite class="source-link">${esc(title)}</cite>`;
  return `${before ? `${esc(before)}, ` : ""}${name}${after ? `, ${esc(after)}` : ""}${place && record.data.access !== "restricted" ? `, ${esc(place)}` : ""}`;
}
/** The same in words. */
function sourceSays({ key, place }, V) {
  const record = sourceByKey(V.s, key);
  return [record ? citationText(record, V.s.defaultLanguage) : `@${key}`, record && record.data.access === "restricted" ? "" : place].filter(Boolean).join(", ");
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
  m.core.ruler.after("inline", "source_notes", sourceNotes); // before the footnotes go to the end
  m.inline.ruler.before("link", "wikilink", wikilinkRule);
  m.inline.ruler.after("wikilink", "source", sourceRule);
  m.inline.ruler.after("escape", "math_inline", mathInlineRule);
  m.block.ruler.before("fence", "math_block", mathBlockRule, { alt: ["paragraph", "reference", "blockquote", "list"] });
  m.core.ruler.before("block", "hide_bars", hideBars);
  m.core.ruler.after("block", "show_bars", showBars);
  m.core.ruler.after("inline", "callouts", calloutRule);
  m.core.ruler.after("callouts", "captions", captionRule);
  m.core.ruler.after("captions", "live", liveRule);
  m.core.ruler.after("live", "mentions", mentionRule);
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
  r.footnote_caption = (tokens, i) => `[${Number(tokens[i].meta.id) + 1}]`; // the same number each time it is referred to
  r.source_ref = (tokens, i, options, env) => tokens[i].meta.refs.map((x) => sourceHtml(x, env)).join("; ") + (tokens.length === 1 ? "." : "");
  r.math_inline = (tokens, i, options, env) => formula(tokens[i].content, tokens[i].meta.display, env);
  r.math_block = (tokens, i, options, env) => `<div class="math">${formula(tokens[i].content, true, env)}</div>\n`;
  r.wikilink = (tokens, i, options, env) => wikilinkHtml(tokens[i].meta, env);
  r.live = (tokens, i, options, env) => {
    const ctx = env.ctx, live = livePart(env.V, env.O, env.index, tokens[i].meta);
    env.live = (env.live || 0) + 1;
    return liveHtml(env.V, env.O, live, { lang: env.lang, link: (k, name) => termLink(env, k, name, "term-link"), dataHref: ctx.dataHref,
      href: ctx.href || (() => null), id: `${env.idPrefix || ""}live-${env.live}`, shows: (env.shows ||= new Set()) });
  };
  r.mention = (tokens, i, options, env) => termLink(env, tokens[i].meta.key, tokens[i].content, "mention");
  r.blockquote_open = (tokens, i) => {
    const c = tokens[i].meta && tokens[i].meta.callout;
    const part = partAttr(tokens[i]);
    if (!c) return `<blockquote${part}>\n`;
    return `<blockquote${part} class="callout callout-${esc(c)}">\n<p class="callout-title">${esc(tokens[i].meta.title)}</p>\n`;
  };
  r.heading_open = (tokens, i, options, env) => {
    const text = headingText(tokens, i);
    let id = (env.idPrefix || "") + (slugPart(text) || "section");
    if (env.ids) { let n = 1; const base = id; while (env.ids.has(id)) id = `${base}-${++n}`; env.ids.add(id); }
    if (env.out) env.out.toc.push({ level: Number(tokens[i].tag.slice(1)), text, id });
    return `<${tokens[i].tag} id="${esc(id)}"${partAttr(tokens[i])}>`;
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
  if (r.kind === "table") {
    const href = env.ctx.dataHref ? env.ctx.dataHref(r.href) : "", label = esc(meta.text || r.title), what = ` title="${esc(`${r.column ? "Column" : "Table"} ${r.name}`)}"`;
    const card = r.card && env.ctx.cardHref ? ` data-card="${esc(env.ctx.cardHref(r.card))}"${r.column ? ` data-column="${esc(r.column)}"` : ""}` : "";
    return href ? `<a class="data-link" href="${esc(href)}"${card || what}>${label}</a>` : `<span class="data-link"${what}>${label}</span>`;
  }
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

/** The words that `unlinked` in the front matter keeps from becoming links by themselves, also with -s or -es. */
const unlinkedWords = (v) => new Set(list(v).map((w) => w.toLowerCase()).flatMap((w) => [w, w + "s", w + "es"]));

/** Comparable form of a front-matter value: text, or a list of texts. */
function norm(v) {
  if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) return null;
  return Array.isArray(v) ? JSON.stringify(v.map(String)) : String(v);
}

/** Adds a paragraph of a footnote to {text, links: [{url, text}], refs: [{key, place}]}. */
function readFootnote(note, children) {
  let link = null;
  if (note.text) note.text += " ";
  for (const c of children) {
    if (c.type === "source_ref") note.refs.push(...c.meta.refs);
    if (c.type === "link_open") note.links.push(link = { url: c.attrGet("href") || "", text: "" });
    else if (c.type === "link_close") link = null;
    const said = c.type === "source_ref" ? c.meta.refs.map((x) => `@${x.key}${x.place ? `, ${x.place}` : ""}`).join("; ") : c.type === "wikilink" ? c.meta.text || c.meta.target : /break$/.test(c.type) ? " " : c.type === "image" ? textOf(c.children) : c.content || "";
    note.text += said;
    if (link) link.text += said;
  }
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
  const env = { V, O, index, article: { path }, ctx: {}, lang, main: "", linked: new Set(), mentions: new Set(), unlinked: unlinkedWords(data.unlinked) };
  const tokens = md().parse(fm.body, env);
  let h1 = "", first = "";
  const labels = new Set(), columns = new Set(); // names in diagrams, and in queries and `code`
  const wikilinks = [], links = [], images = [], headings = [], prose = [], code = [], math = [], bold = [], live = [];
  const footnotes = []; // those the text refers to: their words, and the links in them (sources.js)
  let note = null;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === "footnote_open") footnotes.push(note = { text: "", links: [], refs: [] });
    if (t.type === "footnote_close") note = null;
    if (note && t.type === "inline") readFootnote(note, t.children || []);
    if (t.type === "heading_open") { const text = headingText(tokens, i); headings.push(text); if (t.tag === "h1" && !h1) h1 = text; }
    if (t.type === "paragraph_open" && !first && tokens[i + 1] && tokens[i + 1].type === "inline" && !(i > 0 && tokens[i - 1].type === "blockquote_open")) first = textOf(tokens[i + 1].children).trim();
    if (t.type === "fence" || t.type === "code_block") code.push(t.content);
    if (t.type === "fence" && /^mermaid\b/i.test((t.info || "").trim())) for (const n of diagramNames(t.content)) labels.add(n);
    if (t.type === "fence" && /^(sql|duckdb|postgres(ql)?)\b/i.test((t.info || "").trim())) for (const n of queryNames(t.content)) columns.add(n);
    if (t.type === "live") live.push(t.meta);
    if (t.type === "math_block") math.push({ tex: t.content, display: true });
    if (t.type !== "inline") continue;
    let strong = null; // the text of a **bold** phrase being read; null when it holds a link or a known name
    for (const c of t.children || []) {
      if (c.type === "strong_open") strong = "";
      else if (c.type === "strong_close") { if (strong) bold.push(strong); strong = null; }
      else if (strong !== null) strong = c.type === "text" ? strong + c.content : c.type === "softbreak" ? strong + " " : null;
      if (c.type === "wikilink") (c.meta.embed ? images : wikilinks).push(c.meta.embed ? { embed: true, ref: c.meta.target, alt: c.meta.text } : c.meta);
      else if (c.type === "link_open") links.push(c.attrGet("href") || "");
      else if (c.type === "image") images.push({ ref: c.attrGet("src") || "", alt: textOf(c.children), caption: (c.meta && c.meta.caption) || c.attrGet("title") || "" });
      else if (c.type === "code_inline") {
        code.push(c.content);
        if (/^\w+([._]\w+)+$/.test(c.content)) for (const n of c.content.split(".")) columns.add(n);
      }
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
    aboutText: list(data.about), about: [], main: "", translates: String(list(data.translates)[0] || "").replace(/^\[\[|\]\]$/g, "").trim(), translationOf: "",
    summary: cut(String(data.summary || "").trim() || first, SUMMARY),
    aliases: list(data.aliases), checked: data.checked ? String(data.checked) : "", checkedBy: data.checked && data.checked_by ? String(data.checked_by).trim() : "", credit: data.credit ? String(data.credit) : "",
    headings, footnotes, links: [], articleLinks: [], mentions: [...env.mentions].sort(), assets: [],
    stats: { math: math.length, mermaid: tokens.filter((t) => t.type === "fence" && /^mermaid\b/i.test((t.info || "").trim())).length },
    problems, _parts: { labels, columns, wikilinks, links, images, prose: prose.join(""), code, math, bold, live, summary: String(data.summary || "") },
  };
}

/** The articles of the project. files: {path: {text, data?, yamlError?, ...}} (data: the front matter as YAML reads
 * it, from articles.py; without it the subset reader's); opts: {folder, assets: {path: {size, text?}}, tables}. Returns
 * {folder, assets, articles: [...]}, each article with its links resolved and its own problems (checkArticles adds
 * those across articles). Paths that aren't articles are left out. */
export function indexArticles(V, O, files, { folder = "articles", assets = {}, former = {}, tables = [] } = {}) {
  const index = { folder: folderOf(folder), assets, former, tables, lang: V.s.defaultLanguage, articles: [] };
  for (const path of Object.keys(files).sort(cmp)) {
    if (isArticlePath(path, index.folder)) index.articles.push(readArticle(V, O, index, path, files[path]));
  }
  LOOKUPS.delete(index);
  for (const a of index.articles) resolveArticle(V, O, index, a);
  for (const a of index.articles) delete a._parts;
  return index;
}

/** The article that `a` translates, itself the original: {id} ("" when `a` is an original), or {problem}. */
function originalOf(index, a) {
  const seen = new Set([a.id]);
  let at = a;
  while (at.translates) {
    const next = articleKey(index, at.translates);
    if (!next || next.problem) return at === a ? { problem: next ? next.problem : "is no article: give its path in the articles folder, such as shipping/euro-pallet" } : { id: at.id };
    if (seen.has(next.id)) return { problem: next.id === a.id ? "leads back to this article" : "is part of a circle of translations" };
    seen.add(next.id);
    at = index.articles.find((x) => x.id === next.id);
  }
  return { id: at === a ? "" : at.id };
}

function resolveArticle(V, O, index, a) {
  const p = a._parts;
  const say = (severity, rule, message, focus = "", fix = null) => a.problems.push({ severity, rule, message, focus, ...(fix ? { fix } : {}) });
  const linked = new Set();
  const from = originalOf(index, a);
  if (from.problem) say(WARNING, "article-translation", `"translates" names ${a.translates}, which ${from.problem}.`);
  a.translationOf = from.id || "";
  const original = a.translationOf && index.articles.find((x) => x.id === a.translationOf);
  if (original && original.lang === a.lang) say(WARNING, "article-translation", `It translates "${original.title}", but both are in one language (${a.lang}): set "lang" to the language of each.`);
  // A translation is about the same as its original, unless it says otherwise.
  for (const text of a.aboutText.length || !original ? a.aboutText : original.aboutText) {
    const e = namedEntity(V, O, text);
    if (!e) { say(ERROR, "article-about", `"about" names ${text}, which isn't in the vocabulary.`); continue; }
    if (!a.about.includes(e.key)) a.about.push(e.key);
  }
  a.main = a.about[0] || "";
  const unknown = new Map(); // lower case -> {name, link}: names it uses that name nothing (namesToDefine)
  const ask = new Set(); // names that name nothing now: articles.py asks Git what had them
  for (const w of p.wikilinks) {
    const r = resolveLink(V, O, index, w.target);
    if (r.problem === NO_MATCH) ask.add(w.target.split("#")[0].trim().toLowerCase());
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
  for (const x of p.live) {
    if (!x.problem && resolveLink(V, O, index, x.target).kind === "article") continue; // ![[another article]]: a link
    const part = livePart(V, O, index, x);
    if (part.key) linked.add(part.key);
    if (!part.problem) continue;
    if (part.missing) ask.add(x.target.split("#")[0].trim().toLowerCase());
    const was = part.missing ? formerOf(V, O, index, x.target) : null;
    say(WARNING, "article-live", was && was.key ? `${part.problem} ${was.name} was called that ${was.until ? `until ${was.until}` : "before the latest change"}. Did you mean [[${was.to}]]?` : part.problem,
      was && was.key ? was.key : "", was && was.key ? { from: x.target, to: was.to } : null);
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
    if (PHOTO.test(found.path) && !img.caption && !a.credit) say(INFO, "article-picture-credit", `The photo ${img.ref} doesn't say who made it: add a caption, as ![what it shows](${img.ref} "Photo: its maker, the licence"), or "credit" for the whole article.`);
    const size = (index.assets[found.path] || {}).size || 0;
    if (size > PICTURE_WARN) say(WARNING, "article-picture", `The picture ${img.ref} is ${(size / 1048576).toFixed(1)} MB: make it smaller than 1 MB, so the page stays quick.`);
  }
  for (const name of p.labels) {
    const low = name.toLowerCase();
    if (names(V, O).byName.has(low) || articleKey(index, name)) continue;
    ask.add(low);
    const was = formerOf(V, O, index, name);
    if (was && was.key) {
      const now = nameOf(V, O, was.key), to = /^\p{Ll}/u.test(name) && /^\p{Lu}[^\p{Lu}]*$/u.test(now) ? now[0].toLowerCase() + now.slice(1) : now;
      say(WARNING, "article-old-name", `A diagram says "${name}". That was a name of ${now}${was.until ? ` until ${was.until}` : " before the latest change"}.`, was.key,
        /^[\p{L}\p{N} ,.'’-]+$/u.test(to) ? { from: name, to, diagram: true } : null);
    }
  }
  if ((index.tables || []).length) for (const name of p.columns) {
    const low = name.toLowerCase();
    if (dataNames(index).has(low)) continue;
    ask.add(`data:${low}`);
    const was = (index.former || {})[`data:${low}`];
    if (was) say(WARNING, "article-old-name", `It uses ${name}, ${was.table ? "a table" : `a column of ${was.where}`} that the data had ${was.until ? `until ${was.until}` : "before the latest change"}. Look up what it is called now, and correct the query or the text.`);
  }
  const sources = new Set(a.footnotes.flatMap((n) => n.refs.map((x) => x.key)));
  for (const key of sources) {
    const record = sourceByKey(V.s, key), next = record && replacementFor(V.s, record, a.path);
    if (next && !sources.has(next.key)) say(WARNING, "source-replaced", `It rests on ${shortName(record)}, and ${shortName(next)} came in its place. Does it still hold?`);
    if (!record) say(WARNING, "source-unknown", `It names the source @${key}, and there is no sources/${key}.md.`);
  }
  if (ask.size) a.ask = [...ask].sort(); else delete a.ask;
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
  const copy = { folder: index.folder, assets: { ...index.assets, ...assets }, former: index.former, tables: index.tables, lang: index.lang, articles: index.articles.filter((a) => a.path !== path) };
  const article = updateArticle(V, O, copy, path, text);
  const mine = (i) => i.file === path || i.message.includes(path); // also "… is also that of <path>"
  return { article, issues: checkArticles(V, O, copy).filter(mine), index: copy };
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
    const family = (a) => a.translationOf || a.id; // an article and its translations are one
    for (const a of same.slice(1)) if (!same.slice(0, same.indexOf(a)).some((b) => family(b) === family(a))) issues.push({ severity: INFO, rule: "article-same-subject", message: `Article "${a.title}": ${nameOf(V, O, key)} is also the main subject of "${same[0].title}" (${same[0].path}). Merge them, or put another subject first in "about"; is one a translation, say so with "translates".`, focus: key, file: a.path });
  }
  for (const [path, f] of Object.entries(index.assets || {})) {
    if (!path.toLowerCase().endsWith(".svg")) continue;
    const why = svgProblem(f.text);
    if (why) issues.push({ severity: ERROR, rule: "article-unsafe-svg", message: `The picture ${path} can't be published: ${why}. Save it again without that (or as a PNG).`, focus: "", file: path });
  }
  issues.sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || cmp(a.file, b.file) || cmp(a.message, b.message));
  return issues;
}

// -- rendering ------------------------------------------------------------------------------------------------------

/** The article `id` (its file's `text`) as HTML for a page: {html, lead, rest, toc: [{level, text, id}], math, mermaid,
 * shows: the entities in its live parts}.
 * ctx: {href(key) the page of a term, class or module, articleHref(id), assetHref(path), self (the key of the page it is
 * on: not linked)}; what has no address is shown as text. Formulas are rendered here (KaTeX); diagrams are left for Mermaid in the browser (pre.mermaid). For an
 * article inside another page (a term's): ctx.sections adds `sections`, its text for the search; ctx.parts numbers the blocks a reader can change (data-part) and adds `parts`, their Markdown; ctx.dropTitle leaves out a first # heading, ctx.shift moves headings down
 * (1: # becomes h2) and ctx.idPrefix starts their ids; `lead` is the HTML before the second section, `rest` the
 * remainder, to fold. */
export function renderArticle(V, O, index, id, text, ctx = {}) {
  const article = index.articles.find((a) => a.id === id);
  if (!article) return null;
  const fm = readFrontMatter(text);
  const out = { toc: [], math: 0, mermaid: 0 };
  const env = { V, O, index, article, ctx, lang: article.lang, main: article.main, linked: new Set(), mentions: new Set(), ids: new Set(), unlinked: unlinkedWords(fm.data.unlinked),
    out, docId: (ctx.idPrefix || "") + slugPart(id), idPrefix: ctx.idPrefix || "" };
  const m = md();
  const tokens = m.parse(fm.body, env);
  if (ctx.dropTitle && tokens[0] && tokens[0].type === "heading_open" && tokens[0].tag === "h1") tokens.splice(0, 3);
  if (ctx.shift) {
    for (const t of tokens) if (t.type === "heading_open" || t.type === "heading_close") t.tag = `h${Math.min(6, Number(t.tag.slice(1)) + ctx.shift)}`;
  }
  const parts = ctx.parts ? partsOfText(tokens, fm.body) : null;
  // The lead: up to the second heading at the top (the first, when the text comes before any heading).
  const heads = tokens.map((t, i) => (t.type === "heading_open" && t.level === 0 ? i : -1)).filter((i) => i >= 0);
  const cut = heads.length ? (heads[0] > 0 ? heads[0] : heads[1] ?? tokens.length) : tokens.length;
  const lead = m.renderer.render(tokens.slice(0, cut), m.options, env);
  const rest = cut < tokens.length ? m.renderer.render(tokens.slice(cut), m.options, env) : "";
  return { html: lead + rest, lead, rest, toc: out.toc, math: out.math, mermaid: out.mermaid, shows: [...(env.shows || [])],
    ...(parts ? { parts } : {}), ...(ctx.sections ? { sections: sectionsOf(tokens, env, out.toc) } : {}) };
}

/** A source's text (Markdown, as an article's) as HTML for its page. */
export function renderNote(V, O, index, text, ctx = {}) {
  const env = { V, O, index, article: { path: "", id: "" }, ctx, lang: V.s.defaultLanguage, main: "", linked: new Set(), mentions: new Set(), ids: new Set(), unlinked: new Set(), docId: "note", idPrefix: "note-" };
  return md().render(text, env);
}

/** What a reader can change on the article's page: the blocks of the text itself, not a picture, diagram or live part. */
const PARTS = new Set(["paragraph_open", "heading_open", "bullet_list_open", "ordered_list_open", "table_open", "blockquote_open"]);
const partAttr = (t) => (t.attrGet("data-part") ? ` data-part="${esc(t.attrGet("data-part"))}"` : "");

/** Numbers those blocks (data-part), and gives their Markdown as it is in the file: [text]. */
function partsOfText(tokens, body) {
  const lines = body.split("\n"), out = [];
  for (const [i, t] of tokens.entries()) {
    if (t.level !== 0 || !t.map || !PARTS.has(t.type)) continue;
    const kids = t.type === "paragraph_open" ? tokens[i + 1].children || [] : [];
    if (kids.length && kids.every((c) => c.type === "image" || (c.type === "wikilink" && c.meta.embed))) continue; // a picture on its own
    t.attrSet("data-part", String(out.length));
    const own = lines.slice(t.map[0], t.map[1]);
    while (own.length && !own[own.length - 1].trim()) own.pop();
    out.push(own.join("\n"));
  }
  return out;
}

const TAGS = /<[^>]*>/g;
const ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

/** The words a reader sees in an inline token's children, for the website's search: links as they are shown, pictures
 * by their text (a caption is a text of its own); without formulas and footnote numbers. */
function shownText(children, env) {
  return (children || []).map((c) => {
    if (c.type === "text" || c.type === "mention" || c.type === "code_inline") return c.content;
    if (c.type === "softbreak" || c.type === "hardbreak") return " ";
    if (c.type === "source_ref") return c.meta.refs.map((x) => sourceSays(x, env.V)).join("; ");
    if (c.type === "image") return ` ${textOf(c.children)} `;
    if (c.type !== "wikilink") return "";
    if (c.meta.embed) return /^\d+(x\d+)?$/.test(c.meta.text || "") ? "" : ` ${c.meta.text || ""} `;
    return wikilinkHtml(c.meta, env).replace(TAGS, "").replace(/&(amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m]);
  }).join("");
}

/** The text of a rendered article by section, for the website's search: [{h: heading, a: its id on the page, t: text}],
 * the text before the first heading first. toc: the headings as they were rendered. Without code and diagrams. */
function sectionsOf(tokens, env, toc) {
  const out = [{ h: "", a: "", t: "" }];
  let heading = 0;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === "heading_open") {
      const { text, id } = toc[heading++];
      out.push({ h: text, a: id, t: "" });
      i++; // its text is the heading
    } else if (t.type === "inline") out[out.length - 1].t += shownText(t.children, env) + " ";
    else if (t.type === "td_close" || t.type === "th_close") out[out.length - 1].t += "· ";
  }
  return out.map((s) => ({ ...s, t: s.t.replace(/\s+/g, " ").replace(/(· )+/g, "· ").replace(/[ ·]+$/, "").trim() })).filter((s) => s.h || s.t);
}

// ![alt](address "title"): the address may have ( ) in it, the title goes on to its quote
const PICTURE_LINK = /!\[([^\]]*)\]\(\s*(?:<[^>\n]*>|(?:[^\s()]|\([^\s()]*\))*)(?:\s+("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'))?\s*\)/g;

// -- for AI ---------------------------------------------------------------------------------------------------------

/** The article as Markdown for an AI assistant: its title as a heading, links to terms as "Name (prefix:id)", links to
 * articles as their title, live parts filled in, pictures as their alt text; formulas stay LaTeX and diagrams Mermaid. {title, text}.
 * `links`: ordinary Markdown for other tools instead: a link to a term goes to its IRI, one to an article or a picture to its
 * path in the project, as /articles/shipping/pallets.md, and pictures stay. */
export function articleText(V, O, index, id, text, { links = false } = {}) {
  const article = index.articles.find((a) => a.id === id);
  if (!article) return null;
  const body = fillLive(V, O, index, readFrontMatter(text).body, article.lang);
  const out = [];
  let fence = "";
  const sources = (text) => text.replace(/(?<!`)\[(\s*@(?:[^[\]\\\n]|\\.)*)\](?![[(`])/g, (m, inner) => {
    const refs = readRefs(inner);
    return refs && refs.some((x) => sourceByKey(V.s, x.key)) ? `(source: ${refs.map((x) => sourceSays(x, V)).join("; ")})` : m;
  });
  const read = (text) => (links ? asLinks(sources(text)) : asWords(sources(text)));
  const asLinks = (text) => text.replace(/(!?)\[\[([^[\]\n]+)\]\]/g, (m, embed, inner) => {
    const { target, text: shown } = splitLink(inner);
    const picture = embed ? assetPath(index, article.path, target, { embed: true }) : {};
    if (picture.path) return `![${/^\d+(x\d+)?$/.test(shown || "") ? "" : shown || ""}](/${encodeURI(picture.path)})`;
    const r = resolveLink(V, O, index, target);
    if (r.key) return `[${shown || shownName(V, O, r.key, target)}](${r.key})`;
    const other = r.kind === "article" && index.articles.find((a) => a.id === r.id);
    if (other) return `[${shown || other.title}](/${encodeURI(other.path)})`;
    return r.kind === "table" ? `${shown || r.title} (${r.column ? "column" : "table"} ${r.name})` : shown || target;
  });
  const asWords = (text) => text
      .replace(/!\[\[([^[\]\n|]+)(?:\|([^[\]\n]*))?\]\]/g, (m, ref, alt) => (resolveLink(V, O, index, ref).kind ? m.slice(1) : alt && !/^\d+(x\d+)?$/.test(alt) ? `[Picture: ${alt}]` : "[Picture]"))
      .replace(PICTURE_LINK, (m, alt, title) => {
        const caption = (title || "").slice(1, -1).replace(/\\(["'])/g, "$1");
        return alt || caption ? `[Picture: ${[alt, caption].filter(Boolean).join(". ")}]` : "[Picture]";
      })
      .replace(/\[\[([^[\]\n]+)\]\]/g, (m, inner) => {
        const { target, text: shown } = splitLink(inner);
        const r = resolveLink(V, O, index, target);
        if (r.key) return `${shown || shownName(V, O, r.key, target)} (${curieOf(V, r.key)})`;
        if (r.kind === "article") return shown || index.articles.find((a) => a.id === r.id).title;
        if (r.kind === "table") return `${shown || r.title} (${r.column ? "column" : "table"} ${r.name})`;
        return shown || target;
      });
  let lines = []; // of the text between the code blocks: a picture's caption may go on over lines
  const flush = () => { if (lines.length) out.push(read(lines.join("\n"))); lines = []; };
  for (const line of body.split("\n")) {
    const f = /^\s*(```+|~~~+)/.exec(line);
    if (!f && !fence) { lines.push(line); continue; }
    flush();
    if (f) { if (!fence) fence = f[1]; else if (f[1].startsWith(fence[0]) && f[1].length >= fence.length) fence = ""; }
    out.push(line);
  }
  flush();
  const textOut = out.join("\n").trim();
  const heading = /^#\s/.test(textOut) ? "" : `# ${article.title}\n\n`;
  return { title: article.title, text: heading + textOut + "\n" };
}

// -- for termloom validate (engine.py) -----------------------------------------------------------------------------

/** The articles' problems for `termloom validate`: the project loaded as the site loads it (settings, Turtle files,
 * external ontologies), then indexArticles and checkArticles. articles: {path: {text, data?, yamlError?}}; assets:
 * {path: {size, text? (SVG)}}. Returns {issues, unreadable (Turtle files the parser can't read), articles (the index,
 * without problems)}. */
export function checkProjectArticles({ settings, files, external = {}, folder, articles = {}, assets = {}, former = {}, tables = [] }) {
  const V = new Vocabulary(settings, files);
  const O = new Ontology(V);
  O.setExternal(external);
  const index = indexArticles(V, O, articles, { folder, assets, former, tables });
  const issues = checkArticles(V, O, index).map(({ fix, ...i }) => i); // a fix is for the editor
  const unreadable = [...V.files].filter(([, f]) => f.error).map(([path]) => path);
  return { issues, unreadable, articles: index.articles.map(({ problems, ...a }) => a) };
}
