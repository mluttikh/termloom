// Lens: the neighbourhood of one term, class, property or individual as a small graph, for the entity page
// on the website and in the editor. It grows from a focus (its broader ones up to the top, its narrower
// ones, what it is directly connected to), never shows the whole vocabulary, and folds a large group
// into one node ("37 narrower terms") that the person opens on purpose (the research behind it: van Ham
// and Perer's "search, show context, expand on demand"; WebVOWL's automatic hiding is what it avoids).
//
// Pure functions over the model, without the DOM, so the site build draws the same picture (in V8):
//   lensModel(V, O, focus, options)  which nodes and edges to show
//   lensLayout(model)                where: layers, broader ones above (a layered, Sugiyama-style layout)
//   lensSvg(model, layout, options)  the picture, with every node a link to its page
//   lensList(model, options)         the same as a list, for screen readers and keyboards
import { NS } from "./turtle.js";
import { nameOf } from "./page.js";

const RDF_TYPE = NS.rdf + "type";
const SKOS = (x) => NS.skos + x;
const RDFS = (x) => NS.rdfs + x;
const OWL = (x) => NS.owl + x;
const CONCEPT_LINK = NS.dcterms + "subject";
const named = (o) => o && o.t === "iri";
const node = (v) => ({ t: "iri", v });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/**
 * The kinds of relation: `up` ones are the hierarchy (drawn upwards, from the narrower to the broader one);
 * `words` say an edge in the list ("{a} is a kind of {b}"); `name` is the filter's.
 */
export const RELATIONS = {
  broader: { up: true, name: "Broader and narrower terms", words: "is narrower than" },
  subclass: { up: true, name: "Broader and narrower classes", words: "is a kind of" },
  subproperty: { up: true, name: "Broader and narrower properties", words: "is a kind of" },
  type: { up: true, name: "Members", words: "is a" },
  related: { name: "Related terms", words: "is related to" },
  term: { name: "Terms and classes", words: "models the term" },
  property: { name: "Relationships", words: "" },
  rule: { name: "Rules", words: "" },
  domain: { name: "Domain and range", words: "can have" },
  range: { name: "Domain and range", words: "has as its value" },
  value: { name: "Values", words: "" },
  disjoint: { name: "Never also", words: "is never also" },
};
const HIERARCHY = new Set(Object.keys(RELATIONS).filter((r) => RELATIONS[r].up));
const GROUP_NAMES = {
  broader: ["narrower term", "narrower terms", "broader term", "broader terms"],
  subclass: ["narrower class", "narrower classes", "broader class", "broader classes"],
  subproperty: ["narrower property", "narrower properties", "broader property", "broader properties"],
  type: ["member", "members", "type", "types"],
};
const PRIORITY = ["rule", "property", "value", "domain", "range", "term", "related", "disjoint", ...Object.keys(RELATIONS)];
const DIFF_WORDS = { added: "new", removed: "removed", changed: "changed" };
const HOW = { some: "at least one", only: "only", min: "at least", max: "at most", exactly: "exactly" };
const MAX_DEPTH = 8; // broader ones shown above the focus at most
const SMALL = 6; // a term's picture with fewer boxes than this gets its siblings beside it (context)
const SIBLINGS = 5; // at most, then "N more narrower terms"
/** A page's picture: at most this many in a row of the focus's neighbours, then "N more" (lensModel's band). */
export const BAND = 5;
const SCHEMA = new Set([RDF_TYPE, RDFS("subClassOf"), RDFS("subPropertyOf"), RDFS("domain"), RDFS("range"), RDFS("isDefinedBy"),
  SKOS("inScheme"), SKOS("broader"), SKOS("narrower"), SKOS("related"), SKOS("topConceptOf"), CONCEPT_LINK, OWL("disjointWith"),
  NS.dcterms + "isReplacedBy", OWL("equivalentClass"), OWL("inverseOf")]);

/** What kind `v` is: term, class, object, datatype, annotation, individual or external (null: unknown). */
/** What a box's preview says: its status and definition ("" when it has none). */
export function statusOf(V, O, k) {
  return (V.terms.get(k) || O.items.get(k))?.status || "";
}
export function definitionOf(V, O, k) {
  if (V.terms.has(k)) return V.terms.get(k).definition || "";
  const d = O.items.get(k)?.definition;
  return typeof d === "string" ? d : (d && (d[V.s.defaultLanguage] || Object.values(d)[0])) || "";
}

export function kindOf(V, O, v) {
  if (V.terms.has(v)) return "term";
  const item = O.items.get(v);
  if (item) return item.kind;
  return O.external?.has(v) ? "external" : null;
}

/** A rule's words for its edge: "owns: at least one", "has: at most 2". */
function ruleLabel(O, r) {
  const p = r.inverse ? `(inverse of ${O.name(r.prop)})` : O.name(r.prop);
  if (r.how === "value") return p;
  return `${p}: ${HOW[r.how] || r.how}${r.how === "min" || r.how === "max" || r.how === "exactly" ? ` ${r.n}` : ""}`;
}

/** The value a rule points at, if it is one entity (a class, or an individual for hasValue). */
function ruleTarget(r) {
  if (typeof r.value === "string") return r.value;
  if (r.value && r.value.t === "iri") return r.value.v;
  return "";
}

/**
 * Every edge at `key`: [{from, to, rel, label}], with hierarchy edges from the narrower to the broader one.
 * Only entities the project knows (terms, classes, properties, individuals, external classes).
 */
