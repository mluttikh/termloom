// The live parts of an article: what it shows from the vocabulary or the data instead of a copy, so that it is right
// again when that changes. Four fixed parts, no query language (docs/guides/stewards/articles.md, "Live parts"):
//
//   ![[euro-pallet]]                on a line of its own: the definition of a term, class or property
//   ![[data:mart/shipment]]         on a line of its own: the columns of a table
//   ```termloom                     a block, with one part per line; its [[ ]] follow a rename as links do
//   list: [[pallet]]                the narrower terms (or classes), or the members of a group, with their definitions
//   connections: [[pallet]]         the Connections picture
//   ```
//
// A block may also say definition: and columns:. Pure, without the DOM; articles.js puts the parts in the page
// (liveHtml), in the text for AI assistants (liveMarkdown) and in the checks (livePart's problem).
import { curieOf, nameOf, NO_MATCH, resolveLink, splitLink } from "./articleindex.js";
import { groupIndex, membersInOrder } from "./groups.js";
import { BAND, lensMermaid, lensModel } from "./lens.js";
import { lensFigure } from "./lenspage.js";
import { statusBadge } from "./page.js";
import { NS } from "./turtle.js";

const PARTS = ["definition", "list", "columns", "connections"];
const RETIRED = new Set(["deprecated", "withdrawn"]);
const FILE = /\.[A-Za-z0-9]{2,5}$/; // ![[euro-pallet.png]] is a picture, also when it isn't there

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
const oneLine = (s) => String(s || "").replace(/\s+/g, " ").trim();

// The words around the parts, in the article's language; a language that isn't here gets the English ones.
const WORDS = {
  en: { name: "Name", definition: "Definition", column: "Column", type: "Type", holds: "What it holds", none: "No definition yet", vocabulary: "From the vocabulary", data: "From the data" },
  nl: { name: "Naam", definition: "Definitie", column: "Kolom", type: "Type", holds: "Wat erin staat", none: "Nog geen definitie", vocabulary: "Uit het vocabulaire", data: "Uit de data" },
  de: { name: "Name", definition: "Definition", column: "Spalte", type: "Typ", holds: "Was darin steht", none: "Noch keine Definition", vocabulary: "Aus dem Vokabular", data: "Aus den Daten" },
  fr: { name: "Nom", definition: "Définition", column: "Colonne", type: "Type", holds: "Ce qu'elle contient", none: "Pas encore de définition", vocabulary: "Extrait du vocabulaire", data: "Extrait des données" },
  es: { name: "Nombre", definition: "Definición", column: "Columna", type: "Tipo", holds: "Qué contiene", none: "Aún sin definición", vocabulary: "Del vocabulario", data: "De los datos" },
};
const wordsOf = (lang) => WORDS[String(lang || "").toLowerCase().split("-")[0]] || WORDS.en;

/** The parts that a ```termloom block asks for: [{part, target}], or {problem} for a line that isn't one. */
export function partsOf(content) {
  const lines = String(content).split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [{ part: "", target: "", problem: "A termloom block is empty: write what it shows, such as list: [[pallet]]." }];
  return lines.map((line) => {
    const m = /^(\w+)\s*:\s*(.+)$/.exec(line), part = m ? m[1].toLowerCase() : "";
    if (!PARTS.includes(part)) return { part: "", target: "", problem: `A termloom block has the line "${line.slice(0, 60)}". Each line says what to show, such as list: [[pallet]]; it can be ${PARTS.join(", ")}.` };
    return { part, target: splitLink(m[2].trim().replace(/^!?\[\[|\]\]$/g, "")).target };
  });
}

/** What ![[target]] on a line of its own shows: {part, target}, or null for a picture or another article. */
export function embedded(V, O, index, target) {
  const r = resolveLink(V, O, index, target);
  if (r.kind === "article" || r.kind === "heading") return null;
  if (/^data:/i.test(target)) return { part: "columns", target };
  return r.problem && FILE.test(target) ? null : { part: "definition", target };
}

/** The group that `text` names, by id, prefix:id, IRI or name: its IRI, or "". */
function groupNamed(V, text) {
  const low = text.toLowerCase(), all = [...V.groups.values()];
  const by = (f) => { const hits = all.filter(f); return hits.length === 1 ? hits[0].iri : ""; };
  return by((x) => x.iri === text || x.id === text || curieOf(V, x.iri) === text) || by((x) => Object.values(x.labels).some((l) => l.toLowerCase() === low));
}

