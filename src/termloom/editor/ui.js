// Small helpers for building the editor's screens: elements, messages and copies of plain data.

import { iconSvg } from "./icons.js";

/** A form value as JSON, without empty texts and lists: an emptied field is no change. */
export const sameJson = (x) => JSON.stringify(x, (k, v) => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return v;
  return Object.fromEntries(Object.entries(v).filter(([, y]) => y !== "" && !(Array.isArray(y) && !y.length)));
});

export const $ = (sel) => document.querySelector(sel);

/** An element: h("a", { href, onclick }, "text", child, [more children, also in lists of lists]). */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (k in el && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : String(c));
  if ((tag === "input" && !NOT_TEXT.has(el.type)) || tag === "textarea") noFill(el);
  return el;
}

// Boxes that aren't for text; and the token box (a password), which a password manager may keep.
const NOT_TEXT = new Set(["password", "checkbox", "radio", "file", "hidden", "range", "color", "button", "submit"]);

/** Password managers leave the box alone: none of the editor's boxes is a sign-in, but a box called "name" or
 *  "id" in a form looks like one to them, and they put their icon in it (autocomplete="off" they ignore). Each
 *  has its own marker: LastPass, 1Password, Bitwarden, Dashlane. */
export function noFill(el) {
  el.setAttribute("data-lpignore", "true");
  el.setAttribute("data-1p-ignore", "");
  el.setAttribute("data-bwignore", "");
  el.setAttribute("data-form-type", "other");
  return el;
}

/** An icon before words (after them with end: true), such as the pencil of Edit. The words name the control,
 *  so screen readers skip the icon; never use one alone (but for copying: sourceHtml in page.js). The names are in scripts/vendor_js.py. */
export function icon(name, { end = false } = {}) {
  const t = document.createElement("template");
  t.innerHTML = iconSvg(name, end ? "icon icon-end" : "icon");
  return t.content.firstChild;
}

/** The icons the page's own HTML asks for (data-icon="search"), put before the words. */
export function placeIcons(root = document) {
  for (const el of root.querySelectorAll("[data-icon]")) if (!el.querySelector(":scope > .icon")) el.prepend(icon(el.dataset.icon));
}

/** Makes the icon in the corner of a file (page.js sourceHtml) work: a check mark for a moment, as on the website (app.js). */
export function wireCopy(root) {
  for (const btn of root.querySelectorAll(".copy-icon")) {
    const box = btn.parentElement.querySelector("pre"), said = btn.parentElement.querySelector(".copy-said");
    let timer = 0;
    const done = (yes) => { btn.classList.toggle("done", yes); said.textContent = yes ? "Copied" : ""; };
    btn.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(box.textContent); } catch {
        getSelection().selectAllChildren(box);
        toast("The browser didn't let it be copied. It is selected: copy it from there.");
        return;
      }
      done(true);
      clearTimeout(timer);
      timer = setTimeout(() => done(false), 2000);
    });
  }
}

export const clone = (x) => JSON.parse(JSON.stringify(x));

/** A short message at the bottom of the screen: at least five seconds, longer with an action (such as Undo),
 * paused while the pointer or focus is on it, and with a close button. Anything that must be acted on goes
 * in notice() instead. */
export function toast(text, { action = null, no = "", ms = no ? Infinity : action ? 10000 : 6000 } = {}) {
  const t = $("#ed-toast");
  const s = toast.state || (toast.state = { timer: 0, left: 0, start: 0, paused: false });
  const hide = () => { clearTimeout(s.timer); t.hidden = true; };
  const run = (wait) => { s.left = wait; s.start = Date.now(); clearTimeout(s.timer); if (wait < Infinity) s.timer = setTimeout(hide, wait); };
  if (!t.dataset.ready) { // once: pause while someone reads or uses it
    t.dataset.ready = "1";
    const pause = () => { if (s.paused) return; s.paused = true; clearTimeout(s.timer); s.left -= Date.now() - s.start; };
    const resume = () => {
      if (!s.paused || t.matches(":hover") || t.contains(document.activeElement)) return;
      s.paused = false;
      if (!t.hidden) run(Math.max(s.left, 2000));
    };
    t.addEventListener("mouseenter", pause);
    t.addEventListener("focusin", pause);
    t.addEventListener("mouseleave", resume);
    t.addEventListener("focusout", () => setTimeout(resume));
  }
  s.paused = false;
  t.replaceChildren(h("span", {}, text),
    action ? h("button", { type: "button", class: "ed-toast-action", onclick: () => { hide(); action.run(); } }, action.label) : "",
    no ? h("button", { type: "button", class: "ed-toast-no", onclick: hide }, no) : h("button", { type: "button", class: "ed-toast-close", "aria-label": "Close", onclick: hide }, "×"));
  t.classList.toggle("asks", !!no);
  t.hidden = false;
  run(Math.max(ms, 5000));
  const mine = t.firstElementChild;
  return () => { if (mine.isConnected) hide(); };
}

