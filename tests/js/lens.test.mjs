// Lens (lens.js): an entity's neighbourhood as a small graph, on the entity page of the website and editor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { edgesOf, kindOf, lensModel, lensLayout, lensSvg, lensList, textWidth, FLOOR } from "../../src/termloom/editor/lens.js";
import { lensColumn, lensFigure } from "../../src/termloom/editor/lenspage.js";
import { wheelFactor, zoomGestures } from "../../src/termloom/editor/gestures.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

const T = SETTINGS.baseIri, OT = SETTINGS.ontologyNs, ID = SETTINGS.individualsNs;
const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix t: <${T}> . @prefix to: <${OT}> . @prefix i: <${ID}> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> . @prefix dcterms: <http://purl.org/dc/terms/> .\n`;
const term = (id, rest) => HEAD + `t:${id} a skos:Concept ; skos:inScheme t:m ; ${rest} .\n`;
const cls = (id, rest) => HEAD + `to:${id} a owl:Class ; rdfs:isDefinedBy t:m ; ${rest} .\n`;
const files = {
  "vocab/m/_scheme.ttl": HEAD + 't:m a skos:ConceptScheme ; skos:prefLabel "M"@en .\n',
  "vocab/m/unit.ttl": term("unit", 'skos:prefLabel "Unit"@en ; skos:definition "A thing that is moved."@en ; skos:topConceptOf t:m'),
  "vocab/m/rack.ttl": term("rack", 'skos:prefLabel "Rack"@en ; skos:topConceptOf t:m'),
  "vocab/m/pallet.ttl": term("pallet", 'skos:prefLabel "Pallet"@en, "Pallet"@nl ; skos:altLabel "skid"@en ; skos:broader t:unit, t:rack ; '
    + 'skos:definition "A flat structure for goods."@en ; skos:example "A Euro pallet."@en ; skos:related t:rack'),
  "vocab/m/_ontology/Unit.ttl": cls("Unit", 'rdfs:label "Unit"@en, "Eenheid"@nl ; skos:definition "Something moved."@en'),
  "vocab/m/_ontology/Person.ttl": cls("Person", 'rdfs:label "Person"@en'),
  "vocab/m/_ontology/Pallet.ttl": cls("Pallet", 'rdfs:label "Pallet"@en ; dcterms:subject t:pallet ; rdfs:subClassOf to:Unit, '
    + '[ a owl:Restriction ; owl:onProperty to:carries ; owl:someValuesFrom to:Unit ] ; owl:disjointWith to:Crate'),
  "vocab/m/_ontology/Crate.ttl": cls("Crate", 'rdfs:label "Crate"@en ; rdfs:subClassOf to:Unit'),
  "vocab/m/_ontology/Truck.ttl": cls("Truck", 'rdfs:label "Truck"@en ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty to:carries ; owl:allValuesFrom to:Pallet ]'),
  "vocab/m/_ontology/weight.ttl": HEAD + 'to:weight a owl:DatatypeProperty, owl:FunctionalProperty ; rdfs:label "weight"@en ; rdfs:domain to:Unit ; rdfs:range xsd:decimal ; rdfs:isDefinedBy t:m .\n',
  "vocab/m/_ontology/carries.ttl": HEAD + 'to:carries a owl:ObjectProperty ; rdfs:label "carries"@en ; rdfs:domain to:Truck ; rdfs:range to:Unit ; rdfs:isDefinedBy t:m .\n',
  "vocab/m/_individuals/p1.ttl": HEAD + 'i:p1 a owl:NamedIndividual, to:Pallet ; rdfs:label "Pallet 1"@en ; to:weight "12.5"^^xsd:decimal ; rdfs:isDefinedBy t:m .\n',
};

