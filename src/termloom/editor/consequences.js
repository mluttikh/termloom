// The Consequence panel: what an edit does, beyond the statements it changes. Before saving a class, a property or an
// individual, the editor compares the ontology as it is with the ontology as it would be, and lists in
// plain sentences, most important first:
//
//   - test cards whose outcome changes ("now holds", "now contradicts the ontology")
//   - the classes it is now, or no longer, a kind (or a member) of
//   - the rules it now has, or no longer has, from those classes
//   - the classes it now never overlaps with, or may overlap with again
//   - how many narrower classes and members change with it
//   - of a property: what counts as a member because of its domain and range, and for whom that changes
//
// Each line has the steps of why (the shortest first), each linked to what it is about. Only what the
// files say counts, as for the checks (no full OWL reasoner): fast enough to run as you type. Pure.
import { NS, compareStrings, parse } from "./turtle.js";
import { Graph } from "./store.js";
import { classIndex, ownRules, unsatisfiable } from "./ontology.js";
import { valueIndex } from "./values.js";
import { Reasoner } from "./el.js";
import { runTests, nameIndex, withNames, OUTCOMES } from "./testcards.js";
import { dataEffects } from "./datause.js";
import { lostLinks, whereWords } from "./contrasts.js";
import { an } from "./fields.js";

const THING = NS.owl + "Thing";
const RDF_TYPE = NS.rdf + "type";
const named = (t) => t && t.t === "iri";

/** The steps from x up to y, the shortest way: [{text, focus}], or null. */
function chain(k, x, y, nm) {
  if (x === y) return [];
  const back = new Map([[x, null]]);
  const queue = [x];
  while (queue.length) {
    const c = queue.shift();
    for (const p of [...(k.parents.get(c) || [])].sort(compareStrings)) {
      if (back.has(p)) continue;
      back.set(p, c);
      if (p === y) {
        const steps = [];
        for (let a = p; back.get(a) !== null; a = back.get(a)) steps.unshift({ text: `${nm(back.get(a))} is a kind of ${nm(a)}.`, focus: back.get(a) });
        return steps;
      }
      queue.push(p);
    }
  }
  return null;
}

/**
 * What saving changes. before, after: the graph now and as it would be (Ontology.afterSave). self: the
 * class, property or individual being edited; kind: "class", "property" or "individual"; names: its names (they may be new).
 * name(iri): a name for the sentences. tests: the test cards ([{text, module, file}]).
 * Returns [{sign: "+" | "-" | "!", text, why: [{text, focus}], focus}], most important first.
 */
