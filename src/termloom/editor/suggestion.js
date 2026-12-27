// A reader's suggestion as it is in its GitHub issue (from the website's forms or GitHub's own): reading it, changing
// its words, and putting a new text in an article. For the editor's page of a suggestion (suggestionview.js); the
// workflow that makes a pull request of an accepted one reads the issue in Python (services/suggestions.py) and
// changes an article with replacePart here.
//
//   parseSections(body)                    {heading: answer}, as services/reviews.py parse_sections
//   readSuggestion(V, issue, {folder})     what it asks for, or an EditError that says why that isn't clear
//   withWords(issue, values)               the issue's text with other words in these answers
//   replacePart(text, before, after)       an article with one part replaced, or an EditError
//   replaceWords(text, changes)            an article with some of its sentences replaced, or an EditError
//   markChecked(text, by, when)            an article with who checked it and when, or an EditError
//
// Pure, without the DOM.
import { composeArticle, fieldsOf } from "./articleedit.js";
import { EditError, findTerm } from "./edits.js";

const lines = (text) => String(text || "").replace(/\r\n?/g, "\n").split("\n");
/** Undo the protection against mentions (an invisible space after the at sign), and put it back. */
const shown = (text) => String(text || "").replace(/@\u200b/g, "@");
const quiet = (text) => shown(text).replace(/@(?=[A-Za-z0-9])/g, "@\u200b");

/** The answers with the lines they are on: [{ heading, from, to }], `to` after the last. What is between fences is text. */
function answersIn(all) {
  const out = [];
  let current = null, fenceEnd = -1;
  all.forEach((line, i) => {
    const opened = i > fenceEnd ? /^(`{3,})[^`]*$/.exec(line) : null;
    if (opened) { // one that is never closed is only a line
      const end = all.findIndex((x, j) => j > i && x.trimEnd() === opened[1]);
      if (end > 0) fenceEnd = end;
    }
    if (i <= fenceEnd) return;
    const head = /^###\s+(.+?)\s*$/.exec(line);
    if (line !== "---" && !head) return; // --- : what follows is the bot's own
    if (current) current.to = i;
    current = head ? { heading: head[1], from: i + 1, to: all.length } : null;
    if (current) out.push(current);
  });
  return out;
}

/** The answers of an issue made from a form. */
export function parseSections(body) {
  const all = lines(body);
  return Object.fromEntries(answersIn(all).map((x) => {
    const text = all.slice(x.from, x.to).join("\n").trim();
    return [x.heading, text === "_No response_" ? "" : text];
  }));
}

/** The text between the fences that improve.js puts around it, or null without them. */
export function unfenced(text) {
  const m = /^(`{3,})[^\n`]*\n([\s\S]*?)\n?\1\s*$/.exec(shown(lines(text).join("\n")).trim());
  return m ? m[2].trimEnd() : null;
}

/** What can be changed by itself, as the forms call it (suggestions.py APPLICABLE). */
export const APPLICABLE = { definition: "Definition", name: "Name", synonyms: "Other names", broader: "Broader term (place in the hierarchy)",
  related: "Related terms", usage: "Usage rule", several: "Several changes (listed)", article: "Text of an article", checked: "An article still holds" };

function whatOf(text) {
  const t = text.trim().toLowerCase();
  return Object.keys(APPLICABLE).find((key) => [key, key.replace(/s+$/, ""), APPLICABLE[key].toLowerCase()].some((x) => t.startsWith(x))) || t;
}

/** The article that a form's Term names, "Article: Pallets (articles/pallets.md) (…)": { title, path }, or null. */
export function articleNamed(term, folder = "articles") {
  const text = String(term || "").trim();
  if (!text.startsWith("Article: ")) return null;
  const at = text.indexOf(`(${folder}/`), end = at < 0 ? -1 : text.toLowerCase().indexOf(".md)", at);
  return end < 0 ? null : { title: text.slice("Article: ".length, at).trim(), path: text.slice(at + 1, end + 3) };
}

/** Where each kind of suggestion has its words, for "Change it first". */
const KNOWN = "How do you know this?";
const WORDS = {
  "new-term": [["Name of the new term", "Name", 1], ["What does it mean?", "Definition", 3], ["Broader term", "Broader term", 1],
    ["Other names people use", "Other names", 1], ["Example or source", "Example or source", 2]],
  change: [["Your suggestion", "The new text", 6]],
};

