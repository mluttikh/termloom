// The live parts of articles (live.js): what they show, that it follows the vocabulary, their checks, the text for AI
// assistants, and that nothing in them can become HTML.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { articleText, checkArticles, indexArticles, renderArticle } from "../../src/termloom/editor/articles.js";
import { fillLive, partsOf } from "../../src/termloom/editor/live.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

const T = SETTINGS.baseIri;
const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix t: <${T}> . @prefix adms: <http://www.w3.org/ns/adms#> .\n`;
const term = (id, label, rest = "") => HEAD + `t:${id} a skos:Concept ; skos:inScheme t:m ; skos:prefLabel "${label}"@en ${rest}.\n`;
const SET = { ...SETTINGS, statuses: { ...SETTINGS.statuses, deprecated: "http://purl.org/adms/status/Deprecated" } };
const FILES = {
  "vocab/m/_scheme.ttl": HEAD + 't:m a skos:ConceptScheme ; skos:prefLabel "M"@en .\n',
  "vocab/m/pallet.ttl": term("pallet", "Pallet", '; skos:prefLabel "Laadbord"@nl ; skos:definition "A flat structure for goods."@en, "Een plat vlak voor goederen."@nl '),
  "vocab/m/euro-pallet.ttl": term("euro-pallet", "Euro pallet", '; skos:broader t:pallet ; skos:definition "A pallet of 800 by 1200 mm <b>& more</b>."@en '),
  "vocab/m/block-pallet.ttl": term("block-pallet", "Block pallet", "; skos:broader t:pallet "),
  "vocab/m/old-pallet.ttl": term("old-pallet", "Old pallet", "; skos:broader t:pallet ; adms:status <http://purl.org/adms/status/Deprecated> "),
  "vocab/m/_groups/g.ttl": HEAD + 't:handling a skos:OrderedCollection ; skos:prefLabel "Handling"@en ; skos:memberList ( t:pallet t:block-pallet ) .\n',
};
const TABLES = [{ source: "mart", title: "Logistics mart", tables: [{ name: "fct_load", title: "Load", href: "data/mart/fct_load.html", card: "", columns: [
  { name: "weight", title: "", type: "number", text: "Weight in kg.", is: "", href: "data/mart/fct_load.html#weight" },
  { name: "pallet_key", title: "", type: "integer", text: "", is: `${T}pallet`, href: "" }] }] }];
const CTX = { href: (k) => `../c/${k.slice(T.length)}.html`, articleHref: (id) => `../a/${id}.html`, assetHref: (p) => `../files/${p}`, dataHref: (h) => `../${h}` };

function one(body, { files = FILES, tables = TABLES, former = {}, lang = "" } = {}) {
  const V = new Vocabulary({ ...SET, languages: ["en", "nl"], languageNames: { en: "English", nl: "Dutch" } }, files), O = new Ontology(V);
  O.setExternal({});
  const text = `${lang ? `---\nlang: ${lang}\n---\n` : ""}# Note\n\n${body}\n`;
  const index = indexArticles(V, O, { "articles/m/note.md": { text }, "articles/m/other.md": { text: "# Other note\n\nText.\n" } }, { folder: "articles", tables, former });
  const a = index.articles.find((x) => x.id === "m/note");
  return { V, O, index, a, text, r: renderArticle(V, O, index, "m/note", text, CTX), said: checkArticles(V, O, index).filter((i) => i.rule === "article-live") };
}

test("a term on a line of its own is its definition, in a sentence a link", () => {
  const { a, r, said } = one("![[euro-pallet]]\n\nIn a line ![[pallet]] stays a link.");
  assert.match(r.html, /<figure class="live live-definition"><p class="live-name"><a [^>]*href="\.\.\/c\/euro-pallet\.html"[^>]*>Euro pallet<\/a>/);
  assert.equal(r.html.match(/<figure/g).length, 1);
  assert.ok(r.html.includes("800 by 1200 mm &lt;b&gt;&amp; more&lt;/b&gt;.") && !r.html.includes("<b>&"), "a definition is text, never HTML");
  assert.ok(a.links.includes(`${T}euro-pallet`));
  assert.deepEqual(r.shows, [`${T}euro-pallet`]);
  assert.deepEqual(said, []);
});

