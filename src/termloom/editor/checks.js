// The project's checks: what `termloom check` reports about terms, classes, properties and
// individuals, in plain language. This is the only implementation: the editor runs it in the browser,
// and the command line and the website build run it in V8 or Node.js (engine.py).
// The rules are described in rules.json. Rules that need other tools stay in Python: SHACL shapes
// (pyshacl), competency questions (SPARQL), review campaigns and the layout of the files on disk.

import { schemeIri } from "./modules.js";
import { ADAPTED } from "./follow.js";
import { NS, iri, parse, compareStrings } from "./turtle.js";
import { Graph } from "./store.js";
import { an, FIELDS, SOURCE_FIELDS, propertyOf, withArticle, fieldNamed } from "./fields.js";
import { classesOfValue, valueIndex } from "./values.js";
import { broaderClash, classIndex, severalClasses, unsatisfiable, valueProblem } from "./ontology.js";
import { runTests, OUTCOMES } from "./testcards.js";
import { followed, Reasoner } from "./el.js";
import { reviewCards } from "./reviewcards.js";
import { NOTATION, codesOf, codeSystems, systemOf } from "./codes.js";
import { ALLOWED, aiReadiness } from "./aiready.js";
import { LIMITS, length, injection } from "./usage.js";
import { graphIndex, notConfusedWith, oneSided, whereWords } from "./contrasts.js";
import { contentWords, isCircular, normalised, writingProblems } from "./writing.js";
import { MAX_EXPERTS, handle as expertHandle } from "./experts.js";
import { nameForSource, replacementFor, shortName, sourceAt } from "./sourcefiles.js";
import { conceptShapes, termRules } from "./termrules.js";
import { joinChecks } from "./relationships.js";
import { groupIndex, groupLoops } from "./groups.js";
import { guide } from "./guide.js";

const RDF_TYPE = NS.rdf + "type";
const REPLACED = [NS.dcterms + "isReplacedBy", "https://schema.org/supersededBy"]; // "use this one instead"
const SKOS = (n) => NS.skos + n;
const RDFS = (n) => NS.rdfs + n;
const OWL = (n) => NS.owl + n;
const DCTERMS_TITLE = NS.dcterms + "title";
const CONCEPT_LINK = NS.dcterms + "subject";
const MODULE_LINK = RDFS("isDefinedBy");
const ADMS = NS.adms;
const CLASS_TYPES = [OWL("Class"), RDFS("Class")];
const PROPERTY_KINDS = [[OWL("ObjectProperty"), "object"], [OWL("DatatypeProperty"), "datatype"],
  [OWL("AnnotationProperty"), "annotation"], [NS.rdf + "Property", "property"]];
const MANY_TOP_TERMS = 12;
const RETIRED = ["http://purl.org/adms/status/Deprecated", "http://purl.org/adms/status/Withdrawn"];
/** A tombstone: retired, replaced by something else, and not in the tree (as a renamed IRI is left). */
function isTombstone(g, s) {
  return g.objects(s, NS.dcterms + "isReplacedBy").some((o) => o.t === "iri")
    && (g.objects(s, ADMS + "status").some((o) => RETIRED.includes(o.v)) || g.objects(s, OWL("deprecated")).some((o) => o.v === "true"));
}
const COMPOUND = /\s(and|or|&)\s|\//i;
const ERROR = "error", WARNING = "warning", INFO = "info";
const ORDER = { error: 0, warning: 1, info: 2 };

const CASE_EXPLANATION = "On Windows and macOS these are the same file name, so one would overwrite the other "
  + "when the repository is checked out. Rename one of them.";
const ID_CASE_EXPLANATION = "That confuses people and tools, and on Windows and macOS their files and web pages "
  + "(c/<identifier>.html) count as the same file, so one would overwrite the other. Rename one of them.";

const byString = (a, b) => compareStrings(String(a), String(b));
const sortedStrings = (xs) => [...xs].sort(byString);
/** Paths in the order Python sorts them: folder by folder. */
export function comparePaths(a, b) {
  const x = a.split("/"), y = b.split("/");
  for (let k = 0; k < Math.min(x.length, y.length); k++) if (x[k] !== y[k]) return compareStrings(x[k], y[k]);
  return x.length - y.length;
}
const isIri = (t) => t && t.t === "iri";
const isLit = (t) => t && t.t === "lit";
const lower = (s) => s.trim().toLowerCase();
/** The literals' texts by language ("" for none), as Facts.texts. */
function textsOf(g, node, pred) {
  const out = new Map();
  for (const o of g.objects(node, pred)) if (isLit(o)) { const l = o.lang || ""; if (!out.has(l)) out.set(l, []); out.get(l).push(o.v); }
  return out;
}

/** A project: its files read into one graph, with what the messages need (names, short forms). */
export class Project {
  /** @param {import("./project-data").ProjectSettings} settings */
  constructor(settings, files, external = {}) {
    this.s = settings;
    this.data = new Graph();
    this.external = new Graph();
    this.outsideFolders = this.outsideTyped = null; // made when they are needed
    this.subjectFiles = new Map(); // IRI -> paths of the files that say something about it
    this.errors = []; // [{path, message}]: files this parser can't read
    this.files = [];
    this.prefixes = { ...settings.prefixes };
    // Namespace -> the prefixes the project's files and settings give it (readiness: one prefix each).
    const uses = new Map(Object.entries(settings.prefixes || {}).map(([p, v]) => [v, new Set([p])]));
    for (const path of Object.keys(files).sort(comparePaths)) {
      let parsed;
      try { parsed = parse(files[path]); } catch (e) { this.errors.push({ path, message: e.message }); continue; }
      this.files.push(path);
      for (const [p, v] of Object.entries(parsed.prefixes)) if (p) (uses.get(v) || uses.set(v, new Set()).get(v)).add(p);
      const ns = new Set(Object.values(this.prefixes));
      for (const [p, v] of Object.entries(parsed.prefixes)) if (p && !(p in this.prefixes) && !ns.has(v)) { this.prefixes[p] = v; ns.add(v); }
      for (const t of parsed.triples) if (!this.data.has(t[0], t[1].v, t[2])) this.data.add(t);
      const subjects = new Set(parsed.triples.filter(([x]) => x.t === "iri").map(([x]) => x.v));
      for (const v of subjects) {
        if (!this.subjectFiles.has(v)) this.subjectFiles.set(v, []);
        this.subjectFiles.get(v).push(path);
      }
    }
    for (const path of Object.keys(external).sort(comparePaths)) {
      try { for (const t of parse(external[path]).triples) if (!this.external.has(t[0], t[1].v, t[2])) this.external.add(t); }
      catch (e) { this.errors.push({ path, message: e.message }); }
    }
    if (this.external.size) this.data.outside = this.external;
    this.prefixUses = Object.fromEntries([...uses].filter(([, ps]) => ps.size > 1).map(([v, ps]) => [v, sortedStrings(ps)]));
    this.lang = settings.defaultLanguage;
    this.schemes = new Map(settings.modules.map((m) => [schemeIri(settings, m), m]));
  }

  // -- names, as project.py -------------------------------------------------------------------------
  named(g, node) { return [SKOS("prefLabel"), RDFS("label"), DCTERMS_TITLE].some((p) => g.objects(node, p).length); }
  label(node, lang = this.lang) {
    if (!node) return "";
    const g = this.external.size && !this.named(this.data, node) && this.named(this.external, node) ? this.external : this.data;
    let labels = g.objects(node, SKOS("prefLabel"));
    if (!labels.length) labels = [...g.objects(node, RDFS("label")), ...g.objects(node, DCTERMS_TITLE)];
    if (labels.length) {
      for (const wanted of [lang, ""]) for (const l of labels) if (isLit(l) && (l.lang || "") === wanted) return l.v;
      return [...labels].sort((a, b) => byString(a.v, b.v))[0].v;
    }
    const s = node.v;
    const last = s.slice(s.lastIndexOf("/") + 1);
    return last.slice(last.lastIndexOf("#") + 1) || s;
  }
  curie(node) {
    const s = node.v;
    let best = null;
    for (const [p, ns] of Object.entries(this.prefixes)) if (s.startsWith(ns) && (best === null || ns.length > best[1].length)) best = [p, ns];
    return best ? `${best[0]}:${s.slice(best[1].length)}` : s;
  }
  /** What the scope notes and usage rules name (contrasts.js), worked out once. */
  contrasts() { return (this._contrasts ||= graphIndex(this.data, this.lang)); }
  describe(node) {
    const l = this.label(node), c = this.curie(node);
    return l !== c ? `${l} (${c})` : c;
  }

  // -- what is what ---------------------------------------------------------------------------------
  typed(type) { return this.data.subjects(RDF_TYPE, iri(type)); }
  isA(node, type) { return this.data.has(node, RDF_TYPE, iri(type)); }
  concepts() { return sortedStrings(new Set(this.typed(SKOS("Concept")).filter(isIri).map((x) => x.v))).map(iri); }
  inNs(node) { return isIri(node) && node.v.startsWith(this.s.ontologyNs); }
  isClass(node) { return CLASS_TYPES.some((t) => this.isA(node, t)); }
  propertyKind(node) { return (PROPERTY_KINDS.find(([t]) => this.isA(node, t)) || [, ""])[1]; }
  classes() { return sortedStrings(new Set(CLASS_TYPES.flatMap((t) => this.typed(t)).filter((x) => this.inNs(x)).map((x) => x.v))).map(iri); }
  properties() { return sortedStrings(new Set(PROPERTY_KINDS.flatMap(([t]) => this.typed(t)).filter((x) => this.inNs(x)).map((x) => x.v))).map(iri); }
  isIndividual(node) {
    if (!isIri(node) || !this.data.objects(node, RDF_TYPE).length) return false;
    if (node.v.startsWith(this.s.individualsNs)) return true;
    return this.isA(node, OWL("NamedIndividual")) && this.inNs(node);
  }
  individuals() {
    const typed = new Set(this.data.withPredicate(RDF_TYPE).map(([x]) => x).filter(isIri).map((x) => x.v));
    return sortedStrings(typed).map(iri).filter((x) => this.isIndividual(x));
  }
  typesOf(node) { return sortedStrings(this.data.objects(node, RDF_TYPE).filter((o) => isIri(o) && o.v !== OWL("NamedIndividual")).map((o) => o.v)); }
  moduleForPath(path) { return this.s.modules.find((m) => path.startsWith(m.path.replace(/^\/+|\/+$/g, "") + "/")) || null; }
  /** The one module a class or property says it belongs to (rdfs:isDefinedBy), or null. */
  moduleOf(node) {
    const found = this.data.objects(node, MODULE_LINK).filter((o) => isIri(o) && this.schemes.has(o.v)).map((o) => this.schemes.get(o.v));
    return found.length === 1 ? found[0] : null;
  }
  /** Whether `v` seems a mistake in a link to an external vocabulary: that has others beside it, but not `v`. Without any
   * beside it, it may be of another list in the same namespace, one that the copy doesn't have. */
  missingOutside(v) {
    if (!this.externalFor(v)) return false;
    const folder = (x) => x.slice(0, Math.max(x.lastIndexOf("/"), x.lastIndexOf("#")) + 1);
    this.outsideFolders ||= new Set([...this.outsideKnown].map(folder));
    return !this.outsideKnown.has(v) && this.outsideFolders.has(folder(v));
  }
  /** What the external ontologies have. Something with a name and no type was in an earlier version (files/external.py). */
  get outsideKnown() {
    return (this.outsideTyped ||= new Set(this.external.triples.filter(([x, p]) => isIri(x) && p.v === RDF_TYPE).map(([x]) => x.v)));
  }
  /** "Altitude (cco:ont00000787), which Common Core Ontologies doesn't have any more. …": in a message about a link to it. */
  goneOutside(v) {
    const title = this.externalFor(v).title, named = this.named(this.external, iri(v));
    return `${named ? this.describe(iri(v)) : this.curie(iri(v))}, which ${title} doesn't have${named ? ` any more.${this.insteadOutside(v)}` : "."}`;
  }
  /** Whether the makers of an external ontology advise against using `v`: what to say about it, or "". */
  retiredOutside(v) {
    const g = this.external, node = iri(v);
    if (!this.outsideKnown.has(v)) return "";
    const by = REPLACED.flatMap((p) => g.objects(node, p)).filter(isIri);
    if (!by.length && !g.objects(node, OWL("deprecated")).some((o) => o.v === "true" || o.v === "1")) return "";
    return `${this.describe(node)}, which ${this.externalFor(v)?.title || "its ontology"} has retired.${this.insteadOutside(v)}`;
  }
  insteadOutside(v) {
    const g = this.external, node = iri(v), by = REPLACED.flatMap((p) => g.objects(node, p)).filter((o) => isIri(o) && this.outsideKnown.has(o.v));
    if (by.length) return ` Use ${by.map((o) => this.describe(o)).join(" or ")} instead.`;
    const name = this.label(node).toLowerCase(), space = this.externalFor(v)?.namespace;
    const same = [...this.outsideKnown].filter((x) => x !== v && x.startsWith(space) && this.label(iri(x)).toLowerCase() === name);
    return same.length === 1 ? ` Another one has that name now: ${this.curie(iri(same[0]))}. Check that it means the same.` : "";
  }
  externalFor(v) {
    const fits = (this.s.external || []).filter((e) => v.startsWith(e.namespace));
    return fits.reduce((a, e) => (!a || e.namespace.length > a.namespace.length ? e : a), null);
  }
  hasText(node, ...preds) { return preds.some((p) => this.data.objects(node, p).some((o) => isLit(o) && (!o.lang || o.lang === this.lang))); }
}

