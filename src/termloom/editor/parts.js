// Small parts that several screens use: the dialog, menus, the help links and sections of a form.

import { PAGE_KINDS } from "./page.js";
import { pathsTo } from "./tree.js";
import { $, h, toast } from "./ui.js";
import { DOCS } from "./words.js";

export { DOCS };

/** A note that something couldn't be worked out in the browser: what to try, and the command that gives the
 * same answer folded away for maintainers. */
export function cantCheck(what, command) {
  return h("p", { class: "muted small" }, `${what} couldn't be worked out in this browser. Reload the page to try again. `,
    h("details", { class: "ed-details" }, h("summary", {}, "For maintainers"), "The same answer on the command line: ", h("code", {}, command)));
}

// -- getting around in a form -----------------------------------------------------------------------

/** Put the cursor in the first box of `el` that can be seen. */
export function focusIn(el) {
  [...el.querySelectorAll("input:not([type=hidden]), textarea, select, .ed-said")].find((x) => x.checkVisibility() && !x.disabled)?.focus({ preventScroll: true });
}

/** Go to a field of the form: its section opens, and so does a rule that is closed to a sentence. */
export function goToField(el) {
  const box = el.closest("details"); if (box) box.open = true;
  el.scrollIntoView({ block: "center" });
  const said = el.querySelector(":scope > .ed-said:not([hidden])");
  if (said) said.click(); else focusIn(el);
}

/** What the list of parts counts in a section. */
const COUNTED = ".ed-rules > *, .ed-checklist > *, .ed-code-row, .ed-link-row, .ed-values > *, .ed-members > li, .ed-kept > li";

/** The parts of a form as one line under its head (beside the form in a wide window), with how much is in each, so that
 * "Status" or "Rules" is one click away rather than a long scroll. Runs whenever the page changes. */
