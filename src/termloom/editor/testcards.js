// Test cards: what the ontology must say, in plain sentences, checked by the engine (so termloom check,
// CI, the editor and the website give the same answers). They live with the competency questions, in
// questions/<module>.yaml:
//
//   - test: Every Pallet is a Shipping unit
//   - test: No Pallet is a Container
//   - test: Every Shipment has shipper exactly 1 Shipper
//   - test: Road is a Transport mode
//
// The sentences termloom understands (articles and capitals don't matter; a plural is fine with All):
//
//   Every X is a Y / All Xs are Ys         X is a kind of Y (classes), or a narrower term of Y (terms)
//   No X is a Y / No Xs are Ys             X and Y never overlap
//   Every X <property> [quantity] [Y]      X's rules (or those of what it is a kind of) say so: quantity is
//   Every X has <quantity> <noun>          a, an, some, at least n, at most n, exactly n, only, no
//   <individual> is a Y                    one of its types is (a kind of) Y
//
// Each gets an outcome, as in test-driven ontology development (Keet & Ławrynowicz):
//   holds        what the files say makes it so (with the steps: why)
//   absent       nothing says so yet: the next thing to model (not a failure)
//   contradicts  the files say the opposite (adding it would make a class that can never have members)
//   cannot run   a name in it isn't in the ontology yet (`missing`: what to make next), or the sentence isn't
//                one termloom understands
//
// Pure, on the engine's graph (store.js), without the DOM.
import { NS, compareStrings } from "./turtle.js";
import { classIndex, ownRules } from "./ontology.js";
import { classesOfValue, valueIndex } from "./values.js";
import { Reasoner } from "./el.js";
import { an } from "./fields.js";

const RDF_TYPE = NS.rdf + "type";
const OWL = (n) => NS.owl + n;
const RDFS = (n) => NS.rdfs + n;
const SKOS = (n) => NS.skos + n;
const named = (t) => t && t.t === "iri";
const node = (v) => ({ t: "iri", v });

export const OUTCOMES = {
  holds: "holds",
  absent: "doesn't follow yet",
  contradicts: "contradicts the ontology",
  "cannot-run": "can't be checked",
};
export const SENTENCES = ["Every X is a Y", "No X is a Y", "Every X has property (a, at least 2, exactly 1, only, …) Y", "an individual is a Y"];

