// Map: the whole project at a glance, for orientation and for its health, not for reading one entity
// (that is the page and its Lens). A hierarchy map: an icicle, the project on the left, then its modules,
// their top terms (or classes), and so on to the right, each as tall as the number of terms at the end of
// its branches, so that thousands fit on one screen and big branches look big. Colours say what needs
// attention: status, a missing definition or name in a language, what changed lately.
//
// Pure functions without the DOM, so the website's build (in V8) makes the same data the editor uses:
//   mapTree(V, O, options)   the tree: flat arrays, one entry per node (index 0 is the root)
//   mapLayout(tree)          where each node goes: an icicle in units (depth across, share of leaves down)
//   mapColours(tree, mode)   each node's category for a colour mode, and the legend
// mapview.js draws it (WebGL, or a 2D canvas) and lets people move around it.

/** The kinds of node: the project, a module, a term, a class. */
export const KINDS = { p: "project", m: "module", t: "term", c: "class" };
/** Flags (a bit each): more than one broader one (the map shows it under the first, marked); no definition;
 * no name in one of the project's languages. */
export const MULTI = 1, NO_DEFINITION = 2, NO_NAME = 4;

/**
 * The tree to draw: { what, names, keys, parent, kind, status, flags, others: {node: [its other
 * broader ones, as nodes]}, changed: [day or ""] }. `what`: "terms" or "classes". `module`: only that module (it is
 * then the root). `dates`: {key: "2026-12-01"}, when each last changed (the website knows, from Git).
 * Polyhierarchy: a term with more than one broader term in its module is shown under the first of them by
 * name, and flagged; a term whose broader terms are all in other modules is a top term of its own module
 * (as in the module's tree).
 */
export function mapTree(V, O, { what = "terms", module = null, lang = V.s.defaultLanguage, dates = null, changes = null, removed = [] } = {}) {
  const languages = V.s.languages || [V.s.defaultLanguage];
  // Diff mode: `changes` (compare.js changesBetween) marks each node added or changed (diff); `removed`
  // [{key, name, kind}] lists what the change removed (no longer in the tree), of this map's kind.
  const t = { what, names: [], keys: [], parent: [], kind: [], status: [], flags: [], others: {}, changed: [], diff: [], removed: [] };
  const add = (name, key, parent, kind, status = "", flags = 0) => {
    t.names.push(name); t.keys.push(key); t.parent.push(parent); t.kind.push(kind);
    t.status.push(status); t.flags.push(flags); t.changed.push((dates && key && dates[key]) || "");
    t.diff.push((changes && key && changes.get(key)) || "");
    return t.names.length - 1;
  };
  t.removed = removed.filter((r) => (what === "terms" ? r.kind === "term" : r.kind === "class")).map((r) => r.name).sort((a, b) => COLLATOR.compare(a, b));
  const modules = V.s.modules.filter((m) => module === null || m.id === module);
  const root = module === null ? add(V.s.title || "Project", "", -1, "p") : -1;
  const terms = what === "terms";
  const name = (k) => (terms ? labelIn(V.terms.get(k), lang) || V.label(k) : labelIn(O.items.get(k), lang) || O.name(k));
  // By name, numbers by value ("term 9" before "term 10").
  const sortByName = (keys) => keys.map((k) => [name(k), k]).sort((a, b) => COLLATOR.compare(a[0], b[0]) || (a[1] < b[1] ? -1 : 1)).map((x) => x[1]);
  const record = (k) => (terms ? V.terms.get(k) : O.items.get(k));
  const ups = (r) => (terms ? r.broader : r.parents);

  // The members of each module, and the narrower ones of each (in the same module).
  const byModule = new Map(modules.map((m) => [m.id, []]));
  const all = terms ? V.terms.values() : O.items.values();
  for (const r of all) {
    if (!terms && r.kind !== "class") continue;
    const list = byModule.get(r.module) ?? (module === null && !V.s.modules.some((m) => m.id === r.module) ? byModule.get("") ?? byModule.set("", []).get("") : null);
    if (list) list.push(r.iri);
  }
  for (const [mid, members] of byModule) {
    if (!members.length) continue;
    const m = V.s.modules.find((x) => x.id === mid);
    const title = m ? m.title || m.id : module === null ? "Not in a module" : mid;
    const top = add(title, mid, module === null ? root : -1, "m");
    const inModule = new Set(members);
    const kids = new Map(), primary = new Map();
    for (const k of members) {
      const parents = sortByName(ups(record(k)).filter((p) => inModule.has(p) && p !== k));
      if (!parents.length) continue;
      primary.set(k, parents[0]);
      if (parents.length > 1) t.others[k] = parents.slice(1);
      (kids.get(parents[0]) || kids.set(parents[0], []).get(parents[0])).push(k);
    }
    // Depth first, top terms by name, each with its narrower ones by name; a cycle stops where it closes.
    const seen = new Set();
    const visit = (k, parent) => {
      if (seen.has(k)) return;
      seen.add(k);
      const r = record(k);
      let flags = (t.others[k] ? MULTI : 0) | (r.definition ? 0 : NO_DEFINITION);
      if (languages.some((l) => !r.labels[l])) flags |= NO_NAME;
      const i = add(name(k), k, parent, terms ? "t" : "c", r.status || "", flags);
      for (const c of sortByName(kids.get(k) || [])) visit(c, i);
    };
    for (const k of sortByName(members.filter((k) => !primary.has(k)))) visit(k, top);
    // What is only reachable through a cycle (every one has a broader one): shown at the top too.
    for (const k of sortByName(members.filter((k) => !seen.has(k)))) visit(k, top);
  }
  if (root === -1 && !t.names.length) add(module || "", module || "", -1, "m");
  // The other broader ones, by node.
  const at = new Map(t.keys.map((k, i) => [k, i]));
  const others = {};
  for (const [k, ps] of Object.entries(t.others)) if (at.has(k)) others[at.get(k)] = ps.map((p) => at.get(p)).filter((i) => i !== undefined);
  t.others = others;
  return t;
}

