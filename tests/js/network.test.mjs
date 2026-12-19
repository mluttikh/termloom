// The Network (network.js): every term and class as a dot, linked as they are connected, laid out so that
// modules form clusters, coloured for what needs attention.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { edgesOf } from "../../src/termloom/editor/lens.js";
import { networkGraph, networkLayout, networkColours, networkData, networkPieces, ALONE, NO_DEFINITION, DRAFT } from "../../src/termloom/editor/network.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

const T = SETTINGS.baseIri, OT = SETTINGS.ontologyNs;
const S = { ...SETTINGS, modules: [{ id: "a", path: "vocab/a", title: "Alpha" }, { id: "b", path: "vocab/b", title: "Beta" }] };
const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix t: <${T}> . @prefix to: <${OT}> .
@prefix adms: <http://www.w3.org/ns/adms#> . @prefix admsstatus: <http://purl.org/adms/status/> .\n`;
const term = (m, id, rest) => [`vocab/${m}/${id}.ttl`, HEAD + `t:${id} a skos:Concept ; skos:inScheme t:${m} ; ${rest} .\n`];
const files = Object.fromEntries([
  ["vocab/a/_scheme.ttl", HEAD + 't:a a skos:ConceptScheme ; skos:prefLabel "Alpha"@en .\n'],
  ["vocab/b/_scheme.ttl", HEAD + 't:b a skos:ConceptScheme ; skos:prefLabel "Beta"@en .\n'],
  term("a", "root", 'skos:prefLabel "Root"@en ; skos:definition "The top."@en ; skos:topConceptOf t:a ; adms:status admsstatus:Completed'),
  ...Array.from({ length: 12 }, (_, i) => term("a", `a${i}`, `skos:prefLabel "A ${i}"@en ; skos:definition "An a."@en ; skos:broader t:${i ? `a${i - 1}` : "root"} ; adms:status admsstatus:Completed`)),
  term("b", "top", 'skos:prefLabel "Top"@en ; skos:definition "The top of b."@en ; skos:topConceptOf t:b ; skos:related t:root ; adms:status admsstatus:Completed'),
  ...Array.from({ length: 12 }, (_, i) => term("b", `b${i}`, `skos:prefLabel "B ${i}"@en ; skos:definition "A b."@en ; skos:broader t:${i ? `b${i - 1}` : "top"} ; adms:status admsstatus:Completed`)),
  term("b", "lonely", 'skos:prefLabel "Lonely"@en ; skos:topConceptOf t:b ; adms:status admsstatus:UnderDevelopment'),
  ["vocab/a/_ontology/Thing.ttl", HEAD + 'to:Thing a owl:Class ; rdfs:isDefinedBy t:a ; rdfs:label "Thing"@en ; skos:definition "A thing."@en ; <http://purl.org/dc/terms/subject> t:root .\n'],
]);
const V = new Vocabulary(S, files), O = new Ontology(V);
const graph = networkGraph(V, O, { edgesOf, dates: { [T + "a3"]: "2026-12-01", [T + "b3"]: "2024-01-01" } });
const at = (id) => graph.keys.indexOf(id.startsWith("http") ? id : T + id);

test("the dots: every term and class, by module and name; each link once", () => {
  assert.equal(graph.names.length, 1 + 12 + 1 + 12 + 1 + 1);
  assert.deepEqual(graph.modules.map((m) => m.title), ["Alpha", "Beta"]);
  assert.ok(graph.module.every((m, i) => i === 0 || m >= graph.module[i - 1]), "by module");
  assert.equal(graph.kind[at(OT + "Thing")], "c");
  const pairs = new Set();
  for (let e = 0; e < graph.edges.length; e += 2) {
    const id = [graph.edges[e], graph.edges[e + 1]].sort((x, y) => x - y).join("-");
    assert.ok(!pairs.has(id), "each link once");
    pairs.add(id);
  }
  // 12 broader links in each module, related root–top, the class Thing to its term Root.
  assert.equal(graph.edges.length / 2, 12 + 12 + 1 + 1);
  assert.equal(graph.flags[at("lonely")], ALONE | NO_DEFINITION | DRAFT);
  assert.equal(graph.flags[at("a5")], 0);
  assert.equal(graph.changed[at("a3")], "2026-12-01");
});

