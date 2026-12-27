// The Connections picture on a page of the website: beside each other where it fits (lens.js), else in one column. Only
// for the site build (sitepages.js): the editor has zoom instead (lensview.js) and doesn't load this.
import { FLOOR, GROUP_NAMES, H, HIERARCHY, LABEL_CHAR, MARK, PAD, arrow, boxOf, diffKey, draftKey, drawBox, esc, inOrder, isDraft, labelLines, lensLayout, lensList, lensModel, lensSvg, wrap } from "./lens.js";

const COLUMN = 330; // as wide as it gets: 290 at 11px, on the narrowest phones
const TRUNK = 30, INDENT = 52; // where its line down is, and where the boxes on it start

/**
 * The picture in one column, for a phone and for what doesn't fit even so: {svg, width, height}. The broader ones
 * above the focus, then what it connects to along one line down (also a broader one that it connects to in another
 * way), with the words over it: an arrow to the box for what the focus points to, from the box for what points to the
 * focus. Then the narrower ones, and the
 * siblings of a small term. null when it can't say all of the picture's lines at the focus: neighbours that are
 * opened, or broader ones that don't all share the ones above them.
 */
export function lensColumn(model, { href = () => null, id = "lens-column" } = {}) {
  const byKey = new Map(model.nodes.map((n) => [n.key, n])), { focus } = model;
  if (model.nodes.some((n) => n.open)) return null;
  const up = model.edges.filter((e) => HIERARCHY.has(e.rel));
  // The broader ones, in steps; between two steps every line there is, or it would say too much.
  const steps = [], rank = new Map([[focus, 0]]);
  for (let i = 0; i <= model.nodes.length; i++) {
    let changed = false;
    for (const e of up) if (rank.has(e.from) && rank.get(e.from) >= (rank.get(e.to) ?? 0)) { rank.set(e.to, rank.get(e.from) + 1); changed = true; }
    if (!changed) break;
    if (i === model.nodes.length) return null; // a circle
  }
  for (const [k, i] of rank) (steps[i] ||= []).push(k);
  for (let i = 1; i < steps.length; i++) for (const a of steps[i - 1]) for (const b of steps[i]) if (!up.some((e) => e.from === a && e.to === b)) return null;
  if (up.some((e) => rank.has(e.from) && rank.has(e.to) && rank.get(e.to) !== rank.get(e.from) + 1)) return null;

  const boxes = [], lines = [], words = [], drawn = new Set();
  let y = 12, wide = 0;
  const draw = (k, x) => {
    const n = byKey.get(k), b = boxOf(n, COLUMN - x - 12 - PAD - (isDraft(n) ? MARK : 0) - 8);
    boxes.push(drawBox(model, n, { ...b, x, y: Math.round(y) }, href));
    drawn.add(k);
    wide = Math.max(wide, x + b.w);
    y += b.h;
    return Math.round(y - b.h / 2);
  };
  const say = (t, x) => { words.push(`<text x="${x}" y="${Math.round(y + 10)}" class="lens-el">${esc(t)}</text>`); wide = Math.max(wide, x + t.length * LABEL_CHAR); y += 15; };
  const line = (d, cls, marks = "") => lines.push(`<path d="${d}" class="lens-e ${cls}"${marks}/>`);
  const cls = (e) => `lens-${e.rel}${e.group ? " lens-to-group" : ""}${e.diff ? ` lens-${e.diff}` : ""}`;
  for (let i = steps.length - 1; i > 0; i--) {
    const step = steps[i].sort((a, b) => inOrder(byKey.get(a), byKey.get(b))), from = y;
    if (step.length === 1) {
      draw(step[0], 12);
      line(`M${TRUNK},${y} v18`, "lens-broader");
    } else {
      for (const k of step) { const at = draw(k, INDENT); line(`M${INDENT},${at} H${TRUNK}`, "lens-broader"); y += 8; }
      y -= 8;
      line(`M${TRUNK},${from + H / 2} V${y + 18}`, "lens-broader");
    }
    y += 18;
  }
  draw(focus, 12);
  const start = y;
  let last = y;
  // What it connects to, each once: first those it points to.
  const at = new Map();
  for (const e of model.edges) if (!HIERARCHY.has(e.rel) && (e.from === focus || e.to === focus)) { const k = e.from === focus ? e.to : e.from; (at.get(k) || at.set(k, []).get(k)).push(e); }
  const both = (e) => e.rel === "related" || e.rel === "disjoint" || e.group; // no direction
  const turn = (es) => Math.min(...es.map((e) => (both(e) ? 2 : e.from === focus ? 0 : 1)));
  let before = "";
  for (const [k, all] of [...at].sort((a, b) => turn(a[1]) - turn(b[1]))) {
    const es = [...all.filter((e) => e.from === focus), ...all.filter((e) => e.from !== focus)];
    const mixed = es.some((e) => !both(e) && e.from === focus) && es.some((e) => !both(e) && e.to === focus);
    const said = es.flatMap((e) => (e.rel === "related" ? ["related"] : labelLines(e, 40).map((t, i) => (mixed && !both(e) ? `${i ? "  " : e.from === focus ? "→ " : "← "}${t}` : t))));
    // Said once over several with the same words ("related").
    const again = es.every(both) && said.join() === before;
    y += again ? 8 : 12;
    if (!again) for (const t of said) say(t, INDENT);
    before = said.join();
    last = draw(k, INDENT);
    es.forEach((e, i) => {
      const off = es.length > 1 ? Math.round((i - (es.length - 1) / 2) * 10) : 0;
      const [x1, x2] = e.from === focus ? [TRUNK, INDENT] : [INDENT, TRUNK];
      line(`M${x1},${last + off} H${x2}`, cls(e), both(e) ? "" : ` marker-end="url(#${id}-to)"`);
    });
    if (es.length > 1) last += Math.round(((es.length - 1) / 2) * 10);
  }
  // Its narrower ones, by kind of relation, under what they are.
  const narrower = up.filter((e) => e.to === focus);
  for (const rel of new Set(narrower.map((e) => e.rel))) {
    const es = narrower.filter((e) => e.rel === rel).sort((a, b) => inOrder(byKey.get(a.from), byKey.get(b.from)));
    y += 12;
    say(GROUP_NAMES[rel][es.length > 1 || es[0].group ? 1 : 0], INDENT);
    for (const e of es) { last = draw(e.from, INDENT); line(`M${TRUNK},${last} H${INDENT}`, cls(e)); y += 8; }
    y -= 8;
  }
  if (last > start) lines.unshift(`<path d="M${TRUNK},${start} V${last}" class="lens-e"/>`);
  // Where it sits: the other narrower ones of its broader one.
  const beside = new Map();
  for (const e of up) if (byKey.get(e.from).context) (beside.get(e.to) || beside.set(e.to, []).get(e.to)).push(e.from);
  for (const [b, ks] of beside) {
    y += 18;
    for (const t of wrap(`Beside it, also narrower than ${byKey.get(b).name}:`, 48)) say(t, 12);
    for (const k of ks.sort((p, q) => inOrder(byKey.get(p), byKey.get(q)))) { draw(k, 12); y += 8; }
    y -= 8;
  }
  if (drawn.size < model.nodes.length) return null;
  const width = Math.round(wide + 12), height = Math.round(y + 12);
  return { width, height, svg: `<svg class="lens" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true" data-focus="${esc(focus)}">${arrow(id)}${lines.join("")}${words.join("")}${boxes.join("")}</svg>` };
}

