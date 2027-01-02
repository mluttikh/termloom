// Readiness for data and AI: for every term, class and property, a checklist of what people and AI
// assistants need to use it well (a definition, names without abbreviations, other names that point to
// one term only, ...), and per module and for the project, how much of it is done. The rubric (which
// checks count, the minimum score, the abbreviations a project allows) is in ontology.yaml under
// readiness.ai. checks.js runs it with the other checks, so the editor, `termloom guide --ai` and the
// website show the same numbers.

import { schemeIri } from "./modules.js";
import { NS, iri } from "./turtle.js";
import { graphIndex } from "./contrasts.js";
import { nameKey } from "./duplicates.js";

const SKOS = (n) => NS.skos + n;
const RDFS = (n) => NS.rdfs + n;
const OWL = (n) => NS.owl + n;
const ADMS_STATUS = "http://purl.org/adms/status/";
const APPROVED = ADMS_STATUS + "Completed";
const RETIRED = [ADMS_STATUS + "Deprecated", ADMS_STATUS + "Withdrawn"];

/** The checks, in the order they are shown: what each asks, in words, and what it applies to. A failing
 * check's `gap` names the gap (the Ready for AI filter in Find and filter). */
export const AI_CHECKS = [
  { key: "definition", text: "Has a definition", gap: "no definition", kinds: ["term", "class", "property"] },
  { key: "names", text: "Its name spells words out (no abbreviations)", gap: "abbreviation in the name", kinds: ["term", "class", "property"] },
  { key: "synonyms", text: "Its other names belong to it alone", gap: "other name used elsewhere", kinds: ["term"] },
  { key: "datatype", text: "A value says what type it is (a datatype)", gap: "no datatype", kinds: ["datatype"] },
  { key: "owner", text: "Has an owner (its module's steward)", gap: "no owner", kinds: ["term", "class", "property"] },
  { key: "approved", text: "Is approved", gap: "not approved", kinds: ["term", "class", "property"] },
  { key: "ai-checked", text: "AI-drafted text has been checked by a person", gap: "AI text not checked", kinds: ["term", "class", "property"] },
  { key: "disambiguated", text: "Says when to use it rather than a term with the same or a similar name", gap: "not set apart", kinds: ["term"] },
  { key: "clean-text", text: "Its texts are written about the business (no placeholders, capitals or text to an AI)", gap: "text to fix", kinds: ["term", "class", "property"] },
  // Only when readiness.ai.checks names it: a project that wants someone to ask about every term.
  { key: "expert", text: "Has an expert to ask (dcat:contactPoint)", gap: "no expert", kinds: ["term"], optional: true },
];
/** Checks of a module as a whole: each counts once in its module's score, and in the project's. */
export const MODULE_CHECKS = [
  { key: "guidance", text: "The module has guidance, within its budget", gap: "no guidance", module: true },
];
/** Checks of the project as a whole: they show, but don't count in the score. */
export const PROJECT_CHECKS = [
  { key: "prefixes", text: "One prefix for each namespace" },
];
export const AI_CHECK_KEYS = [...AI_CHECKS, ...MODULE_CHECKS, ...PROJECT_CHECKS].map((c) => c.key);
/** Findings of checks.js that make a text unfit for AI assistants (clean-text). */
const UNCLEAN = new Set(["instruction-in-text", "placeholder", "addressed-to-ai", "shouting"]);
/** Findings that say a module's guidance is over its budget (guidance). */
const OVER_BUDGET = new Set(["long-guidance", "guidance-too-big"]);

/** Short forms that are well known enough to leave in a name. A project adds its own (readiness.ai.allow). */
export const ALLOWED = ["API", "CO2", "CSV", "EU", "GPS", "HR", "HTML", "IBAN", "ID", "IRI", "ISO", "IT", "JSON", "PDF",
  "SQL", "UK", "UN", "URI", "URL", "US", "USA", "VAT", "XML"];
/** Abbreviations written in lower case that names often use. */
const SHORT_WORDS = new Set(["acct", "addr", "amt", "avg", "ccy", "cnt", "cust", "dept", "desc", "dob", "dt", "mgr", "msg",
  "nbr", "num", "pct", "qty", "tel", "txn", "wt"]);