const labelIn = (r, lang) => r && (r.labels[lang] || "");
const COLLATOR = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/**
 * The icicle: for each node [x0, y0, x1, y1], in units: x is the depth (a node from its depth to depth + 1),
 * y the share of the leaves (0 to 1, the root all of it). Children in the order of the tree. Returns
 * { rects: Float32Array (4 per node), depth: Int32Array, leaves: Int32Array, maxDepth, children: [[...]] }.
 */
export function mapLayout(tree) {
  const n = tree.parent.length;
  const depth = new Int32Array(n), leaves = new Int32Array(n), rects = new Float32Array(n * 4);
  const children = Array.from({ length: n }, () => []);
  let maxDepth = 0;
  for (let i = 0; i < n; i++) {
    const p = tree.parent[i];
    if (p >= 0) { children[p].push(i); depth[i] = depth[p] + 1; if (depth[i] > maxDepth) maxDepth = depth[i]; }
  }
  // Parents come before their children (depth first), so one pass backwards sums the leaves.
  for (let i = n - 1; i >= 0; i--) {
    if (!children[i].length) leaves[i] = 1;
    const p = tree.parent[i];
    if (p >= 0) leaves[p] += leaves[i];
  }
  const roots = [];
  for (let i = 0; i < n; i++) if (tree.parent[i] < 0) roots.push(i);
  const total = roots.reduce((s, r) => s + leaves[r], 0) || 1;
  let y = 0;
  for (const r of roots) { place(r, y); y += leaves[r] / total; }
  function place(i, top) {
    // Iterative: a deep tree mustn't overflow the stack.
    const stack = [[i, top]];
    while (stack.length) {
      const [k, y0] = stack.pop();
      const h = leaves[k] / total;
      rects.set([depth[k], y0, depth[k] + 1, y0 + h], k * 4);
      let c0 = y0;
      const kids = children[k];
      const tops = [];
      for (const c of kids) { tops.push(c0); c0 += leaves[c] / total; }
      for (let j = kids.length - 1; j >= 0; j--) stack.push([kids[j], tops[j]]);
    }
  }
  return { rects, depth, leaves, maxDepth, children };
}

/** Colour modes: their name, and what each category means. Colours are mapview.js's. */
export const MODES = {
  status: { name: "Status", categories: ["Approved", "Draft", "Deprecated or withdrawn", "No status"] },
  definition: { name: "Definition", categories: ["Has a definition", "No definition yet"] },
  names: { name: "Names in every language", categories: ["Named in every language", "A name is missing"] },
  changed: { name: "Last changed", categories: ["In the last 30 days", "In the last year", "Longer ago", "Not known"] },
  structure: { name: "More than one broader one", categories: ["One broader one (or none)", "More than one: shown under the first"] },
  changes: { name: "What changed", categories: ["New", "Changed", "Not changed"] },
};

/**
 * Each node's category in `mode` (a Uint8Array: the index in MODES[mode].categories; 255 for the project
 * and module nodes) and how many there are of each: { category, counts }. `today`: "2026-12-07" for
 * "changed".
 */
export function mapColours(tree, mode, { today = "" } = {}) {
  const n = tree.parent.length, category = new Uint8Array(n), counts = new Array(MODES[mode].categories.length).fill(0);
  const now = today ? Date.parse(today) : 0;
  for (let i = 0; i < n; i++) {
    if (tree.kind[i] === "p" || tree.kind[i] === "m") { category[i] = 255; continue; }
    let c = 0;
    const f = tree.flags[i];
    if (mode === "status") { const s = tree.status[i]; c = s === "approved" ? 0 : s === "draft" ? 1 : s === "deprecated" || s === "withdrawn" ? 2 : 3; }
    else if (mode === "definition") c = f & NO_DEFINITION ? 1 : 0;
    else if (mode === "names") c = f & NO_NAME ? 1 : 0;
    else if (mode === "structure") c = f & MULTI ? 1 : 0;
    else if (mode === "changes") c = tree.diff?.[i] === "added" ? 0 : tree.diff?.[i] === "changed" ? 1 : 2;
    else if (mode === "changed") {
      const d = tree.changed[i] ? (now - Date.parse(tree.changed[i])) / 864e5 : NaN;
      c = Number.isNaN(d) || !now ? 3 : d <= 30 ? 0 : d <= 365 ? 1 : 2;
    }
    category[i] = c;
    counts[c]++;
  }
  return { category, counts };
}

/** The tree for the website: only what the map shows, with each node's page (urls[key]) and the node of
 * each module (modules: {id: node}). */
export function mapData(tree, urls = {}) {
  const { keys, ...rest } = tree;
  const modules = {};
  keys.forEach((k, i) => { if (tree.kind[i] === "m") modules[k] = i; });
  return { ...rest, urls: keys.map((k) => urls[k] || ""), modules };
}
