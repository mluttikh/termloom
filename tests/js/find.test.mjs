// The Finder's matching (find.js): names, other names, identifiers and definitions, with room for a typo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Query, normalize, within, rank, reason } from "../../src/termloom/editor/find.js";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { SETTINGS } from "./fixtures/synthetic.mjs";

test("typos within reach are forgiven, others not", () => {
  assert.ok(within("pallet", "palet", 1));
  assert.ok(within("pallet", "plalet", 1)); // two letters swapped
  assert.ok(!within("pallet", "pellat", 1));
  assert.ok(within("warehouse", "warehosue", 2));
  assert.equal(normalize("Réception Ångström"), "reception angstrom");
});

const candidates = [
  ["pallet", ["Pallet", "Palette", "skid"], "pallet", "A flat structure that supports goods so a forklift can lift them."],
  ["euro", ["Euro pallet"], "euro-pallet", "A pallet of 1200 by 800 mm."],
  ["dock", ["Loading dock"], "loading-dock", "Where trucks are loaded."],
  ["rec", ["Réception"], "reception", ""],
];
const names = Object.fromEntries(candidates.map(([k, n]) => [k, n[0]]));
const find = (q, limit = 30) => rank(q, candidates, (k) => names[k], limit).map((x) => [x.key, x.tier, reason(x)]);

test("hits come in tiers: the name, its start, word starts, inside a name, identifier, typos, definition", () => {
  assert.deepEqual(find("pallet"), [["pallet", 0, ""], ["euro", 2, ""]]);
  assert.deepEqual(find("pal"), [["pallet", 1, ""], ["euro", 2, ""]]);
  assert.deepEqual(find("load do"), [["dock", 2, ""]]);
  assert.deepEqual(find("skid"), [["pallet", 0, "other name: skid"]]);
  assert.deepEqual(find("ading"), [["dock", 3, ""]]);
  assert.deepEqual(find("ro-pal"), [["euro", 4, "identifier euro-pallet"]]);
  assert.deepEqual(find("palet"), [["pallet", 1, "other name: Palette"], ["euro", 5, ""]]);
  assert.deepEqual(find("lodaing"), [["dock", 5, ""]]);
  assert.deepEqual(find("forklift"), [["pallet", 6, "in the definition"]]);
  assert.deepEqual(find("lift them"), [["pallet", 6, "in the definition"]]);
  assert.deepEqual(find("of"), []);
  assert.deepEqual(find("reception"), [["rec", 0, ""]]);
  assert.deepEqual(find("xyz"), []);
});

test("the slow tiers are only tried when the quick ones find too little", () => {
  assert.deepEqual(find("pal", 2).map((x) => x[0]), ["pallet", "euro"]);
  const q = new Query("palet");
  assert.equal(q.match(["Pallet"], "pallet"), null); // not without `deep`
  assert.deepEqual(q.match(["Pallet"], "pallet", "", true), [5, null]);
});

test("the vocabulary finds terms by any of their names", () => {
  const ttl = (id, rest) => `@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix t: <${SETTINGS.baseIri}> .
t:${id} a skos:Concept ; skos:inScheme t:m ; ${rest} .\n`;
  const V = new Vocabulary(SETTINGS, {
    "vocab/m/pallet.ttl": ttl("pallet", 'skos:prefLabel "Pallet"@en, "Pallet NL"@nl ; skos:altLabel "skid"@en ; skos:definition "Lifted by a forklift."@en'),
    "vocab/m/crate.ttl": ttl("crate", 'skos:prefLabel "Crate"@en'),
  });
  assert.deepEqual(V.find("skid").map((x) => [x.key.split("/").pop(), reason(x)]), [["pallet", "other name: skid"]]);
  assert.deepEqual(V.search("forklift").map((v) => V.label(v)), ["Pallet"]);
  assert.deepEqual(V.search("crat"), [SETTINGS.baseIri + "crate"]);
  assert.deepEqual(V.search("carte"), [SETTINGS.baseIri + "crate"]);
});

test("search-only names find a term, say so, and lose a tie to a name that is shown", () => {
  const list = [
    ["pallet", ["Pallet", "skid", "palet", "skidd"], "pallet", "", 2], // palet and skidd: search-only
    ["skid", ["Skid"], "skid", ""],
  ];
  const nameOf = (k) => list.find((c) => c[0] === k)[1][0];
  const hits = (q) => rank(q, list, nameOf, 30).map((x) => [x.key, x.tier, reason(x)]);
  assert.deepEqual(hits("palet"), [["pallet", 0, "search-only name: palet"]]);
  assert.deepEqual(hits("skid"), [["skid", 0, ""], ["pallet", 0, "other name: skid"]]); // the shown name, not skidd
  assert.deepEqual(hits("skidd"), [["pallet", 0, "search-only name: skidd"], ["skid", 5, ""]]);
  assert.equal(rank("palet", list, nameOf, 30)[0].searchOnly, true);
  assert.equal(rank("skid", list, nameOf, 30)[1].searchOnly, undefined);
  const q = new Query("palett");
  assert.deepEqual(q.match(["Pallet", "palett"], "", "", false, 1), [0, "palett", true]);
  assert.deepEqual(q.match(["Pallet", "palett"], "", "", false), [0, "palett"]);
});

test("the vocabulary finds terms by their search-only names", () => {
  const ttl = (id, rest) => `@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix t: <${SETTINGS.baseIri}> .
t:${id} a skos:Concept ; skos:inScheme t:m ; ${rest} .\n`;
  const V = new Vocabulary(SETTINGS, {
    "vocab/m/pallet.ttl": ttl("pallet", 'skos:prefLabel "Pallet"@en ; skos:hiddenLabel "palet"@en, "palette"@en'),
    "vocab/m/crate.ttl": ttl("crate", 'skos:prefLabel "Crate"@en'),
  });
  assert.deepEqual(V.find("palette").map((x) => [x.key.split("/").pop(), reason(x)]), [["pallet", "search-only name: palette"]]);
  assert.deepEqual(V.find("pallet").map((x) => reason(x)), [""]);
});