test("a list: the narrower terms with their definitions, without the retired ones; a group in its order", () => {
  const kids = one("```termloom\nlist: [[pallet]]\n```");
  const names = (html) => [...html.matchAll(/<tr><td><a [^>]*>([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(names(kids.r.html), ["Block pallet", "Euro pallet"]);
  assert.deepEqual(kids.a.links, [`${T}pallet`], "what is under it isn't linked: a new one doesn't change the article");
  assert.ok(kids.r.shows.includes(`${T}euro-pallet`), "but the page is made again when it changes");
  const more = one("```termloom\nlist: [[pallet]]\n```", { files: { ...FILES, "vocab/m/wing.ttl": term("wing", "Wing pallet", "; skos:broader t:pallet ") } });
  assert.deepEqual(names(more.r.html), ["Block pallet", "Euro pallet", "Wing pallet"]);
  for (const name of ["handling", "Handling", "t:handling"]) assert.deepEqual(names(one(`\`\`\`termloom\nlist: ${name}\n\`\`\``).r.html), ["Pallet", "Block pallet"], name);
});

test("the columns of a table, and the Connections picture", () => {
  const { r } = one("![[data:load]]\n\n```termloom\nconnections: [[pallet]]\n```");
  assert.match(r.html, /<td><a class="data-link" href="\.\.\/data\/mart\/fct_load\.html#weight">weight<\/a><\/td><td>number<\/td><td>Weight in kg\.<\/td>/);
  assert.match(r.html, /<td>pallet_key<\/td><td>integer<\/td><td>A flat structure for goods\.<\/td>/, "without a text of its own: what it is");
  assert.match(r.html, /<div class="live live-connections"><figure class="graph-wrap lens-wrap">/);
});

test("a second data source never changes what an article shows: its name says which, or the checks ask", () => {
  const lake = [...TABLES, { source: "lake", title: "Lake", tables: [{ name: "load", title: "", href: "", card: "", columns: [{ name: "b", title: "", type: "text", text: "", is: "", href: "" }] }] }];
  assert.match(one("![[data:load]]").r.html, /From the data: Logistics mart<\/figcaption>/);
  const unclear = one("![[data:load]]", { tables: lake });
  assert.match(unclear.said[0].message, /names 2 tables: write \[\[data:mart\/fct_load\]\] or \[\[data:lake\/load\]\]/);
  assert.match(one("![[data:mart/load]]", { tables: lake }).r.html, /weight.*From the data: Logistics mart/s);
  assert.match(one("![[data:lake/load]]", { tables: lake }).r.html, /From the data: Lake/);
  assert.match(one("![[data:fct_load]]", { tables: lake }).r.html, /Logistics mart/, "short, and clear");
  assert.match(one("![[data:old/load]]", { tables: lake }).said[0].message, /a data source that the project doesn't have \(it has mart, lake\)/);
});

test("in the article's language where there is one", () => {
  const { r } = one("![[pallet]]\n\n```termloom\nlist: pallet\n```", { lang: "nl" });
  assert.ok(r.html.includes(">Laadbord</a>") && r.html.includes("Een plat vlak voor goederen.") && r.html.includes("Uit het vocabulaire"));
  assert.ok(r.html.includes("<th scope=\"col\">Naam</th>") && r.html.includes(">Euro pallet</a>"), "no Dutch name: the English one");
});

test("the checks: what can't be shown, and a name from before", () => {
  const block = (line) => one(`\`\`\`termloom\n${line}\n\`\`\``).said.map((i) => i.message.replace(/^Article "Note": /, ""));
  assert.match(block("list: [[euro-pallet]]")[0], /the list under Euro pallet, which has no narrower terms/);
  assert.match(block("list: [[nothing-here]]")[0], /the list under nothing-here, which matches no term/);
  assert.match(block("narrower: [[pallet]]")[0], /has the line "narrower: \[\[pallet\]\]"\. Each line says what to show/);
  assert.match(block("")[0], /is empty/);
  assert.match(block("columns: data:nothing")[0], /names no table/);
  assert.match(block("definition: [[m]]")[0], /is a module/);
  const old = one("![[wooden pallet]]", { former: { "wooden pallet": { key: `${T}pallet`, until: "20 Dec 2026" } } });
  assert.match(old.said[0].message, /Pallet was called that until 20 Dec 2026\. Did you mean \[\[pallet\]\]\?/);
  assert.deepEqual(old.said[0].fix, { from: "wooden pallet", to: "pallet" });
  assert.match(old.r.html, /<p class="live-missing">/);
});

test("a picture and another article stay what they were", () => {
  const { r, said } = one("![[gone.png]]\n\n![[Other note]]");
  assert.ok(!r.html.includes("live"));
  assert.match(r.html, /href="\.\.\/a\/m\/other\.html"/);
  assert.deepEqual(said, []);
});

test("nothing written in a part becomes HTML", () => {
  for (const evil of ["<img src=x onerror=alert(1)>", '"><script>alert(1)</script>', "list: <img src=x onerror=alert(1)>", "columns: <svg onload=alert(1)>"]) {
    const { r } = one(`\`\`\`termloom\n${evil}\n\`\`\``);
    assert.ok(!/<(img|script|svg)/i.test(r.html), evil);
  }
  assert.ok(!/<(img|script)/i.test(one("![[<img src=x onerror=alert(1)>]]").r.html));
});

test("filled in for AI assistants and the page's Markdown; other code blocks stay", () => {
  const body = "![[pallet]]\n\n```termloom\nlist: [[pallet]]\nconnections: [[pallet]]\n```\n\n```md\n![[pallet]]\n\n```\n\n![[data:load]]";
  const { V, O, index, a, text } = one(body);
  const out = fillLive(V, O, index, text, "en");
  assert.ok(out.includes("> [[t:pallet|Pallet]]: A flat structure for goods."));
  assert.ok(out.includes("- [[t:block-pallet|Block pallet]]\n- [[t:euro-pallet|Euro pallet]]: A pallet of 800"));
  assert.ok(out.includes("```mermaid\nflowchart BT") && out.includes("```md\n![[pallet]]\n\n```"));
  assert.ok(out.includes("- `weight` (number): Weight in kg."));
  const ai = articleText(V, O, index, a.id, text).text;
  assert.ok(ai.includes("A flat structure for goods.") && !ai.includes("```termloom"));
  assert.equal(fillLive(V, O, index, "Plain text.", "en"), "Plain text.");
  assert.deepEqual(partsOf("list: ![[a|b]]\n\nColumns : data:x.y"), [{ part: "list", target: "a" }, { part: "columns", target: "data:x.y" }]);
});