/**
 * What an issue ({ number, title, body, labels: [name] }) asks for:
 * { kind: "change" | "new-term", article: { title, path } | null, term (IRI, or "" for a new term without a broader one),
 *   what, text, current, why, words: [{ heading, label, rows, value }], problem, editable, plan }.
 * `plan` is what planSuggestion (edits.js) takes, for one about a term. When it can't be understood, `problem` says why,
 * and `editable` whether other words could help. Null for an issue that is no suggestion.
 */
export function readSuggestion(V, issue, { folder = "articles" } = {}) {
  const kind = ["new-term", "change"].find((k) => issue.labels.includes(k));
  if (!kind) return null;
  const s = parseSections(issue.body), get = (heading) => s[heading] || "";
  const out = { kind, article: null, term: "", what: "", text: "", current: "", why: [get("Why?"), get(KNOWN) && `${KNOWN} ${get(KNOWN)}`].filter(Boolean).join("\n\n"), problem: "", editable: true, plan: null,
    words: WORDS[kind].map(([heading, label, rows]) => ({ heading, label, rows, value: shown(get(heading)) })) };
  const wrong = (problem, editable = true) => Object.assign(out, { problem, editable });
  const term = (text) => { try { return findTerm(V, text); } catch (e) { if (e instanceof EditError) { wrong(e.message); return ""; } throw e; } };
  if (kind === "new-term") {
    if (get("Broader term")) out.term = term(shown(get("Broader term")));
    const [label, definition] = [get("Name of the new term"), get("What does it mean?")].map(shown);
    if (!label) return wrong("The name of the new term is missing.");
    if (!definition) return wrong("The definition of the new term is missing.");
    out.plan = { kind, term: out.term, label, definition, synonyms: shown(get("Other names people use")), example: shown(get("Example or source")) };
    return out;
  }
  out.article = articleNamed(get("Term"), folder);
  if (out.article && whatOf(get("What should change?")) === "checked") { // from the website's cards (check-articles.html)
    const name = /_Sent from the website by (.+?), without a GitHub account/.exec(issue.body)?.[1] || "";
    const by = name ? shown(name).replace(/^[@ ]+/, "") : issue.ai || !issue.author || /\[bot\]$/.test(issue.author) ? "" : `@${issue.author}`;
    Object.assign(out, { what: "checked", current: shown(get("Current definition")), text: by, words: [], editable: false });
    return by ? out : wrong("It doesn't say who read the article, and only a person who read it can say that it holds.", false);
  }
  if (out.article) {
    const before = unfenced(get("Current definition")), after = unfenced(get("Your suggestion"));
    if (!before || after === null) return wrong("It describes a change to an article in words, so somebody has to make it.", false);
    out.words[0].value = after;
    return Object.assign(out, { what: "article", current: before, text: after });
  }
  Object.assign(out, { what: whatOf(get("What should change?")), text: shown(get("Your suggestion")), current: shown(get("Current definition")) });
  out.term = term(get("Term"));
  if (!out.problem && !out.text) return wrong("The suggestion itself is empty.");
  out.plan = { kind, term: out.term, what: out.what, text: out.text, current: out.current };
  return out;
}

/** The issue's text with these answers in other words: `values` { heading: text }. A text between fences stays between them. */
export function withWords(body, values) {
  let all = lines(body);
  for (const [heading, value] of Object.entries(values)) {
    const at = answersIn(all).find((x) => x.heading === heading);
    const text = quiet(lines(value).join("\n").trimEnd());
    const fence = at && unfenced(all.slice(at.from, at.to).join("\n")) !== null;
    const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length)), marks = "`".repeat(longest + 1);
    const answer = fence ? `${marks}markdown\n${text}\n${marks}` : text.trim() || "_No response_";
    if (at) all.splice(at.from, at.to - at.from, "", ...answer.split("\n"), "");
    else if (text.trim()) { // the form left it out: before the first answer
      const first = answersIn(all)[0];
      all.splice(first ? first.from - 1 : all.length, 0, "### " + heading, "", ...answer.split("\n"), "");
    }
    const now = parseSections(all.join("\n"))[heading] || "";
    if (fence ? unfenced(now) !== shown(text) : now !== text.trim()) {
      throw new EditError("A line with only --- or that starts with ### can't be in this text.");
    }
  }
  return all.join("\n");
}

