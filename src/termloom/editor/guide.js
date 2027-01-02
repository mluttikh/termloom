// The guide: what is in a module, in five steps, and what to do next. It measures; nobody sets a step, and nothing is
// locked: the order of the steps only decides which task comes first.
//
//   1 purpose   who it is for, and the questions it must answer
//   2 words     the terms, with their definitions
//   3 order     which term is a kind of which, and what has to do with what
//   4 classes   the terms people record facts about, as classes, with relations and rules
//   5 try       the questions answered, with real or example data, and the test cards true
//
// A module whose aim is "vocabulary" (shared words) stops after step 3. Agreement (approved terms) is no step: people can
// ask for a review at any moment, so it is a count and never a task.
//
// A question that somebody answered with a no (guideanswers.js) isn't asked again: it is in `answered`.
//
// checks.js works it out with the checks. The module's page in the editor (guideview.js) and `termloom guide` show it, with the
// words that are here. scripts/replay_guide.py replays it on old versions of a vocabulary: run it after changing what the
// guide suggests.

import { schemeIri } from "./modules.js";
import { NS, iri } from "./turtle.js";
import { nameIndex, longest, norm } from "./testcards.js";
import { Reasoner } from "./el.js";
import { an } from "./fields.js";
import { guidePath, noTo, readNos, sayNo, SENTENCES } from "./guideanswers.js";

const SKOS = (n) => NS.skos + n;
const RDFS = (n) => NS.rdfs + n;
const OWL = (n) => NS.owl + n;
const CONCEPT_LINK = NS.dcterms + "subject";
export const AIMS = ["vocabulary", "ontology"];
const STEPS = { purpose: "Purpose", words: "Words", order: "Order", classes: "Classes and rules", try: "Try it" };
const STATES = { ready: "in place", begun: "begun", none: "not started" };
/** The most tasks to show at once (the others wait, `now` is false), and the fewest terms that make a start. */
const MAX_TASKS = 3, FEW_TERMS = 3;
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
 * The guide for every module: {moduleId: {aim, steps: [{key, title, state, words, detail}], note, approved, terms,
 * tasks: [{key, step, now, title, why, items, names}], answered: [{key, about, words, why}]}}.
 * `P` and `f` are checks.js's Project and Facts, `questions` {moduleId: [{question, status, data}]}, `answers` the files of
 * guideanswers.js ({path: text}), `cards` the test cards with their outcomes (testcards.js). A step's state is
 * "none", "begun" or "ready" (enough to go on). A task's items are IRIs, or pairs of them.
 */
export function guide(P, f, questions = {}, answers = {}, cards = []) {
  const classOf = classOfTerm(P), out = {};
  for (const m of P.s.modules) out[m.id] = moduleGuide(P, f, m, questions[m.id] || [], cards.filter((c) => c.module === m.id), classOf, readNos(answers[guidePath(m.id)]));
  return out;
}