const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, zero: 0, no: 0 };
export const ARTICLES = new Set(["a", "an", "the"]);
export const norm = (s) => s.toLowerCase().normalize("NFC").replace(/[’']/g, "'").replace(/[.!?]+$/, "").replace(/\s+/g, " ").trim();

/** The names of the graph's entities: lower-case name -> [{iri, kind}], kinds class, term, property,
 * individual. Labels in any language, other names, and the identifier. */
export function nameIndex(g) {
  return g.memo("testNames", () => {
    const kinds = new Map();
    const kindOf = (s, k) => { if (!kinds.has(s)) kinds.set(s, k); };
    for (const t of [OWL("Class"), RDFS("Class")]) for (const s of g.subjects(RDF_TYPE, node(t))) if (named(s)) kindOf(s.v, "class");
    for (const s of g.subjects(RDF_TYPE, node(SKOS("Concept")))) if (named(s)) kindOf(s.v, "term");
    for (const t of ["ObjectProperty", "DatatypeProperty", "AnnotationProperty"]) for (const s of g.subjects(RDF_TYPE, node(OWL(t)))) if (named(s)) kindOf(s.v, "property");
    for (const s of g.subjects(RDF_TYPE, node(OWL("NamedIndividual")))) if (named(s)) kindOf(s.v, "individual");
    for (const [s, , o] of g.withPredicate(RDF_TYPE)) if (named(s) && named(o) && kinds.get(o.v) === "class") kindOf(s.v, "individual");
    const names = new Map(), label = new Map();
    const values = valueIndex(g).types; // a term that is a value of a class is an individual too
    const add = (text, v) => {
      const k = norm(text);
      if (!k) return;
      const list = names.get(k) || names.set(k, []).get(k);
      if (list.some((x) => x.iri === v)) return;
      list.push({ iri: v, kind: kinds.get(v) });
      if (values.has(v) && kinds.get(v) === "term") list.push({ iri: v, kind: "individual" });
    };
    for (const [v] of kinds) {
      for (const p of [RDFS("label"), SKOS("prefLabel"), SKOS("altLabel")]) {
        for (const o of g.objects(node(v), p)) {
          if (o.t !== "lit") continue;
          add(o.v, v);
          if (!label.has(v) && p !== SKOS("altLabel") && (!o.lang || o.lang === "en")) label.set(v, o.v);
        }
      }
      const id = v.split(/[/#]/).pop();
      add(id, v);
      add(id.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[-_]/g, " "), v);
      if (!label.has(v)) for (const p of [RDFS("label"), SKOS("prefLabel")]) { const o = g.objects(node(v), p).find((x) => x.t === "lit"); if (o) { label.set(v, o.v); break; } }
    }
    return { names, label, kinds };
  });
}

/** The names a sentence may use after its subject: the project's own, and the classes and properties of the ontologies used
 * read-only (`g.outside`), such as Planned Act. A name that the project uses itself means only its own. */
export function wideIndex(g, own = nameIndex(g)) {
  if (!g.outside) return own;
  const theirs = nameIndex(g.outside);
  const names = { get: (k) => own.names.get(k) || theirs.names.get(k)?.filter((x) => x.kind === "class" || x.kind === "property") };
  return { names, label: { get: (v) => own.label.get(v) || theirs.label.get(v) }, kinds: { get: (v) => own.kinds.get(v) || theirs.kinds.get(v) } };
}

/** A name index with `texts` added as names of `v` (an entity being edited, whose names may be new). */
export function withNames(ix, v, kind, texts) {
  const names = new Map(ix.names);
  for (const text of texts) {
    const k = norm(text || "");
    if (!k) continue;
    const list = (names.get(k) || []).filter((x) => x.iri !== v);
    names.set(k, [...list, { iri: v, kind }]);
  }
  const kinds = new Map(ix.kinds).set(v, kind);
  return { names, label: ix.label, kinds };
}

/** The longest name among `words[from..]` of one of `kinds`: {iri, kind, end} (end: the word after it), or
 * null. A plural ("pallets") is found as its singular. */
export function longest(ix, words, from, kinds, { to = words.length, plural = false } = {}) {
  for (let end = to; end > from; end--) {
    const text = words.slice(from, end).join(" ");
    const tries = plural ? [text, text.replace(/ies$/, "y"), text.replace(/es$/, ""), text.replace(/s$/, "")] : [text];
    for (const t of tries) {
      const found = (ix.names.get(t) || []).filter((x) => kinds.includes(x.kind));
      if (found.length) {
        // A class before a term with the same name (the ontology's rules are about classes).
        found.sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || compareStrings(a.iri, b.iri));
        return { ...found[0], end };
      }
    }
  }
  return null;
}

/** A quantity at words[i]: {min, max, only, end}, or null. */
function quantity(words, i) {
  const w = words[i], n = (x) => (/^\d+$/.test(x || "") ? Number(x) : NUMBERS[x]);
  if (w === "a" || w === "an" || w === "some") return { min: 1, max: null, end: i + 1 };
  if (w === "only") return { only: true, end: i + 1 };
  if (w === "no") return { min: null, max: 0, end: i + 1 };
  if (w === "at" && (words[i + 1] === "least" || words[i + 1] === "most") && n(words[i + 2]) !== undefined) {
    return words[i + 1] === "least" ? { min: n(words[i + 2]), max: null, end: i + 3 } : { min: null, max: n(words[i + 2]), end: i + 3 };
  }
  if (w === "exactly" && n(words[i + 1]) !== undefined) return { min: n(words[i + 1]), max: n(words[i + 1]), end: i + 2 };
  if (n(w) !== undefined && w !== "no") return { min: n(w), max: null, end: i + 1 };
  return null;
}

/** Read a test sentence: {form: "subclass" | "disjoint" | "rule" | "type", x, y, p, q} or {error}. */
export function readTest(g, text, ix = nameIndex(g)) {
  const wide = wideIndex(g, ix); // for what is said of the subject
  const words = norm(text).split(" ").filter(Boolean);
  const missing = (list, what = "") => ({ error: "unknown", what, name: list.filter((w) => !ARTICLES.has(w)).join(" ") });
  const unknown = (from, to = words.length) => missing(words.slice(from, to));
  const skip = (i) => (ARTICLES.has(words[i]) ? i + 1 : i);
  const KINDS = ["class", "term"];
  // Every X …, Each X …, All Xs are …, No X is …, No Xs are …
  if (["every", "each", "all", "no"].includes(words[0])) {
    const plural = words[0] === "all" || (words[0] === "no" && words.includes("are"));
    // X runs to "is" / "are" (or, for a rule, to the property's first word: the longest name that fits).
    const verb = words.findIndex((w, i) => i > 0 && (w === "is" || w === "are"));
    const x = longest(ix, words, 1, KINDS, { to: verb > 0 ? verb : words.length, plural });
    if (verb > 0 && x && x.end === verb) {
      let i = skip(verb + 1);
      if (words[i] === "a" || words[i] === "kind" || words[i] === "kinds") { /* "is a kind of" */ }
      if ((words[i] === "kind" || words[i] === "kinds" || words[i] === "type") && words[i + 1] === "of") i = skip(i + 2);
      if (words[i] === "narrower" && words[i + 1] === "than") i = skip(i + 2);
      const y = longest(wide, words, i, x.kind === "term" ? ["term", "class"] : KINDS, { plural });
      if (!y || y.end !== words.length) {
        // A property whose name starts with "is": Every Lot is lot of exactly 1 Tender.
        const own = longest(wide, ["is", ...words.slice(verb + 1)], 0, ["property"]);
        if (words[0] !== "no" && x.kind === "class" && own) {
          const as = [...words.slice(0, verb), "is", ...words.slice(verb + 1)];
          const rule = readRule(wide, as, verb);
          return rule ? { form: "rule", x: x.iri, ...rule } : missingInRule(ix, wide, as, missing) || unknown(i);
        }
        return unknown(i);
      }
      return { form: words[0] === "no" ? "disjoint" : "subclass", x: x.iri, y: y.iri, kind: x.kind === "term" && y.kind === "term" ? "term" : "class" };
    }
    if (words[0] === "no" || (verb > 0 && !x && !longest(ix, words, 1, ["class"], { plural }))) return x ? { error: "grammar" } : unknown(1, verb > 0 ? verb : words.length);
    // A rule: Every X <property> [quantity] [Y], or Every X has <quantity> <noun> [that is a Y].
    for (let xEnd = words.length - 1; xEnd > 1; xEnd--) {
      const cls = longest(ix, words, 1, ["class"], { to: xEnd, plural });
      if (!cls || cls.end !== xEnd) continue;
      const rule = readRule(wide, words, xEnd);
      if (rule) return { form: "rule", x: cls.iri, ...rule };
    }
    return missingInRule(ix, wide, words, missing) || (longest(ix, words, 1, KINDS, { plural: true }) ? { error: "grammar" } : unknown(1));
  }
  // <individual> is a Y
  const verb = words.indexOf("is");
  if (verb > 0) {
    const a = longest(ix, words, 0, ["individual"], { to: verb });
    const y = longest(wide, words, skip(verb + 1), ["class"]);
    if (a && a.end === verb && y && y.end === words.length) return { form: "type", x: a.iri, y: y.iri };
    // A term with that name is not enough: "Arriva is a Company" is about the individual Arriva.
    const other = longest(ix, words, 0, ["class", "property"], { to: verb });
    if (!(a && a.end === verb) && !(other && other.end === verb)) return missing(words.slice(0, verb), "individual");
    if (a && a.end === verb && !y) return missing(words.slice(verb + 1), "class");
  }
  return { error: "grammar" };
}

/** What isn't there yet in "Every X <property> [quantity] [Y]", as a test written before the model has it:
 * {error, what, name}, or null when it can't be told. */
function missingInRule(ix, wide, words, missing) {
  const x = longest(ix, words, 1, ["class"], { plural: words[0] === "all" });
  let at = -1;
  for (let i = (x ? x.end : 1) + 1; i < words.length && at < 0; i++) if (quantity(words, i)) at = i;
  if (!x) {
    const term = longest(ix, words, 1, ["term"], { plural: words[0] === "all" });
    return term && (at > term.end || words[term.end] === "has") ? missing(words.slice(1, term.end), "class") : null;
  }
  if (at < 0) return words[x.end] === "has" && words.length > x.end + 1 ? missing(words.slice(x.end), "property") : null;
  const p = longest(wide, words, x.end, ["property"], { to: at });
  if (words[x.end] === "has" && at === x.end + 1) return missing(["has", ...words.slice(quantity(words, at).end)], "property");
  if (!p || p.end !== at) return missing(words.slice(x.end, at), "property");
  return missing(words.slice(quantity(words, at).end), "class");
}

function readRule(ix, words, i) {
  const value = (j) => {
    if (j >= words.length) return { y: null };
    if ((words[j] === "that" || words[j] === "which") && words[j + 1] === "is") j += 2;
    if (ARTICLES.has(words[j])) j++;
    const y = longest(ix, words, j, ["class"], { plural: true });
    return y && y.end === words.length ? { y: y.iri } : null;
  };
  // has <quantity> <noun …>: the property "has <noun>"
  if (words[i] === "has") {
    const q = quantity(words, i + 1);
    if (q) {
      for (let end = words.length; end > q.end; end--) {
        const p = (ix.names.get(["has", ...words.slice(q.end, end)].join(" ")) || []).find((x) => x.kind === "property");
        if (p) { const v = value(end); if (v) return { p: p.iri, q, ...v }; }
      }
    }
  }
  // <property> [quantity] [Y], or has <property> (some value)
  let p = longest(ix, words, i, ["property"]), has = false;
  if (!p && words[i] === "has") { p = longest(ix, words, i + 1, ["property"]); has = true; }
  if (!p) return null;
  const q = quantity(words, p.end) || { min: 1, max: null, end: p.end };
  const v = value(q.end);
  return v ? { p: p.iri, q, has, ...v } : null;
}

/**
 * Run test cards on graph `g`. tests: [{text, module, file}]. name(iri): a name for the words (default:
 * its label). Returns [{text, module, file, outcome, words, why: [{text, focus}], about: [iris]}].
 */
export function runTests(g, tests, { name = null, names = null } = {}) {
  if (!tests.length) return [];
  const ix = names || nameIndex(g);
  const nm = name || ((v) => ix.label.get(v) || g.outside && nameIndex(g.outside).label.get(v) || v.split(/[/#]/).pop());
  const k = classIndex(g);
  let el = null; // termloom's reasoner, made when a test needs more than the statements say directly
  const reasoner = () => el || (el = g.memo("reasoner", () => new Reasoner(g, { name: nm })));
  return tests.map((t) => ({ text: t.text, module: t.module || "", file: t.file || "", ...check(g, k, readTest(g, t.text, ix), nm, reasoner) }));
}

/** The steps from x up to y (the shortest path), as sentences: [{text, focus}], or null. */
function chain(x, y, parents, nm, words = "a kind of") {
  if (x === y) return [];
  const back = new Map([[x, null]]);
  const queue = [x];
  while (queue.length) {
    const c = queue.shift();
    for (const p of [...(parents(c) || [])].sort(compareStrings)) {
      if (back.has(p)) continue;
      back.set(p, c);
      if (p === y) {
        const steps = [];
        for (let a = p; back.get(a) !== null; a = back.get(a)) steps.unshift({ text: `${nm(back.get(a))} is ${words} ${nm(a)}.`, focus: back.get(a) });
        return steps;
      }
      queue.push(p);
    }
  }
  return null;
}

function check(g, k, read, nm, reasoner) {
  if (read.error === "unknown") {
    const words = read.what ? `There is no ${read.what} called "${read.name}" yet.` : `There is nothing called "${read.name}" in the ontology yet.`;
    return { outcome: "cannot-run", missing: read.name, words, why: [], about: [] };
  }
  if (read.error) return { outcome: "cannot-run", words: `termloom doesn't understand this sentence. It understands: ${SENTENCES.join("; ")}.`, why: [], about: [] };
  const classParents = (c) => k.parents.get(c);
  const termParents = (c) => g.objects(node(c), SKOS("broader")).filter(named).map((o) => o.v);
  const { x, y } = read;
  const about = [x, y, read.p].filter(Boolean);
  const done = (outcome, words, why = []) => ({ outcome, words, why, about });
  // Why x and y never overlap: the two chains up to a pair declared apart.
  const apartWhy = (a, b) => {
    const ua = k.up(a), ub = k.up(b);
    for (const pa of ua) for (const pb of ub) if (k.apart(pa, pb)) return [...chain(a, pa, classParents, nm), ...chain(b, pb, classParents, nm), { text: `${nm(pa)} and ${nm(pb)} never overlap.`, focus: pa }];
    return null;
  };
  if (read.form === "subclass" && read.kind === "term") {
    const steps = chain(x, y, termParents, nm, "a narrower term of");
    if (steps) return done("holds", `${nm(x)} is a narrower term of ${nm(y)}.`, steps);
    if (chain(y, x, termParents, nm)) return done("absent", `It is the other way round: ${nm(y)} is a narrower term of ${nm(x)}.`, chain(y, x, termParents, nm, "a narrower term of"));
    return done("absent", `Nothing says ${nm(x)} is a narrower term of ${nm(y)} yet.`);
  }
  if (read.form === "subclass") {
    const steps = chain(x, y, classParents, nm);
    if (steps && k.neverOverlap(x, y)) return done("contradicts", `${nm(x)} is a kind of ${nm(y)} but never overlaps with it, so ${nm(x)} can never have members.`, [...steps, ...apartWhy(x, y)]);
    if (steps) return done("holds", `Every ${nm(x)} is ${an(nm(y))}.`, steps);
    const r = reasoner();
    if (r.never(x)) return done("contradicts", `${nm(x)} can never have members.`, r.why(x, NS.owl + "Nothing"));
    if (r.isA(x, y)) return done("holds", `Every ${nm(x)} is ${an(nm(y))}: it follows from the ontology.`, r.why(x, y));
    if (k.neverOverlap(x, y)) return done("contradicts", `${nm(x)} and ${nm(y)} never overlap, so no ${nm(x)} can be ${an(nm(y))}.`, apartWhy(x, y));
    return done("absent", `Nothing says every ${nm(x)} is ${an(nm(y))} yet.`);
  }
  if (read.form === "disjoint") {
    const down = chain(x, y, classParents, nm) || chain(y, x, classParents, nm);
    if (down && k.neverOverlap(x, y)) return done("contradicts", `One is a kind of the other, but they never overlap: ${down[0] ? nm(down[0].focus) : nm(x)} can never have members.`, [...down, ...apartWhy(x, y)]);
    if (k.neverOverlap(x, y)) return done("holds", `${nm(x)} and ${nm(y)} never overlap.`, apartWhy(x, y));
    if (down) return done("contradicts", `One is a kind of the other, so ${nm(x)} and ${nm(y)} do overlap.`, down);
    return done("absent", `Nothing says ${nm(x)} and ${nm(y)} never overlap yet.`);
  }
  if (read.form === "type") {
    const types = [...new Set([...g.objects(node(x), RDF_TYPE).filter(named).map((o) => o.v).filter((c) => k.up(c)), ...classesOfValue(g, x)])];
    for (const c of types) {
      const steps = chain(c, y, classParents, nm);
      if (steps) return done("holds", `${nm(x)} is ${an(nm(y))}.`, [{ text: `${nm(x)} is ${an(nm(c))}.`, focus: x }, ...steps]);
    }
    const r = reasoner();
    if (r.never(x)) return done("contradicts", `${nm(x)} contradicts the ontology.`, r.why(x, NS.owl + "Nothing"));
    if (r.isA(x, y)) return done("holds", `${nm(x)} is ${an(nm(y))}: it follows from the ontology.`, r.why(x, y));
    for (const c of types) if (k.neverOverlap(c, y)) return done("contradicts", `${nm(x)} is ${an(nm(c))}, which never overlaps with ${nm(y)}.`, [{ text: `${nm(x)} is ${an(nm(c))}.`, focus: x }, ...apartWhy(c, y)]);
    return done("absent", `Nothing says ${nm(x)} is ${an(nm(y))} yet.`);
  }
  // A rule: what the rules of x and of what it is a kind of say about p.
  const { p, q } = read;
  const pn = (read.has ? "has " : "") + nm(p);
  const rules = k.up(x).flatMap((c) => ownRules(g, c)).filter((r) => r.prop === p);
  const fits = (r) => !y || (r.filler && (r.filler === y || k.up(r.filler).includes(y)));
  const ruleWords = (r) => `${nm(r.owner)} ${pn} ${r.kind === "some" ? "some" : r.kind === "only" ? "only" : r.kind === "min" ? `at least ${r.n}` : r.kind === "exactly" ? `exactly ${r.n}` : `at most ${r.n}`}${r.filler ? ` ${nm(r.filler)}` : ""}.`;
  const because = (r) => [...(chain(x, r.owner, classParents, nm) || []), { text: ruleWords(r), focus: r.owner }];
  const how = q.only ? "only" : q.min !== null && q.min === q.max ? `exactly ${q.min}` : q.min !== null ? (q.min === 1 ? "a" : `at least ${q.min}`) : `at most ${q.max}`;
  const wanted = `every ${nm(x)} ${pn} ${how} ${y ? nm(y) : how === "a" ? "value" : "values"}`;
  const say = wanted[0].toUpperCase() + wanted.slice(1) + ".";
  if (q.only) {
    const r = rules.find((r) => r.kind === "only" && fits(r));
    if (r) return done("holds", say, because(r));
    const clash = rules.find((r) => r.kind === "only" && y && k.neverOverlap(r.filler, y));
    if (clash) return done("contradicts", `The values of ${nm(p)} for ${an(nm(x))} are only ${nm(clash.filler)}, which never overlaps with ${nm(y)}.`, because(clash));
    return done("absent", `Nothing says ${wanted} yet.`);
  }
  const lows = rules.filter((r) => (r.kind === "some" || r.kind === "min") && fits(r));
  const highs = rules.filter((r) => r.kind === "max" && (!y || !r.filler || r.filler === y));
  const low = q.min === null || q.min === 0 ? null : lows.find((r) => r.n >= q.min);
  const high = q.max === null ? null : highs.find((r) => r.n <= q.max);
  const holdsLow = q.min === null || q.min === 0 || !!low, holdsHigh = q.max === null || !!high;
  if (holdsLow && holdsHigh) {
    if (low && high && low.owner === high.owner && low.n === high.n && low.filler === high.filler) return done("holds", say, because({ ...low, kind: "exactly" }));
    return done("holds", say, [...(low ? because(low) : []), ...(high ? because(high) : [])]);
  }
  // The opposite: fewer allowed than wanted, more required than allowed, or values that never fit.
  const tooFew = q.min ? highs.find((r) => r.n < q.min) : null;
  if (tooFew) return done("contradicts", `Every ${nm(x)} ${pn} at most ${tooFew.n}${tooFew.filler ? ` ${nm(tooFew.filler)}` : ""}, so not at least ${q.min}.`, because(tooFew));
  const tooMany = q.max !== null ? rules.find((r) => (r.kind === "some" || r.kind === "min") && r.n > q.max && (!y || fits(r))) : null;
  if (tooMany) return done("contradicts", `Every ${nm(x)} ${pn} at least ${tooMany.n}${tooMany.filler ? ` ${nm(tooMany.filler)}` : ""}, so not at most ${q.max}.`, because(tooMany));
  const only = y ? rules.find((r) => r.kind === "only" && k.neverOverlap(r.filler, y)) : null;
  if (only && q.min) return done("contradicts", `The values of ${nm(p)} for ${an(nm(x))} are only ${nm(only.filler)}, which never overlaps with ${nm(y)}.`, because(only));
  return done("absent", `Nothing says ${wanted} yet.`);
}
