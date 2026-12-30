// A word that is a term and a class: its two forms, and the one change that saves both (word.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { setState } from "../../src/termloom/editor/state.js";
import { sameWord, wordChanges } from "../../src/termloom/editor/word.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

const T = SETTINGS.baseIri, OT = SETTINGS.ontologyNs;
const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix t: <${T}> . @prefix to: <${OT}> . @prefix dcterms: <http://purl.org/dc/terms/> .\n`;
const TERM = "vocab/m/pallet.ttl", CLASS = "vocab/m/_ontology/Pallet.ttl", STEEL = "vocab/m/_ontology/Steel.ttl";
function setup() {
  const V = new Vocabulary(SETTINGS, {
    "vocab/m/_scheme.ttl": HEAD + 't:m a skos:ConceptScheme ; skos:prefLabel "M"@en .\n',
    [TERM]: HEAD + 't:pallet a skos:Concept ; skos:inScheme t:m ; skos:prefLabel "Pallet"@en ; skos:definition "Old."@en .\n',
    [CLASS]: HEAD + 'to:Pallet a owl:Class ; rdfs:isDefinedBy t:m ; rdfs:label "Pallet"@en ; dcterms:subject t:pallet ; skos:definition "Old."@en .\n',
    [STEEL]: HEAD + 'to:Steel a owl:Class ; rdfs:isDefinedBy t:m ; rdfs:label "Steel pallet"@en ; skos:definition "Of steel."@en .\n',
  });
  const O = new Ontology(V);
  setState({ S: SETTINGS, V, O, parked: [], editor: null });
  const file = (path) => ({ ...V.files.get(path), path });
  const term = (form) => ({ kind: "term", form, id: "pallet", file: file(TERM), changes: (x, f) => V.saveChanges(f, { id: x.id, file: x.file }) });
  const cls = (v, path) => { const form = O.toForm(v, V.files.get(path).triples, "m"); return { kind: "class", onto: true, form, original: structuredClone(form), id: v.split(/[/#]/).pop(), file: file(path),
    changes: (x, f) => O.fileChanges(O.items.get(f.iri), x.file, O.tidy(f), x.id) }; };
  return { V, O, term, cls, pallet: () => V.toForm(T + "pallet", V.files.get(TERM).triples, "m") };
}

test("both forms in one change: the class has the new texts of the term and its own change", () => {
  const { term, cls, pallet } = setup();
  const t = term({ ...pallet(), labels: { en: "Load pallet" }, definitions: { en: "New." } }), c = cls(OT + "Pallet", CLASS);
  setState({ parked: [t], editor: c });
  c.form.comments = { en: "Counted once." };
  const changes = wordChanges([c, t]);
  assert.deepEqual(changes.map((x) => x.path), [TERM, CLASS]);
  for (const words of [/Load pallet/, /New\./, /Counted once/]) assert.match(changes[1].text, words);
  assert.deepEqual([c.original.labels.en, c.original.definitions.en], ["Load pallet", "New."]); // following isn't a change of its own
});

test("a definition of its own that was made in the form stays, also when it was the term's old text", () => {
  const { term, cls, pallet } = setup();
  const t = term({ ...pallet(), definitions: { en: "New." } }), c = cls(OT + "Pallet", CLASS);
  setState({ parked: [t], editor: c });
  c.form.ownDefinition = true;
  const text = wordChanges([t, c])[1].text;
  assert.match(text, /"Old\."/);
  assert.match(text, /adaptedFrom>? t:pallet/);
});

test("a term made for a class that has changes too: one file for the class, with the link and the change", () => {
  const { V, term, cls } = setup();
  const made = { ...term({ ...V.newForm("m"), forClass: OT + "Steel", labels: { en: "Steel pallet" } }), id: "steel" }, c = cls(OT + "Steel", STEEL);
  c.form.comments = { en: "Heavy." };
  setState({ parked: [c], editor: made });
  const changes = wordChanges([made, c]);
  assert.deepEqual(changes.map((x) => x.path), ["vocab/m/steel.ttl", STEEL]);
  assert.match(changes[1].text, /subject t:steel/);
  assert.match(changes[1].text, /Heavy/);
});

test("which addresses are views of one word", () => {
  const { V } = setup();
  for (const [a, b] of [["term=pallet&edit", "class=Pallet"], ["class=Pallet", "term=pallet&edit"], ["class=Steel", "noterm=Steel"], ["noterm=Steel", "new=m&for=Steel"], ["newclass=m&term=pallet", "term=pallet"]]) assert.ok(sameWord(a, b), `${a} ${b}`);
  for (const [a, b] of [["term=pallet", "class=Steel"], ["term=pallet", "module=m"], ["newclass=m", "newclass=m"], ["", ""]]) assert.ok(!sameWord(a, b), `${a} ${b}`);
  const text = V.files.get(CLASS).text;
  V.setFile(CLASS, null);
  V.setFile(TERM, `${V.files.get(TERM).text}\n${text}`);
  assert.ok(!sameWord("term=pallet", "class=Pallet")); // one file: the editor asks, as for any other page
});