function setup(extra = {}) {
  const V = new Vocabulary(SETTINGS, { ...files, ...extra });
  const O = new Ontology(V);
  const href = (k) => (V.terms.has(k) ? `../c/${V.terms.get(k).id}.html` : O.items.has(k) ? `../o/${O.items.get(k).id}.html` : null);
  return { V, O, href };
}
const short = (k) => k.split(/[/#|]/).pop();
const edge = (m, from, rel, to) => m.edges.find((e) => short(e.from) === from && e.rel === rel && short(e.to) === to);

test("kinds", () => {
  const { V, O } = setup();
  assert.equal(kindOf(V, O, T + "pallet"), "term");
  assert.equal(kindOf(V, O, OT + "Pallet"), "class");
  assert.equal(kindOf(V, O, OT + "carries"), "object");
  assert.equal(kindOf(V, O, OT + "weight"), "datatype");
  assert.equal(kindOf(V, O, ID + "p1"), "individual");
});

test("a term: its broader terms above it, related and its class beside it", () => {
  const { V, O } = setup();
  const m = lensModel(V, O, T + "pallet");
  assert.deepEqual(m.nodes.map((n) => n.name).sort(), ["Pallet", "Pallet", "Rack", "Unit"]);
  assert.ok(edge(m, "pallet", "broader", "unit") && edge(m, "pallet", "broader", "rack"));
  assert.ok(edge(m, "pallet", "related", "rack"), "related as well as broader: two edges");
  assert.ok(edge(m, "Pallet", "term", "pallet"));
  const { pos } = lensLayout(m);
  assert.ok(pos.get(T + "unit").y < pos.get(T + "pallet").y, "broader ones above");
  assert.ok(pos.get(OT + "Pallet").side, "the class in a column beside it");
});

test("a class: superclass, rules with their property and how many, disjoint, a property's domain and range", () => {
  const { V, O } = setup();
  const m = lensModel(V, O, OT + "Pallet");
  assert.ok(edge(m, "Pallet", "subclass", "Unit"));
  const rule = edge(m, "Pallet", "rule", "Unit");
  assert.ok(rule && rule.labels.some((l) => l.includes("carries")), JSON.stringify(m.edges));
  assert.ok(edge(m, "Pallet", "disjoint", "Crate"));
  assert.ok(edge(m, "Truck", "rule", "Pallet"), "rules of others that point at it");
  assert.ok(m.nodes.some((n) => short(n.key) === "p1"), "its individuals");
  const p = lensModel(V, O, OT + "carries");
  assert.ok(edge(p, "Truck", "domain", "carries") && edge(p, "carries", "range", "Unit"));
});

test("only edges at the focus (and the hierarchy), not every edge between neighbours", () => {
  const { V, O } = setup();
  const m = lensModel(V, O, OT + "Pallet");
  for (const e of m.edges) assert.ok(e.from === OT + "Pallet" || e.to === OT + "Pallet" || ["subclass", "broader", "subproperty", "type"].includes(e.rel), JSON.stringify(e));
  // Opening a neighbour shows its edges too.
  const open = lensModel(V, O, OT + "Pallet", { open: [OT + "Truck"] });
  // Between classes, a property is an edge from its domain to its range, labelled with its name.
  assert.ok(!edge(m, "Truck", "property", "Unit"), "not before Truck is opened");
  assert.deepEqual(edge(open, "Truck", "property", "Unit")?.labels, ["carries"]);
});

test("a big group folds into one node, until it is opened", () => {
  const extra = {};
  for (let i = 0; i < 20; i++) extra[`vocab/m/k${i}.ttl`] = term(`k${i}`, `skos:prefLabel "Kind ${i}"@en ; skos:broader t:unit`);
  const { V, O, href } = setup(extra);
  const m = lensModel(V, O, T + "unit", { fold: 12 });
  const group = m.nodes.find((n) => n.kind === "group");
  assert.equal(group.name, "21 narrower terms");
  assert.equal(group.group.keys.length, 21);
  assert.ok(m.nodes.length < 10);
  const all = lensModel(V, O, T + "unit", { fold: 12, open: [group.key] });
  assert.ok(!all.nodes.some((n) => n.kind === "group") && all.nodes.length === 22);
  assert.match(lensList(m, { href }), /has 21 narrower terms/);
  // `max` caps the nodes: the rest are counted.
  const capped = lensModel(V, O, T + "unit", { fold: 100, max: 5 });
  assert.equal(capped.nodes.length, 5);
  assert.equal(capped.more, 17);
});

test("a page's picture: a long row shows its first five, then one N more box that opens them all", () => {
  const extra = {};
  for (let i = 0; i < 20; i++) extra[`vocab/m/k${String(i).padStart(2, "0")}.ttl`] = term(`k${String(i).padStart(2, "0")}`, `skos:prefLabel "Kind ${String(i).padStart(2, "0")}"@en ; skos:broader t:unit`);
  const { V, O, href } = setup(extra);
  const m = lensModel(V, O, T + "unit", { band: 5 });
  const shown = m.nodes.filter((n) => n.kind === "term" && n.key !== T + "unit").map((n) => n.name);
  assert.deepEqual(shown, ["Kind 00", "Kind 01", "Kind 02", "Kind 03", "Kind 04"]);
  const more = m.nodes.find((n) => n.kind === "group");
  assert.equal(more.name, "16 more narrower terms"); // and Pallet
  assert.match(lensList(m, { href }), /has 16 more narrower terms/);
  assert.equal(lensModel(V, O, T + "unit", { band: 5, open: [more.key] }).nodes.filter((n) => n.kind === "term").length, 22);
  // Six: all six (a box for one more says less than the term itself).
  const six = setup(Object.fromEntries(Object.entries(extra).slice(0, 5)));
  assert.ok(!lensModel(six.V, six.O, T + "unit", { band: 5 }).nodes.some((n) => n.kind === "group"));
  // Without band (saved views, the Map): as before, one box past `fold`.
  assert.equal(lensModel(V, O, T + "unit").nodes.find((n) => n.kind === "group").name, "21 narrower terms");
});

const status = (st) => `<http://www.w3.org/ns/adms#status> <${SETTINGS.statuses[st]}>`;

test("a draft has a small circle, said in the tooltip, the key and the list; deprecated is a word in the box; no arrowheads", () => {
  const { V, O, href } = setup({ "vocab/m/new.ttl": term("new", `skos:prefLabel "New"@en ; skos:broader t:unit ; ${status("draft")}`),
    "vocab/m/old.ttl": term("old", `skos:prefLabel "Old"@en ; skos:broader t:unit`) });
  V.terms.get(T + "old").status = "deprecated"; // not one of the fixture's statuses
  const m = lensModel(V, O, T + "unit");
  const svg = lensSvg(m, lensLayout(m), { href });
  assert.match(svg, /<g class="lens-n lens-term lens-s-draft"[^>]*><title>New \(term\), draft<\/title><rect[^>]*\/><circle class="lens-mark"[^>]*\/><text[^>]*class="lens-name">New<\/text><\/g>/);
  assert.match(svg, /class="lens-name">Old<\/text><text[^>]*class="lens-count">deprecated<\/text>/);
  assert.equal((svg.match(/lens-mark/g) || []).length, 1);
  assert.doesNotMatch(svg, /-up\)/, "no arrowhead on broader and narrower lines");
  assert.match(lensList(m, { href }), /<li>Draft: <a href="..\/c\/new.html">New<\/a><\/li><li>Deprecated: <a/);
  assert.match(lensFigure(V, O, T + "unit", { href }), /lens-draft-key[^]*<\/svg> draft<\/p>/);
  const none = setup();
  assert.doesNotMatch(lensFigure(none.V, none.O, T + "unit", { href }), /lens-draft-key/, "the key only when there is one");
});

test("a box is as wide as its widest line, in any script; a long name goes on more lines, a long word is cut", () => {
  const names = { a: "Bag", b: "WAREHOUSE MANAGEMENT", c: "集装箱运输单位的种类", d: "Intermediate bulk container", e: "MMMMMMMMMMMMMMMMMMMMMMMMMMMMMM" };
  const extra = {};
  for (const [k, n] of Object.entries(names)) extra[`vocab/m/${k}.ttl`] = term(k, `skos:prefLabel "${n}"@en ; skos:broader t:unit ; ${status("draft")}`);
  for (const i of [1, 2]) extra[`vocab/m/a${i}.ttl`] = term(`a${i}`, `skos:prefLabel "Bag ${i}"@en ; skos:broader t:a`);
  const { V, O } = setup(extra);
  const m = lensModel(V, O, T + "unit", { context: true }), { pos } = lensLayout(m), svg = lensSvg(m, { pos, width: 1, height: 1 });
  assert.deepEqual(["b", "c", "d"].map((k) => pos.get(T + k).lines), [["WAREHOUSE", "MANAGEMENT"], [names.c], ["Intermediate", "bulk container"]]);
  assert.equal(m.nodes.find((n) => n.name === "Bag").below, 2);
  assert.ok(pos.get(T + "a").w >= textWidth("2 narrower") + 16, "the line under a short name");
  for (const k of ["b", "c", "d"]) for (const line of pos.get(T + k).lines) assert.ok(pos.get(T + k).w >= textWidth(line) + 13 + 16, line);
  assert.ok(pos.get(T + "b").h > pos.get(T + "c").h, "two lines: a taller box");
  // What a browser measured, bold at 12.5px (Chrome, macOS): never more than we reckon.
  for (const [s, px] of [["WAREHOUSE MANAGEMENT", 177], ["集装箱运输单位的种类", 124], ["Intermediate bulk container", 171], ["MMMMMMMMMMMMMMMM", 179], ["Контейнерная перевозка грузов", 209]]) {
    assert.ok(textWidth(s) >= px && textWidth(s) < px * 1.25, `${s}: ${textWidth(s)} for ${px}`);
  }
  assert.match(svg, />M{10,20}…</);
  assert.ok(pos.get(T + "e").w <= 260);
});

const many = (n, of = "unit", name = "Kind") => Object.fromEntries(Array.from({ length: n }, (_, i) => [`vocab/m/${name}${i}.ttl`.toLowerCase(), term(`${name}${i}`.toLowerCase(), `skos:prefLabel "${name} of shipping unit ${i}"@en ; skos:broader t:${of}`)]));
const noOverlap = (pos, what) => {
  const boxes = [...pos.values()];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [p, q] = [boxes[i], boxes[j]];
    assert.ok(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y, `${what}: overlap`);
  }
};