function moduleGuide(P, f, m, questions, cards, classOf, nos) {
  const g = P.data, terms = f.terms.get(m.id), n = terms.length;
  const classes = f.classes.get(m.id), properties = f.properties.get(m.id);
  // Not set in ontology.yaml: questions or classes say that it must become more than shared words.
  const aim = AIMS.includes(m.aim) ? m.aim : classes.length || properties.length || questions.length || cards.length ? "ontology" : "vocabulary";
  // What it covers: the description in ontology.yaml, or on the module itself, or its guidance.
  const scheme = iri(schemeIri(P.s, m));
  const described = !!(m.description || f.text(scheme, NS.dcterms + "description") || f.text(scheme, NS.cmnsav + "usageNote"));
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
  const passed = questions.filter((q) => q.status === "pass"), open = questions.filter((q) => q.status !== "pass");
  const approved = terms.filter((t) => f.approved(t)), untrue = cards.filter((c) => c.outcome !== "holds");

  /** @type {{key: string, title: string, state: string, words: string, detail: string}[]} */
  const steps = [];
  const step = (key, some, enough, detail) => {
    const state = enough ? "ready" : some ? "begun" : "none";
    steps.push({ key, title: STEPS[key], state, words: STATES[state], detail });
  };
  const asked = questions.length ? many(questions.length, "question") : "no questions yet";
  step("purpose", described || questions.length, described && (aim === "vocabulary" || questions.length),
    (described ? "what it covers is written down" : "no description yet") + (aim === "ontology" ? `, ${asked}` : ""));
  step("words", n, n >= FEW_TERMS && n - undefinedTerms.length >= MOST * n, n ? `${n - undefinedTerms.length} of ${many(n, "term")} defined` : "no terms yet");
  step("order", loose.length < n, n && n - loose.length >= HALF * n, n ? `${inTree.length} of ${many(n, "term")} in a tree, ${related.length} with related terms` : "no terms yet");
  if (aim === "ontology") {
    step("classes", classes.length, classes.length && properties.length && !classUndefined.length,
      classes.length ? `${many(classes.length, "class", "classes")}, ${many(properties.length, "property", "properties")}` : "no classes yet");
    step("try", passed.length || cards.length > untrue.length, questions.length && !open.length && !untrue.length,
      (questions.length ? `${passed.length} of ${many(questions.length, "question")} answered` : asked)
      + (cards.length ? `, ${cards.length - untrue.length} of ${many(cards.length, "test card")} true` : ""));
  }
  const ready = (key) => steps.find((s) => s.key === key).state === "ready";

  // Every task that has something to do, in the order of the steps. `first`: its step isn't in place without it.
  const tasks = [];
  const task = (key, step, items = [], first = !ready(step)) => tasks.push({ key, step, items, first });
  // The questions of a task that are still open; those answered with a no are only mentioned.
  const answered = [];
  const unanswered = (key, items) => items.filter((x) => {
    const about = Array.isArray(x) ? x : [x], no = noTo(nos, key, about);
    if (no) answered.push({ key, about, words: sayNo(key, about.map((v) => P.label(iri(v)))), why: no.why || "" });
    return !no;
  });
  if (!described) task("describe", "purpose");
  if (aim === "ontology" && !questions.length) task("write-questions", "purpose");
  if (!m.steward) task("steward", "purpose", [], false);
  if (n < FEW_TERMS) task("add-terms", "words");
  if (undefinedTerms.length) task("define-terms", "words", iris(undefinedTerms));
  if (n >= FEW_TERMS && loose.length) task("place-terms", "order", iris(loose));
  if (aim === "ontology" && n >= FEW_TERMS) {
    const named = unanswered("choose-classes", termsNamed(g, questions.map((q) => q.question || "")).filter((v) => !classOf.has(v) && terms.some((t) => t.v === v)));
    // Only the questions tell which terms people record facts about: guesses from the tree were mostly wrong.
    if (named.length || (questions.length && !classes.length)) task("choose-classes", "classes", named);
    const kinds = unanswered("is-a", openSubclasses(P, terms, classOf));
    if (kinds.length) task("is-a", "classes", kinds);
    const pairs = unanswered("relate-classes", openRelations(P, terms, classOf));
    if (pairs.length) task("relate-classes", "classes", pairs, !properties.length);
    if (classUndefined.length) task("define-classes", "classes", iris(classUndefined));
    if (openEnds.length) task("property-ends", "classes", iris(openEnds));
    if (classes.length && open.length) task("answer-questions", "try", open.map((q) => q.question));
    if (classes.length && untrue.length) task("test-cards", "try", untrue.map((c) => c.text));
  }
  if (untranslated.length) task("translate", "words", iris(untranslated), false);
  const order = [...tasks.filter((t) => t.first), ...tasks.filter((t) => !t.first)];
  const about = { module: m.id, classes: classes.length, kept: answered.some((x) => x.key === "choose-classes") };
  const note = aim === "vocabulary" && n ? `Shared words need only these three steps. Do you also want to record facts in data? Then ${m.aim === "vocabulary" ? "set its aim to ontology in ontology.yaml" : `write a question in questions/${m.id}.yaml`}, and the guide goes on with classes.` : "";
  return { aim, steps, note, terms: n, approved: approved.length, answered, tasks: order.map((t, i) => ({ key: t.key, step: t.step, now: i < MAX_TASKS, items: t.items,
    names: t.items.slice(0, NAMED).map((x) => nameOf(P, t.key, x)), ...say(P, t, about) })) };
}

