// The sidebar: its tree (tree.js), its tabs, and the module it shows.

import { articleRows, drawArticleRow } from "./articleparts.js";
import { reason } from "./find.js";
import { load, loaded } from "./loading.js";
import { itemHref, readingKey, renderTree } from "./nav.js";
import { KIND_NAMES } from "./ontology.js";
import { compact } from "./prefs.js";
import { canWrite, changed, editor, feedback, hasOntology, module, moduleTitle, O, S, setState, side,
  V } from "./state.js";
import { countBelow, treeRows, VirtualList } from "./tree.js";
import { $, h } from "./ui.js";

let switcher = null; // the module switcher (switcher.js), which app.js makes
export const setSwitcher = (x) => { switcher = x; };

/** The number of open feedback items, as a badge for the trees. */
export function feedbackBadge(iriValue) {
  const n = feedback && feedback.has(iriValue) ? feedback.get(iriValue).length : 0;
  return n ? h("span", { class: "ed-badge", title: `${n} open feedback` }, String(n)) : null;
}

export function setModule(id) {
  if (!S.modules.some((m) => m.id === id) || module === id) { renderTree(); return; }
  setState({ module: id });
  $("#ed-module").value = id;
  $("#ed-browse-module").textContent = moduleTitle(id);
  switcher?.sync();
  $("#ed-tab-onto").hidden = !hasOntology(id);
  renderTree();
}

// -- sidebar tree ---------------------------------------------------------------------------------

const collapsed = new Set(); // branches closed by hand (all are open at first)
let tree = null; // the VirtualList in the sidebar
/** The entity open in a form or in Read mode, which the tree marks. */
const openKey = () => (side === "sources" ? loaded("source")?.openSourceRow() : editor ? editor.form && editor.form.iri : readingKey());
let treeCurrent = null; // the item the tree showed as open last time, to scroll to it once
/** Draw the tree and scroll to the open item, when the sidebar opens. */
export function showCurrent() {
  treeCurrent = null;
  drawTree();
}

/** The parents of `v` in the sidebar's hierarchy (broader terms, or broader classes). */
const parentsIn = (v) => (side === "ontology" ? O.items.get(v)?.parents || [] : V.terms.get(v)?.broader || []);

/** Open the branches above `v`, so it shows in the tree. */
function openAbove(v) {
  const seen = new Set();
  const stack = [...parentsIn(v)];
  while (stack.length) {
    const p = stack.pop();
    if (seen.has(p)) continue;
    seen.add(p);
    collapsed.delete(p);
    stack.push(...parentsIn(p));
  }
}

/** The sidebar ends at the bottom of the window, so its foot is always in view and keeps the tree out of the corner
 * where the browser shows a hovered link's address. A notice above it moves it down until the page scrolls, so its
 * height follows where it starts. */
export function fitSidebar() {
  const box = $(".ed-side");
  let queued = false;
  const fit = () => {
    queued = false;
    document.body.style.setProperty("--top-h", `${$(".ed-top").offsetHeight}px`);
    box.style.setProperty("--side-height", `${Math.max(0, Math.round(innerHeight - Math.max(0, box.getBoundingClientRect().top) - ($("#ed-statusbar").offsetHeight || 0)))}px`);
  };
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(fit); } };
  window.addEventListener("scroll", later, { passive: true });
  window.addEventListener("resize", later);
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(later).observe($("#ed-notice"));
  fit();
}

/** The sidebar: the module's hierarchy, or the search hits; only the rows in view are drawn (tree.js). */
export function drawTree() {
  const box = $("#ed-tree");
  const rowHeight = compact() ? 22 : 26;
  if (!tree || tree.box !== box || tree.rowHeight !== rowHeight) {
    tree = new VirtualList(box, { rowHeight, draw: drawTreeRow });
    box.setAttribute("role", "tree");
    box.addEventListener("keydown", treeKeys);
  }
  const current = openKey();
  if (current && current !== treeCurrent) openAbove(current);
  const rows = side === "ontology" ? ontologyRows() : side === "articles" ? articleRows(module, $("#ed-search").value) : side === "sources" ? sourceRows() : termRows();
  const at = current && current !== treeCurrent ? rows.findIndex((r) => r.v === current && !r.again) : -1;
  treeCurrent = current;
  tree.show(rows, at);
  $("#ed-tree-foot").textContent = treeFoot(rows);
}

