// The sidebar in a narrow window: beside the page there is no room for it, and above the page it would push what
// you came for out of view. So it is a panel over the page, which the button with the module's name opens, first in
// the top bar. Picking something in it closes it, and so do Escape and a click beside it; the module, the tabs and the filter keep it open.

import { $, h } from "./ui.js";

/** Too narrow for the sidebar beside the page (editor.css, the same width). */
const narrow = () => window.matchMedia("(max-width: 760px)");
let shown = () => {}; // draws the tree again: while it wasn't shown it had no height and no place

const isOpen = () => document.body.classList.contains("ed-side-open");

/** Open the panel, with the focus on `to`, or on the open item, or the first one. In a wide window the sidebar is
 * always there: only `to` gets the focus. */
export function openSidebar(to = null) {
  if (narrow().matches) {
    document.body.classList.add("ed-side-open");
    $("#ed-browse").setAttribute("aria-expanded", "true");
    shown();
    to = to || $("#ed-tree a.current") || $("#ed-tree a") || $("#ed-search");
  }
  if (to) to.focus();
}

/** Close it; the focus goes to `to`, unless it is somewhere else already. */
function closeSidebar(to = null) {
  if (!isOpen()) return;
  document.body.classList.remove("ed-side-open");
  $("#ed-browse").setAttribute("aria-expanded", "false");
  if (to) to.focus({ preventScroll: true });
}

/** `redraw`: draws the tree with the open item in view. */
export function setupSidebar(redraw) {
  shown = redraw;
  const side = $(".ed-side"), button = $("#ed-browse"), content = $("#ed-content");
  content.tabIndex = -1; // where the focus goes when you picked something
  side.after(h("div", { class: "ed-side-back", onclick: () => closeSidebar(button) }));
  button.addEventListener("click", () => (isOpen() ? closeSidebar() : openSidebar()));
  side.addEventListener("click", (e) => { if (e.target.closest("#ed-tree a, .ed-side-actions button")) closeSidebar(document.querySelector("dialog[open]") ? null : content); });
  const escape = (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || !isOpen()) return;
    if (e.target.id === "ed-search" && e.target.value) return; // empties the filter first
    e.preventDefault();
    closeSidebar(button);
  };
  side.addEventListener("keydown", escape);
  button.addEventListener("keydown", escape);
  // Tabbed out of it, or a dialog opened: it doesn't stay in front of where you are.
  side.addEventListener("focusout", (e) => { if (e.relatedTarget && e.relatedTarget !== button && !side.contains(e.relatedTarget)) closeSidebar(); });
  narrow().addEventListener("change", () => closeSidebar());
}
