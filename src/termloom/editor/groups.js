// Groups of terms: skos:Collection and skos:OrderedCollection (SKOS Reference, section 9). A group names terms
// from any level and any module, beside the hierarchy: it is never a term (S37) and never in the hierarchy. An
// ordered group keeps its order in one RDF list (skos:memberList, S33–S35), and every item of that list is a
// member too (S36). A group may hold groups (S32).
//
// Pure: the checks (checks.js), the pages (page.js) and the editor read groups through these functions, from a
// store (store.js) or anything with its lookups.

import { NS, bnode, lit } from "./turtle.js";
import { Graph } from "./store.js";

export const GROUP = NS.skos + "Collection";
export const ORDERED_GROUP = NS.skos + "OrderedCollection";
export const MEMBER = NS.skos + "member";
export const MEMBER_LIST = NS.skos + "memberList";
const RDF_TYPE = NS.rdf + "type";
const RDF_FIRST = NS.rdf + "first";
const RDF_REST = NS.rdf + "rest";
const RDF_NIL = NS.rdf + "nil";
const NAME = NS.skos + "prefLabel";
const DEFINITION = NS.skos + "definition";
const NONE = Object.freeze([]);
const node = (v) => ({ t: "iri", v });
const named = (o) => o && o.t === "iri";
const keyOf = (x) => `${x.t}:${x.v}`;
const uniq = (xs) => [...new Set(xs)];

/** Whether `x` is a group: typed as one, or (as SKOS's domains say) with members. */
export function isGroup(g, x) {
  return g.has(x, RDF_TYPE, node(GROUP)) || g.has(x, RDF_TYPE, node(ORDERED_GROUP))
    || g.objects(x, MEMBER).length > 0 || g.objects(x, MEMBER_LIST).length > 0;
}

/**
 * One group (`x`, an IRI or a blank node), as the files say it:
 *   ordered    an ordered group (typed so, or with a list)
 *   members    every member's IRI: an ordered group's in the list's order, then any others; else as stated
 *   listed     the list's members in order, each once (null without a list); repeated: those in it twice
 *   extra      an ordered group's skos:member values that aren't in its list
 *   lists      how many lists it has (S35: one)
 *   unnamed    how many of its members have no address (blank nodes: groups written inside it)
 */
export function describeGroup(g, x) {
  const lists = g.objects(x, MEMBER_LIST);
  const items = lists.length ? g.list(lists[0]) : null;
  const listed = items ? items.filter(named).map((o) => o.v) : [];
  const stated = uniq(g.objects(x, MEMBER).filter(named).map((o) => o.v));
  const ordered = g.has(x, RDF_TYPE, node(ORDERED_GROUP)) || lists.length > 0;
  const once = uniq(listed);
  const repeated = uniq(listed.filter((v, i) => listed.indexOf(v) !== i));
  const inList = new Set(once);
  const unnamed = new Set([...(items || NONE), ...g.objects(x, MEMBER)].filter((o) => !named(o) && o.t !== "lit").map(keyOf)).size;
  return {
    key: named(x) ? x.v : keyOf(x), ordered, lists: lists.length,
    members: uniq([...once, ...stated]),
    listed: items ? once : null, repeated,
    extra: ordered ? stated.filter((v) => !inList.has(v)) : [],
    unnamed,
  };
}

/**
 * Every group of a store, kept with it until it changes: { groups: Map IRI -> describeGroup, memberOf: Map member
 * IRI -> the IRIs of the named groups it is in, unnamed: [blank nodes] (groups without an address) }.
 */
export function groupIndex(g) {
  return g.memo("groups", () => {
    const groups = new Map(), memberOf = new Map(), unnamed = [];
    const seen = new Set();
    const candidates = [...g.subjects(RDF_TYPE, node(GROUP)), ...g.subjects(RDF_TYPE, node(ORDERED_GROUP)),
      ...g.withPredicate(MEMBER).map((t) => t[0]), ...g.withPredicate(MEMBER_LIST).map((t) => t[0])];
    for (const x of candidates) {
      const k = keyOf(x);
      if (seen.has(k)) continue;
      seen.add(k);
      if (!named(x)) { unnamed.push(x); continue; }
      const d = describeGroup(g, x);
      groups.set(x.v, d);
      for (const m of d.members) (memberOf.get(m) || memberOf.set(m, []).get(m)).push(x.v);
    }
    return { groups, memberOf, unnamed };
  });
}

/** The IRIs of the named groups that have `v` as a member (not sorted). */
export function groupsOf(g, v) {
  return groupIndex(g).memberOf.get(v) || NONE;
}

/** A group's members in the order a page shows them: an ordered group's list first, in its order, then any other
 * members by `order` (a function that sorts keys); an unordered group's all by `order`. */
export function membersInOrder(d, order) {
  if (!d) return [];
  if (d.ordered && d.listed) return [...d.listed, ...order(d.members.filter((m) => !d.listed.includes(m)))];
  return order(d.members);
}

