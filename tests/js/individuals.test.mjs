import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology, fits } from "../../src/termloom/editor/ontology.js";
import { writable } from "../../src/termloom/editor/bulk.js";

const BASE = "https://example.org/t/";
const ONS = BASE + "ontology/";
const INS = BASE + "id/";
const XSD = "http://www.w3.org/2001/XMLSchema#";
const settings = {
  baseIri: BASE, ontologyNs: ONS, individualsNs: INS, languages: ["en"], defaultLanguage: "en",
  prefixes: { t: BASE, to: ONS, tid: INS, owl: "http://www.w3.org/2002/07/owl#", rdfs: "http://www.w3.org/2000/01/rdf-schema#", xsd: XSD,
    adms: "http://www.w3.org/ns/adms#", admsstatus: "http://purl.org/adms/status/" },
  statuses: { draft: "http://purl.org/adms/status/UnderDevelopment" },
  modules: [{ id: "fleet", path: "vocab/fleet" }],
  datatypeNames: { [XSD + "decimal"]: "number", [XSD + "date"]: "date", [XSD + "string"]: "text" },
};
const P = "@prefix owl: <http://www.w3.org/2002/07/owl#> .\n@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .\n"
  + `@prefix t: <${BASE}> .\n@prefix to: <${ONS}> .\n@prefix tid: <${INS}> .\n`;
const cls = (id, extra = "") => P + `to:${id} a owl:Class ; rdfs:label "${id}"@en ; rdfs:isDefinedBy t:fleet${extra} .\n`;
const files = {
  "vocab/fleet/_ontology/Vehicle.ttl": cls("Vehicle"),
  "vocab/fleet/_ontology/Truck.ttl": cls("Truck", " ; rdfs:subClassOf to:Vehicle"),
  "vocab/fleet/_ontology/Person.ttl": cls("Person", " ; owl:disjointWith to:Vehicle"),
  "vocab/fleet/_ontology/hasDriver.ttl": P + 'to:hasDriver a owl:ObjectProperty ; rdfs:label "has driver"@en ; rdfs:isDefinedBy t:fleet ; rdfs:domain to:Vehicle ; rdfs:range to:Person .\n',
  "vocab/fleet/_ontology/maxLoad.ttl": P + 'to:maxLoad a owl:DatatypeProperty ; rdfs:label "max load"@en ; rdfs:isDefinedBy t:fleet ; rdfs:domain to:Truck ; rdfs:range xsd:decimal .\n',
  "vocab/fleet/_individuals/jan.ttl": P + 'tid:jan a owl:NamedIndividual, to:Person ; rdfs:label "Jan"@en ; rdfs:isDefinedBy t:fleet .\n',
  "vocab/fleet/_individuals/truck-12.ttl": P + 'tid:truck-12 a to:Truck ; rdfs:label "Truck 12"@en ; rdfs:isDefinedBy t:fleet ;\n  to:hasDriver tid:jan ; to:maxLoad 18000.0 ; rdfs:seeAlso <https://example.org/x> .\n',
};
const setup = () => { const V = new Vocabulary(settings, files); return { V, O: new Ontology(V) }; };
const lit = (v, dt = "") => ({ t: "lit", v, lang: "", dt });

test("values are checked with the same patterns as Python (tests/value-cases.json)", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../value-cases.json", import.meta.url)));
  const wrong = cases.filter(([dt, v, ok]) => fits(v, XSD + dt) !== ok);
  assert.deepEqual(wrong, []);
});

test("individuals are found in their namespace, with their classes and members", () => {
  const { O } = setup();
  const truck = O.items.get(INS + "truck-12");
  assert.equal(truck.kind, "individual");
  assert.equal(truck.id, "truck-12");
  assert.deepEqual(truck.types, [ONS + "Truck"]);
  assert.deepEqual(O.individuals("fleet").map((i) => i.id).sort(), ["jan", "truck-12"]);
  assert.deepEqual(O.membersOf(ONS + "Vehicle"), [INS + "truck-12"]); // through Truck
  assert.equal(O.properties().length, 2); // individuals aren't properties
  assert.equal(O.pathFor("fleet", "van-3", "individual"), "vocab/fleet/_individuals/van-3.ttl");
  assert.ok(writable(O.V, "vocab/fleet/_individuals/jan.ttl"));
});

test("an individual's form keeps its file as it was, and writes values", () => {
  const { V, O } = setup();
  const file = V.files.get("vocab/fleet/_individuals/truck-12.ttl");
  const form = O.toForm(INS + "truck-12", file.triples, "fleet");
  assert.equal(form.kind, "individual");
  assert.equal(form.declared, false); // the file doesn't say owl:NamedIndividual, so saving doesn't add it
  assert.deepEqual(form.values.map((x) => x.prop).sort(), ["http://www.w3.org/2000/01/rdf-schema#seeAlso", ONS + "hasDriver", ONS + "maxLoad"]);
  assert.equal(V.write(O.applyForm(file.triples, form), file.prefixes), V.write(file.triples, file.prefixes));
  assert.deepEqual(O.check(form, "truck-12"), []);
  form.values.push({ prop: ONS + "maxLoad", o: lit("heavy") });
  const text = V.write(O.applyForm(file.triples, form), file.prefixes);
  assert.match(text, /to:maxLoad "heavy",\s+18000\.0 \./);
});

