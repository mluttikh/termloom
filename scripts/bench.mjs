// How fast is the editor's model on big projects? Prints a table of timings for synthetic projects of
// several sizes (tests/js/fixtures/synthetic.mjs): starting, checking a form while typing, saving, opening,
// searching, drawing a Lens and
// opening the Map. The same operations have budgets in tests/js/perf.test.mjs.
//
//   node --expose-gc scripts/bench.mjs              # small, medium, large
//   node --expose-gc scripts/bench.mjs huge         # one size
import { Vocabulary } from "../src/termloom/editor/model.js";
import { Ontology } from "../src/termloom/editor/ontology.js";
import { facetRows, facetCounts, filterRows } from "../src/termloom/editor/facets.js";
import { entity, entityJson, pageHtml, readyToTry, summaryHtml } from "../src/termloom/editor/page.js";
import { definitionHelp } from "../src/termloom/editor/define.js";
import { similarNames } from "../src/termloom/editor/duplicates.js";
import { readPattern, fillPattern } from "../src/termloom/editor/patterns.js";
import { pickerIndex, pickerFind } from "../src/termloom/editor/picker.js";
import { edgesOf } from "../src/termloom/editor/lens.js";
import { lensFigure } from "../src/termloom/editor/lenspage.js";
import { networkGraph, networkLayout } from "../src/termloom/editor/network.js";
import { consequences } from "../src/termloom/editor/consequences.js";
import { Reasoner } from "../src/termloom/editor/el.js";
import { mapTree, mapLayout, mapColours } from "../src/termloom/editor/map.js";
import { search as agentSearch, neighbours } from "../src/termloom/editor/agent.js";
import { Project, Facts } from "../src/termloom/editor/checks.js";
import { aiReadiness } from "../src/termloom/editor/aiready.js";
import { SETTINGS, SIZES, syntheticFiles } from "../tests/js/fixtures/synthetic.mjs";

/** Median milliseconds of `runs` calls of `f`. */
export function ms(f, runs = 5) {
  const times = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    f(i);
    times.push(performance.now() - t0);
  }
  return times.sort((a, b) => a - b)[Math.floor(runs / 2)];
}

/** The term picker's figures; nothing it makes outlives it (the heap is measured after). */
function benchPicker(V) {
  const out = {};
  const pickerData = JSON.stringify({ module: "m", languages: SETTINGS.languages, default: SETTINGS.defaultLanguage,
    terms: [...V.terms.values()].map((t) => ({ iri: t.iri, id: t.iri.split("/").pop(), name: { en: V.label(t.iri) },
      up: t.broader, status: t.status, page: `c/${t.iri.split("/").pop()}.html` })) });
  out.pickerMB = pickerData.length / 1e6;
  let pix = null;
  out.pickerFirst = ms(() => { pix = pickerIndex([JSON.parse(pickerData)]); pickerFind(pix, "trem nubmer 12"); }, 3);
  out.picker = ms((i) => pickerFind(pix, `term number ${120 + i}`, { under: "t1" }));
  return out;
}

