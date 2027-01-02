// Whether an identifier may go without leaving anything behind. The first release makes it permanent: from then on others
// may use it. Before that only we do, so it can change or go like any other word (docs/contributing/decisions.md).
//
//   heldBy(V, data, iri)   why it has to stay: "release", "data" (a data source uses it), "unknown" (there were releases,
//                          or a life before termloom, and nobody can say what was in them), or "" when it may go
//   neverReleased(V)       whether there is no release yet
//
// settings.released is the list of identifiers that were in a release (files/released.py), or null when that can't be said.
// Pure.

import { usesOf } from "./datause.js";

const sets = new WeakMap(); // the list -> a Set of it

export function heldBy(V, data, iri) {
  const list = V.s.released;
  if (!Array.isArray(list)) return "unknown";
  if (!sets.has(list)) sets.set(list, new Set(list));
  if (sets.get(list).has(iri)) return "release";
  return usesOf(data, iri).length ? "data" : "";
}

export const neverReleased = (V) => Array.isArray(V.s.released) && !V.s.released.length;
