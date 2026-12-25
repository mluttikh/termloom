// The help on a form that is ready: the guide of each section, and what a word of it is like in a database.

import { LIKENESS } from "./likeness.js";
import { DOCS, helpLink } from "./parts.js";
import { h } from "./ui.js";

/** "How this works", in the same place on every section that has a guide: at the right of its heading. */
export function addHelp(formEl, kind = "") {
  for (const head of formEl.querySelectorAll(":scope > section.ed-section > h2, :scope > details.ed-fold > summary > h2")) {
    const link = helpLink(head.textContent);
    if (!link) continue;
    if (head.parentElement.tagName === "SUMMARY") head.parentElement.append(link);
    else head.append(link);
  }
  addLikeness(formEl, kind);
}

const LIKENESS_KEY = "termloom.editor.explained";
/** Which of them somebody opened, by name, kept in this browser. */
function explained() {
  try { return new Set(JSON.parse(localStorage.getItem(LIKENESS_KEY)) || []); } catch { return new Set(); }
}

/** The question mark beside a word of the form, and what it opens: what the word is like in a database, and
 * where that ends (likeness.js). */
export function addLikeness(formEl, kind = "") {
  const heads = new Map([...formEl.querySelectorAll(":scope > .ed-section > h2, :scope > .ed-section > summary > h2")].map((x) => [x.firstChild?.textContent, x]));
  for (const { name, field, section, kind: own, only, like, but, read } of LIKENESS) {
    if (only && only !== kind) continue;
    const box = field && formEl.querySelector(`[data-field="${field}"]`);
    const head = box ? box.querySelector(":scope > span") : section ? heads.get(section) : own && own === kind ? formEl.querySelector(":scope > .ed-kind") : null;
    if (!head) continue;
    const kept = explained();
    const words = h("div", { class: "explained", id: `explained-${LIKENESS.findIndex((x) => x.name === name)}`, hidden: !kept.has(name) },
      h("dl", {}, h("dt", {}, "You may know it as"), h("dd", {}, like), h("dt", {}, "The difference"), h("dd", {}, but)),
      h("a", { href: DOCS + read, target: "_blank", rel: "noopener" }, "Read more"));
    const button = h("button", { class: "explain", type: "button", title: "Explain (F1)", "aria-label": `Explain ${name}`, "aria-controls": words.id, "aria-expanded": String(!words.hidden), onclick: (e) => {
      e.preventDefault(); // beside the name of a field, or in the line that folds a section
      const now = explained();
      words.hidden = !words.hidden;
      if (words.hidden) now.delete(name); else now.add(name);
      button.setAttribute("aria-expanded", String(!words.hidden));
      const fold = button.closest("details.ed-fold");
      if (fold && !words.hidden) fold.open = true;
      try { localStorage.setItem(LIKENESS_KEY, JSON.stringify([...now])); } catch { /* private mode */ }
    } }, "?");
    if (head.childNodes.length > 1 && head.tagName !== "SPAN") head.firstChild.after(" ", button); // before "How this works"
    else head.append(" ", button);
    // Below its field, so that the field stays where it is; below a heading, as what follows can be long.
    if (box) box.after(words);
    else (head.parentElement.tagName === "SUMMARY" ? head.parentElement : head).after(words);
  }
}
