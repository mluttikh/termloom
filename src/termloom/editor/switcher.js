// The module switcher of the new layout: a button that names the module and opens a list to filter by typing
// (WAI-ARIA's combobox with a listbox), in place of the plain <select>. The select stays, hidden, and keeps the
// value: choosing sets it and sends its change event, so everything that listens to it works as before.

import { h } from "./ui.js";

/** The switcher for `select`; `describe(value)` says a little more about each (such as its number of terms).
 * Returns { el, sync }: sync() after the select's value is set by code. */
export function moduleSwitcher(select, { describe = () => "" } = {}) {
  const name = h("span", { class: "ed-switch-name" });
  const button = h("button", { type: "button", class: "ed-switch", id: "ed-module-btn", "aria-haspopup": "listbox", "aria-expanded": "false" },
    h("span", { class: "ed-switch-what" }, "Module"), name);
  const input = h("input", { type: "text", class: "ed-input", role: "combobox", "aria-autocomplete": "list", "aria-expanded": "true",
    "aria-controls": "ed-switch-list", "aria-label": "Find a module", placeholder: "Find a module…", autocomplete: "off" });
  const list = h("ul", { role: "listbox", id: "ed-switch-list", "aria-label": "Modules" });
  const pop = h("div", { class: "ed-switch-pop", hidden: true }, input, list);
  let shown = [], active = 0;

  const sync = () => { name.textContent = select.selectedOptions[0]?.textContent || ""; };
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    shown = [...select.options].filter((o) => !q || o.textContent.toLowerCase().includes(q) || o.value.toLowerCase().includes(q));
    active = Math.min(active, Math.max(0, shown.length - 1));
    list.replaceChildren(...shown.map((o, i) => h("li", { role: "option", id: `ed-switch-${o.value}`, "aria-selected": String(i === active),
      class: o.value === select.value ? "current" : "", onmousedown: (e) => { e.preventDefault(); choose(o); } },
    h("span", {}, o.textContent), describe(o.value) ? h("small", { class: "muted" }, describe(o.value)) : null)));
    if (!shown.length) list.append(h("li", { class: "muted", "aria-disabled": "true" }, "No module has that name."));
    if (shown[active]) input.setAttribute("aria-activedescendant", `ed-switch-${shown[active].value}`);
    else input.removeAttribute("aria-activedescendant");
    list.children[active]?.scrollIntoView({ block: "nearest" });
  };
  const open = () => {
    pop.hidden = false;
    button.setAttribute("aria-expanded", "true");
    input.value = "";
    active = Math.max(0, [...select.options].findIndex((o) => o.value === select.value));
    draw();
    input.focus();
  };
  const close = (focus = true) => {
    pop.hidden = true;
    button.setAttribute("aria-expanded", "false");
    if (focus) button.focus();
  };
  const choose = (o) => {
    close();
    if (o.value !== select.value) { select.value = o.value; select.dispatchEvent(new Event("change")); }
    sync();
  };
  button.addEventListener("click", () => (pop.hidden ? open() : close()));
  input.addEventListener("input", () => { active = 0; draw(); });
  input.addEventListener("keydown", (e) => {
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && shown.length) {
      e.preventDefault();
      active = (active + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length;
      draw();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (shown[active]) choose(shown[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation(); // closes the list, not what is behind it
      close();
    }
  });
  input.addEventListener("blur", () => setTimeout(() => { if (!pop.hidden && !pop.contains(document.activeElement)) close(false); }));
  sync();
  return { el: h("div", { class: "ed-switch-wrap" }, button, pop), sync };
}
