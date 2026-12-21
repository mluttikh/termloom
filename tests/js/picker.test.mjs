import { test } from "node:test";
import assert from "node:assert/strict";
import { pickerIndex, pickerFind, pickerList, groupTerms, resolve, above } from "../../src/termloom/editor/picker.js";

const B = "https://example.org/t/";
const term = (id, name, more = {}) => ({ iri: B + id, id, name, page: `c/${id}.html`, status: "approved", ...more });
const files = [
  { module: "units", title: "Units", languages: ["en", "nl"], default: "en", terms: [
    term("shipping-unit", { en: "Shipping unit", nl: "Verzendeenheid" }, { definition: { en: "Anything goods are handled in." } }),
    term("pallet", { en: "Pallet", nl: "Pallet" }, { other: { en: ["skid"] }, up: [B + "shipping-unit"], definition: { en: "A flat structure that a forklift lifts." } }),
    term("euro-pallet", { en: "Euro pallet" }, { other: { en: ["EUR pallet"] }, up: [B + "pallet"] }),
    term("container", { en: "Container", nl: "Container" }, { up: [B + "shipping-unit"], status: "deprecated", replacedBy: B + "forty-foot-container" }),
    term("forty-foot-container", { en: "Forty-foot container", nl: "Veertig-voets container" }, { up: [B + "shipping-unit"] }),
    term("crate", { en: "Crate" }, { status: "withdrawn" }),
  ] },
  { module: "party", title: "Party", languages: ["en"], default: "en", terms: [term("carrier", { en: "Carrier" }, { definition: { en: "A company that moves pallets." } })] },
];

test("the picker finds terms by name, other name, a typo, in another language, and says where they sit", () => {
  const ix = pickerIndex(files);
  const names = (r) => r.map((t) => t.name);
  assert.deepEqual(names(pickerFind(ix, "pal")), ["Pallet", "Euro pallet", "Carrier"]); // Carrier: last, by its definition
  assert.equal(pickerFind(ix, "pal")[2].why, "in the definition");
  const [p] = pickerFind(ix, "pal");
  assert.equal(p.place, "Shipping unit");
  assert.equal(p.page, "c/pallet.html");
  assert.equal(pickerFind(ix, "skid")[0].why, "other name: skid");
  assert.deepEqual(names(pickerFind(ix, "palelt")).slice(0, 2), ["Pallet", "Euro pallet"]); // a typo
  assert.deepEqual(names(pickerFind(ix, "verzend")), ["Shipping unit"]); // a Dutch name, on an English form
  const nl = pickerFind(ix, "verzend", { lang: "nl" });
  assert.deepEqual(names(nl), ["Verzendeenheid"]);
  assert.deepEqual(names(pickerFind(ix, "euro", { lang: "nl" })), ["Euro pallet"]);
  assert.equal(pickerFind(ix, "euro", { lang: "nl" })[0].lang, "en"); // no Dutch name: says so
  assert.deepEqual(names(pickerFind(ix, "forklift")), ["Pallet"]); // in the definition
});

test("the picker narrows to modules and to a branch, and leads from a retired term to its replacement", () => {
  const ix = pickerIndex(files);
  const names = (r) => r.map((t) => t.name);
  assert.deepEqual(names(pickerFind(ix, "pallet", { modules: ["party"] })), ["Carrier"]); // only in its definition
  assert.deepEqual(names(pickerFind(ix, "pallet", { under: "pallet" })), ["Euro pallet"]);
  assert.deepEqual(names(pickerFind(ix, "p", { under: B + "shipping-unit" })).sort(), ["Euro pallet", "Pallet"]);
  assert.deepEqual([...above(ix, B + "euro-pallet")], [B + "pallet", B + "shipping-unit"]);
  // Container is deprecated, replaced: typing it offers the replacement, once.
  const c = pickerFind(ix, "container");
  assert.deepEqual(c.map((t) => [t.name, t.instead]), [["Forty-foot container", "Container"]]);
  const only = pickerFind(ix, "contain");
  assert.equal(only.length, 1);
  assert.deepEqual(pickerFind(ix, "Container").map((t) => t.name), ["Forty-foot container"]);
  assert.equal(pickerFind(ix, "conta", { under: "pallet" }).length, 0);
  // Withdrawn without a replacement: not offered, unless asked for.
  assert.deepEqual(pickerFind(ix, "crate"), []);
  assert.deepEqual(names(pickerFind(ix, "crate", { retired: true })), ["Crate"]);
  assert.equal(resolve(ix, "pallet"), B + "pallet");
  assert.equal(resolve(ix, B + "pallet"), B + "pallet");
  assert.equal(resolve(ix, "https://other.example/pallet"), B + "pallet");
  assert.equal(resolve(ix, "nothing"), "");
});

test("the picker finds a term by a search-only name, in any language, and says so", () => {
  const ix = pickerIndex([{ module: "units", title: "Units", languages: ["en", "nl"], default: "en", terms: [
    term("pallet", { en: "Pallet", nl: "Pallet" }, { other: { en: ["skid"] }, searchOnly: { en: ["palet"], nl: ["palletje"] } }),
  ] }]);
  assert.deepEqual(pickerFind(ix, "palet").map((t) => [t.name, t.why]), [["Pallet", "search-only name: palet"]]);
  assert.deepEqual(pickerFind(ix, "palletje").map((t) => [t.name, t.why]), [["Pallet", "search-only name: palletje"]]);
  assert.equal(pickerFind(ix, "skid")[0].why, "other name: skid");
});

test("a group's terms: in its order, a group inside it in its place, retired ones left out", () => {
  const ix = pickerIndex(files);
  const m = (id, kind = "term") => ({ iri: B + id, id, kind });
  const groups = [
    { iri: B + "carriers", id: "carriers", members: [m("pallet"), m("boxes", "group"), m("container"), m("pallet")] },
    { iri: B + "boxes", id: "boxes", members: [m("crate"), m("euro-pallet"), m("carriers", "group")] },
  ];
  const order = groupTerms(groups, "carriers").map((x) => x.id);
  assert.deepEqual(order, ["pallet", "crate", "euro-pallet", "container"], "each once, a loop stopped");
  assert.deepEqual(groupTerms(groups, B + "boxes").map((x) => x.id), ["crate", "euro-pallet", "pallet", "container"]);
  assert.equal(groupTerms(groups, "loading-docks"), null);
  const members = groupTerms(groups, "carriers").map((x) => x.iri);
  assert.deepEqual(pickerList(ix, members).map((t) => t.name), ["Pallet", "Euro pallet"], "crate withdrawn, container deprecated");
  assert.deepEqual(pickerList(ix, members, { retired: true }).map((t) => t.name), ["Pallet", "Crate", "Euro pallet", "Container"]);
  assert.deepEqual(pickerFind(ix, "pallet", { members }).map((t) => t.name), ["Pallet", "Euro pallet"]);
  assert.deepEqual(pickerFind(ix, "container", { members }), [], "its replacement isn't in the group");
  assert.deepEqual(pickerFind(ix, "carrier", { members }), []);
});
