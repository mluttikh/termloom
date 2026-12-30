// Competency-question templates: a question in one of a few forms (after CLaRO, Keet et al. 2019) is read
// against the ontology. termloom then knows what it presupposes, and says what doesn't exist yet ("There
// is nothing called 'dangerous goods' in the ontology yet"), and it writes the SPARQL query that answers it,
// so a question needs no query of its own:
//
//   Which kinds of X are there?               X's narrower classes, or else its members (or narrower terms)
//   Which Xs are there?                       the members of X (with example data, or individuals)
//   Which Xs P (a / an / some) Y?             members of X with a value of P that is a Y (a class, or one
//                                             individual: Which shipments use transport mode road?)
//   What is the P of a X?                     the values of P of the members of X
//
// P is a property's name ("has carrier", or "carrier" for it). Pure: Python runs the queries
// (pipeline.run_questions) on the vocabulary and the question's example data.
import { valueIndex } from "./values.js";
import { NS, parse } from "./turtle.js";
import { Graph } from "./store.js";
import { nameIndex, longest, norm, ARTICLES } from "./testcards.js";
import { an } from "./fields.js";

const SUB = `<${NS.rdfs}subClassOf>`, BROADER = `<${NS.skos}broader>`, TYPE = `<${NS.rdf}type>`;
const CONCEPT_LINK = NS.dcterms + "subject"; // from a class to the term it models
const QUANTITY = new Set(["a", "an", "some", "the", "any"]);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** The name at words[from..to] exactly, of one of `kinds` (plurals allowed), or null. */
function exactly(ix, words, from, to, kinds) {
  const x = longest(ix, words, from, kinds, { to, plural: true });
  return x && x.end === to ? x : null;
}

/** A verb as a plural subject has it ("shipments use", "have") and as the property's name has it ("uses",
 * "has"): the forms to try. */
const VERB = { have: ["has"], are: ["is"], do: ["does"], go: ["goes"] };
const verbForms = (w) => [w, ...(VERB[w] || [w + "s", w + "es", w.replace(/y$/, "ies")])];

/** A property at words[from..]: its own name (with its verb as after a plural), "has <words>" for it, or without
 * the "are" that a sentence needs ("beans are grown in Huila", for the property "grown in").
 * {iri, end} or null. */
function property(ix, words, from, to = words.length) {
  let own = null;
  for (const v of verbForms(words[from] || "")) {
    const w = [v, ...words.slice(from + 1)];
    const hit = longest(ix, w, 0, ["property"], { to: to - from, plural: true });
    if (hit && (!own || hit.end + from > own.end)) own = { ...hit, end: hit.end + from };
  }
  if (words[from] === "have" || words[from] === "has") from += QUANTITY.has(words[from + 1]) ? 2 : 1;
  let has = null;
  for (let end = to; end > from && !has; end--) {
    const hit = (ix.names.get(["has", ...words.slice(from, end)].join(" ")) || []).find((x) => x.kind === "property");
    if (hit) has = { ...hit, end };
  }
  if (!own && !has && ["are", "is"].includes(words[from])) return property(ix, words, from + 1, to);
  return !own ? has : !has ? own : own.end >= has.end ? own : has;
}

/**
 * Read one question. Returns {form, query, needsData, missing: [text], notes: [text]} where form is
 * "kinds" | "members" | "relation" | "value", or null when the question isn't in one of the forms.
 */
