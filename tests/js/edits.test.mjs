import { test } from "node:test";
import assert from "node:assert/strict";
import { Edits, editLine, findTerm, parseLines, planSuggestion } from "../../src/termloom/editor/edits.js";
import { changeLines } from "../../src/termloom/editor/suggest.js";
import { Vocabulary } from "../../src/termloom/editor/model.js";

const B = "https://example.org/acme/";
const HEAD = `@prefix acme: <${B}> .\n@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n@prefix dcterms: <http://purl.org/dc/terms/> .\n`;
const term = (id, name, more = "") => [`vocab/shipping/${id}.ttl`, `${HEAD}acme:${id} a skos:Concept ; skos:prefLabel "${name}"@en ; skos:inScheme acme:shipping ${more}.`];
const vocabulary = () => new Vocabulary({
  baseIri: B, prefix: "acme", languages: ["en", "nl"], defaultLanguage: "en", githubWeb: "https://github.com",
  prefixes: { acme: B, skos: "http://www.w3.org/2004/02/skos/core#", dcterms: "http://purl.org/dc/terms/", dcat: "http://www.w3.org/ns/dcat#" },
  statuses: { draft: "http://purl.org/adms/status/UnderDevelopment" }, modules: [{ id: "shipping", title: "Shipping", path: "vocab/shipping", layout: "flat" }],
}, Object.fromEntries([
  term("load-carrier", "Load carrier", "; skos:topConceptOf acme:shipping "),
  term("pallet", "Pallet", '; skos:altLabel "skid"@en ; skos:broader acme:load-carrier '),
  term("container", "Container", '; skos:altLabel "box"@en ; skos:broader acme:load-carrier ; skos:related acme:pallet '),
  term("parcel", "Parcel", '; skos:altLabel "box"@en ; skos:broader acme:load-carrier '),
]));
const P = `${B}pallet`;
const textOf = (edits, id) => edits.changes().find((c) => c.path === `vocab/shipping/${id}.ttl`)?.text || "";

test("each edit sees what the earlier ones did: a rename keeps the old name, unless a later edit removes it", () => {
  const edits = new Edits(vocabulary());
  assert.deepEqual(edits.apply({ edit: "rename", term: P, lang: "en", to: "Load pallet" }),
    { edit: "rename", term: P, lang: "en", to: "Load pallet", from: "Pallet", keepOldName: true });
  assert.match(textOf(edits, "pallet"), /skos:altLabel "Pallet"@en,/);
  edits.apply({ edit: "removeText", term: P, field: "otherName", lang: "en", text: "pallet" });
  assert.match(textOf(edits, "pallet"), /skos:altLabel "skid"@en ;/);
  assert.equal(edits.apply({ edit: "addText", term: P, field: "otherName", lang: "en", text: "LOAD PALLET" }), null); // its name already
  assert.deepEqual(new Edits(vocabulary()).changes(), []);
});

