// The term picker on any web page: <script src="https://<the website>/assets/picker.js" defer></script>
// turns each <input data-termloom-picker> into a field to choose a term of the vocabulary. It loads the
// website's api/picker/<module>.json the first time someone types, finds terms as the editor's Finder does
// (picker.js), and puts the chosen term's IRI (or identifier) in a hidden field with the input's name, so
// the form sends it. Bundled as the website's assets/picker.js.
//
// On the input:
//   data-termloom-picker="shipping,party"  the modules to choose from (empty: all)
//   data-under="shipping-unit"             only terms below this one (an identifier or IRI)
//   data-group="load-carriers"             only the terms of this group of terms (an identifier or IRI); with
//                                          nothing typed, the down arrow lists them, in the group's order
//   data-lang="nl"                         the names to show (else the page's language, else the main one)
//   data-store="iri" | "id" | "name"       what the form sends (default: the IRI)
//   data-retired                           offer deprecated and withdrawn terms too
// A value already in the hidden field, or in the input as an IRI or identifier, shows as the term's name.
// When a term is chosen, the input fires "termloom-pick" (detail: the term) and the hidden field "change".
// window.termloom.picker(input, options) does the same from a script; window.termloom.find(text, options)
// gives the terms for a text.

import { pickerIndex, pickerFind, pickerList, groupTerms, resolve, describe, nameIn } from "./picker.js";

const SCRIPT = document.currentScript && document.currentScript.src;
const ROOT = SCRIPT ? new URL("../", SCRIPT).href : new URL("./", location.href).href;
const LIMIT = 8;
let ids = 0;

/** The site's api/index.json, once. */
let indexed = null;
const siteIndex = () => (indexed ||= fetch(ROOT + "api/index.json").then((r) => {
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return r.json();
}));

/** api/groups.json's groups, once. */
let grouped = null;
const siteGroups = () => (grouped ||= siteIndex().then((site) => (site.groups ? fetch(ROOT + site.groups).then((r) => {
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return r.json();
}) : { groups: [] })).then((d) => d.groups || []));

/** The picker's index for a group: its terms (in order) and the modules they are in, loaded. */
async function loadGroup(ref, modules) {
  const terms = groupTerms(await siteGroups(), ref);
  if (!terms) throw new Error(`There is no group of terms '${ref}'.`);
  const wanted = modules.length ? modules : [...new Set(terms.map((t) => t.module).filter(Boolean))].sort();
  const { ix, site } = await load(wanted.length ? wanted : modules);
  return { ix, site, members: terms.map((t) => t.iri) };
}

/** The picker's index for these modules (all, when none are named), once per set of modules. */
const loaded = new Map();
function load(modules) {
  const key = modules.join(",");
  if (!loaded.has(key)) {
    loaded.set(key, siteIndex().then(async (site) => {
      const paths = site.picker?.modules || {};
      const want = modules.length ? modules.filter((m) => paths[m]) : Object.keys(paths);
      const files = await Promise.all(want.map((m) => fetch(ROOT + paths[m]).then((r) => r.json())));
      return { ix: pickerIndex(files), site };
    }));
    loaded.get(key).catch(() => loaded.delete(key)); // try again next time
  }
  return loaded.get(key);
}

const STYLE = `
.tl-picker{position:relative;display:inline-block;width:var(--tl-picker-width,100%);max-width:100%}
.tl-picker>input{width:100%;box-sizing:border-box}
.tl-picker-list{position:absolute;z-index:1000;left:0;right:0;top:100%;margin:2px 0 0;padding:4px 0;list-style:none;
 background:var(--tl-picker-bg,#fff);color:var(--tl-picker-fg,#1f2430);border:1px solid var(--tl-picker-border,#c9ced8);
 border-radius:6px;box-shadow:0 6px 18px rgba(0,0,0,.12);max-height:22em;overflow:auto;font:inherit;font-size:.95em;text-align:left}
.tl-picker-list[hidden]{display:none}
.tl-picker-list li{padding:6px 10px;cursor:pointer;line-height:1.3}
.tl-picker-list li[aria-selected=true]{background:var(--tl-picker-active,#e8eefc)}
.tl-picker-name{font-weight:600}
.tl-picker-place,.tl-picker-why{color:var(--tl-picker-muted,#5b6374);font-size:.88em}
.tl-picker-def{display:block;color:var(--tl-picker-muted,#5b6374);font-size:.88em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tl-picker-list .tl-picker-note{cursor:default;color:var(--tl-picker-muted,#5b6374)}
.tl-picker-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
`;
function style() {
  if (document.getElementById("tl-picker-style")) return;
  const s = document.createElement("style");
  s.id = "tl-picker-style";
  s.textContent = STYLE;
  document.head.append(s);
}

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v === true ? "" : v);
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false && k !== "") e.append(k.nodeType ? k : String(k));
  return e;
}