export function consequences(before, after, { self, kind = "class", names = [], name, tests = [] }) {
  const kb = classIndex(before), ka = classIndex(after);
  const nm = name;
  const out = testLines(before, after, { self, kind, names, name, tests });
  if (kind === "property") return sorted([...out, ...propertyLines(before, after, { self, kb, ka, nm })]);
  const typesOf = (g, x) => g.objects({ t: "iri", v: x }, RDF_TYPE).filter(named).map((o) => o.v).filter((t) => t !== NS.owl + "NamedIndividual");
  // What self is a kind (or member) of: {class: steps}, nearest first.
  const ups = (g, k) => {
    const found = new Map();
    if (kind === "individual") {
      for (const t of typesOf(g, self).sort(compareStrings)) {
        for (const a of k.up(t)) if (!found.has(a) && a !== THING) found.set(a, () => [{ text: `${nm(self)} is ${an(nm(t))}.`, focus: self }, ...chain(k, t, a, nm)]);
      }
    } else {
      for (const a of k.up(self).slice(1)) if (a !== THING) found.set(a, () => chain(k, self, a, nm));
    }
    return found;
  };
  // What follows too (termloom's reasoner): the classes it is a kind of through its rules, domains, ranges.
  const rb = before.memo("reasoner", () => new Reasoner(before, { name: nm }));
  const ra = after.memo("reasoner", () => new Reasoner(after, { name: nm }));
  const inferred = (g, k, r) => {
    const found = ups(g, k);
    if (!r.never(self)) for (const a of [...r.superclasses(self)].sort(compareStrings)) if (!found.has(a)) found.set(a, () => r.why(self, a));
    return found;
  };
  const upB = inferred(before, kb, rb), upA = inferred(after, ka, ra);
  if (ra.never(self) && !rb.never(self) && !unsatisfiable(after, [self], nm).length) {
    out.push({ sign: "!", rank: 0, text: `${nm(self)} ${kind === "individual" ? "contradicts the ontology" : "can never have members"}.`, why: ra.why(self, NS.owl + "Nothing"), focus: self });
  }
  const gained = [...upA.keys()].filter((a) => !upB.has(a));
  const lost = [...upB.keys()].filter((a) => !upA.has(a));
  const is = kind === "individual" ? "a member of" : "a kind of";

  // What it is now, or no longer, a kind of.
  for (const a of gained) {
    const why = upA.get(a)();
    out.push({ sign: "+", rank: 2, text: `${nm(self)} is now also ${is} ${nm(a)}.`, why: why.length > 1 ? why : [], focus: a }); // one step says no more than the line
  }
  for (const a of lost) out.push({ sign: "-", rank: 2, text: `${nm(self)} is no longer ${is} ${nm(a)}.`, why: upB.get(a)().map((w) => ({ ...w, text: `Before: ${w.text}` })), focus: a });
  // The rules that come with them.
  const ruleText = (r) => `${nm(r.prop)} ${r.kind === "some" ? "some" : r.kind === "only" ? "only" : r.kind === "min" ? `at least ${r.n}` : `at most ${r.n}`}${r.filler ? ` ${nm(r.filler)}` : ""}`;
  const rulesFrom = (g, from) => from.flatMap((a) => ownRules(g, a));
  const keyOf = (r) => `${r.owner} ${r.prop} ${r.kind} ${r.n} ${r.filler}`;
  const rulesNow = new Set(rulesFrom(after, [...upA.keys()]).map(keyOf)), rulesWas = new Set(rulesFrom(before, [...upB.keys()]).map(keyOf));
  for (const r of rulesFrom(after, gained)) if (!rulesWas.has(keyOf(r))) out.push({ sign: "+", rank: 3, text: `Every ${nm(self)} now also has a rule from ${nm(r.owner)}: ${ruleText(r)}.`, why: [...upA.get(r.owner)(), { text: `Every ${nm(r.owner)}: ${ruleText(r)}.`, focus: r.owner }], focus: r.owner });
  for (const r of rulesFrom(before, lost)) if (!rulesNow.has(keyOf(r))) out.push({ sign: "-", rank: 3, text: `${nm(self)} no longer has the rule from ${nm(r.owner)}: ${ruleText(r)}.`, why: [], focus: r.owner });
  // Never overlaps.
  const apartFrom = (k, upsOf) => {
    const found = new Map();
    for (const u of [self, ...upsOf.keys()]) for (const d of [...(k.disjoint.get(u) || [])].sort(compareStrings)) if (!found.has(d)) found.set(d, u);
    return found;
  };
  const apartB = apartFrom(kb, upB), apartA = apartFrom(ka, upA);
  for (const [d, u] of apartA) {
    if (apartB.has(d) || d === self) continue;
    out.push({ sign: "+", rank: 4, text: `${nm(self)} now never overlaps with ${nm(d)}.`, why: [...(u === self ? [] : upA.get(u)()), { text: `${nm(u)} and ${nm(d)} never overlap.`, focus: u }], focus: d, apart: d });
  }
  for (const [d] of apartB) if (!apartA.has(d) && d !== self) out.push({ sign: "-", rank: 4, text: `${nm(self)} and ${nm(d)} may overlap now.`, why: [], focus: d, apart: d });
  if (kind === "class") out.push(...valueLines(before, after, self, nm));
  // Narrower classes and members change with it.
  if (kind === "class" && (gained.length || lost.length)) {
    const children = new Map();
    for (const [c, ps] of ka.parents) for (const p of ps) (children.get(p) || children.set(p, []).get(p)).push(c);
    const below = new Set();
    const stack = [...(children.get(self) || [])];
    while (stack.length) { const c = stack.pop(); if (c !== self && !below.has(c)) { below.add(c); stack.push(...(children.get(c) || [])); } }
    const members = new Set();
    for (const c of [self, ...below]) {
      for (const x of after.subjects(RDF_TYPE, { t: "iri", v: c })) if (named(x)) members.add(x.v);
      for (const v of valueIndex(after).of.get(c) || []) members.add(v);
    }
    const list = (xs) => { const s = [...xs].map(nm).sort(compareStrings); return s.slice(0, 3).join(", ") + (s.length > 3 ? ` and ${s.length - 3} more` : ""); };
    const what = gained.length ? `now also ${gained.map(nm).join(", ")}` : `no longer ${lost.map(nm).join(", ")}`;
    if (below.size) out.push({ sign: "·", rank: 5, text: `${below.size === 1 ? "1 narrower class changes" : `${below.size} narrower classes change`} with it (${what}): ${list(below)}.`, why: [], focus: "" });
    if (members.size) out.push({ sign: "·", rank: 5, text: `${members.size === 1 ? "1 member changes" : `${members.size} members change`} with it: ${list(members)}.`, why: [], focus: "" });
  }
  return sorted(out);
}

