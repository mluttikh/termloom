// Writing an article in the editor, without the DOM (articleview.js draws the screen): what the toolbar does to the
// text, the [[ completion, where a pasted picture goes, the text saved from the form, and the word diff the review
// room shows. The text stays plain Markdown; the toolbar is for finding out what Markdown can do.
//
//   applyTool(text, start, end, tool)        {text, start, end}: the text with the tool applied to the selection
//   linkQuery(text, caret)                   {from, query} while a [[ link is being typed before the caret, else null
//   linkChoices(V, O, index, query, limit)   [{target, name, sub, kind}]: terms first, then classes and properties,
//                                            then articles (design D8), then tables of the data (all of them after data:)
//   completeLink(text, from, caret, choice)  {text, caret}: the typed [[… replaced with [[target|Name]]
//   sourceQuery(text, caret), completeSource(text, from, caret, key)  the same for a source of the project: [@…
//   insertSource(text, end, key, place)      {text, start, end}: with "[@key, place]" after the selection
//   pictureMarkdown(alt, ref, caption)       ![alt](ref "caption"); showsPicture(text, ref): whether a text shows it
//   pictureTarget(articlePath, name, taken)  {path, ref}: assets/<article>-<n>.<ext> next to the article
//   composeArticle(fm, fields, body)         the file's text: the front matter (articles.js writeFrontMatter) and body
//   articlePathFor(folder, module, title, taken)  the path of a new article
//   newArticleText({title, about})           the first text of a new article
//   textDiff(before, after)                  [{op: "=" | "-" | "+", text}]: by line, and by word inside changed lines
//   relinkText(text, from, to)               the text with each [[from]] and [[from|text]] linking to `to` instead
//   renameInDiagrams(text, from, to)         the text with a name in its diagrams changed
//   articlesLeftOut(list, out, pictures)     {path: text | null}: a proposal without the article changes left out
//   articlesReviewLines(list, out, reasons, {committed})  the review's lines about them
import { readRefs } from "./sourcefiles.js";
import { curieOf, readFrontMatter, slugOf, writeFrontMatter } from "./articleindex.js";

const lineStart = (text, i) => text.lastIndexOf("\n", i - 1) + 1;
const lineEnd = (text, i) => { const e = text.indexOf("\n", i); return e < 0 ? text.length : e; };

/** Puts `before` and `after` around the selection (or around `placeholder`, selected), or takes them away when they
 * are already there. */
function wrap(text, start, end, before, after, placeholder) {
  const sel = text.slice(start, end);
  if (sel && sel.startsWith(before) && sel.endsWith(after) && sel.length >= before.length + after.length) {
    const inner = sel.slice(before.length, sel.length - after.length);
    return { text: text.slice(0, start) + inner + text.slice(end), start, end: start + inner.length };
  }
  if (text.slice(start - before.length, start) === before && text.slice(end, end + after.length) === after) {
    return { text: text.slice(0, start - before.length) + sel + text.slice(end + after.length), start: start - before.length, end: end - before.length };
  }
  const inner = sel || placeholder;
  return { text: text.slice(0, start) + before + inner + after + text.slice(end), start: start + before.length, end: start + before.length + inner.length };
}

/** Adds `prefix(n)` to each line of the selection, or takes it away when every line has it. */
function prefixLines(text, start, end, prefix, test) {
  const from = lineStart(text, start), to = lineEnd(text, Math.max(start, end - (end > start && text[end - 1] === "\n" ? 1 : 0)));
  const lines = text.slice(from, to).split("\n");
  const all = lines.every((l) => test.test(l));
  const out = lines.map((l, n) => (all ? l.replace(test, "") : prefix(n) + l)).join("\n");
  return { text: text.slice(0, from) + out + text.slice(to), start: from, end: from + out.length };
}

/** A block (a diagram, a table) on its own lines, with an empty line before and after; `select` is the part of it
 * to select. */
