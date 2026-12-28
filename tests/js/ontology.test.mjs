import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology, classId, propertyId, severalClasses } from "../../src/termloom/editor/ontology.js";

const BASE = "https://example.org/t/";
const ONS = BASE + "ontology/";
const XSD = "http://www.w3.org/2001/XMLSchema#";
const settings = {
  baseIri: BASE, ontologyNs: ONS, languages: ["en", "nl"], defaultLanguage: "en",
  prefixes: { t: BASE, to: ONS, skos: "http://www.w3.org/2004/02/skos/core#", owl: "http://www.w3.org/2002/07/owl#",
    rdfs: "http://www.w3.org/2000/01/rdf-schema#", xsd: XSD, dcterms: "http://purl.org/dc/terms/", adms: "http://www.w3.org/ns/adms#",
    admsstatus: "http://purl.org/adms/status/" },
  statuses: { draft: "http://purl.org/adms/status/UnderDevelopment", approved: "http://purl.org/adms/status/Completed" },
  modules: [{ id: "fleet", path: "vocab/fleet" }, { id: "people", path: "vocab/people" }],
  datatypeNames: { [XSD + "decimal"]: "number" }, datatypeChoices: [[XSD + "decimal", "number"]],
};
const P = "@prefix owl: <http://www.w3.org/2002/07/owl#> .\n@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n"
  + `@prefix t: <${BASE}> .\n@prefix to: <${ONS}> .\n@prefix adms: <http://www.w3.org/ns/adms#> .\n`;
const files = {
  "vocab/fleet/truck.ttl": P + 't:truck a skos:Concept ; skos:prefLabel "Truck"@en, "Vrachtwagen"@nl ; skos:definition "A big car."@en ; skos:inScheme t:fleet .\n',
  "vocab/fleet/_ontology/Vehicle.ttl": P + 'to:Vehicle a owl:Class ; rdfs:label "Vehicle"@en ; rdfs:isDefinedBy t:fleet ; adms:status <http://purl.org/adms/status/Completed> .\n',
  "vocab/people/_ontology/Person.ttl": P + 'to:Person a owl:Class ; rdfs:label "Person"@en ; rdfs:isDefinedBy t:people ; owl:disjointWith to:Vehicle .\n',
  "vocab/fleet/_ontology/hasDriver.ttl": P + 'to:hasDriver a owl:ObjectProperty ; rdfs:label "has driver"@en ; rdfs:isDefinedBy t:fleet ; rdfs:domain to:Vehicle ; rdfs:range to:Person .\n',
};
const setup = () => { const V = new Vocabulary(settings, files); return { V, O: new Ontology(V) }; };

test("identifiers in the usual OWL style, as termloom add-class and add-property", () => {
  assert.equal(classId("Pallet jack"), "PalletJack");
  assert.equal(classId("ünïcode thing"), "UnicodeThing");
  assert.equal(propertyId("has weight"), "hasWeight");
  assert.equal(propertyId("Gross weight"), "grossWeight");
});

test("classes and properties are found, with their modules", () => {
  const { O } = setup();
  assert.deepEqual(O.roots("fleet"), [ONS + "Vehicle"]);
  assert.equal(O.items.get(ONS + "hasDriver").kind, "object");
  assert.equal(O.items.get(ONS + "Person").module, "people");
  assert.equal(O.name(XSD + "decimal"), "number");
});