test("a long row is stacked along one line under its broader one, a short one is not; the N more box comes last", () => {
  const { V, O } = setup(many(9));
  const m = lensModel(V, O, T + "unit", { band: 5 }), a = lensLayout(m);
  assert.ok(a.width <= 650, `${a.width} wide`);
  const kids = m.nodes.filter((n) => n.key !== T + "unit" && a.pos.get(n.key).stack);
  assert.equal(kids.length, 6);
  assert.equal(a.pos.get(m.nodes.find((n) => n.kind === "group").key).stack.i, 5, "N more last");
  for (const n of kids) assert.ok(a.pos.get(n.key).y > a.pos.get(T + "unit").y, "still below its broader one");
  noOverlap(a.pos, "stacked");
  assert.deepEqual([...a.pos], [...lensLayout(lensModel(V, O, T + "unit", { band: 5 })).pos], "the same every time");
  const few = setup(many(1)), row = lensLayout(lensModel(few.V, few.O, T + "unit"));
  assert.ok(![...row.pos.values()].some((p) => p.stack), "fits: a row");
  // In a row too, N more is last.
  const small = setup(Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`vocab/m/x${i}.ttl`, term(`x${i}`, `skos:prefLabel "X${i}"@en ; skos:broader t:unit`)])));
  const sm = lensModel(small.V, small.O, T + "unit", { band: 2 }), { pos } = lensLayout(sm), g = sm.nodes.find((n) => n.kind === "group").key;
  assert.ok(!pos.get(g).stack && [...pos].every(([k, p]) => k === g || k === T + "unit" || p.side || p.x < pos.get(g).x));
});

