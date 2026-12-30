// A class has the name and the definition of its term, unless it says that it has a definition of its own, or has another
// name. The text is in both files, so that every tool finds it with the class; when the term's changes, the class's changes with it. A class with a definition of its
// own says so with cmns-av:adaptedFrom and the term ("adapted from": the definition of one made for the other).
// Pure: no document, no fetch; Python runs it in V8 with the edits (edits.js).
import { NS, parse } from "./turtle.js";

const CONCEPT_LINK = NS.dcterms + "subject", DEFINITION = NS.skos + "definition", NAME = NS.skos + "prefLabel", LABEL = NS.rdfs + "label";
export const ADAPTED = NS.cmnsav + "adaptedFrom";
const oneLine = (s) => s.replace(/\s+/g, " ").trim();
const iri = (v) => ({ t: "iri", v });

/** The texts that `s` has in `triples` for the property `pred`, by language: Map(lang -> [literal]). */
function textsIn(triples, s, pred) {
  const out = new Map();
  for (const [x, p, o] of triples) if (x.v === s && p.v === pred && o.t === "lit") (out.get(o.lang || "") || out.set(o.lang || "", []).get(o.lang || "")).push(o);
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

/** {lang: text} of a class, `mine`, after its term's changed from `before` to `now`: where it was the same it gets the new one. */
export function followed(mine, before, now) {
  const out = { ...mine }, text = (x, l) => oneLine(x[l] || "");
  for (const l of new Set([...Object.keys(before), ...Object.keys(now)])) if (text(before, l) !== text(now, l) && text(mine, l) === text(before, l)) out[l] = now[l] || "";
  return out;
}

/** What follows: a definition (unless the class says that it has its own), and a name, in the property the class has it in. */
const FOLLOWS = [{ what: "definition", at: () => DEFINITION }, { what: "name", at: (triples, s) => (triples.some(([x, p]) => x.v === s && p.v === LABEL) ? LABEL : NAME) }];
const inTerm = { definition: DEFINITION, name: NAME };

/**
 * `changes` ([{path, text}], not yet in V) with those of the classes, properties and individuals whose name or definition was that of a
 * term in them, and now is no longer: they get the term's new one, per language. One with a definition of its own, or that already
 * had another text, stays as it is. An identifier never changes. Those added have `follows`: ["definition", "name"], what changed.
 */
export function followTerms(V, changes) {
  const linked = new Set(); // the terms that something is linked to: only their files are read again
  for (const f of V.files.values()) for (const [, p, o] of f.error ? [] : f.triples) if (p.v === CONCEPT_LINK) linked.add(o.v);
  const changed = changes.filter((c) => c.text && V.files.get(c.path)?.triples?.some(([s]) => linked.has(s.v)));
  if (!changed.length) return changes;
  const terms = new Map(); // term -> {definition: [old, new], name: [old, new]}, for what differs
  for (const c of changed) {
    const before = V.files.get(c.path);
    if (before.error) continue;
    const now = parse(c.text).triples;
    for (const t of new Set([...before.triples, ...now].map(([s]) => s.v))) {
      if (!linked.has(t) || !V.terms.has(t)) continue;
      const found = {};
      for (const [what, p] of Object.entries(inTerm)) {
        const [a, b] = [textsIn(before.triples, t, p), textsIn(now, t, p)];
        if ([...new Set([...a.keys(), ...b.keys()])].some((l) => !same(a.get(l), b.get(l)))) found[what] = [a, b];
      }
      if (Object.keys(found).length) terms.set(t, found);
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
      if (p.v !== CONCEPT_LINK || !terms.has(o.v)) continue;
      const own = was.triples.some(([x, q, y]) => x.v === s.v && q.v === ADAPTED && y.v === o.v);
      for (const { what, at: property } of FOLLOWS) {
        const [before, now] = terms.get(o.v)[what] || [];
        if (!before || (own && what === "definition")) continue;
        const pred = property(was.triples, s.v), mine = textsIn(triples, s.v, pred);
        for (const l of new Set([...before.keys(), ...now.keys()])) {
          if (same(before.get(l), now.get(l)) || !same(mine.get(l), before.get(l))) continue;
          triples = triples.filter(([x, q, y]) => !(x.v === s.v && q.v === pred && y.t === "lit" && (y.lang || "") === l))
            .concat((now.get(l) || []).map((d) => [s, iri(pred), d]));
          if (!follows.includes(what)) follows.push(what);
        }
      }
    }
    if (!follows.length) continue;
    const change = { ...(at >= 0 ? out[at] : { path }), text: V.write(triples, was.prefixes), follows };
    if (at >= 0) out[at] = change; else out.push(change);
  }
  return out;
}

/** After saving `changes` of a term: that its class has the new name or definition too, or "". */
export function followedWords(changes) {
  const what = ["name", "definition"].filter((x) => changes.some((c) => c.follows?.includes(x)));
  return what.length ? ` The ontology has the new ${what.join(" and ")} too.` : "";
}