/** The words under the tree: how many it holds in this module, or how many the filter found, and how many changed. */
function treeFoot(rows) {
  const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  if ($("#ed-search").value.trim()) return count(rows.filter((r) => r.v).length, "found", "found");
  let parts, changes;
  if (side === "ontology") {
    const classes = O.classes(module), props = O.properties(module), inds = O.individuals(module);
    parts = [count(classes.length, "class", "classes"), count(props.length, "property", "properties"), inds.length ? count(inds.length, "individual") : ""];
    changes = [...classes, ...props, ...inds].filter((i) => changed.has(i.path)).length;
  } else if (side === "articles") {
    const shown = rows.filter((r) => r.kind === "article");
    parts = [count(shown.length, "article")];
    changes = shown.filter((r) => r.changed).length;
  } else if (side === "sources") {
    const shown = rows.filter((r) => r.kind === "source");
    parts = [count(shown.length, "source")];
    changes = shown.filter((r) => r.changed).length;
  } else {
    const terms = [...V.terms.values()].filter((t) => t.module === module);
    parts = [count(terms.length, "term")];
    changes = terms.filter((t) => changed.has(t.path)).length;
  }
  return [...parts, changes ? `${changes} changed` : ""].filter(Boolean).join(" · ");
}

const toggle = (v) => { collapsed.has(v) ? collapsed.delete(v) : collapsed.add(v); renderTree(); };
const isOpen = (v) => !collapsed.has(v);

/** The sources, from the screen that lists them (sourceview.js); it loads when the tab is first opened.
 * @returns {any[]} */
function sourceRows() {
  const screen = loaded("source");
  if (screen) return screen.sourceRows(module, $("#ed-search").value);
  load("source").then(renderTree, () => {});
  return [{ note: "Loading…" }];
}

/** @returns {any[]} */
function termRows() {
  const q = $("#ed-search").value;
  if (q.trim()) {
    const hits = V.find(q, 200);
    return hits.length ? hits.map((x) => ({ v: x.key, depth: 0, kind: "term", sub: [moduleTitle(V.terms.get(x.key).module), reason(x)].filter(Boolean).join(", ") }))
      : [{ note: "No terms found.", action: canWrite ? { label: `Add "${q.trim()}"`, href: `#new=${module}&name=${encodeURIComponent(q.trim())}` } : null }];
  }
  const inModule = (k) => V.terms.get(k)?.module === module;
  /** @type {any[]} */
  const rows = treeRows(V.roots(module), (v) => V.childrenOf(v).filter(inModule), isOpen);
  for (const r of rows) r.kind = "term";
  return rows.length ? rows : [{ note: "No terms yet.", action: canWrite ? { label: "Add the first", href: `#new=${module}` } : null }];
}

/** @returns {any[]} */
function ontologyRows() {
  const q = $("#ed-search").value;
  if (q.trim()) {
    const hits = O.find(q, { limit: 200, external: false });
    return hits.length ? hits.map((x) => ({ v: x.key, depth: 0, kind: O.items.get(x.key).kind, sub: [KIND_NAMES[O.items.get(x.key).kind], moduleTitle(O.items.get(x.key).module), reason(x)].filter(Boolean).join(", ") }))
      : [{ note: "Nothing found." }];
  }
  const inModule = (k) => O.items.get(k)?.module === module;
  /** @type {any[]} */
  const classes = treeRows(O.roots(module), (v) => O.subclassesOf(v).filter(inModule), isOpen);
  for (const r of classes) r.kind = "class";
  const props = O.sorted(O.properties(module).map((p) => p.iri)).map((v) => ({ v, depth: 0, kind: "property", sub: KIND_NAMES[O.items.get(v).kind].toLowerCase() }));
  const inds = O.sorted(O.individuals(module).map((p) => p.iri)).map((v) => ({ v, depth: 0, kind: "individual", sub: O.items.get(v).types.map((t) => O.name(t)).join(", ") }));
  return [{ head: "Classes" }, ...(classes.length ? classes : [{ note: "No classes yet." }]),
    { head: "Properties" }, ...(props.length ? props : [{ note: "No properties yet." }]),
    ...(inds.length ? [{ head: "Individuals" }, ...inds] : [])];
}

