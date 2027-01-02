// Move terms, classes, properties and individuals to another module, for `termloom refactor move` (engine.py runs it): the same plan as
// the editor's "Move to another module…" (bulk.js movePlan), on the project's module files.

import { branchOf, movePlan } from "./bulk.js";
import { Vocabulary } from "./model.js";
import { Ontology } from "./ontology.js";

/** The IRI `text` names: a full IRI, prefix:name, or the identifier or name of one term or else, when there is no such term, of one thing in
 * the ontology. "Pallet" is the term: its class goes along. */
function find(V, O, text) {
  const t = text.trim(), full = O.expand(t);
  if (full) return V.terms.has(full) || O.items.has(full) ? { iri: full } : { problem: `There is no term, class, property or individual ${full} in the project.` };
  const same = (x) => x.trim().toLowerCase() === t.toLowerCase();
  for (const [all, nameOf] of /** @type {[Map<string, any>, (v: string) => string][]} */ ([[V.terms, (v) => V.label(v)], [O.items, (v) => O.name(v)]])) {
    const byId = [...all.values()].filter((x) => x.id === t).map((x) => x.iri);
    const hits = byId.length ? byId : [...all.keys()].filter((v) => same(nameOf(v)));
    if (hits.length > 1) return { problem: `'${t}' is the name of more than one thing: ${hits.join(", ")}. Give its identifier.` };
    if (hits.length) return { iri: hits[0] };
  }
  return { problem: `There is no term, class, property or individual '${t}'.` };
}

/** { terms, items: [{iri, name}], changes, problems } for moving `names` (as typed) to module `to`. `narrower`: also the narrower terms,
 * each in its term's module; `classes`: also what the ontology has for the terms; `guide`: the guide's answers, {path: text}. */
export function moveFiles({ settings, files, names, to, narrower = false, classes = true, guide = {} }) {
  const V = new Vocabulary(settings, files);
  const O = new Ontology(V);
  const found = names.map((x) => find(V, O, x));
  const problems = found.flatMap((x) => (x.problem ? [x.problem] : []));
  if (problems.length) return { terms: [], items: [], changes: [], problems };
  const keys = found.flatMap(({ iri }) => (narrower && V.terms.has(iri) ? branchOf(V, iri) : [iri]));
  const plan = movePlan(V, O, keys, to, { classes, guide });
  return { ...plan, terms: plan.terms.map((iri) => ({ iri, name: V.label(iri) })), items: plan.items.map((iri) => ({ iri, name: O.name(iri) })) };
}