/** The terms that are now, or no longer, values of class `cls` (values.js). `both`: only terms that were there and still are. */
function valueLines(before, after, cls, nm, both = false) {
  const values = (g) => new Set(valueIndex(g).of.get(cls) || []);
  const old = values(before), its = values(after), out = [];
  const isTerm = (g, v) => g.has({ t: "iri", v }, RDF_TYPE, { t: "iri", v: NS.skos + "Concept" });
  const line = (sign, from, to, how) => {
    const list = [...to].filter((v) => !from.has(v) && (!both || (isTerm(before, v) && isTerm(after, v)))).sort((a, b) => compareStrings(nm(a), nm(b)));
    if (!list.length) return;
    const names = list.length > 4 ? `${list.slice(0, 3).map(nm).join(", ")} and ${list.length - 3} more` : list.map(nm).join(", ").replace(/, ([^,]*)$/, " and $1");
    out.push({ sign, rank: 2, text: `${names} ${list.length === 1 ? `is ${how} a value` : `are ${how} values`} of ${nm(cls)}.`, why: [], focus: list[0] });
  };
  line("+", old, its, "now");
  line("-", its, old, "no longer");
  return out;
}

const sorted = (out) => out.sort((a, b) => a.rank - b.rank).map(({ rank, ...x }) => x);
const was = (steps) => steps.map((w) => ({ ...w, text: `Before: ${w.text}` }));

/** Test cards whose outcome changes. */
function testLines(before, after, { self, kind, names, name, tests }) {
  if (!tests.length) return [];
  const ix = nameIndex(before);
  const old = runTests(before, tests, { name, names: ix });
  return runTests(after, tests, { name, names: withNames(ix, self, kind, names) }).flatMap((r, i) => {
    if (r.outcome === old[i].outcome) return [];
    const sign = r.outcome === "holds" ? "+" : r.outcome === "contradicts" || r.outcome === "cannot-run" ? "!" : "-";
    return [{ sign, rank: sign === "!" ? 0 : 1, text: `The test "${r.text}" now ${r.outcome === "absent" ? "doesn't follow any more" : OUTCOMES[r.outcome]}.`,
      why: r.outcome === "absent" ? was(old[i].why) : r.why, focus: r.about[0] || "" }];
  });
}

/** What a property's domain and range make of whatever has it, or is linked by it. People who know databases take a
 * domain for a check that refuses the rest; it is a conclusion about everything that has the property. */