test("a related term is removed from the file that says so", () => {
  const edits = new Edits(vocabulary());
  assert.equal(edits.apply({ edit: "addLink", term: P, field: "related", to: `${B}container` }), null); // Container says it
  edits.apply({ edit: "removeLink", term: P, field: "related", to: `${B}container` });
  assert.deepEqual(edits.changes().map((c) => c.path).filter((p) => p.endsWith("container.ttl")), ["vocab/shipping/container.ttl"]);
  assert.doesNotMatch(textOf(edits, "container"), /skos:related/);
  assert.throws(() => edits.apply({ edit: "removeLink", term: P, field: "related", to: `${B}container` }), /'Container' isn't a related term of Pallet/);
});

test("a term can't go under itself, or under a term below it", () => {
  const edits = new Edits(vocabulary());
  assert.throws(() => edits.apply({ edit: "move", term: `${B}load-carrier`, to: [P] }), /'Pallet' is below this term/);
  assert.throws(() => edits.apply({ edit: "addLink", term: P, field: "broader", to: P }), /the term itself/);
  assert.throws(() => edits.apply({ edit: "addLink", term: P, field: "related", to: P }), /^Error: 'Pallet' is the term itself\.$/);
});

test("the lines that Suggest mode writes are read back as edits", () => {
  const empty = { labels: { en: "Pallet" }, definitions: {}, scope: {}, synonyms: {}, examples: {}, usage: {}, broader: [], related: [], experts: [], sources: [] };
  const after = { ...empty, labels: { en: "Load pallet", nl: "Pallet" }, definitions: { en: 'Flat, "strong".' }, scope: { en: "Not boxes." }, synonyms: { en: ["skid"] },
    examples: { en: ["A Euro pallet."] }, usage: { en: ["Count pallets."] }, broader: ["Load carrier"], related: ["Container"], experts: ["@ana-ops"], sources: ["ISO 445"] };
  assert.deepEqual(parseLines(changeLines(empty, after, ["en", "nl"]).join("\n")).map((x) => x.edit), [
    { edit: "rename", lang: "en", to: "Load pallet" }, { edit: "setText", field: "definition", lang: "en", to: 'Flat, "strong".' },
    { edit: "setText", field: "scopeNote", lang: "en", to: "Not boxes." }, { edit: "rename", lang: "nl", to: "Pallet" },
    { edit: "addText", field: "otherName", lang: "en", text: "skid" }, { edit: "addText", field: "example", lang: "en", text: "A Euro pallet." },
    { edit: "addText", field: "usageRule", lang: "en", text: "Count pallets." }, { edit: "addLink", field: "broader", to: "Load carrier" },
    { edit: "addLink", field: "related", to: "Container" }, { edit: "addText", field: "expert", text: "@ana-ops" }, { edit: "addText", field: "source", text: "ISO 445" }]);
  assert.deepEqual(parseLines('- Add synonym (en): "skid"')[0].edit, { edit: "addText", field: "otherName", lang: "en", text: "skid" }); // an older issue
  for (const line of ["Pallets are nice", '- Definition: "x"', '- Add definition (en): "x"', '- Synonym (en): "x"', '- Definition (en): "x', '- Add source: ""']) {
    assert.throws(() => parseLines(line), /don't understand|isn't quoted|has no text/, line);
  }
});

test("a term is found by its address, identifier or name", () => {
  const V = vocabulary();
  for (const text of [P, `Pallet (${P})`, `See ${P}.`, "acme:pallet", "PALLET", " “Skid” "]) assert.equal(findTerm(V, text), P, text);
  assert.throws(() => findTerm(V, "box"), /'box' could mean more than one term: Container \(acme:container\), Parcel \(acme:parcel\)/);
  assert.throws(() => findTerm(V, "Spaceship"), /There is no term called 'Spaceship'/);
});

test("experts are written as people know them, and a source that is a web address becomes a link", () => {
  const edits = new Edits(vocabulary());
  const made = [{ field: "expert", text: "https://github.com/ana-ops" }, { field: "source", text: "https://www.epal-pallets.org/" }].map((x) => edits.apply({ edit: "addText", term: P, ...x }));
  assert.deepEqual(made.map((e) => editLine(vocabulary(), e)), ["Add expert: @ana-ops", "Add source: https://www.epal-pallets.org/"]);
  assert.match(textOf(edits, "pallet"), /dcterms:source <https:\/\/www\.epal-pallets\.org\/>/);
  assert.match(textOf(edits, "pallet"), /dcat:contactPoint <https:\/\/github\.com\/ana-ops>/);
  assert.throws(() => edits.apply({ edit: "removeText", term: P, field: "expert", text: "@bo" }), /@bo isn't an expert of Pallet/);
});

test("a new term has its other names once, and isn't one that exists", () => {
  const plan = (label, more = {}) => planSuggestion(vocabulary(), { kind: "new-term", term: `${B}load-carrier`, label, definition: "A cage on wheels.", synonyms: "", example: "", ...more });
  const { title, details, changes: [file] } = plan("Roll container", { synonyms: ["roll cage", "Roll cage", "roll container"], example: "https://example.org/x" });
  assert.equal(title, 'Add the term "Roll container"');
  assert.deepEqual(details, ["**New term** in the *Shipping* module, as a draft", "", "- Name: Roll container", "- Definition: A cage on wheels.",
    "- Broader term: Load carrier", "- Other names: roll cage", "- Source: https://example.org/x"]);
  assert.equal(file.path, "vocab/shipping/roll-container.ttl");
  assert.match(file.text, /skos:altLabel "roll cage"@en ;/);
  assert.throws(() => plan("pallet"), /already a term with the identifier 'pallet'/);
});

test("a list as a cell shows it: a value that stays keeps how it is written, and what the cell doesn't show is kept", () => {
  const V = vocabulary();
  V.setFile("vocab/shipping/pallet.ttl", `${HEAD}acme:pallet a skos:Concept ; skos:prefLabel "Pallet"@en ; skos:inScheme acme:shipping ; skos:broader acme:load-carrier ;
    skos:example """Over
two lines"""@en, "Gone"@en ; dcterms:source "ISO 445", "Norm"@nl ; skos:closeMatch <https://e.org/m> .`);
  const edits = new Edits(V);
  edits.apply({ edit: "setList", term: P, field: "example", lang: "en", to: ["Over two lines", "New"] });
  const made = edits.apply({ edit: "setList", term: P, field: "source", to: ["https://e.org/s"] });
  edits.apply({ edit: "setList", term: P, field: "link", to: ["https://e.org/l"] });
  assert.deepEqual(made.from, ["ISO 445"]);
  const text = textOf(edits, "pallet");
  for (const part of [/Over\\ntwo lines|"""Over\ntwo lines"""/, /"New"@en/, /"Norm"@nl/, /<https:\/\/e\.org\/s>/, /skos:closeMatch <https:\/\/e\.org\/m>/, /seeAlso> <https:\/\/e\.org\/l>|rdfs:seeAlso <https:\/\/e\.org\/l>/]) assert.match(text, part);
  assert.doesNotMatch(text, /Gone|ISO 445/);
});

test("a new term can be changed by later edits, also with an identifier of its own", () => {
  const edits = new Edits(vocabulary());
  const { term: added } = edits.apply({ edit: "addTerm", module: "shipping", id: "cage", name: "Pallet" }); // two terms may share a name
  edits.apply({ edit: "move", term: added, to: [`${B}load-carrier`] });
  edits.apply({ edit: "setText", term: added, field: "definition", lang: "nl", to: "Een kooi." });
  assert.match(textOf(edits, "cage"), /"Een kooi\."@nl ;[^]*skos:broader acme:load-carrier/);
  assert.throws(() => edits.apply({ edit: "addTerm", module: "shipping", id: "cage", name: "Again" }), /already exists/);
});
