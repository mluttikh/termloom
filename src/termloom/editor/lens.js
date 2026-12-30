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
// The figure on the website, also in one column for a phone: lenspage.js, which the editor doesn't load.
import { classesOfValue, valueIndex } from "./values.js";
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
    for (const c of classesOfValue(g, key)) add(key, c, "type");
    return out;
  }
  const item = O.items.get(key);
  if (kind === "class") {
    for (const p of item.parents) add(key, p, "subclass");
    for (const c of O.subclassesOf(key)) add(c, key, "subclass");
    for (const t of g.objects(s, CONCEPT_LINK)) if (named(t)) add(key, t.v, "term");
    for (const x of [...g.objects(s, OWL("disjointWith")), ...g.subjects(OWL("disjointWith"), s)]) if (named(x)) add(key, x.v, "disjoint");
    for (const i of g.subjects(RDF_TYPE, s)) if (named(i) && O.items.get(i.v)?.kind === "individual") add(i.v, key, "type");
    for (const v of valueIndex(g).of.get(key) || []) add(v, key, "type");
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
  // A value is under its term, and a member of the class of that term: twice the same, which pulls a picture apart. The class's
  // picture has it at the class; every other one at the term.
  // An old identifier that points to such a value is left out as well: its own page has it.
  const twice = ({ from, to, rel }) => {
    if (rel === "type" && from !== focus && O.g.objects(node(from), NS.dcterms + "isReplacedBy").some((o) => (valueIndex(O.g).of.get(to) || []).includes(o.v))) return true;
    if (rel === "type") return to !== focus && (valueIndex(O.g).tops.get(to) || []).some((top) => from !== top && V.terms.has(from) && O.g.has(node(to), CONCEPT_LINK, node(top)));
    return rel === "broader" && (valueIndex(O.g).tops.get(focus) || []).includes(to) && O.g.has(node(focus), CONCEPT_LINK, node(to));
  };
  const edgesAt = (k) => cache.get(k) || cache.set(k, compute(k).filter((e) => !off.has(e.rel) && !twice(e))).get(k);
  const name = (k) => (kindOf(V, O, k) ? nameOf(V, O, k, lang) || O.name(k) : before ? nameOf(before.V, before.O, k, lang) || before.O.name(k) : O.name(k));
  const include = (k) => {
    if (nodes.has(k)) return true;
    if (nodes.size >= max) { more++; return false; }
    const n = { key: k, kind: kind(k), name: name(k) };
    const st = statusOf(V, O, k);
    if (st && st !== "approved") n.status = st; // said in the box: a word and its border, never colour alone
    const d = changes && changes.get(k);
    if (d) n.diff = d;
    if (opened.has(k)) n.open = true; // its own broader and narrower ones belong in the middle too (layOut)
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
 * where the picture doesn't fit then, the page shows it in one column instead (lensColumn). */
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
const LINE = 13.5; // from one line of a name to the next
/** A name goes on more lines when it is wider than this; in a picture that is too wide then, sooner (lensLayout). */
const NAME = 130, NAME_TIGHT = 110;

/** A name on one, two or three lines, broken between words where the longest line is shortest. */
function nameLines(name, room) {
  const words = name.split(" ");
  if (textWidth(name) <= Math.min(room, MAX_TEXT) || words.length < 2) return [shortName(name)];
  const widest = (ls) => Math.max(...ls.map(textWidth)), part = (i, j) => words.slice(i, j).join(" ");
  let best = [name];
  const better = (ls, by = 1) => { if (widest(ls) < widest(best) * by) best = ls; };
  for (let i = 1; i < words.length; i++) better([part(0, i), part(i)]);
  if (widest(best) > room * 1.25) { // a third line only when it helps
    for (let i = 1; i < words.length - 1; i++) for (let j = i + 1; j < words.length; j++) better([part(0, i), part(i, j), part(j)], 0.85);
  }
  return best.map(shortName);
}
/** A node's box: {w, h, lines}. The centre's name is bold, which some fonts (DejaVu, on Linux) draw wider still. */
function boxOf(n, room) {
  const lines = nameLines(n.name, room), under = underName(n);
  const name = Math.max(...lines.map(textWidth)) * (n.centre ? 1.1 : 1) + (isDraft(n) ? MARK : 0);
  return { w: Math.max(64, Math.round(Math.max(name, textWidth(under)) + PAD)), h: Math.round(H + (lines.length - 1) * LINE + (under ? 12 : 0)), lines };
}

// The words along a line: on lines of about LABEL characters, one relation under the other, with a rule's own
// words ("exactly 1") on a line of their own when both don't fit on one.
const LABEL_CHAR = 6.1, LABEL = 18, LABEL_LINE = 13, MAX_LINES = 4;
const relationWords = (e) => (e.labels.length ? e.labels : e.rel === "disjoint" ? ["never also"] : e.rel === "term" ? ["models"] : []);
function wrap(text, room) {
  const out = [];
  for (const w of text.split(" ")) {
    if (out.length && (out.at(-1) + " " + w).length <= room) out[out.length - 1] += ` ${w}`;
    else out.push(w.length > room * 1.6 ? `${w.slice(0, Math.floor(room * 1.6) - 1)}…` : w);
  }
  return out;
}
function labelLines(e, room = LABEL) {
  const lines = relationWords(e).flatMap((t) => {
    const at = t.lastIndexOf(": ");
    return (at > 0 && t.length > room ? [t.slice(0, at), t.slice(at + 2)] : [t]).flatMap((x) => wrap(x, room));
  });
  return lines.length > MAX_LINES ? [...lines.slice(0, MAX_LINES - 1), `${lines[MAX_LINES - 1].slice(0, room - 1)}…`] : lines;
}
const labelWidth = (lines) => Math.max(0, ...lines.map((t) => t.length)) * LABEL_CHAR;
/** Of `count` lines at one side of a box, how many lines of the `i`th's words go above it: half of them when it is
 * the only one, else the first's all above and the last's all below, so that they keep clear of each other. */
const above = (i, count, lines) => (count === 1 ? Math.ceil(lines / 2) : i === 0 ? lines : i === count - 1 ? 0 : Math.ceil(lines / 2));
/** Where the lines meet a side box, from its top, and the room their words take above and below it. */
function portsOf(edges, h) {
  if (!edges.length) return { h, at: [], up: [], over: 0, under: 0 }; // all its lines go further out
  const n = edges.length, words = edges.map((e) => (HIERARCHY.has(e.rel) ? 0 : labelLines(e).length)), up = words.map((w, i) => above(i, n, w));
  const need = words.slice(1).map((w, i) => (words[i] - up[i] + up[i + 1]) * LABEL_LINE + (words[i] - up[i] && up[i + 1] ? 8 : 0));
  const total = need.reduce((t, x) => t + x, 0), tall = Math.max(h, total + 12), spare = n > 1 ? (tall - 12 - total) / (n - 1) : 0;
  const at = [n > 1 ? 6 : tall / 2];
  for (const x of need) at.push(at.at(-1) + x + spare);
  const over = Math.max(0, ...at.map((y, i) => up[i] * LABEL_LINE + 5 - y)), under = Math.max(0, ...at.map((y, i) => y + (words[i] - up[i]) * LABEL_LINE + 4 - tall));
  return { h: tall, at, up, over, under };
}

const ROOM = 650; // as wide as a picture gets before its long rows are stacked: what a page has room for at 11px
const STACK = 3; // boxes in a row, at least, to stack them

/** Where each node goes: as arrange says, and with the names on narrower lines when that is wider than ROOM. */
export function lensLayout(model) {
  const usual = arrange(model, NAME);
  if (usual.width <= ROOM) return usual;
  const tight = arrange(model, NAME_TIGHT);
  return tight.width < usual.width ? tight : usual;
}

/**
 * Where each node goes (layOut), with long rows stacked when the picture is wider than ROOM: a broader one's
 * narrower ones along one line, as in an organisation chart, which turns width into height. The focus's go under
 * it, in two columns; another's (a small term's siblings) in one column on the right, or else the left. The widest
 * row first, only until the picture fits, and never where a line would run through a box.
 */
function arrange(model, room) {
  let best = layOut(model, room);
  if (best.width <= ROOM) return best;
  const stacks = [];
  for (const row of stackable(model, room)) {
    for (const side of row.of === model.focus ? ["below", "right", "left"] : ["right", "left"]) {
      if (stacks.some((s) => s.side === side)) continue;
      const tried = layOut(model, room, [...stacks, { ...row, side }]);
      if (!tried.clear || tried.width >= best.width) continue;
      best = tried;
      stacks.push({ ...row, side });
      break;
    }
    if (best.width <= ROOM) break;
  }
  return best;
}

/** The rows in the middle that can be stacked, the widest first: [{of, keys}], the narrower ones of `of` that connect to nothing
 * else in the picture; a "5 more" box last. */
function stackable(model, room) {
  const byKey = new Map(model.nodes.map((n) => [n.key, n])), edges = new Map(), rows = new Map(), inTree = ownTree(model);
  for (const e of model.edges) for (const k of [e.from, e.to]) edges.set(k, (edges.get(k) || 0) + 1);
  for (const e of model.edges) {
    if (HIERARCHY.has(e.rel) && e.from !== model.focus && edges.get(e.from) === 1 && inTree.has(e.from) && inTree.has(e.to)) (rows.get(e.to) || rows.set(e.to, []).get(e.to)).push(e.from);
  }
  const wide = (r) => r.keys.reduce((t, k) => t + boxOf(byKey.get(k), room).w + GAP, 0);
  return [...rows].map(([of, keys]) => ({ of, keys: keys.sort((a, b) => inOrder(byKey.get(a), byKey.get(b))) }))
    .filter((r) => r.keys.length >= STACK).sort((a, b) => wide(b) - wide(a));
}
/** By name, a group ("5 more narrower terms") after the ones it adds to. */
const inOrder = (a, b) => (a.kind === "group") - (b.kind === "group") || a.name.localeCompare(b.name);

/**
 * Where each node goes: {pos: Map key -> {x, y, w, h, lines, side, stack?, ports?}, detours, width, height, clear}. In the
 * middle, the focus's own hierarchy (ownTree) in layers (broader ones above, longest path; the order in each layer
 * by the barycentre of the neighbours, a few sweeps; then each node pulled towards its neighbours without
 * overlapping). The other neighbours in columns beside it, one per row, next to what they connect to: those it
 * points to on the right, those pointing at it on the left, so it reads from left to right. A column stands as near
 * as the boxes at its own height allow. Deterministic: the same model always gives the same picture. `room`: how
 * wide a line of a name gets. `stacks`: [{of, keys, side}], the rows that are stacked instead (arrange); `clear`:
 * no stack is in the way of anything.
 */
function layOut(model, room, stacks = []) {
  const stacked = new Set(stacks.flatMap((s) => s.keys));
  const byKey = new Map(model.nodes.map((n) => [n.key, n])), box = new Map(model.nodes.map((n) => [n.key, boxOf(n, room)]));
  const inTree = ownTree(model);
  const up = model.edges.filter((e) => HIERARCHY.has(e.rel)), treeUp = up.filter((e) => inTree.has(e.from) && inTree.has(e.to));
  // A small term's siblings (context) go on its right, and its other connections all on its left, so that
  // no line has to cross them.
  const beside = model.nodes.some((n) => n.context);
  const tree = model.nodes.map((n) => n.key).filter((k) => inTree.has(k));
  const nbrs = new Map(model.nodes.map((n) => [n.key, []]));
  for (const e of model.edges) { nbrs.get(e.from).push(e.to); nbrs.get(e.to).push(e.from); }
  // Layers: the longest path from the top, along hierarchy edges (from the narrower to the broader one).
  const rank = new Map(tree.map((k) => [k, 0]));
  for (let i = 0; i < tree.length; i++) {
    let changed = false;
    for (const e of treeUp) if (rank.get(e.from) < rank.get(e.to) + 1) { rank.set(e.from, rank.get(e.to) + 1); changed = true; }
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
  const tall = layers.map((l) => Math.max(H, ...l.map((k) => box.get(k).h)));
  let mid = 0; // the middle of the layer
  layers.forEach((l, li) => {
    if (li) mid += Math.max(ROW, tall[li - 1] / 2 + tall[li] / 2 + 46);
    let x = 0;
    for (const k of l) { const b = box.get(k); pos.set(k, { ...b, x, y: mid - b.h / 2, side: null }); x += b.w + GAP; }
    for (const k of l) pos.get(k).x -= x / 2;
  });
  const centre = (k) => pos.get(k).x + pos.get(k).w / 2, middle = (k) => pos.get(k).y + pos.get(k).h / 2;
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
    const p = pos.get(of), boxes = [...pos.values()];
    const x = side === "below" ? p.x + p.w / 2 : side === "right" ? Math.max(...boxes.map((q) => q.x + q.w)) + 24 : Math.min(...boxes.map((q) => q.x)) - 24;
    const half = side === "below" ? Math.ceil(keys.length / 2) : keys.length; // the first half left of the line
    let y = p.y + p.h + 20, before = null;
    for (let row = 0; row < half; row++) {
      const pair = [row, row + half].filter((i) => i < keys.length), high = Math.max(...pair.map((i) => box.get(keys[i]).h));
      const at = y + high / 2;
      for (const i of pair) {
        const b = box.get(keys[i]), left = side === "left" || (side === "below" && i < half);
        const from = i >= half ? null : before ?? (side === "below" ? p.y + p.h : middle(of));
        pos.set(keys[i], { ...b, x: left ? x - 16 - b.w : x + 16, y: at - b.h / 2, side: null,
          stack: { i, x, from, start: side === "below" || i ? null : side === "right" ? p.x + p.w : p.x, side } });
      }
      before = at;
      y += high + 14;
    }
  }
  // The words of a line between two layers stand beside it, and take room there too.
  const saidBetween = model.edges.filter((e) => !HIERARCHY.has(e.rel) && relationWords(e).length && pos.has(e.from) && pos.has(e.to) && rank.get(e.from) !== rank.get(e.to)).map((e) => {
    const [hi, lo] = [pos.get(e.from), pos.get(e.to)].sort((a, b) => a.y - b.y), [x0, x1] = [hi, lo].map((p) => p.x + p.w / 2).sort((a, b) => a - b);
    return { x: x0, y: hi.y + hi.h, w: x1 - x0 + 22 + labelWidth(labelLines(e)), h: lo.y - hi.y - hi.h };
  });
  const under = stacks.some((s) => s.side === "below"); // then nothing beside the focus is lower than it
  // The other nodes: in columns, next to the node they connect to (the focus first, then the nodes
  // opened). A neighbour of a node in a column goes one column further out, on the same side; its own
  // broader or narrower one in the same column.
  const column = new Map(); // key -> {side: "left"|"right", level, anchor}
  const placed = (k) => pos.has(k) || column.has(k);
  const queue = [model.focus, ...tree.filter((k) => k !== model.focus)];
  for (let qi = 0; qi < queue.length; qi++) {
    const a = queue[qi];
    for (const e of model.edges) {
      if (e.from !== a && e.to !== a) continue;
      const k = e.from === a ? e.to : e.from;
      if (placed(k)) continue;
      const mine = column.get(a), same = mine && HIERARCHY.has(e.rel);
      // Around the focus: what it points to on the right. Around another node: on its own side of the focus.
      const side = mine ? mine.side : a === model.focus ? (beside || e.from !== a ? "left" : "right") : centre(a) < centre(model.focus) ? "left" : "right";
      column.set(k, { side, level: mine ? mine.level + (same ? 0 : 1) : 1, anchor: same ? mine.anchor : a });
      queue.push(k);
    }
  }
  for (const n of model.nodes) if (!placed(n.key)) column.set(n.key, { side: "right", level: 1, anchor: model.focus });
  // Of two neighbours one of which is a kind of the other, both on the broader one's side.
  for (const e of up) { const c = column.get(e.from), d = column.get(e.to); if (c && d && c.side !== d.side && c.level === d.level) c.side = d.side; }
  // What stands further out goes along with the one it connects to (a Map keeps the order in which they were found).
  for (const c of column.values()) if (column.has(c.anchor)) c.side = column.get(c.anchor).side;
  const levels = Math.max(0, ...[...column.values()].map((c) => c.level));
  for (const side of ["right", "left"]) {
    const out = side === "right" ? 1 : -1;
    for (let level = 1; level <= levels; level++) {
      const keys = [...column].filter(([, c]) => c.side === side && c.level === level).map(([k]) => k);
      if (!keys.length) continue;
      const anchor = (k) => column.get(k).anchor, anchorAt = (k) => (pos.has(anchor(k)) ? middle(anchor(k)) : 0);
      // One that is also a kind of a box higher up in the middle comes first, of one lower down last.
      const pulled = (k) => up.reduce((t, e) => { const o = e.from === k ? e.to : e.to === k ? e.from : null; return o && inTree.has(o) ? t + Math.sign(middle(o) - anchorAt(k)) : t; }, 0);
      keys.sort((x, y) => anchorAt(x) - anchorAt(y) || pulled(x) - pulled(y) || byKey.get(x).name.localeCompare(byKey.get(y).name));
      for (const k of [...keys]) { // a narrower one right under its broader one
        const e = up.find((x) => x.from === k && keys.includes(x.to));
        if (!e) continue;
        keys.splice(keys.indexOf(k), 1);
        let i = keys.indexOf(e.to) + 1;
        while (i < keys.length && up.some((x) => x.from === keys[i] && x.to === e.to)) i++;
        keys.splice(i, 0, k);
      }
      const inColumn = new Set(keys);
      // The lines into each box, with room for their words above and below them.
      const lines = new Map(keys.map((k) => [k, model.edges.filter((e) => (e.from === k) !== (e.to === k) && !(inColumn.has(e.from) && inColumn.has(e.to)) && !isFurther(column, e, k))]));
      const ports = new Map(keys.map((k) => [k, portsOf(lines.get(k), box.get(k).h)]));
      const words = Math.max(0, ...[...lines.values()].flat().map((e) => labelWidth(labelLines(e))));
      const flat = words ? words + 14 : 0, gap = Math.round(Math.max(56, flat + TURN));
      // One per row, centred on what they connect to, without overlapping.
      const groups = new Map();
      for (const k of keys) (groups.get(anchor(k)) || groups.set(anchor(k), []).get(anchor(k))).push(k);
      const size = (k) => { const p = ports.get(k); return p.over + p.h + p.under; };
      let next = -Infinity;
      for (const [a, ks] of groups) {
        const total = ks.reduce((t, k) => t + size(k) + ROWS, -ROWS), at = pos.has(a) ? middle(a) : 0;
        let y = Math.max(next, under && a === model.focus ? at + ports.get(ks.at(-1)).h / 2 + ports.get(ks.at(-1)).under - total : at - total / 2);
        for (const k of ks) {
          const p = ports.get(k);
          pos.set(k, { ...box.get(k), h: p.h, x: 0, y: y + p.over, side, flat, ports: new Map(lines.get(k).map((e, i) => [e, { y: p.at[i], up: p.up[i] }])) });
          y += size(k) + ROWS;
        }
        next = y;
      }
      // As near as the boxes at its height allow, those its lines pass included. Higher or lower when that brings it
      // nearer: a column that just touches the row under the focus would stand beside the whole of that row.
      const mine = keys.map((k) => pos.get(k)), lows = keys.map((k, i) => mine[i].y - ports.get(k).over), highs = keys.map((k, i) => mine[i].y + mine[i].h + ports.get(k).under);
      const ends = [...lines.values()].flat().flatMap((e) => [e.from, e.to]).filter((k) => pos.has(k) && !inColumn.has(k)).map(middle);
      const anchors = keys.map(anchorAt), others = [...pos].filter(([k]) => !inColumn.has(k)).map(([, q]) => q);
      const [first, last] = [Math.min(...lows) - 6, Math.max(...highs) + 6];
      const beyond = (shift) => {
        const from = Math.min(first + shift, ...anchors), to = Math.max(last + shift, ...anchors);
        const words = saidBetween.filter((q) => q.y < Math.max(to, ...ends) && q.y + q.h > Math.min(from, ...ends)); // its lines pass them
        const near = [...others.filter((q) => q.y < to && q.y + q.h > from), ...words].map((q) => (side === "right" ? q.x + q.w : -q.x));
        return near.length ? Math.max(...near) : 0;
      };
      const lowest = Math.max(...anchors), highest = Math.min(...anchors);
      const shifts = [0, ...others.filter((q) => q.y > lowest && q.y < last).map((q) => q.y - last), ...others.filter((q) => q.y + q.h < highest && q.y + q.h > first).map((q) => q.y + q.h - first)];
      const best = shifts.reduce((a, b) => (beyond(b) + Math.abs(b) / 2 < beyond(a) + Math.abs(a) / 2 ? b : a));
      const x = out * (beyond(best) + gap);
      for (const q of mine) { q.x = side === "right" ? x : x - q.w; q.y += best; }
    }
  }
  // A line between two layers with a box of the layers between them in its way goes around that, on the free side.
  const detours = new Map();
  for (const e of model.edges) {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (a.side || b.side || a.stack || b.stack || a.y === b.y) continue;
    const [hi, lo] = a.y < b.y ? [a, b] : [b, a], [x0, x1] = [hi, lo].map((p) => p.x + p.w / 2).sort((p, q) => p - q);
    const rows = [...pos.values()].filter((q) => !q.side && !q.stack && q.y > hi.y + hi.h && q.y + q.h < lo.y);
    if (!rows.some((q) => q.x < x1 + 4 && q.x + q.w > x0 - 4)) continue;
    const left = ![...pos.values()].some((q) => q.side === "left"), ends = [...rows, hi, lo], away = 18 + 10 * detours.size;
    detours.set(e, { left, x: left ? Math.min(...ends.map((q) => q.x)) - away : Math.max(...ends.map((q) => q.x + q.w)) + away });
  }
  const clear = !stacks.length || isClear(pos, stacks);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of pos.values()) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x + p.w); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y + p.h); }
  for (const q of saidBetween) maxX = Math.max(maxX, q.x + q.w);
  for (const [e, { left, x }] of detours) { const w = labelWidth(labelLines(e)) + 8; if (left) minX = Math.min(minX, x - w); else maxX = Math.max(maxX, x + w); }
  const margin = 12, top = 30; // room above the top layer for arcs and their labels
  for (const p of pos.values()) { p.x = Math.round(p.x - minX + margin); p.y = Math.round(p.y - minY + top); }
  for (const { stack: s } of pos.values()) {
    if (!s) continue;
    s.x = Math.round(s.x - minX + margin);
    if (s.start !== null) s.start = Math.round(s.start - minX + margin);
    if (s.from !== null) s.from = Math.round(s.from - minY + top);
  }
  for (const d of detours.values()) d.x = Math.round(d.x - minX + margin);
  return { pos, detours, clear, width: Math.round(maxX - minX + 2 * margin), height: Math.round(maxY - minY + top + margin + 20) };
}
const TURN = 40; // the room beside a column's words in which its lines go up or down
const ROWS = 12; // between two boxes of a column
/** Whether edge `e` of `k` goes to a box in a column further out: that one has its words. */
const isFurther = (column, e, k) => (column.get(e.from === k ? e.to : e.from)?.level ?? 0) > column.get(k).level;