test("problems with an individual, as validate finds them", () => {
  const { O } = setup();
  const form = O.newForm("fleet", "individual", { type: ONS + "Truck" });
  form.labels.en = "Odd";
  form.types.push(ONS + "Person", ONS + "Lorry");
  form.values = [
    { prop: ONS + "hasDriver", o: lit("Jan") },
    { prop: ONS + "hasDriver", o: { t: "iri", v: INS + "nobody" } },
    { prop: ONS + "maxLoad", o: lit("heavy") },
    { prop: ONS + "maxLoad", o: lit("12.5", XSD + "decimal") },
    { prop: "", o: null },
  ];
  const messages = O.check(form, "odd").map((p) => `${p.level} ${p.field}: ${p.message}`);
  assert.ok(messages.includes(`error types: Unknown class: to:Lorry`), messages.join("\n"));
  assert.ok(messages.includes("error types: It can't be a Truck and a Person: those never overlap."), messages.join("\n"));
  assert.ok(messages.includes("error value-0: has driver links to things: choose an individual."));
  assert.ok(messages.includes("error value-1: There is no individual tid:nobody."));
  assert.ok(messages.includes('error value-2: The max load is the text "heavy", but should be a number.'));
  assert.ok(!messages.some((m) => m.includes("value-3")));
  assert.ok(messages.includes("error value-4: Choose a property for this value, or remove it."));

  const jan2 = O.newForm("fleet", "individual", { type: ONS + "Person" });
  jan2.labels.en = "Jan two";
  jan2.values = [{ prop: ONS + "maxLoad", o: lit("3", XSD + "integer") }];
  assert.deepEqual(O.check(jan2, "jan2").map((p) => p.message), ["max load is meant for a Truck, and this isn't one."]);
  const none = O.newForm("fleet", "individual");
  none.labels.en = "Loose";
  assert.deepEqual(O.check(none, "jan").map((p) => p.message), [
    'There is already an individual with the identifier "jan".', "Say which class it is a member of."]);
});

test("a new individual gets its own file and IRI", () => {
  const { V, O } = setup();
  const form = O.newForm("fleet", "individual", { type: ONS + "Person" });
  form.labels.en = "Piet";
  const changes = O.fileChanges(null, null, { ...form, iri: O.iriFor("individual", "piet") }, "piet");
  assert.equal(changes[0].path, "vocab/fleet/_individuals/piet.ttl");
  assert.match(changes[0].text, /tid:piet\s+a owl:NamedIndividual,\s+to:Person/);
  assert.match(changes[0].text, /rdfs:isDefinedBy t:fleet/);
  V.setFile(changes[0].path, changes[0].text);
  O.reindex();
  assert.equal(O.items.get(INS + "piet").kind, "individual");
});

test("same as and different from: fields, not values; checked; saved and read back", () => {
  const { V, O } = setup();
  const path = "vocab/fleet/_individuals/jan.ttl";
  const form = O.toForm(INS + "jan", V.files.get(path).triples, "fleet");
  form.sameAs.push("https://example.org/people/jan-de-vries");
  form.differentFrom.push(INS + "truck-12");
  assert.deepEqual(O.check(form, "jan").filter((p) => p.level === "error"), []);
  V.setFile(path, V.write(O.applyForm(V.files.get(path).triples, form), V.files.get(path).prefixes));
  const back = O.toForm(INS + "jan", V.files.get(path).triples, "fleet");
  assert.deepEqual([back.sameAs, back.differentFrom, back.values, back.kept], [["https://example.org/people/jan-de-vries"], [INS + "truck-12"], [], []]);
  back.differentFrom.push("https://example.org/people/jan-de-vries");
  assert.match(O.check(back, "jan").find((p) => p.field === "differentFrom").message, /both the same as this individual and different from it/);
});

test("the term an individual is has its own field, and isn't one of its values", () => {
  const V = new Vocabulary(settings, { ...files,
    "vocab/fleet/_individuals/speedy.ttl": P + 'tid:speedy a owl:NamedIndividual, to:Person ; rdfs:label "Speedy"@en ; rdfs:isDefinedBy t:fleet ;\n  <http://purl.org/dc/terms/subject> t:speedy .\n' });
  const O = new Ontology(V);
  const file = V.files.get("vocab/fleet/_individuals/speedy.ttl");
  const form = O.toForm(INS + "speedy", file.triples, "fleet");
  assert.equal(form.term, BASE + "speedy");
  assert.deepEqual([form.values, form.kept], [[], []]);
  form.term = BASE + "fast";
  const links = O.applyForm(file.triples, form).filter(([, p]) => p.v === "http://purl.org/dc/terms/subject");
  assert.deepEqual(links.map(([, , o]) => o.v), [BASE + "fast"]);
});
