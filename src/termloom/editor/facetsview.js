// The list of terms, classes and properties that filters choose (facets.js), and the views saved from it.

import { later } from "./termactions.js";
import { currentRows, loadRules, projectChecks, ruleMeaning } from "./checking.js";
import { facetCounts, FACETS, filterRows, queryOrder, readView, VALUE_NAMES, viewKind, viewPath,
  viewText } from "./facets.js";
import { facetHash, itemHref, renderTree } from "./nav.js";
import { closeButton, dialog } from "./parts.js";
import { refreshChanges } from "./saving.js";
import { B, canWrite, checksRun, lastHash, moduleTitle, O, S, setState, V, views } from "./state.js";
import { VirtualList } from "./tree.js";
import { $, h, toast } from "./ui.js";

export function drawSavedViews(box, rows) {
  /** @type {[string, any][]} */
  const all = [...views].map(([path, text]) => [path, readView(text)]);
  const list = all.filter(([, v]) => v)
    .sort((a, b) => a[1].title.localeCompare(b[1].title));
  if (!list.length) return box.replaceChildren();
  box.replaceChildren(h("h2", {}, "Saved views"), h("ul", { class: "ed-views" }, list.map(([path, v]) => {
    const kind = viewKind(v);
    const n = kind === "table" ? filterRows(rows, v.filters, queryOrder(V, O, v.query)).length : "picture";
    return h("li", {}, h("a", { href: `#view=${encodeURIComponent(path)}` }, v.title), h("small", { class: "muted" }, ` · ${n}`),
      v.description ? h("small", { class: "muted" }, ` · ${v.description}`) : null);
  })));
}

const KIND_WORDS = { term: "term", class: "class", object: "relationship", datatype: "value", annotation: "annotation", property: "property", individual: "individual" };

/** The Facet table: every term, class, property and individual, filtered by facets and text. `state`:
 * {title, filters, query, sort, view (the saved view's path)}. */
