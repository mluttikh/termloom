// A class has the definition of its term, unless it says that it has its own (follow.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { makeEdits } from "../../src/termloom/editor/scriptedits.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

const T = SETTINGS.baseIri, OT = SETTINGS.ontologyNs;
const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix t: <${T}> . @prefix to: <${OT}> .
@prefix cmns-av: <https://www.omg.org/spec/Commons/AnnotationVocabulary/> . @prefix dcterms: <http://purl.org/dc/terms/> .\n`;
const OLD = "A flat structure.", NEW = "A flat platform for goods.", CLASS = "vocab/m/_ontology/Pallet.ttl";
const setup = (definition, more = "") => new Vocabulary(SETTINGS, {
  "vocab/m/_scheme.ttl": HEAD + 't:m a skos:ConceptScheme ; skos:prefLabel "M"@en .\n',
  "vocab/m/pallet.ttl": HEAD + `t:pallet a skos:Concept ; skos:inScheme t:m ; skos:prefLabel "Pallet"@en ; skos:definition "${OLD}"@en, "Een plat ding."@nl .\n`,
  [CLASS]: HEAD + `to:Pallet a owl:Class ; rdfs:isDefinedBy t:m ; rdfs:label "Pallet"@en ; dcterms:subject t:pallet ; skos:definition ${definition} ${more} .\n`,
});
const set = (V) => makeEdits(V, [{ edit: "setText", term: T + "pallet", field: "definition", lang: "en", to: NEW }]).changes;

test("the class changes with its term, in that language only", () => {
  const changes = set(setup(`"${OLD}"@en, "Een plat ding."@nl`));
  assert.deepEqual(changes.map((c) => c.path), ["vocab/m/pallet.ttl", CLASS]);
  assert.match(changes[1].text, new RegExp(NEW));
  assert.match(changes[1].text, /Een plat ding/);
  assert.doesNotMatch(changes[1].text, /flat structure/);
});

test("a class with a definition of its own, or that differed already, stays as it is", () => {
  assert.equal(set(setup(`"${OLD}"@en`, "; cmns-av:adaptedFrom t:pallet")).length, 1);
  assert.equal(set(setup('"Something else."@en')).length, 1);
});

test("the term's form changes the class too; another field doesn't", () => {
  const V = setup(`"${OLD}"@en`), t = V.terms.get(T + "pallet"), file = { ...V.files.get(t.path), path: t.path };
  const form = V.toForm(t.iri, file.triples, t.module);
  assert.equal(V.saveChanges({ ...form, definitions: { ...form.definitions, en: NEW } }, { id: t.id, file }).length, 2);
  assert.equal(V.saveChanges({ ...form, synonyms: { en: ["skid"] } }, { id: t.id, file }).length, 1);
});

test("the class's form keeps, writes and drops the mark", () => {
  const V = setup(`"${OLD}"@en`), O = new Ontology(V), item = O.items.get(OT + "Pallet"), file = V.files.get(CLASS);
  const form = O.toForm(item.iri, file.triples, item.module);
  assert.equal(form.ownDefinition, false);
  const text = (f) => O.fileChanges(item, file, O.tidy(f), item.id)[0].text;
  assert.doesNotMatch(text(form), /adaptedFrom/);
  const own = text({ ...form, ownDefinition: true, definitions: { en: "A more precise one." } });
  assert.match(own, /cmns-av:adaptedFrom t:pallet/);
  assert.doesNotMatch(text({ ...form, ownDefinition: true }), /adaptedFrom/); // the same after all
  V.setFile(CLASS, own);
  const again = new Ontology(V).toForm(item.iri, V.files.get(CLASS).triples, item.module);
  assert.equal(again.ownDefinition, true);
  assert.deepEqual(again.kept, []);
});
