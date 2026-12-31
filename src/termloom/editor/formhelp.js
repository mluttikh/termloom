// The help on a form that is ready: the guide of each section, and what a word of it means.

import { guide, helpLink } from "./parts.js";
import { editor } from "./state.js";
import { h } from "./ui.js";
import { WORDS, wordPage } from "./words.js";

const EXPLAIN_KEY = "termloom.editor.explanations";
const explains = () => { try { return localStorage.getItem(EXPLAIN_KEY) === "on"; } catch { return false; } };

/** The explanations of a form: below the name of a field, and at the start of a section. */
const EXPLANATIONS = ".ed-field > span:first-child + .ed-hint, .ed-field > .ed-hint:first-child, .ed-section > :is(h2, summary) + .ed-hint";
const holds = (box) => !!box.querySelector(".ed-chip, .ed-from-term") || [...box.querySelectorAll("input:not([type=checkbox], [type=radio]), textarea, select")].some((x) => x.value.trim());

/** Only what is empty explains itself, unless the person wants all explanations. What was empty when the form opened keeps its
 * explanation while it is open, also when the form is drawn again, so that nothing moves while somebody types. */
function markFilled(formEl) {
  const was = (editor.filled ||= new Map());
  for (const hint of formEl.querySelectorAll(EXPLANATIONS)) {
    const box = hint.parentElement, name = box.dataset.field || box.firstElementChild.textContent;
    if (!was.has(name)) was.set(name, holds(box));
    hint.classList.toggle("ed-known", was.get(name));
  }
}

/** The guide of the form, and the switch for all explanations: in the line under its name. */
function explainLine(formEl, kind) {
  const line = formEl.querySelector(".ed-sub");
  if (!line) return;
  const show = (on) => {
    formEl.classList.toggle("ed-explains", on);
    button.setAttribute("aria-pressed", String(on));
  };
  const button = h("button", { type: "button", class: "ed-btn link small ed-explain-all", title: "Explain every field, also the filled ones", onclick: () => {
    const on = !explains();
    try { if (on) localStorage.setItem(EXPLAIN_KEY, "on"); else localStorage.removeItem(EXPLAIN_KEY); } catch { /* private mode */ }
    show(on);
  } }, "Explanations");
  show(explains());
  line.append(" · ", guide(kind ? "The form of a class" : "The form of a term"), " · ", button);
}

/** The help on a form that is ready. "How this works" is on every section that has a guide, at the right of its heading; it shows
 * with the explanations. */
export function addHelp(formEl, kind = "") {
  markFilled(formEl);
  explainLine(formEl, kind);
  for (const head of formEl.querySelectorAll(":scope > section.ed-section > h2, :scope > details.ed-fold > summary > h2")) {
    const link = helpLink(head.textContent);
    if (!link) continue;
    if (head.parentElement.tagName === "SUMMARY") head.parentElement.append(link);
    else head.append(link);
  }
  addWords(formEl, kind);
}

const OPENED_KEY = "termloom.editor.explained";
/** Which of them somebody opened, by name, kept in this browser. */
function explained() {
  try { return new Set(JSON.parse(localStorage.getItem(OPENED_KEY)) || []); } catch { return new Set(); }
}

/** The question mark beside a word of the form, and what it opens: what the word means and
 * its formal name (words.js), and where the documentation explains it in full. */
export function addWords(formEl, kind = "") {
  const heads = new Map([...formEl.querySelectorAll(":scope > .ed-section > h2, :scope > .ed-section > summary > h2")].map((x) => [x.firstChild?.textContent, x]));
  for (const { name, field, section, kind: own, only, mark, formal, say } of WORDS) {
    if (only && only !== kind) continue;
    const box = field?.split(", ").map((x) => formEl.querySelector(`[data-field="${x}"]`)).find(Boolean);
    const head = box ? box.querySelector(":scope > span, :scope > legend") : section ? heads.get(section) : mark ? formEl.querySelector(`[data-mark="${mark}"]`)
      : own && own === kind ? formEl.querySelector(".ed-kind") : null;
    if (!head) continue;
    const kept = explained();
    const words = h("div", { class: "explained", id: `explained-${WORDS.findIndex((x) => x.name === name)}`, hidden: !kept.has(name) },
      h("p", {}, say),
      h("p", {}, formal.includes(", ") ? "Formal names: " : "Formal name: ", formal.split(", ").flatMap((x, i) => [i ? ", " : "", h("code", {}, x)]), " · ",
        h("a", { href: wordPage(name), target: "_blank", rel: "noopener" }, "Read more")));
    const button = h("button", { class: "explain", type: "button", title: "Explain (F1)", "aria-label": `Explain ${name}`, "aria-controls": words.id, "aria-expanded": String(!words.hidden), onclick: (e) => {
      e.preventDefault(); // beside the name of a field, or in the line that folds a section
      const now = explained();
      words.hidden = !words.hidden;
      if (words.hidden) now.delete(name); else now.add(name);
      button.setAttribute("aria-expanded", String(!words.hidden));
      const fold = button.closest("details.ed-fold");
      if (fold && !words.hidden) fold.open = true;
      try { localStorage.setItem(OPENED_KEY, JSON.stringify([...now])); } catch { /* private mode */ }
    } }, "?");
    if (head.childNodes.length > 1 && head.tagName !== "SPAN" && !head.classList.contains("ed-kind")) head.firstChild.after(" ", button); // before "How this works"
    else head.append(" ", button);
    // Below its field, so that the field stays where it is; below a heading, as what follows can be long.
    if (box) box.after(words);
    else (head.closest("summary, p") || head).after(words);
  }
}
