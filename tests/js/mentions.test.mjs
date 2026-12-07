// Unlinked mentions (mentions.js): other terms' names in a definition, linked on the page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { Ontology } from "../../src/termloom/editor/ontology.js";
import { mentionsIn, linkMentions } from "../../src/termloom/editor/mentions.js";
import { entity, pageHtml } from "../../src/termloom/editor/page.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

const T = SETTINGS.baseIri;
const HEAD = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix t: <${T}> .\n`;
const term = (id, label, rest = "") => HEAD + `t:${id} a skos:Concept ; skos:inScheme t:m ; skos:prefLabel "${label}"@en ${rest}.\n`;
const files = {
  "vocab/m/_scheme.ttl": HEAD + 't:m a skos:ConceptScheme ; skos:prefLabel "M"@en .\n',
  "vocab/m/pallet.ttl": term("pallet", "Pallet", '; skos:definition "A flat structure that a forklift or pallet jack lifts, with goods & <boxes> on it; forklifts too."@en '),
  "vocab/m/forklift.ttl": term("forklift", "Forklift"),
  "vocab/m/pallet-jack.ttl": term("pallet-jack", "Pallet jack"),
  "vocab/m/box.ttl": term("box", "Box"),
  "vocab/m/bay.ttl": term("bay", "Bay"),
};

test("the names of other terms in a text: longest first, plurals, not itself, not short words", () => {
  const V = new Vocabulary(SETTINGS, files);
  const O = new Ontology(V);
  const text = "A pallet jack moves pallets; a Forklift lifts them from the bay. Boxes too.";
  const found = mentionsIn(V, O, text, { self: T + "pallet" }).map((m) => [m.iri.slice(T.length), text.slice(m.start, m.end)]);
  assert.deepEqual(found, [["pallet-jack", "pallet jack"], ["forklift", "Forklift"]]); // "pallets" is itself; Bay and Box are short
  assert.equal(linkMentions("a forklift & a forklift", [{ iri: "f", start: 2, end: 10 }, { iri: "f", start: 15, end: 23 }], () => "f.html",
    (s) => s.replace(/&/g, "&amp;")), 'a <a class="mention" href="f.html">forklift</a> &amp; a forklift');
});

test("a page links the terms its definition names", () => {
  const V = new Vocabulary(SETTINGS, files);
  const O = new Ontology(V);
  const html = pageHtml(entity(V, O, T + "pallet"), { V, O, href: (k) => `c/${k.slice(T.length)}.html` });
  const def = html.match(/<p class="definition"[^>]*>(.*?)<\/p>/)[1];
  assert.equal(def, 'A flat structure that a <a class="mention" href="c/forklift.html">forklift</a> or <a class="mention" href="c/pallet-jack.html">pallet jack</a> lifts, with goods &amp; &lt;boxes&gt; on it; forklifts too.');
});