/** A message under the top bar that stays until the next one (text, or a list of elements). */
export function notice(text, error = false) {
  const n = $("#ed-notice");
  n.replaceChildren(...(Array.isArray(text) ? text : [text || ""]));
  n.className = "ed-notice" + (error ? " error" : "");
  n.setAttribute("role", error ? "alert" : "status");
  n.hidden = !text;
}

/** What went wrong, in plain words, for an error from saving, loading or GitHub: what to do about it rather
 * than a status code. The raw message is kept for "Details" (failed). */
export function plainError(e) {
  const raw = String((e && e.message) || e || "");
  if (e && e.name === "ConflictError") return raw; // already written for people (backends.js)
  if (e instanceof TypeError && /fetch|network|load failed/i.test(raw)) return "The connection failed. Check your internet connection and try again.";
  const status = e && e.status;
  if (status === 401) return "Your sign-in has expired. Sign in again; your changes are kept.";
  if (status === 403 && /rate limit/i.test(raw)) return "GitHub is limiting requests for a while. Wait a few minutes and try again.";
  if (status === 403 && (e.needs || /personal access token/i.test(raw))) {
    return `Your token isn't allowed to do this${e.needs ? `: it needs the permission ${e.needs}` : ""}. On GitHub, edit the token and give it that permission, then sign in again.`;
  }
  if (status === 403) return "Your account isn't allowed to do this here. Ask a maintainer for access.";
  if (status === 404) return "It wasn't found: it may have been moved or deleted. Reload the editor and try again.";
  if (status === 422) return "GitHub didn't accept the change. Reload the editor and try again.";
  if (status >= 500) return "The server had a problem. Try again in a minute.";
  return raw;
}

/** notice() for a failure: "<what>. <plainError>", with the raw message under Details when it says more. */
export function failed(what, e) {
  const plain = plainError(e);
  const raw = String((e && e.message) || e || "");
  const parts = [`${what}. ${plain}`];
  if (raw && raw !== plain) parts.push(" ", h("details", { class: "ed-details" }, h("summary", {}, "Details"), h("code", {}, raw)));
  notice(parts, true);
}

/** "3 March 2026", or "today" / "yesterday". */
export function day(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return "";
  const today = new Date();
  const same = (a, b) => a.toDateString() === b.toDateString();
  if (same(d, today)) return "today";
  if (same(d, new Date(today.getTime() - 864e5))) return "yesterday";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

/** The combobox pattern (WAI-ARIA APG): the input stays focused while the arrow keys move through the list,
 * so a screen reader is told which option is current through aria-activedescendant. Call it after the list
 * is drawn and whenever the current option changes; -1 for none. */
let listboxes = 0;
export function markActive(input, list, active) {
  if (!list.id) list.id = `ed-listbox-${++listboxes}`;
  input.setAttribute("aria-controls", list.id);
  const options = [...list.children].filter((li) => li.getAttribute("role") === "option");
  options.forEach((li, n) => {
    if (!li.id) li.id = `${list.id}-${n}`;
    li.setAttribute("aria-selected", String(n === active));
    li.classList.toggle("active", n === active);
  });
  const current = options[active];
  if (current && !list.hidden) input.setAttribute("aria-activedescendant", current.id);
  else input.removeAttribute("aria-activedescendant");
  input.setAttribute("aria-expanded", String(!list.hidden && options.length > 0));
}

// The theme in use: the one chosen with the theme switch (index.html's script), or the computer's.
export function darkTheme() {
  const chosen = document.documentElement.getAttribute("data-theme");
  return chosen ? chosen === "dark" : typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
}

/** The key of the shortcuts, as it is called on this computer: ⌘K or Ctrl+K. */
export const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
export const MOD = MAC ? "⌘" : "Ctrl+";