test("a class that models a term starts with its names, and is written with a new rule", () => {
  const { V, O } = setup();
  const form = O.newForm("fleet", "class", { term: BASE + "truck", parent: ONS + "Vehicle" });
  assert.deepEqual(form.labels, { en: "Truck", nl: "Vrachtwagen" });
  form.rules.push({ prop: ONS + "hasDriver", how: "exactly", n: 1, value: ONS + "Person" });
  const [change] = O.fileChanges(null, null, { ...form, iri: ONS + "Truck" }, "Truck");
  assert.equal(change.path, "vocab/fleet/_ontology/Truck.ttl");
  assert.match(change.text, /owl:onClass to:Person ;\n\s+owl:onProperty to:hasDriver ;\n\s+owl:qualifiedCardinality "1"\^\^xsd:nonNegativeInteger/);
  assert.match(change.text, /dcterms:subject t:truck/);
  V.setFile(change.path, change.text);
  const back = O.toForm(ONS + "Truck", V.files.get(change.path).triples, "fleet");
  assert.deepEqual(back.rules.map(({ orig, ...r }) => r), [{ prop: ONS + "hasDriver", how: "exactly", n: 1, value: ONS + "Person" }]);
  assert.equal(O.describe(back.rules[0].orig.node), "has driver: exactly 1 Person");
});

test("rules with nested expressions can be edited; unchanged, they are saved exactly as written", () => {
  const text = P + 'to:Car a owl:Class ; rdfs:label "Car"@en ; rdfs:isDefinedBy t:fleet ;\n  rdfs:subClassOf [ owl:onProperty to:hasDriver ; owl:allValuesFrom [ owl:complementOf to:Vehicle ] ] .\n';
  const V = new Vocabulary(settings, { ...files, "vocab/fleet/_ontology/Car.ttl": text });
  const O = new Ontology(V);
  const f = V.files.get("vocab/fleet/_ontology/Car.ttl");
  const form = O.toForm(ONS + "Car", f.triples, "fleet");
  const { orig, ...rule } = form.rules[0];
  assert.deepEqual(rule, { prop: ONS + "hasDriver", how: "only", n: 1, value: { t: "not", item: ONS + "Vehicle" } });
  assert.equal(O.expressionText(rule), "hasDriver only not Vehicle");
  form.definitions.en = "A small vehicle.";
  let out = V.write(O.applyForm(f.triples, form), f.prefixes);
  assert.match(out, /owl:allValuesFrom \[\n\s+owl:complementOf to:Vehicle\n\s+\]/, "no 'a owl:Class' added to an unchanged rule");
  form.rules[0].value = ONS + "Person";
  out = V.write(O.applyForm(f.triples, form), f.prefixes);
  assert.match(out, /owl:allValuesFrom to:Person ;\n\s+owl:onProperty to:hasDriver/);
});

