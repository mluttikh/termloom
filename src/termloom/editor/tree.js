// The sidebar tree, virtualized: the tree is flattened into rows (only the open branches), and only the
// rows in view are in the page. Scrolling, opening and closing a branch draw a few dozen rows, whatever
// the size of the vocabulary.
//
// A term with several broader terms is shown under each of them. Its narrower terms are shown at its
// first place only; at the others it is a leaf marked `again`, so the rows grow with the terms, not with
// the number of paths.

/**
 * The rows of a tree as shown. `roots` are node keys; `children(v)` gives the keys under `v`, in order;
 * `isOpen(v)` says whether a node's branch is open. A row is {v, depth, kids, open, again}: `kids` whether
 * it has children, `open` whether they follow, `again` whether this node was shown higher up already.
 */
export function treeRows(roots, children, isOpen) {
  const rows = [];
  const shown = new Set();
  const path = new Set(); // the nodes above the one being shown: a child among them is a loop
  const up = []; // the same, in order, with the depth each was shown at
  const stack = [...roots].reverse().map((v) => [v, 0]);
  while (stack.length) {
    const [v, depth] = stack.pop();
    while (up.length > depth) path.delete(up.pop());
    if (shown.has(v)) {
      rows.push({ v, depth, kids: false, open: false, again: true });
      continue;
    }
    shown.add(v);
    const kids = children(v).filter((k) => k !== v && !path.has(k));
    const open = kids.length > 0 && isOpen(v);
    rows.push({ v, depth, kids: kids.length > 0, open, again: false });
    if (open) {
      up.push(v);
      path.add(v);
      for (let i = kids.length - 1; i >= 0; i--) stack.push([kids[i], depth + 1]);
    }
  }
  return rows;
}

/** How many different nodes are below `v`, at every level; `children(v)` as for treeRows. */
export function countBelow(v, children) {
  const seen = new Set([v]);
  const stack = [v];
  while (stack.length) for (const k of children(stack.pop())) if (!seen.has(k)) { seen.add(k); stack.push(k); }
  return seen.size - 1;
}

/** The rows to draw, [first, end), for a list scrolled to `top` in a view `height` high: those in view
 * and `extra` more on either side, so a quick scroll shows no gap. */
export function visibleRange(top, height, rowHeight, count, extra = 8) {
  const first = Math.max(0, Math.floor(top / rowHeight) - extra);
  const end = Math.min(count, Math.ceil((top + height) / rowHeight) + extra);
  return [first, Math.max(first, end)];
}

/**
 * The paths from the top of a hierarchy down to `v`, each a list of keys ending with `v`; `parents(v)`
 * gives the keys above a node. At most `limit` paths, the shortest first; a loop ends a path.
 */
export function pathsTo(v, parents, limit = 5) {
  const done = [];
  let frontier = [[v]];
  while (frontier.length && done.length < limit) {
    const next = [];
    for (const path of frontier) {
      const ups = parents(path[0]).filter((p) => !path.includes(p));
      if (!ups.length) done.push(path);
      else for (const p of ups) next.push([p, ...path]);
    }
    frontier = next.slice(0, 200); // a hierarchy with very many paths: enough to show a few
  }
  return done.slice(0, limit).sort((a, b) => a.length - b.length);
}

/**
 * A virtualized list in `box`, which scrolls. `draw(row, index)` makes the element of a row; every row is
 * `rowHeight` pixels high. Rows are items or headings: anything `draw` understands.
 */
export class VirtualList {
  constructor(box, { rowHeight = 26, draw }) {
    this.box = box;
    this.rowHeight = rowHeight;
    this.draw = draw;
    this.rows = [];
    this.inner = document.createElement("div");
    this.inner.className = "ed-vlist";
    this.inner.setAttribute("role", "presentation");
    this.drawn = [-1, -1];
    this.pending = false;
    box.addEventListener("scroll", () => this.schedule());
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => this.schedule()).observe(box);
  }

  /** Show `rows`; keeps the scroll position unless `focus` (an index) must come into view. */
  show(rows, focus = -1) {
    this.rows = rows;
    if (this.inner.parentNode !== this.box) this.box.replaceChildren(this.inner);
    this.inner.style.height = `${rows.length * this.rowHeight}px`;
    this.drawn = [-1, -1];
    if (focus >= 0) this.reveal(focus);
    this.render();
  }

  /** Scroll so row `i` is in view (if it isn't). */
  reveal(i) {
    const top = i * this.rowHeight, view = this.box.clientHeight || 400;
    if (top < this.box.scrollTop) this.box.scrollTop = top;
    else if (top + this.rowHeight > this.box.scrollTop + view) this.box.scrollTop = top + this.rowHeight - view;
  }

  schedule() {
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => { this.pending = false; this.render(); });
  }

  render() {
    const [first, end] = visibleRange(this.box.scrollTop, this.box.clientHeight || 400, this.rowHeight, this.rows.length);
    if (first === this.drawn[0] && end === this.drawn[1]) return;
    const keep = this.box.contains(document.activeElement) ? document.activeElement.closest("[data-row]")?.dataset.row : null;
    const els = [];
    for (let i = first; i < end; i++) {
      const el = this.draw(this.rows[i], i);
      el.dataset.row = String(i);
      el.style.top = `${i * this.rowHeight}px`;
      el.style.height = `${this.rowHeight}px`;
      els.push(el);
    }
    this.inner.replaceChildren(...els);
    this.drawn = [first, end];
    if (keep != null) this.focusRow(Number(keep), false);
  }

  /** Put the keyboard focus on row `i`'s first focusable element, scrolling it into view. */
  focusRow(i, reveal = true) {
    if (i < 0 || i >= this.rows.length) return false;
    if (reveal) { this.reveal(i); this.render(); }
    const el = this.inner.querySelector(`[data-row="${i}"]`);
    const target = el && (el.matches("a, button, [tabindex]") ? el : el.querySelector("a") || el.querySelector("[tabindex]")); // the name, not the arrow that folds
    if (!target) return false;
    target.focus({ preventScroll: true });
    return true;
  }
}
