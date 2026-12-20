// Lens (lens.js): an entity's neighbourhood as a small graph, on the entity page of the website and editor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { edgesOf, kindOf, lensModel, lensLayout, lensSvg, lensList, lensFigure } from "../../src/termloom/editor/lens.js";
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

test("a box says its status in words and with its border, not in colour alone; the hierarchy has no arrowheads", () => {
  const { V, O, href } = setup({ "vocab/m/new.ttl": term("new", `skos:prefLabel "New"@en ; skos:broader t:unit ; <http://www.w3.org/ns/adms#status> <${SETTINGS.statuses.draft}>`) });
  const m = lensModel(V, O, T + "unit");
  const st = Object.fromEntries(m.nodes.filter((n) => n.status).map((n) => [n.name, n.status]));
  assert.equal(st.New, "draft");
  const svg = lensSvg(m, lensLayout(m), { href });
  assert.match(svg, /lens-s-draft[^>]*>[^]*?<text[^>]*class="lens-name">New<\/text><text[^>]*class="lens-count">draft<\/text>/);
  assert.match(svg, /<title>New \(term\), draft<\/title>/);
  assert.doesNotMatch(svg, /-up\)/, "no arrowhead on broader and narrower lines");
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
  assert.equal((html.match(/<g class="lens-n/g) || []).length, lensModel(V, O, OT + "Pallet").nodes.length);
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

test("nothing to show: no figure", () => {
  const { V, O } = setup({ "vocab/m/alone.ttl": term("alone", 'skos:prefLabel "Alone"@en ; skos:topConceptOf t:m') });
  assert.equal(lensFigure(V, O, T + "alone"), "");
  assert.equal(lensFigure(V, O, T + "nothing-here"), "");
});

test("edges of an entity are only those it takes part in", () => {
  const { V, O } = setup();
  for (const k of [T + "pallet", OT + "Pallet", OT + "carries"]) for (const e of edgesOf(V, O, k)) assert.ok(e.from === k || e.to === k, JSON.stringify(e));
});
