import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "../../src/termloom/editor/turtle.js";
import { Graph } from "../../src/termloom/editor/store.js";
import { reviewCards } from "../../src/termloom/editor/reviewcards.js";

const TTL = `@prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix dcterms: <http://purl.org/dc/terms/> .
@prefix t: <https://e.org/> . @prefix o: <https://e.org/o/> . @prefix cmns-av: <https://www.omg.org/spec/Commons/AnnotationVocabulary/> .
t:unit a skos:Concept ; skos:prefLabel "Shipping unit"@en .
t:euro a skos:Concept ; skos:prefLabel "Euro pallet"@en ; skos:broader t:unit ; skos:definition "A pallet of 1200 by 800 mm."@en ;
  cmns-av:usageNote "Count Euro pallets, not\\nloads, for storage costs."@en, "Tel europallets."@nl .
o:Euro a owl:Class ; rdfs:label "Euro pallet"@en ; dcterms:subject t:euro ; rdfs:subClassOf o:Unit ,
  [ a owl:Restriction ; owl:onProperty o:hasLoad ; owl:someValuesFrom owl:Thing ] ; owl:disjointWith o:Box .
o:Unit a owl:Class ; rdfs:label "Shipping unit"@en ; rdfs:subClassOf o:Asset .
o:Asset a owl:Class ; rdfs:label "Asset"@en .
o:Loaded a owl:Class ; rdfs:label "Loaded thing"@en ; rdfs:subClassOf o:Asset .
o:Box a owl:Class ; rdfs:label "Box"@en .
o:hasLoad a owl:ObjectProperty ; rdfs:label "has load"@en ; rdfs:domain o:Loaded .
`;

test("review cards: what follows first, then broader terms, never overlap, the definition", () => {
  const g = new Graph();
  for (const t of parse(TTL).triples) g.add(t);
  const names = { "https://e.org/euro": "Euro pallet", "https://e.org/unit": "Shipping unit", "https://e.org/o/Euro": "Euro pallet",
    "https://e.org/o/Loaded": "Loaded thing", "https://e.org/o/Box": "Box", "https://e.org/o/hasLoad": "has load", "https://e.org/o/Unit": "Shipping unit", "https://e.org/o/Asset": "Asset" };
  const cards = reviewCards(g, ["https://e.org/euro"], { name: (v) => names[v] || v })["https://e.org/euro"];
  assert.deepEqual(cards.map((c) => [c.kind, c.question, c.expect]), [
    ["inferred", "Is every Euro pallet a Loaded thing?", "yes"],
    ["broader", "Is a Euro pallet a kind of Shipping unit?", "yes"],
    ["overlap", "Can something be both a Euro pallet and a Box?", "no"],
    ["definition", "Does the definition say what you mean by Euro pallet?", "yes"],
    ["usage", 'Is this how we use Euro pallet: "Count Euro pallets, not loads, for storage costs."?', "yes"],
  ]);
  assert.deepEqual(cards[0].why.map((w) => w.text), ["Every Euro pallet: has load something.", 'Anything with "has load" is a Loaded thing.']);
  assert.equal(cards[3].text, "A pallet of 1200 by 800 mm.");
});