export function edgesOf(V, O, key) {
  const g = O.g, s = node(key), out = [];
  const known = (v) => !!kindOf(V, O, v);
  const add = (from, to, rel, label = "") => { if (from && to && from !== to && known(from) && known(to)) out.push({ from, to, rel, label }); };
  const kind = kindOf(V, O, key);
  if (kind === "term") {
    for (const b of V.terms.get(key).broader) add(key, b, "broader");
    for (const c of V.children.get(key) || []) add(c, key, "broader");
    for (const r of g.objects(s, SKOS("related"))) if (named(r)) add(key, r.v, "related");
    for (const r of g.subjects(SKOS("related"), s)) if (named(r)) add(r.v, key, "related");
    for (const c of g.subjects(CONCEPT_LINK, s)) if (named(c)) add(c.v, key, "term");
    return out;
  }
  const item = O.items.get(key);
  if (kind === "class") {
    for (const p of item.parents) add(key, p, "subclass");
    for (const c of O.subclassesOf(key)) add(c, key, "subclass");
    for (const t of g.objects(s, CONCEPT_LINK)) if (named(t)) add(key, t.v, "term");
    for (const x of [...g.objects(s, OWL("disjointWith")), ...g.subjects(OWL("disjointWith"), s)]) if (named(x)) add(key, x.v, "disjoint");
    for (const i of g.subjects(RDF_TYPE, s)) if (named(i) && O.items.get(i.v)?.kind === "individual") add(i.v, key, "type");
    for (const b of g.objects(s, RDFS("subClassOf"))) {
      if (b.t !== "bnode") continue;
      const r = O.readRule(g, b);
      if (r.prop && ruleTarget(r)) add(key, ruleTarget(r), "rule", ruleLabel(O, r));
    }
    // Rules of other classes that point here.
    for (const [x, p] of g.pointingTo(s)) {
      if (x.t !== "bnode" || ![OWL("someValuesFrom"), OWL("allValuesFrom"), OWL("onClass"), OWL("hasValue")].includes(p.v)) continue;
      const owner = O.ownerOf(x);
      if (owner && O.items.get(owner)?.kind === "class") {
        const r = O.readRule(g, x);
        if (r.prop) add(owner, key, "rule", ruleLabel(O, r));
      }
    }
    // Relationships: properties used on it (domain) to their values (range), and those whose value it is.
    for (const p of g.subjects(RDFS("domain"), s)) {
      if (!named(p)) continue;
      for (const r of g.objects(p, RDFS("range"))) if (named(r)) add(key, r.v, "property", O.name(p.v));
    }
    for (const p of g.subjects(RDFS("range"), s)) {
      if (!named(p)) continue;
      for (const d of g.objects(p, RDFS("domain"))) if (named(d)) add(d.v, key, "property", O.name(p.v));
    }
    return out;
  }
  if (kind === "individual") {
    for (const t of item.types || []) add(key, t, "type");
    for (const [, p, o] of g.about(s)) if (!SCHEMA.has(p.v) && named(o) && O.items.has(o.v)) add(key, o.v, "value", O.name(p.v));
    for (const [x, p] of g.pointingTo(s)) if (x.t === "iri" && !SCHEMA.has(p.v) && O.items.get(x.v)?.kind === "individual") add(x.v, key, "value", O.name(p.v));
    return out;
  }
  if (kind && kind !== "external") { // a property
    for (const p of g.objects(s, RDFS("subPropertyOf"))) if (named(p)) add(key, p.v, "subproperty");
    for (const p of g.subjects(RDFS("subPropertyOf"), s)) if (named(p)) add(p.v, key, "subproperty");
    for (const d of g.objects(s, RDFS("domain"))) if (named(d)) add(d.v, key, "domain");
    for (const r of g.objects(s, RDFS("range"))) if (named(r)) add(key, r.v, "range");
  }
  return out;
}

/**
 * The nodes and edges around `focus`: { focus, nodes: [{key, kind, name, group?: {of, rel, dir, keys}}],
 * edges: [{from, to, rel, labels: [..]}], more: entities left out to stay under `max` }.
 * - `open`: keys whose neighbours are shown too (the person expanded them), and group keys opened.
 * - `hidden`: relation kinds not shown.
 * - A group of more than `fold` neighbours of one kind is one node, until it is opened.
 * - `band` (a page's picture): a group of the focus's neighbours with more than `band` + 1 shows its first
 *   `band` and folds the rest into one "N more …" box, so no row grows long; opened, it shows them all.
 * - `context` (a term's page): where it sits, for a term with little of its own to show (fewer than SMALL
 *   boxes): the other narrower terms of its broader ones beside it (SIBLINGS at most, then one "N more"
 *   box), marked `context: "sibling"`, and on each term the number of narrower terms not in the picture
 *   (`below`). Skosmos and Getty give a term the same context: its place among its siblings.
 */