/** The problems of a project: { issues: [{severity, rule, message, focus, file}], unreadable: [paths],
 * guide: what is in each module and what comes next (guide.js), ai: readiness for data and AI (aiready.js) }. `files` are the vocabulary's Turtle files
 * ({path: text}), `external` those of the external ontologies, `paths` the project's other files (for
 * names that differ only in case), `prefixes` the prefixes for short forms if the caller knows them,
 * `questions` the results of each module's competency questions ({moduleId: [{status, data}]}), for
 * the guide; `provenance` the records of AI-drafted text;
 * `guideFiles` the guide's questions that were answered with a no (guideanswers.js). */
export function checkProject({ settings, files, external = {}, paths = [], prefixes = null, questions = {}, tests = [], reviewTerms = [], provenance = [], shapes = {}, data = [], guideFiles = {} }) {
  const P = new Project(settings, files, external);
  // The shape files ({path: text}): the rules for terms (termrules.js). Unreadable ones are left to validate.
  const shapeTriples = {};
  for (const [path, text] of Object.entries(shapes)) { try { shapeTriples[path] = parse(text).triples; } catch { /* a syntax error, reported by validate */ } }
  P.termRules = termRules(shapeTriples);
  if (prefixes) P.prefixes = { ...prefixes }; // as the caller read them from every file, shapes too
  const issues = [];
  const add = (severity, rule, node, text) => {
    const subject = node ? P.describe(node) : "";
    const where = isIri(node) ? (P.subjectFiles.get(node.v) || [])[0] || "" : "";
    issues.push({ severity, rule, message: subject ? `${subject}: ${text}` : text, focus: node ? node.v : "", file: where });
  };
  skosChecks(P, add);
  termRuleChecks(P, add, conceptShapes(shapeTriples));
  codeChecks(P, add);
  groupChecks(P, add);
  structureChecks(P, add);
  owlChecks(P, add);
  individualChecks(P, add);
  valueChecks(P, add);
  reasonerChecks(P, add, issues);
  moduleChecks(P, add);
  textChecks(P, add);
  contrastChecks(P, add);
  writingChecks(P, add);
  acrossTermChecks(P, add);
  expertChecks(P, add);
  sourceChecks(P, add);
  caseChecks(P, issues, paths);
  // The data's foreign keys against the relationships they are bound to (relationships.js): data is the pinned
  // binding manifests as data.py for_editor gives them.
  for (const r of joinChecks(P.data, data, { name: (v) => P.label(iri(v)), own: (v) => P.inNs(iri(v)) })) add(r.severity, r.rule, iri(r.prop), r.text);
  // Test cards (testcards.js): one that contradicts the ontology is a warning, as a competency question it
  // doesn't answer; a sentence termloom doesn't understand an error, as a query that fails. A name that isn't
  // there yet is a note: tests are written first. "Doesn't follow yet" is what to model next: not a problem.
  const cards = runTests(P.data, tests, { name: (v) => P.label(iri(v)) });
  for (const r of cards) {
    if (r.outcome === "contradicts") issues.push({ severity: WARNING, rule: "test-card", message: `${r.file}: the test "${r.text}" ${OUTCOMES.contradicts}: ${r.words}`, focus: r.about[0] || "", file: r.file });
    if (r.outcome === "cannot-run") issues.push({ severity: r.missing ? INFO : ERROR, rule: "test-card", message: `${r.file}: the test "${r.text}" ${OUTCOMES["cannot-run"]}: ${r.words}`, focus: "", file: r.file });
  }
  // A term with a module's identifier: what follows from that (two definitions, say) would only hide the cause.
  const mixed = new Set(issues.filter((i) => i.rule === "module-identifier").map((i) => i.focus));
  if (mixed.size) issues.splice(0, issues.length, ...issues.filter((i) => !mixed.has(i.focus) || i.severity === ERROR || !["shape", "circular-definition"].includes(i.rule)));
  issues.sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || compareStrings(a.file, b.file) || compareStrings(a.message, b.message));
  // Review cards (reviewcards.js) for the terms of review campaigns that ask with cards.
  const review = reviewTerms.length ? reviewCards(P.data, reviewTerms, { name: (v) => P.label(iri(v)), lang: P.lang }) : {};
  const f = new Facts(P);
  return { issues, unreadable: P.errors.map((e) => e.path), tests: cards, reviewCards: review,
    ai: aiReadiness(P, f, { provenance, issues }), follows: followsFrom(P), guide: guide(P, f, questions, guideFiles, cards) };
}

// -- the rules for terms, from the shapes ---------------------------------------------------------------

/** How many values of a property a term has, and needs, as the vocabulary's shapes say (sh:minCount, sh:maxCount,
 * sh:uniqueLang of the node shapes for skos:Concept): the same as `termloom check` finds with pyshacl, so that
 * the editor shows them as you work. validate leaves these out (rule "shape"), and reports pyshacl's. */
function termRuleChecks(P, add, shapes) {
  const g = P.data;
  const LEVEL = { error: ERROR, warning: WARNING, info: INFO };
  for (const c of P.concepts()) {
    for (const s of shapes) {
      if (s.off) continue;
      const values = g.objects(c, s.path);
      const perLang = new Map();
      for (const o of values) if (isLit(o) && o.lang) perLang.set(o.lang, (perLang.get(o.lang) || 0) + 1);
      const missing = s.min !== null && values.length < s.min;
      const broken = missing || (s.max !== null && values.length > s.max)
        || (s.unique && [...perLang.values()].some((n) => n > 1));
      // A draft may still wait for its definition; an approved term may not (validate.py: the same).
      const waits = missing && !s.graded && s.path === SKOS("definition") && g.objects(c, ADMS + "status").some((o) => o.v === P.s.statuses.draft);
      if (broken) add(waits ? WARNING : LEVEL[s.severity], "shape", c, s.message || `does not meet the rule for ${P.curie(iri(s.path))}.`);
    }
  }
}

// -- SKOS quality rules -----------------------------------------------------------------------------

function skosChecks(P, add) {
  const g = P.data;
  const concepts = P.concepts();
  const isConcept = new Set(concepts.map((c) => c.v));
  const schemes = new Set(P.typed(SKOS("ConceptScheme")).map((x) => x.v));
  const base = P.s.baseIri;
  const byLabel = new Map(); // scheme, language, name -> [terms]
  for (const c of concepts) {
    // SKOS allows several scope notes; a vocabulary has one per language (the editor shows them all, with Join),
    // unless its shapes say how many (termrules.js): then termRuleChecks checks that.
    if (!P.termRules.scopeNotes.declared) for (const [lang, notes] of textsOf(g, c, SKOS("scopeNote"))) {
      if (notes.length > 1) add(WARNING, "one-scope-note-per-language", c, `has ${notes.length} scope notes in '${lang || "no language"}'. Join them into one in the editor, or delete the one that's wrong.`);
    }
    const perLang = textsOf(g, c, SKOS("prefLabel"));
    for (const [lang, labels] of perLang) {
      if (labels.length > 1) add(ERROR, "one-name-per-language", c, `has ${labels.length} preferred names in '${lang || "no language"}': ${sortedStrings(labels).join(", ")}. Keep one; the others can be other names.`);
      for (const scheme of g.objects(c, SKOS("inScheme"))) {
        for (const label of labels) {
          const k = JSON.stringify([scheme.v, lang, lower(label)]);
          if (!byLabel.has(k)) byLabel.set(k, { scheme, lang, label: lower(label), members: [] });
          byLabel.get(k).members.push(c.v);
        }
      }
    }
    const pref = new Set(g.objects(c, SKOS("prefLabel")).filter(isLit).map((l) => `${l.lang || ""}\u0000${lower(l.v)}`));
    for (const alt of g.objects(c, SKOS("altLabel"))) {
      if (isLit(alt) && pref.has(`${alt.lang || ""}\u0000${lower(alt.v)}`)) add(ERROR, "synonym-equals-name", c, `has '${alt.v}' both as its name and as another name.`);
    }
    // SKOS keeps the three kinds of name apart (S13): a search-only name is neither the name nor a synonym.
    const alts = new Set(g.objects(c, SKOS("altLabel")).filter(isLit).map((l) => `${l.lang || ""}\u0000${lower(l.v)}`));
    for (const hidden of g.objects(c, SKOS("hiddenLabel"))) {
      if (!isLit(hidden)) continue;
      const k = `${hidden.lang || ""}\u0000${lower(hidden.v)}`;
      const as = pref.has(k) ? "its name" : alts.has(k) ? "another name" : "";
      if (as) add(ERROR, "search-name-equals-name", c, `has '${hidden.v}' both as ${as} and as a search-only name. Remove the search-only name: the term is found by its ${as === "its name" ? "name" : "other names"} anyway.`);
    }
  }
  for (const { scheme, lang, label, members } of byLabel.values()) {
    // A tombstone may keep the name of what replaced it (a renamed term keeps its name, under a new IRI).
    const replaces = (m) => isTombstone(g, iri(m)) && g.objects(iri(m), NS.dcterms + "isReplacedBy").some((o) => members.includes(o.v));
    const distinct = new Set(members.filter((m) => !replaces(m)));
    if (distinct.size > 1) {
      const names = sortedStrings([...distinct].map((m) => P.curie(iri(m)))).join(", ");
      add(ERROR, "duplicate-name", scheme, `the name '${label}' (${lang || "no language"}) is used by more than one term: ${names}.`);
    }
  }
  for (const c of concepts) {
    const group = (x) => groupIndex(g).groups.has(x.v); // group-in-hierarchy says it
    for (const b of g.objects(c, SKOS("broader"))) if ((!isConcept.has(b.v) || !isIri(b)) && !group(b)) add(ERROR, "unknown-broader", c, `has a broader term that does not exist: ${P.curie(b)}.`);
    for (const r of g.objects(c, SKOS("related"))) if ((!isConcept.has(r.v) || !isIri(r)) && !group(r)) add(ERROR, "unknown-related", c, `has a related term that does not exist: ${P.curie(r)}.`);
    for (const s of g.objects(c, SKOS("inScheme"))) if (!schemes.has(s.v)) add(ERROR, "unknown-module", c, `belongs to a module that does not exist: ${P.curie(s)}.`);
    const hasBroader = g.objects(c, SKOS("broader")).length > 0;
    const isTop = g.objects(c, SKOS("topConceptOf")).length > 0;
    if (!hasBroader && !isTop && !isTombstone(g, c)) add(WARNING, "orphan", c, "has no broader term and is not marked as a top term, so it does not appear in the tree.");
    if (hasBroader && isTop) add(WARNING, "top-with-broader", c, "is marked as a top term but also has a broader term.");
    if (!c.v.startsWith(base)) add(WARNING, "foreign-iri", c, `has an identifier outside this project's base (${base}).`);
  }
  for (const cycle of broaderCycles(g, concepts, isConcept)) {
    const path = [...cycle, cycle[0]].map((c) => P.label(c)).join(" → ");
    add(ERROR, "hierarchy-loop", cycle[0], `is part of a loop in the hierarchy: ${path}.`);
  }
  const ancestors = new Map(concepts.map((c) => [c.v, ancestorsOf(g, c)]));
  for (const c of concepts) {
    for (const r of g.objects(c, SKOS("related"))) {
      if (ancestors.get(c.v).has(r.v) || (ancestors.get(r.v) || new Set()).has(c.v)) {
        add(WARNING, "related-and-broader", c, `is both related to and in the same branch as ${P.label(r)}; use one or the other.`);
      }
    }
  }
  qualityChecks(P, add, concepts, isConcept, ancestors);
}

