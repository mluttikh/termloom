// The Network: every term and class as a dot, linked as they are connected, laid out once (at build time
// for the website) so that modules form clusters. It is for health, not for navigation: what stands
// alone, what is still a draft, what has no definition, what changed lately (the report's "module map";
// finding and reading are the tree, the page and Lens). Opt-in: site.network.
//
//   networkGraph(V, O, {edgesOf, dates})  the dots and links (edgesOf: lens.js's, the same connections as
//                                 the Connections picture): {names, keys, kind, module, status, flags,
//                                 changed, modules, edges (Uint32Array of pairs), degree}
//   networkLayout(graph)          positions: Float32Array [x0, y0, x1, y1, …], ForceAtlas2, deterministic;
//                                 what isn't linked to the main picture packed under it (packApart)
//   networkPieces(graph)          {piece: Int32Array, main}: which linked piece each dot is in, and the largest
//   networkColours(graph, mode)   {category: Uint8Array, counts}: NETWORK_MODES
//   networkData(graph, urls)      what the website keeps: the graph with page addresses, positions rounded
//
// Pure, without the DOM and without imports (the website's network.js bundle stays small): the site build
// runs it in V8; networkview.js draws it.

export const ALONE = 1, NO_DEFINITION = 2, DRAFT = 4;
const COLLATOR = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

export const NETWORK_MODES = {
  health: { name: "What needs attention", categories: ["Connected and defined", "No definition", "On its own (no connections)"] },
  status: { name: "Status", categories: ["Approved", "Draft", "Other"] },
  module: { name: "Module", categories: [] }, // one per module: graph.modules
  changed: { name: "Last changed", categories: ["In the last 30 days", "In the last year", "Longer ago", "Not known"] },
};

/** The dots (terms and classes, by module and name) and the links between them (each pair once). */
export function networkGraph(V, O, { edgesOf, dates = null, lang = V.s.defaultLanguage } = {}) {
  const g = { names: [], keys: [], kind: [], module: [], status: [], flags: [], changed: [], modules: [] };
  const moduleIndex = new Map();
  const moduleOf = (id) => {
    if (!moduleIndex.has(id)) {
      const m = V.s.modules.find((x) => x.id === id);
      moduleIndex.set(id, g.modules.length);
      g.modules.push({ id: id || "", title: m ? m.title || m.id : "Not in a module" });
    }
    return moduleIndex.get(id);
  };
  for (const m of V.s.modules) moduleOf(m.id);
  const records = [];
  for (const t of V.terms.values()) records.push(["t", t, t.labels[lang] || V.label(t.iri)]);
  for (const c of O.items.values()) if (c.kind === "class") records.push(["c", c, c.labels?.[lang] || O.name(c.iri)]);
  // By module, then name: the same order on every build.
  records.sort((a, b) => (moduleOf(a[1].module) - moduleOf(b[1].module)) || COLLATOR.compare(a[2], b[2]) || (a[1].iri < b[1].iri ? -1 : 1));
  const at = new Map();
  for (const [kind, r, name] of records) {
    at.set(r.iri, g.keys.length);
    g.names.push(name); g.keys.push(r.iri); g.kind.push(kind); g.module.push(moduleOf(r.module));
    g.status.push(r.status || ""); g.changed.push((dates && dates[r.iri]) || "");
    g.flags.push((r.definition ? 0 : NO_DEFINITION) | (r.status && r.status !== "approved" ? DRAFT : 0));
  }
  const pairs = new Set(), edges = [];
  const degree = new Uint32Array(g.keys.length);
  for (let i = 0; i < g.keys.length; i++) {
    for (const e of edgesOf(V, O, g.keys[i])) {
      const a = at.get(e.from), b = at.get(e.to);
      if (a === undefined || b === undefined || a === b) continue;
      const id = a < b ? a * 1e6 + b : b * 1e6 + a;
      if (pairs.has(id)) continue;
      pairs.add(id);
      edges.push(a, b);
      degree[a]++; degree[b]++;
    }
  }
  for (let i = 0; i < degree.length; i++) if (!degree[i]) g.flags[i] |= ALONE;
  g.edges = Uint32Array.from(edges);
  g.degree = degree;
  return g;
}