export function lensModel(V, O, focus, { open = [], hidden = [], max = 120, fold = 12, lang = V.s.defaultLanguage, before = null, changes = null, context = false, band = null } = {}) {
  // Diff mode (`before`: {V, O} as it was, compare.js; `changes`: its changesBetween): the edges of both,
  // those only before marked removed and those only now added; nodes marked added, changed or removed.
  const kind = (k) => kindOf(V, O, k) || (before && kindOf(before.V, before.O, k)) || null;
  if (!kind(focus)) return null;
  const opened = new Set(open), off = new Set(hidden);
  const nodes = new Map(), edges = [], cache = new Map();
  let more = 0;
  const edgeId = (e) => `${e.from}|${e.to}|${e.rel}|${e.label}`;
  const compute = (k) => {
    const now = kindOf(V, O, k) ? edgesOf(V, O, k) : [];
    if (!before) return now;
    const was = kindOf(before.V, before.O, k) ? edgesOf(before.V, before.O, k) : [];
    const nowIds = new Set(now.map(edgeId)), wasIds = new Set(was.map(edgeId));
    return [...now.map((e) => (wasIds.has(edgeId(e)) ? e : { ...e, diff: "added" })), ...was.filter((e) => !nowIds.has(edgeId(e))).map((e) => ({ ...e, diff: "removed" }))];
  };
  const edgesAt = (k) => cache.get(k) || cache.set(k, compute(k).filter((e) => !off.has(e.rel))).get(k);
  const name = (k) => (kindOf(V, O, k) ? nameOf(V, O, k, lang) || O.name(k) : before ? nameOf(before.V, before.O, k, lang) || before.O.name(k) : O.name(k));
  const include = (k) => {
    if (nodes.has(k)) return true;
    if (nodes.size >= max) { more++; return false; }
    const n = { key: k, kind: kind(k), name: name(k) };
    const st = statusOf(V, O, k);
    if (st && st !== "approved") n.status = st; // said in the box: a word and its border, never colour alone
    const d = changes && changes.get(k);
    if (d) n.diff = d;
    nodes.set(k, n);
    return true;
  };
  // The neighbours of `k`, by kind of relation and direction; a big group folds into one node.
  const neighbours = (k, cap = null) => {
    const groups = new Map();
    for (const e of edgesAt(k)) {
      const dir = e.from === k ? "out" : "in";
      const other = dir === "out" ? e.to : e.from;
      const id = `${e.rel}|${dir}`;
      (groups.get(id) || groups.set(id, []).get(id)).push(other);
    }
    for (const [id, keys] of groups) {
      const [rel, dir] = id.split("|");
      const unique = [...new Set(keys)].sort((a, b) => name(a).localeCompare(name(b)));
      const gk = `group:${k}|${id}`;
      if (cap && unique.length > cap + 1 && !opened.has(gk)) {
        // The first few, then the rest as one box ("8 more narrower terms").
        for (const o of unique.slice(0, cap)) include(o);
        const rest = unique.slice(cap).filter((o) => !nodes.has(o));
        const words = GROUP_NAMES[rel];
        if (rest.length && nodes.size < max) nodes.set(gk, { key: gk, kind: "group", name: words ? `${rest.length} more ${words[(dir === "in" ? 0 : 2) + 1]}` : `${rest.length} more`, group: { of: k, rel, dir, keys: rest } });
        else more += rest.length;
        continue;
      }
      if (unique.length > fold && !opened.has(gk)) {
        const words = GROUP_NAMES[rel];
        const label = words ? `${unique.length} ${words[(dir === "in" ? 0 : 2) + 1]}` : `${unique.length} more`;
        if (nodes.size < max) nodes.set(gk, { key: gk, kind: "group", name: label, group: { of: k, rel, dir, keys: unique } });
        else more += unique.length;
        continue;
      }
      for (const o of unique) include(o);
    }
  };
  include(focus);
  nodes.get(focus).centre = true;
  // The broader ones up to the top: the ancestor chart.
  let level = [focus];
  for (let depth = 0; depth < MAX_DEPTH && level.length; depth++) {
    const next = [];
    for (const k of level) for (const e of edgesAt(k)) if (HIERARCHY.has(e.rel) && e.from === k && !nodes.has(e.to) && include(e.to)) next.push(e.to);
    level = next;
  }
  neighbours(focus, band);
  if (context && kind(focus) === "term" && nodes.size < SMALL) {
    const ups = edgesAt(focus).filter((e) => e.rel === "broader" && e.from === focus && nodes.has(e.to)).map((e) => e.to);
    for (const b of [...new Set(ups)]) {
      const sibs = [...new Set(edgesAt(b).filter((e) => e.rel === "broader" && e.to === b && e.from !== focus).map((e) => e.from))]
        .filter((k) => !nodes.has(k)).sort((x, y) => name(x).localeCompare(name(y)));
      const gk = `group:${b}|siblings`;
      const shown = opened.has(gk) || sibs.length <= SIBLINGS + 1 ? sibs : sibs.slice(0, SIBLINGS);
      for (const k of shown) if (include(k)) nodes.get(k).context = "sibling";
      const rest = sibs.slice(shown.length);
      if (rest.length && nodes.size < max) nodes.set(gk, { key: gk, kind: "group", name: `${rest.length} more narrower terms`, context: "sibling", group: { of: b, rel: "broader", dir: "in", keys: rest } });
    }
  }
  for (const k of open) if (nodes.has(k) && !k.startsWith("group:")) neighbours(k);
  // The edges shown: the hierarchy between the nodes shown, and the other edges at the focus and the nodes
  // opened (not every edge between neighbours: that is what makes whole-graph pictures unreadable). Edges
  // between the same two nodes in the same direction are bundled into one, with all their labels.
  const bundled = new Map();
  const at = (e) => e.from === focus || e.to === focus || opened.has(e.from) || opened.has(e.to);
  for (const k of nodes.keys()) {
    if (k.startsWith("group:")) continue;
    for (const e of edgesAt(k)) {
      if (!nodes.has(e.from) || !nodes.has(e.to)) continue;
      const up = HIERARCHY.has(e.rel);
      if (!up && !at(e)) continue;
      const id = (up ? `${e.from}|${e.to}|${e.rel}` : e.rel === "related" || e.rel === "disjoint" ? `${[e.from, e.to].sort().join("|")}|${e.rel}` : `${e.from}|${e.to}`) + `|${e.diff || ""}`;
      const b = bundled.get(id) || bundled.set(id, { from: e.from, to: e.to, rel: e.rel, labels: [], ...(e.diff ? { diff: e.diff } : {}), ...(nodes.get(e.from).context ? { context: true } : {}) }).get(id);
      if (PRIORITY.indexOf(e.rel) < PRIORITY.indexOf(b.rel)) b.rel = e.rel;
      if (e.label && !b.labels.includes(e.label)) b.labels.push(e.label);
    }
  }
  // "has shipper" says less than "has shipper: exactly 1": keep the longer.
  for (const b of bundled.values()) b.labels = b.labels.filter((l) => !b.labels.some((m) => m !== l && m.startsWith(l)));
  for (const n of nodes.values()) {
    if (!n.group) continue;
    const { of, rel, dir } = n.group;
    const e = dir === "out" ? { from: of, to: n.key, rel, labels: [], group: true } : { from: n.key, to: of, rel, labels: [], group: true };
    edges.push(n.context ? { ...e, context: true } : e);
  }
  // How many narrower terms each term has that the picture doesn't show: a short chain still says how
  // much is under each step (PoolParty sizes its bubbles by it).
  if (context) {
    for (const n of nodes.values()) {
      if (n.kind !== "term" || !V.terms.has(n.key)) continue;
      const kids = V.children.get(n.key) || [];
      if (kids.some((c) => !nodes.has(c)) && !nodes.has(`group:${n.key}|broader|in`)) n.below = kids.length;
    }
  }
  edges.push(...[...bundled.values()].map((e) => ({ ...e, labels: e.labels.sort() })));
  return { focus, nodes: [...nodes.values()], edges, more };
}

// -- layout ------------------------------------------------------------------------------------------

const ROW = 92, GAP = 22, H = 34, PAD = 24, MAX_TEXT = 214;
/** Names are drawn at this many pixels (--text-graph), and a page never shows them below FLOOR of that (11px):
 * a picture too wide for its place scrolls sideways instead. */
const TEXT = 12.5;
export const FLOOR = 11 / TEXT;
/** How wide a letter is at that size. The website's build has no browser to measure with, so by kind of letter: the
 * wider of the system font and Arial, in the centre's bold, so that a box fits its text in other fonts too. */