function block(text, start, end, body, select) {
  const before = text.slice(0, start), after = text.slice(end);
  const lead = !before ? "" : before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const tail = !after ? "\n" : after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  const at = before.length + lead.length + Math.max(0, body.indexOf(select));
  return { text: before + lead + body + tail + after, start: at, end: at + (body.includes(select) ? select.length : 0) };
}

export const TOOLS = {
  bold: { label: "B", title: "Bold", keys: "B" },
  italic: { label: "I", title: "Italic", keys: "I" },
  heading: { label: "H", title: "Heading: a new section" },
  term: { label: "[[ Link to term", title: "Link to a term, class or article", keys: "K" },
  link: { label: "Link", title: "Link to a web page" },
  list: { label: "List", title: "A list" },
  numbered: { label: "1. List", title: "A numbered list" },
  source: { label: "Source", title: "Name a source, with the place in it: it becomes a footnote" },
  picture: { label: "Picture", title: "Add a picture (or paste or drop one in the text)" },
  formula: { label: "Formula", title: "A formula, in LaTeX: $E = mc^2$" },
  diagram: { label: "Diagram", title: "A diagram, drawn by Mermaid" },
  callout: { label: "Callout", title: "A note, tip or warning in a box" },
  table: { label: "Table", title: "A table" },
  live: { label: "From the vocabulary", title: "Show a definition, a list, a table's columns or the Connections picture, always as it is now" },
};

/** The text after a toolbar button (or its shortcut): {text, start, end} with what to type next selected. */
export function applyTool(text, start, end, tool) {
  switch (tool) {
    case "bold": return wrap(text, start, end, "**", "**", "bold text");
    case "italic": return wrap(text, start, end, "*", "*", "text");
    case "formula": return wrap(text, start, end, "$", "$", "x^2");
    case "link": {
      const sel = text.slice(start, end) || "text";
      const out = `[${sel}](https://)`;
      const at = start + sel.length + 3;
      return { text: text.slice(0, start) + out + text.slice(end), start: at, end: at + 8 };
    }
    case "term": {
      const sel = text.slice(start, end);
      const out = `[[${sel}`;
      return { text: text.slice(0, start) + out + text.slice(end), start: start + out.length, end: start + out.length };
    }
    case "heading": {
      const from = lineStart(text, start), to = lineEnd(text, start);
      const line = text.slice(from, to), m = /^(#{1,6})\s+/.exec(line);
      const out = m ? (m[1].length >= 4 ? line.slice(m[0].length) : `#${line}`) : `## ${line}`;
      return { text: text.slice(0, from) + out + text.slice(to), start: from + out.length, end: from + out.length };
    }
    case "list": return prefixLines(text, start, end, () => "- ", /^[-*+]\s+/);
    case "numbered": return prefixLines(text, start, end, (n) => `${n + 1}. `, /^\d+[.)]\s+/);
    case "diagram": return block(text, start, end, "```mermaid\nflowchart LR\n  A[Start] --> B[End]\n```", "A[Start] --> B[End]");
    case "callout": return block(text, start, end, `> [!note]\n> ${text.slice(start, end) || "What to remember."}`, text.slice(start, end) || "What to remember.");
    case "table": return block(text, start, end, "| Column | Column |\n| --- | --- |\n| Text | Text |", "Column");
    default: return { text, start, end };
  }
}

/** The link being typed: "[[" before the caret on the same line, not closed, without "|". {from, query} or null. */
export function linkQuery(text, caret) {
  const line = text.slice(lineStart(text, caret), caret);
  const at = line.lastIndexOf("[[");
  if (at < 0) return null;
  const query = line.slice(at + 2);
  if (query.includes("]]") || query.includes("|") || query.includes("[") || query.length > 60) return null;
  const from = caret - line.length + at;
  if (text[from - 1] === "!") return null; // ![[picture]]
  return { from, query };
}