/**
 * The Connections figure of an entity page: the picture (for those who see it; links that the keyboard
 * skips) and the same in words, folded away (screen readers and keyboards use that; the page's own lists
 * say most of it too). "" when the entity has nothing to show.
 */
export function lensFigure(V, O, key, { href = () => null, id = "lens", lang = V.s.defaultLanguage, open, hidden, fold, before = null, changes = null, context = false, band = null, seen = null } = {}) {
  const model = lensModel(V, O, key, { lang, open, hidden, fold, before, changes, context, band });
  if (model && seen) for (const n of model.nodes) if (n.kind !== "group") seen.add(n.key); // what the page shows (the site's deps)
  if (!model || model.nodes.length < 2) return "";
  const layout = lensLayout(model);
  // Never smaller than FLOOR. Where it doesn't fit then, the same in one column: the browser chooses by the width of
  // the place (a container query), also without JavaScript. Without a column it scrolls (app.js starts it at the focus).
  const least = (w) => Math.floor(w * FLOOR), scroll = (svg, w, cls = "") => `<div class="lens-scroll${cls}">${svg.replace('<svg class="lens"', `<svg class="lens" style="min-width:${least(w)}px"`)}</div>`;
  const svg = lensSvg(model, layout, { href, id }), column = lensColumn(model, { href, id: `${id}-column` });
  const pictures = column && column.width < layout.width
    ? `<style>@container lens (width < ${least(layout.width)}px) { #${id}-fit > .lens-across { display: none; } #${id}-fit > .lens-down { display: block; } }</style><div class="lens-fit" id="${id}-fit">${scroll(svg, layout.width, " lens-across")}${scroll(column.svg, column.width, " lens-down")}</div>`
    : scroll(svg, layout.width);
  const more = model.more ? ` <span class="muted small">(${model.more} more not shown)</span>` : "";
  return `<figure class="graph-wrap lens-wrap">${pictures}<figcaption>${diffKey(model)}${draftKey(model)}<details class="lens-words"><summary>The picture in words</summary>${lensList(model, { href })}</details>${more}</figcaption></figure>`;
}