// Texts that must say something: a term's names and notes (qSKOS "empty labels", "unprintable characters").
const TERM_TEXTS = FIELDS.filter((f) => f.text && ![...SOURCE_FIELDS, "comment"].includes(f.id)).map((f) => [propertyOf(f), f]);
const NAMES = new Set([SKOS("prefLabel"), SKOS("altLabel"), SKOS("hiddenLabel")]);
const MATCHES = { exactMatch: "an exact match", closeMatch: "a close match", broadMatch: "a broader match", narrowMatch: "a narrower match", relatedMatch: "a related match" };
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

/** SKOS quality checks after qSKOS: empty texts, clashing and misplaced mappings, a broader term that is
 * already above through another, and related terms that are siblings. */
function qualityChecks(P, add, concepts, isConcept, ancestors) {
  const g = P.data;
  const schemesOf = (c) => new Set(g.objects(c, SKOS("inScheme")).map((s) => s.v));
  for (const c of concepts) {
    for (const [p, f] of TERM_TEXTS) {
      for (const o of g.objects(c, p)) {
        if (!isLit(o)) continue;
        const where = o.lang ? ` (${o.lang})` : "";
        if (!o.v.trim()) add(ERROR, "empty-text", c, `has an empty ${f.one}${where}. Remove it, or write it.`);
        else if (CONTROL.test(o.v) || (NAMES.has(p) && /[\r\n\t]/.test(o.v))) {
          add(ERROR, "empty-text", c, `has ${withArticle(f)}${where} with an invisible control character${NAMES.has(p) ? " or a line break" : ""}: '${o.v.replace(/[\u0000-\u001F\u007F]/g, "\u2423").slice(0, 60)}'. Retype it.`);
        }
      }
    }
    // Mappings: "the same as" excludes "broader", "narrower" and "related" (SKOS S46); and they link to other vocabularies.
    const mapped = new Map(); // target -> [kind]
    for (const kind of Object.keys(MATCHES)) for (const o of g.objects(c, SKOS(kind))) if (isIri(o)) (mapped.get(o.v) || mapped.set(o.v, []).get(o.v)).push(kind);
    const mine = schemesOf(c);
    for (const [target, kinds] of mapped) {
      if (P.missingOutside(target)) add(WARNING, "unknown-external", iri(c.v), `is linked to ${P.goneOutside(target)}`);
      else if (P.retiredOutside(target)) add(WARNING, "retired-external", iri(c.v), `is linked to ${P.retiredOutside(target)}`);
      const clash = kinds.includes("exactMatch") ? kinds.filter((k) => ["broadMatch", "narrowMatch", "relatedMatch"].includes(k)) : [];
      if (clash.length) add(ERROR, "mapping-clash", iri(c.v), `has ${target} both as an exact match and as ${clash.map((k) => MATCHES[k]).join(" and as ")}. It can't be the same and different; keep one.`);
      if (isConcept.has(target) && [...schemesOf(iri(target))].some((s) => mine.has(s))) {
        const instead = kinds.some((k) => k === "broadMatch" || k === "narrowMatch") ? "broader or narrower" : kinds.includes("exactMatch") ? "one term (merge them)" : "related";
        add(WARNING, "mapping-inside", c, `has ${P.label(iri(target))}, in the same module, as ${MATCHES[kinds[0]]}. Matches link to other vocabularies; inside a module, use ${instead === "one term (merge them)" ? "one term: merge them" : `${instead} terms`}.`);
      }
    }
    // A broader term that is above it already, through another of its broader terms (qSKOS "hierarchical redundancy").
    const broader = g.objects(c, SKOS("broader")).filter((b) => isConcept.has(b.v));
    for (const b of broader) {
      const via = broader.find((o) => o.v !== b.v && (ancestors.get(o.v) || new Set()).has(b.v) && !(ancestors.get(b.v) || new Set()).has(o.v));
      if (via) add(WARNING, "redundant-broader", c, `has ${P.label(b)} as a broader term, but ${P.label(b)} is above it already, through ${P.label(via)}. Remove the direct link.`);
    }
    // Related terms with a broader term in common: siblings, which the tree shows together already (qSKOS "valueless associative relations").
    const parents = new Set(broader.map((b) => b.v));
    for (const r of g.objects(c, SKOS("related"))) {
      if (!isConcept.has(r.v) || r.v <= c.v && g.objects(r, SKOS("related")).some((x) => x.v === c.v)) continue; // each pair once
      const shared = g.objects(r, SKOS("broader")).find((b) => parents.has(b.v));
      const said = (a, b) => (P.contrasts().index.out.get(a.v) || []).some((x) => x.iri === b.v);
      if (shared && !said(c, r) && !said(r, c)) add(INFO, "related-siblings", c, `is related to ${P.label(r)}, and both are kinds of ${P.label(shared)}. Siblings are shown together already; a related link between them helps only when people mix them up (then say so in the scope note of one of them).`);
    }
  }
}

function ancestorsOf(g, c) {
  const seen = new Set();
  const stack = [...g.objects(c, SKOS("broader"))];
  while (stack.length) {
    const n = stack.pop();
    if (seen.has(n.v) || n.v === c.v) continue;
    seen.add(n.v);
    stack.push(...g.objects(n, SKOS("broader")));
  }
  return seen;
}

function broaderCycles(g, concepts, isConcept) {
  const cycles = [], state = new Map(), reported = new Set();
  const visit = (node, path) => {
    state.set(node.v, 1);
    path.push(node);
    for (const next of g.objects(node, SKOS("broader"))) {
      if (!isConcept.has(next.v)) continue;
      if (state.get(next.v) === 1) {
        const cycle = path.slice(path.findIndex((x) => x.v === next.v));
        const key = sortedStrings(cycle.map((x) => x.v)).join(" ");
        if (!reported.has(key)) { reported.add(key); cycles.push(cycle); }
      } else if (!state.has(next.v)) visit(next, path);
    }
    path.pop();
    state.set(node.v, 2);
  };
  for (const c of concepts) if (!state.has(c.v)) visit(c, []);
  return cycles;
}

// -- business codes (codes.js) --------------------------------------------------------------------

/** A code means one term in its system; terms beside or below coded terms have codes too (data tools make
 * their code lists from the terms below one, and a term without a code is one data can't store); a code's
 * system is one the project declares. Codes in no system count per module. */
function codeChecks(P, add) {
  const g = P.data;
  const concepts = P.concepts();
  const systems = new Map(codeSystems(g, P.s).map((s) => [s.iri, s]));
  const systemName = (v) => (v ? P.label(iri(v)) : "no code system");
  const retired = (c) => g.objects(c, ADMS + "status").some((o) => RETIRED.includes(o.v))
    || g.objects(c, OWL("deprecated")).some((o) => o.v === "true");
  const moduleOf = (c) => (g.objects(c, SKOS("inScheme")).find((s) => P.schemes.has(s.v)) || { v: "" }).v;
  // The key of a code's system: the system's IRI, or the module for a code in none.
  const scope = (c, system) => (system ? system : `\u0000${moduleOf(c)}`);
  const codes = new Map(concepts.map((c) => [c.v, codesOf(g, c.v)]));
  const users = new Map(); // scope, code -> terms
  for (const c of concepts) {
    for (const { code, system } of codes.get(c.v)) {
      const k = `${scope(c, system)}\u0000${code}`;
      (users.get(k) || users.set(k, { code, system, module: moduleOf(c), terms: [] }).get(k)).terms.push(c.v);
    }
  }
  for (const { code, system, module, terms } of users.values()) {
    if (terms.length < 2) continue;
    const names = sortedStrings(terms.map((t) => P.describe(iri(t)))).join(", ");
    const focus = system ? iri(system) : module ? iri(module) : iri(terms[0]);
    const where = system ? "" : module ? ", in no code system," : " (in no code system)";
    add(ERROR, "code-unique", focus, `the code '${code}'${where} is used by more than one term: ${names}. A code must mean one term.`);
  }
  const reported = new Set();
  for (const c of concepts) {
    for (const o of g.objects(c, NOTATION)) {
      const system = systemOf(o);
      if (o.t !== "lit" || !system || systems.has(system) || reported.has(system)) continue;
      reported.add(system);
      add(WARNING, "code-system", c, `has the code '${o.v}' in ${P.curie(iri(system))}, which isn't a code system of this project. Declare it as a datatype with a name (rdfs:Datatype, rdfs:label) in the module's _scheme.ttl, or correct the system.`);
    }
  }
  // Below or beside coded terms: the systems a term's broader terms and the terms beside it (the other
  // narrower terms of its broader terms) use. A broader term's system doesn't count when the terms below it
  // have codes, but all in other systems: groups of causes have one list of codes, and the causes another.
  const narrower = new Map();
  for (const c of concepts) for (const b of g.objects(c, SKOS("broader"))) (narrower.get(b.v) || narrower.set(b.v, []).get(b.v)).push(c.v);
  const used = new Map(); // term -> the scopes of the codes of its narrower terms
  const usedBelow = (t) => used.get(t) || used.set(t, new Set((narrower.get(t) || []).filter((k) => !retired(iri(k)))
    .flatMap((k) => codes.get(k).map((x) => scope(iri(k), x.system))))).get(t);
  for (const c of concepts) {
    if (retired(c)) continue;
    const mine = new Set(codes.get(c.v).map((x) => scope(c, x.system)));
    const wanted = new Map(); // scope -> [system, why]
    for (const b of g.objects(c, SKOS("broader"))) {
      const below = usedBelow(b.v);
      for (const x of codes.get(b.v) || []) if ((!x.system || systems.has(x.system)) && (!below.size || below.has(scope(c, x.system)))) wanted.set(scope(c, x.system), [x.system, `its broader term ${P.label(b)} has one`]);
      for (const k of narrower.get(b.v) || []) {
        if (k === c.v || retired(iri(k))) continue;
        for (const x of codes.get(k)) {
          const s = scope(c, x.system);
          if ((!x.system || systems.has(x.system)) && !wanted.has(s)) wanted.set(s, [x.system, `the other narrower terms of ${P.label(b)} have one`]);
        }
      }
    }
    for (const [s, [system, why]] of [...wanted].sort((a, b) => byString(a[0], b[0]))) {
      if (!mine.has(s)) add(WARNING, "code-missing", c, `has no code in ${systemName(system)}, though ${why}. Data can't store a term without its code.`);
    }
  }
}

// -- project structure ------------------------------------------------------------------------------

// -- groups of terms (skos:Collection, groups.js) -------------------------------------------------------

/** A group's members exist and are terms or groups; a group is never a term, a module or in the hierarchy (SKOS
 * S37 with S19–S20); groups don't hold themselves; an ordered group's list holds all its members, each once. */