/** A small, seeded random number generator (mulberry32): the same layout on every build. */
function random(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * ForceAtlas2 (Jacomy et al. 2014): dots repel by degree (Barnes–Hut, so n log n), links pull, gravity
 * keeps what stands alone near; adaptive speed per dot. Each module starts as a cloud on a circle, so the
 * modules end up as clusters. `iterations`: fewer for big graphs (the budget is the build's time).
 */
export function networkLayout(graph, { iterations = 0, seed = 1 } = {}) {
  const n = graph.keys.length, E = graph.edges, deg = graph.degree;
  const pos = new Float64Array(2 * n);
  if (!n) return new Float32Array(0);
  const rand = random(seed);
  const M = Math.max(1, graph.modules.length);
  const R = Math.sqrt(n) * 12;
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * graph.module[i]) / M, spread = R * 0.45;
    pos[2 * i] = (M > 1 ? Math.cos(a) * R : 0) + (rand() - 0.5) * spread;
    pos[2 * i + 1] = (M > 1 ? Math.sin(a) * R : 0) + (rand() - 0.5) * spread;
  }
  const its = iterations || (n < 2000 ? 300 : n < 10000 ? 150 : 80);
  const kr = 10, kg = 1, theta = 1.2;
  const mass = new Float64Array(n);
  for (let i = 0; i < n; i++) mass[i] = deg[i] + 1;
  const force = new Float64Array(2 * n), prev = new Float64Array(2 * n);
  let speed = 1;
  // The quadtree, in flat arrays: per cell its bounds' centre and size, mass and centre of mass, children.
  const cap = 4 * n + 8;
  const cx = new Float64Array(cap), cy = new Float64Array(cap), size = new Float64Array(cap);
  const cm = new Float64Array(cap), mx = new Float64Array(cap), my = new Float64Array(cap);
  const child = new Int32Array(4 * cap), body = new Int32Array(cap);
  for (let it = 0; it < its; it++) {
    // Build the tree.
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) { const x = pos[2 * i], y = pos[2 * i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    let cells = 1;
    cx[0] = (x0 + x1) / 2; cy[0] = (y0 + y1) / 2; size[0] = Math.max(x1 - x0, y1 - y0, 1) / 2 + 1;
    cm[0] = 0; mx[0] = 0; my[0] = 0; body[0] = -1; child.fill(-1, 0, 4);
    // body: -1 an empty leaf, >= 0 a leaf with that dot (and any on the same spot), -2 a split cell.
    const leaf = (c, q, j) => {
      const nc = cells++, h = size[c] / 2;
      cx[nc] = cx[c] + (q & 1 ? h : -h); cy[nc] = cy[c] + (q & 2 ? h : -h); size[nc] = h;
      cm[nc] = mass[j]; mx[nc] = pos[2 * j]; my[nc] = pos[2 * j + 1]; body[nc] = j; child.fill(-1, 4 * nc, 4 * nc + 4);
      child[4 * c + q] = nc;
    };
    const quadrant = (c, x, y) => (x >= cx[c] ? 1 : 0) + (y >= cy[c] ? 2 : 0);
    for (let i = 0; i < n; i++) {
      const x = pos[2 * i], y = pos[2 * i + 1], w = mass[i];
      for (let c = 0, depth = 0; ; depth++) {
        if (body[c] === -1) { body[c] = i; cm[c] = w; mx[c] = x; my[c] = y; break; }
        if (body[c] >= 0) {
          const j = body[c];
          if (depth > 40 || cells + 2 >= cap || (pos[2 * j] === x && pos[2 * j + 1] === y)) {
            mx[c] = (mx[c] * cm[c] + x * w) / (cm[c] + w); my[c] = (my[c] * cm[c] + y * w) / (cm[c] + w); cm[c] += w;
            break; // on the same spot: they share the leaf
          }
          body[c] = -2;
          leaf(c, quadrant(c, pos[2 * j], pos[2 * j + 1]), j);
        }
        mx[c] = (mx[c] * cm[c] + x * w) / (cm[c] + w); my[c] = (my[c] * cm[c] + y * w) / (cm[c] + w); cm[c] += w;
        const q = quadrant(c, x, y), k = child[4 * c + q];
        if (k === -1) { leaf(c, q, i); break; }
        c = k;
      }
    }
    // Repulsion (by the tree) and gravity.
    force.fill(0);
    const stack = new Int32Array(cells + 8);
    for (let i = 0; i < n; i++) {
      const x = pos[2 * i], y = pos[2 * i + 1], w = mass[i];
      let fx = 0, fy = 0, top = 0;
      stack[top++] = 0;
      while (top) {
        const c = stack[--top];
        if (!cm[c]) continue;
        const dx = x - mx[c], dy = y - my[c];
        const d2 = dx * dx + dy * dy;
        if (body[c] >= 0 || (2 * size[c]) * (2 * size[c]) < theta * theta * d2) {
          if (body[c] === i) continue;
          if (d2 > 1e-9) { const f = (kr * w * cm[c]) / d2; fx += dx * f; fy += dy * f; }
          continue;
        }
        for (let q = 0; q < 4; q++) { const k = child[4 * c + q]; if (k >= 0) stack[top++] = k; }
      }
      const d = Math.sqrt(x * x + y * y) || 1;
      fx -= (kg * w * x) / d; fy -= (kg * w * y) / d;
      force[2 * i] = fx; force[2 * i + 1] = fy;
    }
    // Attraction along the links.
    for (let e = 0; e < E.length; e += 2) {
      const a = E[e], b = E[e + 1];
      const dx = pos[2 * b] - pos[2 * a], dy = pos[2 * b + 1] - pos[2 * a + 1];
      force[2 * a] += dx; force[2 * a + 1] += dy; force[2 * b] -= dx; force[2 * b + 1] -= dy;
    }
    // Adaptive speed: swinging (a dot changing direction) against traction (going one way).
    let swing = 0, traction = 0;
    for (let i = 0; i < n; i++) {
      const sx = force[2 * i] - prev[2 * i], sy = force[2 * i + 1] - prev[2 * i + 1];
      const tx = force[2 * i] + prev[2 * i], ty = force[2 * i + 1] + prev[2 * i + 1];
      swing += mass[i] * Math.sqrt(sx * sx + sy * sy);
      traction += 0.5 * mass[i] * Math.sqrt(tx * tx + ty * ty);
    }
    const target = traction > 0 ? (traction / Math.max(swing, 1e-9)) * 1 : speed;
    speed += Math.min(target - speed, 0.5 * speed);
    for (let i = 0; i < n; i++) {
      const sx = force[2 * i] - prev[2 * i], sy = force[2 * i + 1] - prev[2 * i + 1];
      const s = Math.sqrt(sx * sx + sy * sy);
      const f = Math.min(0.1 * speed / (1 + Math.sqrt(speed * s)), 10 / (Math.sqrt(force[2 * i] ** 2 + force[2 * i + 1] ** 2) || 1));
      pos[2 * i] += force[2 * i] * f; pos[2 * i + 1] += force[2 * i + 1] * f;
      prev[2 * i] = force[2 * i]; prev[2 * i + 1] = force[2 * i + 1];
    }
  }
  packApart(graph, pos);
  return Float32Array.from(pos);
}

/** Which piece each dot is in (dots linked to each other, directly or through others), and the largest
 *  piece (-1 when no piece has two dots). */
export function networkPieces(graph) {
  const n = graph.names.length, E = graph.edges;
  const up = Int32Array.from({ length: n }, (_, i) => i);
  const root = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  for (let e = 0; e < E.length; e += 2) { const a = root(E[e]), b = root(E[e + 1]); if (a !== b) up[Math.max(a, b)] = Math.min(a, b); }
  const piece = new Int32Array(n), size = new Map();
  for (let i = 0; i < n; i++) { piece[i] = root(i); size.set(piece[i], (size.get(piece[i]) || 0) + 1); }
  let main = -1, most = 1;
  for (const [p, k] of size) if (k > most || (k === most && main >= 0 && p < main)) { main = p; most = k; }
  return { piece, main };
}

/**
 * What isn't linked to the main picture goes close under it, in rows: the pieces of a few linked dots first
 * (each keeps its shape), then the dots on their own. Nothing holds those in the layout, so the forces push
 * them far out, and fitting the view to them left most of it empty.
 */
function packApart(graph, pos) {
  const n = graph.names.length;
  const { piece, main } = networkPieces(graph);
  const pieces = new Map();
  for (let i = 0; i < n; i++) if (piece[i] !== main) (pieces.get(piece[i]) || pieces.set(piece[i], []).get(piece[i])).push(i);
  if (!pieces.size) return;
  const box = (dots) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of dots) { const x = pos[2 * i], y = pos[2 * i + 1]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return { x0, y0, x1, y1 };
  };
  const mainDots = [];
  for (let i = 0; i < n; i++) if (piece[i] === main) mainDots.push(i);
  const m = mainDots.length ? box(mainDots) : { x0: 0, y0: 0, x1: 0, y1: 0 };
  // The space between dots in the main picture (its middle link length), so that the rows look like a part of it.
  const lengths = [];
  for (let e = 0; e < graph.edges.length; e += 2) {
    const a = graph.edges[e], b = graph.edges[e + 1];
    if (piece[a] === main) lengths.push(Math.hypot(pos[2 * a] - pos[2 * b], pos[2 * a + 1] - pos[2 * b + 1]));
  }
  lengths.sort((a, b) => a - b);
  const step = lengths.length ? Math.max(lengths[lengths.length >> 1], 1) : 40;
  const width = Math.max(m.x1 - m.x0, 12 * step);
  // Bigger pieces first; the dots on their own in the graph's order (by module, then name).
  const list = [...pieces.values()].sort((a, b) => b.length - a.length || a[0] - b[0]);
  let x = m.x0, y = mainDots.length ? m.y1 + 2 * step : 0, row = 0;
  for (const dots of list) {
    const b = box(dots);
    // A name is drawn to the right of its dot: room for it.
    const w = b.x1 - b.x0 + 3 * step, h = Math.max(b.y1 - b.y0 + step, 0.6 * step);
    if (x > m.x0 && x + w > m.x0 + width) { x = m.x0; y += row; row = 0; }
    for (const i of dots) { pos[2 * i] += x - b.x0; pos[2 * i + 1] += y - b.y0; }
    x += w; row = Math.max(row, h);
  }
}

