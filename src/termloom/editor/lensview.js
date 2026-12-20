// Lens in the editor: the Connections picture of lens.js made something to explore. The website shows
// the same picture without this (a static SVG and its list in words).
//
// - Click a node to select it; double-click (or Enter) goes to its page. "Show its connections" (or +)
//   adds a selected node's own neighbours, and opens a folded group ("21 narrower terms"); − folds it again.
// - The buttons above it hide or show kinds of relation, and zoom; drag the picture to move around it.
// - Keyboard: the picture is one stop for Tab; the arrow keys move the selection to the nearest node in
//   that direction, and each move is said in words (an aria-live region) for screen readers: the node,
//   its kind and how it is connected. Escape goes back to the focus. The list in words is still there.
// - Diff mode: with changes not yet official, "What changed" marks what they add (green), change (amber)
//   and remove (red, dashed), compared with the official version (compare.js).
// - Under it: "Save as a view…" (a saved view: views/<name>.json, facets.js), "Copy as Mermaid" and
//   "Download as SVG", to keep the picture or put it in Markdown, a pull request or a slide.
// - Nothing moves by itself (no animation), so there is nothing to turn off for prefers-reduced-motion.
import { RELATIONS, statusOf, definitionOf, lensModel, lensLayout, lensSvg, lensList, diffKey, lensSvgFile, lensMermaid } from "./lens.js";

const KIND = { term: "term", class: "class", object: "relationship", datatype: "attribute", annotation: "annotation property",
  individual: "individual", external: "from another vocabulary", group: "group" };
const states = new Map(); // focus key -> {open, hidden, zoom}: kept while the editor is open
const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2];
const firstSentence = (t) => {
  const text = String(t || "").trim(), m = text.match(/^.+?[.!?](?=\s|$)/), s = m ? m[0] : text;
  return s.length > 220 ? s.slice(0, 217).replace(/\s+\S*$/, "") + "…" : s;
};

/**
 * The Connections figure for `focus`, interactive. href(key): a node's page link; go(key): open its page.
 * Returns null when there is nothing to show (as lensFigure's "").
 * More options: initial ({open, hidden}: a saved view's), stateKey (where its state is kept while the
 * editor is open: the focus, or a saved view's path), title (of the picture, for its exports),
 * save({focus, open, hidden}) (offers "Save as a view…"), copied(text) (says something was done), context
 * (a term's page: a small term's siblings beside it, as lensModel's), band (a page's picture: long rows folded).
 */