/** The options of an input, from its data- attributes, over `given`. */
function optionsOf(input, given = {}) {
  const d = input.dataset;
  const list = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean);
  const pageLang = (input.closest("[lang]")?.getAttribute("lang") || "").split("-")[0];
  return {
    modules: given.modules || list(d.termloomPicker),
    under: given.under ?? d.under ?? "",
    group: given.group ?? d.group ?? "",
    lang: given.lang || d.lang || pageLang || "",
    store: given.store || d.store || "iri",
    retired: given.retired ?? ("retired" in d),
  };
}

/** Make `input` a term picker. Returns {input, hidden, value(), set(ref)}. */
export function picker(input, given = {}) {
  if (input._termloom) return input._termloom;
  style();
  const o = optionsOf(input, given);
  const id = `tl-picker-${++ids}`;
  const wrap = el("span", { class: "tl-picker" });
  input.replaceWith(wrap);
  // The form sends the hidden field: it takes the input's name; the input shows the term's name.
  const hidden = el("input", { type: "hidden", name: input.name || null, value: input.value || "" });
  input.removeAttribute("name");
  const list = el("ul", { class: "tl-picker-list", id: `${id}-list`, role: "listbox", hidden: true });
  const status = el("span", { class: "tl-picker-sr", role: "status", "aria-live": "polite" });
  wrap.append(input, hidden, list, status);
  Object.assign(input, { autocomplete: "off", spellcheck: false });
  // No password manager's icon in it (each has its own marker: LastPass, 1Password, Bitwarden, Dashlane).
  for (const [k, v] of [["data-lpignore", "true"], ["data-1p-ignore", ""], ["data-bwignore", ""], ["data-form-type", "other"]]) input.setAttribute(k, v);
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false");
  input.setAttribute("aria-controls", list.id);
  if (!input.placeholder) input.placeholder = "Type to find a term";

  let ix = null, members = null, hits = [], active = -1, chosen = null;
  const ready = () => (o.group ? loadGroup(o.group, o.modules) : load(o.modules)).then((r) => {
    ix = r.ix;
    members = r.members || null;
    return ix;
  });
  const stored = (t) => (o.store === "id" ? t.id : o.store === "name" ? t.name : t.iri);

  const close = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); active = -1; };
  const mark = (k) => {
    active = k;
    [...list.children].forEach((li, i) => li.setAttribute("aria-selected", i === k ? "true" : "false"));
    if (k >= 0 && list.children[k]) {
      input.setAttribute("aria-activedescendant", list.children[k].id);
      list.children[k].scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  };
  const pick = (t, quiet = false) => {
    chosen = t;
    input.value = t ? t.name : "";
    hidden.value = t ? stored(t) : "";
    input.setCustomValidity("");
    close();
    if (quiet) return;
    hidden.dispatchEvent(new Event("change", { bubbles: true }));
    input.dispatchEvent(new CustomEvent("termloom-pick", { bubbles: true, detail: t ? { ...t, page: t.page && ROOT + t.page } : null }));
  };
  const draw = () => {
    list.replaceChildren(...hits.map((t, i) => el("li", { id: `${id}-${i}`, role: "option", "aria-selected": "false" },
      el("span", { class: "tl-picker-name", lang: t.lang || null }, t.name),
      t.place ? el("span", { class: "tl-picker-place" }, ` · ${t.place}`) : null,
      t.instead ? el("span", { class: "tl-picker-why" }, ` · instead of ${t.instead}`) : t.why ? el("span", { class: "tl-picker-why" }, ` · ${t.why}`) : null,
      t.definition ? el("span", { class: "tl-picker-def" }, t.definition) : null)));
    if (!hits.length && input.value.trim()) list.append(el("li", { class: "tl-picker-note", role: "presentation" }, "No term found."));
    list.hidden = !list.children.length;
    input.setAttribute("aria-expanded", list.hidden ? "false" : "true");
    status.textContent = input.value.trim() || hits.length ? (hits.length ? `${hits.length} terms` : "No term found.") : "";
    mark(hits.length ? 0 : -1);
  };
  const search = async (all = false) => {
    const text = input.value;
    if (!text.trim() && !(all && o.group)) { hits = []; close(); return; }
    try { await ready(); } catch (e) {
      list.replaceChildren(el("li", { class: "tl-picker-note" }, "The vocabulary can't be loaded."));
      list.hidden = false;
      return;
    }
    if (text !== input.value) return; // typed on meanwhile
    hits = text.trim() ? pickerFind(ix, text, { lang: o.lang, modules: o.modules, under: o.under, members, retired: o.retired, limit: LIMIT })
      : pickerList(ix, members || [], { lang: o.lang, retired: o.retired });
    draw();
  };

  input.addEventListener("input", () => {
    if (chosen && input.value !== chosen.name) { chosen = null; hidden.value = ""; }
    search();
  });
  input.addEventListener("focus", () => { ready().catch(() => {}); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (list.hidden) { e.preventDefault(); search(true); return; }
      e.preventDefault();
      const n = hits.length;
      if (n) mark((active + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
    } else if (e.key === "Enter" && !list.hidden && active >= 0) {
      e.preventDefault();
      pick(hits[active]);
    } else if (e.key === "Escape" && !list.hidden) {
      e.preventDefault();
      close();
    }
  });
  list.addEventListener("mousedown", (e) => e.preventDefault()); // keep the focus in the input
  list.addEventListener("click", (e) => {
    const li = e.target.closest("li[role=option]");
    if (li) pick(hits[[...list.children].indexOf(li)]);
  });
  input.addEventListener("blur", () => {
    close();
    const text = input.value.trim();
    if (!text) { if (chosen || hidden.value) pick(null); return; }
    if (chosen) return;
    // Typed a name in full without choosing it: take it when it is the best and the only exact match.
    const exact = hits.filter((t) => t.name.toLowerCase() === text.toLowerCase());
    if (exact.length === 1) pick(exact[0]);
    else input.setCustomValidity("Choose a term from the list.");
  });

  // A value given in the page: show its name.
  const set = (ref) => ready().then(() => {
    const iri = resolve(ix, ref);
    const t = iri && ix.terms.get(iri);
    if (t) pick(describe(ix, t, o.lang), true);
    return !!t;
  });
  const start = hidden.value;
  if (start) { input.value = ""; set(start).then((ok) => { if (!ok) input.value = start; }).catch(() => { input.value = start; }); }

  input._termloom = { input, hidden, value: () => chosen, set, options: o };
  return input._termloom;
}

/** The terms for `text`, as the picker finds them (options as picker's). */
export async function find(text, given = {}) {
  const o = { modules: [], under: "", group: "", lang: "", retired: false, ...given };
  const { ix, members } = o.group ? await loadGroup(o.group, o.modules) : await load(o.modules);
  const hits = String(text || "").trim() ? pickerFind(ix, text, { ...o, members, limit: o.limit || LIMIT })
    : o.group ? pickerList(ix, members, { ...o, limit: o.limit || 50 }) : [];
  return hits.map((t) => ({ ...t, page: t.page && ROOT + t.page }));
}

/** The name of a term in a language, for showing a stored value elsewhere on a page. */
export async function name(ref, { lang = "", modules = [] } = {}) {
  const { ix } = await load(modules);
  const iri = resolve(ix, ref);
  return iri ? nameIn(ix, ix.terms.get(iri), lang)[0] : "";
}

function upgrade(root) {
  if (root.matches?.("input[data-termloom-picker]")) picker(root);
  root.querySelectorAll?.("input[data-termloom-picker]").forEach((i) => picker(i));
}

window.termloom = { ...(window.termloom || {}), picker, find, name, root: ROOT };
const go = () => {
  upgrade(document);
  // Inputs added later (by a framework): made pickers too.
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) upgrade(n); })
    .observe(document.body, { childList: true, subtree: true });
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