export function renderFacets(state) {
  renderTree();
  const at = lastHash;
  const st = { title: state.title || "", filters: state.filters || {}, query: state.query || "", sort: state.sort || "name", view: state.view || "" };
  let issues = checksRun && checksRun.version === V.version && checksRun.done !== undefined ? checksRun.done : null;
  const valueName = (facet, v) => (facet === "module" ? moduleTitle(v) : facet === "rule" ? v : (VALUE_NAMES[facet] || {})[v] || v);
  const head = h("h1", {}, st.title || "Find and filter");
  const sub = h("p", { class: "ed-sub" });
  const query = h("input", { class: "ed-input", type: "search", value: st.query, placeholder: "Narrow down: a name, other name, identifier or words of a definition", "aria-label": "Narrow down by text" });
  const sort = h("select", { class: "ed-input ed-sort", "aria-label": "Sort by" },
    [["name", "Sort by name"], ["kind", "by kind"], ["module", "by module"], ["status", "by status"], ["severity", "by problems"]]
      .map(([k, t]) => h("option", { value: k, selected: k === st.sort }, t)));
  const side = h("aside", { class: "ed-facets", "aria-label": "Filters" });
  const body = h("div", { class: "ed-ftable-body", tabindex: "-1" });
  const list = new VirtualList(body, { rowHeight: 34, draw: drawFacetRow });
  const ticks = canWrite && !!B, ticked = new Set(); // what is chosen, to move or to add to a group
  let shownKeys = [];
  const tickAll = h("input", { type: "checkbox", "aria-label": "Choose everything in the list",
    onchange: () => { for (const k of shownKeys) tickAll.checked ? ticked.add(k) : ticked.delete(k); draw(); } });
  const actions = h("div", { class: "ed-ftable-actions" });
  $("#ed-content").replaceChildren(h("div", { class: `ed-ftable${ticks ? " ticks" : ""}` }, head, sub,
    h("div", { class: "ed-ftable-tools" }, query, sort), actions,
    h("div", { class: "ed-ftable-main" }, side, h("div", { class: "ed-ftable-grid", role: "table", "aria-label": "Results" },
      h("div", { class: "ed-frow ed-fhead", role: "row" }, ticks ? h("span", { role: "columnheader" }, tickAll) : null, ["Name", "Kind", "Module", "Status", "Problems", "Definition"].map((c) => h("span", { role: "columnheader" }, c))),
      body))));

  function drawFacetRow(r) {
    const onto = r.kind !== "term";
    const href = onto ? itemHref(r.key) : `#term=${encodeURIComponent(V.terms.get(r.key)?.id || "")}`;
    const worst = r.problems.find((p) => p.severity === r.severity);
    return h("div", { class: "ed-frow", role: "row" },
      ticks ? h("span", { role: "cell" }, h("input", { type: "checkbox", checked: ticked.has(r.key), "aria-label": `Choose ${r.name}${r.kind === "term" ? "" : ` (${KIND_WORDS[r.kind] || r.kind})`}`,
        onchange: (e) => { e.target.checked ? ticked.add(r.key) : ticked.delete(r.key); drawActions(); } })) : null,
      h("span", { role: "cell" }, h("a", { href }, r.name), r.changed ? h("span", { class: "ed-dot", title: "Changed" }, "●") : null, r.feedback ? h("span", { class: "ed-badge", title: `${r.feedback} open feedback` }, String(r.feedback)) : null),
      h("span", { role: "cell", class: "muted" }, KIND_WORDS[r.kind] || r.kind),
      h("span", { role: "cell", class: "muted" }, moduleTitle(r.module)),
      h("span", { role: "cell", class: r.status === "draft" ? "muted" : null }, r.status),
      h("span", { role: "cell", title: r.problems.map((p) => p.message).join("\n") || null },
        r.problems.length ? h("span", { class: `ed-sev ${r.severity}` }, `${r.problems.length} ${r.problems.length === 1 ? VALUE_NAMES.severity[r.severity].replace(/s$/, "") : VALUE_NAMES.severity[r.severity]}`) : "",
        worst ? h("small", { class: "muted" }, ` ${worst.rule}`) : null),
      h("span", { role: "cell", class: "ed-fdef", title: r.definition || null }, r.definition === null ? "" : r.definition || h("em", { class: "muted" }, "none")));
  }

  function save(replace) {
    history.replaceState(null, "", "#" + facetHash({ ...st, view: st.view || undefined }));
    setState({ lastHash: location.hash.slice(1) });
    if (replace !== false) draw();
  }

  function toggle(facet, value, on) {
    const now = new Set(st.filters[facet] || []);
    on ? now.add(value) : now.delete(value);
    if (now.size) st.filters[facet] = [...now]; else delete st.filters[facet];
    save();
  }

  function draw() {
    const rows = currentRows(issues);
    const order = queryOrder(V, O, st.query);
    const shown = filterRows(rows, st.filters, order, st.sort);
    const counts = facetCounts(rows, st.filters, order);
    const active = Object.values(st.filters).reduce((n, v) => n + v.length, 0);
    sub.replaceChildren(`${shown.length} of ${rows.length}`, issues === null ? " · checking for problems…" : "",
      ...(active || st.query ? [" · ", h("button", { class: "ed-btn link", type: "button", onclick: () => { st.filters = {}; st.query = ""; query.value = ""; save(); } }, "Clear the filters")] : []));
    side.replaceChildren(...FACETS.map((f) => {
      const m = counts[f.key];
      const chosen = new Set(st.filters[f.key] || []);
      const vals = [...new Set([...(f.values || []).filter((v) => m.has(v)), ...[...m.keys()].sort((a, b) => m.get(b) - m.get(a)), ...chosen])];
      if (!vals.length || (vals.length === 1 && !chosen.size && f.key !== "kind")) return null;
      const box = h("fieldset", { class: "ed-facet" }, h("legend", {}, f.title));
      const many = vals.length > 8 && !chosen.size;
      vals.forEach((v, i) => box.append(h("label", { class: many && i >= 6 ? "more" : null },
        h("input", { type: "checkbox", checked: chosen.has(v), onchange: (e) => toggle(f.key, v, e.target.checked) }),
        h("span", { title: f.key === "rule" ? ruleMeaning(v) : null }, valueName(f.key, v)),
        h("small", { class: "muted" }, String(m.get(v) || 0)))));
      if (many) box.append(h("button", { class: "ed-btn link", type: "button", onclick: (e) => { box.classList.add("all"); e.target.remove(); } }, `All ${vals.length}…`));
      return box;
    }).filter(Boolean));
    list.show(shown);
    if (!shown.length) body.querySelector(".ed-vlist").replaceChildren(h("p", { class: "muted", style: "padding: 12px" }, "Nothing matches these filters."));
    shownKeys = shown.map((r) => r.key);
    const seen = new Set(shownKeys);
    for (const k of ticked) if (!seen.has(k)) ticked.delete(k); // only what the list has is chosen
    drawActions();
  }

  function drawActions() {
    const n = ticked.size;
    tickAll.checked = n > 0 && n === shownKeys.length;
    tickAll.indeterminate = n > 0 && n < shownKeys.length;
    const terms = (n ? [...ticked] : shownKeys).filter((k) => V.terms.has(k));
    actions.replaceChildren(...[
      n ? h("span", { class: "ed-fchosen", role: "status" }, `${n} chosen`) : null,
      n && (S.modules.length > 1 || S.mode === "local") ? h("button", { class: "ed-btn", type: "button", onclick: () => later("askMove")([...ticked]) }, "Move to another module…") : null,
      ticks && terms.length ? h("button", { class: "ed-btn", type: "button", onclick: () => later("askAddToGroup")(terms) },
        `Add ${n ? (terms.length === 1 ? "the chosen term" : `the ${terms.length} chosen terms`) : terms.length === 1 ? "this term" : `these ${terms.length} terms`} to a group…`) : null,
      n ? h("button", { class: "ed-btn link", type: "button", onclick: () => { ticked.clear(); draw(); } }, "Choose none") : null,
      h("button", { class: "ed-btn", type: "button", onclick: copyLink }, "Copy link"),
      canWrite && B ? h("button", { class: "ed-btn", type: "button", onclick: () => saveView(false) }, st.view ? "Save as a new view…" : "Save as a view…") : null,
      canWrite && B && st.view ? h("button", { class: "ed-btn primary", type: "button", onclick: () => saveView(true) }, "Update this view") : null].filter(Boolean));
  }

  async function copyLink() {
    const url = location.href.split("#")[0] + "#" + facetHash({ ...st, view: undefined });
    try { await navigator.clipboard.writeText(url); toast("Link copied."); } catch { toast(url); }
  }

  function saveView(update) {
    saveViewDialog({ filters: st.filters, query: st.query }, {
      path: update ? st.view : null, title: st.title || "",
      what: "these filters", placeholder: "e.g. Shipping terms without a definition",
      after: (path, title) => { st.title = title; st.view = path; head.textContent = title; save(); },
    });
  }

  let typing = null;
  query.addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(() => { st.query = query.value; save(); }, 120); });
  sort.addEventListener("change", () => { st.sort = sort.value; save(); });
  draw();
  if (issues === null) Promise.all([projectChecks(), loadRules()]).then(([result]) => {
    const found = result ? result.issues : null;
    if (checksRun) checksRun.done = found;
    if (lastHash.split("&")[0] !== at.split("&")[0] || !body.isConnected) return;
    issues = found === null ? [] : found;
    draw();
  });
  else loadRules();
}