test("a small term's many siblings: one column beside it; two broader ones and opened boxes stay clear of the lines", () => {
  const { V, O } = setup({ ...many(9, "rack"), ...many(9, "unit", "Sort") });
  const one = lensModel(V, O, T + "kind1", { context: true }), a = lensLayout(one);
  assert.ok(a.width <= 650);
  for (const n of one.nodes.filter((x) => x.context)) assert.ok(a.pos.get(n.key).x > a.pos.get(T + "kind1").x + a.pos.get(T + "kind1").w, "on its right");
  // Every edge is drawn, and none twice.
  assert.equal((lensSvg(one, a).match(/class="lens-e /g) || []).length, one.edges.length);
  for (const [k, options] of [["pallet", { context: true }], ["pallet", { open: [T + "unit", T + "rack"] }], ["unit", { open: [T + "sort1", T + "sort2"], fold: 50 }], ["kind1", { open: [T + "rack", T + "kind1"] }]]) {
    const m = lensModel(V, O, T + k, options), l = lensLayout(m);
    noOverlap(l.pos, `${k} ${JSON.stringify(options)}`);
    assert.equal(l.pos.size, m.nodes.length);
    for (const p of l.pos.values()) assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= l.width && p.y + p.h <= l.height);
  }
});

test("a page never shows it with text under 11px: where it doesn't fit, it is there in one column", () => {
  const { V, O } = setup();
  const m = lensModel(V, O, OT + "Pallet"), least = Math.floor(lensLayout(m).width * FLOOR), html = lensFigure(V, O, OT + "Pallet", { id: "view-a" });
  assert.equal(12.5 * FLOOR, 11);
  assert.ok(html.includes(`@container lens (width < ${least}px) { #view-a-fit > .lens-across { display: none; } #view-a-fit > .lens-down { display: block; } }`), "the browser chooses by the width of the place");
  assert.ok(html.includes(`<div class="lens-scroll lens-across"><svg class="lens" style="min-width:${least}px"`));
  assert.match(html, /<div class="lens-scroll lens-down"><svg class="lens" style="min-width:\d+px"/);
  assert.equal(new Set(html.match(/id="[^"]+"/g)).size, html.match(/id="[^"]+"/g).length, "no id twice");
  // Neighbours opened (a saved view): no column, so it scrolls.
  const open = lensFigure(V, O, T + "pallet", { open: [T + "unit"] });
  assert.match(open, /<div class="lens-scroll"><svg/);
  assert.doesNotMatch(open, /lens-down|<style>/);
});

/** Points along an SVG path (M, H, V, C and Q). */
function points(d) {
  const out = [];
  let x = 0, y = 0;
  for (const [, c, args] of d.matchAll(/([MHVCQ])([^MHVCQ]*)/g)) {
    const n = args.match(/-?[\d.]+/g).map(Number), [x0, y0] = [x, y];
    const p = c === "H" ? [n[0], y0] : c === "V" ? [x0, n[0]] : n;
    [x, y] = p.slice(-2);
    if (c === "M") { out.push([x, y]); continue; }
    const via = p.length === 6 ? [[p[0], p[1]], [p[2], p[3]]] : p.length === 4 ? [[p[0], p[1]], [p[0], p[1]]] : [[x0, y0], [x, y]];
    for (let i = 1; i <= 24; i++) {
      const t = i / 24, u = 1 - t;
      out.push([0, 1].map((j) => u * u * u * [x0, y0][j] + 3 * u * u * t * via[0][j] + 3 * u * t * t * via[1][j] + t * t * t * [x, y][j]));
    }
  }
  return out;
}
/** What is wrong with a picture: lines behind a box or through another line's words, words left out. */
function faults(model) {
  const { pos } = lensLayout(model), svg = lensSvg(model, { ...lensLayout(model) }), out = [];
  const paths = [...svg.matchAll(/<path d="([^"]+)" class="lens-e /g)].map((x) => points(x[1]));
  const words = [...svg.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)" class="lens-el" text-anchor="(\w+)">([^<]*)</g)].map(([, x, y, at, t]) => {
    const w = t.length * 6.1;
    return { t, x: at === "end" ? x - w : at === "start" ? Number(x) : x - w / 2, y: y - 9, w, h: 11 };
  });
  const through = (path, b, d) => path.some(([x, y]) => x > b.x + d && x < b.x + b.w - d && y > b.y + d && y < b.y + b.h - d);
  assert.equal(paths.length, model.edges.length);
  model.edges.forEach((e, i) => {
    if (!pos.get(e.from).stack) for (const [k, b] of pos) if (k !== e.from && k !== e.to && through(paths[i], b, 1)) out.push(`${short(e.from)} to ${short(e.to)} runs behind ${short(k)}`);
    for (const w of words) if (through(paths[i], w, 2)) out.push(`${short(e.from)} to ${short(e.to)} runs through "${w.t}"`);
    for (const l of e.labels) if (!words.some((w) => l.startsWith(w.t.replace("…", "")) || w.t.startsWith(l))) out.push(`"${l}" is left out`);
  });
  noOverlap(pos, short(model.focus));
  return out;
}