function groupChecks(P, add) {
  const g = P.data;
  const index = groupIndex(g);
  const isConcept = (v) => P.isA(iri(v), SKOS("Concept"));
  const retired = (v) => g.objects(iri(v), ADMS + "status").some((o) => RETIRED.includes(o.v)) || g.objects(iri(v), OWL("deprecated")).some((o) => o.v === "true");
  const external = (v) => P.external.about(iri(v)).length > 0 || Boolean(P.externalFor(v));
  const names = (vs) => vs.map((v) => P.label(iri(v))).join(", ");
  const HIERARCHY = [SKOS("broader"), SKOS("narrower"), SKOS("related"), SKOS("topConceptOf"), SKOS("hasTopConcept"),
    SKOS("broaderTransitive"), SKOS("narrowerTransitive"), SKOS("semanticRelation")];
  for (const [v, d] of [...index.groups].sort((a, b) => compareStrings(a[0], b[0]))) {
    const x = iri(v);
    if (isConcept(v) || P.isA(x, SKOS("ConceptScheme"))) {
      add(ERROR, "group-is-term", x, `is a group and also a ${isConcept(v) ? "term" : "module"}. SKOS keeps them apart: a group can't be a term or a module. Give the group an identifier of its own.`);
    }
    const tied = HIERARCHY.filter((p) => g.objects(x, p).length || g.subjects(p, x).length);
    if (tied.length && !isConcept(v)) {
      add(ERROR, "group-in-hierarchy", x, "is a group, so it can't have broader, narrower or related terms, or be a top term: SKOS keeps groups beside the hierarchy. Put the links on its members instead.");
    }
    const missing = [], notTerms = [];
    for (const m of d.members) {
      if (isConcept(m) || index.groups.has(m)) continue;
      if (P.subjectFiles.has(m)) notTerms.push(m);
      else if (!external(m)) missing.push(m);
    }
    if (missing.length) add(ERROR, "group-member-missing", x, `has ${missing.length === 1 ? "a member that doesn't" : `${missing.length} members that don't`} exist: ${missing.map((m) => P.curie(iri(m))).join(", ")}. Remove ${missing.length === 1 ? "it" : "them"}, or correct the identifier.`);
    if (notTerms.length) add(ERROR, "group-member-missing", x, `has ${notTerms.length === 1 ? "a member that is" : "members that are"} not a term or a group: ${names(notTerms)}. A group holds terms and other groups only.`);
    const old = d.members.filter((m) => isConcept(m) && retired(m));
    for (const m of old) {
      const instead = g.objects(iri(m), NS.dcterms + "isReplacedBy").filter(isIri).map((o) => P.label(o));
      add(WARNING, "group-member-retired", x, `has ${P.label(iri(m))} as a member, which is no longer to be used. ${instead.length ? `Put ${instead.join(" or ")} in its place.` : "Remove it from the group."}`);
    }
    if (!d.members.length && !d.unnamed) add(WARNING, "group-empty", x, "has no members. Add the terms it groups, or remove the group.");
    if (d.ordered) {
      const problems = [];
      if (d.lists > 1) problems.push(`it has ${d.lists} orders (skos:memberList) where it can have one`);
      if (!d.listed && d.members.length) problems.push("it has no order (skos:memberList)");
      else if (d.extra.length) problems.push(`${names(d.extra)} ${d.extra.length === 1 ? "is a member that isn't" : "are members that aren't"} in its order`);
      if (d.repeated.length) problems.push(`${names(d.repeated)} ${d.repeated.length === 1 ? "is" : "are"} in its order twice`);
      if (problems.length) add(WARNING, "group-list-mismatch", x, `is an ordered group, but ${problems.join(", and ")}. List every member once, in order.`);
    }
    if (!P.hasText(x, SKOS("prefLabel"))) add(WARNING, "group-no-name", x, `has no name in ${P.lang}. Give it one, so its page and the term pages that list it can say what it is.`);
    else if (!P.hasText(x, SKOS("definition"))) add(INFO, "group-no-definition", x, "has no definition. Say what its members have in common, or what the group is for.");
  }
  for (const loop of groupLoops(index)) {
    add(ERROR, "group-cycle", iri(loop[0]), `holds itself, through groups in groups: ${[...loop, loop[0]].map((v) => P.label(iri(v))).join(" → ")}. Take one of these groups out of the other.`);
  }
  for (const x of index.unnamed) {
    const owner = g.pointingTo(x).map((t) => t[0]).find(isIri);
    const name = g.objects(x, SKOS("prefLabel")).find(isLit)?.v;
    add(INFO, "group-no-address", owner || null, `${owner ? "holds" : "There is"} a group without an identifier${name ? ` ("${name}")` : ""}${owner ? "" : " (a blank node)"}. It has no page and can't be linked to; give it an identifier of its own.`);
  }
}

function structureChecks(P, add) {
  for (const c of P.concepts()) {
    const files = P.subjectFiles.get(c.v) || [];
    const clash = P.s.modules.find((m) => schemeIri(P.s, m) === c.v);
    if (clash) {
      const own = files.find((f) => !f.endsWith("/_scheme.ttl"));
      add(WARNING, "module-identifier", c, `is a term with the same identifier as the module '${clash.title}', '${clash.id}'. So computers see one thing, with the names and definitions of both. Give one of them another identifier${own ? `; the term is in ${own}` : ""}.`);
      continue;
    }
    if (files.length > 1) add(WARNING, "split-definition", c, `is described in more than one file (${sortedStrings(files).join(", ")}); keep one file per term.`);
    const module = files.length ? P.moduleForPath(files[0]) : null;
    if (module && !P.data.has(c, SKOS("inScheme"), iri(schemeIri(P.s, module)))) {
      add(WARNING, "wrong-folder", c, `is stored in the '${module.title}' folder but is not part of that module.`);
    }
  }
  for (const m of P.s.modules) {
    if (!P.isA(iri(schemeIri(P.s, m)), SKOS("ConceptScheme"))) {
      add(ERROR, "missing-scheme", null, `Module '${m.id}' has no concept scheme file. Run 'termloom add module ${m.id}' or create ${m.path}/_scheme.ttl.`);
    }
  }
}

// -- OWL classes and properties ---------------------------------------------------------------------

function owlChecks(P, add) {
  const g = P.data;
  const lang = P.lang;
  const ownClasses = new Set(P.classes().map((c) => c.v)), ownProps = new Set(P.properties().map((c) => c.v));
  const own = sortedStrings(new Set([...ownClasses, ...ownProps])).map(iri);
  const schemes = P.schemes;
  for (const s of own) {
    const what = ownClasses.has(s.v) ? "class" : "property";
    if (!P.hasText(s, RDFS("label"), SKOS("prefLabel"))) add(ERROR, "class-name", s, `is a ${what} without a name (rdfs:label) in '${lang}'.`);
    if (!P.hasText(s, SKOS("definition"), RDFS("comment")) && !isTombstone(g, s)) add(WARNING, "class-definition", s, `is a ${what} without a definition yet.`);
    const mods = g.objects(s, MODULE_LINK).filter((o) => isIri(o) && schemes.has(o.v)).map((o) => schemes.get(o.v));
    if (mods.length !== 1) {
      const example = schemes.size ? `, e.g. ${P.curie(iri([...schemes.keys()][0]))}` : "";
      add(ERROR, "class-module", s, `is a ${what} that needs exactly one module: rdfs:isDefinedBy with the module's IRI${example}.`);
    }
    const files = P.subjectFiles.get(s.v) || [];
    if (files.length > 1) add(WARNING, "split-definition", s, `is described in more than one file (${sortedStrings(files).join(", ")}).`);
    if (files.length && mods.length === 1) {
      const folder = P.moduleForPath(files[0]);
      if (folder && folder !== mods[0]) add(WARNING, "wrong-folder", s, `is stored in the '${folder.title}' folder but belongs to '${mods[0].title}'.`);
    }
  }
  // Another definition than the term's, without saying that it is its own (follow.js): one of the two was changed alone. Any text in common is enough.
  for (const s of own) {
    if (isTombstone(g, s)) continue;
    const terms = g.objects(s, CONCEPT_LINK).filter((o) => isIri(o) && !g.has(s, ADAPTED, o) && P.isA(o, SKOS("Concept")) && !isTombstone(g, o));
    const mine = terms.length ? textsOf(g, s, SKOS("definition")) : new Map();
    const theirs = terms.map((t) => textsOf(g, t, SKOS("definition")));
    const differs = [...mine].filter(([l, defs]) => {
      const said = new Set(theirs.flatMap((t) => t.get(l) || []).map(oneLine));
      return said.size && !defs.some((d) => said.has(oneLine(d)));
    }).map(([l]) => l);
    if (differs.length) {
      add(INFO, "class-definition-differs", s, `has another definition than its term ${terms.map((t) => P.label(t)).join(" or ")}${P.s.languages.length > 1 ? ` (${differs.join(", ")})` : ""}. ` +
        `Forgotten in a change? Then make them the same. Meant to be different? Then say so: in the editor, or with "cmns-av:adaptedFrom ${P.curie(terms[0])}" in its file.`);
    }
  }
  // In another module than its term: one of the two was probably moved alone. One term in the same module is enough.
  for (const s of own) {
    if (isTombstone(g, s)) continue;
    const moduleOf = (x, link) => g.objects(x, link).map((o) => schemes.get(o.v)).find(Boolean);
    const mine = moduleOf(s, MODULE_LINK);
    const terms = g.objects(s, CONCEPT_LINK).filter((o) => isIri(o) && P.isA(o, SKOS("Concept")) && !isTombstone(g, o) && moduleOf(o, SKOS("inScheme")));
    if (!mine || !terms.length || terms.some((t) => g.objects(t, SKOS("inScheme")).some((o) => schemes.get(o.v) === mine))) continue;
    const theirs = moduleOf(terms[0], SKOS("inScheme"));
    add(INFO, "class-other-module", s, `is in the module '${mine.title}', and its term ${P.label(terms[0])} is in '${theirs.title}'. Was one of the two moved alone? ` +
      `Then move the other too: "termloom refactor move ${P.curie(s)} --to ${theirs.id}".`);
  }
  // Links to classes, properties and terms that don't exist.
  const classPreds = new Set([RDFS("subClassOf"), OWL("equivalentClass"), OWL("disjointWith"), OWL("someValuesFrom"), OWL("allValuesFrom"),
    OWL("onClass"), OWL("complementOf"), RDFS("domain")]);
  const listPreds = new Set([OWL("unionOf"), OWL("intersectionOf"), OWL("disjointUnionOf")]);
  const propPreds = new Set([OWL("onProperty"), RDFS("subPropertyOf"), OWL("inverseOf"), OWL("equivalentProperty"), OWL("propertyDisjointWith")]);
  const reported = new Set();
  const once = (owner, o) => { const k = `${owner.v}\u0000${o.t}:${o.v}`; if (reported.has(k)) return false; reported.add(k); return true; };
  const externalMissing = (owner, o) => {
    const e = isIri(o) ? P.externalFor(o.v) : null;
    if (!e || (P.outsideKnown.has(o.v) && !P.retiredOutside(o.v)) || !once(owner, o)) return;
    if (!P.outsideKnown.has(o.v)) add(WARNING, "unknown-external", owner, `refers to ${P.goneOutside(o.v)}`);
    else add(WARNING, "retired-external", owner, `refers to ${P.retiredOutside(o.v)}`);
  };
  const missing = (owner, o, what) => {
    if (!once(owner, o)) return;
    const text = `refers to a ${what} that does not exist: ${P.curie(o)}.`;
    if (what === "class") add(ERROR, "unknown-class", owner, text);
    else add(ERROR, "unknown-property", owner, text);
  };
  const namedOwner = (node) => {
    const seen = new Set();
    while (node && node.t === "bnode" && !seen.has(node.v)) { seen.add(node.v); node = g.pointingTo(node)[0]?.[0]; }
    return node || null;
  };
  for (const [s, pt, o] of g.triples) {
    const owner = namedOwner(s);
    if (!owner) continue;
    const p = pt.v;
    if (classPreds.has(p) || propPreds.has(p) || p === RDFS("range")) externalMissing(owner, o);
    else if ((p === OWL("propertyChainAxiom") || p === OWL("hasKey")) && o.t === "bnode") {
      for (const m of g.list(o)) {
        externalMissing(owner, m);
        if (P.inNs(m) && !ownProps.has(m.v)) missing(owner, m, "property");
      }
    } else if (listPreds.has(p) && o.t === "bnode") for (const m of g.list(o)) externalMissing(owner, m);
    if (classPreds.has(p) && P.inNs(o) && !ownClasses.has(o.v)) missing(owner, o, "class");
    else if (p === RDFS("range") && P.inNs(o) && !ownClasses.has(o.v)) missing(owner, o, "class");
    else if (propPreds.has(p) && P.inNs(o) && !ownProps.has(o.v)) missing(owner, o, "property");
    else if (listPreds.has(p) && o.t === "bnode") {
      for (const m of g.list(o)) if (P.inNs(m) && !ownClasses.has(m.v)) missing(owner, m, "class");
    } else if (p === CONCEPT_LINK && (P.isClass(s) || P.isIndividual(s)) && isIri(o) && !P.inNs(o) && o.v.startsWith(P.s.baseIri) && !P.isA(o, SKOS("Concept"))) {
      add(ERROR, "unknown-term", owner, `${P.isClass(s) ? "models" : "is linked to"} a term that does not exist: ${P.curie(o)}.`);
    }
  }
  // Characteristics and links of a property that contradict each other, or that OWL 2 reasoners can't use.
  const simple = [[OWL("FunctionalProperty"), "functional"], [OWL("InverseFunctionalProperty"), "inverse functional"],
    [OWL("AsymmetricProperty"), "asymmetric"], [OWL("IrreflexiveProperty"), "irreflexive"]];
  for (const s of P.properties()) {
    const types = new Set(g.objects(s, RDF_TYPE).map((o) => o.v));
    if (types.has(OWL("ReflexiveProperty")) && types.has(OWL("IrreflexiveProperty"))) add(ERROR, "property-axioms", s, "is both reflexive and irreflexive: everything, and nothing, would have it to itself.");
    if (types.has(OWL("ReflexiveProperty")) && types.has(OWL("AsymmetricProperty"))) add(ERROR, "property-axioms", s, "is both reflexive and asymmetric: everything has it to itself, so both ways.");
    const apart = new Set(g.objects(s, OWL("propertyDisjointWith")).map((o) => o.v));
    for (const o of sortedStrings(new Set(g.objects(s, OWL("equivalentProperty")).map((o) => o.v).filter((v) => apart.has(v))))) {
      add(ERROR, "property-axioms", s, `is both equivalent to ${P.curie(iri(o))} and disjoint with it.`);
    }
    if (apart.has(s.v)) add(ERROR, "property-axioms", s, "is disjoint with itself.");
    if (g.objects(s, OWL("propertyChainAxiom")).length && simple.some(([t]) => types.has(t))) {
      const said = simple.filter(([t]) => types.has(t)).map(([, w]) => w).join(" and ");
      add(ERROR, "property-axioms", s, `has a chain and is ${said}, which OWL reasoners can't handle together. Remove the chain or the characteristic.`);
    }
  }
  composedChecks(P, add);
  // A property's range must fit its kind.
  for (const s of P.properties()) {
    const kind = P.propertyKind(s);
    for (const r of g.objects(s, RDFS("range"))) {
      const datatype = r.v.startsWith(NS.xsd) || r.v === NS.rdf + "langString" || P.isA(r, RDFS("Datatype"));
      if (kind === "object" && datatype) {
        add(ERROR, "range-kind", s, `links to things (an object property), but its range ${P.curie(r)} is a datatype. Make it a datatype property, or choose a class.`);
      } else if (kind === "datatype" && (ownClasses.has(r.v) || P.isClass(r))) {
        add(ERROR, "range-kind", s, `holds a value (a datatype property), but its range ${P.label(r)} is a class. Make it an object property, or choose a datatype.`);
      }
    }
  }
  // Several domains or ranges mean "and"; people often mean "or".
  const index = classIndex(g);
  for (const s of P.properties()) {
    for (const [p, what] of [["domain", "domains"], ["range", "ranges"]]) {
      const classes = g.objects(s, RDFS(p)).filter((o) => isIri(o) && !o.v.startsWith(NS.xsd)).map((o) => o.v);
      const several = classes.length > 1 && severalClasses(index, sortedStrings(new Set(classes)), (v) => P.label(iri(v)));
      if (several) add(WARNING, "several-domains", s, `has several ${what}. ${several[p]} ${several.fix}`);
    }
    const clash = broaderClash(g, s.v, (v) => P.label(iri(v)), P.s.meanings);
    if (clash) add(WARNING, "broader-property", s, `can never be used: it ${clash}`);
  }
  // Loops in the class hierarchy.
  const parents = new Map([...ownClasses].map((c) => [c, g.objects(iri(c), RDFS("subClassOf")).filter((o) => ownClasses.has(o.v)).map((o) => o.v)]));
  const done = new Set();
  for (const start of sortedStrings(ownClasses)) {
    const path = [];
    let node = start;
    while (node !== null && !done.has(node)) {
      if (path.includes(node)) {
        const loop = path.slice(path.indexOf(node));
        if (start === sortedStrings(loop)[0]) {
          add(ERROR, "class-loop", iri(start), `is part of a loop of subclasses: ${[...loop, node].map((x) => P.label(iri(x))).join(" → ")}.`);
        }
        break;
      }
      path.push(node);
      node = (parents.get(node) || [])[0] ?? null;
    }
    done.add(start);
  }
  // Same name twice in a module.
  const seen = new Map();
  for (const s of own) {
    if (isTombstone(g, s)) continue;
    const first = g.objects(s, RDFS("label")).find((o) => isLit(o) && (!o.lang || o.lang === lang));
    const name = first ? lower(first.v) : "";
    const key = JSON.stringify([sortedStrings(g.objects(s, MODULE_LINK).map((o) => o.v)), ownClasses.has(s.v), name]);
    if (name && seen.has(key)) add(WARNING, "duplicate-class-name", s, `has the same name as ${P.curie(seen.get(key))} in the same module.`);
    if (!seen.has(key)) seen.set(key, s);
  }
  // Things termloom keeps apart, or makes itself.
  const declared = new Set([...CLASS_TYPES, ...PROPERTY_KINDS.map(([t]) => t)].flatMap((t) => P.typed(t)).filter(isIri).map((x) => x.v));
  for (const v of sortedStrings(declared)) {
    const s = iri(v);
    if (P.isA(s, SKOS("Concept"))) {
      add(INFO, "concept-as-class", s, "is both a term (skos:Concept) and a class or property. SKOS and OWL 2 allow it, but one status, steward and definition then hold for both, and tools for OWL DL may take it for two things. To keep them apart: 'termloom add class --term <id>'.");
    } else if (v.startsWith(P.s.baseIri) && !P.inNs(s)) {
      add(WARNING, "class-namespace", s, `is a class or property outside the ontology's namespace (${P.s.ontologyNs}), where termloom keeps them apart from the terms.`);
    }
  }
  for (const p of unsatisfiable(g, sortedStrings(ownClasses), (v) => P.label(iri(v)), P.s.meanings)) add(ERROR, "unsatisfiable-class", iri(p.cls), p.text);
  for (const s of P.typed(OWL("Ontology")).sort((a, b) => byString(a.v, b.v))) {
    add(WARNING, "ontology-header", s, "is an ontology header (owl:Ontology) in the files. termloom makes the header from 'ontology' in ontology.yaml when publishing; set the title and imports there and remove it.");
  }
}

// -- what follows: termloom's reasoner (el.js) ----------------------------------------------------------

/** Classes that can never have members, and individuals that contradict the ontology, that only follow
 * through "some", domains, ranges, chains or the values of individuals (the checks above find those the
 * statements say directly). Each with the statements that make it so. */
function reasonerChecks(P, add, issues) {
  const classes = sortedStrings(P.classes().map((c) => c.v)), individuals = P.individuals();
  if (!classes.length) return;
  const r = P.data.memo("reasoner", () => new Reasoner(P.data, { name: (v) => P.label(iri(v)) }));
  const found = new Set(issues.filter((i) => i.rule === "unsatisfiable-class" || i.rule === "individual-classes").map((i) => i.focus));
  const never = new Set(r.unsatisfiable(classes));
  const k = classIndex(P.data);
  const because = (v) => r.why(v, OWL("Nothing")).map((s) => s.text).join(" ");
  for (const c of never) {
    if (found.has(c) || k.up(c).slice(1).some((p) => never.has(p))) continue; // a broader class's problem says it
    add(ERROR, "unsatisfiable-class", iri(c), `can never have members, because: ${because(c)}`);
  }
  const values = sortedStrings([...valueIndex(P.data).types.keys()]).map(iri);
  for (const s of [...individuals, ...values]) {
    if (found.has(s.v) || !r.never(s.v) || [...P.typesOf(s), ...classesOfValue(P.data, s.v)].some((t) => never.has(t))) continue;
    add(ERROR, "individual-classes", s, `contradicts the ontology, because: ${because(s.v)}`);
  }
}

/** What each class is a kind of only because of the rules: {class: [{key, why}]}, for the classes that have any. The website
 * keeps it, to know which pages to make again when a rule elsewhere changes. */
function followsFrom(P) {
  const out = {};
  const classes = sortedStrings(P.classes().map((c) => c.v));
  const known = new Set(classes);
  for (const c of classes) {
    const found = followed(P.data, c, { name: (v) => P.label(iri(v)), known: (v) => known.has(v) });
    if (found.length) out[c] = found;
  }
  return out;
}

/** The object properties that follow from several steps: those with a chain or that pass along (transitive), and then their
 * inverses, the ones that mean the same, and the broader ones too. {property: [the one with the steps, "a chain" | "transitive"]} */
function composed(g) {
  const found = new Map();
  const next = new Map();
  const link = (a, b) => (next.get(a) || next.set(a, []).get(a)).push(b);
  for (const [p, both] of [["subPropertyOf", false], ["inverseOf", true], ["equivalentProperty", true]]) {
    for (const [s, , o] of g.withPredicate(p === "subPropertyOf" ? RDFS(p) : OWL(p))) {
      if (!isIri(s) || !isIri(o)) continue;
      link(s.v, o.v);
      if (both) link(o.v, s.v);
    }
  }
  const start = (v, why) => { if (!found.has(v)) found.set(v, [v, why]); };
  for (const [s] of g.withPredicate(OWL("propertyChainAxiom"))) if (isIri(s)) start(s.v, "a chain");
  for (const s of g.subjects(RDF_TYPE, iri(OWL("TransitiveProperty")))) if (isIri(s)) start(s.v, "transitive");
  const todo = [...found.keys()];
  while (todo.length) {
    const v = todo.pop();
    for (const o of next.get(v) || []) if (!found.has(o)) { found.set(o, found.get(v)); todo.push(o); }
  }
  return found;
}

/** OWL reasoners refuse an ontology that counts the values of a property that follows from several steps. */
function composedChecks(P, add) {
  const g = P.data;
  const found = composed(g);
  if (!found.size) return;
  const because = (v) => {
    const [from, how] = found.get(v);
    if (from === v) return how === "a chain" ? "it has a chain" : "it is transitive";
    return `it follows from ${P.label(iri(from))}, which ${how === "a chain" ? "has a chain" : "is transitive"}`;
  };
  const counted = [[OWL("FunctionalProperty"), "functional"], [OWL("InverseFunctionalProperty"), "inverse functional"],
    [OWL("AsymmetricProperty"), "asymmetric"], [OWL("IrreflexiveProperty"), "irreflexive"]];
  for (const s of P.properties()) {
    if (!found.has(s.v) || g.objects(s, OWL("propertyChainAxiom")).length) continue; // with a chain of its own: said above
    const said = counted.filter(([t]) => g.has(s, RDF_TYPE, iri(t))).map(([, w]) => w).join(" and ");
    if (said) add(WARNING, "property-steps", s, `is ${said}, but ${because(s.v)}. OWL reasoners can't handle that together, and stop. Remove one of the two.`);
  }
  for (const c of P.classes()) {
    const seen = new Set();
    for (const p of rulesWithNumbers(g, c)) {
      if (!found.has(p) || seen.has(p)) continue;
      seen.add(p);
      add(WARNING, "property-steps", c, `has a rule with a number for ${P.label(iri(p))}, but ${because(p)}. OWL reasoners can't handle that together, and stop. Use "at least one" without a number, or remove the ${found.get(p)[1] === "a chain" ? "chain" : "characteristic"}.`);
    }
  }
}

/** The properties that the rules and full definitions of class `c` count: at least, at most or exactly so many. */
function rulesWithNumbers(g, c) {
  const out = [], seen = new Set();
  const todo = [RDFS("subClassOf"), OWL("equivalentClass")].flatMap((p) => g.objects(c, p));
  while (todo.length) {
    const x = todo.pop();
    if (x.t !== "bnode" || seen.has(x.v)) continue;
    seen.add(x.v);
    let counts = false, p = null;
    for (const [, q, o] of g.about(x)) {
      if (/ardinality$/.test(q.v)) counts = true;
      else if (q.v === OWL("onProperty")) p = o;
      todo.push(o);
    }
    if (counts && p) {
      const inverse = p.t === "bnode" ? g.objects(p, OWL("inverseOf"))[0] : p;
      if (inverse && isIri(inverse)) out.push(inverse.v);
    }
  }
  return out.sort(compareStrings);
}

// -- individuals ------------------------------------------------------------------------------------

function individualChecks(P, add) {
  const g = P.data;
  const own = P.individuals();
  if (!own.length) return;
  const lang = P.lang;
  const ownSet = new Set(own.map((x) => x.v)), ownClasses = new Set(P.classes().map((c) => c.v));
  const k = classIndex(g);
  const never = new Set(unsatisfiable(g, sortedStrings(ownClasses), (v) => P.label(iri(v))).map((p) => p.cls));
  const skip = new Set([RDF_TYPE, RDFS("label"), SKOS("prefLabel"), SKOS("altLabel"), SKOS("definition"), RDFS("comment"), MODULE_LINK,
    CONCEPT_LINK, OWL("sameAs"), OWL("differentFrom"), RDFS("seeAlso")]);
  const members = (s) => new Set([...P.typesOf(s), ...classesOfValue(g, s.v)].flatMap((t) => k.up(t)));
  for (const s of own) {
    if (!P.hasText(s, RDFS("label"), SKOS("prefLabel"))) add(ERROR, "individual-name", s, `is an individual without a name (rdfs:label) in '${lang}'.`);
    const types = P.typesOf(s);
    if (!types.length) add(ERROR, "individual-type", s, "is an individual that isn't a member of any class. Add its class.");
    const both = (p) => new Set([...g.objects(s, p), ...g.subjects(p, s)].map((x) => x.v));
    const same = both(OWL("sameAs")), other = both(OWL("differentFrom"));
    for (const o of sortedStrings([...same].filter((v) => other.has(v)))) add(ERROR, "individual-same", s, `is said to be both the same as ${P.curie(iri(o))} and different from it.`);
    for (const t of types) if (P.inNs(iri(t)) && !ownClasses.has(t)) add(ERROR, "unknown-class", s, `is a member of a class that does not exist: ${P.curie(iri(t))}.`);
    const mods = g.objects(s, MODULE_LINK).filter((o) => isIri(o) && P.schemes.has(o.v)).map((o) => P.schemes.get(o.v));
    if (mods.length !== 1) add(ERROR, "individual-module", s, "is an individual that needs exactly one module: rdfs:isDefinedBy with the module's IRI.");
    const files = P.subjectFiles.get(s.v) || [];
    if (files.length && mods.length === 1) {
      const folder = P.moduleForPath(files[0]);
      if (folder && folder !== mods[0]) add(WARNING, "wrong-folder", s, `is stored in the '${folder.title}' folder but belongs to '${mods[0].title}'.`);
    }
    const mine = members(s);
    let clash = null;
    for (let i = 0; i < types.length && !clash; i++) for (const b of types.slice(i + 1)) if (!clash && k.neverOverlap(types[i], b)) clash = [types[i], b];
    if (clash) add(ERROR, "individual-classes", s, `is ${an(P.label(iri(clash[0])))} and ${an(P.label(iri(clash[1])))}, which never overlap.`);
    for (const t of types) {
      if (never.has(t) || k.up(t).some((c) => never.has(c))) add(ERROR, "individual-classes", s, `is ${an(P.label(iri(t)))}, which can never have members; see that class's problem.`);
    }
    const pairs = g.about(s).map(([, p, o]) => [p, o]).sort((a, b) => byString(a[0].v, b[0].v) || byString(a[1].v, b[1].v));
    for (const [pt, o] of pairs) {
      const p = pt.v;
      if (skip.has(p) || [NS.skos, ADMS, NS.owl].some((ns) => p.startsWith(ns))) continue;
      const kind = P.propertyKind(pt);
      const pname = P.label(pt);
      if (kind === "object" && isLit(o)) { add(ERROR, "individual-value", s, `has the text "${o.v}" as ${pname}, which links to things.`); continue; }
      if (kind === "datatype" && isIri(o)) { add(ERROR, "individual-value", s, `has a link as ${pname}, which holds a value.`); continue; }
      const rng = g.value(pt, RDFS("range"));
      if (isLit(o)) {
        const problem = kind === "datatype" && rng ? valueProblem(o, rng.v, P.s.datatypeNames || {}) : "";
        if (problem) add(ERROR, "individual-value", s, `has a ${pname} that ${problem}.`);
      } else if (isIri(o) && o.v.startsWith(P.s.individualsNs) && !ownSet.has(o.v)) {
        add(ERROR, "individual-value", s, `links as ${pname} to an individual that does not exist: ${P.curie(o)}.`);
      }
      const domains = g.objects(pt, RDFS("domain")).filter(isIri);
      if (domains.length && types.length && !domains.every((d) => mine.has(d.v))) {
        const need = domains.filter((d) => !mine.has(d.v)).map((d) => P.label(d)).join(", ");
        add(WARNING, "individual-fit", s, `uses ${pname}, which is meant for ${an(need)}, but isn't one.`);
      }
      if (kind === "object" && isIri(rng) && P.isClass(rng) && (ownSet.has(o.v) ? P.typesOf(o).length : classesOfValue(g, o.v).length) && !members(o).has(rng.v)) {
        add(WARNING, "individual-fit", s, `has ${P.label(o)} as ${pname}, which links to ${an(P.label(rng))}; ${P.label(o)} isn't one.`);
      }
    }
  }
}

/** The terms that are values of a class (values.js): where a class says they are, and values that also exist as an individual. */
function valueChecks(P, add) {
  const g = P.data, index = valueIndex(g);
  for (const [cls, tops] of index.tops) {
    if (!P.inNs(iri(cls))) continue;
    for (const top of tops) {
      if (!P.isA(iri(top), SKOS("Concept"))) add(ERROR, "value-term", iri(cls), `takes its values from the terms under ${P.curie(iri(top))}, which isn't a term.`);
      else if (isTombstone(g, iri(top)) || g.objects(iri(top), OWL("deprecated")).some((o) => o.v === "true")) add(WARNING, "value-term", iri(cls), `takes its values from the terms under ${P.describe(iri(top))}, which is retired.`);
    }
  }
  if (!index.tops.size) return;
  for (const s of P.individuals()) {
    if (isTombstone(g, s) || g.objects(s, OWL("deprecated")).some((o) => o.v === "true")) continue;
    for (const cls of P.typesOf(s)) {
      if (!index.tops.has(cls)) continue;
      const values = index.of.get(cls) || [], name = lower(P.label(s));
      const same = values.find((v) => g.objects(s, CONCEPT_LINK).some((o) => o.v === v)) || values.find((v) => lower(P.label(iri(v))) === name);
      if (same) add(WARNING, "value-twice", s, `exists twice: as this individual and as the term ${P.describe(iri(same))}, which is a value of ${P.label(iri(cls))} already. Point what uses the individual to the term, then remove the individual.`);
      else add(WARNING, "value-twice", s, `is an individual, but the values of ${P.label(iri(cls))} are the terms under ${index.tops.get(cls).map((t) => P.label(iri(t))).join(" and ")}. Use the term that means the same, or add it there.`);
    }
  }
}

// -- what is in each module, and the rules about it ---------------------------------------------------

export class Facts {
  constructor(P) {
    this.P = P;
    const g = P.data;
    this.terms = new Map(P.s.modules.map((m) => [m.id, []]));
    // Tombstones (old identifiers of renamed entities) aren't counted: they stay only to say where to go.
    for (const c of P.concepts()) {
      if (isTombstone(g, c)) continue;
      for (const s of g.objects(c, SKOS("inScheme"))) if (P.schemes.has(s.v)) this.terms.get(P.schemes.get(s.v).id).push(c);
    }
    this.properties = new Map(P.s.modules.map((m) => [m.id, []]));
    this.classes = new Map(P.s.modules.map((m) => [m.id, []]));
    for (const [kind, items] of [["classes", P.classes()], ["properties", P.properties()]]) {
      for (const s of items) { const m = P.moduleOf(s); if (m && !isTombstone(g, s)) this[kind].get(m.id).push(s); }
    }
    this.narrower = new Map();
    for (const [c, , b] of g.withPredicate(SKOS("broader"))) {
      if (!this.narrower.has(b.v)) this.narrower.set(b.v, new Set());
      this.narrower.get(b.v).add(c.v);
    }
  }
  texts(node, pred) { return textsOf(this.P.data, node, pred); }
  text(node, pred, lang = null) {
    const t = this.texts(node, pred);
    const found = t.get(lang || this.P.lang) || t.get("") || [];
    return found[0] || "";
  }
  tops(m) {
    const members = new Set(this.terms.get(m.id).map((c) => c.v));
    return this.terms.get(m.id).filter((c) => !this.P.data.objects(c, SKOS("broader")).some((b) => members.has(b.v)));
  }
  circular(m) {
    return this.terms.get(m.id).filter((c) => isCircular(this.text(c, SKOS("prefLabel")), this.text(c, SKOS("definition"))));
  }
  compound(m) { return this.terms.get(m.id).filter((c) => COMPOUND.test(this.text(c, SKOS("prefLabel")))); }
  /** A term's search-only names (skos:hiddenLabel) that are another term's name or synonym in the module:
   * [[term, text, other]]. A search would offer both terms, the other one with that very name. */
  searchNameClashes(m) {
    const names = new Map();
    for (const c of this.terms.get(m.id)) {
      for (const p of [SKOS("prefLabel"), SKOS("altLabel")]) {
        for (const [lang, labels] of this.texts(c, p)) for (const l of labels) {
          const k = `${lang}\u0000${lower(l)}`;
          if (!names.has(k) || p === SKOS("prefLabel")) names.set(k, c);
        }
      }
    }
    const out = [];
    for (const c of this.terms.get(m.id)) {
      for (const [lang, hidden] of this.texts(c, SKOS("hiddenLabel"))) {
        for (const h of hidden) {
          const other = names.get(`${lang}\u0000${lower(h)}`);
          if (other && other.v !== c.v) out.push([c, h, other]);
        }
      }
    }
    return out;
  }
  synonymClashes(m) {
    const names = new Map();
    for (const c of this.terms.get(m.id)) for (const [lang, labels] of this.texts(c, SKOS("prefLabel"))) for (const l of labels) names.set(`${lang}\u0000${lower(l)}`, c);
    const out = [];
    for (const c of this.terms.get(m.id)) {
      for (const [lang, alts] of this.texts(c, SKOS("altLabel"))) {
        for (const alt of alts) {
          const other = names.get(`${lang}\u0000${lower(alt)}`);
          if (other && other.v !== c.v) out.push([c, alt, other]);
        }
      }
    }
    return out;
  }
  singleNarrower(m) {
    const members = new Set(this.terms.get(m.id).map((c) => c.v));
    return this.terms.get(m.id).filter((c) => [...(this.narrower.get(c.v) || [])].filter((x) => members.has(x)).length === 1);
  }
  untranslated(m) {
    const out = [];
    for (const c of this.terms.get(m.id)) {
      const names = this.texts(c, SKOS("prefLabel")), definitions = this.texts(c, SKOS("definition"));
      const missing = this.P.s.languages.filter((l) => !(names.get(l) || []).length || (definitions.size && !(definitions.get(l) || []).length));
      if (missing.length) out.push([c, missing]);
    }
    return out;
  }
  approved(c) { return this.P.data.objects(c, ADMS + "status").some((o) => o.v === this.P.s.statuses.approved); }
  propertiesWithoutDomainOrRange(m) {
    const out = [];
    for (const s of this.properties.get(m.id)) {
      if (this.P.isA(s, OWL("AnnotationProperty"))) continue;
      const missing = [["domain", RDFS("domain")], ["range", RDFS("range")]].filter(([, p]) => !this.P.data.value(s, p)).map(([w]) => w);
      if (missing.length) out.push([s, missing]);
    }
    return out;
  }
}

function moduleChecks(P, add) {
  const f = new Facts(P);
  for (const m of P.s.modules) {
    const classes = f.classes.get(m.id).length;
    if (m.aim === "vocabulary" && classes) add(INFO, "aim-behind", iri(schemeIri(P.s, m)), `has the aim 'vocabulary' (shared words), but it has ${classes} class${classes === 1 ? "" : "es"}. Is it an ontology? Then set 'aim: ontology' in ontology.yaml.`);
    for (const c of f.circular(m)) add(WARNING, "circular-definition", c, `has a definition that uses its own name, '${f.text(c, SKOS("prefLabel"))}'. Say what kind of thing it is and what sets it apart, in other words.`);
    for (const c of f.compound(m)) add(INFO, "compound-name", c, `has a name with 'and', 'or' or '/': '${f.text(c, SKOS("prefLabel"))}'. If it covers two things, make two terms.`);
    for (const [c, alt, other] of f.synonymClashes(m)) add(WARNING, "synonym-is-other-term", c, `has the other name '${alt}', which is the name of another term, ${P.describe(other)}. Remove the other name, or merge the terms.`);
    for (const [c, h, other] of f.searchNameClashes(m)) add(WARNING, "search-name-is-other-term", c, `has the search-only name '${h}', which is a name of another term, ${P.describe(other)}. Remove the search-only name, or merge the terms.`);
    for (const c of f.singleNarrower(m)) add(INFO, "single-narrower", c, "has only one narrower term. Is the narrower term really different, or are more kinds missing?");
    const tops = f.tops(m);
    // A list without any broader term has no tree to tidy.
    if (tops.length > MANY_TOP_TERMS && tops.length < f.terms.get(m.id).length) add(INFO, "many-top-terms", iri(schemeIri(P.s, m)), `has ${tops.length} top terms. Group them under a few broader terms, so the tree is easier to use.`);
    // A draft may still wait for its translation; an approved term may not.
    if (P.s.languages.length > 1) for (const [c, langs] of f.untranslated(m)) add(f.approved(c) ? WARNING : INFO, "missing-translation", c, `has no name or definition in ${langs.join(", ")}.`);
    for (const [s, missing] of f.propertiesWithoutDomainOrRange(m)) add(WARNING, "property-domain-range", s, `has no ${missing.join(" and no ")}.`);
  }
}

// -- the texts AI assistants read: usage rules, scope, examples (usage.js) ----------------------------

const USAGE = NS.cmnsav + "usageNote";
const GUIDANCE_HEADINGS = ["covers", "defaults", "ask first", "common mistakes"];
const AGENT_TEXTS = [...FIELDS.filter((f) => f.text && f.id !== "changeNote").map((f) => [propertyOf(f), f]), [RDFS("label"), fieldNamed("name")]];
const PACK_HEAD = 1000; // bytes: a context pack's title, notice and guidance heading (packs.py), about
const thousands = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const oneLine = (s) => s.replace(/\s+/g, " ").trim();
const quoted = (s) => { const one = oneLine(s); return `"${length(one) > 80 ? [...one].slice(0, 77).join("") + "…" : one}"`; };

function textChecks(P, add) {
  const g = P.data;
  for (const [pred, f] of AGENT_TEXTS) {
    for (const [s, , o] of g.withPredicate(pred)) {
      if (!isIri(s) || !isLit(o)) continue;
      const why = injection(o.v);
      if (why) add(ERROR, "instruction-in-text", s, `has ${withArticle(f)} that reads like an instruction to an AI assistant (${why}): ${quoted(o.v)}. Write about the business, not to the assistant.`);
    }
  }
  const isScheme = (s) => P.isA(s, SKOS("ConceptScheme"));
  const subjects = new Set([...g.withPredicate(USAGE), ...g.withPredicate(SKOS("example"))].map(([s]) => s).filter((s) => isIri(s) && !isScheme(s)));
  // A module's guidance: one text per language on its scheme, with the four headings, short (guidance.py).
  const schemes = new Set(g.withPredicate(USAGE).map(([s]) => s).filter((s) => isIri(s) && isScheme(s)));
  for (const s of [...schemes].sort((a, b) => compareStrings(a.v, b.v))) {
    for (const [lang, texts] of textsOf(g, s, USAGE)) {
      const where = lang ? ` in '${lang}'` : "";
      if (texts.length > 1) add(WARNING, "guidance-twice", s, `has ${texts.length} texts of guidance${where}. Keep one, with the headings ## Covers, ## Defaults, ## Ask first and ## Common mistakes.`);
      for (const text of texts) {
        if (length(text) > LIMITS.aiText) add(WARNING, "long-guidance", s, `has guidance of ${thousands(length(text))} characters${where} (aim for about ${thousands(LIMITS.guidance)}, at most ${thousands(LIMITS.aiText)}). It goes at the head of every context pack of the module; keep what holds across its terms, and move what is about one term to that term's usage rules.`);
        const odd = [...text.matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)].map((m) => m[1]).filter((h) => !GUIDANCE_HEADINGS.includes(h.toLowerCase()));
        if (odd.length) add(INFO, "guidance-heading", s, `has guidance with the heading${odd.length > 1 ? "s" : ""} ${odd.map((h) => `"${h}"`).join(", ")}. The usual ones are Covers, Defaults, Ask first and Common mistakes; tools that read guidance by heading know those.`);
      }
    }
  }
  for (const s of [...subjects].sort((a, b) => compareStrings(a.v, b.v))) {
    const rules = textsOf(g, s, USAGE), examples = textsOf(g, s, SKOS("example")), scope = textsOf(g, s, SKOS("scopeNote"));
    for (const [lang, texts] of rules) {
      const where = lang ? ` in '${lang}'` : "";
      for (const r of texts) if (length(r) > LIMITS.usageRule) add(WARNING, "long-usage-rule", s, `has a usage rule of ${length(r)} characters (aim for about 150, at most ${LIMITS.usageRule}): ${quoted(r)}. Keep the rule and its reason; leave out the background.`);
      if (texts.length > LIMITS.usageRules) add(WARNING, "many-usage-rules", s, `has ${texts.length} usage rules${where}. Keep at most ${LIMITS.usageRules}: the ones that prevent mistakes people actually make.`);
      const total = texts.reduce((n, r) => n + length(r), 0) + (scope.get(lang) || []).reduce((n, x) => n + length(x), 0);
      if (total > LIMITS.aiText) add(WARNING, "long-ai-text", s, `has ${thousands(total)} characters of scope note and usage rules${where}; tools such as Cube cut what AI assistants read after about ${thousands(LIMITS.aiText)}. Keep the rules that prevent real mistakes.`);
    }
    for (const [lang, texts] of examples) {
      const long = texts.filter((x) => length(x) > LIMITS.example);
      if (long.length) add(WARNING, "long-example", s, `has an example of ${length(long[0])} characters (at most ${LIMITS.example}): ${quoted(long[0])}. Keep examples short and concrete.`);
      if (texts.length > LIMITS.examples) add(WARNING, "long-example", s, `has ${texts.length} examples${lang ? ` in '${lang}'` : ""}. Keep a few (at most ${LIMITS.examples}), the clearest ones.`);
    }
  }
}

