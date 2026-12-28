// "Where does it belong?" beside Subclass of, in a project with a foundation: a few questions that lead to a class
// (foundations/questions.yaml), and what follows from that class. No DOM here: the panel is placeview.js.

import { headPhrase } from "./define.js";
import { iri, NS } from "./turtle.js";

/**
 * Where the answers so far lead (`given`: the number of each answer, or "unsure"):
 *   { trail: [{ask, say}], question: {ask, help, answers} }        the next question
 *   { trail, found: IRI or "", unsure: true when the last answer was "Not sure", leave, denied }   the end
 * `leave`: why it is better without a class. `denied`: the classes that the answers not given lead to.
 * @returns {{trail: {ask: string, say: string}[], question?: any, found?: string, unsure?: boolean, leave?: string, denied?: string[]}}
 */
export function walk({ first, questions }, given) {
  const trail = [], denied = new Set();
  const ends = (a) => (a.is ? [a.is] : a.then ? questions[a.then].answers.flatMap(ends) : []);
  const end = (found, more = {}) => ({ trail, found, unsure: false, denied: [...denied].filter((k) => k !== found), ...more });
  let id = first;
  for (const n of given) {
    const q = questions[id];
    if (n === "unsure") { trail.push({ ask: q.ask, say: "Not sure" }); return end(q.unsure || "", { unsure: true }); }
    const a = q.answers[n];
    trail.push({ ask: q.ask, say: a.say });
    for (const other of q.answers) if (other !== a) for (const k of ends(other)) denied.add(k);
    if (a.leave) return end("", { leave: a.leave });
    if (a.is) return end(a.is);
    id = a.then;
  }
  return { trail, question: questions[id] };
}

const wordsIn = (text) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
const unique = (list) => [...new Set(list)];

/** Whether the name (its last word) or the definition (what it begins with) says that the class is a list of kinds: that word, or "". */
export function kindWord({ kinds }, name, definition, lang) {
  if (!kinds || (lang || "").split("-")[0] !== "en") return "";
  const last = (words) => (kinds.words.includes(words[words.length - 1]) ? words[words.length - 1] : "");
  const words = wordsIn(name);
  return (words.length > 1 && last(words)) || last(headPhrase(definition, lang));
}

/** Classes that this one may be a kind of, by its name and by what its definition begins with. `not`: the class itself; the classes
 * below it can't be above it either. A name says less the longer it is: a station can't be a kind of fire station, only the other way
 * round. When the foundation has several of those, the class that they are all a kind of is a good guess. */
export function alike(O, name, not = "", definition = "", lang = "en") {
  const words = wordsIn(name);
  if (!words.length) return [];
  const fits = (k) => k !== not && !O.ancestors(k).has(not) && (O.items.has(k) || O.inFoundation(k));
  const longer = [];
  /** The classes that `query` leads to, of which the name has no words that `mine` doesn't have. */
  const lead = (query, mine, roles = true) => O.find(query, { kinds: ["class"], limit: 30 }).filter((x) => x.tier <= 4 && fits(x.key)).map((x) => x.key).filter((k) => {
    const e = O.external?.get(k), names = (e ? [e.label, ...e.others] : [O.name(k)]).map(wordsIn);
    const short = (ws) => (roles && ws.length > 1 && ws[ws.length - 1] === "role" ? ws.slice(0, -1) : ws); // "Operator Role" is what others call "operator"
    if (e?.everyday.includes(query) || names.some((ws) => ws.length && short(ws).every((w) => mine.includes(w)))) return true;
    if (e && names.some((ws) => ws.length > 1 && ws[ws.length - 1] === words[words.length - 1])) longer.push(k);
    return false;
  });
  let found = lead(words.join(" "), words);
  if (!found.length && words.length > 1) found = lead(words[words.length - 1], words);
  const head = headPhrase(definition, lang);
  for (let i = 0, some = false; i < head.length && !some; i++) { // "written instruction", and else "instruction"
    const more = lead(head.slice(i).join(" "), head.slice(i), false); // "a part of ..." is no Part Role
    some = more.length > 0;
    found = [...found, ...more];
  }
  const kinds = unique(longer);
  if (kinds.length > 1) {
    const shared = O.wayUp(kinds[0]).find((up) => kinds.every((k) => O.wayUp(k).includes(up)));
    if (shared && O.starts.some(([, list]) => list.includes(shared))) found = [...found, shared]; // no "entity", which says nothing
  }
  return unique(found).slice(0, 4);
}

/** The starting points that nothing can be together with `v`: a class above one of them never overlaps with one above the other. The
 * most general ones only: with "process" there is no need to say "Planned Act". */
export function neverAlso(O, v) {
  const line = (k) => [k, ...O.wayUp(k)], mine = line(v), g = O.outside;
  const apart = (a, b) => g.has(iri(a), NS.owl + "disjointWith", iri(b)) || g.has(iri(b), NS.owl + "disjointWith", iri(a));
  const found = O.starts.flatMap(([, list]) => list).filter((k) => line(k).some((a) => mine.some((b) => apart(a, b))));
  return found.filter((k) => !O.wayUp(k).some((up) => found.includes(up)));
}

const under = (O, k, v) => k === v || O.wayUp(k).includes(v);

/** The starting points below `v`: more precise places. Not what the answers denied. */
export const below = (O, v, denied = []) => O.starts.flatMap(([, list]) => list)
  .filter((k) => k !== v && under(O, k, v) && !denied.some((d) => under(O, k, d) && !under(O, v, d)));

/** The classes of the foundation right below `v`, by name: one step down. Not what the answers denied. */
export const kindsOf = (O, v, denied = []) => [...O.external.values()]
  .filter((e) => e.kind === "class" && e.parents.includes(v) && O.inFoundation(e.iri) && !denied.some((d) => under(O, e.iri, d) && !under(O, v, d)))
  .map((e) => e.iri).sort((a, b) => O.name(a).localeCompare(O.name(b)));
