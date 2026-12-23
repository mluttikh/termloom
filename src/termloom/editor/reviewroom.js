// The Review room: what a proposal (a pull request) changes, statement by statement, so that a reviewer can
// accept or leave out each change; the files without the changes left out; which other open proposals
// touch the same entities; and comments per entity.
//
//   proposalChanges(before, after, {files, settings, names})   [{id, subject, name, entity, kind, paths, changes: [...]}]
//   unreadable(before, after)                           the files whose changes can't be shown
//   leaveOut(before, after, changes, {prefixes, languages})   {path: Turtle or null}: the files without `changes`
//   overlaps(entities, proposals)                       Map id -> [proposal] that changes the same file
//   aboutComment(id, name, text) / threads(comments)   comments about one entity, and grouping them
//   reviewBody(entities, leftOut, reasons)              the review's text on the pull request
//   wordDiff(a, b)                                      [{op: "same" | "del" | "ins", text}]: a text change, by word
//   proposalSummary(entities)                           "In short": what it adds, changes and removes, in words
//   changesKey(entity)                                  a short key that changes when the entity's changes do
//
// Pure, without the DOM.
import { describeChanges, exactly, shortKey, unnamedRules } from "./changes.js";
import { Graph } from "./store.js";
import { parse, serialize, prefixesFor } from "./turtle.js";

/** A file's triples, or null when there is no file. */
const read = (text) => (text === null || text === undefined ? null : parse(text));

/** The files of a proposal that can't be read (`termloom validate` says why): what they say can't be shown. */
export function unreadable(before, after) {
  return Object.keys({ ...before, ...after }).filter((path) => [before[path], after[path]].some((text) => {
    try { read(text); return false; } catch { return true; }
  })).sort();
}

/**
 * What a proposal changes, thing by thing, in the words and with the reasons of the pull request's summary (changes.js):
 * `before` and `after` are {path: Turtle, or null for a file that isn't there}, for the files it changes; `files` Map
 * path -> {triples}, the rest of the project, so that what other files say counts too. Each is {id, subject ("" for a
 * rule about no single thing), about (what it is about: [IRI]), name, entity, kind, paths, changes}; see itemsOf in changes.js for the changes. A file
 * outside the modules, such as SHACL rules, is major as a whole, as for the approvals (routing.py). Files that can't
 * be read are left out: see unreadable.
 */
export function proposalChanges(before, after, { files = new Map(), settings, names = {} }) {
  const bad = new Set(unreadable(before, after)), paths = Object.keys({ ...before, ...after }).filter((path) => !bad.has(path));
  const now = new Map(files);
  for (const path of [...paths, ...bad]) now.delete(path);
  for (const path of paths) if (after[path] ?? null) now.set(path, read(after[path]));
  const ours = (path) => settings.modules.some((m) => path.startsWith(`${m.path}/`));
  const changesOf = (mine, options) => (mine.length ? describeChanges(now, Object.fromEntries(mine.map((path) => [path, before[path] ?? null])),
    { settings: options, names, items: true }) : []);
  const other = changesOf(paths.filter((path) => !ours(path)), { ...settings, shapes: { dirs: [] } });
  for (const e of other) {
    for (const c of e.changes) {
      const path = [...c.added, ...c.removed][0]?.path || e.paths[0];
      const shapes = (settings.shapes?.dirs || []).some((d) => path.startsWith(`${d}/`));
      Object.assign(c, { level: "major", reasons: [{ level: "major", module: "",
        text: shapes ? `changes the SHACL rules (${path})` : `changes ${path}, which isn't part of the vocabulary` }] });
    }
  }
  return [...changesOf(paths.filter(ours), settings), ...other].map((e) => ({ id: e.id, subject: e.subject, about: e.about || [e.subject], name: e.label, entity: e.entity, kind: e.kind, paths: e.paths, changes: e.changes }));
}

/**
 * The files of the proposal without `changes` (from proposalChanges): what they add taken out of every file that says it,
 * what they remove put back (into the file it was in when the entity is still there, else the one the entity is in now).
 * Statements are found by what they say: a rule has no name to find it by. Returns {path: Turtle, or null to delete the
 * file} for the files that change, written as termloom fmt writes them.
 */