test("the middle is for the focus's own hierarchy: a neighbour and its broader one stand together beside it", () => {
  const { V, O } = setup({
    "vocab/m/_ontology/Organization.ttl": cls("Organization", 'rdfs:label "Organization"@en ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty to:carries ; owl:someValuesFrom to:Order ]'),
    "vocab/m/_ontology/Shipper.ttl": cls("Shipper", 'rdfs:label "Shipper"@en ; rdfs:subClassOf to:Organization, to:Unit'),
    "vocab/m/_ontology/Order.ttl": cls("Order", 'rdfs:label "Transport order"@en ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty to:carries ; owl:someValuesFrom to:Shipper ]'),
  });
  const m = lensModel(V, O, OT + "Order"), { pos } = lensLayout(m), [org, shipper] = ["Organization", "Shipper"].map((k) => pos.get(OT + k));
  assert.equal(org.side, shipper.side, "on one side");
  assert.ok(org.side && org.y + org.h < shipper.y, "the broader one above the other");
  assert.deepEqual(faults(m), []);
});

test("a rule's words: how many under the relation when both don't fit on a line; two lines to one box keep their words apart", () => {
  const { V, O } = setup({ "vocab/m/_ontology/Rack.ttl": cls("Rack", 'rdfs:label "Rack"@en ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty to:storesTheGoods ; owl:someValuesFrom to:Pallet ]'),
    "vocab/m/_ontology/storesTheGoods.ttl": HEAD + 'to:storesTheGoods a owl:ObjectProperty ; rdfs:label "stores the goods"@en ; rdfs:isDefinedBy t:m .\n',
    "vocab/m/_ontology/storedIn.ttl": HEAD + 'to:storedIn a owl:ObjectProperty ; rdfs:label "is stored in"@en ; rdfs:domain to:Pallet ; rdfs:range to:Rack ; rdfs:isDefinedBy t:m .\n' });
  const m = lensModel(V, O, OT + "Pallet"), svg = lensSvg(m, lensLayout(m)), at = (t) => Number(svg.match(new RegExp(`y="(\\d+)" class="lens-el"[^>]*>${t}<`))[1]);
  assert.equal(at("at least one") > 0 && at("stores the goods") > 0, true);
  assert.doesNotMatch(svg, /stores the goods: at least one<\/text>/);
  assert.deepEqual(faults(m), []);
});