const letterWidth = (c) => (/[ .,:;'!|/\\·ijlI]/.test(c) ? 4.2 : /[-()[\]{}"tfr]/.test(c) ? 5.3 : /[mMW@%]/.test(c) ? 12 : c === "w" ? 10.4
  : /[a-z]/.test(c) ? 7.7 : /[0-9]/.test(c) ? 8.5 : /\p{M}/u.test(c) ? 0
  : /[\p{Ideographic}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\p{Extended_Pictographic}…\u3000-\u303f\uff00-\uff60]/u.test(c) ? 13
  : /[ЖШЩЮФ]/.test(c) ? 13 : /[жшщмюфы]/.test(c) ? 11 : /\p{Lu}/u.test(c) ? 9.6 : 8.4);
export const textWidth = (s) => [...s].reduce((t, c) => t + letterWidth(c), 0);
const shortName = (s) => {
  if (textWidth(s) <= MAX_TEXT) return s;
  let out = "", w = letterWidth("…");
  for (const c of s) { w += letterWidth(c); if (w > MAX_TEXT) break; out += c; }
  return `${out.trimEnd()}…`;
};
// A draft has a small dashed circle before its name (its badge's icon), and the word where there is room: the
// tooltip, the card, the key and the list. The other statuses say "don't use this": a word in the box.
const isDraft = (n) => n.status === "draft";
const MARK = 13; // the circle and the space after it
const underName = (n) => [isDraft(n) ? "" : n.status, n.below ? `${n.below} narrower` : ""].filter(Boolean).join(" · ");
// The centre's name is bold, which some fonts (DejaVu, on Linux) draw wider still.
const nameWidth = (n) => textWidth(shortName(n.name)) * (n.centre ? 1.1 : 1) + (isDraft(n) ? MARK : 0);
const widthOf = (n) => Math.max(64, Math.round(Math.max(nameWidth(n), textWidth(underName(n))) + PAD));
const TALL = 46; // a box with a second line: how many narrower terms it has
const heightOf = (n) => (underName(n) ? TALL : H);

const LABEL_CHAR = 6.1, MAX_LABEL = 34;
const shortLabel = (s) => (s.length > MAX_LABEL ? s.slice(0, MAX_LABEL - 1).trimEnd() + "…" : s);
const edgeText = (e) => (e.labels.length ? e.labels.join(", ") : e.rel === "disjoint" ? "never also" : e.rel === "term" ? "models" : "");

const ROOM = 650; // as wide as a picture gets before its long rows are stacked: what a page has room for at 11px
const STACK = 3; // boxes in a row, at least, to stack them

/**
 * Where each node goes (layOut), with long rows stacked when the picture is wider than ROOM: a broader one's
 * narrower ones along one line, as in an organisation chart, which turns width into height. The focus's go under
 * it, in two columns; another's (a small term's siblings) in one column on the right, or else the left. The widest
 * row first, only until the picture fits, and never where a line would run through a box.
 */
export function lensLayout(model) {
  let best = layOut(model);
  if (best.width <= ROOM) return best;
  const stacks = [];
  for (const row of stackable(model)) {
    for (const side of row.of === model.focus ? ["below", "right", "left"] : ["right", "left"]) {
      if (stacks.some((s) => s.side === side)) continue;
      const tried = layOut(model, [...stacks, { ...row, side }]);
      if (!tried.clear || tried.width >= best.width) continue;
      best = tried;
      stacks.push({ ...row, side });
      break;
    }
    if (best.width <= ROOM) break;
  }
  return best;
}

/** The rows that can be stacked, the widest first: [{of, keys}], the narrower ones of `of` that connect to nothing
 * else in the picture; a "5 more" box last. */
function stackable(model) {
  const byKey = new Map(model.nodes.map((n) => [n.key, n])), edges = new Map(), rows = new Map();
  for (const e of model.edges) for (const k of [e.from, e.to]) edges.set(k, (edges.get(k) || 0) + 1);
  for (const e of model.edges) {
    if (HIERARCHY.has(e.rel) && e.from !== model.focus && edges.get(e.from) === 1) (rows.get(e.to) || rows.set(e.to, []).get(e.to)).push(e.from);
  }
  const wide = (r) => r.keys.reduce((t, k) => t + widthOf(byKey.get(k)) + GAP, 0);
  return [...rows].map(([of, keys]) => ({ of, keys: keys.sort((a, b) => inOrder(byKey.get(a), byKey.get(b))) }))
    .filter((r) => r.keys.length >= STACK).sort((a, b) => wide(b) - wide(a));
}
/** By name, a group ("5 more narrower terms") after the ones it adds to. */
const inOrder = (a, b) => (a.kind === "group") - (b.kind === "group") || a.name.localeCompare(b.name);

/**
 * Where each node goes: {pos: Map key -> {x, y, w, h, side, stack?}, width, height, clear}. The hierarchy in layers
 * (broader ones above, longest path; the order in each layer by the barycentre of the neighbours, a few
 * sweeps; then each node pulled towards its neighbours without overlapping). The other neighbours in
 * columns beside it, one per row, next to what they connect to: those it points to on the right, those
 * pointing at it on the left, so it reads from left to right. Deterministic: the same model always gives
 * the same picture. `stacks`: [{of, keys, side}], the rows that are stacked instead (lensLayout); `clear`: no
 * stack is in the way of anything.
 */
function layOut(model, stacks = []) {
  const stacked = new Set(stacks.flatMap((s) => s.keys));
  const byKey = new Map(model.nodes.map((n) => [n.key, n]));
  const up = model.edges.filter((e) => HIERARCHY.has(e.rel));
  // A small term's siblings (context) go on its right, and its other connections all on its left, so that
  // no line has to cross them.
  const beside = model.nodes.some((n) => n.context);
  const inTree = new Set([model.focus, ...up.flatMap((e) => [e.from, e.to])]);
  const tree = model.nodes.map((n) => n.key).filter((k) => inTree.has(k));
  const nbrs = new Map(model.nodes.map((n) => [n.key, []]));
  for (const e of model.edges) { nbrs.get(e.from).push(e.to); nbrs.get(e.to).push(e.from); }
  // Layers: the longest path from the top, along hierarchy edges (from the narrower to the broader one).
  const rank = new Map(tree.map((k) => [k, 0]));
  for (let i = 0; i < tree.length; i++) {
    let changed = false;
    for (const e of up) if (rank.get(e.from) < rank.get(e.to) + 1) { rank.set(e.from, rank.get(e.to) + 1); changed = true; }
    if (!changed) break;
  }
  const layers = [];
  for (const k of tree) if (!stacked.has(k)) (layers[rank.get(k)] ||= []).push(k);
  for (let i = 0; i < layers.length; i++) layers[i] ||= [];
  const index = new Map();
  const place = () => layers.forEach((l) => l.forEach((k, i) => index.set(k, i / Math.max(1, l.length - 1))));
  place();
  for (let sweep = 0; sweep < 6; sweep++) {
    for (const li of sweep % 2 ? [...layers.keys()].reverse() : [...layers.keys()]) {
      const bary = (k) => { const ns = nbrs.get(k).filter((n) => index.has(n) && rank.get(n) !== rank.get(k)); return ns.length ? ns.reduce((t, n) => t + index.get(n), 0) / ns.length : index.get(k); };
      const b = new Map(layers[li].map((k) => [k, bary(k)]));
      layers[li].sort((x, y) => b.get(x) - b.get(y) || (beside && ((x === model.focus) - (y === model.focus)) * -1) || inOrder(byKey.get(x), byKey.get(y)));
      place();
    }
  }
  const pos = new Map();
  layers.forEach((l, li) => {
    let x = 0;
    for (const k of l) { const n = byKey.get(k), w = widthOf(n), h = heightOf(n); pos.set(k, { x, y: li * ROW - (h - H) / 2, w, h, side: null }); x += w + GAP; }
    for (const k of l) pos.get(k).x -= x / 2;
  });
  const centre = (k) => pos.get(k).x + pos.get(k).w / 2;
  for (let it = 0; it < 8; it++) {
    for (const l of layers) {
      const want = new Map();
      for (const k of l) {
        const ns = nbrs.get(k).filter((n) => rank.has(n) && !stacked.has(n) && rank.get(n) !== rank.get(k));
        if (ns.length) want.set(k, ns.reduce((t, n) => t + centre(n), 0) / ns.length);
        if (ns.length) pos.get(k).x += (want.get(k) - centre(k)) * 0.5;
      }
      for (let i = 1; i < l.length; i++) { const a = pos.get(l[i - 1]), b = pos.get(l[i]); if (b.x < a.x + a.w + GAP) b.x = a.x + a.w + GAP; }
      for (let i = l.length - 2; i >= 0; i--) { const a = pos.get(l[i]), b = pos.get(l[i + 1]); if (a.x + a.w + GAP > b.x) a.x = b.x - a.w - GAP; }
      // Pushing apart moves a layer one way: put it back, as a whole, where its nodes want to be.
      if (want.size) {
        const shift = [...want].reduce((t, [k, x]) => t + x - centre(k), 0) / want.size;
        for (const k of l) pos.get(k).x += shift;
      }
    }
  }
  // The stacks: each box on its line, which it reaches from the one before it (the first from the broader one).
  for (const { of, keys, side } of [...stacks].sort((a, b) => (b.side === "below") - (a.side === "below"))) {
    const p = pos.get(of), step = TALL + 8;
    const boxes = [...pos.values()];
    const x = side === "below" ? p.x + p.w / 2 : side === "right" ? Math.max(...boxes.map((q) => q.x + q.w)) + 24 : Math.min(...boxes.map((q) => q.x)) - 24;
    const half = side === "below" ? Math.ceil(keys.length / 2) : keys.length; // the first half left of the line
    const y0 = p.y + p.h + 20 + TALL / 2;
    keys.forEach((k, i) => {
      const w = widthOf(byKey.get(k)), h = heightOf(byKey.get(k)), row = i % half, y = y0 + row * step;
      const left = side === "left" || (side === "below" && i < half);
      const from = i >= half ? null : row ? y - step : side === "below" ? p.y + p.h : p.y + p.h / 2;
      pos.set(k, { x: left ? x - 16 - w : x + 16, y: y - h / 2, w, h, side: null,
        stack: { i, x, from, start: side === "below" || i ? null : side === "right" ? p.x + p.w : p.x, side } });
    });
  }
  const under = stacks.some((s) => s.side === "below"); // then nothing beside the focus is lower than it
  // The other nodes: in columns, next to the node they connect to (the focus first, then the nodes
  // opened). A neighbour of a node in a column goes one column further out, on the same side.
  const column = new Map(); // key -> {side: "left"|"right", level, anchor}
  const placed = (k) => pos.has(k) || column.has(k);
  const queue = [model.focus, ...tree.filter((k) => k !== model.focus)];
  for (let qi = 0; qi < queue.length; qi++) {
    const a = queue[qi];
    for (const e of model.edges) {
      if (e.from !== a && e.to !== a) continue;
      const k = e.from === a ? e.to : e.from;
      if (placed(k)) continue;
      const mine = column.get(a);
      // Around the focus: what it points to on the right. Around another node: on its own side of the focus.
      const side = mine ? mine.side : a === model.focus ? (beside || e.from !== a ? "left" : "right") : centre(a) < centre(model.focus) ? "left" : "right";
      column.set(k, { side, level: mine ? mine.level + 1 : 1, anchor: a });
      queue.push(k);
    }
  }
  for (const n of model.nodes) if (!placed(n.key)) column.set(n.key, { side: "right", level: 1, anchor: model.focus });
  let minX = Infinity, maxX = -Infinity;
  for (const p of pos.values()) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x + p.w); }
  for (const side of ["right", "left"]) {
    let edge = side === "right" ? maxX : minX;
    for (let level = 1; ; level++) {
      const keys = [...column].filter(([, c]) => c.side === side && c.level === level).map(([k]) => k);
      if (!keys.length) break;
      // Room for the labels of the edges into this column.
      const longest = Math.max(0, ...model.edges.filter((e) => keys.includes(e.from) || keys.includes(e.to)).map((e) => shortLabel(edgeText(e)).length));
      const gap = Math.max(70, Math.round(longest * LABEL_CHAR + 46));
      const wide = Math.max(...keys.map((k) => widthOf(byKey.get(k))));
      const anchorY = (k) => pos.get(column.get(k).anchor)?.y ?? 0;
      keys.sort((x, y) => anchorY(x) - anchorY(y) || byKey.get(x).name.localeCompare(byKey.get(y).name));
      // One per row, centred on what they connect to, without overlapping.
      const groups = new Map();
      for (const k of keys) (groups.get(column.get(k).anchor) || groups.set(column.get(k).anchor, []).get(column.get(k).anchor)).push(k);
      let next = -Infinity;
      for (const [anchor, ks] of groups) {
        const ay = pos.get(anchor)?.y ?? 0;
        let y = Math.max(next, ay - ((ks.length - 1) * (H + 12)) / (under && anchor === model.focus ? 1 : 2));
        for (const k of ks) {
          const w = widthOf(byKey.get(k)), h = heightOf(byKey.get(k));
          const x = side === "right" ? edge + gap : edge - gap - w;
          pos.set(k, { x, y, w, h, side });
          y += h + 12;
        }
        next = y;
      }
      edge = side === "right" ? edge + gap + wide : edge - gap - wide;
    }
  }
  const clear = !stacks.length || isClear(pos, stacks);
  let minY = Infinity, maxY = -Infinity;
  minX = Infinity; maxX = -Infinity;
  for (const p of pos.values()) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x + p.w); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y + p.h); }
  const margin = 12, top = 30; // room above the top layer for arcs and their labels
  for (const p of pos.values()) { p.x = Math.round(p.x - minX + margin); p.y = Math.round(p.y - minY + top); }
  for (const { stack: s } of pos.values()) {
    if (!s) continue;
    s.x = Math.round(s.x - minX + margin);
    if (s.start !== null) s.start = Math.round(s.start - minX + margin);
    if (s.from !== null) s.from = Math.round(s.from - minY + top);
  }
  return { pos, clear, width: Math.round(maxX - minX + 2 * margin), height: Math.round(maxY - minY + top + margin + 20) };
}

