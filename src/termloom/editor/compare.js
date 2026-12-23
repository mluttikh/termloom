// Diff mode: the project as it was, and what a change did to each entity, for Lens and the Map to show
// (added, changed, removed). The editor compares with the official version of the files you changed; a
// website built for a proposal (termloom build --preview-base) with the version it would change.
//
//   beforeModel(V, O, before)       the project with the changed files as they were: {V, O}
//   changesBetween(A, B, paths)     Map key -> "added" | "removed" | "changed", for the entities in `paths`
//
// Pure, without the DOM: the site build runs it in V8.
import { Vocabulary } from "./model.js";
import { Ontology } from "./ontology.js";
import { kindOf } from "./lens.js";

/** The project before: V's files, with `before` ({path: text, or null for a file that wasn't there})
 * instead. The external ontologies are O's. */
export function beforeModel(V, O, before) {
  /** @type {Record<string, string>} */
  const files = {};
  for (const [path, f] of V.files) files[path] = f.text;
  for (const [path, text] of Object.entries(before)) {
    if (text === null || text === undefined) delete files[path];
    else files[path] = text;
  }
  const V0 = new Vocabulary(V.s, files);
  const O0 = new Ontology(V0);
  if (O0.g) O0.g.forget();
  O0.external = O.external;
  return { V: V0, O: O0 };
}

/**
 * What changed, entity by entity, between A ({V, O} before) and B (after): only the entities that the
 * changed files (`paths`) say something about. An entity is changed when what those files say about it
 * changed (its names, definition, broader ones, rules, …), added when only B knows it, removed when only
 * A does.
 */
export function changesBetween(A, B, paths) {
  const out = new Map();
  const subjects = new Set();
  for (const X of [A, B]) for (const p of paths) for (const [s] of X.V.files.get(p)?.triples || []) if (s.t === "iri") subjects.add(s.v);
  const said = (X, s) => {
    const all = [];
    for (const p of paths) {
      const f = X.V.files.get(p);
      if (f) all.push(...statements(f.triples, s));
    }
    return all.sort().join("\n");
  };
  for (const s of subjects) {
    const was = kindOf(A.V, A.O, s), is = kindOf(B.V, B.O, s);
    if (!was && !is) continue;
    if (was === "external" || is === "external") continue;
    if (!was) out.set(s, "added");
    else if (!is) out.set(s, "removed");
    else if (said(A, s) !== said(B, s)) out.set(s, "changed");
  }
  return out;
}

/** What `triples` say about the IRI `s`, as sorted lines; a blank node (a rule, a list) by what it says. */
function statements(triples, s) {
  const by = new Map();
  for (const t of triples) {
    const k = `${t[0].t}:${t[0].v}`;
    (by.get(k) || by.set(k, []).get(k)).push(t);
  }
  const term = (o, seen) => {
    if (o.t === "iri") return `<${o.v}>`;
    if (o.t === "lit") return `"${o.v}"${o.lang ? `@${o.lang}` : ""}${o.dt ? `^^${o.dt}` : ""}`;
    if (seen.has(o.v)) return "[…]";
    const inner = (by.get(`bnode:${o.v}`) || []).map(([, p, x]) => `${p.v} ${term(x, new Set([...seen, o.v]))}`).sort();
    return `[${inner.join("; ")}]`;
  };
  return (by.get(`iri:${s}`) || []).map(([, p, o]) => `${p.v} ${term(o, new Set())}`);
}
