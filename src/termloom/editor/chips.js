// Several values in one control: a chip each.

import { markDirty } from "./formview.js";
import { langName } from "./state.js";
import { h } from "./ui.js";

/** The names of `form[key]` in one language, as chips. */
export function chips(form, lang, ro, key = "synonyms", what = "Other names") {
  return chipList((form[key] ||= {})[lang] ||= [], { ro, label: `${what} (${langName(lang)})` });
}

/** One control for several values, everywhere: a chip each, added with Enter (or ; or ,), removed with its × or
 * Backspace; a pasted text is split at `split`. `list` is changed in place, then `onchange` runs (markDirty, for the open
 * form). `tidy` turns what was typed into the value to keep, or "" with `invalid` saying why it can't be kept (it stays
 * in the box).
 * @param {string[]} list
 * @param {{ro?: boolean, label?: string, placeholder?: string, onchange?: () => void, tidy?: (v: string) => string, invalid?: string, split?: RegExp}} [options] */
export function chipList(list, { ro = false, label, placeholder = "Type a name and press Enter", onchange = markDirty, tidy = (v) => v, invalid = "", split = /;/ } = {}) {
  const box = h("div", { class: "ed-chips" });
  const why = h("span", { class: "ed-chip-why", role: "status" });
  const input = h("input", { type: "text", disabled: ro, placeholder: list.length ? "" : placeholder, "aria-label": label, autocomplete: "off",
    onkeydown: (e) => {
      if ((e.key === "Enter" || e.key === ";" || e.key === ",") && input.value.trim()) {
        e.preventDefault();
        add(input.value);
      } else if (e.key === "Backspace" && !input.value && list.length) {
        list.pop();
        draw();
        onchange();
      }
    },
    oninput: () => { if (why.textContent) { why.textContent = ""; input.removeAttribute("aria-invalid"); } },
    onblur: () => { if (input.value.trim()) add(input.value, false); } });
  function add(v, focus = true) {
    const bad = [];
    for (const part of v.split(split).map((x) => x.trim()).filter(Boolean)) {
      const value = tidy(part);
      if (!value) bad.push(part);
      else if (!list.includes(value)) list.push(value);
    }
    input.value = bad.join("; ");
    why.textContent = bad.length ? `${bad.join(", ")}: ${invalid}` : "";
    if (bad.length) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
    draw();
    onchange();
    if (focus) input.focus();
  }
  function draw() {
    input.placeholder = list.length ? "" : placeholder;
    box.replaceChildren(...list.map((s, i) => h("span", { class: "ed-chip" }, s,
      ro ? null : h("button", { type: "button", "aria-label": `Remove ${s}`, onclick: () => { list.splice(i, 1); draw(); onchange(); } }, "×"))), input, why);
  }
  draw();
  return box;
}