// -- how the texts are written (writing.js), and what they say across terms -------------------------------

const FIELD_OF = [[SKOS("definition"), "definition", "definition"], [SKOS("scopeNote"), "scope", "scope note"],
  [USAGE, "usage", "usage rule"], [SKOS("example"), "example", "example"]];
const NAME_PREDICATES = [SKOS("prefLabel"), SKOS("altLabel"), SKOS("hiddenLabel"), RDFS("label")];
const PREFERENCE = {
  en: /^\s*(?:use|count)\s+(?:the\s+)?(.+?),?\s+(?:not|rather than|instead of)\s+(?:the\s+)?(.+?),?\s+(?:for|when|in)\s+(.+?)(?:,?\s+(?:because|since|so that)\b.*)?[.]?\s*$/i,
  nl: /^\s*(?:gebruik|tel)\s+(?:de\s+|het\s+)?(.+?),?\s+niet\s+(?:de\s+|het\s+)?(.+?),?\s+(?:voor|bij)\s+(.+?)(?:,?\s+(?:omdat|want|zodat)\b.*)?[.]?\s*$/i,
};
const utf8 = (s) => [...s].reduce((n, c) => { const x = c.codePointAt(0); return n + (x < 0x80 ? 1 : x < 0x800 ? 2 : x < 0x10000 ? 3 : 4); }, 0);
const stem = (w) => w.replace(/(?:es|s)$/, "");
const words = (s) => (String(s || "").toLowerCase().match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || []);

