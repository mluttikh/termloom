// The Map on screen: map.js's icicle drawn with WebGL (one draw call for every node; moving around only
// changes the camera), a 2D canvas over it for the names, and a 2D canvas alone where WebGL isn't there.
// The website's map.html and the editor's Map use it.
//
// - Click a segment to zoom into it (its branch fills the height); click the one on the left to go back
//   up; the path above says where you are. Double-click opens its page. Ctrl or ⌘ and the wheel (or a
//   pinch) zoom, dragging moves.
// - Colour by status, definition, names, last change or polyhierarchy; the legend counts each colour, and
//   pressing one of its entries picks those out (the others fade).
// - Find in the map: type a name, Enter for the next one.
// - Keyboard: the map is one stop for Tab. Up and Down go to the one above or below (at the same depth),
//   Right to its first narrower one, Left to its broader one; Enter zooms in (or opens the page of one
//   without narrower ones), Escape zooms out, Home goes back to the whole map. Every move is said in
//   words (an aria-live region). The map is never the only way: the module pages list every term.
// - Zooming is animated, unless the system asks for reduced motion.
import { mapLayout, mapColours, MODES, KINDS, MULTI, NO_DEFINITION, NO_NAME } from "./map.js";

const ONE = { terms: "term", classes: "class" };
const MAX_COLUMNS = 5; // depths shown side by side
const LABEL_H = 15, LABEL_W = 30; // the least room a name needs, in CSS pixels
const CATEGORY_COLOURS = {
  status: ["--good", "--warn", "--bad", "--muted"],
  definition: ["--good", "--warn"],
  names: ["--good", "--warn"],
  changed: ["--accent", "--good", "--muted", "--line"],
  changes: ["--good", "--warn", "--line"],
  structure: ["--muted", "--accent"],
};

/**
 * The map of `tree` (map.js mapTree, or the website's mapData), as an element.
 * options: start (node to zoom into first), today ("2026-12-07", for "Last changed"), href(i) (its page,
 * or null), open(i) (go to its page; default: follow href), detail(i) (more to show under it for a node:
 * an element, or null), noun ("terms" or "classes"), colour (what to colour by first: a key of MODES),
 * tools (elements to put after Find, such as "Save as a view…").
 */