const statusOf = (V, O, k) => (V.terms.get(k) || O.items.get(k) || {}).status || "";
const inUse = (V, O, k) => !RETIRED.has(statusOf(V, O, k)) && !(V.terms.has(k) && V.isTombstone(V.terms.get(k)));

/** What is listed under `key`: the narrower terms or classes by name, or a group's members in its order. */
function listed(V, O, key) {
  if (V.groups.has(key)) return membersInOrder(groupIndex(O.g).groups.get(key), (ks) => O.sorted(ks)).filter((k) => inUse(V, O, k));
  return [...(V.terms.has(key) ? V.childrenOf(key) : O.subclassesOf(key))].filter((k) => inUse(V, O, k));
}

/** A part with what it shows looked up: {part, target, key (an entity's or group's) | table (a table of index.tables)}, or with
 * `problem`, the sentence for the checks; `missing` when its name names nothing.
 * @returns {{part: string, target: string, key?: string, table?: any, source?: string, problem?: string, missing?: boolean}} */
export function livePart(V, O, index, { part, target, problem = "" }) {
  const out = { part, target };
  if (problem) return { ...out, problem };
  if (part === "columns") {
    const r = resolveLink(V, O, index, /^data:/i.test(target) ? target : `data:${target}`);
    if (r.problem) return { ...out, problem: `It shows the columns of ${target}, which ${r.problem}.` };
    const source = index.tables.find((s) => s.source === r.source);
    return { ...out, table: source.tables.find((t) => t.name === r.table), source: source.title || source.source };
  }
  const r = resolveLink(V, O, index, target);
  const key = r.key || (part === "definition" ? "" : groupNamed(V, target));
  const what = { definition: "the definition of", list: "the list under", connections: "the connections of" }[part];
  if (!key) return { ...out, missing: r.problem === NO_MATCH, problem: `It shows ${what} ${target}, which ${r.problem || "is no term, class or property"}.` };
  const name = nameOf(V, O, key);
  if (r.kind === "module") return { ...out, problem: `It shows ${what} ${target}, which is a module: name a term, class or property.` };
  if (part === "list") {
    if (!V.groups.has(key) && !V.terms.has(key) && (O.items.get(key) || {}).kind !== "class") return { ...out, key, problem: `It shows the list under ${name}, but only a term, a class or a group has one.` };
    if (!listed(V, O, key).length) return { ...out, key, problem: `It shows the list under ${name}, which has ${V.groups.has(key) ? "no members" : V.terms.has(key) ? "no narrower terms" : "no narrower classes"}.` };
  }
  return { ...out, key };
}

/** A text of an entity in `lang`, else in the project's first language, else any. */
function textIn(V, O, key, props, lang) {
  for (const p of props) {
    const all = O.g.objects({ t: "iri", v: key }, p).filter((o) => o.t === "lit" && o.v.trim());
    const found = all.find((o) => o.lang === lang) || all.find((o) => o.lang === V.s.defaultLanguage) || all[0];
    if (found) return oneLine(found.v);
  }
  return ((O.external && O.external.get(key)) || {}).definition || "";
}
const definitionIn = (V, O, key, lang) => textIn(V, O, key, [`${NS.skos}definition`, `${NS.rdfs}comment`], lang);
const nameIn = (V, O, key, lang) => ((V.terms.get(key) || O.items.get(key) || V.groups.get(key) || { labels: {} }).labels || {})[lang] || nameOf(V, O, key);

/** What a column holds, in words: its own description, else the definition of what it is bound to. */
const holds = (V, O, c, lang) => oneLine(c.text) || (c.is ? definitionIn(V, O, c.is, lang) : "");

/** The part (from livePart) as HTML. ctx: {lang, link(key, name): a link to it, dataHref(href), href(key), id: for its parts,
 * shows: a Set that gets the entities it shows}. */