export function sectionIndex() {
  const form = $("#ed-content").querySelector(":scope > .ed-form");
  if (!form || form.querySelector(".ed-index-mini")) return; // already there
  const heads = [...form.querySelectorAll(":scope > .ed-section:not([hidden]) > h2, :scope > details.ed-section:not([hidden]) > summary")];
  if (heads.length < 4) return;
  const slug = (s) => "s-" + s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const parts = heads.map((hd) => {
    const sec = /** @type {any} */ (hd.closest(".ed-section"));
    const label = [...(hd.querySelector("h2, strong") || hd).childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim(); // not its help
    if (!sec.id) sec.id = slug(label);
    const count = h("span", { class: "muted" });
    return { sec, count, link: h("a", { href: `#${sec.id}`, onclick: (e) => {
      e.preventDefault();
      if (sec.tagName === "DETAILS") sec.open = true;
      sec.style.scrollMarginTop = `${Math.ceil((form.querySelector(".ed-form-head") || nav).getBoundingClientRect().height) + 64}px`; // what stays in view above it
      sec.scrollIntoView({ behavior: "smooth", block: "start" });
      focusIn(sec);
    } }, label.replace(/ \(.+\)$/, ""), count) };
  });
  const nav = /** @type {any} */ (h("nav", { class: "ed-index-mini", "aria-label": "Parts of the form" }, parts.map((x) => x.link)));
  nav.refresh = () => { for (const { sec, count } of parts) { const n = sec.querySelectorAll(COUNTED).length; count.textContent = n ? `\u00a0${n}` : ""; } };
  nav.refresh();
  const head = form.querySelector(":scope > .ed-form-head");
  if (head) head.append(nav); else [...form.querySelectorAll(":scope > .ed-sub, :scope > .ed-form-tabs")].pop()?.after(nav);
}

/** A form's less used sections, folded to one line that says what they hold ("Codes · 1 code"): only the
 * essentials stay open. A section opens on click and stays open next time (kept in this browser), and opens
 * by itself when it has a problem (updateFormState). summaries: {section title: () => text}; the sections
 * named there are the ones folded. */
/** Which part of termloom's guides (under DOCS) explains each form, and each section of them (addHelp in formhelp.js). */
export const HELP = {
  "The form of a term": "guides/editor/screen/#what-the-form-shows",
  "The form of a class": "guides/editor/classes-and-properties/",
  "Name and definition": "guides/editor/add-a-term/#the-definition-assistant",
  "How to use": "guides/stewards/usage-rules/",
  Notes: "guides/editor/describe-a-term/#notes",
  Codes: "guides/editor/describe-a-term/#codes",
  Connections: "guides/editor/connections/#connections-the-picture",
  "In the ontology": "concepts/terms-and-classes/",
  "Used by": "guides/engineers/data/",
  "Links to other vocabularies": "guides/editor/link-vocabularies/",
  Status: "concepts/statuses/",
  "Place among the classes": "guides/engineers/ontology/#add-classes-for-your-terms",
  "Place, definition, rules and keys": "guides/editor/rules-and-definitions/#all-rules-as-one-text",
  "How it is used": "guides/engineers/ontology/#domain-and-range",
  Rules: "guides/engineers/ontology-rules/#add-rules",
  "Full definition (equivalent class)": "guides/engineers/ontology-rules/#full-definitions",
  Keys: "guides/engineers/ontology-rules/#keys-and-kinds-without-overlap",
  Members: "guides/engineers/ontology-rules/#values-of-a-class",
  "Checks on data (SHACL)": "guides/engineers/shacl/",
  Workspace: "guides/editor/workspace/",
  Sources: "guides/stewards/sources/#in-the-editor",
  "Using a source": "guides/stewards/sources/#where-in-the-source",
  Replaced: "guides/stewards/sources-up-to-date/#a-newer-one",
  "A suggestion": "guides/stewards/suggestions/",
  "Rules for terms": "guides/stewards/rules-for-terms/",
  "On your computer": "guides/editor/save-and-submit/#on-your-computer", // the top bar's "How to publish"
};
export const guide = (key) => h("a", { class: "small", href: DOCS + HELP[key], target: "_blank", rel: "noopener" }, "Guide");
export const helpLink = (key) => (HELP[key] ? h("a", { class: "ed-help", href: DOCS + HELP[key], target: "_blank", rel: "noopener" }, "How this works") : null);
/** Where the documentation says what a rule of the checks means, with how to repair it. */
export const whyLink = (rule) => (rule ? [" ", h("a", { class: "ed-why", href: `${DOCS}reference/validation-rules/#${rule}`, target: "_blank", rel: "noopener",
  title: rule, "aria-label": `Why? The rule ${rule}` }, "Why?")] : null);
const FOLD_KEY = "termloom.editor.open";
function openedSections() {
  try { return new Set(JSON.parse(localStorage.getItem(FOLD_KEY)) || []); } catch { return new Set(); }
}
export function foldSections(formEl, summaries) {
  const opened = openedSections();
  for (const sec of [...formEl.querySelectorAll(":scope > section.ed-section")]) {
    const head = sec.querySelector(":scope > h2");
    const title = head && head.textContent;
    if (!title || !summaries[title]) continue;
    const say = h("span", { class: "ed-fold-sum" }, summaries[title]());
    const summary = h("summary", {}, h("h2", {}, title), say);
    const box = h("details", { class: "ed-section ed-fold", open: opened.has(title) });
    box.refresh = () => { say.textContent = summaries[title](); };
    summary.addEventListener("click", () => setTimeout(() => { // only what the person opens or closes is kept
      const now = openedSections();
      if (box.open) now.add(title); else now.delete(title);
      try { localStorage.setItem(FOLD_KEY, JSON.stringify([...now])); } catch { /* private mode */ }
    }));
    box.append(summary, ...[...sec.childNodes].filter((n) => n !== head));
    sec.replaceWith(box);
  }
}

/** Where a term or class sits: each path down from the top, as links ("Shipping unit › Pallet"). A term
 * with several broader terms has several paths. */
export function breadcrumbs(v, parents, name, href) {
  const paths = pathsTo(v, parents, 4).filter((p) => p.length > 1);
  if (!paths.length) return null;
  return h("nav", { class: "ed-crumbs", "aria-label": paths.length > 1 ? "Where it sits (it has several broader ones)" : "Where it sits" },
    paths.map((p) => h("div", {}, p.slice(0, -1).flatMap((x, i) => [i ? " › " : "", h("a", { href: href(x) }, name(x))]))));
}

/** A "More actions" menu: the actions not needed every time, out of the way, with the one that destroys
 * something set apart at the end. items: [{label, run, danger}] (null entries are left out). */
export function moreMenu(items) {
  const menu = h("details", { class: "ed-menu" });
  const list = items.filter(Boolean);
  const plain = list.filter((x) => !x.danger);
  const danger = list.filter((x) => x.danger);
  const button = (x) => h("button", { type: "button", class: `ed-menu-item${x.danger ? " danger" : ""}`,
    onclick: () => { menu.open = false; x.run(); } }, x.label);
  menu.append(h("summary", { class: "ed-btn" }, "More actions"),
    h("div", { class: "ed-menu-list" }, ...plain.map(button), danger.length ? h("hr") : "", ...danger.map(button)));
  menu.addEventListener("keydown", (e) => { if (e.key === "Escape" && menu.open) { e.stopPropagation(); menu.open = false; menu.querySelector("summary").focus(); } });
  document.addEventListener("click", (e) => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  return menu;
}

/** Above a form's name, as on the page: what kind it is. */
export const kindLine = (kind, words = null) => h("p", { class: "ed-kind" }, PAGE_KINDS[kind] || "Property", words);

export function renderMessage(title, text) {
  $("#ed-content").replaceChildren(h("h1", {}, title), h("p", {}, text));
}

/** Copy the address of the page that is open. */
export async function copyLink() {
  try { await navigator.clipboard.writeText(location.href); toast("Link copied."); } catch { toast(location.href); }
}

export function dialog(...parts) {
  const dlg = $("#ed-dialog");
  dlg.replaceChildren(...parts);
  if (!dlg.open) dlg.showModal();
  return dlg;
}
export const closeButton = (text = "Cancel") => h("button", { class: "ed-btn", type: "button", onclick: () => $("#ed-dialog").close() }, text);
export const busy = (btn, text) => { btn.disabled = true; btn.textContent = text; };
export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
export const listOf = (xs, max = 40) => h("ul", { class: "ed-import" }, xs.slice(0, max).map((x) => h("li", {}, x)), xs.length > max ? h("li", { class: "muted" }, `and ${xs.length - max} more`) : null);

/** Save `data` as a file on the reader's computer. */
export function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = h("a", { href: url, download: name, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
