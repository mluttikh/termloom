// The term picker: what other web pages use to let people choose a term of the vocabulary (a form field
// in a data-entry tool, say). Its data is the website's api/picker/<module>.json; this finds terms in it
// as the editor's Finder does (find.js: names, other names, a typo, the definition). Deprecated and
// withdrawn terms aren't offered: one with a replacement leads to the replacement. No DOM here: the
// widget is pickerview.js, bundled as the website's assets/picker.js.

import { rank, reason } from "./find.js";

/**
 * The terms of one or more module files ({module, title, languages, default, terms: [{iri, id, name: {lang:
 * text}, other: {lang: [text]}, searchOnly: {lang: [text]}, definition: {lang: text}, up: [iri], status,
 * replacedBy, page}]}), as one
 * index: { terms: Map iri -> term (with .module), byId: Map id -> iri, languages, main }.
 */
export function pickerIndex(files) {
  const terms = new Map(), byId = new Map();
  let languages = [], main = "";
  for (const f of files) {
    for (const t of f.terms || []) {
      terms.set(t.iri, { ...t, module: f.module });
      if (t.id && !byId.has(t.id)) byId.set(t.id, t.iri);
    }
    for (const l of f.languages || []) if (!languages.includes(l)) languages.push(l);
    main = main || f.default || "";
  }
  if (!languages.length) languages = [main || "en"];
  return { terms, byId, languages, main: main || languages[0], cands: new Map(), ups: new Map() };
}

const RETIRED = new Set(["deprecated", "withdrawn"]);
export const retired = (t) => !!t && RETIRED.has(t.status);

/** A term's name in `lang`, else in the main language, else any: [text, lang]. */
export function nameIn(ix, t, lang) {
  const n = t.name || {};
  for (const l of [lang, ix.main, ...Object.keys(n)]) if (l !== undefined && n[l]) return [n[l], l];
  return [t.id || t.iri, ""];
}

/** A term's definition in `lang`, else in the main language (none, or another language's): [text, lang]. */
export function definitionIn(ix, t, lang) {
  const d = t.definition || {};
  for (const l of [lang, ix.main, ...Object.keys(d)]) if (l !== undefined && d[l]) return [d[l], l];
  return ["", ""];
}