function propertyLines(before, after, { self, kb, ka, nm }) {
  const out = [];
  const rb = before.memo("reasoner", () => new Reasoner(before, { name: nm }));
  const ra = after.memo("reasoner", () => new Reasoner(after, { name: nm }));
  // The classes said of it, or of a broader property: only named ones, and not a kind of value.
  const said = (g, r, end) => new Set([...r.closure(self)].flatMap((p) => g.objects({ t: "iri", v: p }, NS.rdfs + end)).filter(named).map((o) => o.v)
    .filter((c) => c !== THING && c !== NS.rdfs + "Literal" && !c.startsWith(NS.xsd)));
  const all = (k, classes) => new Set([...classes].flatMap((c) => k.up(c)));
  const has = `"${nm(self)}"`;
  const now = [], gone = [];
  for (const end of ["domain", "range"]) {
    const old = said(before, rb, end), its = said(after, ra, end);
    const wasAll = all(kb, old), isAll = all(ka, its);
    for (const c of [...its].filter((x) => !wasAll.has(x)).sort(compareStrings)) {
      // Narrowed: about whom it now says more.
      const wide = [...old].find((x) => ka.up(c).includes(x));
      const who = wide ? `Every ${nm(wide)}` : "Anything";
      now.push(c);
      out.push({ sign: "+", rank: 2, text: end === "domain" ? `${who} with ${has} now counts as ${an(nm(c))}.` : `${who} that ${has} links to now counts as ${an(nm(c))}.`,
        why: [{ text: `A ${end} refuses nothing: it says what follows for everything ${end === "domain" ? "with" : "linked by"} ${has}.`, focus: self },
          { text: `To refuse data instead, add a check on data to the class${wide ? `, and leave the ${end} at ${nm(wide)}` : ""}.`, focus: c }], focus: c });
    }
    for (const c of [...old].filter((x) => !isAll.has(x)).sort(compareStrings)) {
      gone.push(c);
      out.push({ sign: "-", rank: 2, text: end === "domain" ? `Having ${has} no longer makes something ${an(nm(c))}.` : `Being linked by ${has} no longer makes something ${an(nm(c))}.`, why: [], focus: c });
    }
  }
  if (!now.length && !gone.length) return out;
  // For whom that changes: the classes whose rules have the property, and the individuals that do.
  const people = new Set([...after.subjects(RDF_TYPE, { t: "iri", v: NS.owl + "NamedIndividual" })].filter(named).map((s) => s.v));
  const classes = [...after.subjects(RDF_TYPE, { t: "iri", v: NS.owl + "Class" })].filter(named).map((s) => s.v);
  const every = [...new Set([...classes, ...people])].sort(compareStrings);
  const is = (r, x, c) => r.superclasses(x).has(c);
  const never = every.filter((x) => ra.never(x) && !rb.never(x));
  for (const x of never.slice(0, 3)) out.push({ sign: "!", rank: 0, text: `${nm(x)} ${people.has(x) ? "now contradicts the ontology" : "can now never have members"}.`, why: ra.why(x, NS.owl + "Nothing"), focus: x });
  if (never.length > 3) out.push({ sign: "!", rank: 0, text: `So ${never.length === 4 ? "is 1 other" : `are ${never.length - 3} others`}: ${never.slice(3, 6).map(nm).join(", ")}${never.length > 6 ? "…" : ""}.`, why: [], focus: "" });
  const lines = (c, sign, from, to) => {
    const found = every.filter((x) => x !== c && !ra.never(x) && !rb.never(x) && is(to, x, c) && !is(from, x, c));
    const word = sign === "+" ? "now also" : "no longer";
    const tell = (x) => (sign === "+" ? to.why(x, c) : was(to.why(x, c)));
    for (const person of [false, true]) {
      const list = found.filter((x) => people.has(x) === person);
      const one = person ? "a member of" : "a kind of", many = person ? "individuals are" : "classes are";
      if (list.length > 3) out.push({ sign: "·", rank: 3, text: `${list.length} ${many} ${word} ${one} ${nm(c)}: ${list.slice(0, 3).map(nm).join(", ")} and ${list.length - 3} more.`, why: tell(list[0]), focus: c });
      else for (const x of list) out.push({ sign, rank: 3, text: `${nm(x)} is ${word} ${one} ${nm(c)}.`, why: tell(x), focus: x });
    }
  };
  for (const c of new Set(now)) lines(c, "+", rb, ra);
  for (const c of new Set(gone)) lines(c, "-", ra, rb);
  return out;
}

/**
 * What a proposal does, for its pull request (termloom diff): files before and after ({path: Turtle}),
 * the test cards before and after ([{text, module, file}]), and the classes, properties and individuals it changes
 * (IRIs). data: where data uses each entity (datause.js); lang: the default language; external: the files of the
 * ontologies used read-only, or outside: their graph. Returns {tests:
 * [{text, file, outcome, before, why}] (changed or new, most important first), data: [{sign, text}] (what
 * the change does to the data that uses what it changes), effects: [{sign, text, why}] (the consequences of
 * the changed classes, properties and individuals, without the test lines), counts: {outcome: n} (every test card
 * after)}. Files that can't be read are left out (validate reports them).
 */