const NAMED = 5; // how many names a task gives in words; the editor links all of them
const many = (n, one, more = one + "s") => `${n} ${n === 1 ? one : more}`;
/** An item in words: a term, class or property by its name, a pair as "Return shipment – Shipment", a question as it is. */
const nameOf = (P, key, x) => (SENTENCES.has(key) ? x : Array.isArray(x) ? x.map((v) => P.label(iri(v))).join(" – ") : P.label(iri(x)));

/** A task in words: {title, why}. */
function say(P, { key, items }, { module, classes, kept }) {
  const n = items.length, terms = many(n, "term"), file = `questions/${module}.yaml`;
  const [a, b] = Array.isArray(items[0]) ? items[0].map((v) => P.label(iri(v))) : [];
  const more = n > 1 ? ` Ask the same of the other ${n === 2 ? "pair" : `${n - 1} pairs`}.` : "";
  const said = {
    describe: ["Say what this module covers", "One or two sentences that tell which words belong here and which don't. Write them under Covers in the module's guidance, or as its description in ontology.yaml."],
    "write-questions": ["Write two or three questions that it must answer",
      `Ask the people who will use it. For instance: "Which carriers deliver on Saturday?" The questions show which classes you need, and later whether the ontology works. They go in ${file}.`],
    steward: ["Name a steward", "The person or team who looks after these words. Changes of meaning wait for their approval. Set steward in ontology.yaml, such as @their-github-name."],
    "add-terms": ["Add the first terms", "Start with the words that people use every day, and that they explain to a new colleague."],
    "define-terms": [`Define ${terms}`, "A definition says what kind of thing it is, and what sets it apart from the others of that kind."],
    translate: [`Finish ${terms} in every language`, "A name or a definition is missing in one of the vocabulary's languages."],
    "place-terms": [`Look at ${terms} without a link to another term`, "Is it a kind of another term? Then give it a broader term. Does it have to do with one? Then link the two as related terms. If neither is true, leave it as it is."],
    "choose-classes": !n ? ["Choose the first classes", `${kept ? "The terms that your questions name stay terms" : "Your questions don't name a term by its name here"}. Which terms do they mean? Those are the first candidates.`]
      : [classes ? `Look at ${many(n, "more term")} that your questions name` : `Choose the first classes, from ${terms} that your questions name`,
        `Is it a kind of thing that you record facts about, one by one, such as each shipment with its weight and date? Then make it a class. Is it a value in a list, such as a mode of transport? Then it can stay a term.${classes ? "" : " This is a start: you will need more classes than the questions name."}`],
    "is-a": [`Is every ${a} ${an(b)}?`, `The one is the broader term of the other, and both have a class. If the answer is always yes, make ${a} a subclass of ${b}. If it is a part, or a role that someone has for a while, don't.${more}`],
    "relate-classes": [`What does ${a} have to do with ${b}?`, `They are related terms and both have a class, but nothing says how they belong together. Finish the sentence "${a} … ${b}", and make a relation of the verb. If it reads better from ${b} to ${a}, make it the other way round.${more}`],
    "define-classes": [`Define ${many(n, "class", "classes")}`, "Say what one member of the class is, so that two people count the same things."],
    "property-ends": [`Complete ${many(n, "property", "properties")}`, "Say which things have the property (its domain), and what its value is (its range)."],
    "answer-questions": [`Get an answer to ${many(n, "question")}`, `What is missing: a class, a relation, or data to try it with? termloom guide ${module} says it for each question.`],
    "test-cards": [`Make ${many(n, "test card")} true`, "What the ontology says doesn't lead to this yet, or contradicts it. Change the ontology, or the card when it is wrong."],
  }[key];
  return { title: said[0], why: said[1] };
}
