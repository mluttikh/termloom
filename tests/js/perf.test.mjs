// Performance budgets: the editor must stay fast on big vocabularies. Each operation is timed on a
// synthetic project of 20,000 terms, 8,000 classes and 3,000 properties (fixtures/synthetic.mjs), and a
// test fails when it takes longer than its budget. scripts/bench.mjs prints the same timings for any size.
// Budgets are for the model only (no screen); a frame is 16 ms.
//
// The time budgets are for a recent laptop (they were set on an Apple M-series one). On a slower machine,
// such as a CI runner, they grow by how much slower it is at a fixed piece of work like the editor's
// (strings, maps, sorting), up to three times. The memory budget doesn't grow: it is for a browser's
// current V8, so CI runs a current Node.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import v8 from "node:v8";
import vm from "node:vm";
import { measure } from "../../scripts/bench.mjs";
import { SIZES } from "./fixtures/synthetic.mjs";

v8.setFlagsFromString("--expose-gc");
globalThis.gc = vm.runInNewContext("gc");

const BUDGETS = {
  start: [3000, "reading every file (no cache yet)"],
  typeLabel: [16, "checking a class while its name is typed"],
  typeTerm: [16, "checking a term while its name is typed"],
  typeRule: [100, "checking a class after a structural change (a new broader class)"],
  reasoner: [500, "termloom's reasoner: what follows for every class, from the start (validate, the editor's checks)"],
  consequences: [100, "what a new broader class does (the Consequence panel, with 50 test cards), for a class and the top one"],
  saveLabel: [30, "saving a new name"],
  saveParent: [30, "saving a new broader class"],
  open: [50, "opening a class's form"],
  search: [50, "searching the terms"],
  finder: [50, "the Finder, when only a typo or a definition matches"],
  tableRows: [100, "the Facet table's rows, after a save"],
  tableFilter: [50, "choosing a value in the Facet table"],
  page: [50, "opening a class's page (Read mode)"],
  preview: [30, "Edit mode's summary of a class, while typing"],
  livePage: [30, "the page beside a term's form, while typing"],
  assist: [16, "the definition assistant, while typing"],
  similarFirst: [150, "the near-duplicate guard's index of every name (once after each change of the files)"],
  similar: [16, "the near-duplicate guard, while a new name is typed"],
  pickerFirst: [150, "the term picker on another site: its data read, and the first search"],
  picker: [16, "the term picker, while a name is typed"],
  pattern100: [1000, "100 rows of a pattern, each checked as the New form checks it (once; then only the row typed in)"],
  agent: [100, "termloom ai serve: a search with a typo, and the best hit's page with what it names"],
  aiReady: [1000, "readiness for data and AI: the checklist of every term, class and property"],
  lens: [100, "Lens: the Connections pictures of a class, a term and a top class"],
  map: [150, "the Map of every term: its tree, layout and colours"],
  network: [4000, "the Network of every term and class: its links and layout (once, when the website is built)"],
  // 148 MB on Node 26 here, CI 150.0, when set at 160. The near-duplicate guard's index of every name (R7 part 2)
  // added 6 MB: 158.6 here and 160.1 on CI (Node 26.13, December 2026). Another Node.js (the publish job's
  // default, before it used 26) measured 167.9 with the same code. 175 leaves about 10% for V8 versions and
  // runners; a real regression (the model or an index kept twice) is tens of MB, and still fails.
  heapMB: [175, "memory, in MB"],
};

const REFERENCE_MS = 45; // reference() on the laptop the budgets were set on

function reference() {
  const m = new Map(), a = [];
  for (let i = 0; i < 50000; i++) {
    const s = `term number ${(i * 7919) % 50000} é`;
    m.set(s.normalize("NFD"), i);
    a.push(s.toUpperCase());
  }
  a.sort();
  let n = 0;
  for (const s of a) if (m.has(s.toLowerCase().normalize("NFD")) && s.includes("9")) n++;
  return n;
}

/** How much slower this machine is than the reference laptop: 1 to 3. */
export function slowdown() {
  reference();
  let best = Infinity;
  for (let i = 0; i < 5; i++) {
    const t = performance.now();
    reference();
    best = Math.min(best, performance.now() - t);
  }
  return Math.min(3, Math.max(1, best / REFERENCE_MS));
}

/** What is over its budget in one measurement: {key: message}. */
function overBudget() {
  const factor = slowdown();
  const got = measure(SIZES.large);
  const budget = (k, max) => (k === "heapMB" ? max : max * factor);
  return Object.fromEntries(Object.entries(BUDGETS).filter(([k, [max]]) => got[k] > budget(k, max))
    .map(([k, [max, what]]) => [k, `${what}: ${got[k].toFixed(1)} (budget ${budget(k, max).toFixed(0)}${k !== "heapMB" && factor > 1 ? `, ${factor.toFixed(2)} x ${max} on this slower machine` : ""})`]));
}

// A CI runner shares its machine, so one measurement can be slow for no reason of ours: what is over its budget is
// measured again, and fails when it is over three times out of three. Code that got slower is over every time.
test("the editor's model stays within its budgets at 20,000 terms", { timeout: 120000 }, () => {
  let over = overBudget();
  for (let again = 0; again < 2 && Object.keys(over).length; again++) {
    const now = overBudget();
    over = Object.fromEntries(Object.entries(now).filter(([k]) => k in over));
  }
  assert.deepEqual(Object.values(over), []);
});