export function proposalEffects({ before, after, testsBefore = [], testsAfter = [], subjects = [], data = [], lang = "en", external = {}, externalBefore = null, outside = null }) {
  const graph = (files) => {
    const g = new Graph();
    for (const text of Object.values(files)) {
      try { for (const t of parse(text).triples) g.add(t); } catch { /* validate says so */ }
    }
    return g;
  };
  const gb = graph(before), ga = graph(after);
  const theirs = testsBefore.length || testsAfter.length ? outside || (Object.keys(external).length ? graph(external) : null) : null;
  ga.outside = theirs; // for the test cards
  gb.outside = externalBefore ? graph(externalBefore) : theirs; // another version of them
  const ixa = nameIndex(ga), ixb = nameIndex(gb), ixo = theirs && nameIndex(theirs);
  const name = (v) => ixa.label.get(v) || ixb.label.get(v) || ixo?.label.get(v) || v.split(/[/#]/).pop();
  const was = new Map(runTests(gb, testsBefore, { name }).map((r) => [r.text, r]));
  const RANK = { contradicts: 0, "cannot-run": 0, absent: 1, holds: 2 };
  const tests = [];
  const counts = {};
  for (const r of runTests(ga, testsAfter, { name })) {
    counts[r.outcome] = (counts[r.outcome] || 0) + 1;
    const b = was.get(r.text);
    if (b && b.outcome === r.outcome) continue;
    tests.push({ text: r.text, file: r.file, outcome: r.outcome, before: b ? b.outcome : null, words: r.words,
      why: r.outcome === "absent" && b ? b.why.map((w) => ({ ...w, text: `Before: ${w.text}` })) : r.why });
  }
  for (const g of [gb, ga]) { g.outside = null; g.forget(); } // the effects are about the project's own classes
  tests.sort((x, y) => RANK[x.outcome] - RANK[y.outcome]);
  const kindOf = (g, v) => {
    const types = g.objects({ t: "iri", v }, RDF_TYPE).filter(named).map((o) => o.v);
    if (types.includes(NS.owl + "Class") || types.includes(NS.rdfs + "Class")) return "class";
    if (types.includes(NS.owl + "ObjectProperty") || types.includes(NS.owl + "DatatypeProperty")) return "property";
    return types.includes(NS.owl + "NamedIndividual") ? "individual" : "";
  };
  const effects = [], said = new Set();
  const touched = [];
  for (const v of [...subjects].sort(compareStrings)) touched.push(...dataEffects(gb, ga, v, data, { name, lang }));
  touched.sort((x, y) => (x.sign === "!" ? 0 : 1) - (y.sign === "!" ? 0 : 1));
  for (const v of [...subjects].sort(compareStrings)) {
    const kind = kindOf(gb, v);
    if (!kind || kind !== kindOf(ga, v)) continue; // new or removed: the list of changes says so
    for (const c of consequences(gb, ga, { self: v, kind, name })) {
      const pair = c.apart && c.sign + [v, c.apart].sort(compareStrings).join(" "); // "A and B may overlap" says it of B too
      if (pair && said.has(pair)) continue;
      if (pair) said.add(pair);
      effects.push(c);
    }
  }
  // Terms that moved: into the values of a class, or out of them.
  for (const cls of [...new Set([...valueIndex(gb).of.keys(), ...valueIndex(ga).of.keys()])].sort(compareStrings)) {
    if (!subjects.includes(cls)) effects.push(...valueLines(gb, ga, cls, name, true).map(({ rank, ...x }) => x));
  }
  // Contrasts ("not to be confused with") the change loses: a renamed term that a note still calls by its old
  // name, or a note rewritten without the contrast.
  const lost = lostLinks(gb, ga, lang).map((x) => {
    const where = whereWords(x.field, name(x.from));
    return { from: x.from, to: x.to, text: x.renamed
      ? `"${x.name}" is now called "${x.renamed}", but ${where} still says "${x.name}", so it no longer sets ${name(x.from)} apart from it. Update the note.`
      : `${where[0].toUpperCase()}${where.slice(1)} no longer sets ${name(x.from)} apart from ${name(x.to)}.` };
  });
  return { tests, data: touched, effects, counts, lost };
}
