// The sources of a term in its form: one row each, a text, a web address or one of the project's sources (@name, place), which can
// be found by typing a part of its title, or made on the spot.

import { load } from "./loading.js";
import { markDirty } from "./formview.js";
import { hashOfSource } from "./nav.js";
import { findSources } from "./sourceedit.js";
import { citationText, sourceAt, sourceIri, sourceName, typedSource } from "./sourcefiles.js";
import { canWrite, S } from "./state.js";
import { failed, h, markActive } from "./ui.js";

export const SOURCES_HINT = "Where does this come from? A standard, a contract, a web page, or what somebody told you. Type a part of its title, or paste a web address.";

/** An unchanged one stays as the file has it; a changed one is a link when it is a web address or one of the project's sources.
 * Without a source there is an empty box to type in; it isn't a source, and not a change, until something is typed. */
export function sourceList(form, ro, key = "sources", { onchange = markDirty } = {}) {
  const what = key === "quotedFrom" ? "source it quotes" : "source";
  const box = h("div", { class: "ed-sources" });
  const row = (src, i) => {
    const said = h("span", { class: "ed-hint ed-source-said" });
    const say = () => {
      const at = sourceAt(S, sourceIri(S, src.value)), r = at && at.record;
      said.replaceChildren(...(r ? [h("a", { href: hashOfSource(r.key), title: "Open this source" }, citationText(r, S.defaultLanguage)), at.place ? `, ${at.place}` : ""] : at ? [`There is no source "${at.key}" yet.`] : []));
      said.hidden = !at;
    };
    const change = (value) => {
      if (!form[key].includes(src)) form[key].push(src);
      src.value = value; src.iri = typedSource(S, value).iri; say(); more.hidden = remove.hidden = false; onchange();
    };
    const input = h("input", { class: "ed-input", value: src.value, disabled: ro, name: "source", autocomplete: "off", role: "combobox", "aria-autocomplete": "list", "aria-expanded": "false",
      "aria-label": `${what[0].toUpperCase()}${what.slice(1)} ${i + 1}`, placeholder: "Type a title to find it, or https://…" });
    const menu = h("ul", { class: "ed-suggest", role: "listbox", hidden: true });
    let hits = [], active = 0;
    const close = () => { menu.hidden = true; markActive(input, menu, -1); };
    const choose = (name) => { input.value = `@${name}`; close(); change(input.value); input.focus(); };
    const pick = (hit) => {
      if (hit !== null) return choose(hit.key);
      const typed = input.value.trim().replace(/^@/, "");
      close();
      load("source").then((x) => x.quickSource(typed, choose), (e) => failed("Could not open the panel", e));
    };
    const suggest = () => {
      const typed = input.value.trim(), chosen = sourceAt(S, sourceIri(S, typed));
      hits = !typed ? findSources(S.sourceFiles || [], "", 5) : (chosen && (chosen.record || chosen.place)) ? [] : /^https?:/i.test(typed) ? [] : findSources(S.sourceFiles || [], typed);
      if (typed.length > 2 && !(chosen && (chosen.record || chosen.place)) && canWrite) hits = [...hits, null];
      active = 0;
      menu.replaceChildren(...hits.map((r) => h("li", { role: "option", class: r ? null : "ed-create", onmousedown: (e) => { e.preventDefault(); pick(r); } },
        r ? [sourceName(r), h("small", {}, `@${r.key}`)] : [`+ New source "${typed.replace(/^@/, "")}"`, h("small", {}, "with a page of its own")])));
      menu.hidden = !hits.length;
      if (!typed || hits[0] === null) active = -1; // Enter keeps what was typed: a title or an address is a source too
      markActive(input, menu, active);
    };
    input.addEventListener("input", () => { change(input.value); suggest(); });
    input.addEventListener("click", () => { if (!input.value) suggest(); }); // the project's own, to choose from
    input.addEventListener("blur", () => setTimeout(close, 100));
    input.addEventListener("keydown", (e) => {
      if (menu.hidden) { if (e.key === "ArrowDown" && !input.value) { e.preventDefault(); suggest(); } return; }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); active = (active + (e.key === "ArrowDown" ? 1 : hits.length - (active < 0 ? 0 : 1))) % hits.length; markActive(input, menu, active); }
      else if (e.key === "Enter") { e.preventDefault(); if (active >= 0) pick(hits[active]); else close(); }
      else if (e.key === "Escape") { e.stopPropagation(); close(); }
    });
    say();
    const remove = h("button", { class: "ed-btn link", type: "button", hidden: !form[key].includes(src), "aria-label": `Remove ${what} ${i + 1}`,
      onclick: () => { form[key].splice(form[key].indexOf(src), 1); draw(0); onchange(); } }, "Remove");
    return h("div", { class: "ed-source-row" }, h("div", { class: "ed-source-box" }, input, menu, said), ro ? null : remove);
  };
  const more = h("button", { class: "ed-btn", type: "button", onclick: () => { form[key].push({ value: "", iri: false, lang: "" }); draw(form[key].length - 1); onchange(); } }, `+ Add ${what}`);
  const draw = (focus = -1) => {
    const blank = !ro && key === "sources" && !form[key].length;
    box.replaceChildren(...(blank ? [{ value: "", iri: false, lang: "" }] : form[key]).map(row), ro ? "" : more);
    more.hidden = blank;
    if (focus >= 0) box.querySelectorAll("input[name=source]")[focus]?.focus();
  };
  draw();
  return box;
}
