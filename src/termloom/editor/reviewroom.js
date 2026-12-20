// The Review room: what a proposal (a pull request) changes, statement by statement, so that a reviewer can
// accept or leave out each change; the files without the changes left out; which other open proposals
// touch the same entities; and comments per entity.
//
//   proposalChanges(before, after, {name, describe})   [{subject, name, kind, paths, changes: [...]}]
//   leaveOut(before, after, changes, {prefixes, languages})   {path: Turtle or null}: the files without `changes`
//   overlaps(entities, proposals)                       Map subject -> [proposal] that changes the same file
//   aboutComment(iri, name, text) / threads(comments)   comments about one entity, and grouping them
//   reviewBody(entities, leftOut, reasons)              the review's text on the pull request
//   wordDiff(a, b)                                      [{op: "same" | "del" | "ins", text}]: a text change, by word
//   proposalSummary(entities)                           "In short": what it adds, changes and removes, in words
//   changesKey(entity)                                  a short key that changes when the entity's changes do
//
// Pure, without the DOM.
import { parse, serialize, prefixesFor, compareStrings } from "./turtle.js";
import { closureOf } from "./model.js";

const NS = {
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#", rdfs: "http://www.w3.org/2000/01/rdf-schema#",
  owl: "http://www.w3.org/2002/07/owl#", skos: "http://www.w3.org/2004/02/skos/core#",
  dct: "http://purl.org/dc/terms/", adms: "http://www.w3.org/ns/adms#",
  cmnsav: "https://www.omg.org/spec/Commons/AnnotationVocabulary/", dcat: "http://www.w3.org/ns/dcat#",
};
/** Statements that change what AI assistants are told (routing.py: a major change in any language). */
const TOLD = new Set([NS.cmnsav + "usageNote"]);

/** How each statement is named in the list of changes (as termloom diff names them). */
export const FIELDS = {
  [NS.skos + "prefLabel"]: "Name", [NS.rdfs + "label"]: "Name", [NS.skos + "altLabel"]: "Other name",
  [NS.skos + "hiddenLabel"]: "Search-only name", [NS.skos + "definition"]: "Definition", [NS.skos + "scopeNote"]: "Scope note", [NS.skos + "notation"]: "Code",
  [NS.skos + "example"]: "Example", [NS.skos + "note"]: "Note", [NS.skos + "broader"]: "Broader term", [NS.skos + "narrower"]: "Narrower term",
  [NS.skos + "related"]: "Related term", [NS.skos + "inScheme"]: "Module", [NS.skos + "topConceptOf"]: "Top term of",
  [NS.skos + "exactMatch"]: "Exact match", [NS.skos + "closeMatch"]: "Close match", [NS.skos + "broadMatch"]: "Broader match",
  [NS.skos + "narrowMatch"]: "Narrower match", [NS.skos + "relatedMatch"]: "Related match", [NS.skos + "editorialNote"]: "Note for editors",
  [NS.skos + "changeNote"]: "Change note", [NS.skos + "historyNote"]: "History note", [NS.skos + "notation"]: "Code",
  [NS.cmnsav + "usageNote"]: "Usage rule", [NS.dcat + "contactPoint"]: "Expert", [NS.dcterms + "source"]: "Source",
  [NS.rdfs + "comment"]: "Comment", [NS.rdfs + "seeAlso"]: "See also", [NS.rdfs + "subClassOf"]: "Is a kind of",
  [NS.owl + "equivalentClass"]: "Is exactly", [NS.owl + "disjointWith"]: "Never overlaps with", [NS.rdfs + "domain"]: "Used for",
  [NS.rdfs + "range"]: "Value", [NS.rdfs + "subPropertyOf"]: "Is a kind of", [NS.owl + "inverseOf"]: "Other direction",
  [NS.rdfs + "isDefinedBy"]: "Defined by", [NS.dcterms + "subject"]: "Models the term", [NS.rdf + "type"]: "Type",
  [NS.adms + "status"]: "Status", [NS.owl + "deprecated"]: "Deprecated", [NS.dcterms + "isReplacedBy"]: "Replaced by",
  [NS.owl + "sameAs"]: "Same as", [NS.owl + "differentFrom"]: "Different from", [NS.owl + "hasKey"]: "Identified by",
};
// One value per language: a change of it is one change (old → new), not a removal and an addition.
const ONE_PER_LANGUAGE = new Set([NS.skos + "prefLabel", NS.rdfs + "label", NS.skos + "definition", NS.skos + "scopeNote", NS.rdfs + "comment"]);