test("the layout: the same on every build, finite, and the modules apart", () => {
  const xy = networkLayout(graph);
  assert.deepEqual([...networkLayout(graph)], [...xy], "deterministic");
  assert.ok(xy.every(Number.isFinite));
  const centre = (m) => {
    let x = 0, y = 0, k = 0;
    graph.module.forEach((g, i) => { if (g === m && !(graph.flags[i] & ALONE)) { x += xy[2 * i]; y += xy[2 * i + 1]; k++; } });
    return [x / k, y / k];
  };
  const spread = (m) => {
    const [cx, cy] = centre(m);
    const d = graph.module.map((g, i) => (g === m ? Math.hypot(xy[2 * i] - cx, xy[2 * i + 1] - cy) : 0)).filter((v, i) => graph.module[i] === m);
    return d.reduce((s, v) => s + v, 0) / d.length;
  };
  const [ax, ay] = centre(0), [bx, by] = centre(1);
  assert.ok(Math.hypot(ax - bx, ay - by) > Math.max(spread(0), spread(1)), "each module a cluster of its own");
  // Linked dots end up closer than the average pair.
  const d = (i, j) => Math.hypot(xy[2 * i] - xy[2 * j], xy[2 * i + 1] - xy[2 * j + 1]);
  let linked = 0;
  for (let e = 0; e < graph.edges.length; e += 2) linked += d(graph.edges[e], graph.edges[e + 1]);
  linked /= graph.edges.length / 2;
  let all = 0, k = 0;
  for (let i = 0; i < graph.names.length; i++) for (let j = i + 1; j < graph.names.length; j++) { all += d(i, j); k++; }
  assert.ok(linked < all / k / 2, `linked ${linked.toFixed(0)} vs average ${(all / k).toFixed(0)}`);
});

test("what isn't linked to the main picture is put close under it, not far out", () => {
  // Besides Lonely, an island: two terms linked only to each other.
  const V2 = new Vocabulary(S, { ...files, ...Object.fromEntries([
    term("b", "i0", 'skos:prefLabel "Island top"@en ; skos:definition "An island."@en ; skos:topConceptOf t:b'),
    term("b", "i1", 'skos:prefLabel "Island part"@en ; skos:definition "Part of it."@en ; skos:broader t:i0')]) });
  const g = networkGraph(V2, new Ontology(V2), { edgesOf });
  const ix = (id) => g.keys.indexOf(T + id);
  const { piece, main } = networkPieces(g);
  assert.equal(piece[ix("root")], main);
  assert.deepEqual([ix("lonely"), ix("i0"), ix("i1")].map((i) => piece[i] === main), [false, false, false]);
  assert.equal(piece[ix("i0")], piece[ix("i1")], "the island is one piece");
  const xy = networkLayout(g);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  g.names.forEach((_, i) => { if (piece[i] === main) { x0 = Math.min(x0, xy[2 * i]); x1 = Math.max(x1, xy[2 * i]); y0 = Math.min(y0, xy[2 * i + 1]); y1 = Math.max(y1, xy[2 * i + 1]); } });
  for (const id of ["lonely", "i0", "i1"]) {
    const x = xy[2 * ix(id)], y = xy[2 * ix(id) + 1];
    assert.ok(y > y1, `${id} under the main picture`);
    assert.ok(y - y1 < (y1 - y0) / 2, `${id} close under it: ${(y - y1).toFixed(0)} below a picture ${(y1 - y0).toFixed(0)} high`);
    assert.ok(x >= x0 && x <= x0 + Math.max(x1 - x0, 1) * 1.5, `${id} within its width`);
  }
  const d = (a, b) => Math.hypot(xy[2 * ix(a)] - xy[2 * ix(b)], xy[2 * ix(a) + 1] - xy[2 * ix(b) + 1]);
  assert.ok(d("i0", "i1") < d("i0", "lonely") || xy[2 * ix("lonely")] > xy[2 * ix("i1")], "the island first, then the one on its own");
  // Nothing linked at all: rows from the middle, none on the same spot.
  const none = { ...g, edges: new Uint32Array(0), degree: new Uint32Array(g.names.length) };
  assert.equal(networkPieces(none).main, -1);
  const flat = networkLayout(none);
  assert.equal(new Set(g.names.map((_, i) => `${flat[2 * i]},${flat[2 * i + 1]}`)).size, g.names.length);
});

test("colours: what needs attention, status, module, last changed", () => {
  const health = networkColours(graph, "health");
  assert.equal(health.category[at("lonely")], 2);
  assert.deepEqual(health.counts, [graph.names.length - 1, 0, 1]);
  assert.deepEqual(networkColours(graph, "status").counts, [graph.names.length - 2, 1, 1]); // the class has no status
  assert.deepEqual(networkColours(graph, "module").counts, [14, 14]);
  const changed = networkColours(graph, "changed", { today: "2026-12-07" });
  assert.equal(changed.category[at("a3")], 0);
  assert.equal(changed.category[at("b3")], 2);
  assert.equal(changed.category[at("a4")], 3);
});

test("what the website keeps: page addresses, rounded positions, no keys", () => {
  const xy = networkLayout(graph);
  const data = networkData(graph, xy, { [T + "root"]: "c/root.html" });
  assert.equal(data.keys, undefined);
  assert.equal(data.urls[at("root")], "c/root.html");
  assert.equal(data.urls[at("a1")], "");
  assert.equal(data.xy.length, 2 * graph.names.length);
  assert.ok(data.xy.every((v) => Math.round(v * 10) === v * 10 || Math.abs(Math.round(v * 10) - v * 10) < 1e-6));
  assert.deepEqual(networkColours(data, "health").counts, networkColours(graph, "health").counts, "the view colours the website's data");
  assert.doesNotThrow(() => JSON.stringify(data));
});