/** Timings for one size: { operation: ms }, plus the heap in MB. */
export function measure([terms, classes, properties]) {
  const files = syntheticFiles(terms, classes, properties);
  const out = {};
  let V, O;
  out.start = ms(() => { V = new Vocabulary(SETTINGS, files); O = new Ontology(V); }, 1);
  const ONS = SETTINGS.ontologyNs;
  const path = "vocab/m/_ontology/C42.ttl";
  const form = O.toForm(ONS + "C42", V.files.get(path).triples, "m");
  const file = { path, triples: V.files.get(path).triples };
  out.typeLabel = ms((i) => { form.labels.en = "Class 42" + "x".repeat(i); O.check(form, "C42", file); });
  out.typeRule = ms((i) => { form.superclasses = i % 2 ? [ONS + "C8"] : [ONS + "C9"]; O.check(form, "C42", file); });
  // termloom's reasoner: every class, from the start (as validate and the editor's checks do).
  out.reasoner = ms(() => { const r = new Reasoner(O.g, { name: (v) => O.name(v) }); r.unsatisfiable(O.classes().map((c) => c.iri)); }, 3);
  // The Consequence panel after a new broader class, with 50 test cards, for a class low down and the top one.
  const tests = Array.from({ length: 50 }, (_, i) => ({ text: `Every Class ${i * 7 + 3} is a Class ${i}` }));
  const top = "vocab/m/_ontology/C0.ttl", tfile = { path: top, triples: V.files.get(top).triples };
  const tform0 = O.toForm(ONS + "C0", tfile.triples, "m");
  out.consequences = ms((i) => {
    for (const [f, id, fl] of [[form, "C42", file], [tform0, "C0", tfile]]) {
      f.superclasses = i % 2 ? [ONS + "C8"] : [ONS + "C9"];
      const a = O.afterSave(f, id, fl);
      consequences(O.g, a.after, { self: a.self, name: (v) => O.name(v), tests });
    }
  });
  const tpath = "vocab/m/t42.ttl";
  const tform = V.toForm(SETTINGS.baseIri + "t42", V.files.get(tpath).triples, "m");
  out.typeTerm = ms((i) => { tform.labels.en = "term " + i; V.check(tform, "t42"); });
  const text = V.files.get(path).text;
  // Pattern forms: 100 rows of a class pattern (a class field, the parent), every row checked and
  // written, as the editor does when they are pasted (R7: faster than a sheet and ROBOT); among the form checks,
  // which keep the reasoner's caches until the next save.
  const { pattern: holder } = readPattern({ creates: "class", fields: [{ id: "part", kind: "class" }, "n"], name: "Special {part|lower} {n}",
    definition: "A {part|lower} that is special.", parents: ["{part}"] }, "patterns/holder.yaml", SETTINGS);
  const holderRows = Array.from({ length: 100 }, (_, k) => ({ part: `Class ${(k * 7 + 3) % (classes - 1)}`, n: String(k) }));
  out.pattern100 = ms(() => {
    const r = fillPattern(V, O, holder, holderRows, { module: "m" });
    if (r.changes.length !== 100) throw new Error(`pattern: ${r.items.find((i) => i.problems.length)?.problems}`);
  }, 3);
  out.saveLabel = ms((i) => { V.setFile(path, text.replace('"Class 42"', `"Class 42 ${i}"`)); });
  out.saveParent = ms((i) => { V.setFile(path, text.replace("to:C8", i % 2 ? "to:C9" : "to:C8")); });
  out.open = ms(() => O.toForm(ONS + "C42", V.files.get(path).triples, "m"));
  out.search = ms(() => V.search("term number 12"));
  // The Finder at its slowest: nothing matches a name as typed, so every name is tried with typos and every
  // definition is read; terms, then classes and properties, as the palette does.
  out.finder = ms(() => { V.find("trem nubmer 12x"); O.find("clsas 12x", { external: false }); });
  // The Facet table: its rows after a save, then a click on a facet value (filter, count, sort).
  let rows;
  out.tableRows = ms(() => { rows = facetRows(V, O); });
  out.tableFilter = ms((i) => { const f = { status: [i % 2 ? "draft" : "approved"], kind: ["term"] }; filterRows(rows, f); facetCounts(rows, f); });
  // The entity page: opening it in Read mode, and Edit mode's "In short" while typing (the form's file is
  // put in the model, the summary drawn, the file put back), and the definition assistant.
  const ctx = { V, O, href: () => "#" };
  out.page = ms(() => pageHtml(entity(V, O, ONS + "C42"), ctx));
  const saved = V.files.get(path).text;
  out.preview = ms((i) => {
    V.setFile(path, saved.replace('"Class 42"', `"Class 42 ${i}"`));
    try { summaryHtml(entity(V, O, ONS + "C42"), ctx); } finally { V.setFile(path, saved); }
  });
  // The page and the file beside a term's form, while typing (formview.js refreshLive): what saving would write, put in
  // the model, the whole page drawn, everything as it was.
  const saved42 = { path: tpath, triples: V.files.get(tpath).triples, prefixes: V.files.get(tpath).prefixes };
  const live = V.toForm(SETTINGS.baseIri + "t42", saved42.triples, "m");
  out.livePage = ms((i) => {
    live.labels.en = `term forty-two ${i}`;
    readyToTry(V, O);
    V.asIf(V.saveChanges(live, { id: "t42", file: saved42 }), () => pageHtml(entity(V, O, SETTINGS.baseIri + "t42"), ctx));
  });
  out.assist = ms((i) => definitionHelp(V, O, { key: SETTINGS.baseIri + "t42", kind: "term", label: "term 42",
    definition: `A term number 12 that ${i}`, parents: V.terms.get(SETTINGS.baseIri + "t42").broader }));
  // The near-duplicate guard: its index of every name (once per version of the files), then while a new
  // term's name is typed, with a typo that matches a name nearly.
  out.similarFirst = ms(() => { V._names = null; similarNames(V, O, ["term 4242"], { kind: "term" }); }, 3);
  out.similar = ms((i) => similarNames(V, O, [`trem 42${i}`], { kind: "term" }));
  // The term picker on another site: its data as the build writes it (every term, one module), read and
  // the first search (with a typo, so the slow tiers run), then a search per key typed.
  // Lens: the Connections picture of a class (with its rules), of a term, and of a top class (many below it).
  out.lens = ms((i) => { lensFigure(V, O, ONS + "C42", ctx); lensFigure(V, O, SETTINGS.baseIri + `t${42 + i}`, ctx); lensFigure(V, O, ONS + "C0", ctx); });
  // Map: every term as an icicle (the tree, its layout and a colour mode), as the Map opens.
  out.map = ms(() => { const t = mapTree(V, O); mapLayout(t); mapColours(t, "status"); });
  // The Network (site.network): every term and class, its links and its layout, once, as the build does.
  out.network = ms(() => networkLayout(networkGraph(V, O, { edgesOf })), 1);
  if (globalThis.gc) { globalThis.gc(); out.heapMB = process.memoryUsage().heapUsed / 1e6; }
  // The term picker runs on other sites, without the editor's model: after the model's memory is measured.
  Object.assign(out, benchPicker(V));
  // termloom ai serve runs in Python, not in the editor: its search's index isn't the editor's memory either.
  // A search (with a typo, so the slow tiers run; approved only), then the best hit's page as
  // get_term serves it, with the entities it names. The server adds the protocol's JSON to this.
  const approved = [121, 122, 124, 125, 127]; // in every size (every third term is a draft)
  out.agent = ms((i) => {
    const hits = agentSearch(V, O, `trem nubmer ${approved[i]}`, { statuses: ["approved", ""] });
    const d = entity(V, O, hits[0].key);
    JSON.stringify(entityJson(d, { V, O }));
    neighbours(d);
  });
  // Readiness for data and AI (termloom guide --ai, the editor's Find and filter, the website): the
  // checklist of every term, class and property, from the files as the checks engine reads them.
  const P = new Project(SETTINGS, files);
  out.aiReady = ms(() => aiReadiness(P, new Facts(P)), 3);

  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : ["small", "medium", "large"];
  const rows = names.map((n) => [n, SIZES[n], measure(SIZES[n])]);
  const keys = Object.keys(rows[0][2]);
  console.log(["size (terms/classes/properties)", ...keys].join("\t"));
  for (const [n, size, r] of rows) console.log([`${n} ${size.join("/")}`, ...keys.map((k) => r[k].toFixed(k === "heapMB" ? 0 : 1))].join("\t"));
}