test("neighbours opened, theirs too: every box has its place, also when one goes to the other side", () => {
  const { V, O } = setup({ ...many(5, "rack"), "vocab/m/_ontology/Shipment.ttl": cls("Shipment", 'rdfs:label "Shipment"@en ; dcterms:subject t:unit ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty to:carries ; owl:someValuesFrom to:Truck ]'),
    "vocab/m/_ontology/Van.ttl": cls("Van", 'rdfs:label "Van"@en ; dcterms:subject t:kind1 ; rdfs:subClassOf to:Truck, [ a owl:Restriction ; owl:onProperty to:carries ; owl:someValuesFrom to:Crate ]') });
  let seen = 0;
  for (const k of [...V.terms.keys(), ...O.items.keys()]) {
    const near = lensModel(V, O, k).nodes.map((n) => n.key).filter((x) => x !== k);
    for (const open of [near.slice(0, 1), near.slice(-1), near.slice(0, 3), near]) {
      const m = lensModel(V, O, k, { open }), l = lensLayout(m), what = `${short(k)} + ${open.map(short)}`;
      assert.equal(l.pos.size, m.nodes.length, what);
      for (const p of l.pos.values()) assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= l.width && p.y + p.h <= l.height, what);
      noOverlap(l.pos, what);
      assert.doesNotMatch(lensSvg(m, l), /NaN|Infinity|undefined/, what);
      seen++;
    }
  }
  assert.ok(seen > 40);
});

test("a line past a layer goes around the box in its way", () => {
  const { V, O } = setup({ "vocab/m/_ontology/Euro.ttl": cls("Euro", 'rdfs:label "Euro pallet"@en ; rdfs:subClassOf to:Pallet, [ a owl:Restriction ; owl:onProperty to:carries ; owl:allValuesFrom to:Unit ]') });
  const m = lensModel(V, O, OT + "Euro");
  assert.equal(lensLayout(m).detours.size, 1);
  assert.deepEqual(faults(m), []);
});