function drawTreeRow(r) {
  if (r.head) return h("div", { class: "ed-row ed-tree-head", role: "presentation" }, r.head);
  if (r.note) return h("div", { class: "ed-row muted small", role: "presentation" }, r.note, // an empty list offers the next step
    r.action ? [" ", h("a", { href: r.action.href, class: "ed-row-action" }, r.action.label)] : "");
  if (r.kind === "article") return drawArticleRow(r, !!(editor && editor.form && editor.form.iri === r.v));
  if (r.kind === "source") return loaded("source").drawSourceRow(r, openKey() === r.v);
  const onto = r.kind !== "term";
  const item = onto ? O.items.get(r.v) : V.terms.get(r.v);
  const current = openKey() === r.v;
  const cls = [current ? "current" : "", item && changed.has(item.path) ? "changed" : ""].join(" ").trim();
  const name = onto ? O.name(r.v) : V.label(r.v);
  const href = onto ? itemHref(r.v) : `#term=${encodeURIComponent(item.id)}`;
  const below = r.kids ? countBelow(r.v, (k) => (onto ? O.subclassesOf(k) : V.childrenOf(k)).filter((x) => (onto ? O.items : V.terms).get(x)?.module === module)) : 0;
  const again = r.again ? `Also under another broader ${onto ? "class" : "term"}; its narrower ones are shown at its first place.` : null;
  return h("div", { class: ["ed-row", item?.status === "deprecated" ? "deprecated" : "", r.again ? "again" : ""].join(" ").trim(),
    role: "treeitem", "aria-level": String(r.depth + 1), "aria-expanded": r.kids ? String(r.open) : null, "aria-selected": String(current),
    style: `padding-left: ${r.depth * 14 + 16}px` },
  r.kids ? h("button", { class: "twisty", type: "button", tabindex: "-1", "aria-label": r.open ? "Collapse" : "Expand", onclick: () => toggle(r.v) }, r.open ? "▼" : "▶") : null,
  h("a", { href, class: cls || null, title: again || item?.definition || null }, name),
  item?.status === "draft" ? h("span", { class: "draft" }, "draft") : null,
  below ? h("small", { class: "muted ed-below", title: `${below} below, at every level` }, String(below)) : null,
  feedbackBadge(r.v),
  r.sub ? h("small", { class: "muted" }, ` · ${r.sub}`) : null);
}

/** Arrow keys in the tree: up and down move, right opens a branch, left closes it or goes to the parent. */
function treeKeys(e) {
  const row = e.target.closest("[data-row]");
  if (!row || e.altKey || e.metaKey || e.ctrlKey) return;
  const i = Number(row.dataset.row), rows = tree.rows, r = rows[i];
  const step = (d) => { for (let j = i + d; j >= 0 && j < rows.length; j += d) if (rows[j].v) return tree.focusRow(j); };
  const go2 = (j) => { e.preventDefault(); if (j >= 0) tree.focusRow(j); };
  if (e.key === "ArrowDown") { e.preventDefault(); step(1); }
  else if (e.key === "ArrowUp") { e.preventDefault(); step(-1); }
  else if (e.key === "Home") go2(rows.findIndex((x) => x.v));
  else if (e.key === "End") go2(rows.findLastIndex((x) => x.v));
  else if (e.key === "ArrowRight" && r.kids) {
    e.preventDefault();
    if (!r.open) { toggle(r.v); tree.focusRow(i); } else step(1);
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    if (r.open) { toggle(r.v); tree.focusRow(i); return; }
    for (let j = i - 1; j >= 0; j--) if (rows[j].v && rows[j].depth < r.depth) return tree.focusRow(j);
  }
}

const TABS = { terms: ["ed-tab-terms", "ed-new"], ontology: ["ed-tab-onto", "ed-new-class", "ed-new-property"], articles: ["ed-tab-articles", "ed-new-article"],
  sources: ["ed-tab-sources", "ed-new-source"] };
export function setSide(s) {
  setState({ side: s });
  for (const [name, [tab, ...buttons]] of Object.entries(TABS)) {
    $("#" + tab).classList.toggle("on", s === name);
    $("#" + tab).setAttribute("aria-pressed", String(s === name)); // switches, not tabs: each opens a page
    for (const id of buttons) $("#" + id).hidden = s !== name;
  }
  $("#ed-search").placeholder = "Filter this tree…"; // finding anything is the box in the top bar
}
