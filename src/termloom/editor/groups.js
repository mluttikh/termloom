// Groups of terms: skos:Collection and skos:OrderedCollection (SKOS Reference, section 9). A group names terms
// from any level and any module, beside the hierarchy: it is never a term (S37) and never in the hierarchy. An
// ordered group keeps its order in one RDF list (skos:memberList, S33–S35), and every item of that list is a
// member too (S36). A group may hold groups (S32).
//
// Pure: the checks (checks.js), the pages (page.js) and the editor read groups through these functions, from a
// store (store.js) or anything with its lookups.

import { NS } from "./turtle.js";

export const GROUP = NS.skos + "Collection";
export const ORDERED_GROUP = NS.skos + "OrderedCollection";
export const MEMBER = NS.skos + "member";
export const MEMBER_LIST = NS.skos + "memberList";
const RDF_TYPE = NS.rdf + "type";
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