/** What belongs in the middle: the focus, its broader ones up to the top, its narrower ones and those beside it, and
 * the same around the ones there that are opened. The hierarchy of another neighbour stays beside it, with it. */
function ownTree(model) {
  const up = model.edges.filter((e) => HIERARCHY.has(e.rel)), nodes = new Map(model.nodes.map((n) => [n.key, n]));
  const tree = new Set([model.focus]);
  for (const k of tree) { // a Set grows while it is walked
    const whole = k === model.focus || nodes.get(k).open;
    for (const e of up) {
      if (e.from === k) tree.add(e.to);
      if (e.to === k && (whole || nodes.get(e.from).context)) tree.add(e.from);
    }
  }
  return tree;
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
  const { pos, width, height, detours = new Map() } = layout;
  const out = [];
  out.push(`<svg class="lens" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true" data-focus="${esc(model.focus)}">`);
  if (title) out.push(`<title>${esc(title)}</title>`);
  out.push(arrow(id));
  // Edges first, under the nodes.
  const labels = [];
  const pairs = new Map();
  let top = 0; // the highest point drawn: arcs can go above the top layer
  const taken = [...pos.values()].map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h })); // nodes, then labels placed
  // Edges to and from the columns: where each meets a node. At the box in the column its layout says (its words are
  // there); at the other end spread along the side, in the order of the other ends, so that arrows into one node
  // don't overlap.
  const ports = new Map();
  const across = (a, b) => (a.side || b.side) && !(a.side === b.side && a.x < b.x + b.w && b.x < a.x + a.w);
  const atY = (k, e) => { const p = pos.get(k), at = p.ports?.get(e); return at ? p.y + at.y : null; };
  for (const e of model.edges) {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (!a || !b || !across(a, b)) continue;
    const [l, r] = a.x < b.x ? [e.from, e.to] : [e.to, e.from];
    for (const [k, other, face] of [[l, r, "r"], [r, l, "l"]]) {
      const id = `${k}|${face}`;
      (ports.get(id) || ports.set(id, []).get(id)).push({ e, y: atY(other, e) ?? pos.get(other).y });
    }
  }
  const portY = (k, face, e) => {
    const own = atY(k, e);
    if (own !== null) return own;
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
    const words = labelLines(e);
    let d, lx, ly, anchor = "middle", up = words.length; // up: how many lines of its words go above ly
    if (a.stack) {
      // In a stack: along its line from the one before, then across to the box.
      const { x, from, start } = a.stack, y = a.y + a.h / 2;
      d = `${from === null ? `M${x},${y}` : start === null ? `M${x},${from} V${y}` : `M${start},${from} H${x} V${y}`} H${a.x < x ? a.x + a.w : a.x}`;
      lx = x; ly = y;
    } else if ((a.side || b.side) && !across(a, b)) {
      // Two in one column: straight up to the box right above it, or else around the boxes between them.
      const [hi, lo] = a.y < b.y ? [a, b] : [b, a], x = Math.round((Math.max(a.x, b.x) + Math.min(a.x + a.w, b.x + b.w)) / 2);
      const between = [...pos.values()].some((q) => q !== a && q !== b && q.side === a.side && q.y > hi.y && q.y < lo.y && q.x < x && q.x + q.w > x);
      if (HIERARCHY.has(e.rel) && !between) d = `M${x},${lo.y} V${hi.y + hi.h}`;
      else {
        const right = a.side === "right", edge = (p) => (right ? p.x + p.w : p.x), past = [...pos.values()].filter((q) => q.side === a.side && q.y >= hi.y && q.y <= lo.y && !across(q, a)).map(edge);
        const out = right ? Math.max(...past) + 8 : Math.min(...past) - 8;
        d = `M${edge(a)},${a.y + a.h / 2} H${out} V${b.y + b.h / 2} H${edge(b)}`;
      }
      lx = x; ly = (hi.y + hi.h + lo.y) / 2;
    } else if (a.side || b.side) {
      // To or from a column: a turn, then straight along its words to the box in the column (the outer one of two).
      const [l, r] = ax < bx ? [a, b] : [b, a];
      const [lk, rk] = ax < bx ? [e.from, e.to] : [e.to, e.from];
      const x1 = l.x + l.w, y1 = portY(lk, "r", e), x2 = r.x, y2 = portY(rk, "l", e);
      const atRight = r.ports?.has(e) ?? false, own = (atRight ? r : l).ports?.get(e);
      // From x1 straight to t0, a turn, and from t1 straight to x2: the turn is where the words begin.
      const end = atRight ? Math.max(x2 - r.flat, x1 + TURN / 2) : Math.min(x1 + (l.flat || 0), x2 - TURN / 2);
      const [t0, t1] = (atRight ? [Math.max(x1, end - TURN), end] : [end, Math.min(x2, end + TURN)]).map(Math.round), m = (t0 + t1) / 2;
      d = l === a
        ? `M${x1},${y1}${t0 !== x1 ? ` H${t0}` : ""} C${m},${y1} ${m},${y2} ${t1},${y2}${t1 !== x2 ? ` H${x2}` : ""}`
        : `M${x2},${y2}${t1 !== x2 ? ` H${t1}` : ""} C${m},${y2} ${m},${y1} ${t0},${y1}${t0 !== x1 ? ` H${x1}` : ""}`;
      if (atRight) { lx = x2 - 9; ly = y2; anchor = "end"; } else { lx = x1 + 9; ly = y1; anchor = "start"; }
      up = own ? own.up : words.length;
      // A node in the way: over the top instead, from the top of one to the top of the other.
      const parts = [[x1, y1, t0, y1], [t0, Math.min(y1, y2), t1, Math.max(y1, y2)], [t1, y2, x2, y2]];
      const inWay = [...pos.values()].filter((q) => q !== l && q !== r && parts.some(([xa, ya, xb, yb]) => q.x < xb - 2 && q.x + q.w > xa + 2 && q.y < yb && q.y + q.h > ya)); // 2: rounding
      if (inWay.length) {
        const peak = Math.min(l.y, r.y, ...inWay.map((q) => q.y)) - 26 - 12 * nth;
        const [p0, p1] = [[l.x + l.w / 2, l.y], [r.x + r.w / 2, r.y]];
        const [s0, s1] = l === a ? [p0, p1] : [p1, p0];
        d = `M${s0[0]},${s0[1]} C${s0[0]},${peak} ${s1[0]},${peak} ${s1[0]},${s1[1]}`;
        lx = (p0[0] + p1[0]) / 2; ly = peak + (Math.min(l.y, r.y) - peak) * 0.25; anchor = "middle"; up = words.length;
        top = Math.min(top, peak - 4 - (words.length - 1) * LABEL_LINE);
      }
    } else if (detours.has(e)) {
      const { x, left } = detours.get(e), end = (p) => (left ? p.x : p.x + p.w), [ya, yb] = [a.y + a.h / 2, b.y + b.h / 2];
      const turn = Math.sign(yb - ya) * 10, before = left ? x + 10 : x - 10;
      d = `M${end(a)},${ya} H${before} Q${x},${ya} ${x},${ya + turn} V${yb - turn} Q${x},${yb} ${before},${yb} H${end(b)}`;
      lx = left ? x - 6 : x + 6; anchor = left ? "end" : "start"; up = 0; ly = (ya + yb) / 2 - (words.length * LABEL_LINE) / 2;
    } else if (a.y !== b.y) {
      // Between layers: from the bottom of the upper one to the top of the lower one, a gentle S.
      const [hi, lo, hix, lox] = a.y < b.y ? [a, b, ax, bx] : [b, a, bx, ax];
      const y1 = hi.y + hi.h, y2 = lo.y, my = (y1 + y2) / 2, bend = nth * 14;
      const s0 = a.y < b.y ? [hix, y1, lox, y2] : [lox, y2, hix, y1];
      d = `M${s0[0]},${s0[1]} C${s0[0] + bend},${my} ${s0[2] + bend},${my} ${s0[2]},${s0[3]}`;
      // Its words beside it, nearer the end it points to: edges from one node don't stack them in the middle.
      const t = 0.68, u = 1 - t, [fx, fy, tx, ty] = s0;
      lx = u * u * u * fx + 3 * u * u * t * (fx + bend) + 3 * u * t * t * (tx + bend) + t * t * t * tx + 8;
      ly = u * u * u * fy + 3 * u * t * my + t * t * t * ty - (words.length * LABEL_LINE) / 2; up = 0; anchor = "start";
    } else {
      // In one layer: an arc above them, higher for each further edge between the same two.
      const [l, r] = ax < bx ? [a, b] : [b, a];
      const x1 = l.x + l.w / 2, x2 = r.x + r.w / 2, lift = 22 + 12 * nth + Math.min(30, (x2 - x1) / 10);
      const [sx, ex] = l === a ? [x1, x2] : [x2, x1];
      d = `M${sx},${a.y} Q${(x1 + x2) / 2},${a.y - lift * 2} ${ex},${a.y}`;
      lx = (x1 + x2) / 2; ly = a.y - lift;
      top = Math.min(top, a.y - lift - 3 - words.length * LABEL_LINE);
    }
    // The hierarchy has no arrowhead: broader is always above, so position says it (and the line stays quiet).
    const marker = HIERARCHY.has(e.rel) || e.rel === "related" || e.rel === "disjoint" ? "" : `url(#${id}-to)`;
    out.push(`<path d="${d}" class="lens-e lens-${e.rel}${e.group ? " lens-to-group" : ""}${e.diff ? ` lens-${e.diff}` : ""}${e.context ? " lens-context" : ""}"${marker ? ` marker-end="${marker}"` : ""}/>`);
    if (words.length) {
      // Labels never overlap one another or a node: moved up or down a little, or left out (the list
      // under the picture has every relation).
      const w = labelWidth(words), x0 = anchor === "end" ? lx - w : anchor === "start" ? lx : lx - w / 2;
      const from = ly - (up ? up * LABEL_LINE + 4 : 0), to = ly + (words.length - up) * LABEL_LINE + (up < words.length ? 3 : -3);
      for (const dy of [0, -13, 13, -26, 26]) {
        const box = { x: x0 - 2, y: from + dy, w: w + 4, h: to - from };
        if (taken.some((b) => b.x < box.x + box.w && box.x < b.x + b.w && b.y < box.y + box.h && box.y < b.y + b.h)) continue;
        taken.push(box);
        // Those above the line end 5 pixels over it, those below it start under it.
        const y = (i) => ly + dy + (i < up ? -5 - (up - 1 - i) * LABEL_LINE : 12 + (i - up) * LABEL_LINE);
        labels.push(...words.map((t, i) => `<text x="${Math.round(lx)}" y="${Math.round(y(i))}" class="lens-el" text-anchor="${anchor}">${esc(t)}</text>`));
        top = Math.min(top, box.y - 2);
        break;
      }
    }
  }
  out.push(...labels);
  for (const n of model.nodes) out.push(drawBox(model, n, pos.get(n.key), href));
  out.push("</svg>");
  if (top < 0) { // make room above
    const h = Math.round(height - top);
    out[0] = out[0].replace(`viewBox="0 0 ${width} ${height}"`, `viewBox="0 ${Math.floor(top)} ${width} ${h}"`).replace(`height="${height}"`, `height="${h}"`);
  }
  return out.join("");
}

