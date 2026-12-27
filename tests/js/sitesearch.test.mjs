// The website's search (sitesearch.js): an index in small files, found in as the editor's Finder does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { indexFiles, search, snippet, filesFor, fileKey } from "../../src/termloom/editor/sitesearch.js";
import { rank } from "../../src/termloom/editor/find.js";

const ENTRIES = [
  { l: "Container", o: ["Container"], s: [], d: "A large steel box for transport by sea.", u: "c/container.html", m: "Shipping", x: "approved" },
  { l: "Euro pallet", o: [], s: ["EPAL pallet"], d: "A pallet of 1200 by 800 millimetres.", u: "c/euro-pallet.html", m: "Shipping", x: "approved" },
  { l: "Pallet", o: ["Pallet"], s: ["skid"], d: "A flat transport structure lifted by a forklift.", u: "c/pallet.html", m: "Shipping", x: "approved" },
  { l: "Pallet rack location", o: [], s: [], d: "A storage location in a racking system.", u: "c/pallet-rack.html", m: "Warehousing", x: "draft" },
  { l: "Shipment", o: ["Zending"], s: [], d: "Goods transported together.", u: "c/shipment.html", m: "Shipping", x: "approved" },
  { l: "Réception", o: [], s: [], d: "Where goods come in.", u: "c/reception.html", m: "Warehousing", x: "" },
];

/** A loader over the files, as the site's <script> tags would load them; counts what it loads. */
function loaderOf(files) {
  const loaded = [];
  const load = async (name) => {
    const text = files[`search/${name}.js`];
    if (text === undefined) throw new Error(`no file ${name}`);
    loaded.push(name);
    let data;
    new Function("TermloomShard", text)((_, d) => { data = d; });
    return data;
  };
  return { load, loaded };
}
const names = (r) => r.hits.map((h) => h.name);

test("finds by name, other name, other language, typo and definition, as the Finder does", async () => {
  const { load } = loaderOf(indexFiles({ entries: ENTRIES }));
  assert.deepEqual(names(await search("pallet", load)), ["Pallet", "Pallet rack location", "Euro pallet"]); // starts with it, then a word starts with it
  assert.deepEqual((await search("skid", load)).hits.map((h) => [h.name, h.via]), [["Pallet", "skid"]]);
  assert.deepEqual((await search("zending", load)).hits.map((h) => [h.name, h.via]), [["Shipment", "Zending"]]);
  assert.deepEqual(names(await search("palet", load)), ["Pallet", "Euro pallet", "Pallet rack location"]); // a typo
  assert.deepEqual((await search("forklift", load)).hits.map((h) => [h.name, h.via]), [["Pallet", "in the definition"]]);
  assert.deepEqual(names(await search("reception", load)), ["Réception"]); // without accents
  assert.deepEqual(names(await search("nothing like it", load)), []);
  // What it is, where it sits and its module, when the index has them (the website groups and filters by them).
  const more = loaderOf(indexFiles({ entries: [{ ...ENTRIES[2], g: "term", w: "Shipping unit", md: "Shipping" }, { ...ENTRIES[0], g: "ontology" }] }));
  assert.deepEqual((await search("pallet", more.load)).hits.map((h) => [h.group, h.where, h.module]), [["term", "Shipping unit", "Shipping"]]);
  assert.deepEqual((await search("container", more.load)).hits.map((h) => [h.group, h.where, h.module]), [["ontology", undefined, undefined]]);
  const [hit] = (await search("container", load)).hits;
  assert.deepEqual(hit, { name: "Container", url: "c/container.html", what: "Shipping", status: "approved", definition: "A large steel box for transport by sea.", via: "" });
  // The same order as the editor's Finder on the same names.
  for (const q of ["pallet", "palet", "ship", "transport"]) {
    const finder = rank(q, ENTRIES.map((e, i) => [i, [e.l, ...e.o, ...e.s], "", e.d]), (i) => ENTRIES[i].l, 12).map((x) => ENTRIES[x.key].l);
    assert.deepEqual([...new Set(names(await search(q, load)))], [...new Set(finder)], q);
  }
});

test("search-only names find a term; the hit says which one it was, and they aren't shown as names", async () => {
  const entries = [...ENTRIES, { l: "Forklift", o: [], s: ["fork truck"], h: ["fork lift", "forklfit"], d: "", u: "c/forklift.html", m: "Equipment", x: "approved" }];
  const files = indexFiles({ entries });
  const { load } = loaderOf(files);
  const [hit] = (await search("forklfit", load)).hits;
  assert.deepEqual([hit.name, hit.via, hit.searchOnly], ["Forklift", "forklfit", true]);
  assert.deepEqual((await search("fork truck", load)).hits.map((h) => [h.name, h.via, h.searchOnly]), [["Forklift", "fork truck", undefined]]);
  // In the name files after a null: the page can tell them from the names it may show.
  assert.match(files["search/n/fo.js"], /"Forklift","fork truck",null,"fork lift","forklfit"/);
  // The same order as the editor's Finder on the same names.
  for (const q of ["fork", "forklfit", "fork lift"]) {
    const finder = rank(q, entries.map((e, i) => [i, [e.l, ...e.o, ...e.s, ...(e.h || [])], "", e.d, 1 + e.o.length + e.s.length]), (i) => entries[i].l, 12).map((x) => entries[x.key].l);
    assert.deepEqual([...new Set(names(await search(q, load)))], [...new Set(finder)], q);
  }
});

