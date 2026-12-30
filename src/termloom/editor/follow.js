// A class has the definition of its term, unless it says that it has its own. The text is in both files, so that every
// tool finds it with the class; when the term's changes, the class's changes with it. A class with a definition of its
// own says so with cmns-av:adaptedFrom and the term ("adapted from": the definition of one made for the other).
// Pure: no document, no fetch; Python runs it in V8 with the edits (edits.js).
import { NS, parse } from "./turtle.js";

const CONCEPT_LINK = NS.dcterms + "subject", DEFINITION = NS.skos + "definition";
export const ADAPTED = NS.cmnsav + "adaptedFrom";
const oneLine = (s) => s.replace(/\s+/g, " ").trim();
const iri = (v) => ({ t: "iri", v });

/** The definitions of `s` in `triples`, by language: Map(lang -> [literal]). */
function definitionsIn(triples, s) {
  const out = new Map();
  for (const [x, p, o] of triples) if (x.v === s && p.v === DEFINITION && o.t === "lit") (out.get(o.lang || "") || out.set(o.lang || "", []).get(o.lang || "")).push(o);
  return out;
}
const same = (a = [], b = []) => a.length === b.length && a.every((x) => b.some((y) => oneLine(x.v) === oneLine(y.v)));

/** Whether a class with `mine` ({lang: text}) says something else than its term with `theirs`, in a language that both have. */
export const differs = (mine, theirs) => Object.entries(mine).some(([l, t]) => t.trim() && theirs[l]?.trim() && oneLine(t) !== oneLine(theirs[l]));

/** The definitions of term `t` of `V`, as a form has them: {lang: text}, the first of each language. */
export function termDefinitions(V, t) {
  const term = V.terms.get(t);
  return term ? V.toForm(t, V.files.get(term.path).triples, term.module).definitions : {};
}

/**
 * `changes` ([{path, text}], not yet in V) with those of the classes, properties and individuals whose definition was that of a term in them,
 * and now is no longer: they get the term's new one, per language. One with a definition of its own, or that already had
 * another text, stays as it is. Those added have `follows`: the IRIs of the terms.
 */
export function followDefinitions(V, changes) {
  const linked = new Set(); // the terms that something is linked to: only their files are read again
  for (const f of V.files.values()) for (const [, p, o] of f.error ? [] : f.triples) if (p.v === CONCEPT_LINK) linked.add(o.v);
  const changed = changes.filter((c) => c.text && V.files.get(c.path)?.triples?.some(([s]) => linked.has(s.v)));
  if (!changed.length) return changes;
  const terms = new Map(); // term -> [old definitions, new ones], for those that differ
  for (const c of changed) {
    const before = V.files.get(c.path);
    if (before.error) continue;
    const now = parse(c.text).triples;
    for (const t of new Set(before.triples.filter(([, p]) => p.v === DEFINITION).concat(now.filter(([, p]) => p.v === DEFINITION)).map(([s]) => s.v))) {
      const [a, b] = [definitionsIn(before.triples, t), definitionsIn(now, t)];
      if (V.terms.has(t) && [...new Set([...a.keys(), ...b.keys()])].some((l) => !same(a.get(l), b.get(l)))) terms.set(t, [a, b]);
    }
  }
  if (!terms.size) return changes;
  const out = [...changes];
  for (const [path, file] of V.files) {
    if (file.error || !file.triples.some(([, p, o]) => p.v === CONCEPT_LINK && terms.has(o.v))) continue;
    const at = out.findIndex((c) => c.path === path);
    if (at >= 0 && !out[at].text) continue; // it goes
    const was = at >= 0 ? parse(out[at].text) : file;
    let triples = was.triples;
    const follows = [];
    for (const [s, p, o] of was.triples) {
      if (p.v !== CONCEPT_LINK || !terms.has(o.v) || was.triples.some(([x, q, y]) => x.v === s.v && q.v === ADAPTED && y.v === o.v)) continue;
      const [before, now] = terms.get(o.v), mine = definitionsIn(triples, s.v);
      for (const l of new Set([...before.keys(), ...now.keys()])) {
        if (same(before.get(l), now.get(l)) || !same(mine.get(l), before.get(l))) continue;
        triples = triples.filter(([x, q, y]) => !(x.v === s.v && q.v === DEFINITION && y.t === "lit" && (y.lang || "") === l))
          .concat((now.get(l) || []).map((d) => [s, iri(DEFINITION), d]));
        if (!follows.includes(o.v)) follows.push(o.v);
      }
    }
    if (!follows.length) continue;
    const change = { ...(at >= 0 ? out[at] : { path }), text: V.write(triples, was.prefixes), follows };
    if (at >= 0) out[at] = change; else out.push(change);
  }
  return out;
}

/** After saving `changes` of a term: that its class has the new definition too, or "". */
export const followedWords = (changes) => (changes.some((c) => c.follows) ? " Its class has the new definition too." : "");