/** One box, a link to its page: its name, a draft's circle before it, and under it what underName says. */
function drawBox(model, n, p, href) {
  const link = n.kind === "group" || n.diff === "removed" ? null : href(n.key);
  const cls = `lens-n lens-${n.kind}${n.key === model.focus ? " lens-focus" : ""}${n.diff ? ` lens-d-${n.diff}` : ""}${n.context ? " lens-context" : ""}${n.status ? ` lens-s-${n.status}` : ""}`;
  const shape = n.kind === "class" || n.kind === "external" ? `<rect x="0" y="0" width="${p.w}" height="${p.h}" rx="${H / 2}"/>`
    : n.kind === "individual" ? `<rect x="0" y="0" width="${p.w}" height="${p.h}" rx="3" class="lens-ind"/>`
    : `<rect x="0" y="0" width="${p.w}" height="${p.h}" rx="7"/>`;
  const said = [n.status, n.below ? `${n.below} narrower` : ""].filter(Boolean).join(" · "), under = underName(n);
  const tip = `${n.name}${KIND_WORDS[n.kind] ? ` (${KIND_WORDS[n.kind]}${n.context && n.kind !== "group" ? ", beside it" : ""})` : ""}${said ? `, ${said}` : ""}${n.diff ? `: ${DIFF_WORDS[n.diff]}` : ""}`;
  const middle = p.w / 2, first = Math.round((p.h - (p.lines.length - 1) * LINE - (under ? 16 : 0)) / 2 * 10) / 10;
  // A draft's circle and the first line of its name, together in the middle: the name starts after the circle,
  // however wide it is drawn.
  const drawn = MARK + textWidth(p.lines[0]) * (n.centre ? 1 : 0.93); // letterWidth is of bold ones
  const left = Math.round(Math.max(8, middle - drawn / 2));
  const line = (t, i) => (isDraft(n) && !i
    ? `<circle class="lens-mark" cx="${left + 4}" cy="${first}" r="4"/><text x="${left + MARK}" y="${first}" dominant-baseline="central" class="lens-name">${esc(t)}</text>`
    : `<text x="${middle}" y="${first + i * LINE}" text-anchor="middle" dominant-baseline="central" class="lens-name">${esc(t)}</text>`);
  const text = p.lines.map(line).join("") + (under ? `<text x="${middle}" y="${first + (p.lines.length - 1) * LINE + 18}" text-anchor="middle" dominant-baseline="central" class="lens-count">${esc(under)}</text>` : "");
  const body = `<g class="${cls}" transform="translate(${p.x},${p.y})" data-key="${esc(n.key)}"><title>${esc(tip)}</title>${shape}${text}</g>`;
  return link ? `<a href="${esc(link)}" tabindex="-1">${body}</a>` : body;
}

const arrow = (id) => `<defs><marker id="${id}-to" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 Z" class="lens-head"/></marker></defs>`;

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
// For lenspage.js: how boxes, names and words are measured and drawn.
export { GROUP_NAMES, H, HIERARCHY, LABEL_CHAR, MARK, PAD, arrow, boxOf, drawBox, esc, inOrder, isDraft, labelLines, wrap };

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
