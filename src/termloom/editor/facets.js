// The Facet table and the Workspace's queues: every term, class, property and individual as a row with its
// facets (kind, module, status, problems, ...), filtered by any of them, with counts of what each value
// would show. A saved view is such a filter, kept as a file in views/ (views.py checks those files).
//
// Counting follows faceted search: the counts of a facet's values are those of the rows that pass every
// other facet's filter, so choosing a second value of the same facet adds to what is shown.

import { rank } from "./find.js";
import { AI_CHECKS } from "./aiready.js";
import { SOURCE_LISTS } from "./model.js";

/** The facets, in the order the table shows them. `values` lists the values in a fixed order, if any. */
export const FACETS = [
  { key: "kind", title: "Kind", values: ["term", "class", "object", "datatype", "annotation", "property", "individual"] },
  { key: "module", title: "Module" },
  { key: "status", title: "Status" },
  { key: "severity", title: "Problems", values: ["error", "warning", "info", "none"] },
  { key: "rule", title: "Rule" },
  { key: "definition", title: "Definition", values: ["missing", "present"] },
  { key: "source", title: "Source", values: ["missing", "present"] },
  { key: "ready", title: "Ready for AI", values: ["ready", ...AI_CHECKS.map((c) => c.key)] },
  { key: "place", title: "Place in the hierarchy", values: ["top", "under", "alone"] },
  { key: "language", title: "No name in" },
  { key: "feedback", title: "Feedback", values: ["open", "none"] },
  { key: "changed", title: "Your changes", values: ["changed", "unchanged"] },
];
const FACET_KEYS = new Set(FACETS.map((f) => f.key));

/** The words shown for facet values. */
export const VALUE_NAMES = {
  kind: { term: "term", class: "class", object: "relationship", datatype: "value", annotation: "annotation", property: "property", individual: "individual" },
  severity: { error: "errors", warning: "warnings", info: "suggestions", none: "no problems" },
  definition: { missing: "missing", present: "present" },
  source: { missing: "missing", present: "present" },
  place: { top: "at the top", under: "under another", alone: "on its own (no broader, no narrower)" },
  feedback: { open: "open feedback", none: "none" },
  changed: { changed: "changed", unchanged: "unchanged" },
  ready: { ready: "ready", ...Object.fromEntries(AI_CHECKS.map((c) => [c.key, c.gap])) },
};
const RANK = { error: 0, warning: 1, info: 2 };
const NONE = Object.freeze([]);
const READY = Object.freeze(["ready"]);

/**
 * The rows: one per term, class, property and individual. `issues` are the engine's problems
 * (checkProject), `feedback` a Map iri -> open feedback, `changed` a Set of changed file paths, `ai` the
 * engine's readiness for data and AI (aiready.js), for the Ready for AI facet.
 */
export function facetRows(V, O, { issues = [], feedback = null, changed = new Set(), ai = null } = {}) {
  const langs = V.s.languages || [];
  const problems = new Map();
  for (const i of issues) if (i.focus) (problems.get(i.focus) || problems.set(i.focus, []).get(i.focus)).push(i);
  const rows = [];
  // Whether it says where it comes from; not asked of what is no longer used.
  const sourced = (key, status) => (["deprecated", "withdrawn"].includes(status) ? null
    : Object.values(SOURCE_LISTS).some((p) => O.g.objects({ t: "iri", v: key }, p).length) ? "present" : "missing");
  const add = (key, kind, path, module, labels, extra) => {
    const ps = problems.get(key) || NONE;
    const worst = ps.reduce((w, p) => (w === null || RANK[p.severity] < RANK[w] ? p.severity : w), null);
    const missing = kind === "individual" ? NONE : langs.filter((l) => !(labels[l] || "").trim());
    rows.push({
      key, kind, path, module, problems: ps,
      severity: worst || "none",
      rules: ps.length ? [...new Set(ps.map((p) => p.rule))] : NONE,
      language: missing.length ? missing : NONE, // rows share one empty list: a big table stays small
      feedback: feedback && feedback.has(key) ? feedback.get(key).length : 0,
      changed: changed.has(path),
      // Ready for AI: the checks it misses, or ready; nothing for what isn't assessed (individuals, retired ones).
      ready: ai && key in ai.assessed ? ai.entities[key] || READY : NONE,
      source: sourced(key, extra.status),
      ...extra,
    });
  };
  for (const t of V.terms.values()) {
    const kids = (V.children.get(t.iri) || []).length > 0;
    add(t.iri, "term", t.path, t.module, t.labels, {
      name: V.label(t.iri), status: t.status || "", definition: t.definition || "",
      place: t.broader.length ? "under" : kids ? "top" : "alone",
    });
  }
  const subs = O.subclassIndex();
  for (const i of O.items.values()) {
    const cls = i.kind === "class";
    add(i.iri, i.kind, i.path, i.module, i.labels, {
      name: O.name(i.iri), status: i.status || "", definition: i.kind === "individual" ? null : i.definition || "",
      place: cls ? (i.parents.length ? "under" : (subs.get(i.iri) || []).length ? "top" : "alone") : null,
    });
  }
  return rows;
}

