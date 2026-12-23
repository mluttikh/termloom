// Lens in the editor: the Connections picture of lens.js made something to explore. The website shows
// the same picture without this (a static SVG and its list in words).
//
// - Click a node to select it; double-click (or Enter) goes to its page. "Show its connections" (or Space)
//   adds a selected node's own neighbours, and opens a folded group ("21 narrower terms"); again folds it.
// - The buttons above it hide or show kinds of relation, and zoom in steps of 25% around the selected box; Ctrl
//   or ⌘ and the wheel, or a pinch, zoom around the pointer (gestures.js); drag the picture to move around it.
//   It starts as large as fits, but never with text under 11px (lens.js FLOOR), with the centre in view.
// - Centre on it (or C): the picture is drawn again around the selected box, which slides to its new place
//   with the others it keeps (300 ms; not when the computer asks for less motion); a trail above it goes
//   back. The page stays the page of its own entity: this is a walk through the vocabulary from there.
// - Keyboard: the picture is one stop for Tab; the arrow keys follow the hierarchy (Up a broader one, Down
//   a narrower one, Left and Right the ones beside it under the same broader one) and otherwise move to the
//   nearest box in that direction. + and − zoom, Space shows or hides a box's connections. Each move is said in words (an aria-live region) for screen readers: the
//   box, its kind, how it relates to the centre and how it is connected. Escape goes back to the centre.
// - Diff mode: with changes not yet official, "What changed" marks what they add (green), change (amber)
//   and remove (red, dashed), compared with the official version (compare.js).
// - Under it: "Save as a view…" (a saved view: views/<name>.json, facets.js), "Copy as Mermaid" and
//   "Download as SVG", to keep the picture or put it in Markdown, a pull request or a slide.
// - Nothing moves by itself; only centring on a box animates, and not under prefers-reduced-motion.
import { RELATIONS, statusOf, definitionOf, lensModel, lensLayout, lensSvg, lensList, diffKey, lensSvgFile, lensMermaid, draftKey, FLOOR } from "./lens.js";
import { zoomGestures } from "./gestures.js";

const KIND = { term: "term", class: "class", object: "relationship", datatype: "attribute", annotation: "annotation property",
  individual: "individual", external: "from another vocabulary", group: "group" };
