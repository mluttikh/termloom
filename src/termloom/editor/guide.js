// The guide: what is in a module, in five steps, and what to do next. It measures; nobody sets a step, and nothing is
// locked: the order of the steps only decides which task comes first.
//
//   1 purpose   who it is for, and the questions it must answer
//   2 words     the terms, with their definitions
//   3 order     which term is a kind of which, and what has to do with what
//   4 classes   the terms people record facts about, as classes, with relations and rules
//   5 try       the questions answered, with real or example data
//
// A module whose aim is "vocabulary" (shared words) stops after step 3. Agreement (approved terms) is no step: people can
// ask for a review at any moment, so it is a count and never a task.
//
// Nothing shows this yet: checks.js works it out for the replay test (scripts/replay_guide.py).

import { NS, iri } from "./turtle.js";
import { nameIndex, longest, norm } from "./testcards.js";
import { Reasoner } from "./el.js";

const SKOS = (n) => NS.skos + n;
const RDFS = (n) => NS.rdfs + n;
const OWL = (n) => NS.owl + n;
const STATUS = "http://www.w3.org/ns/adms#status", APPROVED = "http://purl.org/adms/status/Completed";
const CONCEPT_LINK = NS.dcterms + "subject";
export const AIMS = ["vocabulary", "ontology"];
export const STEPS = ["purpose", "words", "order", "classes", "try"];
/** The most tasks to show at once (the guide gives them all, the most useful first), and the fewest terms that make a start. */
export const MAX_TASKS = 3, FEW_TERMS = 3;
/** A step is in place at these shares: its last few terms may wait, so they never keep a more useful task away. */
const MOST = 0.8, HALF = 0.5;

/** The terms that `texts` (the module's questions) name, longest names first: "tender procedures" is Tender procedure,
 * not Procedure. IRIs, in the order in which the questions name them. */