export function leaveOut(before, after, changes, { prefixes = {}, languages = [] } = {}) {
  const bad = new Set(unreadable(before, after)), files = new Map();
  for (const path of Object.keys({ ...before, ...after })) {
    if (bad.has(path)) continue;
    const now = read(after[path]), was = read(before[path]); // a file it deletes starts empty, with its old prefixes
    files.set(path, { prefixes: (now || was || {}).prefixes || {}, triples: now ? now.triples : [], changed: false });
  }
  const about = (f, s) => f.triples.some((t) => t[0].t === "iri" && t[0].v === s);
  for (const x of changes.flatMap((c) => c.added)) {
    for (const [path, f] of files) {
      if (x.s ? !about(f, x.s) : path !== x.path) continue;
      const g = new Graph(f.triples), drop = new Set();
      const gone = x.s ? f.triples.filter((t) => t[0].t === "iri" && t[0].v === x.s && t[1].v === x.p && exactly(g, t[2]) === x.key)
        : unnamedRules(g, f.triples).filter((r) => exactly(g, r) === x.key).flatMap((r) => g.about(r));
      for (const todo = [...gone]; todo.length;) {
        const t = todo.pop();
        if (drop.has(t)) continue;
        drop.add(t);
        if (t[2].t === "bnode") todo.push(...g.about(t[2]));
      }
      if (!drop.size) continue;
      f.triples = f.triples.filter((t) => !drop.has(t));
      f.changed = true;
    }
  }
  const now = new Map(Object.entries(after).filter(([path, text]) => files.has(path) && text).map(([path, text]) => [path, { triples: read(text).triples }]));
  for (const x of changes.flatMap((c) => c.removed)) {
    const path = !x.s || (now.has(x.path) && about(now.get(x.path), x.s)) ? x.path : [...now].find(([, f]) => about(f, x.s))?.[0] || x.path;
    const f = files.get(path);
    f.triples = [...f.triples, ...x.triples];
    f.changed = true;
  }
  const out = {};
  for (const [path, f] of files) {
    if (f.changed) out[path] = f.triples.length ? serialize(f.triples, prefixesFor(prefixes, f.prefixes), languages) : null;
  }
  return out;
}

/** The other open proposals that change a file an entity of this one is in: Map the entity's id -> [proposal]. A
 * proposal is {number, title, url, files: [path]}. */
export function overlaps(entities, proposals) {
  const out = new Map();
  for (const e of entities) {
    const found = proposals.filter((p) => p.files.some((f) => e.paths.includes(f)));
    if (found.length) out.set(e.id, found);
  }
  return out;
}

const ABOUT = /<!-- termloom:about (\S+) -->/;

/** A comment about one entity of the proposal: the Review room shows it with that entity. */
export function aboutComment(id, name, text) {
  return `**About ${name}**\n\n${text.trim()}\n\n<!-- termloom:about ${id} -->`;
}

/** Comments ({body, ...}) by what they are about: {about: Map id -> [comment], general: [comment]}, each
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
    for (const { e, c } of out) lines.push(`- **${e.name}**: ${c.text.replace(/^(Adds|Removes) this /, (_, v) => `${v.toLowerCase()} this `)}${reasons[c.id] ? ` (${reasons[c.id].trim()})` : ""}`);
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
  const twice = (e) => entities.some((x) => x !== e && x.name === e.name && x.entity !== e.entity); // a term and its class
  const called = (e) => (e.entity === "rule" ? (e.name.startsWith("a rule") ? e.name : `the rule that ${e.name}`) : twice(e) ? `${e.name} (${e.entity})` : e.name);
  const added = entities.filter((e) => e.kind === "added").map(called);
  const removed = entities.filter((e) => e.kind === "removed").map(called);
  const changed = entities.filter((e) => e.kind === "changed").map((e) => {
    const fields = [...new Set(e.changes.map((c) => c.name).filter(Boolean))];
    return `${listWords(fields.slice(0, 3))}${fields.length > 3 ? ` and ${fields.length - 3} more` : ""} of ${called(e)}`;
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
  return shortKey(entity.changes.map((c) => [c.id, c.text, ...(c.details || [])].join("\u0000")).join("\u0001"));
}
