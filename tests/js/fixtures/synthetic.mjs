// A synthetic termloom project of any size, for benchmarks and performance budgets (tests/js/perf.test.mjs,
// scripts/bench.mjs). Deterministic: the same sizes always give the same files. It has what makes the
// editor's checks work: a term hierarchy, a class hierarchy with rules (some, only, at most), classes that
// never overlap, relationships with domains and ranges, a property with at most one value, and a class
// that can never have members.

const BASE = "https://example.org/t/";
const ONS = BASE + "ontology/";

export const SETTINGS = {
  baseIri: BASE, ontologyNs: ONS, individualsNs: BASE + "id/", languages: ["en", "nl"], defaultLanguage: "en",
  prefixes: {
    t: BASE, to: ONS, owl: "http://www.w3.org/2002/07/owl#", rdfs: "http://www.w3.org/2000/01/rdf-schema#",
    skos: "http://www.w3.org/2004/02/skos/core#", xsd: "http://www.w3.org/2001/XMLSchema#",
    adms: "http://www.w3.org/ns/adms#", admsstatus: "http://purl.org/adms/status/",
  },
  statuses: { draft: "http://purl.org/adms/status/UnderDevelopment", approved: "http://purl.org/adms/status/Completed", deprecated: "http://purl.org/adms/status/Deprecated" },
  modules: [{ id: "m", path: "vocab/m" }],
  datatypeNames: { "http://www.w3.org/2001/XMLSchema#string": "text" },
};

const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix adms: <http://www.w3.org/ns/adms#> .
@prefix admsstatus: <http://purl.org/adms/status/> .
@prefix t: <${BASE}> .
@prefix to: <${ONS}> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

`;

/** {path: text} for `terms` SKOS concepts, `classes` OWL classes and `properties` object properties. */
export function syntheticFiles(terms, classes, properties) {
  const files = { "vocab/m/_scheme.ttl": HEAD + `t:m a skos:ConceptScheme ;\n    skos:prefLabel "M"@en .\n` };
  for (let i = 0; i < terms; i++) {
    files[`vocab/m/t${i}.ttl`] = HEAD + `t:t${i} a skos:Concept ;\n    skos:inScheme t:m ;\n`
      + `    skos:prefLabel "term number ${i}"@en, "term nummer ${i}"@nl ;\n`
      + `    skos:definition "A definition of term ${i}, long enough to look like a real one."@en ;\n`
      + `    adms:status admsstatus:${i % 3 ? "Completed" : "UnderDevelopment"} ;\n`
      + `    ${i ? `skos:broader t:t${Math.floor((i - 1) / 4)}` : "skos:topConceptOf t:m"} .\n`;
  }
  for (let i = 0; i < classes; i++) {
    const extra = [];
    if (i) extra.push(`rdfs:subClassOf to:C${Math.floor((i - 1) / 5)}`);
    if (i % 7 === 3 && properties) extra.push(`rdfs:subClassOf [ a owl:Restriction ;\n        owl:onProperty to:p${i % properties} ;\n        owl:someValuesFrom to:C${(i * 13) % classes} ]`);
    if (i % 11 === 5 && properties) extra.push(`rdfs:subClassOf [ a owl:Restriction ;\n        owl:onProperty to:p${(i + 1) % properties} ;\n        owl:maxCardinality 2 ]`);
    if (i % 5 === 2 && i + 1 < classes) extra.push(`owl:disjointWith to:C${i + 1}`);
    if (i === classes - 1 && classes > 3) extra.push("rdfs:subClassOf to:C2, to:C3"); // can never have members
    files[`vocab/m/_ontology/C${i}.ttl`] = HEAD + `to:C${i} a owl:Class ;\n    rdfs:label "Class ${i}"@en ;\n    rdfs:isDefinedBy t:m ;\n`
      + `    skos:definition "Class number ${i}."@en ;\n    adms:status admsstatus:Completed`
      + extra.map((x) => ` ;\n    ${x}`).join("") + " .\n";
  }
  for (let i = 0; i < properties; i++) {
    files[`vocab/m/_ontology/p${i}.ttl`] = HEAD + `to:p${i} a owl:ObjectProperty${i % 9 === 4 ? ", owl:FunctionalProperty" : ""} ;\n`
      + `    rdfs:label "property ${i}"@en ;\n    rdfs:isDefinedBy t:m ;\n    skos:definition "Property number ${i}."@en ;\n`
      + `    rdfs:domain to:C${(i * 7) % classes} ;\n    rdfs:range to:C${(i * 11) % classes} .\n`;
  }
  return files;
}

export const SIZES = { small: [500, 200, 100], medium: [5000, 2000, 1000], large: [20000, 8000, 3000], huge: [50000, 20000, 6000] };
