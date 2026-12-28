// "Where does it belong?" beside Subclass of, in a project with a foundation: a few questions that lead to a class
// (foundations/questions.yaml), and what follows from that class. No DOM here: the panel is placeview.js.

import { iri, NS } from "./turtle.js";

/**
 * Where the answers so far lead (`given`: the number of each answer, or "unsure"):
 *   { trail: [{ask, say}], question: {ask, help, answers} }        the next question
 *   { trail, found: IRI or "", unsure: true when the last answer was "Not sure" }   the end
 */
export function walk({ first, questions }, given) {
  const trail = [];
  let id = first;
  for (const n of given) {
    const q = questions[id];
    if (n === "unsure") return { trail: [...trail, { ask: q.ask, say: "Not sure" }], found: q.unsure || "", unsure: true };
    const a = q.answers[n];
    trail.push({ ask: q.ask, say: a.say });
    if (a.is) return { trail, found: a.is, unsure: false };
    id = a.then;
  }
  return { trail, question: questions[id] };
}

/** Classes with a name like this one: the whole name, or else its last word ("Euro pallet" is probably a kind of pallet).
 * `not`: the class itself. The classes below it can't be above it either. */
export function alike(O, name, not = "") {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const fits = (query) => O.find(query, { kinds: ["class"], limit: 12 })
    .filter((x) => x.tier <= 4 && x.key !== not && !O.ancestors(x.key).has(not) && (O.items.has(x.key) || O.inFoundation(x.key))).slice(0, 4).map((x) => x.key);
  if (!words.length) return [];
  const whole = fits(words.join(" "));
  return whole.length || words.length === 1 ? whole : fits(words[words.length - 1]);
}

/** The starting points that nothing can be together with `v`: a class above one of them never overlaps with one above the other. The
 * most general ones only: with "process" there is no need to say "Planned Act". */
export function neverAlso(O, v) {
  const line = (k) => [k, ...O.wayUp(k)], mine = line(v), g = O.outside;
  const apart = (a, b) => g.has(iri(a), NS.owl + "disjointWith", iri(b)) || g.has(iri(b), NS.owl + "disjointWith", iri(a));
  const found = O.starts.flatMap(([, list]) => list).filter((k) => line(k).some((a) => mine.some((b) => apart(a, b))));
  return found.filter((k) => !O.wayUp(k).some((up) => found.includes(up)));
}

/** The starting points below `v`: more precise places. */
export const below = (O, v) => O.starts.flatMap(([, list]) => list).filter((k) => O.wayUp(k).includes(v));