/** Whether the stacks are in nobody's way: no box over another, no line of theirs through a box, and no column of
 * other connections on the side of one (its lines would have to cross it). */
function isClear(pos, stacks) {
  const boxes = [...pos];
  if (boxes.some(([, p]) => p.side && stacks.some((s) => s.side === p.side))) return false;
  const hit = (x0, y0, x1, y1, not) => boxes.some(([k, q]) => !not.includes(k) && q.x < Math.max(x0, x1) && Math.min(x0, x1) < q.x + q.w && q.y < Math.max(y0, y1) && Math.min(y0, y1) < q.y + q.h);
  for (const { of, keys } of stacks) {
    for (const k of keys) {
      const p = pos.get(k), s = p.stack, y = p.y + p.h / 2;
      if (hit(p.x, p.y, p.x + p.w, p.y + p.h, [k])) return false;
      if (s.from !== null && hit(s.x - 1, s.from, s.x + 1, y, [of])) return false;
      if (s.start !== null && hit(s.start, s.from - 1, s.x, s.from + 1, [of])) return false;
    }
  }
  return true;
}

// -- drawing -----------------------------------------------------------------------------------------

const KIND_WORDS = { term: "term", class: "class", object: "relationship", datatype: "value", annotation: "annotation",
  individual: "individual", external: "external class", group: "" };

/**
 * The picture as SVG text. `href(key)`: the address of an entity's page (or null). The picture is for
 * the eye (aria-hidden, links out of the tab order); lensList says the same for screen readers and the
 * keyboard. `id` makes its ids unique on the page.
 */