export function readQuestion(g, text, ix = nameIndex(g)) {
  const words = norm(text).split(" ").filter(Boolean);
  const nothing = (from, to = words.length) => {
    const name = words.slice(from, to).filter((w) => !ARTICLES.has(w)).join(" ");
    return name ? `There is nothing called "${name}" in the ontology yet.` : "";
  };
  const out = (form, query, needsData, missing = [], notes = []) => {
    missing = missing.filter(Boolean);
    return { form, query: missing.length ? "" : query, needsData, missing, notes };
  };
  if (!["which", "what"].includes(words[0])) return { form: null };
  const end = words.length;
  const tail = (...ws) => ws.every((w, i) => words[end - ws.length + i] === w);
  // Which kinds of X are there? / What types of X exist?
  if (["kinds", "types", "sorts"].includes(words[1]) && words[2] === "of") {
    const to = tail("are", "there") ? end - 2 : tail("exist") ? end - 1 : -1;
    if (to > 3) {
      const x = exactly(ix, words, 3, to, ["class", "term"]);
      if (!x) return out("kinds", "", false, [nothing(3, to)]);
      return out("kinds", `SELECT DISTINCT ?kind WHERE { ?kind ${kindsOf(g, x)} }`, false);
    }
  }
  // What is the P of a X?
  if (words[0] === "what" && words[1] === "is" && words[2] === "the") {
    const of = words.lastIndexOf("of");
    if (of > 3) {
      const p = property(ix, words, 3, of);
      const from = ARTICLES.has(words[of + 1]) ? of + 2 : of + 1;
      const x = exactly(ix, words, from, end, ["class"]);
      const missing = [p && p.end === of ? "" : nothing(3, of), x ? "" : nothing(from)];
      return out("value", x && p ? `SELECT ?thing ?value WHERE { ?thing ${TYPE}/${SUB}* <${x.iri}> ; <${p.iri}> ?value }` : "", true, missing, x && p ? fits(g, ix, p.iri, x.iri) : []);
    }
  }
  if (words[0] !== "which") return { form: null };
  // Which Xs are there? / Which Xs exist?
  const to = tail("are", "there") ? end - 2 : tail("exist") ? end - 1 : -1;
  if (to > 1) {
    const x = exactly(ix, words, 1, to, ["class"]);
    return x ? out("members", `SELECT DISTINCT ?thing WHERE { ?thing ${TYPE}/${SUB}* <${x.iri}> }`, true) : out("members", "", true, [nothing(1, to)]);
  }
  // Which Xs P (a) Y? — X the longest class name that leaves a property after it.
  for (let xEnd = end - 1; xEnd > 1; xEnd--) {
    const x = exactly(ix, words, 1, xEnd, ["class"]);
    if (!x) continue;
    const p = property(ix, words, xEnd);
    if (!p) return out("relation", "", true, [`There is no property in "${words.slice(xEnd).join(" ")}" in the ontology yet.`]);
    const from = QUANTITY.has(words[p.end]) ? p.end + 1 : p.end;
    if (from >= end) return out("relation", `SELECT DISTINCT ?thing WHERE { ?thing ${TYPE}/${SUB}* <${x.iri}> ; <${p.iri}> ?value }`, true, [], fits(g, ix, p.iri, x.iri));
    const y = exactly(ix, words, from, end, ["class", "individual"]);
    if (!y) return out("relation", "", true, [nothing(from)]);
    const value = y.kind === "individual" ? `<${y.iri}>` : "?value";
    const typed = y.kind === "individual" ? "" : ` ?value ${TYPE}/${SUB}* <${y.iri}> .`;
    return out("relation", `SELECT DISTINCT ?thing WHERE { ?thing ${TYPE}/${SUB}* <${x.iri}> ; <${p.iri}> ${value} .${typed} }`, true, [], fits(g, ix, p.iri, x.iri));
  }
  // Which <unknown> …: the first word or words name nothing. Say what doesn't exist only when no class
  // starts the question at all.
  return { form: null };
}

/** How to find the kinds of x: a class's narrower classes. A class without them can have its kinds as members (Procedure
 * type: open, restricted), or only as the narrower terms of the term it models. */
function kindsOf(g, { iri: x, kind }) {
  if (kind !== "class") return `${BROADER}+ <${x}>`;
  const node = { t: "iri", v: x };
  if (g.subjects(NS.rdfs + "subClassOf", node).some((s) => s.t === "iri")) return `${SUB}+ <${x}>`;
  if (valueIndex(g).tops.has(x) || g.subjects(NS.rdf + "type", node).length) return `${TYPE} <${x}>`;
  const term = g.objects(node, CONCEPT_LINK).find((t) => g.subjects(NS.skos + "broader", t).length);
  return term ? `${BROADER}+ <${term.v}>` : `${SUB}+ <${x}>`;
}

/** Notes when a property's domain doesn't fit the class it is asked of. */
function fits(g, ix, p, x) {
  const domains = g.objects({ t: "iri", v: p }, NS.rdfs + "domain").filter((o) => o.t === "iri").map((o) => o.v);
  if (!domains.length) return [];
  const up = (c) => {
    const seen = new Set([c]), stack = [c];
    while (stack.length) for (const o of g.objects({ t: "iri", v: stack.pop() }, NS.rdfs + "subClassOf")) if (o.t === "iri" && !seen.has(o.v)) { seen.add(o.v); stack.push(o.v); }
    return seen;
  };
  const ux = up(x);
  if (domains.some((d) => ux.has(d) || up(d).has(x))) return [];
  const name = (v) => ix.label.get(v) || v.split(/[/#]/).pop();
  return [`${cap(name(p))} is for ${domains.map(name).join(" and ")}, not ${name(x)}: nothing says ${an(name(x))} has it.`];
}

/** Read questions against the project's files ({path: Turtle}): [readQuestion(text)] in order. */
export function readQuestions({ files, questions }) {
  const g = new Graph();
  for (const text of Object.values(files)) {
    try { for (const t of parse(text).triples) g.add(t); } catch { /* validate says so */ }
  }
  const ix = nameIndex(g);
  return questions.map((text) => readQuestion(g, text, ix));
}