export function mapView(tree, { start = 0, today = new Date().toISOString().slice(0, 10), href = () => null, open = null, detail = null, noun = tree.what || "terms", colour = "", tools = [] } = {}) {
  const L = mapLayout(tree);
  const n = tree.parent.length;
  const { rects, depth, leaves, children } = L;
  // The deepest depth below each node, and the nodes of each depth from top to bottom (depth first
  // order already is).
  const reach = Int32Array.from(depth);
  for (let i = n - 1; i > 0; i--) { const p = tree.parent[i]; if (p >= 0 && reach[i] > reach[p]) reach[p] = reach[i]; }
  const byDepth = Array.from({ length: L.maxDepth + 1 }, () => []);
  for (let i = 0; i < n; i++) byDepth[depth[i]].push(i);
  const rowOf = new Int32Array(n);
  for (const row of byDepth) row.forEach((k, j) => { rowOf[k] = j; });
  const isGroup = (i) => tree.kind[i] === "p" || tree.kind[i] === "m";
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) e.setAttribute(k, v);
    for (const k of kids) if (k !== null && k !== undefined) e.append(k);
    return e;
  };
  // "What changed" only in diff mode (and then first); "Last changed" only with dates.
  const hasDiff = (tree.diff || []).some(Boolean) || (tree.removed || []).length > 0;
  const modes = Object.keys(MODES).filter((m) => (m !== "changed" || tree.changed.some(Boolean)) && (m !== "changes" || hasDiff));
  if (hasDiff) modes.unshift(...modes.splice(modes.indexOf("changes"), 1));
  let mode = modes.includes(colour) ? colour : modes[0];
  let colours = mapColours(tree, mode, { today });
  const picked = new Set(); // legend entries picked out

  // -- the page around it -------------------------------------------------------------------------
  const root = el("section", { class: "map" });
  const select = el("select", { class: "map-mode", "aria-label": "Colour by" }, ...modes.map((m) => el("option", { value: m }, MODES[m].name)));
  select.value = mode;
  const find = el("input", { type: "search", class: "map-find", placeholder: `Find in the map`, "aria-label": "Find in the map", autocomplete: "off", "data-lpignore": "true", "data-1p-ignore": "", "data-bwignore": "", "data-form-type": "other" }); // no password manager's icon
  const found = el("span", { class: "map-found muted small", "aria-live": "polite" });
  const legend = el("ul", { class: "map-legend", "aria-label": "Colours" });
  const removedNote = (tree.removed || []).length
    ? el("p", { class: "map-removed small" }, el("strong", {}, `Removed (${tree.removed.length}): `),
      tree.removed.slice(0, 30).join(", ") + (tree.removed.length > 30 ? `, and ${tree.removed.length - 30} more` : "") + ".")
    : null;
  const crumbs = el("nav", { class: "map-crumbs small", "aria-label": "Where you are in the map" });
  const glCanvas = el("canvas", { class: "map-gl", "aria-hidden": "true" });
  const textCanvas = el("canvas", { class: "map-text", tabindex: "0", role: "application", "aria-roledescription": "map",
    "aria-label": `Map of the ${noun}. Up and down move between them, right goes to a narrower one, left to a broader one, Enter zooms in or opens one, Escape zooms out.` });
  const tip = el("div", { class: "map-tip", hidden: "" });
  const stage = el("div", { class: "map-stage" }, glCanvas, textCanvas, tip);
  const status = el("p", { class: "map-status", "aria-live": "polite" });
  const info = el("div", { class: "map-detail" });
  root.append(...[el("div", { class: "map-tools" }, el("label", { class: "small" }, "Colour by ", select), find, found, ...tools), legend, removedNote, crumbs, stage, status, info].filter(Boolean));

  // -- colours ------------------------------------------------------------------------------------
  let palette = null; // [r, g, b] per category of the mode, the group colour, the card, the ink
  function readColours() {
    const css = getComputedStyle(root);
    const ctx = document.createElement("canvas").getContext("2d");
    const rgb = (name, fallback) => {
      ctx.fillStyle = fallback;
      ctx.fillStyle = css.getPropertyValue(name).trim() || fallback;
      const s = ctx.fillStyle;
      if (s.startsWith("#")) return [1, 3, 5].map((j) => parseInt(s.slice(j, j + 2), 16));
      return s.match(/[\d.]+/g).slice(0, 3).map(Number);
    };
    const card = rgb("--card", "#ffffff"), ink = rgb("--ink", "#1f2328");
    palette = { card, ink, group: rgb("--muted", "#6b7280"), categories: CATEGORY_COLOURS[mode].map((v) => rgb(v, "#888888")) };
  }
  const mix = (a, b, t) => a.map((x, j) => Math.round(x * (1 - t) + b[j] * t));
  /** The fill of node i: its category's colour, light (dark in dark mode) enough for its name to be read. */
  function fill(i) {
    const c = colours.category[i];
    if (c === 255) return mix(palette.group, palette.card, 0.72);
    const faded = picked.size && !picked.has(c);
    return mix(palette.categories[c], palette.card, faded ? 0.9 : 0.55);
  }

  // -- the camera ---------------------------------------------------------------------------------
  let zoomed = 0; // the node whose branch is shown
  let view = viewOf(0); // {x0, y0, x1, y1}: what is seen, in the layout's units
  let selected = -1, hovered = -1;
  function viewOf(z) {
    const cols = Math.max(1, Math.min(MAX_COLUMNS, reach[z] - depth[z] + 1));
    return { x0: depth[z], x1: depth[z] + cols, y0: rects[z * 4 + 1], y1: rects[z * 4 + 3] };
  }
  let animation = 0;
  function zoomTo(z, { animate = true } = {}) {
    zoomed = z;
    hovered = -1;
    tip.hidden = true; // what is under the pointer changes
    const to = viewOf(z), from = { ...view };
    renderCrumbs();
    cancelAnimationFrame(animation);
    if (reduced || !animate) { view = to; draw(); return; }
    const t0 = performance.now(), ms = 300;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms), e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      view = { x0: from.x0 + (to.x0 - from.x0) * e, x1: from.x1 + (to.x1 - from.x1) * e, y0: from.y0 + (to.y0 - from.y0) * e, y1: from.y1 + (to.y1 - from.y1) * e };
      draw();
      if (t < 1) animation = requestAnimationFrame(step);
    };
    animation = requestAnimationFrame(step);
  }
  let W = 0, H = 0, dpr = 1;
  const sx = (x) => ((x - view.x0) / (view.x1 - view.x0)) * W;
  const sy = (y) => ((y - view.y0) / (view.y1 - view.y0)) * H;
  /** The node at a point of the canvas (CSS pixels), or -1. */
  function at(px, py) {
    const x = view.x0 + (px / W) * (view.x1 - view.x0), y = view.y0 + (py / H) * (view.y1 - view.y0);
    const row = byDepth[Math.floor(x)];
    if (!row) return -1;
    let lo = 0, hi = row.length - 1, found = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (rects[row[mid] * 4 + 1] <= y) { found = mid; lo = mid + 1; } else hi = mid - 1; }
    return found >= 0 && y < rects[row[found] * 4 + 3] ? row[found] : -1;
  }

  // -- drawing ------------------------------------------------------------------------------------
  const gl = glCanvas.getContext("webgl2", { antialias: false, premultipliedAlpha: false });
  let glState = null;
  if (gl) glState = setupGl(gl, rects, n);
  const ctx = textCanvas.getContext("2d");
  function uploadColours() {
    if (!glState) return;
    const data = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) { const [r, g, b] = fill(i); data.set([r, g, b, 255], i * 4); }
    gl.bindBuffer(gl.ARRAY_BUFFER, glState.colour);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  }
  let pending = false;
  function draw() { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; paint(); }); } }
  function paint() {
    if (!W) return;
    const kx = W / (view.x1 - view.x0), ky = H / (view.y1 - view.y0);
    if (glState) {
      gl.viewport(0, 0, glCanvas.width, glCanvas.height);
      const [r, g, b] = palette.card;
      gl.clearColor(r / 255, g / 255, b / 255, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(glState.program);
      gl.uniform4f(glState.uView, view.x0, view.y0, kx * dpr, ky * dpr);
      gl.uniform2f(glState.uSize, glCanvas.width, glCanvas.height);
      gl.bindVertexArray(glState.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const visible = [];
    for (let d = Math.max(0, Math.floor(view.x0)); d < Math.min(byDepth.length, Math.ceil(view.x1)); d++) {
      for (const i of byDepth[d]) {
        const y0 = sy(rects[i * 4 + 1]), y1 = sy(rects[i * 4 + 3]);
        if (y1 < 0 || y0 > H) continue;
        visible.push(i);
      }
    }
    if (!glState) { // the 2D canvas draws the segments too
      ctx.fillStyle = `rgb(${palette.card})`;
      ctx.fillRect(0, 0, W, H);
      for (const i of visible) {
        const x0 = sx(rects[i * 4]), x1 = sx(rects[i * 4 + 2]), y0 = sy(rects[i * 4 + 1]), y1 = sy(rects[i * 4 + 3]);
        if (y1 - y0 < 0.25) continue;
        ctx.fillStyle = `rgb(${fill(i)})`;
        ctx.fillRect(x0, y0, x1 - x0 - (x1 - x0 > 3 ? 1 : 0), Math.max(0.5, y1 - y0 - (y1 - y0 > 3 ? 1 : 0)));
      }
    }
    // Names, where there is room; a second line with how many, where there is more.
    ctx.textBaseline = "middle";
    ctx.fillStyle = `rgb(${palette.ink})`;
    for (const i of visible) {
      const x0 = Math.max(0, sx(rects[i * 4])), x1 = Math.min(W, sx(rects[i * 4 + 2])), y0 = Math.max(0, sy(rects[i * 4 + 1])), y1 = Math.min(H, sy(rects[i * 4 + 3]));
      const w = x1 - x0, h = y1 - y0;
      if (h < LABEL_H || w < LABEL_W) continue;
      ctx.font = `${isGroup(i) ? "600 " : ""}12.5px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      const two = h >= 34 && children[i].length;
      const cy = two ? y0 + h / 2 - 7 : y0 + h / 2;
      ctx.fillText(fit(tree.names[i] + (tree.flags[i] & MULTI ? " *" : ""), w - 10), x0 + 5, cy);
      if (two) {
        ctx.font = "11px system-ui, -apple-system, sans-serif"; // full ink: faded, it would be too hard to read
        ctx.fillText(fit(`${count(i)} below`, w - 10), x0 + 5, cy + 14);
      }
    }
    for (const [i, width] of [[hovered, 1.5], [selected, 2.5]]) {
      if (i < 0) continue;
      const x0 = sx(rects[i * 4]), x1 = sx(rects[i * 4 + 2]), y0 = sy(rects[i * 4 + 1]), y1 = sy(rects[i * 4 + 3]);
      ctx.lineWidth = width;
      ctx.strokeStyle = `rgb(${palette.ink})`;
      ctx.strokeRect(x0 + width / 2, Math.max(y0, -2) + width / 2, Math.max(2, x1 - x0 - 1 - width), Math.max(2, Math.min(y1, H + 2) - Math.max(y0, -2) - 1 - width));
    }
  }
  const fitCache = new Map();
  function fit(text, w) {
    if (w <= 0) return "";
    const key = `${ctx.font}|${text}|${Math.floor(w / 8)}`;
    if (fitCache.has(key)) return fitCache.get(key);
    let s = text;
    if (ctx.measureText(s).width > w) {
      let lo = 0, hi = s.length;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ctx.measureText(s.slice(0, mid) + "…").width <= w) lo = mid; else hi = mid - 1; }
      s = lo ? s.slice(0, lo).trimEnd() + "…" : "";
    }
    if (fitCache.size > 5000) fitCache.clear();
    fitCache.set(key, s);
    return s;
  }
  /** How many terms (or classes) are below node i (all of them, not only the ends of its branches). */
  const below = new Int32Array(n);
  for (let i = n - 1; i > 0; i--) { const p = tree.parent[i]; if (p >= 0) below[p] += below[i] + (isGroup(i) ? 0 : 1); }
  const count = (i) => `${below[i].toLocaleString("en")} ${below[i] === 1 ? ONE[noun] || noun : noun}`;

  // -- what is said and shown about a node ----------------------------------------------------------
  const kindWord = (i) => (tree.kind[i] === "m" ? "module" : tree.kind[i] === "p" ? "" : KINDS[tree.kind[i]]);
  function flagWords(i) {
    const f = tree.flags[i], out = [];
    if (f & NO_DEFINITION) out.push("no definition yet");
    if (f & NO_NAME) out.push("a name is missing in a language");
    if (f & MULTI) out.push(`also under ${(tree.others[i] || []).map((p) => tree.names[p]).join(", ")}`);
    return out;
  }
  function sentence(i) {
    const p = tree.parent[i];
    const parts = [tree.names[i] + (kindWord(i) ? `, ${kindWord(i)}` : "") + (tree.status[i] ? `, ${tree.status[i]}` : "")];
    if (children[i].length) parts.push(`${children[i].length} narrower, ${count(i)} in all`);
    parts.push(...flagWords(i));
    if (p >= 0) parts.push(`${children[p].indexOf(i) + 1} of ${children[p].length} under ${tree.names[p]}`);
    return parts.join(". ") + ".";
  }
  function renderCrumbs() {
    const path = [];
    for (let i = zoomed; i >= 0; i = tree.parent[i]) path.unshift(i);
    crumbs.replaceChildren(...path.flatMap((i, j) => [j ? " › " : "",
      j === path.length - 1 ? el("strong", {}, tree.names[i]) : Object.assign(el("button", { type: "button", class: "map-crumb" }, tree.names[i]), { onclick: () => { zoomTo(i); textCanvas.focus({ preventScroll: true }); } })]));
  }
  function choose(i, { say = true, show = true } = {}) {
    selected = i;
    if (show && i >= 0) {
      // In view, big enough to see: else zoom to its broader one, so its neighbours show too.
      const inBranch = (k) => { for (let x = k; x >= 0; x = tree.parent[x]) if (x === zoomed) return true; return false; };
      const h = (rects[i * 4 + 3] - rects[i * 4 + 1]) / (viewOf(zoomed).y1 - viewOf(zoomed).y0) * H;
      if (!inBranch(i) || depth[i] >= viewOf(zoomed).x1 || h < LABEL_H) zoomTo(Math.max(0, tree.parent[i] >= 0 ? tree.parent[i] : i));
    }
    draw();
    info.replaceChildren();
    if (i < 0) return;
    const link = !isGroup(i) && href(i);
    info.append(el("p", {}, el("strong", {}, tree.names[i]), kindWord(i) ? ` (${kindWord(i)}${tree.status[i] ? `, ${tree.status[i]}` : ""})` : "",
      children[i].length ? ` · ${children[i].length} narrower, ${count(i)} in all` : "", " ",
      link ? el("a", { href: link, class: "map-open" }, "Open its page") : null));
    const flags = flagWords(i);
    if (flags.length) info.append(el("p", { class: "small muted" }, flags.join("; ") + "."));
    const more = detail && !isGroup(i) ? detail(i) : null;
    if (more) info.append(more);
    if (say) status.textContent = sentence(i);
  }
  function openPage(i) {
    if (i < 0 || isGroup(i)) return;
    if (open) open(i);
    else if (href(i)) location.href = href(i);
  }

  // -- legend and modes ---------------------------------------------------------------------------
  function renderLegend() {
    legend.replaceChildren(...MODES[mode].categories.map((name, c) => {
      const b = el("button", { type: "button", class: "map-key", "aria-pressed": String(picked.has(c)), title: "Pick these out" },
        el("span", { class: "map-swatch", style: `background: rgb(${mix(palette.categories[c], palette.card, 0.55)}); border-color: rgb(${palette.categories[c]})` }),
        `${name} `, el("span", { class: "muted" }, colours.counts[c].toLocaleString("en")));
      b.addEventListener("click", () => { picked.has(c) ? picked.delete(c) : picked.add(c); b.setAttribute("aria-pressed", String(picked.has(c))); uploadColours(); draw(); });
      return el("li", {}, b);
    }));
  }
  select.addEventListener("change", () => {
    mode = select.value;
    colours = mapColours(tree, mode, { today });
    picked.clear();
    readColours(); renderLegend(); uploadColours(); draw();
  });

  // -- finding --------------------------------------------------------------------------------------
  let matches = [], match = -1;
  const fold = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const folded = tree.names.map(fold);
  find.addEventListener("input", () => {
    const q = fold(find.value.trim());
    matches = q ? folded.flatMap((s, i) => (s.includes(q) && !isGroup(i) ? [i] : [])) : [];
    // Whole names first, then names that start with it.
    matches.sort((a, b) => (folded[b] === q) - (folded[a] === q) || folded[b].startsWith(q) - folded[a].startsWith(q) || a - b);
    match = -1;
    found.textContent = q ? (matches.length ? `${matches.length} found, Enter for the next` : "None found") : "";
    if (matches.length) next();
  });
  find.addEventListener("keydown", (e) => { if (e.key === "Enter" && matches.length) { e.preventDefault(); next(); } });
  function next() {
    match = (match + 1) % matches.length;
    choose(matches[match]);
    found.textContent = `${match + 1} of ${matches.length}`;
  }

  // -- mouse ----------------------------------------------------------------------------------------
  let drag = null;
  const point = (e) => { const r = textCanvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  textCanvas.addEventListener("pointermove", (e) => {
    const [px, py] = point(e);
    if (drag) {
      const dy = ((py - drag.py) / H) * (drag.view.y1 - drag.view.y0);
      if (Math.abs(py - drag.py) > 3) drag.moved = true;
      view = { ...drag.view, y0: drag.view.y0 - dy, y1: drag.view.y1 - dy };
      draw();
      return;
    }
    const i = at(px, py);
    if (i !== hovered) { hovered = i; draw(); }
    if (i < 0) { tip.hidden = true; return; }
    tip.textContent = sentence(i);
    tip.hidden = false;
    tip.style.left = `${Math.min(px + 14, W - 260)}px`;
    tip.style.top = `${py + 16}px`;
  });
  textCanvas.addEventListener("pointerleave", () => { hovered = -1; tip.hidden = true; drag = null; draw(); });
  textCanvas.addEventListener("pointerdown", (e) => { if (e.button === 0) { const [px, py] = point(e); drag = { py, view: { ...view }, moved: false }; } });
  textCanvas.addEventListener("pointerup", (e) => {
    const moved = drag?.moved;
    drag = null;
    if (moved) return;
    const i = at(...point(e));
    if (i < 0) return;
    if (i === zoomed && tree.parent[i] >= 0) { zoomTo(tree.parent[i]); choose(i, { show: false }); }
    else if (children[i].length) { zoomTo(i); choose(i, { show: false }); }
    else choose(i);
  });
  textCanvas.addEventListener("dblclick", (e) => { const i = at(...point(e)); if (i >= 0 && !children[i].length) openPage(i); });
  // The wheel zooms with Ctrl or ⌘ (and a trackpad's pinch); without, it scrolls the page as everywhere.
  textCanvas.addEventListener("wheel", (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const [, py] = point(e);
    const y = view.y0 + (py / H) * (view.y1 - view.y0);
    const k = Math.exp(e.deltaY * 0.002);
    const h = Math.min(1, Math.max(1e-7, (view.y1 - view.y0) * k));
    const y0 = Math.min(1 - h, Math.max(0, y - ((y - view.y0) / (view.y1 - view.y0)) * h));
    view = { ...view, y0, y1: y0 + h };
    draw();
  }, { passive: false });

  // -- keyboard -------------------------------------------------------------------------------------
  textCanvas.addEventListener("keydown", (e) => {
    const i = selected < 0 ? zoomed : selected;
    const row = byDepth[depth[i]];
    let to = -2;
    if (e.key === "ArrowDown") to = row[rowOf[i] + 1] ?? -1;
    else if (e.key === "ArrowUp") to = row[rowOf[i] - 1] ?? -1;
    else if (e.key === "ArrowRight") to = children[i][0] ?? -1;
    else if (e.key === "ArrowLeft") to = tree.parent[i];
    else if (e.key === "Enter") {
      e.preventDefault();
      if (children[i].length && i !== zoomed) { zoomTo(i); choose(i, { show: false }); } else openPage(i);
      return;
    } else if (e.key === "Escape" || e.key === "Backspace") {
      if (tree.parent[zoomed] >= 0) { e.preventDefault(); zoomTo(tree.parent[zoomed]); status.textContent = `Zoomed out to ${tree.names[zoomed]}.`; }
      return;
    } else if (e.key === "Home") { e.preventDefault(); zoomTo(0); choose(0); return; }
    if (to === -2) return;
    e.preventDefault();
    if (to < 0) { status.textContent = e.key === "ArrowRight" ? "Nothing narrower." : e.key === "ArrowLeft" ? "This is the top." : "Nothing further."; return; }
    choose(to);
  });
  textCanvas.addEventListener("focus", () => { if (selected < 0) choose(zoomed); });

  // -- size -----------------------------------------------------------------------------------------
  function resize() {
    dpr = window.devicePixelRatio || 1;
    W = stage.clientWidth; H = stage.clientHeight;
    for (const c of [glCanvas, textCanvas]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    fitCache.clear();
    draw();
  }
  if (typeof ResizeObserver === "function") new ResizeObserver(resize).observe(stage);
  const recolour = () => { readColours(); renderLegend(); uploadColours(); draw(); };
  if (typeof matchMedia === "function") matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", recolour);
  if (typeof addEventListener === "function") addEventListener("termloom-theme", recolour); // the theme switch

  // Once it is in the page (its colours come from the page's style).
  requestAnimationFrame(() => {
    readColours(); renderLegend(); uploadColours(); resize();
    // One without narrower ones: zoomed in at its broader one, and selected.
    if (!children[start]?.length && tree.parent[start] >= 0) { zoomTo(tree.parent[start], { animate: false }); choose(start, { say: false, show: false }); }
    else zoomTo(start, { animate: false });
  });
  renderCrumbs();
  root.mapState = () => ({ zoomed, selected, mode, view: { ...view }, webgl: !!glState }); // to save as a view; tests
  root.mapPaint = paint;
  root.mapView = (v) => { view = v; paint(); };
  return root;
}

/** WebGL: the rectangles in one buffer, drawn as instances of a 4-corner strip; a 1-pixel gap between
 * segments where they are big enough. */
function setupGl(gl, rects, n) {
  const vs = `#version 300 es
in vec4 a_rect; in vec4 a_colour;
uniform vec4 u_view; uniform vec2 u_size;
out vec4 v_colour;
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  vec2 p0 = (a_rect.xy - u_view.xy) * u_view.zw, p1 = (a_rect.zw - u_view.xy) * u_view.zw;
  vec2 size = p1 - p0;
  vec2 gap = vec2(size.x > 3.0 ? 1.0 : 0.0, size.y > 3.0 ? 1.0 : 0.0);
  vec2 p = mix(p0, p1 - gap, corner);
  vec2 clip = p / u_size * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_colour = a_colour;
}`;
  const fs = `#version 300 es
precision mediump float;
in vec4 v_colour; out vec4 colour;
void main() { colour = v_colour; }`;
  const compile = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, vs));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const rect = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, rect);
  gl.bufferData(gl.ARRAY_BUFFER, rects, gl.STATIC_DRAW);
  const aRect = gl.getAttribLocation(program, "a_rect");
  gl.enableVertexAttribArray(aRect);
  gl.vertexAttribPointer(aRect, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(aRect, 1);
  const colour = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, colour);
  gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(n * 4), gl.STATIC_DRAW);
  const aColour = gl.getAttribLocation(program, "a_colour");
  gl.enableVertexAttribArray(aColour);
  gl.vertexAttribPointer(aColour, 4, gl.UNSIGNED_BYTE, true, 0, 0);
  gl.vertexAttribDivisor(aColour, 1);
  gl.bindVertexArray(null);
  return { program, vao, colour, uView: gl.getUniformLocation(program, "u_view"), uSize: gl.getUniformLocation(program, "u_size") };
}