const front = (raw) => (/^\uFEFF?---[ \t]*\r?\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(raw) || [""])[0];

/** An article's text with some of its words replaced: `changes` [{ replace, with }], as an AI assistant proposes them
 * (services/proposals.py). Each `replace` is in the text once; how its lines are broken doesn't matter. What stands above the
 * text, between the lines ---, never changes: it says who checked the article. */
export function replaceWords(raw, changes) {
  const top = front(raw), eol = raw.includes("\r\n") ? "\r\n" : "\n";
  let body = raw.slice(top.length);
  for (const [i, c] of changes.entries()) {
    const which = changes.length > 1 ? `Change ${i + 1}: ` : "", old = String(c.replace || "").trim(), now = lines(c.with).join("\n").trim();
    if (!old) throw new EditError(`${which}say which words of the article to replace.`);
    if (old === now) throw new EditError(`${which}the new text is the same as the old.`);
    const words = old.split(/\s+/).map((w) => w.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")).join("(?:[ \\t]+|[ \\t]*\\r?\\n[ \\t]*)");
    const found = [...body.matchAll(new RegExp(words, "g"))];
    if (!found.length) throw new EditError(`${which}the words to replace aren't in the article as its file has them.`);
    if (found.length > 1) throw new EditError(`${which}the words to replace are in the article ${found.length} times: give more of the text around them.`);
    let from = found[0].index, to = from + found[0][0].length;
    if (!now) { // taken out: with the space, or the empty lines, that it leaves
      const before = /[ \t]*$/.exec(body.slice(0, from))[0].length, alone = (from - before === 0 || body[from - before - 1] === "\n");
      if (alone) to += /^[ \t]*(?:\r?\n)*/.exec(body.slice(to))[0].length; else from -= before;
    }
    body = body.slice(0, from) + now.replace(/\n/g, eol) + body.slice(to);
  }
  if (front(top + body) !== top) throw new EditError("A change can't add lines between --- at the start of the article.");
  return top + body;
}

/** An article's text with who checked it (`by`) and when (`when`, ISO). Nothing else changes. */
export function markChecked(raw, by, when) {
  const { fm, body, fields } = fieldsOf(raw), at = when || new Date().toISOString(), day = at.slice(0, 10), was = fields.checked;
  if (was.slice(0, 10) > day || (was.length > 10 && was >= at.slice(0, 16))) throw new EditError("Somebody checked the article after this answer.", false);
  // the same day again: with the time, so that the line changes, which is what counts (model/articles.py _confirmed)
  const out = composeArticle(fm, { ...fields, checked: was.slice(0, 10) === day ? at.slice(0, 16) : day, checked_by: by }, body);
  return raw.includes("\r\n") ? out.replace(/\n/g, "\r\n") : out;
}

/** An article's text with one part of it replaced: the same lines as the reader saw, or nothing changes. An empty `after`
 * takes the part out. Its front matter isn't text. */
export function replacePart(raw, before, after) {
  const text = raw.replace(/\r\n/g, "\n");
  const start = (/^---\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*\n/.exec(text) || [""])[0].length;
  const all = text.slice(start).split("\n"), old = before.split("\n"), same = (a, b) => a.trimEnd() === b.trimEnd();
  const places = all.map((_, i) => i).filter((i) => i + old.length <= all.length && old.every((x, j) => same(all[i + j], x)));
  if (after === before.trimEnd()) throw new EditError("The new text is the same as the old.");
  if (!places.length) throw new EditError("The article has changed since: the old text isn't in it any more.", false);
  if (places.length > 1) throw new EditError("The old text is in the article more than once, so it isn't clear which one is meant.", false);
  const at = places[0];
  let end = at + old.length;
  if (!after && end < all.length && !all[end].trim()) end += 1; // a part that goes takes the empty line after it along
  const out = text.slice(0, start) + [...all.slice(0, at), ...(after ? after.split("\n") : []), ...all.slice(end)].join("\n");
  return raw.includes("\r\n") ? out.replace(/\n/g, "\r\n") : out;
}
