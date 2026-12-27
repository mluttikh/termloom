// Naming a source, the same everywhere (sourceEntry): type to find one of the project's sources or make a new one, then say where
// in it. A term's form has a list of them, where a text or a web address is a source too; an article has one in a panel.

import { load } from "./loading.js";
import { markDirty } from "./formview.js";
import { hashOfSource } from "./nav.js";
import { findSources } from "./sourceedit.js";
import { citationText, sourceAt, sourceIri, sourceName, typedSource } from "./sourcefiles.js";
import { canWrite, S } from "./state.js";
import { failed, h, markActive } from "./ui.js";

export const SOURCES_HINT = "Where does this come from? A standard, a contract, a web page, or what somebody told you. Type a part of its title, or paste a web address.";

const at = (value) => sourceAt(S, sourceIri(S, value));

/** One source: a box to find it, and once it is one of the project's own, its name and a box for the place in it. src: {value, iri,
 * lang}, changed as somebody types; label: for a screen reader. open: the list is always there, as in a panel, and only the
 * project's sources count. makeNew: (what was typed, choose) => …, else the small panel for a new one. */
export function sourceEntry(src, { ro = false, label = "Source", open = false, onchange, makeNew = null }) {
  const box = h("div", { class: "ed-source-box" });
  const set = (value) => { Object.assign(src, typedSource(S, value)); onchange(); };
  const named = (key, place) => `@${key}${place ? `, ${place}` : ""}`;
  const choose = (key, place = "") => {
    set(named(key, place));
    chosen(at(src.value));
    const where = box.querySelector("input");
    where.focus();
    where.setSelectionRange(place.length, place.length);
  };

  function chosen({ record, place }) {
    const where = h("input", { class: "ed-input", name: "place", value: place, autocomplete: "off", placeholder: "page, clause or minute", "aria-label": `Place in ${sourceName(record)}`,
      oninput: () => set(named(record.key, where.value.trim())) });
    box.replaceChildren(h("div", { class: "ed-source-line small" }, h("a", { href: hashOfSource(record.key), title: "Open this source" }, citationText(record, S.defaultLanguage)), ro && place ? `, ${place}` : ""),
      ro ? "" : h("div", { class: "ed-source-place" }, h("span", { class: "ed-hint" }, "Place in it"), where));
  }

  function find() {
    const said = h("span", { class: "ed-hint ed-source-said" });
    const say = () => { const x = at(src.value); said.textContent = x && !x.record ? `There is no source "${x.key}" yet.` : ""; said.hidden = !said.textContent; };
    const input = h("input", { class: "ed-input", value: src.value, disabled: ro, name: "source", autocomplete: "off", role: "combobox", "aria-autocomplete": "list", "aria-expanded": "false",
      "aria-label": label, placeholder: open ? "Type a part of its title or number, or paste an address" : "Type a title to find it, or https://…" });
    const menu = h("ul", { class: "ed-suggest", role: "listbox", hidden: true });
    let hits = [], active = -1;
    const close = () => { if (open) return; menu.hidden = true; markActive(input, menu, -1); };
    const pick = (hit) => {
      if (hit) return choose(hit.key);
      const typed = input.value.trim().replace(/^@/, "");
      close();
      if (makeNew) return makeNew(typed, choose);
      load("source").then((x) => x.quickSource(typed, choose), (e) => failed("Could not open the panel", e));
    };
    const suggest = () => {
      const typed = input.value.trim();
      hits = findSources(S.sourceFiles || [], typed, typed ? 8 : open ? 50 : 5);
      if (canWrite && typed.length !== 1 && !at(typed)?.record) hits = [...hits, null];
      // Enter takes the first; without one, it keeps what was typed: a title or an address is a source too
      active = typed && (hits[0] || open) ? 0 : -1;
      menu.replaceChildren(...hits.map((r) => h("li", { role: "option", class: r ? null : "ed-create", onmousedown: (e) => { e.preventDefault(); pick(r); } },
        r ? [sourceName(r), h("small", {}, `@${r.key}`)] : [typed ? `+ New source "${typed.replace(/^@/, "")}"` : "+ New source", h("small", {}, "with a page of its own")])));
      menu.hidden = !hits.length;
      markActive(input, menu, active);
    };
    input.addEventListener("input", () => {
      const [, key, place] = /^\s*@([^\s,]+)\s*,\s*(\S.*)$/.exec(input.value) || []; // @en-13698-1, clause 3.1: typed as in an article
      if (key && at(`@${key}`)?.record) return choose(key, place);
      set(input.value); say(); suggest();
    });
    input.addEventListener("click", () => { if (!input.value) suggest(); }); // the project's own, to choose from
    input.addEventListener("blur", () => setTimeout(close, 100));
    input.addEventListener("keydown", (e) => {
      if (menu.hidden) { if (e.key === "ArrowDown" && !input.value) { e.preventDefault(); suggest(); } return; }
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && hits.length) {
        e.preventDefault();
        active = (active + (e.key === "ArrowDown" ? 1 : hits.length - (active < 0 ? 0 : 1))) % hits.length;
        markActive(input, menu, active);
      } else if (e.key === "Enter") { e.preventDefault(); if (active >= 0) pick(hits[active]); else close(); }
      else if (e.key === "Escape" && !open) { e.stopPropagation(); close(); }
    });
    say();
    box.replaceChildren(input, menu, said);
    if (open) suggest();
  }

  const x = at(src.value);
  if (x?.record) chosen(x); else find();
  return box;
}

/** The sources of a term, class, property or individual. An unchanged one stays as the file has it; a changed one is a link when it is a web address or one of the
 * project's sources. Without a source there is an empty box; it isn't a source, and not a change, until something is typed. quiet: only a button then, where the
 * term that a class models may say it already. */
export function sourceList(form, ro, key = "sources", { onchange = markDirty, quiet = false } = {}) {
  const what = key === "quotedFrom" ? "source it quotes" : "source";
  const box = h("div", { class: "ed-sources" });
  const row = (src, i) => {
    const entry = sourceEntry(src, { ro, label: `${what[0].toUpperCase()}${what.slice(1)} ${i + 1}`, onchange: () => {
      if (!form[key].includes(src)) form[key].push(src);
      more.hidden = remove.hidden = false;
      onchange();
    } });
    const remove = h("button", { class: "ed-btn link", type: "button", hidden: !form[key].includes(src), "aria-label": `Remove ${what} ${i + 1}`,
      onclick: () => { form[key].splice(form[key].indexOf(src), 1); draw(0); onchange(); } }, "Remove");
    return h("div", { class: "ed-source-row" }, entry, ro ? null : remove);
  };
  const more = h("button", { class: "ed-btn", type: "button", onclick: () => { form[key].push({ value: "", iri: false, lang: "" }); draw(form[key].length - 1); onchange(); } }, `+ Add ${what}`);
  const draw = (focus = -1) => {
    const blank = !ro && !quiet && key === "sources" && !form[key].length;
    box.replaceChildren(...(blank ? [{ value: "", iri: false, lang: "" }] : form[key]).map(row), ro ? "" : more);
    more.hidden = blank;
    if (focus >= 0) box.children[focus]?.querySelector("input")?.focus();
  };
  draw();
  return box;
}