export function lensSvg(model, layout, { href = () => null, id = "lens", title = "" } = {}) {
  const { pos, width, height } = layout;
  const out = [];
  out.push(`<svg class="lens" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true" data-focus="${esc(model.focus)}">`);
  if (title) out.push(`<title>${esc(title)}</title>`);
  out.push(`<defs><marker id="${id}-to" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 Z" class="lens-head"/></marker></defs>`);
  // Edges first, under the nodes.
  const labels = [];
  const pairs = new Map();
  let top = 0; // the highest point drawn: arcs can go above the top layer
  const taken = [...pos.values()].map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h })); // nodes, then labels placed
  // Edges to and from the columns: where each meets a node, spread along its side, in the order of the
  // other ends, so that arrows into one node don't overlap.
  const ports = new Map();
  const sideOf = (e) => { const a = pos.get(e.from), b = pos.get(e.to); return a && b && (a.side || b.side) ? (a.x < b.x ? [e.from, e.to] : [e.to, e.from]) : null; };
  for (const e of model.edges) {
    const lr = sideOf(e);
    if (!lr) continue;
    for (const [k, other, face] of [[lr[0], lr[1], "r"], [lr[1], lr[0], "l"]]) {
      const id = `${k}|${face}`;
      (ports.get(id) || ports.set(id, []).get(id)).push({ e, y: pos.get(other).y });
    }
  }
  const portY = (k, face, e) => {
    const list = ports.get(`${k}|${face}`) || [];
    const p = pos.get(k);
    if (list.length < 2) return p.y + p.h / 2;
    list.sort((a, b) => a.y - b.y);
    const i = list.findIndex((x) => x.e === e), span = p.h - 12;
    return p.y + 6 + (span * i) / (list.length - 1);
  };
  for (const e of model.edges) {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (!a || !b) continue;
    const pair = [e.from, e.to].sort().join("|");
    const nth = pairs.get(pair) || 0;
    pairs.set(pair, nth + 1);
    const ax = a.x + a.w / 2, bx = b.x + b.w / 2;
    let d, lx, ly, anchor = "middle";
    if (a.stack) {
      // In a stack: along its line from the one before, then across to the box.
      const { x, from, start } = a.stack, y = a.y + a.h / 2;
      d = `${from === null ? `M${x},${y}` : start === null ? `M${x},${from} V${y}` : `M${start},${from} H${x} V${y}`} H${a.x < x ? a.x + a.w : a.x}`;
      lx = x; ly = y;
    } else if (a.side || b.side) {
      // To or from a column: across, from the facing sides; the label next to the node in the column.
      const [l, r] = ax < bx ? [a, b] : [b, a];
      const [lk, rk] = ax < bx ? [e.from, e.to] : [e.to, e.from];
      const x1 = l.x + l.w, y1 = portY(lk, "r", e), x2 = r.x, y2 = portY(rk, "l", e), dx = (x2 - x1) / 2;
      const [s0, s1] = l === a ? [[x1, y1], [x2, y2]] : [[x2, y2], [x1, y1]];
      d = `M${s0[0]},${s0[1]} C${s0[0] + (l === a ? dx : -dx)},${s0[1]} ${s1[0] + (l === a ? -dx : dx)},${s1[1]} ${s1[0]},${s1[1]}`;
      if (r.side) { lx = x2 - 8; ly = y2 - 7; anchor = "end"; } else { lx = x1 + 8; ly = y1 - 7; anchor = "start"; }
      // A node in the way: over the top instead, from the top of one to the top of the other.
      const lo = Math.min(y1, y2) - 6, hi = Math.max(y1, y2) + 6;
      const inWay = [...pos.values()].filter((q) => q !== l && q !== r && q.x < x2 && q.x + q.w > x1 && q.y < hi && q.y + q.h > lo);
      if (inWay.length) {
        const peak = Math.min(l.y, r.y, ...inWay.map((q) => q.y)) - 26 - 12 * nth;
        const [p0, p1] = [[l.x + l.w / 2, l.y], [r.x + r.w / 2, r.y]];
        const [s0, s1] = l === a ? [p0, p1] : [p1, p0];
        d = `M${s0[0]},${s0[1]} C${s0[0]},${peak} ${s1[0]},${peak} ${s1[0]},${s1[1]}`;
        lx = (p0[0] + p1[0]) / 2; ly = peak + (Math.min(l.y, r.y) - peak) * 0.25 - 3; anchor = "middle";
        top = Math.min(top, peak - 4);
      }
    } else if (a.y !== b.y) {
      // Between layers: from the bottom of the upper one to the top of the lower one, a gentle S.
      const [hi, lo, hix, lox] = a.y < b.y ? [a, b, ax, bx] : [b, a, bx, ax];
      const y1 = hi.y + hi.h, y2 = lo.y, my = (y1 + y2) / 2, bend = nth * 14;
      const s0 = a.y < b.y ? [hix, y1, lox, y2] : [lox, y2, hix, y1];
      d = `M${s0[0]},${s0[1]} C${s0[0] + bend},${my} ${s0[2] + bend},${my} ${s0[2]},${s0[3]}`;
      // The label nearer the end it points to: edges from one node don't stack their labels in the middle.
      const t = 0.68, [fx, fy, tx, ty] = s0;
      lx = fx + (tx - fx) * t + bend; ly = fy + (ty - fy) * t;
    } else {
      // In one layer: an arc above them, higher for each further edge between the same two.
      const [l, r] = ax < bx ? [a, b] : [b, a];
      const x1 = l.x + l.w / 2, x2 = r.x + r.w / 2, lift = 22 + 12 * nth + Math.min(30, (x2 - x1) / 10);
      const [sx, ex] = l === a ? [x1, x2] : [x2, x1];
      d = `M${sx},${a.y} Q${(x1 + x2) / 2},${a.y - lift * 2} ${ex},${a.y}`;
      lx = (x1 + x2) / 2; ly = a.y - lift - 3;
      top = Math.min(top, a.y - lift - 16);
    }
    const up = HIERARCHY.has(e.rel);
    // The hierarchy has no arrowhead: broader is always above, so position says it (and the line stays quiet).
    const marker = up || e.rel === "related" || e.rel === "disjoint" ? "" : `url(#${id}-to)`;
    out.push(`<path d="${d}" class="lens-e lens-${e.rel}${e.group ? " lens-to-group" : ""}${e.diff ? ` lens-${e.diff}` : ""}${e.context ? " lens-context" : ""}"${marker ? ` marker-end="${marker}"` : ""}/>`);
    const text = shortLabel(edgeText(e));
    if (text) {
      // Labels never overlap one another or a node: moved up or down a little, or left out (the list
      // under the picture has every relation).
      const w = text.length * LABEL_CHAR, x0 = anchor === "end" ? lx - w : anchor === "start" ? lx : lx - w / 2;
      for (const dy of [0, -13, 13, -26, 26]) {
        const box = { x: x0 - 2, y: ly + dy - 10, w: w + 4, h: 13 };
        if (taken.some((b) => b.x < box.x + box.w && box.x < b.x + b.w && b.y < box.y + box.h && box.y < b.y + b.h)) continue;
        taken.push(box);
        labels.push(`<text x="${Math.round(lx)}" y="${Math.round(ly + dy)}" class="lens-el" text-anchor="${anchor}">${esc(text)}</text>`);
        break;
      }
    }
  }
  out.push(...labels);
  for (const n of model.nodes) {
    const p = pos.get(n.key);
    const link = n.kind === "group" || n.diff === "removed" ? null : href(n.key);
    const cls = `lens-n lens-${n.kind}${n.key === model.focus ? " lens-focus" : ""}${n.diff ? ` lens-d-${n.diff}` : ""}${n.context ? " lens-context" : ""}${n.status ? ` lens-s-${n.status}` : ""}`;
    const shape = n.kind === "class" || n.kind === "external" ? `<rect x="0" y="0" width="${p.w}" height="${p.h}" rx="${p.h / 2}"/>`
      : n.kind === "individual" ? `<rect x="0" y="0" width="${p.w}" height="${p.h}" rx="3" class="lens-ind"/>`
      : `<rect x="0" y="0" width="${p.w}" height="${p.h}" rx="7"/>`;
    const said = [n.status, n.below ? `${n.below} narrower` : ""].filter(Boolean).join(" · "), under = underName(n);
    const tip = `${n.name}${KIND_WORDS[n.kind] ? ` (${KIND_WORDS[n.kind]}${n.context && n.kind !== "group" ? ", beside it" : ""})` : ""}${said ? `, ${said}` : ""}${n.diff ? `: ${DIFF_WORDS[n.diff]}` : ""}`;
    const middle = p.w / 2, y = under ? p.h / 2 - 8 : p.h / 2;
    // A draft's circle and its name, together in the middle: the name starts after the circle, however wide it is drawn.
    const drawn = MARK + textWidth(shortName(n.name)) * (n.centre ? 1 : 0.93); // letterWidth is of bold ones
    const left = Math.round(Math.max(8, middle - drawn / 2));
    const text = (isDraft(n)
      ? `<circle class="lens-mark" cx="${left + 4}" cy="${y}" r="4"/><text x="${left + MARK}" y="${y}" dominant-baseline="central" class="lens-name">${esc(shortName(n.name))}</text>`
      : `<text x="${middle}" y="${y}" text-anchor="middle" dominant-baseline="central" class="lens-name">${esc(shortName(n.name))}</text>`)
      + (under ? `<text x="${middle}" y="${p.h / 2 + 10}" text-anchor="middle" dominant-baseline="central" class="lens-count">${esc(under)}</text>` : "");
    const body = `<g class="${cls}" transform="translate(${p.x},${p.y})" data-key="${esc(n.key)}"><title>${esc(tip)}</title>${shape}${text}</g>`;
    out.push(link ? `<a href="${esc(link)}" tabindex="-1">${body}</a>` : body);
  }
  out.push("</svg>");
  if (top < 0) { // make room above
    const h = Math.round(height - top);
    out[0] = out[0].replace(`viewBox="0 0 ${width} ${height}"`, `viewBox="0 ${Math.floor(top)} ${width} ${h}"`).replace(`height="${height}"`, `height="${h}"`);
  }
  return out.join("");
}

