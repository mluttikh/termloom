// Readiness for data and AI (aiready.js): the abbreviation rule, and the Ready for AI facet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { checkProject } from "../../src/termloom/editor/checks.js";
import { abbreviations, rubricOf, ALLOWED } from "../../src/termloom/editor/aiready.js";
import { facetRows, filterRows, queues } from "../../src/termloom/editor/facets.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

test("abbreviations: acronyms, short forms with a dot, and well-known short words", () => {
  assert.deepEqual(abbreviations("SKU price"), ["SKU"]);
  assert.deepEqual(abbreviations("Order qty"), ["qty"]);
  assert.deepEqual(abbreviations("Qty. ordered"), ["Qty"]);
  assert.deepEqual(abbreviations("ETA (port)"), ["ETA"]);
  assert.deepEqual(abbreviations("B2B customer"), ["B2B"]);
  // What isn't one: ordinary words, capitals at the start, hyphens, a single letter, numbers, proper names.
  for (const name of ["Proof of delivery", "Cross-dock", "Twenty-foot container", "Vitamin A", "Plan B", "Route 66",
    "McDonald's franchise", "Number of pallets", "Desk", "No smoking area", "The Netherlands", "Max weight", "iPhone case"]) {
    assert.deepEqual(abbreviations(name), [], name);
  }
  // Known to the vocabulary (or allowed): fine.
  assert.deepEqual(abbreviations("SKU price", (w) => w === "SKU"), []);
  assert.ok(rubricOf({}).allow.includes("ID") && ALLOWED.includes("VAT"));
  assert.deepEqual(abbreviations("Customer ID", (w) => rubricOf({}).allow.includes(w)), []);
});

test("the rubric: all checks unless ontology.yaml names some, in a fixed order", () => {
  assert.deepEqual(rubricOf({ readinessAI: { checks: ["approved", "definition"], minimum: 80, allow: ["SKU"] } }),
    { checks: ["definition", "approved"], minimum: 80, allow: [...ALLOWED, "SKU"] });
  assert.equal(rubricOf({}).checks.length, 11);
  assert.ok(!rubricOf({}).checks.includes("expert"));
});

const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix t: <${SETTINGS.baseIri}> . @prefix to: <${SETTINGS.ontologyNs}> .
@prefix adms: <http://www.w3.org/ns/adms#> . @prefix st: <http://purl.org/adms/status/> .\n`;
const term = (id, rest) => HEAD + `t:${id} a skos:Concept ; skos:inScheme t:m ; ${rest} .\n`;
const settings = { ...SETTINGS, modules: [{ id: "m", path: "vocab/m", steward: "@owner" }] };
const files = {
  "vocab/m/_scheme.ttl": HEAD + 't:m a skos:ConceptScheme ; skos:prefLabel "M"@en .\n',
  "vocab/m/unit.ttl": term("unit", 'skos:prefLabel "Unit"@en ; skos:definition "A thing that is moved."@en ; skos:topConceptOf t:m ; adms:status st:Completed'),
  "vocab/m/sku.ttl": term("sku", 'skos:prefLabel "SKU"@en ; skos:definition "A kind of stock."@en ; skos:broader t:unit ; adms:status st:Completed'),
  "vocab/m/_ontology/weight.ttl": HEAD + 'to:weight a owl:DatatypeProperty ; rdfs:label "weight"@en ; rdfs:isDefinedBy t:m ; skos:definition "How heavy."@en ; adms:status st:Completed .\n',
};

test("the Ready for AI facet: the checks each misses, and a queue of what isn't ready", () => {
  const V = new Vocabulary(settings, files);
  const O = new Ontology(V);
  const { issues, ai } = checkProject({ settings, files });
  assert.deepEqual(ai.entities, { [SETTINGS.baseIri + "sku"]: ["names"], [SETTINGS.ontologyNs + "weight"]: ["datatype"] });
  assert.deepEqual(ai.branches, { [SETTINGS.baseIri + "unit"]: 1 });
  const rows = facetRows(V, O, { issues, ai });
  assert.deepEqual(filterRows(rows, { ready: ["ready"] }).map((r) => r.name), ["Unit"]);
  assert.deepEqual(filterRows(rows, { ready: ["names"] }).map((r) => r.name), ["SKU"]);
  assert.equal(queues(rows).queues.find((q) => q.id === "ai").count, 2);
  // Without the engine's answer (yet), no row has a value.
  assert.equal(filterRows(facetRows(V, O, { issues }), { ready: ["ready"] }).length, 0);
});

test("disambiguated, clean-text and guidance: set apart from a term of the same name, texts about the business, module guidance", () => {
  const CMNS = "https://www.omg.org/spec/Commons/AnnotationVocabulary/";
  const s = { ...settings, prefixes: { ...settings.prefixes, "cmns-av": CMNS } };
  const H = `@prefix cmns-av: <${CMNS}> .\n`;
  const more = {
    ...files,
    "vocab/m/container.ttl": term("container", 'skos:prefLabel "Shipping container"@en ; skos:definition "A steel box for goods at sea."@en ; skos:topConceptOf t:m ; adms:status st:Completed'),
    "vocab/m/containers.ttl": H + term("containers", 'skos:prefLabel "Containers, shipping"@en ; skos:definition "Boxes we ship goods in."@en ; skos:topConceptOf t:m ; adms:status st:Completed ; cmns-av:usageNote "Use Containers, shipping, not Shipping container, for packaging, because it counts all boxes."@en'),
    "vocab/m/crate.ttl": H + term("crate", 'skos:prefLabel "Crate"@en ; skos:definition "A wooden box. TODO"@en ; skos:topConceptOf t:m ; adms:status st:Completed'),
  };
  const { ai } = checkProject({ settings: s, files: more });
  // "Shipping container" and "Containers, shipping" have the same words: the one that names the other passes.
  assert.deepEqual(ai.entities[SETTINGS.baseIri + "container"], ["disambiguated"]);
  assert.equal(ai.entities[SETTINGS.baseIri + "containers"], undefined);
  assert.deepEqual(ai.entities[SETTINGS.baseIri + "crate"], ["clean-text"]);
  assert.deepEqual(ai.modules.m.gaps.guidance, 1);
  assert.deepEqual(ai.modules.m.items.guidance, ["no guidance yet"]);
  assert.ok(ai.checks.find((c) => c.key === "guidance").module);
  // With guidance, the module passes; its check counts once in the score.
  more["vocab/m/_scheme.ttl"] = H + HEAD + 't:m a skos:ConceptScheme ; skos:prefLabel "M"@en ; cmns-av:usageNote "## Covers\\nThings we move."@en .\n';
  const after = checkProject({ settings: s, files: more }).ai;
  assert.equal(after.modules.m.gaps.guidance, 0);
  assert.equal(after.modules.m.passed, ai.modules.m.passed + 1);
});
