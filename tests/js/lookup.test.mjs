import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { lookupSources, nameDistance, suggestLocal, lookupOutside, matchesOf, mappingPlan, MATCH_KINDS } from "../../src/termloom/editor/lookup.js";

const BASE = "https://example.org/t/";
const SCHEMA = "https://schema.org/";
const SKOS = "http://www.w3.org/2004/02/skos/core#";
const settings = {
  baseIri: BASE, ontologyNs: BASE + "ontology/", languages: ["en"], defaultLanguage: "en",
  prefixes: { t: BASE, skos: SKOS, schema: SCHEMA },
  statuses: { draft: "http://purl.org/adms/status/UnderDevelopment" },
  modules: [{ id: "fleet", title: "Fleet", path: "vocab/fleet" }],
  datatypeNames: {}, datatypeChoices: [],
  external: [{ prefix: "schema", namespace: SCHEMA, title: "Schema.org" }, { prefix: "empty", namespace: "https://e.example/", title: "Empty" }],
  lookups: { wikidata: false, vocabularies: [] },
};
const P = `@prefix skos: <${SKOS}> .\n@prefix t: <${BASE}> .\n@prefix schema: <${SCHEMA}> .\n`;
const files = {
  "vocab/fleet/delivery-note.ttl": P + 't:delivery-note a skos:Concept ; skos:prefLabel "Delivery note"@en ; skos:inScheme t:fleet ; skos:closeMatch schema:ParcelDelivery ; skos:note "keep me"@en .\n',
  "vocab/fleet/vehicle.ttl": P + 't:vehicle a skos:Concept ; skos:prefLabel "Vehicles"@en ; skos:inScheme t:fleet .\n',
};
const setup = (s = settings) => {
  const V = new Vocabulary(s, { ...files });
  const O = new Ontology(V);
  O.setExternal({ items: [
    { i: SCHEMA + "Vehicle", k: "class", l: "Vehicle", d: "A device for transport.", s: "schema" },
    { i: SCHEMA + "ParcelDelivery", k: "class", l: "ParcelDelivery", s: "schema" },
    { i: SCHEMA + "DeliveryEvent", k: "class", l: "DeliveryEvent", s: "schema" },
    { i: SCHEMA + "name", k: "property", l: "name", s: "schema" },
  ] });
  return { V, O };
};

test("an entry of a code list is found by its code, and its name says which code it has", () => {
  const { O } = setup();
  O.setExternal({ items: [{ i: SCHEMA + "x1", k: "concept", l: "Portable computers", c: "30213100", s: "schema" }] });
  assert.deepEqual(suggestLocal(O, "schema", ["Portable computers"]).map((x) => [x.label, x.id]), [["Portable computers", "30213100"]]);
  assert.deepEqual(O.search("30213100", { kinds: ["concept"] }), [SCHEMA + "x1"]);
});

test("outside services are offered only when the project switched them on", () => {
  const { O } = setup();
  assert.deepEqual(lookupSources(settings, O).map((x) => [x.id, x.outside]), [["schema", false]]); // "empty" has nothing to map to
  const on = { ...settings, lookups: { wikidata: true, vocabularies: [{ title: "YSO", url: "https://finto.fi/rest/v1/", vocab: "yso", lang: "fi" }] } };
  assert.deepEqual(lookupSources(on, O).map((x) => [x.id, x.outside]), [["schema", false], ["wikidata", true], ["skosmos:yso", true]]);
});

test("names are compared loosely: case, plurals, camel case", () => {
  assert.equal(nameDistance("Vehicles", "vehicle"), 0);
  assert.equal(nameDistance("Delivery note", "DeliveryNote"), 0.05);
  assert.ok(nameDistance("Delivery note", "DeliveryEvent") < 1);
  assert.equal(nameDistance("Truck", "Person"), 1);
});

test("suggestions from an external ontology, best first, classes and concepts only", () => {
  const { O } = setup();
  assert.deepEqual(suggestLocal(O, "schema", ["Vehicles"]).map((x) => x.label), ["Vehicle"]);
  assert.deepEqual(suggestLocal(O, "schema", ["Delivery"]).map((x) => x.label), ["DeliveryEvent", "ParcelDelivery"]);
  assert.deepEqual(suggestLocal(O, "schema", ["name"]), []); // a property
});

test("Wikidata and Skosmos answers are read", async () => {
  const answers = {
    "https://www.wikidata.org/w/api.php": { search: [{ id: "Q42889", concepturi: "http://www.wikidata.org/entity/Q42889", label: "vehicle", description: "mobile machine that transports people or cargo" }] },
    "https://finto.fi/rest/v1/yso/search": { results: [{ uri: "http://www.yso.fi/onto/yso/p1", prefLabel: "ajoneuvot" }] },
    "https://finto.fi/rest/v1/yso/data": { graph: [{ uri: "http://www.yso.fi/onto/yso/p1", "skos:definition": [{ lang: "fi", value: "Kulkuneuvo." }] }] },
  };
  const asked = [];
  const fake = async (url) => { asked.push(url); return { ok: true, json: async () => answers[url.split("?")[0]] }; };
  const wd = await lookupOutside({ kind: "wikidata" }, "Vehicle", "en", fake);
  assert.deepEqual(wd.map((x) => [x.iri, x.label, x.description]), [["http://www.wikidata.org/entity/Q42889", "vehicle", "mobile machine that transports people or cargo"]]);
  assert.match(asked[0], /search=Vehicle&?/);
  const ys = await lookupOutside({ kind: "skosmos", title: "YSO", url: "https://finto.fi/rest/v1/", vocab: "yso", lang: "fi" }, "ajoneuvo", "en", fake);
  assert.deepEqual(ys.map((x) => [x.iri, x.label, x.description]), [["http://www.yso.fi/onto/yso/p1", "ajoneuvot", "Kulkuneuvo."]]);
  assert.match(asked[1], /query=ajoneuvo\*&lang=fi/);
});

test("mapping adds and removes links and keeps the rest of the term", () => {
  const { V } = setup();
  const exact = MATCH_KINDS[0].iri;
  assert.deepEqual(matchesOf(V, BASE + "delivery-note"), [{ kind: SKOS + "closeMatch", target: SCHEMA + "ParcelDelivery" }]);
  const plan = mappingPlan(V, [{ term: BASE + "vehicle", kind: exact, target: SCHEMA + "Vehicle" }, { term: BASE + "vehicle", kind: exact, target: SCHEMA + "Vehicle" }],
    [{ term: BASE + "delivery-note", kind: SKOS + "closeMatch", target: SCHEMA + "ParcelDelivery" }]);
  assert.deepEqual(plan.changes.map((c) => c.path).sort(), ["vocab/fleet/delivery-note.ttl", "vocab/fleet/vehicle.ttl"]);
  const vehicle = plan.changes.find((c) => c.path.endsWith("vehicle.ttl")).text;
  assert.equal(vehicle.match(/schema:Vehicle/g).length, 1);
  assert.match(vehicle, /skos:exactMatch schema:Vehicle/);
  const note = plan.changes.find((c) => c.path.endsWith("delivery-note.ttl")).text;
  assert.doesNotMatch(note, /closeMatch/);
  assert.match(note, /keep me/);
  assert.deepEqual(mappingPlan(V, [{ term: BASE + "delivery-note", kind: SKOS + "closeMatch", target: SCHEMA + "ParcelDelivery" }]).changes, []);
});