// The source being typed: "[@" or "; @" before the caret on the same line, before its place. {from, query} or null.
export function sourceQuery(text, caret) {
  const line = text.slice(lineStart(text, caret), caret), m = /\[(?:\s*@[^[\]]*;)?\s*@([^[\],;]{0,60})$/.exec(line);
  return m && !/`[^`]*$/.test(line.replace(/`[^`]*`/g, "")) ? { from: caret - m[1].length, query: m[1] } : null;
}

/** The typed name replaced with the chosen source, closed with a ]; the caret is where its place goes. */
export function completeSource(text, from, caret, key) {
  const after = text.slice(caret), open = /^[^[\n]*\]/.test(after);
  return { text: text.slice(0, from) + key + (open ? "" : "]") + after, caret: from + key.length };
}

// A source named in the text, "[@sop-dock, step 3]", after what is selected, or within the brackets when the caret is in some; null when the place can't be written there.
export function insertSource(text, end, key, place = "") {
  const ref = `@${key}${place.trim() ? `, ${place.trim()}` : ""}`, read = readRefs(ref);
  if (/[[\]\\\n]/.test(place) || read?.length !== 1 || read[0].place !== place.replace(/\s+/g, " ").trim()) return null;
  const line = lineStart(text, end), before = text.slice(line, end), open = before.lastIndexOf("["), close = text.indexOf("]", end);
  if (open > before.lastIndexOf("]") && close >= 0 && readRefs(text.slice(line + open + 1, close))) {
    const at = close + 2 + ref.length;
    return { text: `${text.slice(0, close)}; ${ref}${text.slice(close)}`, start: at + 1, end: at + 1 };
  }
  const out = `${end && !/\s/.test(text[end - 1]) ? " " : ""}[${ref}]`;
  return { text: text.slice(0, end) + out + text.slice(end), start: end + out.length, end: end + out.length };
}

/** What [[ offers for `query`: terms, then classes and properties, then articles. Terms are linked by id, others
 * by their short form (prefix:Name), articles by their id (their path in the folder, which has a /). */
export function linkChoices(V, O, index, query, limit = 8) {
  const q = query.trim();
  if (!q) return [];
  const data = /^data:/i.test(q);
  const tables = tableChoices(index, q.replace(/^data:/i, ""), data ? limit : 3);
  if (data) return tables;
  const out = [];
  for (const x of V.find(q, limit)) {
    const t = V.terms.get(x.key);
    if (t) out.push({ target: t.id, name: V.label(x.key), sub: `term${t.status === "deprecated" ? " · deprecated" : ""}`, kind: "term", key: x.key });
  }
  for (const x of O.find(q, { limit: Math.max(2, limit - out.length), external: false })) {
    const item = O.items.get(x.key);
    if (!item) continue;
    out.push({ target: curieOf(V, x.key), name: O.name(x.key), sub: item.kind === "class" ? "class" : item.kind === "individual" ? "individual" : "property", kind: "item", key: x.key });
  }
  const words = q.toLowerCase().split(/\s+/);
  const articles = (index ? index.articles : []).filter((a) => words.every((w) => [a.title, ...a.aliases, a.id].join(" ").toLowerCase().includes(w)));
  for (const a of articles.slice(0, 3)) out.push({ target: a.id.includes("/") ? a.id : `${a.id}.md`, name: a.title, sub: "article", kind: "article", id: a.id });
  return [...out.slice(0, limit + 3), ...tables];
}

/** The data's tables whose name or title has the words of `query`: linked by name, with the source when two have it. */
/** The data's tables for `query`, always with their source: a source that is added later then can't make the link unclear. */
function tableChoices(index, query, limit) {
  const words = query.toLowerCase().split(/[\s_/]+/).filter(Boolean);
  const all = ((index && index.tables) || []).flatMap((s) => s.tables.map((t) => ({ s, t })));
  return all.filter(({ s, t }) => words.every((w) => `${t.name} ${t.title} ${s.source} ${s.title || ""}`.toLowerCase().includes(w))).slice(0, limit).map(({ s, t }) => ({
    target: `data:${s.source}/${t.name}`, name: t.title || t.name, sub: `table ${t.name} in ${s.title || s.source}`, kind: "table" }));
}

/** What the dialog for a live part (live.js) offers: [{target, name, sub}] for `part` (definition, list, columns, connections). */
export function liveChoices(V, O, index, part, query, limit = 8) {
  const q = query.trim();
  if (part === "columns") return tableChoices(index, q.replace(/^data:/i, ""), limit);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = part === "definition" ? [] : [...V.groups.values()].map((g) => ({ target: curieOf(V, g.iri), name: Object.values(g.labels)[0] || g.id, sub: "group", key: g.iri }))
    .filter((g) => words.every((w) => g.name.toLowerCase().includes(w)));
  const has = (k) => (V.terms.has(k) ? V.childrenOf(k).length : O.subclassesOf(k).length) > 0;
  const found = linkChoices(V, O, { ...index, articles: [], tables: [] }, q, part === "list" ? limit * 5 : limit).filter((x) => part !== "list" || has(x.key));
  return [...found, ...groups].slice(0, limit);
}

/** A live part as Markdown: ![[target]] where that says it, else a block. */
export const liveText = (part, target) => (part === "definition" || part === "columns" ? `![[${target}]]` : `\`\`\`termloom\n${part}: [[${target}]]\n\`\`\``);

/** `body` put at the caret, as a block of its own: {text, start, end}, the caret after it. */
export function insertBlock(text, start, end, body) {
  const r = block(text, start, end, body, "");
  const caret = Math.min(r.text.length, r.start + body.length + 2);
  return { text: r.text, start: caret, end: caret };
}

/** The typed "[[query" (and a "]]" right after the caret) replaced with the chosen link, which shows the name as the
 * list did. In a table the line in it is written \|, so that Obsidian and GitHub don't end the cell there. */
export function completeLink(text, from, caret, choice) {
  const close = text.slice(caret, caret + 2) === "]]" ? 2 : 0;
  const bar = /^\s*\|/.test(text.slice(lineStart(text, from), from)) ? "\\|" : "|";
  const link = choice.name === choice.target ? `[[${choice.target}]]` : `[[${choice.target}${bar}${choice.name}]]`;
  return { text: text.slice(0, from) + link + text.slice(caret + close), caret: from + link.length };
}

const EXTENSIONS = { "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp", "image/svg+xml": ".svg" };

/** The extension for a picture, from its name or its type: "" when it isn't a picture the editor adds. */
export function pictureExtension(name, type = "") {
  const m = /\.(png|jpe?g|gif|webp|svg)$/i.exec(name || "");
  return m ? `.${m[1].toLowerCase()}` : EXTENSIONS[type] || "";
}

/** The Markdown of a picture, with a caption below it when it has one. */
export function pictureMarkdown(alt, ref, caption = "") {
  const text = caption.replace(/\s+/g, " ").trim().replace(/[\\"]/g, "\\$&");
  return `![${alt.trim().replace(/[[\]]/g, "")}](${ref}${text ? ` "${text}"` : ""})`;
}

/** Whether the article's text shows the picture `ref`. */
export const showsPicture = (text, ref) => text.includes(`(${ref})`) || text.includes(`(${ref} `);

/** Where a picture for the article at `articlePath` goes: assets/<article>-<n>.<ext> in its folder; `ref` is how
 * the article links to it. `taken`: the paths in use. */
export function pictureTarget(articlePath, ext, taken) {
  const dir = articlePath.slice(0, articlePath.lastIndexOf("/"));
  const stem = slugOf(articlePath.slice(dir.length + 1).replace(/\.md$/i, ""));
  for (let n = 1; ; n++) {
    const ref = `assets/${stem}-${n}${ext}`;
    if (!taken.has(`${dir}/${ref}`)) return { path: `${dir}/${ref}`, ref };
  }
}

/** The file's text: the front matter `fm` (readFrontMatter's result) with the form's `fields` ({title, about, lang,
 * translates, summary, aliases, unlinked, credit, checked, checked_by}; "" or [] takes a key away), then the body; \n line endings and a final newline. */
export function composeArticle(fm, fields, body) {
  const data = { ...(fm.data || {}) };
  for (const [k, v] of Object.entries(fields)) data[k] = Array.isArray(v) ? v.filter(Boolean) : v;
  // Keys the form doesn't show (Obsidian's tags, cssclasses) keep their lines as they were.
  const unsupported = [...new Set([...(fm.unsupported || []), ...Object.keys(fm.raw || {})])].filter((k) => !(k in fields));
  const front = writeFrontMatter({ ...fm, data, unsupported });
  const text = (front + String(body || "")).replace(/\r\n?/g, "\n");
  return text.trim() ? text.replace(/\n*$/, "\n") : "";
}

/** The front matter's fields as the form shows them, from a file's text. */
export function fieldsOf(text) {
  const fm = readFrontMatter(text);
  const str = (v) => (v === null || v === undefined || Array.isArray(v) ? "" : String(v));
  const arr = (v) => (v === null || v === undefined ? [] : [].concat(v).map(String));
  return { fm, body: fm.body, fields: { title: str(fm.data.title), about: arr(fm.data.about), lang: str(fm.data.lang), translates: str(fm.data.translates), summary: str(fm.data.summary),
    aliases: arr(fm.data.aliases), unlinked: arr(fm.data.unlinked), credit: str(fm.data.credit), checked: str(fm.data.checked), checked_by: str(fm.data.checked_by) } };
}

/** The path of a new article: <folder>/<module>/<slug of the title>.md, with -2, -3… when taken. */
export function articlePathFor(folder, module, title, taken) {
  const base = `${folder}/${module ? module + "/" : ""}${slugOf(title.trim() || "article")}`;
  for (let n = 1; ; n++) {
    const path = `${base}${n === 1 ? "" : `-${n}`}.md`;
    if (![...taken].some((p) => p.toLowerCase() === path.toLowerCase())) return path;
  }
}

/** The first text of a new article: what it is about, and its title as its # heading. */
export function newArticleText({ title = "", about = [] } = {}) {
  const front = writeFrontMatter({ data: about.length ? { about } : {} });
  return `${front}# ${title.trim() || "New article"}\n\n`;
}

// -- the review room's diff -----------------------------------------------------------------------------------------

/** The longest common subsequence's edit script of two lists: [{op, items}]. Lists too long for it (their product
 * over `max`) are one removal and one addition. */
function diffLists(a, b, max = 4e6) {
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const x = a.slice(pre, a.length - suf), y = b.slice(pre, b.length - suf);
  const out = [];
  const push = (op, item) => { const last = out[out.length - 1]; if (last && last.op === op) last.items.push(item); else out.push({ op, items: [item] }); };
  for (const item of a.slice(0, pre)) push("=", item);
  if (x.length * y.length > max) {
    for (const item of x) push("-", item);
    for (const item of y) push("+", item);
  } else {
    const n = x.length, m = y.length, w = m + 1;
    const L = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * w + j] = x[i] === y[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (x[i] === y[j]) { push("=", x[i]); i++; j++; } else if (L[(i + 1) * w + j] >= L[i * w + j + 1]) push("-", x[i++]); else push("+", y[j++]);
    }
    while (i < n) push("-", x[i++]);
    while (j < m) push("+", y[j++]);
  }
  for (const item of a.slice(a.length - suf)) push("=", item);
  return out;
}

/** What changed from `before` to `after` (texts; null for none): [{op, text}], by line, and inside a run of changed
 * lines by word, so that a changed word in a long paragraph shows as that word. */
/** The text with each link to `from` ([[from]], [[from|its text]], also when it is shown with ![[…]], but not a picture's) linking to `to`: the
 * fix of a link by a name a term no longer has (articles.js formerOf). */
export function relinkText(text, from, to) {
  const want = from.trim().toLowerCase();
  return String(text).replace(/(!?)\[\[([^\[\]\n|]+?)(\\?\|[^\[\]\n]*)?\]\]/g,
    (all, bang, target, shown) => (target.trim().toLowerCase() === want && !(bang && /\.\w{2,5}$/.test(target.trim())) ? `${bang}[[${to}${shown || ""}]]` : all));
}

/** The text with an old name (`from`) in its Mermaid diagrams changed to `to`, where it is a whole label: the fix of
 * article-old-name. */
export function renameInDiagrams(text, from, to) {
  const old = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const label = new RegExp(`(^|<br\\s*/?>|\\bas (?=\\S)|[[\\](){}|";:<>\\n]|[-=.] ?)(\\s*)${old}(?=\\s*(?:$|<|[\\](){}|";:\\n]|--|==|\\.-))`, "giu");
  return String(text).replace(/(^|\n)(```+|~~~+)[ \t]*mermaid\b[^\n]*\n[\s\S]*?\n\2/gi, (fence) => fence.replace(label, (all, before, space) => before + space + to));
}

export function textDiff(before, after) {
  const a = String(before ?? ""), b = String(after ?? "");
  const out = [];
  const push = (op, text) => { if (!text) return; const last = out[out.length - 1]; if (last && last.op === op) last.text += text; else out.push({ op, text }); };
  const lines = (s) => (s ? s.replace(/\n$/, "").split("\n").map((l) => l + "\n") : []);
  const hunks = diffLists(lines(a), lines(b));
  for (let k = 0; k < hunks.length; k++) {
    const hk = hunks[k];
    if (hk.op === "=") { push("=", hk.items.join("")); continue; }
    const next = hunks[k + 1];
    if (hk.op === "-" && next && next.op === "+") {
      const words = (s) => s.split(/(\s+)/).filter((t) => t !== "");
      for (const d of diffLists(words(hk.items.join("")), words(next.items.join("")), 1e6)) push(d.op, d.items.join(""));
      k++;
    } else push(hk.op, hk.items.join(""));
  }
  return out;
}

// -- the Review room: an article's change accepted or left out -----------------------------------------------------

const dirOfPath = (path) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "");
const titleOf = (x) => {
  const text = x.after ?? x.before ?? "";
  return fieldsOf(text).fields.title || (/^#\s+(.+)$/m.exec(text) || [])[1] || x.path.split("/").pop().replace(/\.md$/i, "");
};

/** The files that take the article changes left out of a proposal: {path: text, or null to delete}. list: the
 * proposal's articles ({path, was, status, before, after}); out: a Set of their paths; pictures: the paths of the
 * pictures the proposal adds, which go too when only a text left out shows them. A new article goes, a deleted one
 * comes back, a moved one goes back, a changed one gets its text from before. */
export function articlesLeftOut(list, out, pictures = []) {
  const files = {};
  const shows = (text, picture, dir) => {
    if (!text) return false;
    const rel = picture.startsWith(dir) ? picture.slice(dir.length) : "";
    const name = picture.split("/").pop();
    return (rel && text.includes(rel)) || text.includes(`[[${name}`);
  };
  for (const x of list) {
    if (!out.has(x.path)) continue;
    if (x.was) { files[x.was] = x.before; files[x.path] = null; } else files[x.path] = x.before;
    for (const p of pictures) {
      const dir = dirOfPath(x.path);
      if (!shows(x.after, p, dir) || shows(x.before, p, dir)) continue;
      if (list.some((y) => !out.has(y.path) && shows(y.after, p, dirOfPath(y.path)))) continue; // an accepted one shows it
      files[p] = null;
    }
  }
  return files;
}

/** The lines of the review's text about the articles: how many were accepted, and those left out, with why. */
export function articlesReviewLines(list, out, reasons = {}, { committed = false } = {}) {
  if (!list.length) return [];
  const left = list.filter((x) => out.has(x.path));
  const n = (k) => `${k} ${k === 1 ? "article" : "articles"}`;
  const lines = [`Articles: ${n(list.length - left.length)} accepted${left.length ? `, ${n(left.length)} left out` : ""}.`];
  if (left.length) {
    lines.push("", committed ? "Articles left out (taken out of this proposal):" : "Please leave out these articles' changes:", "");
    for (const x of left) lines.push(`- **${titleOf(x)}** (\`${x.path}\`)${reasons[x.path] ? `: ${reasons[x.path].trim()}` : ""}`);
  }
  return lines;
}
