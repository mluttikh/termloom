// Writing articles in the editor (articleedit.js, and articles.js's and articleindex.js's functions for the editor): the toolbar, [[
// completion, picture names, the text saved from the form, the review room's diff, and the index kept up to date.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { articlesFor, indexFrom, moduleOfArticle, pageOf, readFrontMatter } from "../../src/termloom/editor/articleindex.js";
import { draftArticle, indexArticles, updateArticle } from "../../src/termloom/editor/articles.js";
import { applyTool, linkQuery, linkChoices, completeLink, pictureExtension, pictureTarget, composeArticle, fieldsOf,
  articlePathFor, newArticleText, pictureMarkdown, showsPicture, textDiff } from "../../src/termloom/editor/articleedit.js";
import { articleFile } from "../../src/termloom/editor/backends.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

const T = SETTINGS.baseIri;
const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix t: <${T}> .\n`;
const term = (id, label) => HEAD + `t:${id} a skos:Concept ; skos:inScheme t:m ; skos:prefLabel "${label}"@en ; skos:definition "A ${label}."@en .\n`;
const SET = { ...SETTINGS, modules: [{ id: "m", title: "M", path: "vocab/m" }] };
const FILES = {
  "vocab/m/_scheme.ttl": HEAD + 't:m a skos:ConceptScheme ; skos:prefLabel "M"@en .\n',
  "vocab/m/pallet.ttl": term("pallet", "Pallet"),
  "vocab/m/euro-pallet.ttl": term("euro-pallet", "Euro pallet"),
};
const project = () => { const V = new Vocabulary(SET, FILES); const O = new Ontology(V); O.setExternal({}); return { V, O }; };
const tool = (text, start, end, name) => applyTool(text, start, end, name);

test("the toolbar wraps the selection, or puts what to type next selected", () => {
  assert.deepEqual(tool("a word b", 2, 6, "bold"), { text: "a **word** b", start: 4, end: 8 });
  assert.deepEqual(tool("a **word** b", 4, 8, "bold"), { text: "a word b", start: 2, end: 6 }, "pressed again: taken away");
  const empty = tool("ab", 1, 1, "italic");
  assert.equal(empty.text, "a*text*b");
  assert.equal(empty.text.slice(empty.start, empty.end), "text");
  const link = tool("see this", 4, 8, "link");
  assert.equal(link.text, "see [this](https://)");
  assert.equal(link.text.slice(link.start, link.end), "https://");
  assert.equal(tool("Title\n", 0, 0, "heading").text, "## Title\n");
  assert.equal(tool("## Title\n", 0, 0, "heading").text, "### Title\n");
  assert.equal(tool("one\ntwo", 0, 7, "list").text, "- one\n- two");
  assert.equal(tool("- one\n- two", 0, 11, "list").text, "one\ntwo");
  assert.equal(tool("one\ntwo", 0, 7, "numbered").text, "1. one\n2. two");
  const d = tool("Text.", 5, 5, "diagram");
  assert.match(d.text, /^Text\.\n\n```mermaid\nflowchart LR\n {2}A\[Start\] --> B\[End\]\n```\n$/);
  assert.equal(d.text.slice(d.start, d.end), "A[Start] --> B[End]");
  assert.match(tool("", 0, 0, "callout").text, /^> \[!note\]\n> What to remember\.\n$/);
  assert.equal(tool("x", 1, 1, "term").text, "x[[");
});

test("[[ completion: the link being typed, terms first, and the link written as [[id|Name]]", () => {
  const { V, O } = project();
  const text = "A [[eur";
  const q = linkQuery(text, text.length);
  assert.deepEqual(q, { from: 2, query: "eur" });
  assert.equal(linkQuery("A [[done]] and", 14), null);
  assert.equal(linkQuery("![[pic", 6), null, "a picture is no link");
  assert.equal(linkQuery("[[a|b", 5), null);
  const index = indexArticles(V, O, { "articles/m/euro.md": { text: "# Euro pallets in practice\n" } }, { folder: "articles" });
  const choices = linkChoices(V, O, index, "euro", 8);
  assert.deepEqual(choices.map((c) => [c.target, c.kind]), [["euro-pallet", "term"], ["m/euro", "article"]]);
  const done = completeLink(text + "]] rest", q.from, text.length, choices[0]);
  assert.deepEqual(done, { text: "A [[euro-pallet|Euro pallet]] rest", caret: 29 });
  assert.equal(completeLink("[[pal", 0, 5, { target: "pallet", name: "Pallet" }).text, "[[pallet|Pallet]]", "the name as the list shows it");
  assert.equal(completeLink("| a | [[pal", 6, 11, { target: "pallet", name: "Pallet" }).text, "| a | [[pallet\\|Pallet]]", "in a table: the cell doesn't end in the link");
  const top = indexArticles(V, O, { "articles/loose.md": { text: "# Loose\n" } }, { folder: "articles" });
  assert.equal(linkChoices(V, O, top, "loose")[0].target, "loose.md", "an article without a folder: never taken for a term");
});

test("a picture goes next to the article as assets/<article>-<n>, and only pictures are taken", () => {
  assert.deepEqual(pictureTarget("articles/m/Euro pallet.md", ".png", new Set(["articles/m/assets/euro-pallet-1.png"])),
    { path: "articles/m/assets/euro-pallet-2.png", ref: "assets/euro-pallet-2.png" });
  assert.equal(pictureExtension("Photo.JPEG"), ".jpeg");
  assert.equal(pictureExtension("clipboard", "image/png"), ".png");
  assert.equal(pictureExtension("notes.pdf", "application/pdf"), "");
  assert.equal(articleFile({ articles: { path: "articles" } }, "articles/m/assets/a.png"), true);
  assert.equal(articleFile({ articles: { path: "articles" } }, "articles/_terms/a.md"), false);
  assert.equal(articleFile({ articles: { path: "articles" } }, "articles/m/a.txt"), false);
  assert.equal(articleFile({ articles: null }, "articles/m/a.md"), false);
});

test("the text saved from the form: known keys in order, others kept, \\n and a final newline", () => {
  const text = "---\ntags: [a, b]\nabout: pallet\ncssclasses:\n  - wide\n---\r\n# Pallets\r\nText";
  const { fm, body, fields } = fieldsOf(text);
  assert.deepEqual(fields.about, ["pallet"]);
  const out = composeArticle(fm, { ...fields, about: ["pallet", "euro-pallet"], checked: "2026-12-15" }, body);
  assert.equal(out, "---\nabout:\n  - pallet\n  - euro-pallet\nchecked: 2026-12-15\ntags: [a, b]\ncssclasses:\n  - wide\n---\n# Pallets\nText\n");
  assert.equal(composeArticle(readFrontMatter("Just text"), { title: "", about: [] }, "Just text"), "Just text\n", "nothing to write: no front matter");
  assert.equal(newArticleText({ title: "Pallet", about: ["pallet"] }), "---\nabout:\n  - pallet\n---\n# Pallet\n\n");
  assert.equal(articlePathFor("articles", "m", "Pallet sizes", new Set(["articles/m/pallet-sizes.md"])), "articles/m/pallet-sizes-2.md");
  assert.equal(articlePathFor("articles", "", "Über", new Set()), "articles/uber.md");
});

test("the index kept up to date after a save, and a draft checked without changing it", () => {
  const { V, O } = project();
  const index = indexArticles(V, O, { "articles/m/a.md": { text: "---\nabout: pallet\n---\n# A\n" } }, { folder: "articles" });
  assert.equal(articlesFor(index, T + "pallet").main, "m/a");
  const draft = draftArticle(V, O, index, "articles/m/b.md", "---\nabout: pallet\n---\n# B\n\nSee [[nothing-here]] and ![x](pic.png)\n");
  assert.deepEqual(draft.issues.map((i) => i.rule).sort(), ["article-link", "article-picture", "article-same-subject"]);
  assert.equal(index.articles.length, 1, "the draft didn't change the index");
  assert.equal(draftArticle(V, O, index, "articles/m/b.md", "![x](pic.png)\n", { "articles/m/pic.png": { size: 10 } }).issues.length, 0, "a picture added but not saved");
  updateArticle(V, O, index, "articles/m/b.md", "---\nabout: euro-pallet\n---\n# B\n\nOn a [[pallet]].\n");
  assert.deepEqual(index.articles.map((a) => a.id), ["m/a", "m/b"]);
  assert.deepEqual(articlesFor(index, T + "pallet").mentions, ["m/b"]);
  updateArticle(V, O, index, "articles/m/a.md", null);
  assert.deepEqual(index.articles.map((a) => a.id), ["m/b"]);
  const site = indexFrom([{ id: "m/b", path: "articles/m/b.md", title: "B", about: [T + "euro-pallet"], main: T + "euro-pallet", aliases: [], links: [], mentions: [], articleLinks: [], assets: [] }], { folder: "articles" });
  assert.deepEqual(site.articles[0].problems, []);
  assert.equal(moduleOfArticle(V, O, site.articles[0]), "m");
  assert.equal(moduleOfArticle(V, O, { id: "m/topic", main: "" }), "m", "no main subject: the first folder, when it is a module");
  assert.equal(moduleOfArticle(V, O, { id: "other/topic", main: "" }), "");
});

test("addresses on the website as articles.py page_of makes them", () => {
  assert.equal(pageOf("articles/Fleet/Über trucks.md", "articles"), "a/fleet/uber-trucks.html");
  assert.equal(pageOf("articles/Fleet/My truck.png", "articles"), "a/fleet/My truck.png");
  assert.equal(pageOf("articles/top.png", "articles"), "a/top.png");
});

test("the review room's diff: by line, and by word inside a changed line", () => {
  const before = "# Pallets\n\nA pallet is 1200 mm long.\nSame line.\n";
  const after = "# Pallets\n\nA pallet is 1000 mm long.\nSame line.\nNew line.\n";
  const d = textDiff(before, after);
  assert.deepEqual(d.filter((x) => x.op !== "=").map((x) => [x.op, x.text]), [["-", "1200"], ["+", "1000"], ["+", "New line.\n"]]);
  assert.equal(d.filter((x) => x.op !== "+").map((x) => x.text).join(""), before);
  assert.equal(d.filter((x) => x.op !== "-").map((x) => x.text).join(""), after);
  assert.deepEqual(textDiff(null, "New\n"), [{ op: "+", text: "New\n" }]);
  assert.deepEqual(textDiff("Gone\n", null), [{ op: "-", text: "Gone\n" }]);
  const long = Array.from({ length: 3000 }, (_, i) => `line ${i}`).join("\n");
  const changed = textDiff(long, long.replace("line 1500", "line fifteen hundred"));
  assert.equal(changed.filter((x) => x.op === "-").map((x) => x.text).join(""), "1500");
});

test("an article's change left out of a proposal, and what the review says", async () => {
  const { articlesLeftOut, articlesReviewLines } = await import("../../src/termloom/editor/articleedit.js");
  const list = [
    { path: "articles/m/new.md", was: "", status: "added", before: null, after: "# New\n\n![A pallet](assets/new-1.png)\n" },
    { path: "articles/m/old.md", was: "", status: "removed", before: "# Old\n", after: null },
    { path: "articles/m/b.md", was: "articles/m/a.md", status: "renamed", before: "# A\n", after: "# A\n\nMore.\n" },
    { path: "articles/m/kept.md", was: "", status: "modified", before: "# Kept\n", after: "---\ntitle: Kept one\n---\n# Kept\n\n![[shared.png]]\n" },
  ];
  const pictures = ["articles/m/assets/new-1.png", "articles/m/shared.png"];
  const out = new Set(["articles/m/new.md", "articles/m/old.md", "articles/m/b.md"]);
  assert.deepEqual(articlesLeftOut(list, out, pictures), {
    "articles/m/new.md": null, "articles/m/assets/new-1.png": null, // its picture goes with it
    "articles/m/old.md": "# Old\n",
    "articles/m/a.md": "# A\n", "articles/m/b.md": null,
  });
  // A picture an accepted article shows stays; one only a left-out one shows goes.
  assert.deepEqual(articlesLeftOut(list, new Set(["articles/m/kept.md"]), pictures),
    { "articles/m/kept.md": "# Kept\n", "articles/m/shared.png": null });
  assert.deepEqual(articlesReviewLines(list, new Set(["articles/m/kept.md"]), { "articles/m/kept.md": "Wait for the decision." }, { committed: true }), [
    "Articles: 3 articles accepted, 1 article left out.", "",
    "Articles left out (taken out of this proposal):", "",
    "- **Kept one** (`articles/m/kept.md`): Wait for the decision.",
  ]);
  assert.deepEqual(articlesReviewLines([], new Set()), []);
});

test("relinkText: each link to the old name, whatever its case or text, also when it is shown; not pictures or other links", async () => {
  const { relinkText } = await import("../../src/termloom/editor/articleedit.js");
  assert.equal(relinkText("A [[wooden pallet]][[Wooden Pallet|those]], [[wooden pallets]], ![[wooden pallet]], ![[wooden pallet.png]] and [[ wooden pallet ]].", "wooden pallet", "pallet"),
    "A [[pallet]][[pallet|those]], [[wooden pallets]], ![[pallet]], ![[wooden pallet.png]] and [[pallet]].");
});

test("a live part: what the dialog offers, and what it puts in the text", async () => {
  const { insertBlock, liveChoices, liveText } = await import("../../src/termloom/editor/articleedit.js");
  const V = new Vocabulary(SET, { ...FILES,
    "vocab/m/euro-pallet.ttl": term("euro-pallet", "Euro pallet").replace("skos:inScheme", "skos:broader t:pallet ; skos:inScheme"),
    "vocab/m/_groups/pallets.ttl": `${HEAD}t:pallet-kinds a skos:Collection ; skos:prefLabel "Pallet kinds"@en ; skos:member t:pallet .\n` });
  const O = new Ontology(V); O.setExternal({});
  const index = indexFrom([], { tables: [{ source: "mart", tables: [{ name: "fct_pallet", title: "Pallet move", columns: [] }] }] });
  const names = (part, q) => liveChoices(V, O, index, part, q).map((c) => c.name);
  assert.deepEqual(names("definition", "pallet"), ["Pallet", "Euro pallet"]);
  assert.deepEqual(names("list", "pallet"), ["Pallet", "Pallet kinds"], "only what has something under it");
  assert.deepEqual(names("columns", ""), ["Pallet move"]);
  assert.equal(liveText("definition", "pallet"), "![[pallet]]");
  assert.equal(liveText("columns", "data:fct_pallet"), "![[data:fct_pallet]]");
  const r = insertBlock("One.\nTwo.", 4, 4, liveText("list", "pallet"));
  assert.equal(r.text, "One.\n\n```termloom\nlist: [[pallet]]\n```\n\nTwo.");
});

test("[[ offers the data's tables: a few with the terms, all of them after data:", () => {
  const { V, O } = project();
  const table = (name, title) => ({ name, title, href: "", card: "", columns: [] });
  const index = indexFrom([], { tables: [{ source: "mart", tables: [table("mart.fct_pallet", "Pallet move"), table("dim_date", "")] }, { source: "lake", tables: [table("dim_date", "")] }] });
  assert.deepEqual(linkChoices(V, O, index, "pallet").map((c) => c.target), ["pallet", "euro-pallet", "data:mart/mart.fct_pallet"]);
  assert.deepEqual(linkChoices(V, O, index, "data:pallet").map((c) => [c.target, c.name]), [["data:mart/mart.fct_pallet", "Pallet move"]]);
  assert.deepEqual(linkChoices(V, O, index, "data:lake/date").map((c) => [c.target, c.sub]), [["data:lake/dim_date", "table dim_date in lake"]]);
  assert.deepEqual(linkChoices(V, O, index, "data:date").map((c) => c.target), ["data:mart/dim_date", "data:lake/dim_date"]);
  assert.equal(linkChoices(V, O, index, "data:").length, 3);
});

test("a picture's Markdown, with and without a caption", () => {
  assert.equal(pictureMarkdown(" A [big] pallet ", "assets/a-1.jpg"), "![A big pallet](assets/a-1.jpg)");
  const md = pictureMarkdown("A pallet", "assets/a-1.jpg", 'The "blue" one.\n Photo: Ann ');
  assert.equal(md, '![A pallet](assets/a-1.jpg "The \\"blue\\" one. Photo: Ann")');
  assert.ok(showsPicture(md, "assets/a-1.jpg") && showsPicture("![x](a-1.png)", "a-1.png") && !showsPicture(md, "assets/a-1.jp"));
});