/** Each dot's colour category for `mode` (NETWORK_MODES), and how many there are of each. */
export function networkColours(graph, mode = "health", { today = new Date().toISOString().slice(0, 10) } = {}) {
  const n = graph.names.length;
  const category = new Uint8Array(n);
  const nCats = mode === "module" ? graph.modules.length : NETWORK_MODES[mode].categories.length;
  const counts = new Array(nCats).fill(0);
  const day = (s) => Date.parse(s + "T00:00:00Z") / 864e5;
  const now = day(today);
  for (let i = 0; i < n; i++) {
    const f = graph.flags[i];
    let c = 0;
    if (mode === "health") c = f & ALONE ? 2 : f & NO_DEFINITION ? 1 : 0;
    else if (mode === "status") c = graph.status[i] === "approved" ? 0 : f & DRAFT ? 1 : 2;
    else if (mode === "module") c = graph.module[i];
    else if (mode === "changed") { const d = graph.changed[i] ? now - day(graph.changed[i]) : NaN; c = isNaN(d) ? 3 : d <= 30 ? 0 : d <= 365 ? 1 : 2; }
    category[i] = c;
    counts[c]++;
  }
  return { category, counts };
}

/** What the website keeps: page addresses instead of keys, positions rounded (a smaller, stable file). */
export function networkData(graph, positions, urls = {}) {
  const { keys, degree, edges, ...rest } = graph;
  return { ...rest, urls: keys.map((k) => urls[k] || ""), edges: [...edges], xy: [...positions].map((v) => Math.round(v * 10) / 10) };
}