export function liveHtml(V, O, live, ctx) {
  const w = wordsOf(ctx.lang), { part, key } = live;
  if (live.problem) return `<p class="live-missing">${esc(live.target ? `[Can't be shown: ${live.target}]` : "[Can't be shown]")}</p>\n`;
  const link = (k) => ctx.link(k, nameIn(V, O, k, ctx.lang));
  const figure = (inner, from) => `<figure class="live live-${part}">${inner}<figcaption>${esc(from)}</figcaption></figure>\n`;
  const table = (heads, rows) => `<table><thead><tr>${heads.map((x) => `<th scope="col">${esc(x)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((x) => `<td>${x}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  if (part === "columns") {
    const t = live.table, at = (href, text) => (ctx.dataHref && href ? `<a class="data-link" href="${esc(ctx.dataHref(href))}">${esc(text)}</a>` : esc(text));
    return figure(table([w.column, w.type, w.holds], t.columns.map((c) => [at(c.href, c.name), esc(c.type || ""), esc(holds(V, O, c, ctx.lang) || c.title || "")])),
      `${w.data}: ${live.source}`).replace("<figcaption>", `<figcaption>${at(t.href, t.title || t.name)} · `);
  }
  ctx.shows.add(key);
  if (part === "definition") {
    const status = statusOf(V, O, key), text = definitionIn(V, O, key, ctx.lang);
    return figure(`<p class="live-name">${link(key)}${status && status !== "approved" ? ` ${statusBadge(status)}` : ""}</p><p>${text ? esc(text) : `<em>${esc(w.none)}</em>`}</p>`, w.vocabulary);
  }
  if (part === "list") {
    const all = listed(V, O, key);
    for (const k of all) ctx.shows.add(k);
    return figure(table([w.name, w.definition], all.map((k) => [link(k), esc(definitionIn(V, O, k, ctx.lang))])), w.vocabulary);
  }
  const picture = lensFigure(V, O, key, { href: ctx.href, id: ctx.id, lang: ctx.lang, context: true, band: BAND, seen: ctx.shows });
  return picture ? `<div class="live live-connections">${picture}</div>\n` : `<p>${link(key)}</p>\n`;
}

/** The part as Markdown, for AI assistants and the page's .md: links as [[prefix:id|Name]], the picture as Mermaid. */
export function liveMarkdown(V, O, live, lang) {
  if (live.problem) return "";
  const { part, key } = live;
  const link = (k) => { const n = nameIn(V, O, k, lang); return /[[\]|]/.test(n) ? n : `[[${curieOf(V, k)}|${n}]]`; };
  const line = (k) => { const d = definitionIn(V, O, k, lang); return `${link(k)}${d ? `: ${d}` : ""}`; };
  if (part === "definition") return `> ${line(key)}`;
  if (part === "list") return listed(V, O, key).map((k) => `- ${line(k)}`).join("\n");
  if (part === "columns") return `The table \`${live.table.name}\` in ${oneLine(live.source)}:\n\n${live.table.columns.map((c) => {
    const text = holds(V, O, c, lang) || c.title || "";
    return `- \`${c.name}\`${c.type ? ` (${c.type})` : ""}${text ? `: ${text}` : ""}`;
  }).join("\n")}`;
  const model = lensModel(V, O, key, { lang, context: true, band: BAND });
  return model && model.nodes.length > 1 ? `\`\`\`mermaid\n${lensMermaid(model)}\`\`\`` : link(key);
}

/** An article's Markdown with its live parts filled in (liveMarkdown). */
export function fillLive(V, O, index, text, lang) {
  if (!/```+\s*termloom|~~~+\s*termloom|!\[\[/i.test(text)) return text;
  const lines = text.split("\n"), out = [];
  const fill = (p) => liveMarkdown(V, O, livePart(V, O, index, p), lang);
  for (let i = 0; i < lines.length; i++) {
    const f = /^ {0,3}(```+|~~~+)\s*(\S*)/.exec(lines[i]);
    if (f) {
      let end = i + 1;
      while (end < lines.length && !(lines[end].trim().startsWith(f[1]) && !lines[end].trim().replace(/[`~]/g, ""))) end++;
      if (f[2].toLowerCase() === "termloom") out.push(partsOf(lines.slice(i + 1, end).join("\n")).map(fill).filter(Boolean).join("\n\n"));
      else out.push(...lines.slice(i, end + 1));
      i = end;
      continue;
    }
    const m = /^ {0,3}!\[\[([^[\]\n]+)\]\]\s*$/.exec(lines[i]);
    const alone = m && !(lines[i - 1] || "").trim() && !(lines[i + 1] || "").trim();
    const p = alone ? embedded(V, O, index, splitLink(m[1]).target) : null;
    out.push(p ? fill(p) || lines[i] : lines[i]);
  }
  return out.join("\n");
}