export function lensView(V, O, focus, { href = () => null, go = () => {}, lang, diff = null, initial = null, stateKey = focus, title = "", save = null, copied = () => {}, context = false, band = null } = {}) {
  const state = states.get(stateKey) || states.set(stateKey, { open: [...(initial?.open || [])], hidden: [...(initial?.hidden || [])], zoom: 0, diff: false }).get(stateKey); // zoom 0: fit
  let compared = null; // diff(): {before, changes}, once asked
  const first = lensModel(V, O, focus, { lang, context, band });
  if (!first || first.nodes.length < 2) return null;
  const all = new Set(first.edges.map((e) => e.rel)); // the kinds of relation there are, to filter
  let model, selected = focus;

  const el = (tag, attrs = {}, text = "") => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; return e; };
  const figure = el("figure", { class: "graph-wrap lens-wrap lens-live" });
  const tools = el("div", { class: "lens-tools", role: "toolbar", "aria-label": "Connections" });
  const pane = el("div", { class: "lens-pane", tabindex: "0", role: "group",
    "aria-label": "Connections picture. Arrow keys move between the entities, Enter opens one, plus shows its connections, Escape goes back." });
  const status = el("p", { class: "lens-status small", "aria-live": "polite" });
  const bar = el("div", { class: "lens-bar small" });
  const words = el("details", { class: "lens-words" });
  const key = el("div", { class: "lens-diff" });
  const keep = el("p", { class: "lens-keep small" });
  figure.append(tools, key, pane, bar, status, words, keep);

  // Toolbar: a button per kind of relation (pressed: shown), zoom, and back to how it started.
  const names = new Map();
  for (const r of Object.keys(RELATIONS)) if (all.has(r)) (names.get(RELATIONS[r].name) || names.set(RELATIONS[r].name, []).get(RELATIONS[r].name)).push(r);
  if (names.size > 1) {
    for (const [name, rels] of names) {
      const b = el("button", { type: "button", class: "lens-chip", "aria-pressed": String(!rels.some((r) => state.hidden.includes(r))) }, name);
      b.addEventListener("click", () => {
        const on = b.getAttribute("aria-pressed") === "true";
        state.hidden = on ? [...state.hidden, ...rels] : state.hidden.filter((r) => !rels.includes(r));
        b.setAttribute("aria-pressed", String(!on));
        draw();
      });
      tools.append(b);
    }
  }
  const zoomBy = (d) => {
    const now = state.zoom || fitZoom();
    state.zoom = d ? ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.findIndex((z) => z >= now - 1e-6) + d))] : 0;
    draw();
  };
  const spacer = el("span", { class: "lens-spacer" });
  const out = el("button", { type: "button", class: "lens-chip", title: "Zoom out", "aria-label": "Zoom out" }, "−");
  const fit = el("button", { type: "button", class: "lens-chip", title: "Fit to the width" }, "Fit");
  const inn = el("button", { type: "button", class: "lens-chip", title: "Zoom in", "aria-label": "Zoom in" }, "+");
  const reset = el("button", { type: "button", class: "lens-chip", title: "Show it as it was at first" }, "Reset");
  out.onclick = () => zoomBy(-1); inn.onclick = () => zoomBy(1); fit.onclick = () => zoomBy(0);
  reset.onclick = () => { state.open = [...(initial?.open || [])]; state.hidden = [...(initial?.hidden || [])]; state.zoom = 0; selected = focus; for (const b of tools.querySelectorAll("[aria-pressed]")) b.setAttribute("aria-pressed", "true"); draw(); };
  tools.append(spacer, out, fit, inn, reset);
  // What changed: only when there are changes (diff() says), off until pressed.
  if (diff) {
    const b = el("button", { type: "button", class: "lens-chip", "aria-pressed": String(state.diff), hidden: "", title: "Show what your changes do, compared with the official version" }, "What changed");
    b.addEventListener("click", async () => {
      state.diff = !state.diff;
      b.setAttribute("aria-pressed", String(state.diff));
      if (state.diff && !compared) compared = await diff();
      draw();
      status.textContent = state.diff ? "Showing what changed." : "Not showing what changed.";
    });
    tools.prepend(b);
    diff().then((d) => { compared = d; if (d) { b.hidden = false; if (state.diff) draw(); } }).catch(() => {});
  }

  // Keep it: as a saved view, or as Mermaid or SVG to put elsewhere.
  const link = (text, onclick, attrs = {}) => { const b = el("button", { type: "button", class: "ed-btn link", ...attrs }, text); b.addEventListener("click", onclick); return b; };
  const name = () => title || model.nodes.find((n) => n.key === focus)?.name || "Connections";
  if (save) keep.append(link("Save as a view…", () => save({ focus, open: [...state.open], hidden: [...state.hidden] })), " · ");
  keep.append(link("Copy as Mermaid", async () => {
    const text = lensMermaid(model);
    try { await navigator.clipboard.writeText(text); copied("Copied as Mermaid: paste it into Markdown between ```mermaid and ```."); } catch { copied(text); }
  }, { title: "A flowchart that GitHub, GitLab and many wikis draw from text" }), " · ", link("Download as SVG", () => {
    const file = lensSvgFile(model, lensLayout(model), { title: name() });
    const a = el("a", { href: URL.createObjectURL(new Blob([file], { type: "image/svg+xml" })), download: `${name().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "connections"}.svg` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }));

  function fitZoom() {
    const svg = pane.querySelector("svg");
    return svg ? Math.min(1, pane.clientWidth / Number(svg.getAttribute("width"))) || 1 : 1;
  }

  function draw() {
    model = lensModel(V, O, focus, { lang, open: state.open, hidden: state.hidden, context, band, ...(state.diff && compared ? compared : {}) });
    key.innerHTML = diffKey(model);
    if (!model.nodes.some((n) => n.key === selected)) selected = focus;
    const layout = lensLayout(model);
    pane.innerHTML = lensSvg(model, layout, { href, id: "lens-ed" });
    const svg = pane.querySelector("svg");
    if (state.zoom) { svg.style.maxWidth = "none"; svg.style.width = `${layout.width * state.zoom}px`; svg.style.height = `${layout.height * state.zoom}px`; }
    for (const a of svg.querySelectorAll("a")) a.addEventListener("click", (e) => e.preventDefault()); // a click selects
    words.innerHTML = `<summary>The picture in words</summary>${lensList(model, { href })}`;
    if (model.more) words.insertAdjacentHTML("beforeend", `<p class="muted small">${model.more} more not shown.</p>`);
    select(selected, false);
  }

  const node = (k) => model.nodes.find((n) => n.key === k);
  const isOpen = (k) => state.open.includes(k);
  /** How `k` is connected, in words: "Shipment has carrier Carrier; …". */
  function how(k) {
    const name = (x) => node(x)?.name || "";
    return model.edges.filter((e) => e.from === k || e.to === k).map((e) => {
      const verb = e.labels.length ? e.labels.join(", ") : RELATIONS[e.rel]?.words || e.rel;
      return node(e.to).kind === "group" ? `${name(e.from)} has ${name(e.to)}` : node(e.from).kind === "group" ? `${name(e.to)} has ${name(e.from)}` : `${name(e.from)} ${verb} ${name(e.to)}`;
    }).slice(0, 6).join("; ");
  }

  function select(k, say = true) {
    selected = k;
    for (const g of pane.querySelectorAll(".lens-n")) g.classList.toggle("lens-selected", g.dataset.key === k);
    const n = node(k);
    bar.replaceChildren();
    const label = el("strong", {}, n.name);
    bar.append(label, ` ${n.kind === "group" ? "" : `(${KIND[n.kind] || n.kind}${n.context ? ", beside it" : ""}${n.below ? `, ${n.below} narrower` : ""})`} `);
    // A preview: its status and the first sentence of its definition, as the website's hover cards.
    if (n.kind !== "group" && n.diff !== "removed") {
      const st = statusOf(V, O, k), def = firstSentence(definitionOf(V, O, k));
      const about = el("span", { class: "lens-preview" });
      if (st) about.append(el("span", { class: `badge s-${st}` }, st.charAt(0).toUpperCase() + st.slice(1)), " ");
      about.append(def ? el("span", {}, def) : el("span", { class: "muted" }, "No definition yet."));
      bar.append(about, " ");
    }
    if (n.kind === "group") {
      bar.append(button("Show them all", () => toggle(k)));
    } else {
      if (k !== focus && n.diff !== "removed") bar.append(button("Go to its page", () => go(k)), " ");
      if (k !== focus) bar.append(button(isOpen(k) ? "Hide its connections" : "Show its connections", () => toggle(k)));
    }
    if (!say) return;
    status.textContent = `${n.name}${n.kind === "group" ? "" : `, ${KIND[n.kind] || n.kind}${n.context ? ", beside it" : ""}${n.below ? `, ${n.below} narrower` : ""}`}. ${how(k)}.`;
    pane.querySelector(".lens-selected")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }
  function button(text, f) { const b = el("button", { type: "button", class: "lens-chip" }, text); b.addEventListener("click", f); return b; }
  function toggle(k) {
    const was = isOpen(k);
    state.open = was ? state.open.filter((x) => x !== k) : [...state.open, k];
    const before = model.nodes.length;
    draw();
    status.textContent = was ? `${node(k)?.name || "Group"}: its connections hidden.` : `${model.nodes.length - before} more shown.`;
    pane.focus({ preventScroll: true });
  }

  // Mouse: click selects, double-click opens the page; drag the background to move around.
  pane.addEventListener("click", (e) => { const g = e.target.closest(".lens-n"); if (g) select(g.dataset.key); });
  pane.addEventListener("dblclick", (e) => { const g = e.target.closest(".lens-n"); if (!g) return; if (g.classList.contains("lens-group")) toggle(g.dataset.key); else if (g.dataset.key !== focus) go(g.dataset.key); });
  let drag = null;
  pane.addEventListener("pointerdown", (e) => { if (e.button === 0 && !e.target.closest(".lens-n")) drag = { x: e.clientX, y: e.clientY, l: pane.scrollLeft, t: pane.scrollTop }; });
  pane.addEventListener("pointermove", (e) => { if (drag) { pane.scrollLeft = drag.l - (e.clientX - drag.x); pane.scrollTop = drag.t - (e.clientY - drag.y); } });
  for (const ev of ["pointerup", "pointerleave"]) pane.addEventListener(ev, () => { drag = null; });

  // Keyboard: arrows to the nearest node in that direction.
  pane.addEventListener("keydown", (e) => {
    const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (dirs[e.key]) {
      e.preventDefault();
      const next = nearest(selected, ...dirs[e.key]);
      if (next) select(next); else status.textContent = `Nothing further ${e.key.slice(5).toLowerCase()}.`;
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (node(selected).kind === "group") toggle(selected); else if (selected !== focus) go(selected);
    } else if (e.key === "+" || e.key === "=" || e.key === " ") {
      e.preventDefault();
      if (selected !== focus && !isOpen(selected)) toggle(selected);
    } else if (e.key === "-" || e.key === "Backspace") {
      if (isOpen(selected)) { e.preventDefault(); toggle(selected); }
    } else if (e.key === "Escape") {
      if (selected !== focus) { e.preventDefault(); select(focus); }
    }
  });
  pane.addEventListener("focus", () => select(selected));
  function nearest(from, dx, dy) {
    const centre = (k) => { const g = pane.querySelector(`.lens-n[data-key="${CSS.escape(k)}"]`); const b = g?.getBBox(); const t = g?.transform.baseVal.consolidate()?.matrix; return b && t ? [t.e + b.width / 2, t.f + b.height / 2] : null; };
    const [x0, y0] = centre(from) || [0, 0];
    let best = null, score = Infinity;
    for (const n of model.nodes) {
      if (n.key === from) continue;
      const c = centre(n.key);
      if (!c) continue;
      const along = (c[0] - x0) * dx + (c[1] - y0) * dy, across = Math.abs((c[0] - x0) * dy) + Math.abs((c[1] - y0) * dx);
      if (along <= 4) continue;
      // In that direction: within 60° of it first (the nearest, sideways counting three times); only when
      // there is nothing there, further round.
      const s = (across <= along * 1.73 ? 0 : 1e6) + along + 3 * across;
      if (s < score) { score = s; best = n.key; }
    }
    return best;
  }

  draw();
  return figure;
}
