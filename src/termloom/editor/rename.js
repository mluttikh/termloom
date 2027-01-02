// Change the identifier of a term, class, property or individual, for `termloom rename` (engine.py runs it):
// the same plan as the editor's "Change identifier…" (bulk.js renamePlan), on the project's module files.

import { Vocabulary } from "./model.js";
import { Ontology } from "./ontology.js";
import { renamePlan } from "./bulk.js";

/** The IRI `text` names: a full IRI, prefix:name, or the identifier of one term or ontology entity. */
function resolve(V, O, text) {
  const t = (text || "").trim();
  const expanded = O.expand(t);
  if (expanded) return { iri: expanded };
  const found = [...[...V.terms.values()].filter((x) => x.id === t).map((x) => x.iri),
    ...[...O.items.values()].filter((x) => x.id === t).map((x) => x.iri)];
  if (found.length > 1) return { problem: `'${t}' is the identifier of more than one thing: ${found.join(", ")}. Give it with its prefix.` };
  return found.length ? { iri: found[0] } : { problem: `There is no term, class, property or individual '${t}'.` };
}

/** { from, to, path, changes, moved, kept, signpost, held, problems } for renaming `from` (as typed) to `to` (an identifier,
 * or a prefix:name or IRI in the same namespace). `data`: where data uses what; `signpost`: keep the old one in any case. */
export function renameFiles({ settings, files, from, to, today = "", data = [], signpost = false }) {
  const V = new Vocabulary(settings, files);
  const O = new Ontology(V);
  const source = resolve(V, O, from);
  const fail = (problem) => ({ from: source.iri || "", to: "", path: "", changes: [], moved: [], kept: [], signpost: false, held: "", problems: [problem] });
  if (source.problem) return fail(source.problem);
  if (!V.terms.has(source.iri) && !O.items.has(source.iri)) return fail(`There is no term, class, property or individual ${source.iri} in the project.`);
  const ns = source.iri.slice(0, source.iri.length - (V.terms.get(source.iri) || O.items.get(source.iri)).id.length);
  let id = (to || "").trim();
  const target = O.expand(id);
  if (target) {
    if (!target.startsWith(ns)) return fail(`The new identifier must be in the same namespace, ${ns}.`);
    id = target.slice(ns.length);
  }
  const plan = renamePlan(V, O, source.iri, id, { today, data, signpost });
  const label = (v) => (V.terms.has(v) ? V.label(v) : O.items.has(v) ? O.name(v) : v);
  return { from: source.iri, name: label(source.iri), ...plan, moved: plan.moved.map((v) => ({ iri: v, name: label(v) })) };
}
