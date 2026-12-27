// "Improve this article" (improve.js): the text as it is sent, its size, the preview; and the parts of an article that a
// reader can change (articles.js), each with its Markdown as it is in the file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ARTICLE_TEXT, PART_LIMIT, fenced, formUrl, previewHtml, problemWith } from "../../src/termloom/editor/improve.js";
import { indexArticles, renderArticle } from "../../src/termloom/editor/articles.js";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

test("the text goes between fences longer than any in it", () => {
  assert.equal(fenced("A `b`."), "```markdown\nA `b`.\n```");
  assert.equal(fenced("```sql\nx\n```"), "````markdown\n```sql\nx\n```\n````");
});

test("GitHub's form gets both texts, unless that makes the address too long", () => {
  const url = new URL(formUrl("https://github.com/a/b/issues/new?template=suggest-change.yml&current=The+summary", "Old & new", "New"));
  assert.equal(url.searchParams.get("current"), "```markdown\nOld & new\n```");
  assert.equal(url.searchParams.get("proposed"), "```markdown\nNew\n```");
  assert.equal(url.searchParams.get("field"), ARTICLE_TEXT);
  assert.equal(formUrl("https://github.com/a/b/issues/new", "é".repeat(2000), "x"), "");
  assert.equal(problemWith("a", "b"), "");
  assert.match(problemWith("a", "b".repeat(PART_LIMIT + 1)), /too long/);
});

test("the preview: links as their words, and nothing that runs", () => {
  assert.equal(previewHtml("A [[euro-pallet|Euro pallet]], **not** ![[x.png|a dock]]."), "<p>A Euro pallet, <strong>not</strong> a dock.</p>\n");
  assert.match(previewHtml("| A |\n|---|\n| [[pallet\\|pallets]] |"), /<td>pallets<\/td>/);
  for (const evil of ["<img src=x onerror=alert(1)>", "[a](javascript:alert(1))", "[[<script>alert(1)</script>]]", "![x](javascript:alert(1))"]) {
    assert.ok(!/<(img|script)|href="javascript/i.test(previewHtml(evil)), evil);
  }
});

test("the parts of an article, as they are in the file", () => {
  const V = new Vocabulary(SETTINGS, {}), O = new Ontology(V);
  O.setExternal({});
  const text = "---\nsummary: S\n---\n# Title\n\n![A dock](x.png)\n\nOne\nmore *line*.\n\n## Head\n\n- a\n- b\n\n\n| A |\n|---|\n| x |\n\n> [!note]\n> Said.\n\n```sql\nselect 1\n```\n\n1. first\n";
  const index = indexArticles(V, O, { "articles/n.md": { text } }, { folder: "articles" });
  const ctx = { href: () => null, articleHref: () => null, assetHref: () => null, dropTitle: true };
  const r = renderArticle(V, O, index, "n", text, { ...ctx, parts: true });
  assert.deepEqual(r.parts, ["One\nmore *line*.", "## Head", "- a\n- b", "| A |\n|---|\n| x |", "> [!note]\n> Said.", "1. first"]);
  assert.deepEqual([...r.html.matchAll(/<(\w+)[^>]*data-part="(\d)"/g)].map((m) => m[1] + m[2]), ["p0", "h21", "ul2", "table3", "blockquote4", "ol5"]);
  assert.ok(!renderArticle(V, O, index, "n", text, ctx).html.includes("data-part"), "only on the article's own page");
});
