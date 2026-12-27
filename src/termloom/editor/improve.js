// "Improve this article" on an article's page: a reader changes one part of the text (a paragraph, heading, list, table
// or quote), and it is sent as a suggested change with the old and the new text. This file is the part without the page
// (improveview.js has that): the texts as they are sent, which services/suggestions.py puts in the article when a
// maintainer accepts it, and the preview.
import { markdownit } from "./markdownit.js";

/** The form's "What should change?" for a part of an article (suggest-change.yml, suggestions.py APPLICABLE). */
export const ARTICLE_TEXT = "Text of an article";
/** What one answer of the feedback bot takes, less room for the fence. */
export const PART_LIMIT = 3800;
/** GitHub refuses longer addresses, and the suggestion travels in the address of its form. */
export const URL_LIMIT = 7500;

/** A text between fences, longer than any in it: so that its headings and lines don't look like the form's own. */
export function fenced(text) {
  const longest = Math.max(2, ...[...String(text).matchAll(/`+/g)].map((m) => m[0].length));
  const f = "`".repeat(longest + 1);
  return `${f}markdown\n${text}\n${f}`;
}

/** The address of GitHub's form with the change filled in, or "" when that would be too long. */
export function formUrl(base, before, after) {
  const url = new URL(base);
  url.searchParams.set("field", ARTICLE_TEXT);
  url.searchParams.set("current", fenced(before));
  url.searchParams.set("proposed", fenced(after));
  return url.toString().length > URL_LIMIT ? "" : url.toString();
}

/** Why `after` can't be sent, or "". */
export function problemWith(before, after) {
  if (after.length > PART_LIMIT || before.length > PART_LIMIT) return "That is too long for one suggestion. Change the text on GitHub instead.";
  return "";
}

let MD = null;
/** Roughly how the text will read: links to terms as their words, pictures as their description. Raw HTML is shown as text. */
export function previewHtml(text) {
  MD ||= /** @type {any} */ (markdownit)({ html: false, linkify: false });
  const plain = String(text)
    .replace(/!\[([^\]\n]*)\]\([^)\n]*\)/g, (m, alt) => `[Picture: ${alt}]`)
    .replace(/!?\[\[([^[\]\n]+)\]\]/g, (m, inner) => inner.split(/\\?\|/).pop().trim());
  return MD.render(plain);
}