/**
 * The same as a list, for screen readers and keyboards: each relation of the focus (and of the nodes
 * opened) in words, every entity a link. [{text, keys}] as HTML.
 */
export function lensList(model, { href = () => null } = {}) {
  const byKey = new Map(model.nodes.map((n) => [n.key, n]));
  const link = (k) => {
    const n = byKey.get(k);
    const a = n.diff === "removed" ? null : href(k);
    return a && n.kind !== "group" ? `<a href="${esc(a)}">${esc(n.name)}</a>` : esc(n.name);
  };
  const items = [];
  // What changed, first (diff mode).
  for (const d of ["added", "changed", "removed"]) {
    const ns = model.nodes.filter((n) => n.diff === d);
    if (ns.length) items.push(`<strong>${{ added: "New", changed: "Changed", removed: "Removed" }[d]}:</strong> ${ns.map((n) => link(n.key)).join(", ")}`);
  }
  // Where it sits (context): the other narrower terms of each broader one, in one line each.
  const beside = new Map();
  for (const e of model.edges) if (e.context) (beside.get(e.to) || beside.set(e.to, []).get(e.to)).push(e.from);
  for (const e of model.edges) {
    if (e.context) continue;
    const how = e.labels.length ? e.labels.join(", ") : RELATIONS[e.rel]?.words || e.rel;
    const to = byKey.get(e.to);
    const text = to.kind === "group" ? `${link(e.from)} has ${esc(to.name)}`
      : byKey.get(e.from).kind === "group" ? `${link(e.to)} has ${esc(byKey.get(e.from).name)}`
      : `${link(e.from)} ${esc(how)} ${link(e.to)}`;
    items.push(text + (e.diff ? ` <em>(${e.diff === "added" ? "new" : "removed"})</em>` : ""));
  }
  for (const [b, ks] of beside) {
    const terms = ks.filter((k) => byKey.get(k).kind !== "group").map(link), more = ks.filter((k) => byKey.get(k).kind === "group").map((k) => byKey.get(k).group.keys.length);
    const all = [...terms, ...more.map((m) => `${m} more`)];
    items.push(`Beside it, also narrower than ${link(b)}: ${all.length > 1 ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}` : all[0]}`);
  }
  for (const st of ["draft", "deprecated", "withdrawn"]) {
    const ns = model.nodes.filter((n) => n.status === st);
    if (ns.length) items.push(`${st[0].toUpperCase()}${st.slice(1)}: ${ns.map((n) => link(n.key)).join(", ")}`);
  }
  for (const n of model.nodes) if (n.below && n.key !== model.focus) items.push(`${link(n.key)} has ${n.below} narrower ${n.below === 1 ? "term" : "terms"}`);
  return `<ul class="lens-list">${items.map((t) => `<li>${t}</li>`).join("")}</ul>`;
}

/**
 * The Connections figure of an entity page: the picture (for those who see it; links that the keyboard
 * skips) and the same in words, folded away (screen readers and keyboards use that; the page's own lists
 * say most of it too). "" when the entity has nothing to show.
 */
export function lensFigure(V, O, key, { href = () => null, id = "lens", lang, open, hidden, fold, before = null, changes = null, context = false, band = null, seen = null } = {}) {
  const model = lensModel(V, O, key, { lang, open, hidden, fold, before, changes, context, band });
  if (model && seen) for (const n of model.nodes) if (n.kind !== "group") seen.add(n.key); // what the page shows (the site's deps)
  if (!model || model.nodes.length < 2) return "";
  const layout = lensLayout(model);
  // Never smaller than FLOOR: then it scrolls sideways (site app.js starts it at the focus).
  const svg = lensSvg(model, layout, { href, id }).replace('<svg class="lens"', `<svg class="lens" style="min-width:${Math.floor(layout.width * FLOOR)}px"`);
  const more = model.more ? ` <span class="muted small">(${model.more} more not shown)</span>` : "";
  return `<figure class="graph-wrap lens-wrap"><div class="lens-scroll">${svg}</div><figcaption>${diffKey(model)}${draftKey(model)}<details class="lens-words"><summary>The picture in words</summary>${lensList(model, { href })}</details>${more}</figcaption></figure>`;
}

/** The key to diff mode's colours, when the picture shows a change: "" otherwise. */
export function diffKey(model) {
  const has = (d) => model.nodes.some((n) => n.diff === d) || model.edges.some((e) => e.diff === d);
  const parts = [has("added") && '<span class="lens-key lens-key-added">new</span>', has("changed") && '<span class="lens-key lens-key-changed">changed</span>',
    has("removed") && '<span class="lens-key lens-key-removed">removed</span>'].filter(Boolean);
  return parts.length ? `<p class="lens-diff-key small">What this change does: ${parts.join(" ")}</p>` : "";
}

const MARK_KEY = '<circle class="lens-mark" cx="6" cy="6" r="4"/>';
/** What the small dashed circle says, when the picture has one: "" otherwise. */
export function draftKey(model) {
  return model.nodes.some(isDraft) ? `<p class="lens-draft-key small"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">${MARK_KEY}</svg> draft</p>` : "";
}

// -- exports: a picture to keep or put elsewhere ---------------------------------------------------------

// The website's Lens styles (style.css), for an SVG file on its own: the same rules, with the light theme's
// tokens (tokens.css). tests/js/views.test.mjs checks that they stay the same as style.css's and tokens.css's.
const LENS_STYLE = `svg.lens { --ink: #1c1a18; --muted: #595855; --bg: #f8f7f3; --card: #fffdfa; --accent: #285cc2; --accent-soft: #dce9ff;
  --good: #09672e; --warn: #7e5403; --bad: #9e2d28; --good-soft: #dff6e2; --warn-soft: #fdecd5; --bad-soft: #ffe8e6; --individual: #7750b1;
  --font-sans: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; --text-graph: 12.5px; --text-graph-small: 12px; background: #fffdfa; }
svg.lens { display: block; max-width: 100%; height: auto; margin: 0 auto; font: var(--text-graph) var(--font-sans); }
.lens-n rect { fill: var(--card); stroke: var(--muted); stroke-width: 1.3; }
.lens-n text { fill: var(--ink); }
.lens-term rect { stroke: var(--accent); }
.lens-class rect { stroke: var(--good); }
.lens-object rect, .lens-datatype rect, .lens-annotation rect { stroke: var(--warn); stroke-dasharray: 5 3; }
.lens-individual rect { stroke: var(--individual); }
.lens-external rect { stroke: var(--muted); stroke-dasharray: 2 3; }
.lens-group rect { fill: var(--bg); stroke: var(--muted); stroke-dasharray: 4 3; }
.lens-group text { fill: var(--muted); font-style: italic; }
.lens-context rect { fill: var(--bg); stroke: var(--muted); stroke-width: 1; }
.lens-context text, .lens-count { fill: var(--muted); }
.lens-count { font-size: var(--text-graph-small); }
.lens-e.lens-context { opacity: .5; }
.lens-mark { fill: none; stroke: var(--muted); stroke-width: 1.4; stroke-dasharray: 2.2 1.6; }
.lens-s-deprecated .lens-name, .lens-s-withdrawn .lens-name { text-decoration: line-through; }
.lens-focus rect { fill: var(--accent-soft); stroke-width: 2.5; }
.lens-focus text { font-weight: 650; }
.lens-e { fill: none; stroke: var(--muted); stroke-width: 1.25; opacity: .8; }
.lens-related, .lens-to-group { stroke-dasharray: 5 4; }
.lens-rule { stroke: var(--good); stroke-dasharray: 2 3; }
.lens-property, .lens-value { stroke: var(--warn); }
.lens-disjoint { stroke: var(--bad); stroke-dasharray: 1 4; stroke-linecap: round; stroke-width: 2; }
.lens-head { fill: var(--muted); }
.lens-el { fill: var(--muted); font-size: var(--text-graph-small); paint-order: stroke; stroke: var(--card); stroke-width: 4px; stroke-linejoin: round; }
.lens-e.lens-added { stroke: var(--good); stroke-width: 2.5; opacity: 1; stroke-dasharray: none; }
.lens-e.lens-removed { stroke: var(--bad); stroke-width: 2; opacity: 1; stroke-dasharray: 6 4; }
.lens-d-added rect { fill: var(--good-soft); stroke: var(--good); stroke-width: 2.5; stroke-dasharray: none; }
.lens-d-changed rect { fill: var(--warn-soft); stroke: var(--warn); stroke-width: 2.5; stroke-dasharray: none; }
.lens-d-removed rect { fill: var(--bad-soft); stroke: var(--bad); stroke-width: 2; stroke-dasharray: 6 4; }
.lens-d-removed text { text-decoration: line-through; }`;
export { LENS_STYLE };

/** The picture as an SVG file of its own: with its styles and a title, readable (not aria-hidden), and
 * with links when `href` gives absolute addresses. */
export function lensSvgFile(model, layout, { href = () => null, title = "" } = {}) {
  let svg = lensSvg(model, layout, { href, id: "lens", title });
  svg = svg.replace(' aria-hidden="true"', ` role="img"${title ? ` aria-label="${esc(title)}"` : ""}`).replace(/ tabindex="-1"/g, "");
  if (model.nodes.some(isDraft)) { // on its own it needs the key too
    const [, x, y, w, h] = svg.match(/viewBox="(\S+) (\S+) (\S+) (\S+)"/).map(Number);
    svg = svg.replace(/viewBox="[^"]*"/, `viewBox="${x} ${y} ${w} ${h + 16}"`).replace(` height="${h}"`, ` height="${h + 16}"`)
      .replace(/<\/svg>$/, `<g transform="translate(12,${y + h - 4})">${MARK_KEY}<text class="lens-count" x="16" y="6" dominant-baseline="central">draft</text></g></svg>`);
  }
  const defs = svg.indexOf("<defs>");
  return `<?xml version="1.0" encoding="UTF-8"?>\n${svg.slice(0, defs)}<style>\n${LENS_STYLE}\n</style>${svg.slice(defs)}\n`;
}

/** The picture as a Mermaid flowchart, for Markdown, pull requests and wikis (GitHub draws it): broader
 * ones above, the other connections with their words. */
export function lensMermaid(model) {
  const ids = new Map(model.nodes.map((n, i) => [n.key, `n${i}`]));
  const q = (s) => `"${String(s).replace(/"/g, "#quot;").replace(/[\r\n]+/g, " ")}"`;
  const lines = ["flowchart BT"];
  for (const n of model.nodes) lines.push(`  ${ids.get(n.key)}[${q(n.name)}]${n.key === model.focus ? ":::focus" : n.kind === "group" ? ":::group" : n.diff ? `:::${n.diff}` : ""}`);
  for (const e of model.edges) {
    const a = ids.get(e.from), b = ids.get(e.to);
    if (!a || !b) continue;
    const words = e.labels.length ? e.labels.join(", ") : e.group ? "" : RELATIONS[e.rel]?.words || "";
    const up = HIERARCHY.has(e.rel);
    const dotted = !up && (e.rel === "related" || e.rel === "disjoint" || e.group || e.diff === "removed");
    const both = e.rel === "related" || e.rel === "disjoint"; // no direction
    const arrow = dotted ? (both ? "-.-" : "-.->") : both ? "---" : "-->";
    lines.push(`  ${a} ${arrow}${words ? `|${q(words)}|` : ""} ${b}`);
  }
  lines.push("  classDef focus fill:#e8eefb,stroke:#2457c5,stroke-width:2px", "  classDef group fill:#f7f8fa,stroke:#5b6576,stroke-dasharray:4 3",
    "  classDef added fill:#e3f4ea,stroke:#1f7a4d", "  classDef changed fill:#fff3d6,stroke:#9a6200", "  classDef removed fill:#fde7e5,stroke:#b42318,stroke-dasharray:6 4");
  return lines.join("\n") + "\n";
}
