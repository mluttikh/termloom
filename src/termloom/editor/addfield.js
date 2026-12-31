// Add, below a form: the fields that are empty, out of the way until somebody needs one.

import { ITEM_FIELDS } from "./paletteview.js";
import { sectionIndex } from "./parts.js";
import { editor, S, V } from "./state.js";
import { h } from "./ui.js";

const PER_LANGUAGE = new Set(["scopeNotes", "examples", "usage", "searchNames", "history", "notes", "editorial", "otherNames", "comments"]);
const filled = (x) => (Array.isArray(x) ? x.some(filled) : x && typeof x === "object" ? Object.values(x).some(filled) : x === true || !!String(x || "").trim());

/** Whether a form has something for a field: of texts per language, those of the language that the field shows. */
function hasValue(form, it) {
  const x = it.value ? it.value(form) : form[it.of || it.field];
  if (Array.isArray(x)) return x.length > 0;
  return filled(x && PER_LANGUAGE.has(it.of || it.field) ? x[S.defaultLanguage] : x);
}

/** What stays in a section when its own fields are empty: other fields, and what comes from elsewhere. */
const STAYS = ".ed-field:not([hidden]), fieldset:not([hidden]), .ed-inherited, .ed-members";

/** A form shows what the thing has. Each field in `items` that is empty, and isn't required, is hidden, with its section when
 * nothing is left in it. Add brings one back: the ones used often are buttons, the others are found with a search. The order is
 * always the same. An item is { name, section, field (its data-field) }, and can have: `of`, its key in the form, if that isn't
 * `field`; `value(form)`, what it holds; `rule`, the rule for terms that can require it; `often`, that it is a
 * button. */
export function addFieldMenu(formEl, items, form, before) {
  const added = (editor.added ||= new Set()); // stays in sight when the form is drawn again
  const sectionOf = (title) => [...formEl.querySelectorAll(":scope > .ed-section")].find((x) => x.querySelector(":scope > h2, :scope > summary > h2")?.textContent === title);
  // Found now, by their titles (a "How this works" link joins the titles later).
  const sections = new Map(items.map((it) => [it.section, sectionOf(it.section)]));
  const fieldEl = (it) => sections.get(it.section)?.querySelector(`[data-field="${it.field}"]`);
  const hidden = new Set(); // the items out of sight
  for (const it of items) {
    const el = fieldEl(it);
    if (!el || added.has(it.name) || hasValue(form, it) || (it.rule && V.rules[it.rule]?.min)) continue;
    if (el.matches(".ed-field, fieldset")) el.hidden = true;
    else if (sections.get(it.section).querySelector(STAYS)) continue; // a list that is a section of its own
    hidden.add(it);
  }
  for (const it of hidden) {
    const sec = sections.get(it.section);
    if (!sec.querySelector(STAYS)) sec.hidden = true;
  }
  if (!hidden.size) return;

  const pick = (it) => {
    const sec = sections.get(it.section), el = fieldEl(it);
    sec.hidden = el.hidden = false;
    hidden.delete(it);
    added.add(it.name);
    if (sec.tagName === "DETAILS") sec.open = true;
    close(false);
    if (hidden.size) draw(); else row.remove();
    formEl.querySelector(":scope > .ed-index-mini")?.remove();
    sectionIndex();
    if (!el.querySelector("input, textarea")) { // a list: its first one, with the button in the field or in its section
      [...sec.querySelectorAll("button")].find((b) => b.textContent.startsWith("+ ") && (el.contains(b) || !b.closest(".ed-field")))?.click();
    }
    el.scrollIntoView({ block: "center" });
    if (!el.contains(document.activeElement)) (el.querySelector("input:not([type=hidden]), textarea, select") || el.querySelector("button"))?.focus({ preventScroll: true });
  };
  /** For ⌘K (toField): show the field and go there. False when it isn't out of sight. */
  editor.addField = (key) => {
    const it = [...hidden].find((x) => x.field === key);
    if (it) pick(it);
    return !!it;
  };

  const often = h("span", { class: "ed-add-often" });
  const btn = h("button", { type: "button", class: "ed-btn small", "aria-expanded": "false", "aria-controls": "ed-add-field-list" }, "Another field…");
  const search = h("input", { type: "search", class: "ed-input", placeholder: "Find a field…", "aria-label": "Find a field", autocomplete: "off" });
  const list = h("ul", { id: "ed-add-field-list", class: "ed-add-field-list" });
  const panel = h("div", { class: "ed-add-field-panel", hidden: true }, search, list);
  const close = (focus = true) => { panel.hidden = true; btn.setAttribute("aria-expanded", "false"); if (focus) btn.focus(); };
  const words = (it) => `${it.name} ${it.section} ${ITEM_FIELDS.find(([key]) => key === it.field)?.slice(1, 3).join(" ") || ""}`.toLowerCase();
  const find = () => {
    const q = search.value.trim().toLowerCase();
    const found = [...hidden].filter((it) => !q || words(it).includes(q));
    list.replaceChildren(...(found.length ? found.map((it) => h("li", {}, h("button", { type: "button", class: "ed-btn link", onclick: () => pick(it) }, it.name,
      h("small", { class: "muted" }, ` · ${it.section}`)))) : [h("li", { class: "muted small" }, "No empty field by that name.")]));
    return found;
  };
  const draw = () => {
    often.replaceChildren(...[...hidden].filter((it) => it.often).map((it) => h("button", { type: "button", class: "ed-btn small", onclick: () => pick(it) }, it.name)));
    btn.hidden = ![...hidden].some((it) => !it.often);
    find();
  };
  search.addEventListener("input", find);
  search.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); const found = find(); if (found[0]) pick(found[0]); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); list.querySelector("button")?.focus(); }
  });
  list.addEventListener("keydown", (e) => {
    const all = [...list.querySelectorAll("button")], at = all.indexOf(document.activeElement);
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); (e.key === "ArrowDown" ? all[at + 1] : all[at - 1] || search)?.focus(); }
  });
  btn.addEventListener("click", () => {
    if (!panel.hidden) return close();
    panel.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    search.value = "";
    find();
    search.focus({ preventScroll: true });
    panel.scrollIntoView({ block: "nearest" });
  });
  draw();
  const row = h("div", { class: "ed-add-field", role: "group", "aria-label": "Add an empty field" }, h("strong", { class: "small" }, "Add"), often, btn, panel);
  // The field somebody leaves may say what is wrong with it, which moves the button away before the click is over.
  row.addEventListener("mousedown", (e) => { if (/** @type {Element} */ (e.target).closest("button")) e.preventDefault(); });
  before.before(row);
}