/** The values a row has for a facet (a row may have several, or none). */
export function valuesOf(row, facet) {
  switch (facet) {
    case "rule": return row.rules;
    case "language": return row.language;
    case "ready": return row.ready;
    case "definition": return row.definition === null ? [] : [row.definition.trim() ? "present" : "missing"];
    case "place": return row.place ? [row.place] : [];
    case "feedback": return [row.feedback ? "open" : "none"];
    case "changed": return [row.changed ? "changed" : "unchanged"];
    case "status": return row.status ? [row.status] : [];
    default: return row[facet] === undefined || row[facet] === null ? [] : [row[facet]];
  }
}

/** Whether a row passes `filters` ({facet: [values]}), leaving out facet `except`. */
function passes(row, filters, except = null) {
  for (const [facet, wanted] of Object.entries(filters)) {
    if (facet === except || !wanted || !wanted.length) continue;
    const have = valuesOf(row, facet);
    if (!wanted.some((w) => have.includes(w))) return false;
  }
  return true;
}

/** The keys of the rows that match `query` (find.js), best first; null when there is no query. */
export function queryOrder(V, O, query) {
  if (!query || !query.trim()) return null;
  const all = [...rank(query, termCandidates(V), (v) => V.label(v), Infinity), ...rank(query, itemCandidates(O), (v) => O.name(v), Infinity)];
  all.sort((a, b) => a.tier - b.tier);
  return new Map(all.map((x, n) => [x.key, n]));
}
function* termCandidates(V) {
  const describe = (t) => {
    const own = V.label(t.iri);
    return [[own, ...Object.values(t.labels).filter((l) => l !== own), ...t.synonyms], t.id, t.definition];
  };
  for (const t of V.terms.values()) yield [t.iri, t, describe];
}
function* itemCandidates(O) {
  const describe = (i) => {
    const name = O.name(i.iri);
    return [[name, ...Object.values(i.labels).filter((l) => l !== name)], i.id, i.definition || ""];
  };
  for (const i of O.items.values()) yield [i.iri, i, describe];
}