test("a full definition: written, read back, and kept exactly when unchanged", () => {
  const { V, O } = setup();
  const form = O.newForm("fleet", "class", { parent: ONS + "Vehicle" });
  form.labels.en = "Driven vehicle";
  form.defined.push(O.parseExpression("Vehicle and (hasDriver some Person)"));
  assert.deepEqual(O.check(form, "DrivenVehicle").filter((p) => p.level === "error"), []);
  const [change] = O.fileChanges(null, null, { ...form, iri: ONS + "DrivenVehicle" }, "DrivenVehicle");
  assert.match(change.text, /owl:equivalentClass \[\n\s+a owl:Class ;\n\s+owl:intersectionOf \(\n?\s*to:Vehicle/);
  V.setFile(change.path, change.text);
  const back = O.toForm(ONS + "DrivenVehicle", V.files.get(change.path).triples, "fleet");
  assert.equal(back.kept.length, 0);
  assert.equal(O.expressionText(back.defined[0]), "Vehicle and (hasDriver some Person)");
  assert.equal(V.write(O.applyForm(V.files.get(change.path).triples, back), V.files.get(change.path).prefixes), change.text);
});

test("names in the text view: identifiers, 'names', prefix:name; mistakes are explained", () => {
  const { O } = setup();
  assert.deepEqual(O.parseExpression("'has driver' some number"), { t: "restriction", prop: ONS + "hasDriver", inverse: false, how: "some", n: 1, value: XSD + "decimal" });
  assert.equal(O.parseExpression("to:Vehicle"), ONS + "Vehicle");
  assert.throws(() => O.parseExpression("Vehicel"), /There is no class or individual 'Vehicel'/);
  assert.equal(O.manchesterName("http://example.com/a b"), "<http://example.com/a b>");
  assert.equal(O.manchesterName(XSD + "decimal"), "xsd:decimal");
});

test("an incomplete expression is explained, and not saved", () => {
  const { O } = setup();
  const form = O.newForm("fleet", "class", { parent: ONS + "Vehicle" });
  form.labels.en = "Odd";
  form.defined.push({ t: "and", items: [ONS + "Vehicle", ""] });
  form.rules.push({ prop: ONS + "hasDriver", how: "some", n: 1, value: { t: "or", items: [XSD + "decimal", ONS + "Person"] } });
  const errors = O.check(form, "Odd").filter((p) => p.level === "error");
  assert.deepEqual(errors.map((p) => [p.field, p.message]), [
    ["rule-0", "has driver links to things, so its value can't be number."],
    ["defined-0", "Choose a class, or remove the empty part."]]);
  assert.ok(!O.formTriples({ ...form, iri: ONS + "Odd" }).some(([, p]) => p.v.endsWith("equivalentClass")));
});

test("the checks explain a class that can never have members", () => {
  const { O } = setup();
  const form = O.newForm("fleet", "class", { parent: ONS + "Vehicle" });
  form.labels.en = "Robot driver";
  form.superclasses.push(ONS + "Person");
  const problems = O.check(form, "RobotDriver");
  assert.deepEqual(problems.filter((p) => p.field === "consistency").map((p) => p.message),
    ["This class can never have members: it is a kind of Person and of Vehicle, which never overlap."]);
  form.superclasses = [ONS + "Vehicle"];
  form.rules.push({ prop: ONS + "hasDriver", how: "some", n: 1, value: ONS + "Vehicle" });
  assert.match(O.check(form, "RobotDriver").find((p) => p.field === "consistency").message,
    /must have at least one Vehicle as has driver, but the values of has driver are always a Person/);
});

test("property chains, same and never-together properties, and never to itself: written and read back", () => {
  const { V, O } = setup();
  const form = O.newForm("fleet", "object");
  form.labels.en = "has grandparent";
  form.definitions.en = "A parent's parent.";
  form.chains.push([ONS + "hasDriver", ONS + "hasDriver"]);
  form.sameProperties.push("https://schema.org/grandparent");
  form.characteristics.irreflexive = true;
  assert.match(O.check(form, "hasGrandparent").find((p) => p.field === "chains").message, /can't use a property that has a chain/);
  form.characteristics.irreflexive = false;
  assert.deepEqual(O.check(form, "hasGrandparent").filter((p) => p.level === "error"), []);
  const [change] = O.fileChanges(null, null, { ...form, iri: ONS + "hasGrandparent" }, "hasGrandparent");
  assert.match(change.text, /owl:propertyChainAxiom \( to:hasDriver to:hasDriver \)/);
  assert.match(change.text, /owl:equivalentProperty <https:\/\/schema.org\/grandparent>/);
  V.setFile(change.path, change.text);
  const back = O.toForm(ONS + "hasGrandparent", V.files.get(change.path).triples, "fleet");
  assert.deepEqual([back.chains, back.sameProperties, back.kept], [[[ONS + "hasDriver", ONS + "hasDriver"]], ["https://schema.org/grandparent"], []]);
  back.characteristics.irreflexive = true;
  back.chains = [];
  assert.match(V.write(O.applyForm(V.files.get(change.path).triples, back), {}), /owl:IrreflexiveProperty/);
  back.disjointProperties.push("https://schema.org/grandparent");
  assert.match(O.check(back, "hasGrandparent").find((p) => p.field === "disjointProperties").message, /both equivalent to this property and disjoint/);
});

test("limits on a kind of value: in rules, and on a value property, checked and read back", () => {
  const { V, O } = setup();
  const form = O.newForm("fleet", "class", { parent: ONS + "Vehicle" });
  form.labels.en = "Heavy vehicle";
  form.definitions.en = "A vehicle with a lot of weight.";
  form.rules.push(O.parseExpression("hasDriver some Person"));
  form.defined.push(O.parseExpression("Vehicle and ('has driver' max 2)"));
  form.rules.push({ prop: ONS + "hasDriver", how: "some", n: 1, value: { t: "facets", base: XSD + "decimal", facets: [{ f: "minInclusive", v: { t: "lit", v: "12a", lang: "", dt: XSD + "decimal" } }] } });
  assert.ok(O.check(form, "HeavyVehicle").some((p) => p.message === '"12a" isn\'t a number.'));
  const p = O.newForm("fleet", "datatype");
  p.labels.en = "plate";
  p.definitions.en = "The registration plate.";
  p.range = XSD + "string";
  p.rangeLimits.push({ f: "maxLength", v: { t: "lit", v: "8", lang: "", dt: XSD + "nonNegativeInteger" } });
  assert.deepEqual(O.check(p, "plate").filter((x) => x.level === "error"), []);
  const [change] = O.fileChanges(null, null, { ...p, iri: ONS + "plate" }, "plate");
  assert.match(change.text, /rdfs:range \[\n\s+a rdfs:Datatype ;\n\s+owl:onDatatype xsd:string ;\n\s+owl:withRestrictions \(\n\s+\[\n\s+xsd:maxLength "8"\^\^xsd:nonNegativeInteger/);
  V.setFile(change.path, change.text);
  const back = O.toForm(ONS + "plate", V.files.get(change.path).triples, "fleet");
  assert.deepEqual([back.range, back.rangeLimits.map((f) => [f.f, f.v.v]), back.kept], [XSD + "string", [["maxLength", "8"]], []]);
  assert.equal(V.write(O.applyForm(V.files.get(change.path).triples, back), V.files.get(change.path).prefixes), change.text);
  back.rangeLimits.push({ f: "minLength", v: { t: "lit", v: "9", lang: "", dt: XSD + "nonNegativeInteger" } });
  assert.match(O.check(back, "plate").find((x) => x.field === "range").message, /lower limit is above the upper limit/);
  assert.equal(O.describe(V.files.get(change.path).triples.find(([s, pr]) => s.v === ONS + "plate" && pr.v.endsWith("range"))[2], undefined, new (O.g.constructor)(V.files.get(change.path).triples)), "xsd:string (at most 8 characters)");
});

test("two domains mean both, so the form warns; a broader class of the other says nothing more", () => {
  const { O } = setup();
  const form = O.newForm("fleet", "object");
  form.labels.en = "insured by";
  const said = (...classes) => { form.domain = classes; return O.check(form, "insuredBy").filter((p) => p.field === "domain").map((p) => [p.level, p.message]); };
  assert.deepEqual(said(ONS + "Vehicle"), []);
  assert.deepEqual(said(ONS + "Vehicle", ONS + "Vehicle"), []);
  assert.deepEqual(said(ONS + "Vehicle", ONS + "Person"), [["warning",
    "Nothing can have this property: it would be both Vehicle and Person, which never overlap. If you mean either of them, choose or make one class that covers them."]]);
  const up = { V: ["V", "Asset"], T: ["T", "V", "Asset"], P: ["P", "Asset"], Q: ["Q"] };
  const k = { up: (c) => up[c], neverOverlap: () => false };
  assert.equal(severalClasses(k, ["V", "T"], String), null); // every T is a V already
  assert.deepEqual(severalClasses(k, ["T", "P"], String), { domain: "Everything that has this property then counts as both T and P.",
    range: "Everything this property links to then counts as both T and P.", fix: "If you mean either of them, choose one class that covers them, such as Asset." });
  assert.match(severalClasses(k, ["T", "P", "Q"], String).domain, /counts as all of T, P and Q\./);
});

test("a property's value must fit its kind", () => {
  const { O } = setup();
  const form = O.newForm("fleet", "object");
  form.labels.en = "weight";
  form.range = XSD + "decimal";
  assert.match(O.check(form, "weight").find((p) => p.field === "range").message, /The range of a relationship is a class/);
  form.kind = "datatype";
  assert.equal(O.check(form, "weight").find((p) => p.field === "range"), undefined);
  assert.match(O.check(form, "hasdriver").find((p) => p.field === "id").message, /differ only in upper\/lower case/);
});

test("approved or used classes can't be deleted; a new unused one can", () => {
  const { O } = setup();
  const official = Object.values(files);
  assert.match(O.deletable(O.items.get(ONS + "Vehicle"), official).reason, /approved in the official ontology/);
  assert.match(O.deletable(O.items.get(ONS + "Person"), official).reason, /refer to "Person": has driver/);
  assert.equal(O.deletable(O.items.get(ONS + "hasDriver"), official).ok, true);
});

test("moving a class to another module keeps its identifier and its rules", () => {
  const { V, O } = setup();
  const item = O.items.get(ONS + "Person");
  const f = { ...V.files.get(item.path), path: item.path, sha: "x" };
  const form = O.toForm(item.iri, f.triples, "people");
  form.module = "fleet";
  const changes = O.fileChanges(item, f, form, item.id);
  assert.deepEqual(changes.map((c) => [c.path, c.text === null]), [["vocab/people/_ontology/Person.ttl", true], ["vocab/fleet/_ontology/Person.ttl", false]]);
  assert.match(changes[1].text, /rdfs:isDefinedBy t:fleet/);
});

test("keys and divisions: lists of names, saved exactly as written when unchanged", () => {
  const { V, O } = setup();
  const form = O.newForm("fleet", "class");
  form.labels.en = "Thing on the road";
  form.definitions.en = "Anything that uses the road.";
  form.divisions.push([ONS + "Vehicle", ONS + "Person"]);
  form.keys.push([ONS + "hasDriver"]);
  assert.deepEqual(O.check(form, "RoadThing").filter((p) => p.level === "error"), []);
  const [change] = O.fileChanges(null, null, { ...form, iri: ONS + "RoadThing" }, "RoadThing");
  assert.match(change.text, /owl:disjointUnionOf \( to:Vehicle to:Person \)/);
  assert.match(change.text, /owl:hasKey \( to:hasDriver \)/);
  V.setFile(change.path, change.text);
  const back = O.toForm(ONS + "RoadThing", V.files.get(change.path).triples, "fleet");
  assert.deepEqual([back.divisions, back.keys, back.kept], [[[ONS + "Vehicle", ONS + "Person"]], [[ONS + "hasDriver"]], []]);
  assert.equal(V.write(O.applyForm(V.files.get(change.path).triples, back), V.files.get(change.path).prefixes), change.text);
  back.divisions[0].pop();
  assert.match(O.check(back, "RoadThing").find((p) => p.field === "division-0").message, /two or more classes/);
});

test("a class, property or individual has sources, as a term has: read, written back the same, and checked", () => {
  const sourceFiles = [{ key: "iso-3833", data: { type: "standard", title: "Road vehicles" }, notes: "" }];
  const own = `${BASE}sources/iso-3833#clause%203.1`;
  const V = new Vocabulary({ ...settings, sourceFiles }, { ...files,
    "vocab/fleet/_ontology/Car.ttl": P + `@prefix dcterms: <http://purl.org/dc/terms/> .\n@prefix cmns-av: <https://www.omg.org/spec/Commons/AnnotationVocabulary/> .\n`
      + `to:Car a owl:Class ; rdfs:label "Car"@en ; rdfs:isDefinedBy t:fleet ; dcterms:source <${own}>, "Fleet handbook"@en, "2024"^^<${XSD}gYear> ; cmns-av:directSource <https://example.org/cars> .\n` });
  const O = new Ontology(V), f = V.files.get("vocab/fleet/_ontology/Car.ttl"), item = O.items.get(ONS + "Car");
  const form = O.toForm(item.iri, f.triples, "fleet");
  assert.deepEqual(form.sources, [{ value: "@iso-3833, clause 3.1", iri: true, lang: "" }, { value: "Fleet handbook", iri: false, lang: "en" }]);
  assert.deepEqual(form.quotedFrom.map((x) => x.value), ["https://example.org/cars"]);
  assert.deepEqual(form.kept.map((k) => k.p), ["http://purl.org/dc/terms/source"]); // a year is no text: kept as it is
  const same = V.write(f.triples, f.prefixes);
  assert.equal(O.fileChanges(item, f, form, "Car")[0].text, same);
  form.sources = [{ value: "@iso-3834", iri: true, lang: "" }, { value: "", iri: false, lang: "" }];
  assert.deepEqual(O.check(form, "Car").filter((x) => x.field === "sources").map((x) => x.rule), ["source-unknown"]);
  const text = O.fileChanges(item, f, form, "Car")[0].text;
  assert.match(text, /sources\/iso-3834>/);
  assert.doesNotMatch(text, /iso-3833|Fleet handbook/);
  for (const [kind, id] of [["object", "ownedBy"], ["individual", "my-car"]]) {
    const made = { ...O.newForm("fleet", kind), labels: { en: id }, sources: [{ value: "@iso-3833", iri: true, lang: "" }], iri: O.iriFor(kind, id) };
    assert.match(O.fileChanges(null, null, made, id)[0].text, /dcterms:source/);
    const back = O.toForm(made.iri, O.applyForm([], made), "fleet");
    assert.deepEqual([back.sources.length, back.values.length, back.kept.length], [1, 0, 0], kind);
  }
});

test("a foundation: everyday words, the way up, and no far guesses", () => {
  const { O } = setup();
  const X = "https://up.example/";
  const c = (id, l, p, more = {}) => ({ i: X + id, k: "class", l, p: p ? [X + p] : [], s: "up", ...more });
  O.setExternal({ items: [c("e", "entity"), c("m", "material entity", "e"), c("a", "Material Artifact", "m", { d: "(Elucidation) A thing with a delay in it." }),
    c("o", "Commercial Organization", "m", { a: ["Trader"] }), c("r", "Radio Relay", "a"), c("x", "Loop", "y"), c("y", "Loop 2", "x")],
  start: [["Things", [X + "a"]]], plain: { [X + "a"]: "Something made." }, words: { [X + "o"]: ["company"] } });
  const names = (q) => O.search(q, { kinds: ["class"] }).map((v) => O.name(v));
  assert.deepEqual(names("company"), ["Commercial Organization"]);
  assert.deepEqual(names("trader"), ["Commercial Organization"]);
  assert.deepEqual(names("delay"), ["Material Artifact"]); // in its definition; not Radio Relay
  assert.deepEqual(names("material"), ["material entity", "Material Artifact"]);
  assert.deepEqual(names("comercial"), ["Commercial Organization"]); // a typo later in the word
  assert.deepEqual(names("vehicle"), ["Vehicle"]); // the project's own
  assert.deepEqual(O.wayUp(X + "a"), ["material entity", "entity"]);
  assert.deepEqual(O.wayUp(X + "x"), ["Loop 2"]); // a loop ends
  assert.equal(O.externalMeaning(X + "a"), "Something made.");
  O.setExternal({ items: [c("a", "Material Artifact", "", { d: "(Elucidation) A thing." })] });
  assert.equal(O.externalMeaning(X + "a"), "A thing.");
  assert.deepEqual(O.starts, []);
});