const states = new Map(); // focus key -> {open, hidden, zoom, …}: kept while the editor is open
const STEP = 0.25, MOST = 3; // zoom: by a quarter, up to three times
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
  const state = states.get(stateKey) || states.set(stateKey, { open: [...(initial?.open || [])], hidden: [...(initial?.hidden || [])], zoom: 0, diff: false, focus, trail: [] }).get(stateKey); // zoom: 0 as at first, "fit" all of it, or how large
  let compared = null; // diff(): {before, changes}, once asked
  const first = lensModel(V, O, focus, { lang, context, band });
  if (!first || first.nodes.length < 2) return null;
  const all = new Set(first.edges.map((e) => e.rel)); // the kinds of relation there are, to filter
  let model, layout, selected = state.focus;
  const centre = () => state.focus; // the box the picture is drawn around: the page's own, until the person centres on another

  const el = (tag, attrs = {}, text = "") => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; return e; };
  const figure = el("figure", { class: "graph-wrap lens-wrap lens-live" });
  const tools = el("div", { class: "lens-tools", role: "toolbar", "aria-label": "Connections" });
  const pane = el("div", { class: "lens-pane", tabindex: "0", role: "group",
    "aria-label": "Connections picture. Arrow keys follow the hierarchy: up broader, down narrower, left and right beside it. Enter opens one's page, C centres the picture on it, Space shows its connections, plus and minus zoom, Escape goes back to the centre." });
  const status = el("p", { class: "lens-status small", "aria-live": "polite" });
  const bar = el("div", { class: "lens-bar small" });
  const words = el("details", { class: "lens-words" });
  const trail = el("nav", { class: "lens-trail small", "aria-label": "Where you went in the picture" });
  const key = el("div", { class: "lens-diff" });
  const keep = el("p", { class: "lens-keep small" });
  const drafts = el("div"); // what a draft's circle means, when there is one
  figure.append(tools, key, trail, pane, drafts, bar, status, words, keep);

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
  const spacer = el("span", { class: "lens-spacer" });
  const out = el("button", { type: "button", class: "lens-chip", title: "Zoom out", "aria-label": "Zoom out" }, "−");
  const percent = el("button", { type: "button", class: "lens-chip lens-percent" }, "100%");
  const fit = el("button", { type: "button", class: "lens-chip", title: "Show the full width, however small" }, "Fit");
  const inn = el("button", { type: "button", class: "lens-chip", title: "Zoom in", "aria-label": "Zoom in" }, "+");
  const reset = el("button", { type: "button", class: "lens-chip", title: "Show it as it was at first" }, "Reset");
  out.onclick = () => zoomStep(-1); inn.onclick = () => zoomStep(1); percent.onclick = () => zoomTo(1); fit.onclick = () => zoomTo("fit");
  reset.onclick = () => { state.open = [...(initial?.open || [])]; state.hidden = [...(initial?.hidden || [])]; state.zoom = 0; state.focus = focus; state.trail = []; selected = focus; for (const b of tools.querySelectorAll("[aria-pressed]")) b.setAttribute("aria-pressed", "true"); draw(); middle(focus); };
  const zoom = el("span", { class: "lens-zoom" }); // together, also when the buttons take two lines
  zoom.append(out, percent, inn, fit, reset);
  tools.append(spacer, zoom);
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
  const name = () => (centre() === focus && title) || model.nodes.find((n) => n.key === centre())?.name || "Connections";
  if (save) keep.append(link("Save as a view…", () => save({ focus: centre(), open: [...state.open], hidden: [...state.hidden] })), " · ");
  keep.append(link("Copy as Mermaid", async () => {
    const text = lensMermaid(model);
    try { await navigator.clipboard.writeText(text); copied("Copied as Mermaid: paste it into Markdown between ```mermaid and ```."); } catch { copied(text); }
  }, { title: "A flowchart that GitHub, GitLab and many wikis draw from text" }), " · ", link("Download as SVG", () => {
    const file = lensSvgFile(model, lensLayout(model), { title: name() });
    const a = el("a", { href: URL.createObjectURL(new Blob([file], { type: "image/svg+xml" })), download: `${name().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "connections"}.svg` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }));

  // Zoom: the picture is an <svg> as wide as state.zoom says in a pane that scrolls.
  const drawing = () => pane.querySelector("svg");
  /** How large it is now: 1 is its own size, with names at 12.5px. */
  const scale = () => drawing().getBoundingClientRect().width / layout.width || 1;
  function size() {
    const s = drawing().style, z = state.zoom;
    s.width = typeof z === "number" && z ? `${layout.width * z}px` : "";
    s.maxWidth = s.width ? "none" : "";
    s.minWidth = z === 0 ? `${Math.floor(layout.width * FLOOR)}px` : "";
    said();
  }
  function said() {
    if (!pane.clientWidth) return; // not on the page yet
    percent.textContent = `${Math.round(scale() * 100)}%`;
    percent.title = "Show it at 100%";
    percent.setAttribute("aria-label", `Zoom ${percent.textContent}: show it at 100%`);
  }
  /** Where the middle of a box is in the pane; null without one. */
  function spot(k) {
    const g = pane.querySelector(`.lens-n[data-key="${CSS.escape(k)}"]`);
    if (!g || !pane.clientWidth) return null;
    const b = g.getBoundingClientRect(), p = pane.getBoundingClientRect();
    return { x: b.left + b.width / 2 - p.left, y: b.top + b.height / 2 - p.top, w: b.width, h: b.height };
  }
  /** Scroll so that box `k` is at `to` (where it was), or in the middle when that leaves it out of view. */
  function put(k, to) {
    const now = spot(k);
    if (!now) return;
    if (to) { pane.scrollLeft += now.x - to.x; pane.scrollTop += now.y - to.y; }
    const at = to ? spot(k) : null;
    if (at && at.x >= at.w / 2 && at.x <= pane.clientWidth - at.w / 2 && at.y >= at.h / 2 && at.y <= pane.clientHeight - at.h / 2) return;
    const s = at || now;
    pane.scrollLeft += s.x - pane.clientWidth / 2;
    pane.scrollTop += s.y - pane.clientHeight / 2;
  }
  const middle = (k) => put(k, null);
  /** Zoom to `z`, around a point of the pane (the pointer's), or else the selected box. */
  function zoomTo(z, point = null) {
    const before = scale(), held = spot(selected), p = pane.getBoundingClientRect(), r = drawing().getBoundingClientRect();
    state.zoom = z;
    size();
    if (point) {
      const [x, y] = point, f = scale() / before, now = drawing().getBoundingClientRect();
      pane.scrollLeft += now.left - p.left + (x + p.left - r.left) * f - x;
      pane.scrollTop += now.top - p.top + (y + p.top - r.top) * f - y;
    } else {
      put(selected, held);
      status.textContent = `Zoom ${percent.textContent}.`;
    }
  }
  /** One step of 25% in or out (d: 1 or −1), from any size: never the other way. */
  function zoomStep(d) {
    const now = scale(), z = d > 0 ? (Math.floor(now / STEP + 0.01) + 1) * STEP : (Math.ceil(now / STEP - 0.01) - 1) * STEP;
    zoomTo(d > 0 ? Math.max(now, Math.min(MOST, z)) : Math.min(now, Math.max(STEP, z)));
  }
  zoomGestures(pane, (f, x, y) => { const now = scale(); zoomTo(Math.max(Math.min(now, STEP), Math.min(MOST, now * f)), [x, y]); });
  // In view only once it is on the page and has a width.
  let shown = false;
  new ResizeObserver(() => {
    if (!pane.clientWidth) return;
    said();
    if (!shown) { shown = true; middle(selected); }
  }).observe(pane);

  function draw() {
    model = lensModel(V, O, centre(), { lang, open: state.open, hidden: state.hidden, context, band, ...(state.diff && compared ? compared : {}) });
    key.innerHTML = diffKey(model);
    drafts.innerHTML = draftKey(model);
    const held = layout ? spot(selected) : null;
    if (!model.nodes.some((n) => n.key === selected)) selected = centre();
    layout = lensLayout(model);
    pane.innerHTML = lensSvg(model, layout, { href, id: "lens-ed" });
    size();
    if (held) put(selected, held); // what is selected stays where it was
    for (const a of drawing().querySelectorAll("a")) a.addEventListener("click", (e) => e.preventDefault()); // a click selects
    words.innerHTML = `<summary>The picture in words</summary>${lensList(model, { href })}`;
    if (model.more) words.insertAdjacentHTML("beforeend", `<p class="muted small">${model.more} more not shown.</p>`);
    drawTrail();
    select(selected, false);
  }

  // The walk: centre on a box, and back along the trail.
  function drawTrail() {
    trail.replaceChildren();
    if (!state.trail.length) { trail.hidden = true; return; }
    trail.hidden = false;
    const back = state.trail[state.trail.length - 1];
    trail.append(button(`Back to ${back.name}`, () => goBack(state.trail.length - 1)), " ");
    state.trail.forEach((t, i) => trail.append(link(t.name, () => goBack(i), { title: `Centre the picture on ${t.name} again` }), " › "));
    trail.append(el("strong", {}, node(centre())?.name || ""));
  }
  function moveTo(k, trailNow) {
    const before = boxes();
    state.trail = trailNow;
    state.focus = k;
    state.open = [];
    selected = k;
    draw();
    middle(k);
    slide(before);
    pane.focus({ preventScroll: true }); // first: focusing says the selected box, and this says more
    status.textContent = `Centred on ${node(k)?.name || ""}. ${how(k)}.`;
  }
  const centreOn = (k) => moveTo(k, [...state.trail, { key: centre(), name: node(centre())?.name || "" }]);
  const goBack = (i) => moveTo(state.trail[i].key, state.trail.slice(0, i));
  /** Where each box is on the screen now, to slide from (FLIP: first, last, invert, play). */
  function boxes() {
    const m = new Map();
    for (const g of pane.querySelectorAll(".lens-n")) m.set(g.dataset.key, g.getBoundingClientRect());
    return m;
  }
  function slide(before) {
    const svg = pane.querySelector("svg");
    if (!svg?.getScreenCTM || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const scale = svg.getScreenCTM()?.a || 1;
    for (const g of pane.querySelectorAll(".lens-n")) {
      const was = before.get(g.dataset.key), now = g.getBoundingClientRect();
      if (!was) { g.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: "ease-out" }); continue; } // new: fades in
      const m = g.transform.baseVal.consolidate()?.matrix;
      const dx = (was.left - now.left) / scale, dy = (was.top - now.top) / scale;
      if (m && (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5)) {
        g.animate?.([{ transform: `translate(${m.e + dx}px, ${m.f + dy}px)` }, { transform: `translate(${m.e}px, ${m.f}px)` }], { duration: 300, easing: "ease-out" });
      }
    }
    for (const e of pane.querySelectorAll(".lens-e, .lens-el")) e.animate?.([{ opacity: 0 }, { opacity: getComputedStyle(e).opacity }], { duration: 200, delay: 200, easing: "ease-out", fill: "backwards" });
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
      if (k !== centre() && n.diff !== "removed") bar.append(button("Centre on it", () => centreOn(k)), " ");
      if (k !== centre()) bar.append(button(isOpen(k) ? "Hide its connections" : "Show its connections", () => toggle(k)));
    }
    if (!say) return;
    const rel = relation(k);
    status.textContent = `${n.name}${n.kind === "group" ? "" : `, ${KIND[n.kind] || n.kind}${rel ? `, ${rel}` : ""}${n.status && n.status !== "approved" ? `, ${n.status}` : ""}${n.below ? `, ${n.below} narrower` : ""}`}. ${how(k)}.`;
    pane.querySelector(".lens-selected")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }
  /** How a box relates to the centre, in a word or two: "broader term", "beside it", "related term". */
  function relation(k) {
    const n = node(k), c = centre();
    if (k === c) return "the centre";
    if (n.context) return "beside it";
    const e = model.edges.find((x) => (x.from === c && x.to === k) || (x.to === c && x.from === k));
    if (!e) return "";
    const up = RELATIONS[e.rel]?.up;
    if (up) return `${e.from === c ? "broader" : "narrower"} ${n.kind === "class" ? "class" : n.kind === "term" ? "term" : ""}`.trim();
    if (e.rel === "related") return "related term";
    if (e.rel === "term") return e.from === k ? "the class that models it" : "the term it models";
    return e.labels.length ? e.labels.join(", ") : RELATIONS[e.rel]?.words || "";
  }
  /** The arrow keys along the hierarchy: Up a broader one, Down a narrower one (the nearest), Left and Right
   * the next one beside it under the same broader one. null: nothing that way, so the nearest box instead. */
  function along(from, key) {
    const up = (e) => RELATIONS[e.rel]?.up;
    const x = (k) => { const p = layout.pos.get(k); return p ? p.x + p.w / 2 : 0; };
    const stack = (k) => layout.pos.get(k)?.stack;
    const far = (k) => (stack(k) ? 1e6 + stack(k).i : Math.abs(x(k) - x(from))); // of a stack, its first
    const nearestX = (ks) => ks.sort((a, b) => far(a) - far(b))[0] || null;
    // Beside one another: from left to right, and along a stack.
    const place = (k) => (stack(k) ? (stack(k).side === "left" ? -1e6 : 1e6) + stack(k).i : x(k));
    const broader = model.edges.filter((e) => up(e) && e.from === from).map((e) => e.to);
    if (key === "ArrowUp") return nearestX(broader);
    if (key === "ArrowDown") return nearestX(model.edges.filter((e) => up(e) && e.to === from).map((e) => e.from));
    const row = [...new Set(model.edges.filter((e) => up(e) && broader.includes(e.to)).map((e) => e.from))].sort((a, b) => place(a) - place(b));
    const i = row.indexOf(from);
    if (i < 0) return null;
    return (key === "ArrowLeft" ? row[i - 1] : row[i + 1]) || null;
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
  pane.addEventListener("pointerdown", (e) => { if (e.button === 0 && e.pointerType !== "touch" && !e.target.closest(".lens-n")) drag = { x: e.clientX, y: e.clientY, l: pane.scrollLeft, t: pane.scrollTop }; });
  pane.addEventListener("pointermove", (e) => { if (drag) { pane.scrollLeft = drag.l - (e.clientX - drag.x); pane.scrollTop = drag.t - (e.clientY - drag.y); } });
  for (const ev of ["pointerup", "pointerleave"]) pane.addEventListener(ev, () => { drag = null; });

  // Keyboard: arrows to the nearest node in that direction.
  pane.addEventListener("keydown", (e) => {
    const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (dirs[e.key]) {
      e.preventDefault();
      const next = along(selected, e.key) || nearest(selected, ...dirs[e.key]);
      if (next) select(next); else status.textContent = `Nothing further ${e.key.slice(5).toLowerCase()}.`;
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (node(selected).kind === "group") toggle(selected); else if (selected !== focus) go(selected);
    } else if ((e.key === "c" || e.key === "C") && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      if (selected !== centre() && node(selected).kind !== "group" && node(selected).diff !== "removed") centreOn(selected);
    } else if ((e.key === "+" || e.key === "=" || e.key === "-") && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      zoomStep(e.key === "-" ? -1 : 1);
    } else if (e.key === " ") {
      e.preventDefault();
      if (selected !== centre()) toggle(selected);
    } else if (e.key === "Backspace") {
      if (isOpen(selected)) { e.preventDefault(); toggle(selected); }
    } else if (e.key === "Escape") {
      if (selected !== centre()) { e.preventDefault(); select(centre()); }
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