/** The rows passing `filters`, and those matching the query (`order`, from queryOrder), sorted by `sort`. */
export function filterRows(rows, filters = {}, order = null, sort = "name") {
  const out = rows.filter((r) => (!order || order.has(r.key)) && passes(r, filters));
  const byName = (a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  const cmp = {
    name: byName,
    kind: (a, b) => a.kind.localeCompare(b.kind) || byName(a, b),
    module: (a, b) => a.module.localeCompare(b.module) || byName(a, b),
    status: (a, b) => a.status.localeCompare(b.status) || byName(a, b),
    severity: (a, b) => (RANK[a.severity] ?? 9) - (RANK[b.severity] ?? 9) || b.problems.length - a.problems.length || byName(a, b),
  }[sort] || byName;
  return out.sort(order && sort === "name" ? (a, b) => order.get(a.key) - order.get(b.key) : cmp);
}

/** For each facet, the count of each value among the rows passing the other facets' filters. */
export function facetCounts(rows, filters = {}, order = null) {
  const counts = Object.fromEntries(FACETS.map((f) => [f.key, new Map()]));
  for (const r of rows) {
    if (order && !order.has(r.key)) continue;
    // A row that fails two facets' filters counts for neither; one that fails one counts for that one.
    let failing = null, fails = 0;
    for (const [facet, wanted] of Object.entries(filters)) {
      if (!wanted || !wanted.length) continue;
      const have = valuesOf(r, facet);
      if (!wanted.some((w) => have.includes(w))) { failing = facet; if (++fails > 1) break; }
    }
    if (fails > 1) continue;
    for (const f of FACETS) {
      if (fails === 1 && f.key !== failing) continue;
      const m = counts[f.key];
      for (const v of valuesOf(r, f.key)) m.set(v, (m.get(v) || 0) + 1);
    }
  }
  return counts;
}

// -- saved views ------------------------------------------------------------------------------------

/** A view as termloom writes it to views/<name>.json (as views.py `canonical`). */
export function viewText(view) {
  const out = { title: view.title.trim() };
  if (view.description && view.description.trim()) out.description = view.description.trim();
  if (view.connections) {
    // A picture of connections (Lens): the entity it is about, the ones opened, the kinds of connection hidden.
    const c = view.connections;
    out.connections = { focus: c.focus, ...(c.open?.length ? { open: [...c.open] } : {}), ...(c.hidden?.length ? { hidden: [...c.hidden].sort() } : {}) };
  } else if (view.map) {
    // A map: of terms or classes, zoomed in at a module (its id) or an entity (its IRI), coloured by.
    const m = view.map;
    out.map = { of: m.of === "classes" ? "classes" : "terms", ...(m.at ? { at: m.at } : {}), ...(m.colour ? { colour: m.colour } : {}) };
  } else {
    out.filters = Object.fromEntries(Object.entries(view.filters || {}).filter(([k, v]) => FACET_KEYS.has(k) && v && v.length));
    out.query = (view.query || "").trim();
  }
  return JSON.stringify(out, null, 2) + "\n";
}

/** The view in a view file's text, or null if it isn't one. A view is a filter of the table (filters,
 * query), a picture of connections (connections) or a map (map). */
export function readView(text) {
  try {
    const v = JSON.parse(text);
    if (!v || typeof v.title !== "string" || typeof (v.filters || {}) !== "object") return null;
    const filters = {};
    for (const [k, vals] of Object.entries(v.filters || {})) if (FACET_KEYS.has(k) && Array.isArray(vals)) filters[k] = vals.map(String);
    const out = { title: v.title, description: v.description || "", filters, query: v.query || "" };
    const strings = (x) => (Array.isArray(x) ? x.map(String) : []);
    if (v.connections && typeof v.connections.focus === "string") out.connections = { focus: v.connections.focus, open: strings(v.connections.open), hidden: strings(v.connections.hidden) };
    else if (v.map && typeof v.map === "object") out.map = { of: v.map.of === "classes" ? "classes" : "terms", at: typeof v.map.at === "string" ? v.map.at : "", colour: typeof v.map.colour === "string" ? v.map.colour : "" };
    return out;
  } catch {
    return null;
  }
}

/** What kind of view: "connections", "map" or "table". */
export const viewKind = (v) => (v.connections ? "connections" : v.map ? "map" : "table");

/** The file name of a new view with this title: views/<slug>.json, not one of `taken`. */
export function viewPath(title, taken) {
  const base = title.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "view";
  let path = `views/${base}.json`;
  for (let n = 2; taken.has(path); n++) path = `views/${base}-${n}.json`;
  return path;
}

// -- the Workspace: queues ---------------------------------------------------------------------------

/**
 * The Workspace's queues: [{id, title, hint, filters, count}], each a filter of the Facet table. Problems
 * come grouped by rule (errors first). `rules` describes the rules (rules.json).
 */
export function queues(rows, rules = {}, { languages = [], askSource = false } = {}) {
  const count = (filters) => rows.reduce((n, r) => n + (passes(r, filters) ? 1 : 0), 0);
  const q = (id, title, hint, filters) => ({ id, title, hint, filters, count: count(filters) });
  const out = [
    q("errors", "Errors to fix", "Problems that stop a change from being accepted.", { severity: ["error"] }),
    q("warnings", "Warnings", "Worth a look; they don't stop a change.", { severity: ["warning"] }),
    q("definitions", "No definition yet", "Terms, classes and properties without a definition in the main language.", { definition: ["missing"] }),
    ...(askSource ? [q("sources", "No source yet", "Terms with a definition that doesn't say where it comes from.", { kind: ["term"], definition: ["present"], source: ["missing"] })] : []),
    q("alone", "Not linked to other terms", "Terms and classes with no broader and no narrower ones.", { place: ["alone"] }),
    q("drafts", "Drafts", "Not approved yet.", { status: ["draft"] }),
    q("ai", "Missing details for data and AI", "Terms, classes and properties that miss a check of readiness for data and AI.", { ready: AI_CHECKS.map((c) => c.key) }),
    q("feedback", "Open feedback", "Questions and suggestions from readers of the website.", { feedback: ["open"] }),
    q("changed", "Your changes", "What you changed in this session.", { changed: ["changed"] }),
  ];
  if (languages.length > 1) for (const l of languages.slice(1)) out.push(q(`lang-${l}`, `No name in ${l}`, "Translations still to do.", { language: [l] }));
  const byRule = new Map();
  for (const r of rows) for (const p of r.problems) {
    const k = `${p.severity}\u0000${p.rule}`;
    byRule.set(k, (byRule.get(k) || new Set()).add(r.key));
  }
  const ruleQueues = [...byRule].map(([k, keys]) => {
    const [severity, rule] = k.split("\u0000");
    const what = rules[rule] && rules[rule].what ? rules[rule].what.replace(/[*`]/g, "") : rule; // plain text, not Markdown
    return { id: `rule-${rule}`, title: what, hint: rule, severity, filters: { rule: [rule] }, count: keys.size };
  }).sort((a, b) => RANK[a.severity] - RANK[b.severity] || b.count - a.count);
  return { queues: out, rules: ruleQueues };
}
