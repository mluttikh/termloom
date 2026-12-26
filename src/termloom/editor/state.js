// The editor's state: the settings, the vocabulary, who is signed in, the open form, what changed. A screen imports
// what it uses, so its imports say what it depends on. An import is live: `V` is always the vocabulary as it is now.
// Only setState, at the end, changes which one it is. Below the state are short questions about it.

import { readAnswers, sourceOf } from "./answers.js";

/** The settings (settings.json). @type {import("./project-data").EditorSettings} */
export let S = null;
/** @type {any} */
export let V = null; // vocabulary
/** @type {any} */
export let O = null; // its ontology
/** @type {any} */
export let SHP = null; // its SHACL rules ("checks on data")
/** @type {any} */
export let B = null; // backend, null while not signed in
export let canWrite = false;

// What is on the screen.
export let module = "";
export let side = "terms"; // what the sidebar shows: terms, ontology or articles
/** @type {any} */
export let editor = null; // the open form: { form, original, file, id, dirty }
export let lastHash = "";

// Handed from one page to the next.
/** @type {string[]} */
export let groupSeed = []; // the members a new group starts with (the table view's Add to a group…)
/** @type {string | null} */
export let justAdded = null; // the IRI "Add, then add details" saved: its form says so, until something is typed
/** @type {(() => void) | null} */
export let pendingAction = null; // an action chosen in Read mode that needs the term's form (nav.js inForm)

// The project's files and what people say about them.
/** @type {Map<string, string>} */
export let changed = new Map(); // path -> status, files changed in this session
/** @type {Map<string, string>} */
export let snapshotFiles = new Map(); // path -> text, the files as the editor started from them
/** @type {Map<string, string>} */
export let views = new Map(); // path -> text: the saved views (views/*.json)
export let guideFiles = new Map(); // path -> text: the guide's questions answered with a no (guideanswers.js)
/** @type {Map<string, any>} */
export let patterns = new Map(); // patterns/<id>.yaml -> {pattern, problems} (patterns.js)
/** @type {any[]} */
export let testCards = []; // the test cards in questions/<module>.yaml ([{text, module, file}]), checked by the engine
/** @type {any[]} */
export let dataUse = []; // where data uses each entity: the data sources' pinned manifests (datause.js)
/** @type {any[]} */
export let provenance = []; // the records of AI-drafted text (provenance.py), from snapshot.json
/** @type {Map<string, any[]> | null} */
export let feedback = null; // iri -> [feedback issue], or null when it can't be read
/** @type {any[] | null} */
export let feedbackAll = null; // every open feedback issue, for the Inbox

// What the checks need and found (checking.js).
/** @type {Record<string, string>} */
export let externalTexts = {}; // path -> Turtle of the external ontologies, which the checks engine needs
/** @type {Record<string, any>} */
export let questionResults = {}; // per module, the competency questions' results [{status, data}], for readiness
/** @type {any} */
export let checksRun = null; // { version, promise }: the engine's last run, kept until a file changes

// -- questions about it ---------------------------------------------------------------------------

export const langName = (l) => (S.languageNames || {})[l] || l;
/** The module, or {} when there is none with this id. @returns {Partial<import("./project-data").Module>} */
export const moduleOf = (id) => S.modules.find((m) => m.id === id) || {};
export const moduleTitle = (id) => moduleOf(id).title || id || "";
export const what = (kind) => (kind === "class" ? "class" : kind === "individual" ? "individual" : "property");
/** Keep the text of a file of answers to what data asks for (answers.js), or null when it is gone. */
export function setAnswers(path, text) {
  dataUse = dataUse.map((s) => (s.name === sourceOf(path) && s.wanted ? { ...s, answers: readAnswers(text) } : s));
}
/** What an answer's term is now: itself, what replaced it, or "" when it is gone or retired without one replacement. One
 * from outside the vocabulary stands as it is (answers.py standing). */
export function standing(iri) {
  for (const seen = new Set(); !seen.has(iri);) {
    seen.add(iri);
    const x = V.terms.get(iri) || O.items.get(iri);
    if (!x) return [S.baseIri, S.ontologyNs, S.individualsNs].some((ns) => iri.startsWith(ns)) ? "" : iri;
    if (!["deprecated", "withdrawn"].includes(x.status) && !x.deprecated) return iri;
    if ((x.replacedBy || []).length !== 1) return "";
    iri = x.replacedBy[0];
  }
  return "";
}
/** Keep the text of a file of the guide's answers, or null when it is gone: the guide is worked out again. */
export function setGuideFile(path, text) {
  if (text === null) guideFiles.delete(path); else guideFiles.set(path, text);
  checksRun = null;
}
export const isViewPath = (p) => /^views\/[a-z0-9][a-z0-9-]*\.json$/.test(p);

// A module's stage (ontology.yaml) decides what the forms offer: a vocabulary has names and definitions,
// a taxonomy adds the hierarchy, a thesaurus related terms and links, an ontology classes and properties.
// A field that already has a value is always shown, so nothing in a file is hidden.
export const STAGE_ORDER = ["vocabulary", "metadata", "taxonomy", "thesaurus", "ontology", "knowledge-graph"];
export function atStage(id, stage) {
  const m = moduleOf(id);
  return STAGE_ORDER.indexOf(m.stage || "ontology") >= STAGE_ORDER.indexOf(stage);
}
/** Whether a module has an ontology to edit: from the ontology stage, or when it has classes anyway. */
export const hasOntology = (id) => atStage(id, "ontology") || O.classes(id).length > 0 || O.properties(id).length > 0;

export const isDirty = () => !!(editor && editor.dirty);
/** Whether Save can go on to submitting: on GitHub, with changes not yet submitted. */
export const splitSave = () => !!B && B.kind === "github" && !B.pull;
/** Whether New module… is offered: on this computer to whoever may change the files; on the published editor
 * to anyone, as a request to the maintainers (a GitHub issue). */
export const canAddModule = () => (S.mode === "local" ? canWrite : !!S.github);

// -- changing it ----------------------------------------------------------------------------------

const SET = {
  S: (x) => { S = x; },
  V: (x) => { V = x; },
  O: (x) => { O = x; },
  SHP: (x) => { SHP = x; },
  B: (x) => { B = x; },
  canWrite: (x) => { canWrite = x; },
  module: (x) => { module = x; },
  side: (x) => { side = x; },
  editor: (x) => { editor = x; },
  lastHash: (x) => { lastHash = x; },
  groupSeed: (x) => { groupSeed = x; },
  justAdded: (x) => { justAdded = x; },
  pendingAction: (x) => { pendingAction = x; },
  changed: (x) => { changed = x; },
  snapshotFiles: (x) => { snapshotFiles = x; },
  views: (x) => { views = x; },
  guideFiles: (x) => { guideFiles = x; },
  patterns: (x) => { patterns = x; },
  testCards: (x) => { testCards = x; },
  dataUse: (x) => { dataUse = x; },
  provenance: (x) => { provenance = x; },
  feedback: (x) => { feedback = x; },
  feedbackAll: (x) => { feedbackAll = x; },
  externalTexts: (x) => { externalTexts = x; },
  questionResults: (x) => { questionResults = x; },
  checksRun: (x) => { checksRun = x; },
};

/** Change some of the state: `setState({ editor: null })`, in the order given.
 * @param {Partial<Record<keyof typeof SET, any>>} changes */
export function setState(changes) {
  for (const [name, x] of Object.entries(changes)) SET[name](x);
}