test("a search loads only the files it needs", async () => {
  const files = indexFiles({ entries: ENTRIES });
  const { load, loaded } = loaderOf(files);
  await search("skid", load);
  assert.deepEqual(loaded, ["manifest", "n/sk", "e/0"]);
});

test("a key with too many candidates is split, a word too common to split goes in pages, best first", async () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ l: `Pallet type ${i}`, o: [], s: [], d: "", u: `c/p${i}.html`, m: "" }));
  const entries = [...many, { l: "Pa", o: [], s: [], d: "", u: "c/pa.html" }, { l: "Pallet", o: [], s: [], d: "", u: "c/pallet.html" }, { l: "Panel", o: [], s: [], d: "", u: "c/panel.html" }]
    .sort((a, b) => a.l.localeCompare(b.l));
  const files = indexFiles({ entries, maxNames: 10 });
  const manifest = loaderOf(files);
  const m = await manifest.load("manifest");
  assert.ok(m.names.split.includes("pa"), JSON.stringify(m.names));
  assert.ok(m.names.pages.pallet > 1); // 41 names with "pallet": in pages
  const { load, loaded } = loaderOf(files);
  assert.deepEqual(names(await search("pallet", load, 3)), ["Pallet", "Pallet type 0", "Pallet type 1"]);
  assert.deepEqual(loaded.filter((x) => x.startsWith("n/")), ["n/pallet.1"]); // the best are on the first page
  assert.deepEqual(names(await search("pa", load, 2)), ["Pa", "Panel"]); // shorter than the keys: their files
  assert.deepEqual(filesFor("pan", m.names).files, ["pan"]);
});

test("a typo in the first letters is found by the other keys with its first letter", async () => {
  const { load } = loaderOf(indexFiles({ entries: ENTRIES }));
  assert.deepEqual(names(await search("cnotainer", load)), ["Container"]);
});

test("file names are safe on every host", () => {
  assert.equal(fileKey("pa"), "pa");
  assert.equal(fileKey("中文"), "_4e2d_6587");
  const files = indexFiles({ entries: [{ l: "中文 术语", o: [], s: [], d: "", u: "c/x.html" }] });
  assert.ok(Object.keys(files).every((p) => /^search\/[a-z0-9_./]+\.js$/.test(p)), Object.keys(files).join(" "));
});

const ARTICLES = [
  { l: "Lifting", o: [], s: [], d: "How to lift.", u: "a/lifting.html", m: "Article", g: "article", md: "Shipping", t: [
    { h: "", a: "", t: "Read this before you lift a pallet." },
    { h: "Half of them", a: "half-of-them", t: "First something else. We give the median, and not an average, of the weight." }] },
  { l: "Stacking", o: [], s: [], d: "", u: "a/stacking.html", m: "Article", g: "article", t: [
    { h: "Weight", a: "weight", t: "The bottom one carries the most." }, { h: "Median", a: "median", t: "Never mind." }] },
];

test("finds articles by their text, at the section, after the names and definitions", async () => {
  const { load, loaded } = loaderOf(indexFiles({ entries: [...ENTRIES, ...ARTICLES] }));
  assert.deepEqual((await search("average", load)).hits, [{ name: "Lifting", url: "a/lifting.html#half-of-them", what: "Article", status: "", definition: "",
    via: "in the text", group: "article", module: "Shipping", section: "Half of them",
    snippet: [["… We give the median, and not an ", false], ["average,", true], [" of the weight.", false]] }]);
  assert.ok(loaded.includes("texts") && loaded.includes("ts/0"));
  // Every word must be there: in one section first, then over the sections.
  assert.deepEqual((await search("median weight", load)).hits.map((h) => h.url), ["a/lifting.html#half-of-them", "a/stacking.html#weight"]);
  assert.deepEqual(names(await search("median forklift", load)), []);
  assert.deepEqual(names(await search("pallet", load)), ["Pallet", "Pallet rack location", "Euro pallet", "Lifting"]);
  // A full list of names keeps places for articles; one found by its name isn't there twice.
  assert.deepEqual(names(await search("pallet", load, 2)), ["Pallet", "Lifting"]);
  assert.deepEqual(names(await search("lifting", load)), ["Lifting"]);
});

test("without articles there are no files for their texts", () => {
  const files = indexFiles({ entries: ENTRIES });
  assert.ok(!Object.keys(files).some((f) => /search\/(t\/|ts\/|texts)/.test(f)));
  assert.ok(!files["search/manifest.js"].includes("texts"));
});

test("a snippet shows the place with most of the words, cut on both sides", () => {
  const long = `${"word ".repeat(60)}late here. ${"more ".repeat(60).trim()}. A train is late today. ${"end ".repeat(60)}`.trim();
  const s = snippet(long, ["train", "late"]);
  assert.equal(s.map(([t]) => t).join("").startsWith("… A train is late today. end"), true);
  assert.deepEqual(s.filter(([, found]) => found).map(([t]) => t), ["train", "late"]);
  assert.ok(s.map(([t]) => t).join("").length < 200);
});