/** Save a view (views/<name>.json, facets.js viewText): `fields` is what it keeps ({filters, query},
 * {connections} or {map}). options: path (update this view), title, what (what it keeps, in words),
 * placeholder, after(path, title). */
export function saveViewDialog(fields, { path = null, title = "", what = "this", placeholder = "", after = () => {} } = {}) {
  const update = !!path && views.has(path);
  const name = h("input", { class: "ed-input", value: title, placeholder, "aria-label": "Name of the view" });
  const about = h("input", { class: "ed-input", value: (update ? readView(views.get(path))?.description : "") || "", "aria-label": "What it is for (optional)" });
  const err = h("p", { class: "ed-error", role: "alert" });
  const ok = h("button", { class: "ed-btn primary", type: "submit" }, update ? "Update the view" : "Save the view");
  dialog(h("form", { onsubmit: async (e) => {
    e.preventDefault();
    const t = name.value.trim();
    if (!t) { err.textContent = "Give the view a name."; return; }
    const target = update ? path : viewPath(t, new Set(views.keys()));
    const text = viewText({ title: t, description: about.value, ...fields });
    ok.disabled = true;
    try {
      const live = await B.read(target);
      if (live && !update) throw new Error("A view with that name was just saved by someone else. Choose another name.");
      await B.write(target, text, live ? live.sha : null, `${update ? "Update" : "Save"} the view "${t}"`);
      views.set(target, text);
      $("#ed-dialog").close();
      await refreshChanges();
      toast(update ? "View updated." : "View saved. Everyone working on the project gets it with your changes.");
      after(target, t);
    } catch (ex) {
      err.textContent = ex.message;
      ok.disabled = false;
    }
  } },
  h("h2", {}, update ? "Update this view" : "Save as a view"),
  h("p", { class: "small muted" }, `A view keeps ${what} under a name, as a file in the project (`, h("code", {}, update ? path : "views/…"), "), so everyone working on it can use it. It is reviewed with your other changes."),
  h("label", { class: "ed-field" }, h("span", {}, "Name"), name),
  h("label", { class: "ed-field" }, h("span", {}, "What it is for ", h("span", { class: "muted" }, "(optional)")), about),
  err, h("div", { class: "ed-actions" }, ok, closeButton())));
  name.focus();
}

/** The Connections picture's options for keeping it: "Save as a view…" (when you can save) and what to
 * say when it is copied. `path`: the saved view it shows, to update. */
export function pictureSaving(path = null) {
  const v = path && views.has(path) ? readView(views.get(path)) : null;
  return {
    copied: toast,
    save: canWrite && B ? (st) => saveViewDialog({ connections: st }, { path, title: v?.title || `${V.terms.has(st.focus) ? V.label(st.focus) : O.name(st.focus)} and its connections`, what: "this picture" }) : null,
  };
}