const localName = (v) => decodeURIComponent(v.split(/[/#]/).pop() || v);

/** A file's triples, or null when it can't be read (validate says why). */
function read(text) {
  if (text === null || text === undefined) return null;
  try { return parse(text); } catch { return null; }
}

/** A blank node by what it says, so that the same rule written twice compares equal. */
function canon(by, o, seen = new Set()) {
  if (o.t === "iri") return `<${o.v}>`;
  if (o.t === "lit") return JSON.stringify(o.v) + (o.lang ? `@${o.lang.toLowerCase()}` : "") + (o.dt ? `^^${o.dt}` : "");
  if (seen.has(o.v)) return "[…]";
  const inner = (by.get(o.v) || []).map(([, p, x]) => `${p.v} ${canon(by, x, new Set([...seen, o.v]))}`).sort();
  return `[${inner.join("; ")}]`;
}

/** {subject: Map(key -> {p, o, triples, path})} for every IRI subject of the files. */
function statementsOf(files) {
  const out = new Map();
  for (const [path, text] of Object.entries(files)) {
    const parsed = read(text);
    if (!parsed) continue;
    const blank = new Map();
    for (const t of parsed.triples) if (t[0].t === "bnode") (blank.get(t[0].v) || blank.set(t[0].v, []).get(t[0].v)).push(t);
    for (const t of parsed.triples) {
      if (t[0].t !== "iri") continue;
      const key = `${t[1].v} ${canon(blank, t[2])}`;
      const mine = out.get(t[0].v) || out.set(t[0].v, new Map()).get(t[0].v);
      if (mine.has(key)) continue;
      const triples = t[2].t === "bnode" ? [t, ...closureOf(parsed.triples, t[2])] : [t];
      mine.set(key, { p: t[1].v, o: t[2], triples, path });
    }
  }
  return out;
}

function pathsOf(statements) {
  return [...new Set([...(statements?.values() || [])].map((x) => x.path))].sort(compareStrings);
}

/**
 * What a proposal changes, entity by entity: `before` and `after` are {path: Turtle, or null for a file that
 * isn't there}, for the files it changes. `name(iri)` names an entity; `describe(triples, node)` a rule (a
 * blank node) in words. An entity is added (only after has it), removed or changed; each of its changes is
 * {id, op: "add" | "remove" | "change" | "move", field, text, from, to, removed, added (statements),
 * fixed (true: can't be left out alone)}.
 */
export function proposalChanges(before, after, { name: nameOf = localName, describe = () => "a rule", lang: main = "en" } = {}) {
  const A = statementsOf(before), B = statementsOf(after);
  // Names as the proposal has them (a new or renamed entity), else as `name` gives them.
  const labels = new Map();
  for (const X of [A, B]) for (const [s, st] of X) for (const x of st.values()) {
    if ((x.p === NS.skos + "prefLabel" || x.p === NS.rdfs + "label") && x.o.t === "lit" && (!labels.has(s) || x.o.lang === main)) labels.set(s, x.o.v);
  }
  const name = (v) => labels.get(v) || nameOf(v);
  const value = (x) => {
    if (x.o.t === "lit") return `"${x.o.v}"`;
    if (x.o.t === "iri") return x.p === NS.rdf + "type" ? localName(x.o.v) : name(x.o.v);
    return describe(x.triples, x.o);
  };
  const field = (x) => FIELDS[x.p] || name(x.p);
  const lang = (x) => (x.o.t === "lit" && x.o.lang ? ` (${x.o.lang})` : "");
  const entities = [];
  for (const s of [...new Set([...A.keys(), ...B.keys()])].sort(compareStrings)) {
    const a = A.get(s) || new Map(), b = B.get(s) || new Map();
    const removed = [...a].filter(([k]) => !b.has(k)).map(([key, x]) => ({ key, ...x }));
    const added = [...b].filter(([k]) => !a.has(k)).map(([key, x]) => ({ key, ...x }));
    const changes = [];
    // Old → new, for a text there is one of per language.
    const slot = (x) => (ONE_PER_LANGUAGE.has(x.p) && x.o.t === "lit" ? `${x.p} ${x.o.lang || ""}` : null);
    const pairs = new Map();
    for (const [side, list] of [["removed", removed], ["added", added]]) for (const x of list) {
      const k = slot(x);
      if (k) (pairs.get(k) || pairs.set(k, { removed: [], added: [] }).get(k))[side].push(x);
    }
    const paired = new Set();
    for (const [k, p] of pairs) {
      if (p.removed.length !== 1 || p.added.length !== 1) continue;
      const [r, n] = [p.removed[0], p.added[0]];
      paired.add(r).add(n);
      changes.push({ id: `change ${s} ${k}`, op: "change", field: field(n), lang: lang(n), from: value(r), to: value(n),
        text: `${field(n)}${lang(n)}: ${value(r)} → ${value(n)}`, removed: [r], added: [n] });
    }
    for (const r of removed) if (!paired.has(r)) changes.push({ id: `remove ${s} ${r.key}`, op: "remove", field: field(r), lang: lang(r),
      to: value(r), text: `${field(r)}${lang(r)}: ${value(r)}`, removed: [r], added: [] });
    for (const n of added) if (!paired.has(n)) changes.push({ id: `add ${s} ${n.key}`, op: "add", field: field(n), lang: lang(n),
      to: value(n), text: `${field(n)}${lang(n)}: ${value(n)}`, removed: [], added: [n] });
    const was = pathsOf(a), is = pathsOf(b);
    if (a.size && b.size && was.join() !== is.join()) {
      changes.push({ id: `move ${s}`, op: "move", field: "File", text: `Moved from ${was.join(", ")} to ${is.join(", ")}`,
        removed: [], added: [], fixed: true });
    }
    if (!changes.length) continue;
    if (!a.size || !b.size) { // a new or removed entity is one change, with everything it says
      const all = [...changes];
      changes.length = 0;
      const verb = a.size ? "Removed" : "Added";
      changes.push({ id: `${verb.toLowerCase()} ${s}`, op: a.size ? "remove" : "add", field: "Entity",
        text: `${verb}, with ${all.filter((c) => c.field !== "Type").map((c) => c.text).join("; ") || "nothing else"}`,
        removed: all.flatMap((c) => c.removed), added: all.flatMap((c) => c.added) });
    }
    for (const c of changes) if ([...c.removed, ...c.added].some((x) => TOLD.has(x.p))) c.told = true;
    const ORDER = { change: 0, add: 1, remove: 2, move: 3 };
    changes.sort((x, y) => ORDER[x.op] - ORDER[y.op] || compareStrings(x.text, y.text));
    entities.push({ subject: s, name: name(s), kind: !a.size ? "added" : !b.size ? "removed" : "changed", paths: is.length ? is : was, changes });
  }
  return entities;
}

/**
 * The files of the proposal without `changes` (from proposalChanges): what they add taken out, what they
 * remove put back (into the file the entity is in now, else the one it was in). Returns {path: Turtle, or
 * null to delete the file} for the files that change, written as termloom fmt writes them.
 */
export function leaveOut(before, after, changes, { prefixes = {}, languages = [] } = {}) {
  const files = new Map();
  const file = (path) => { // as the proposal has it; a file it deletes starts empty, with its old prefixes
    if (!files.has(path)) {
      const now = read(after[path] ?? null), was = read(before[path] ?? null);
      files.set(path, { prefixes: (now || was || {}).prefixes || {}, triples: [...(now ? now.triples : [])], changed: false });
    }
    return files.get(path);
  };
  const key = (t) => `${t[0].t}:${t[0].v} ${t[1].v} ${t[2].t}:${t[2].v}:${t[2].lang || ""}:${t[2].dt || ""}`;
  const now = new Map(); // subject -> the files it is in, after
  for (const [path, text] of Object.entries(after)) for (const t of read(text)?.triples || []) {
    if (t[0].t === "iri") (now.get(t[0].v) || now.set(t[0].v, new Set()).get(t[0].v)).add(path);
  }
  for (const c of changes) {
    for (const x of c.added) {
      const f = file(x.path);
      const drop = new Set(x.triples.map(key));
      f.triples = f.triples.filter((t) => !drop.has(key(t)));
      f.changed = true;
    }
    for (const x of c.removed) {
      const s = x.triples[0][0].v;
      const target = [...(now.get(s) || [])].sort(compareStrings)[0] || x.path;
      const f = file(target);
      f.triples.push(...x.triples);
      f.changed = true;
    }
  }
  const out = {};
  for (const [path, f] of files) {
    if (!f.changed) continue;
    out[path] = f.triples.length ? serialize(f.triples, prefixesFor(prefixes, f.prefixes), languages) : null;
  }
  return out;
}

/** The other open proposals that change a file an entity of this one is in: Map subject -> [proposal]. A
 * proposal is {number, title, url, files: [path]}. */
export function overlaps(entities, proposals) {
  const out = new Map();
  for (const e of entities) {
    const found = proposals.filter((p) => p.files.some((f) => e.paths.includes(f)));
    if (found.length) out.set(e.subject, found);
  }
  return out;
}

const ABOUT = /<!-- termloom:about (\S+) -->/;

/** A comment about one entity of the proposal: the Review room shows it with that entity. */
export function aboutComment(iri, name, text) {
  return `**About ${name}**\n\n${text.trim()}\n\n<!-- termloom:about ${iri} -->`;
}

/** Comments ({body, ...}) by what they are about: {about: Map iri -> [comment], general: [comment]}, each
 * with `text`, the body without the heading and the marker. */
export function threads(comments) {
  const about = new Map(), general = [];
  for (const c of comments) {
    const m = (c.body || "").match(ABOUT);
    const text = (c.body || "").replace(ABOUT, "").replace(/^\*\*About [^*\n]+\*\*\s*/, "").trim();
    if (m) (about.get(m[1]) || about.set(m[1], []).get(m[1])).push({ ...c, text });
    else general.push({ ...c, text });
  }
  return { about, general };
}

/** The review's text on the pull request: what was accepted, and what was left out and why. `leftOut` is a
 * Set of change ids, `reasons` {id: text}. */
export function reviewBody(entities, leftOut, reasons = {}, { committed = false } = {}) {
  const all = entities.flatMap((e) => e.changes.filter((c) => !c.fixed).map((c) => ({ e, c })));
  const out = all.filter(({ c }) => leftOut.has(c.id));
  const n = (k) => `${k} ${k === 1 ? "change" : "changes"}`;
  const lines = [`Reviewed in termloom's Review room: ${n(all.length - out.length)} accepted${out.length ? `, ${n(out.length)} left out` : ""}.`];
  if (out.length) {
    lines.push("", committed ? "Left out (taken out of this proposal):" : "Please leave out:", "");
    for (const { e, c } of out) lines.push(`- **${e.name}**: ${c.text}${reasons[c.id] ? ` (${reasons[c.id].trim()})` : ""}`);
  }
  return lines.join("\n");
}

/** A text change by word, for marks inside the change: [{op: "same" | "del" | "ins", text}], spaces kept with
 * the word before them. Long texts (over 400 words) are one deletion and one insertion. */
export function wordDiff(a, b) {
  const words = (t) => String(t ?? "").match(/\S+\s*|\s+/g) || [];
  const x = words(a), y = words(b);
  if (x.length > 400 || y.length > 400) return [...(x.length ? [{ op: "del", text: x.join("") }] : []), ...(y.length ? [{ op: "ins", text: y.join("") }] : [])];
  const bare = (w) => w.trim();
  const n = x.length, m = y.length;
  const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0)); // longest common run, from the end
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = bare(x[i]) === bare(y[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  const push = (op, text) => { const last = out[out.length - 1]; if (last && last.op === op) last.text += text; else out.push({ op, text }); };
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (bare(x[i]) === bare(y[j])) { push("same", y[j]); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) push("del", x[i++]);
    else push("ins", y[j++]);
  }
  while (i < n) push("del", x[i++]);
  while (j < m) push("ins", y[j++]);
  return out;
}

const listWords = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** "In short", from the changes themselves (so it can't say what they don't): what the proposal adds, changes
 * (which fields of which) and removes. */
export function proposalSummary(entities) {
  const added = entities.filter((e) => e.kind === "added").map((e) => e.name);
  const removed = entities.filter((e) => e.kind === "removed").map((e) => e.name);
  const changed = entities.filter((e) => e.kind === "changed").map((e) => {
    const fields = [...new Set(e.changes.map((c) => (c.op === "move" ? "its file" : String(c.field || "").toLowerCase())).filter(Boolean))];
    return `${listWords(fields.slice(0, 3))}${fields.length > 3 ? ` and ${fields.length - 3} more` : ""} of ${e.name}`;
  });
  const parts = [];
  const some = (list, n = 4) => `${listWords(list.slice(0, n))}${list.length > n ? ` and ${list.length - n} more` : ""}`;
  if (added.length) parts.push(`adds ${some(added)}`);
  if (changed.length) parts.push(`changes the ${some(changed, 3)}`);
  if (removed.length) parts.push(`removes ${some(removed)}`);
  if (!parts.length) return "";
  const text = listWords(parts);
  return `It ${text}.`;
}

/** A short key of an entity's changes: a reviewer's "Viewed" holds until it changes. */
export function changesKey(entity) {
  const text = entity.changes.map((c) => c.id + "\u0000" + c.text).join("\u0001");
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