/** The abbreviations in a name: acronyms (SKU, ETA), short forms with a dot (Qty.) and well-known short
 * words (qty, amt). `known(word)` says whether the vocabulary names the word itself (then it is fine). */
export function abbreviations(name, known = () => false) {
  const out = [];
  for (const word of name.split(/[\s/(),;:]+|-(?=\S)/)) {
    if (!word) continue;
    const bare = word.replace(/[.'’]+$/, "");
    const acronym = /^[A-Z][A-Z0-9&]{1,5}$/.test(bare) && (bare.match(/[A-Z]/g) || []).length >= 2;
    const dotted = /^[A-Za-z]{1,5}\.$/.test(word) && word.length > 2;
    const short = SHORT_WORDS.has(bare.toLowerCase()) && bare === bare.toLowerCase();
    if ((acronym || dotted || short) && !known(bare)) out.push(bare);
  }
  return out;
}

const lower = (s) => s.trim().toLowerCase();
const isLit = (t) => t && t.t === "lit";
const FIELD_PREDICATES = { name: SKOS("prefLabel"), definition: SKOS("definition"), synonym: SKOS("altLabel"), broader: SKOS("broader"), usage: NS.cmnsav + "usageNote" };

/** The rubric as ontology.yaml gives it (settings.readinessAI): {checks, minimum, allow}, with defaults. */
export function rubricOf(settings) {
  const r = (settings && settings.readinessAI) || {};
  const optional = new Set(AI_CHECKS.filter((c) => c.optional).map((c) => c.key));
  const checks = Array.isArray(r.checks) && r.checks.length ? AI_CHECK_KEYS.filter((k) => r.checks.includes(k)) : AI_CHECK_KEYS.filter((k) => !optional.has(k));
  return { checks, minimum: typeof r.minimum === "number" ? r.minimum : null, allow: [...ALLOWED, ...(r.allow || []).map(String)] };
}

/**
 * Readiness for data and AI. `P` and `f` are checks.js's Project and Facts; `provenance` the records of
 * AI-drafted text (provenance.py). Returns
 *   {checks: [{key, text, gap}], project: [{key, text, ok, items}], minimum, score, passed, applicable,
 *    ready, total, modules: {id: {score, passed, applicable, ready, total, complete, gaps: {key: n},
 *    items: {key: [first five, described]}}}, entities: {iri: [failing keys]}, assessed: {iri: module id},
 *    branches: {iri: terms not ready below it}}.
 * The score is the share of the checks that pass, over every term, class and property (retired ones
 * aside); a module is complete when all of its are ready, and a term's branch when it and every term
 * below it are.
 */
export function aiReadiness(P, f, { provenance = [], issues = [] } = {}) {
  const g = P.data;
  const rubric = rubricOf(P.s);
  const on = new Set(rubric.checks);
  const checks = AI_CHECKS.filter((c) => on.has(c.key));
  const moduleChecks = MODULE_CHECKS.filter((c) => on.has(c.key));
  const found = (rules) => new Set(issues.filter((i) => rules.has(i.rule) && i.focus).map((i) => i.focus));
  const allow = new Set(rubric.allow);
  const retired = (s) => g.objects(s, NS.adms + "status").some((o) => RETIRED.includes(o.v)) || g.objects(s, OWL("deprecated")).some((o) => o.v === "true");

  // Every name and other name in the vocabulary (lower case, per language) -> the entities that have it.
  const named = new Map();
  const note = (lang, text, key) => {
    const k = `${lang}\u0000${lower(text)}`;
    (named.get(k) || named.set(k, new Set()).get(k)).add(key);
  };
  const entities = [];
  for (const m of P.s.modules) {
    for (const c of f.terms.get(m.id)) entities.push({ node: c, kind: "term", module: m });
    for (const c of f.classes.get(m.id)) entities.push({ node: c, kind: "class", module: m });
    for (const p of f.properties.get(m.id)) entities.push({ node: p, kind: P.propertyKind(p) === "datatype" ? "datatype" : "property", module: m });
  }
  for (const e of entities) {
    for (const p of [SKOS("prefLabel"), RDFS("label"), SKOS("altLabel")]) {
      for (const o of g.objects(e.node, p)) if (isLit(o)) note(o.lang || "", o.v, e.node.v);
    }
  }
  // A word is fine in a name when the project allows it, or another entity has it as its name or other name
  // (the vocabulary says what it means).
  const byText = new Map();
  for (const [k, keys] of named) {
    const text = k.slice(k.indexOf("\u0000") + 1);
    const all = byText.get(text) || byText.set(text, new Set()).get(text);
    for (const x of keys) all.add(x);
  }
  const namedElsewhere = (w, self) => allow.has(w) || [...(byText.get(lower(w)) || [])].some((k) => k !== self);

  // AI-drafted text that still holds and that nobody named has checked (a proposal through termloom ai serve),
  // until the entity is approved.
  const unchecked = new Set();
  for (const r of provenance) {
    const p = FIELD_PREDICATES[r.field];
    if (!p || r.edited || r.accepted_by) continue;
    const holds = g.objects(iri(r.entity), p).some((o) => (r.field === "broader" ? o.t === "iri" && o.v === r.text
      : isLit(o) && o.v === r.text && (o.lang || "") === (r.lang || "")));
    if (holds) unchecked.add(r.entity);
  }

  // Terms with the same name or other name, or names with the same words ("Shipping container", "Containers,
  // shipping"): each needs a scope note or usage rule that sets it apart from the other.
  const clash = new Map(); // term -> the other terms it shares a name with
  if (on.has("disambiguated")) {
    const terms = entities.filter((e) => e.kind === "term" && !retired(e.node)).map((e) => e.node.v);
    const byName = new Map();
    const put = (k, v) => (byName.get(k) || byName.set(k, new Set()).get(k)).add(v);
    for (const v of terms) {
      for (const p of [SKOS("prefLabel"), SKOS("altLabel")]) for (const o of g.objects(iri(v), p)) if (isLit(o)) put(`${o.lang || ""}\u0000${lower(o.v)}`, v);
      for (const o of g.objects(iri(v), SKOS("prefLabel"))) if (isLit(o) && nameKey(o.v)) put(`${o.lang || ""}\u0001${nameKey(o.v)}`, v);
    }
    for (const vs of byName.values()) {
      if (vs.size < 2) continue;
      for (const v of vs) for (const w of vs) if (v !== w) (clash.get(v) || clash.set(v, new Set()).get(v)).add(w);
    }
  }
  const index = clash.size ? (P.contrasts ? P.contrasts() : graphIndex(g, P.lang)).index : null;
  const setApart = (v, w) => (index.out.get(v) || []).some((m) => m.iri === w && m.contrast);
  const unclean = on.has("clean-text") ? found(UNCLEAN) : new Set();

  const failing = {};
  const assessed = {};
  const keys = [...checks, ...moduleChecks];
  const modules = Object.fromEntries(P.s.modules.map((m) => [m.id, { score: null, passed: 0, applicable: 0, ready: 0, total: 0,
    complete: false, gaps: Object.fromEntries(keys.map((c) => [c.key, 0])), items: Object.fromEntries(keys.map((c) => [c.key, []])) }]));
  let passed = 0, applicable = 0, ready = 0;
  for (const e of entities) {
    const s = e.node;
    if (retired(s)) continue;
    assessed[s.v] = e.module.id;
    const fails = [];
    for (const c of checks) {
      if (!c.kinds.includes(e.kind) && !(e.kind === "datatype" && c.kinds.includes("property"))) continue;
      let ok = true;
      switch (c.key) {
        case "definition":
          ok = !!(f.text(s, SKOS("definition")) || (e.kind !== "term" && f.text(s, RDFS("comment"))));
          break;
        case "names": {
          // A name that is itself an acronym (SKU) fails too: spell it out, and keep the acronym as an other name.
          const name = f.text(s, SKOS("prefLabel")) || f.text(s, RDFS("label"));
          ok = !name || !abbreviations(name, (w) => namedElsewhere(w, s.v)).length;
          break;
        }
        case "synonyms":
          ok = !g.objects(s, SKOS("altLabel")).some((o) => isLit(o) && [...(named.get(`${o.lang || ""}\u0000${lower(o.v)}`) || [])].some((k) => k !== s.v));
          break;
        case "datatype":
          ok = g.objects(s, RDFS("range")).length > 0;
          break;
        case "owner":
          ok = !!(e.module.steward && String(e.module.steward).trim());
          break;
        case "expert": // its own: experts aren't taken over from broader terms
          ok = g.objects(s, NS.dcat + "contactPoint").length > 0;
          break;
        case "approved":
          ok = g.objects(s, NS.adms + "status").some((o) => o.v === APPROVED);
          break;
        case "ai-checked":
          ok = !unchecked.has(s.v) || g.objects(s, NS.adms + "status").some((o) => o.v === APPROVED);
          break;
        case "disambiguated":
          ok = [...(clash.get(s.v) || [])].every((w) => setApart(s.v, w));
          break;
        case "clean-text":
          ok = !unclean.has(s.v);
          break;
      }
      const m = modules[e.module.id];
      m.applicable++; applicable++;
      if (ok) { m.passed++; passed++; continue; }
      fails.push(c.key);
      m.gaps[c.key]++;
      if (m.items[c.key].length < 5) m.items[c.key].push(P.describe(s));
    }
    const m = modules[e.module.id];
    m.total++;
    if (fails.length) failing[s.v] = fails;
    else { m.ready++; ready++; }
  }
  // The module's own checks: guidance in the default language, within its budget.
  if (moduleChecks.length) {
    const over = found(OVER_BUDGET);
    for (const mod of P.s.modules) {
      const m = modules[mod.id];
      if (!m.total) continue;
      const scheme = schemeIri(P.s, mod);
      const text = g.objects(iri(scheme), NS.cmnsav + "usageNote").find((o) => isLit(o) && (o.lang || P.lang) === P.lang && o.v.trim());
      const why = !text ? "no guidance yet" : over.has(scheme) ? "the guidance is over its budget" : "";
      m.applicable++; applicable++;
      if (!why) { m.passed++; passed++; continue; }
      m.gaps.guidance = 1;
      m.items.guidance.push(why);
    }
  }
  const share = (a, b) => (b ? Math.round((a / b) * 1000) / 1000 : null);
  for (const m of Object.values(modules)) {
    m.score = share(m.passed, m.applicable);
    m.complete = m.total > 0 && m.ready === m.total;
  }

  // The roll-up in the tree: per term, how many terms below it (its whole branch) are not ready.
  const branches = {};
  const memo = new Map();
  const below = (v, seen) => {
    if (memo.has(v)) return memo.get(v);
    let n = 0;
    for (const k of f.narrower.get(v) || []) {
      if (seen.has(k)) continue;
      seen.add(k);
      n += (failing[k] ? 1 : 0) + below(k, seen);
    }
    memo.set(v, n);
    return n;
  };
  for (const m of P.s.modules) for (const c of f.terms.get(m.id)) {
    const n = below(c.v, new Set([c.v]));
    if (n) branches[c.v] = n;
  }

  // The project: one prefix for each namespace, in the files and in ontology.yaml.
  const project = [];
  if (on.has("prefixes")) {
    const clashes = Object.entries(P.prefixUses || {}).filter(([, ps]) => ps.length > 1)
      .map(([ns, ps]) => `${ps.join(", ")} for ${ns}`);
    project.push({ key: "prefixes", text: PROJECT_CHECKS[0].text, ok: !clashes.length, items: clashes.slice(0, 5), count: clashes.length });
  }
  return {
    checks: [...checks.map(({ key, text, gap }) => ({ key, text, gap })), ...moduleChecks.map(({ key, text, gap }) => ({ key, text, gap, module: true }))], project, minimum: rubric.minimum,
    score: share(passed, applicable), passed, applicable, ready, total: Object.keys(assessed).length, modules,
    entities: failing, assessed, branches,
  };
}