export function termsNamed(g, texts) {
  const ix = nameIndex(g), out = new Set();
  for (const text of texts) {
    const words = norm(text).replace(/[^\p{L}\p{N}'\- ]+/gu, " ").split(/\s+/).filter(Boolean);
    for (let i = 0; i < words.length;) {
      const hit = longest(ix, words, i, ["term"], { plural: true });
      if (hit) out.add(hit.iri);
      i = hit ? hit.end : i + 1;
    }
  }
  return [...out];
}

/** A class and all that it is a kind of, also what follows from the rules: a Supplier that is defined as an Organization that
 * won an Award is an Organization. */
function kindsOf(P, c) {
  const r = P.data.memo("reasoner", () => new Reasoner(P.data, { name: (v) => P.label(iri(v)) }));
  return new Set([c, ...r.superclasses(c)]);
}

/** The class of each term that has one (dcterms:subject): term IRI -> class IRI. */
function classOfTerm(P) {
  const out = new Map();
  for (const c of P.classes()) for (const t of P.data.objects(c, CONCEPT_LINK)) if (t.t === "iri" && !out.has(t.v)) out.set(t.v, c.v);
  return out;
}

/** Pairs of terms, one broader than the other, that both have a class, without a word yet on whether the one class is a
 * subclass of the other: [[narrower class, broader class]]. The question to ask: is every X a Y? */
function openSubclasses(P, terms, classOf) {
  const g = P.data, out = [];
  for (const t of terms) {
    const c = classOf.get(t.v);
    if (!c) continue;
    for (const b of g.objects(t, SKOS("broader"))) {
      const d = classOf.get(b.v);
      if (d && d !== c && !kindsOf(P, c).has(d)) out.push([c, d]);
    }
  }
  return out;
}

/** Pairs of related terms that both have a class, without a relation between the two (or what they are a kind of). */
function openRelations(P, terms, classOf) {
  const g = P.data, out = [], seen = new Set();
  const ends = P.properties().filter((p) => P.isA(p, OWL("ObjectProperty")))
    .map((p) => [g.objects(p, RDFS("domain")).map((o) => o.v), g.objects(p, RDFS("range")).map((o) => o.v)]);
  for (const t of terms) {
    for (const r of g.objects(t, SKOS("related"))) {
      const pair = [classOf.get(t.v), classOf.get(r.v)];
      const key = [...pair].sort().join(" ");
      if (!pair[0] || !pair[1] || pair[0] === pair[1] || seen.has(key)) continue;
      seen.add(key);
      const [a, b] = pair.map((c) => kindsOf(P, c)), some = (xs, s) => xs.some((x) => s.has(x));
      if (a.has(pair[1]) || b.has(pair[0])) continue; // the one is a kind of the other: that is their relation
      if (!ends.some(([d, e]) => (some(d, a) && some(e, b)) || (some(d, b) && some(e, a)))) out.push(pair);
    }
  }
  return out;
}

/**
 * The guide for every module: {moduleId: {aim, steps: [{key, state, counts}], approved, terms, tasks: [{key, step, items}]}}.
 * `P` and `f` are checks.js's Project and Facts, `questions` {moduleId: [{question, status, data}]}. A step's state is
 * "none", "begun" or "ready" (enough to go on). A task's items are IRIs, or pairs of them.
 */
export function guide(P, f, questions = {}) {
  const classOf = classOfTerm(P), out = {};
  for (const m of P.s.modules) out[m.id] = moduleGuide(P, f, m, questions[m.id] || [], classOf);
  return out;
}

function moduleGuide(P, f, m, questions, classOf) {
  const g = P.data, terms = f.terms.get(m.id), n = terms.length;
  const classes = f.classes.get(m.id), properties = f.properties.get(m.id);
  const aim = AIMS.includes(m.aim) ? m.aim : classes.length || P.atLeast(m, "ontology") ? "ontology" : "vocabulary";
  const has = (t, p) => g.objects(t, p).length > 0;
  const iris = (xs) => xs.map((x) => (Array.isArray(x) ? x[0].v : x.v));

  const undefinedTerms = terms.filter((t) => !f.text(t, SKOS("definition")));
  const untranslated = P.s.languages.length > 1 ? f.untranslated(m).filter(([t]) => f.text(t, SKOS("definition"))) : [];
  const placed = (t) => has(t, SKOS("broader")) || f.narrower.has(t.v);
  const isRelated = (t) => has(t, SKOS("related")) || g.subjects(SKOS("related"), t).length > 0; // it goes both ways
  const loose = terms.filter((t) => !placed(t) && !isRelated(t));
  const related = terms.filter(isRelated);
  const inTree = terms.filter(placed);
  const classUndefined = classes.filter((c) => !f.text(c, SKOS("definition")) && !f.text(c, RDFS("comment")));
  const openEnds = f.propertiesWithoutDomainOrRange(m);
  const answered = questions.filter((q) => q.status === "pass"), open = questions.filter((q) => q.status !== "pass");
  const approved = terms.filter((t) => g.objects(t, STATUS).some((o) => o.v === APPROVED));

  const state = (some, enough) => (enough ? "ready" : some ? "begun" : "none");
  /** @type {{key: string, state: string, counts: Record<string, number>}[]} */
  const steps = [
    { key: "purpose", state: state(m.description, m.description && (aim === "vocabulary" || questions.length)), counts: { questions: questions.length } },
    { key: "words", state: state(n, n >= FEW_TERMS && n - undefinedTerms.length >= MOST * n), counts: { terms: n, defined: n - undefinedTerms.length } },
    { key: "order", state: state(n && loose.length < n, n && n - loose.length >= HALF * n), counts: { inTree: inTree.length, related: related.length } },
  ];
  if (aim === "ontology") steps.push(
    { key: "classes", state: state(classes.length, classes.length && properties.length && !classUndefined.length), counts: { classes: classes.length, properties: properties.length } },
    { key: "try", state: state(answered.length, questions.length && !open.length), counts: { answered: answered.length, questions: questions.length } });
  const ready = (key) => steps.find((s) => s.key === key).state === "ready";

  // Every task that has something to do, in the order of the steps. `first`: its step isn't in place without it.
  const tasks = [];
  const task = (key, step, items = [], first = !ready(step)) => tasks.push({ key, step, items, first });
  if (!m.description) task("describe", "purpose");
  if (aim === "ontology" && !questions.length) task("write-questions", "purpose");
  if (n < FEW_TERMS) task("add-terms", "words");
  if (undefinedTerms.length) task("define-terms", "words", iris(undefinedTerms));
  if (n >= FEW_TERMS && loose.length) task("place-terms", "order", iris(loose));
  if (aim === "ontology" && n >= FEW_TERMS) {
    const named = termsNamed(g, questions.map((q) => q.question || "")).filter((v) => !classOf.has(v) && terms.some((t) => t.v === v));
    // Only the questions tell which terms people record facts about: guesses from the tree were mostly wrong.
    if (named.length || (questions.length && !classes.length)) task("choose-classes", "classes", named);
    const kinds = openSubclasses(P, terms, classOf);
    if (kinds.length) task("is-a", "classes", kinds, true);
    const pairs = openRelations(P, terms, classOf);
    if (pairs.length) task("relate-classes", "classes", pairs, !properties.length);
    if (classUndefined.length) task("define-classes", "classes", iris(classUndefined));
    if (openEnds.length) task("property-ends", "classes", iris(openEnds));
    if (classes.length && open.length) task("answer-questions", "try", open.map((q) => q.question));
  }
  if (untranslated.length) task("translate", "words", iris(untranslated), false);
  const order = [...tasks.filter((t) => t.first), ...tasks.filter((t) => !t.first)];
  return { aim, steps, terms: n, approved: approved.length, tasks: order.map(({ key, step, items }) => ({ key, step, items })) };
}