function writingChecks(P, add) {
  const g = P.data;
  const isScheme = (s) => P.isA(s, SKOS("ConceptScheme"));
  // Words in capitals that aren't shouting: codes, abbreviations the project allows, and words in names.
  const knownWords = new Set([...ALLOWED, ...((P.s.readinessAI && P.s.readinessAI.allow) || []).map(String)]);
  for (const p of NAME_PREDICATES) for (const [, , o] of g.withPredicate(p)) if (isLit(o)) for (const w of o.v.match(/[A-Z][A-Z0-9'’]+/g) || []) knownWords.add(w);
  for (const [, , o] of g.withPredicate(NOTATION)) if (isLit(o)) knownWords.add(o.v.trim());
  const known = (w) => knownWords.has(w);
  for (const [pred, field, word] of FIELD_OF) {
    for (const [s, , o] of g.withPredicate(pred)) {
      if (!isIri(s) || !isLit(o) || o.dt) continue;
      const kind = pred === USAGE && isScheme(s) ? "guidance" : field;
      const what = kind === "guidance" ? "guidance" : word;
      for (const p of writingProblems(o.v, { field: kind, lang: o.lang || P.lang, known })) {
        const level = p.level === "error" ? ERROR : p.level === "warning" ? WARNING : INFO;
        add(level, p.rule, s, `${what[0].toUpperCase()}${what.slice(1)}${o.lang && o.lang !== P.lang ? ` (${o.lang})` : ""} ${quoted(o.v)}: ${p.why}.`);
      }
    }
  }
}

function acrossTermChecks(P, add) {
  const g = P.data;
  const isScheme = (s) => P.isA(s, SKOS("ConceptScheme"));
  const retired = (v) => g.objects(iri(v), OWL("deprecated")).some((o) => o.v === "true")
    || g.objects(iri(v), NS.adms + "status").some((o) => /\/(Deprecated|Withdrawn)$/.test(o.v));
  const texts = (s, p) => g.objects(s, p).filter((o) => isLit(o) && !o.dt);
  const terms = P.concepts();

  // The same usage rule on two terms: keep it in one place, or say what is different.
  const byText = new Map();
  for (const [s, , o] of g.withPredicate(USAGE)) {
    if (!isIri(s) || !isLit(o) || isScheme(s) || retired(s.v)) continue;
    const k = `${o.lang || ""}\u0000${normalised(o.v)}`;
    const list = byText.get(k) || byText.set(k, []).get(k);
    if (!list.some((x) => x.v === s.v)) list.push(s);
  }
  for (const [k, list] of byText) {
    if (list.length < 2) continue;
    for (const s of list) {
      const others = list.filter((x) => x.v !== s.v).map((x) => P.label(x)).join(", ");
      add(WARNING, "duplicate-usage-rule", s, `has the same usage rule as ${others}: ${quoted(k.split("\u0000")[1])}. Keep it on the term it is about, or say what is different for each.`);
    }
  }
  // Module guidance that repeats a term's rule: the term's rule is the one that is kept up to date.
  for (const [s, , o] of g.withPredicate(USAGE)) {
    if (!isIri(s) || !isLit(o) || !isScheme(s)) continue;
    for (const line of o.v.split(/\n/).map((x) => x.replace(/^\s*[-*]\s+/, "")).filter((x) => x.trim())) {
      const hit = byText.get(`${o.lang || ""}\u0000${normalised(line)}`);
      if (hit) add(WARNING, "duplicate-usage-rule", s, `has guidance that repeats a usage rule of ${hit.map((x) => P.label(x)).join(", ")}: ${quoted(line)}. Keep it in one place: the term's usage rule.`);
    }
  }

  // Two terms that each say to use themselves rather than the other, for overlapping purposes.
  const termByName = new Map();
  for (const c of terms) for (const o of texts(c, SKOS("prefLabel"))) termByName.set(`${o.lang || ""}\u0000${stem(normalised(o.v))}`, c.v);
  const prefs = [];
  for (const c of terms) {
    if (retired(c.v)) continue;
    for (const o of texts(c, USAGE)) {
      const lang = o.lang || P.lang;
      const m = o.v.match(PREFERENCE[lang.split("-")[0]] || PREFERENCE.en);
      if (!m) continue;
      const find = (name) => termByName.get(`${o.lang || ""}\u0000${stem(normalised(name))}`);
      const use = find(m[1]), not = find(m[2]);
      if (use && not && use !== not) prefs.push({ s: c, use, not, purpose: new Set(contentWords(m[3]).map(stem)), text: o.v });
    }
  }
  for (const a of prefs) {
    for (const b of prefs) {
      if (a.use !== b.not || a.not !== b.use || a.s.v >= b.s.v) continue;
      const shared = [...a.purpose].filter((w) => b.purpose.has(w)).length;
      const union = new Set([...a.purpose, ...b.purpose]).size;
      if (!union || shared / union < 0.5) continue;
      for (const [x, y] of [[a, b], [b, a]]) add(WARNING, "conflicting-usage-rules", x.s, `says ${quoted(x.text)}, while ${P.label(y.s)} says ${quoted(y.text)}. For the same purpose, people and AI assistants can't tell which to use: make the purposes different, or keep one rule.`);
    }
  }

  // A usage rule that mostly says the definition again.
  for (const c of terms) {
    const defs = new Map(texts(c, SKOS("definition")).map((o) => [o.lang || "", new Set(contentWords(o.v).map(stem))]));
    const own = new Set(texts(c, SKOS("prefLabel")).flatMap((o) => contentWords(o.v).map(stem)));
    for (const o of texts(c, USAGE)) {
      const def = defs.get(o.lang || "");
      if (!def) continue;
      const ws = [...new Set(contentWords(o.v).map(stem))].filter((w) => !own.has(w));
      if (ws.length >= 4 && ws.filter((w) => def.has(w)).length / ws.length >= 0.8) add(INFO, "restates-definition", c, `has a usage rule that mostly says what the definition says: ${quoted(o.v)}. A usage rule says how the term is used (what for, and why), not what it is.`);
    }
  }

  // Names in scope notes and usage rules: of retired terms, or another name instead of the term's own.
  const { index, label } = P.contrasts();
  for (const [from, list] of index.out) {
    if (retired(from)) continue;
    const seen = new Set();
    for (const m of list) {
      if (!retired(m.iri) || seen.has(m.iri)) continue;
      seen.add(m.iri);
      const by = g.objects(iri(m.iri), NS.dcterms + "isReplacedBy").find(isIri);
      add(WARNING, "names-retired-term", iri(from), `its ${m.field === "scope" ? "scope note" : "usage rule"} names ${label(m.iri, m.lang || P.lang)}, which is retired${by ? `; ${label(by.v, m.lang || P.lang)} replaces it` : ""}. Name the term to use now.`);
    }
  }
  const prefNames = new Set();
  for (const c of terms) for (const o of texts(c, SKOS("prefLabel"))) prefNames.add(`${o.lang || ""}\u0000${words(o.v).join(" ")}`);
  const synonyms = new Map(); // lang \0 phrase -> term, or null when two have it
  for (const c of terms) {
    if (retired(c.v)) continue;
    for (const o of texts(c, SKOS("altLabel"))) {
      const ws = words(o.v);
      if (!ws.length || (ws.length === 1 && ws[0].length < 4)) continue;
      const k = `${o.lang || ""}\u0000${ws.join(" ")}`;
      if (prefNames.has(k)) continue;
      synonyms.set(k, synonyms.has(k) && synonyms.get(k) !== c.v ? null : c.v);
    }
  }
  for (const c of terms) {
    if (retired(c.v)) continue;
    for (const [p, field] of [[SKOS("scopeNote"), "scope note"], [USAGE, "usage rule"]]) {
      for (const o of texts(c, p)) {
        const ws = words(o.v);
        const said = new Set();
        // A word can be part of a longer name: "agreement" in "a framework agreement", which is a term itself.
        const inName = ws.map(() => 0); // how many words the longest name has that each word is in
        for (let i = 0; i < ws.length; i++) for (let n = 2; n <= 8 && i + n <= ws.length; n++) {
          if (prefNames.has(`${o.lang || ""}\u0000${ws.slice(i, i + n).join(" ")}`)) for (let j = i; j < i + n; j++) inName[j] = Math.max(inName[j], n);
        }
        for (let i = 0; i < ws.length; i++) {
          for (let n = 4; n >= 1; n--) {
            if (i + n > ws.length || inName.slice(i, i + n).every((x) => x > n)) continue;
            const phrase = ws.slice(i, i + n).join(" ");
            const to = synonyms.get(`${o.lang || ""}\u0000${phrase}`);
            if (!to || to === c.v || said.has(to)) continue;
            const name = label(to, o.lang || P.lang);
            if (words(o.v).join(" ").includes(words(name).join(" "))) continue; // it names the term too
            said.add(to);
            add(INFO, "names-synonym", c, `its ${field} says "${phrase}", another name of ${name}. Name ${name} itself: then the page links it, and a contrast with it is found.`);
          }
        }
      }
    }
  }
  for (const c of terms) {
    if (retired(c.v)) continue;
    const apart = notConfusedWith(index, c.v).filter((x) => !retired(x.key));
    if (apart.length > LIMITS.contrasts) add(WARNING, "many-contrasts", c, `is set apart from ${apart.length} terms (${apart.map((x) => label(x.key)).sort(compareStrings).join(", ")}). A reader takes in a few; keep the ${LIMITS.contrasts} people really mix up.`);
  }

  // Guidance that leaves no room in its module's context packs, and the steward named as an expert.
  const packSize = P.s.packSize || 8000;
  for (const [s, , o] of g.withPredicate(USAGE)) {
    if (!isIri(s) || !isLit(o) || !isScheme(s)) continue;
    const bytes = utf8(o.v) + PACK_HEAD;
    if (bytes > packSize) add(ERROR, "guidance-too-big", s, `has guidance of ${thousands(utf8(o.v))} bytes; with the head of a context pack that is more than the pack size (site.pack_size, ${thousands(packSize)} bytes), so the module's packs have no room for its terms. Shorten it.`);
  }
  for (const [s, , o] of g.withPredicate(NS.dcat + "contactPoint")) {
    if (!isIri(s) || !isIri(o)) continue;
    const files = P.subjectFiles.get(s.v) || [];
    const m = files.length ? P.moduleForPath(files[0]) : null;
    if (m && m.steward && expertHandle(o.v, P.s.githubWeb).toLowerCase() === String(m.steward).trim().toLowerCase()) {
      add(INFO, "expert-is-steward", s, `names ${m.steward}, the steward of ${m.title}, as an expert. The steward is asked anyway: name someone else who knows the term, or leave it out.`);
    }
  }
}

// -- "Not to be confused with" (contrasts.js): from both sides, and where two terms share a name ---------------

/** The project's own sources (sources/<key>.md) that a term, class or property names: those that aren't there, and those that were replaced. */
function sourceChecks(P, add) {
  const all = [NS.cmnsav + "directSource", NS.dcterms + "source"].flatMap((p) => [...P.data.withPredicate(p)].map(([s, , o]) => ({ s, at: isIri(s) && isIri(o) && sourceAt(P.s, o.v) })).filter((x) => x.at));
  const names = new Set(all.map(({ s, at }) => `${s.v} ${at.key}`)), said = new Set();
  for (const { s, at } of all) {
    const next = at.record && replacementFor(P.s, at.record, nameForSource(P.s, s.v));
    if (next && !names.has(`${s.v} ${next.key}`) && !said.has(`${s.v} ${at.key}`)) {
      said.add(`${s.v} ${at.key}`);
      add(WARNING, "source-replaced", s, `rests on ${shortName(at.record)}, and ${shortName(next)} came in its place. Does it still hold?`);
    }
    if (!at.record) add(WARNING, "source-unknown", s, `names the source @${at.key}, and there is no sources/${at.key}.md.`);
  }
}

/** Experts (dcat:contactPoint, experts.js): a few people who know the term best, as GitHub users or teams. */
function expertChecks(P, add) {
  const g = P.data;
  const by = new Map();
  for (const [s, , o] of g.withPredicate(NS.dcat + "contactPoint")) if (isIri(s)) (by.get(s.v) || by.set(s.v, []).get(s.v)).push(o);
  for (const k of [...by.keys()].sort(compareStrings)) {
    const os = by.get(k);
    const handles = os.filter(isIri).map((o) => expertHandle(o.v, P.s.githubWeb));
    if (handles.length > MAX_EXPERTS) add(WARNING, "many-experts", iri(k), `has ${handles.length} experts (${handles.join(", ")}). Name at most ${MAX_EXPERTS}, the people who know it best: with more, nobody feels asked.`);
    if (os.some((o) => !isIri(o))) add(WARNING, "expert-not-a-link", iri(k), "has an expert that is text, not a link. Write the expert as their GitHub page, <https://github.com/name>, or <mailto:name@example.org>.");
  }
}

function contrastChecks(P, add) {
  const g = P.data;
  const concepts = P.concepts();
  const { index } = P.contrasts();
  const retired = (v) => g.objects(iri(v), OWL("deprecated")).some((o) => o.v === "true");
  for (const x of oneSided(index)) {
    if (retired(x.to) || retired(x.from)) continue;
    const other = P.label(iri(x.from));
    const where = whereWords(x.field, other);
    add(WARNING, "one-sided-contrast", iri(x.to), `${where[0].toUpperCase()}${where.slice(1)} sets ${other} apart from it, but its own scope note and usage rules don't name ${other}. Add the matching note here, so that people and AI assistants reading this term see it too.`);
  }
  const apart = (a, b) => (index.out.get(a) || []).some((m) => m.iri === b && m.contrast) || (index.out.get(b) || []).some((m) => m.iri === a && m.contrast);
  const bySynonym = new Map();
  for (const c of concepts) {
    if (retired(c.v)) continue;
    for (const o of g.objects(c, SKOS("altLabel"))) if (isLit(o)) {
      const k = `${o.lang || ""}\u0000${o.v.trim().toLowerCase()}`;
      const list = bySynonym.get(k) || bySynonym.set(k, []).get(k);
      if (!list.some((x) => x.c.v === c.v)) list.push({ c, text: o.v });
    }
  }
  for (const list of bySynonym.values()) {
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const [a, b] = [list[i], list[j]];
      if (apart(a.c.v, b.c.v)) continue;
      const nb = P.label(b.c);
      add(WARNING, "shared-synonym", a.c, `shares the other name "${a.text}" with ${nb}, and neither's scope note or usage rules say when to use which. Add a usage rule to each, such as "Use ${P.label(a.c)}, not ${nb}, for …, because …".`);
    }
  }
}

// -- upper and lower case ---------------------------------------------------------------------------

function caseChecks(P, issues, paths) {
  const base = P.s.baseIri;
  const reported = new Set();
  const byId = new Map();
  const put = (k, v) => { if (!byId.has(k)) byId.set(k, []); byId.get(k).push(v); };
  for (const c of P.concepts()) if (c.v.startsWith(base)) put(`term\u0000${c.v.slice(base.length).toLowerCase()}`, c.v);
  for (const r of new Set([...P.classes(), ...P.properties()].map((x) => x.v))) put(`ontology\u0000${r.slice(P.s.ontologyNs.length).toLowerCase()}`, r);
  for (const members of byId.values()) {
    if (members.length < 2) continue;
    const group = sortedStrings(members);
    const names = group.map((c) => `${P.curie(iri(c))} (${P.label(iri(c))})`).join(" and ");
    const files = group.flatMap((c) => P.subjectFiles.get(c) || []);
    files.forEach((f) => reported.add(f));
    issues.push({ severity: ERROR, rule: "case-clash", message: `The identifiers ${names} differ only in upper/lower case. ${ID_CASE_EXPLANATION}`, focus: group[0], file: files[0] || "" });
  }
  const byPath = new Map();
  for (const path of [...P.files, ...P.errors.map((e) => e.path), ...paths]) {
    const k = path.toLowerCase();
    if (!byPath.has(k)) byPath.set(k, []);
    if (!byPath.get(k).includes(path)) byPath.get(k).push(path);
  }
  for (const group of byPath.values()) {
    if (group.length > 1 && !group.every((p) => reported.has(p))) {
      const sorted = [...group].sort(comparePaths);
      issues.push({ severity: ERROR, rule: "case-clash", message: `The files ${sortedStrings(group).join(" and ")} differ only in upper/lower case. ${CASE_EXPLANATION}`, focus: "", file: sorted[0] });
    }
  }
}