test("in one column: every box, both directions said, siblings too; null when it can't say it all", () => {
  const { V, O, href } = setup({ ...many(9, "rack"), "vocab/m/_ontology/carriedBy.ttl": HEAD + 'to:carriedBy a owl:ObjectProperty ; rdfs:label "carried by"@en ; rdfs:domain to:Unit ; rdfs:range to:Truck ; rdfs:isDefinedBy t:m .\n' });
  for (const [k, options] of [[OT + "Pallet", {}], [OT + "carries", {}], [T + "kind1", { context: true }], [T + "rack", { band: 5 }]]) {
    const m = lensModel(V, O, k, options), c = lensColumn(m, { href });
    assert.ok(c.width <= 330, `${k}: ${c.width}`);
    assert.deepEqual([...new Set([...c.svg.matchAll(/data-key="([^"]+)"/g)].map((x) => x[1]))].sort(), m.nodes.map((n) => n.key).sort());
    noOverlap(new Map([...c.svg.matchAll(/translate\(([\d.]+),([\d.]+)\)"[^>]*><title>[^<]*<\/title><rect x="0" y="0" width="(\d+)" height="(\d+)"/g)].map(([, x, y, w, h], i) => [i, { x: +x, y: +y, w: +w, h: +h }])), k);
  }
  const { svg } = lensColumn(lensModel(V, O, OT + "Unit"));
  assert.match(svg, />→ carried by<[\s\S]*>← carries</);
  assert.match(svg, />carries: at least one</, "one direction: the arrow says it");
  assert.match(svg, />narrower classes</);
  assert.equal(lensColumn(lensModel(V, O, T + "pallet", { open: [T + "unit"] })), null, "neighbours opened");
});

test("zoom gestures: Ctrl and the wheel, two fingers; the wheel alone and one finger are the page's", () => {
  assert.ok(wheelFactor({ deltaY: -100 }) > 1.2 && wheelFactor({ deltaY: -100 }) < 1.25, "a mouse's notch");
  assert.ok(wheelFactor({ deltaY: 4 }) < 1 && wheelFactor({ deltaY: 4 }) > 0.95, "a trackpad's small step");
  assert.equal(wheelFactor({ deltaY: 3, deltaMode: 1 }), wheelFactor({ deltaY: 100 }), "Firefox counts lines");
  const on = {}, zooms = [];
  let began = 0, prevented = 0;
  zoomGestures({ addEventListener: (type, f) => { on[type] = f; }, getBoundingClientRect: () => ({ left: 10, top: 20 }) }, (...z) => zooms.push(z), () => began++);
  const say = (type, e) => on[type]({ preventDefault: () => prevented++, touches: [], ...e });
  const finger = (clientX, clientY) => ({ clientX, clientY });
  say("wheel", { deltaY: -100 });
  say("touchstart", { touches: [finger(0, 0)] });
  say("touchmove", { touches: [finger(5, 5)] });
  assert.deepEqual([zooms.length, prevented, began], [0, 0, 0]);
  say("wheel", { deltaY: -100, metaKey: true, clientX: 110, clientY: 70 });
  assert.deepEqual(zooms.pop().slice(1), [100, 50]);
  say("touchstart", { touches: [finger(100, 100), finger(200, 100)] });
  say("touchmove", { touches: [finger(50, 100), finger(250, 100)] });
  assert.deepEqual(zooms.pop(), [2, 140, 80]);
  assert.equal(began, 1);
  say("touchend", { touches: [finger(50, 100)] });
  say("touchmove", { touches: [finger(80, 100)] });
  assert.equal(zooms.length, 0);
});

test("relation kinds can be hidden", () => {
  const { V, O } = setup();
  const m = lensModel(V, O, OT + "Pallet", { hidden: ["rule", "disjoint"] });
  assert.ok(!m.edges.some((e) => e.rel === "rule" || e.rel === "disjoint"));
  assert.ok(edge(m, "Pallet", "subclass", "Unit"));
});

test("layout: deterministic, no two nodes overlap, everything inside the picture", () => {
  const { V, O } = setup();
  for (const k of [T + "pallet", OT + "Pallet", OT + "Unit", OT + "carries", ID + "p1"]) {
    const m = lensModel(V, O, k);
    const a = lensLayout(m), b = lensLayout(lensModel(V, O, k));
    assert.deepEqual([...a.pos], [...b.pos]);
    const boxes = [...a.pos.values()];
    for (const p of boxes) assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= a.width && p.y + p.h <= a.height, k);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const [p, q] = [boxes[i], boxes[j]];
      assert.ok(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y, `${k}: overlap`);
    }
  }
});

test("the picture: links that the keyboard skips, hidden from screen readers; the list says it in words", () => {
  const { V, O, href } = setup();
  const html = lensFigure(V, O, OT + "Pallet", { href });
  assert.match(html, /<svg class="lens"[^>]*aria-hidden="true"/);
  assert.match(html, /<a href="..\/o\/Unit.html" tabindex="-1">/);
  assert.match(html, /<summary>The picture in words<\/summary>/);
  assert.match(html, /<a href="..\/o\/Pallet.html">Pallet<\/a> is a kind of <a href="..\/o\/Unit.html">Unit<\/a>/);
  assert.match(html, /lens-focus/);
  const across = html.slice(0, html.indexOf("lens-scroll lens-down"));
  assert.equal((across.match(/<g class="lens-n/g) || []).length, lensModel(V, O, OT + "Pallet").nodes.length);
  // Names are escaped.
  const odd = setup({ "vocab/m/odd.ttl": term("odd", 'skos:prefLabel "A <b> & c"@en ; skos:broader t:unit') });
  assert.match(lensFigure(odd.V, odd.O, T + "odd", { href: odd.href }), /A &lt;b&gt; &amp; c/);
});

test("a small term's page: its siblings beside it, lighter, at most five then N more; how many narrower each has", () => {
  const extra = {};
  for (let i = 0; i < 8; i++) extra[`vocab/m/k${i}.ttl`] = term(`k${i}`, `skos:prefLabel "Kind ${i}"@en ; skos:broader t:rack`);
  extra["vocab/m/k0a.ttl"] = term("k0a", 'skos:prefLabel "Kind 0a"@en ; skos:broader t:k0');
  const { V, O, href } = setup(extra);
  // Without context (saved views, the Map's side picture): as before.
  assert.ok(!lensModel(V, O, T + "k1").nodes.some((n) => n.context));
  const m = lensModel(V, O, T + "k1", { context: true });
  const beside = m.nodes.filter((n) => n.context === "sibling");
  assert.deepEqual(beside.filter((n) => n.kind === "term").map((n) => n.name), ["Kind 0", "Kind 2", "Kind 3", "Kind 4", "Kind 5"]);
  const more = beside.find((n) => n.kind === "group");
  assert.equal(more.name, "3 more narrower terms"); // and Pallet, also under Rack
  assert.equal(m.nodes.find((n) => n.name === "Kind 0").below, 1); // its narrower term isn't in the picture
  assert.equal(m.nodes.find((n) => n.key === T + "k1").below, undefined);
  assert.ok(edge(m, "k2", "broader", "rack").context, "the lines to them lighter too");
  // Opened: all of them.
  assert.equal(lensModel(V, O, T + "k1", { context: true, open: [more.key] }).nodes.filter((n) => n.context && n.kind === "term").length, 8);
  // Drawn lighter, on its right; said in one line.
  const { pos } = lensLayout(m);
  for (const n of beside) assert.ok(pos.get(n.key).x > pos.get(T + "k1").x, `${n.name} on the right`);
  const svg = lensSvg(m, lensLayout(m), { href });
  assert.match(svg, /lens-n lens-term lens-context/);
  assert.match(svg, /class="lens-count">1 narrower</);
  assert.match(lensList(m, { href }), /Beside it, also narrower than <a href="..\/c\/rack.html">Rack<\/a>: .*Kind 5<\/a> and 3 more/);
  // A term with plenty of its own (six boxes or more) gets no siblings.
  const busy = setup({ ...extra, "vocab/m/k1.ttl": term("k1", 'skos:prefLabel "Kind 1"@en ; skos:broader t:rack ; skos:related t:unit, t:k5, t:k6, t:k7') });
  assert.ok(!lensModel(busy.V, busy.O, T + "k1", { context: true }).nodes.some((n) => n.context));
  // Layout stays free of overlaps with the taller boxes.
  const boxes = [...pos.values()];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [p, q] = [boxes[i], boxes[j]];
    assert.ok(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y, "overlap");
  }
});

test("a value of a class is in the picture once: at its term, and on the class's own page at the class", () => {
  const { V, O } = setup({
    "vocab/m/crate.ttl": term("crate", 'skos:prefLabel "Crate"@en ; skos:broader t:unit'),
    "vocab/m/_individuals/box.ttl": HEAD + 'i:box a owl:NamedIndividual, to:Unit ; rdfs:label "Box"@en ; dcterms:isReplacedBy t:crate ; rdfs:isDefinedBy t:m .\n',
    "vocab/m/_ontology/Unit.ttl": cls("Unit", 'rdfs:label "Unit"@en ; dcterms:subject t:unit ; '
      + "owl:equivalentClass [ a owl:Restriction ; owl:onProperty skos:broaderTransitive ; owl:hasValue t:unit ]"),
  });
  const at = (focus) => lensModel(V, O, focus, { context: true }).edges.filter((e) => e.from === T + "crate").map((e) => `${e.rel} ${short(e.to)}`);
  assert.deepEqual(at(T + "unit"), ["broader unit"]);
  assert.deepEqual(at(T + "crate"), ["broader unit"]); // the text of its page names the class
  assert.deepEqual(at(OT + "Unit"), ["type Unit"]);
  // An old identifier that points to the value: only on its own page.
  assert.ok(!lensModel(V, O, OT + "Unit").nodes.some((n) => n.key === ID + "box"));
  assert.ok(edge(lensModel(V, O, ID + "box"), "box", "type", "Unit"));
});

test("nothing to show: no figure", () => {
  const { V, O } = setup({ "vocab/m/alone.ttl": term("alone", 'skos:prefLabel "Alone"@en ; skos:topConceptOf t:m') });
  assert.equal(lensFigure(V, O, T + "alone"), "");
  assert.equal(lensFigure(V, O, T + "nothing-here"), "");
});

test("edges of an entity are only those it takes part in", () => {
  const { V, O } = setup();
  for (const k of [T + "pallet", OT + "Pallet", OT + "carries"]) for (const e of edgesOf(V, O, k)) assert.ok(e.from === k || e.to === k, JSON.stringify(e));
});