/** The groups that hold themselves, through groups in groups: [[IRI, ...]] each loop once, from its first IRI. */
export function groupLoops(index) {
  const out = [], done = new Set();
  const state = new Map(); // IRI -> 1 while on the path, 2 when finished
  const walk = (v, path) => {
    state.set(v, 1);
    path.push(v);
    for (const m of index.groups.get(v)?.members || NONE) {
      if (!index.groups.has(m)) continue;
      if (state.get(m) === 1) {
        const loop = path.slice(path.indexOf(m));
        const k = [...loop].sort().join(" ");
        if (!done.has(k)) { done.add(k); out.push(loop); }
      } else if (!state.has(m)) walk(m, path);
    }
    path.pop();
    state.set(v, 2);
  };
  for (const v of [...index.groups.keys()].sort()) if (!state.has(v)) walk(v, []);
  return out;
}

// -- changing a group in its file (the editor's group form, a term's Groups field, bulk actions) -----------------

/** The blank nodes of the RDF list from `head` in `triples` (each once; a broken list ends where it breaks). */
function listNodes(triples, head) {
  const rest = new Map(triples.filter(([s, p]) => s.t === "bnode" && p.v === RDF_REST).map(([s, , o]) => [s.v, o]));
  const out = [];
  for (let h = head; h && h.t === "bnode" && !out.includes(h.v); h = rest.get(h.v)) out.push(h.v);
  return out;
}

/**
 * `triples` (a file's) with group `s` written as `form` says: { ordered, members: [IRI] in order, labels and
 * definitions: { lang: text } }. Its type, members and order are written anew: an ordered group as one list
 * (skos:memberList; S36 makes its items members), another with skos:member. A name or definition changes only
 * where it differs from `before` (the form as it was opened), so a second definition in a language and what
 * the form doesn't show (notes, status, a group written inside it) stay as they are.
 */
export function applyGroup(triples, s, form, before = null) {
  const mine = (x) => x.t === "iri" && x.v === s;
  const heads = triples.filter(([a, p]) => mine(a) && p.v === MEMBER_LIST).map((t) => t[2]);
  const drop = new Set(heads.flatMap((head) => listNodes(triples, head)));
  const out = triples.filter(([a, p, o]) => !(a.t === "bnode" && drop.has(a.v)) && !(mine(a) && (p.v === MEMBER_LIST
    || (p.v === MEMBER && o.t === "iri") || (p.v === RDF_TYPE && (o.v === GROUP || o.v === ORDERED_GROUP)))));
  const subject = node(s);
  out.push([subject, node(RDF_TYPE), node(form.ordered ? ORDERED_GROUP : GROUP)]);
  for (const [field, p] of [["labels", NAME], ["definitions", DEFINITION]]) {
    if (!form[field]) continue;
    const was = (before && before[field]) || {}, now = form[field];
    for (const lang of new Set([...Object.keys(was), ...Object.keys(now)])) {
      const a = (was[lang] || "").trim(), b = (now[lang] || "").replace(/\s+/g, " ").trim();
      if (a === b) continue;
      const k = out.findIndex(([x, q, o]) => mine(x) && q.v === p && o.t === "lit" && o.v === a && (o.lang || "") === lang);
      if (a && k >= 0) out.splice(k, 1);
      if (b && !out.some(([x, q, o]) => mine(x) && q.v === p && o.t === "lit" && o.v === b && (o.lang || "") === lang)) out.push([subject, node(p), lit(b, lang)]);
    }
  }
  const members = uniq(form.members || NONE);
  if (form.ordered && members.length) {
    let head = bnode();
    out.push([subject, node(MEMBER_LIST), head]);
    members.forEach((m, n) => {
      const next = n === members.length - 1 ? node(RDF_NIL) : bnode();
      out.push([head, node(RDF_FIRST), node(m)], [head, node(RDF_REST), next]);
      head = next;
    });
  } else if (!form.ordered) for (const m of members) out.push([subject, node(MEMBER), node(m)]);
  return out;
}

/** Group `s` in `triples` with its members changed by `change` (a function from the IRIs in order to new ones),
 * or null when they stay the same. An ordered group keeps its order: a new member goes last. */
export function changeMembers(triples, s, change) {
  const d = describeGroup(new Graph(triples), node(s));
  const members = uniq(change([...d.members]));
  if (members.length === d.members.length && members.every((m, i) => m === d.members[i])) return null;
  return applyGroup(triples, s, { ordered: d.ordered, members });
}

/** Group `s` with `member` in it (`on`) or not, or null when it already is as asked. */
export const setMember = (triples, s, member, on) =>
  changeMembers(triples, s, (ms) => (on ? (ms.includes(member) ? ms : [...ms, member]) : ms.filter((m) => m !== member)));

/** Group `s` with `old` replaced by `by` (in its place, for an ordered group), or null when `old` isn't in it. */
export const replaceMember = (triples, s, old, by) =>
  changeMembers(triples, s, (ms) => (ms.includes(old) ? ms.flatMap((m) => (m === old ? by : [m])) : ms));