/** The IRI a term is known by: its IRI, its identifier, or (`""`) none. */
export function resolve(ix, ref) {
  const r = String(ref || "").trim();
  if (!r) return "";
  if (ix.terms.has(r)) return r;
  if (ix.byId.has(r)) return ix.byId.get(r);
  const tail = r.split(/[/#]/).pop();
  return ix.byId.get(tail) || "";
}

/** Every term above `iri` (its broader terms, theirs, ...): kept once per index. */
export function above(ix, iri) {
  if (ix.ups.has(iri)) return ix.ups.get(iri);
  const out = new Set();
  const walk = (i) => {
    for (const u of ix.terms.get(i)?.up || []) if (!out.has(u) && u !== iri) { out.add(u); walk(u); }
  };
  walk(iri);
  ix.ups.set(iri, out);
  return out;
}

/** Where a term sits: its broader term's name (the first one), for showing under it. */
export function placeOf(ix, t, lang) {
  const u = (t.up || []).find((i) => ix.terms.has(i));
  return u ? nameIn(ix, ix.terms.get(u), lang)[0] : "";
}

/** The candidates for `lang`: the name in that language first, then its other names, then names in
 * other languages (someone may type the English name on a Dutch form), then its search-only names, in any
 * language (found by, never shown). Made once per language. */
function candidates(ix, lang) {
  if (ix.cands.has(lang)) return ix.cands.get(lang);
  const list = [];
  for (const t of ix.terms.values()) {
    const owner = { t };
    list.push([t.iri, owner, () => {
      const [first] = nameIn(ix, t, lang);
      const others = [...(t.other?.[lang] || [])];
      for (const n of Object.values(t.name || {})) if (n !== first) others.push(n);
      for (const [l, ns] of Object.entries(t.other || {})) if (l !== lang) others.push(...ns);
      const names = [first, ...new Set(others)];
      const hidden = [...new Set(Object.values(t.searchOnly || {}).flat())].filter((n) => !names.includes(n));
      return [[...names, ...hidden], t.id || "", definitionIn(ix, t, lang)[0], names.length];
    }]);
  }
  ix.cands.set(lang, list);
  return list;
}

/**
 * The terms for what was typed, best first: [{iri, id, name, lang (of the name, when not `lang`), place,
 * definition, page, why, instead (the retired term it replaces, when found by that term's name)}].
 * Options: lang (the names to show), modules (ids; empty for all), under (an IRI or identifier: only
 * terms below it), members (IRIs: only these, a group's terms), retired (true: offer deprecated and withdrawn
 * terms too), limit.
 */
export function pickerFind(ix, text, { lang = "", modules = [], under = "", members = null, retired: showRetired = false, limit = 10 } = {}) {
  const l = lang || ix.main;
  const top = under ? resolve(ix, under) : "";
  const only = members ? new Set(members) : null;
  const fits = (t) => (!modules.length || modules.includes(t.module)) && (!top || above(ix, t.iri).has(top))
    && (!only || only.has(t.iri));
  const hits = rank(text, candidates(ix, l), (k) => nameIn(ix, ix.terms.get(k), l)[0], limit * 3 + 10);
  const out = [], seen = new Set();
  for (const h of hits) {
    let t = ix.terms.get(h.key), instead = "";
    if (retired(t) && !showRetired) {
      const next = t.replacedBy && ix.terms.get(t.replacedBy);
      if (!next || retired(next)) continue;
      instead = nameIn(ix, t, l)[0];
      t = next;
    }
    if (!fits(t) || seen.has(t.iri)) continue;
    seen.add(t.iri);
    out.push(describe(ix, t, l, { why: instead ? "" : reason(h), instead }));
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * A group's terms as the picker lists them before anything is typed: in the group's order (`members`, IRIs),
 * those the index has, without retired ones unless asked for (one with a replacement in the group is left out:
 * the replacement is there already).
 */
export function pickerList(ix, members, { lang = "", retired: showRetired = false, limit = 50 } = {}) {
  const l = lang || ix.main;
  const out = [];
  for (const iri of members) {
    const t = ix.terms.get(iri);
    if (!t || (retired(t) && !showRetired)) continue;
    out.push(describe(ix, t, l));
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * The terms of group `ref` (its identifier or IRI) in `groups` (api/groups.json's list), in its order, with
 * the terms of the groups in it in their place; [] for no such group. Each term once.
 */
export function groupTerms(groups, ref) {
  const r = String(ref || "").trim();
  const byIri = new Map(groups.map((g) => [g.iri, g]));
  const start = byIri.get(r) || groups.find((g) => g.id === r) || groups.find((g) => g.id === r.split(/[/#]/).pop());
  if (!start) return null;
  const out = [], seen = new Set();
  const walk = (g) => {
    if (seen.has(g.iri)) return;
    seen.add(g.iri);
    for (const m of g.members || []) {
      if (m.kind === "group") { if (byIri.has(m.iri)) walk(byIri.get(m.iri)); }
      else if (!out.some((x) => x.iri === m.iri)) out.push(m);
    }
  };
  walk(start);
  return out;
}

/** What the picker shows of (and gives back for) term `t`. */
export function describe(ix, t, lang, { why = "", instead = "" } = {}) {
  const l = lang || ix.main;
  const [name, nl] = nameIn(ix, t, l);
  return { iri: t.iri, id: t.id || "", name, lang: nl && nl !== l ? nl : "", place: placeOf(ix, t, l),
    definition: definitionIn(ix, t, l)[0], page: t.page || "", status: t.status || "", why, instead };
}

/** pickerFind with one argument ({files, text, ...options}), for termloom's engine and its tests. */
export function pickerSearch({ files, text, ...options }) {
  return pickerFind(pickerIndex(files), text, options);
}
