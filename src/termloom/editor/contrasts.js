// "Not to be confused with", derived: the other terms a term's scope note and usage rules name, and which of
// them they set it apart from. A name counts as a contrast when a cue comes right before it in its clause
// ("not", "rather than", "instead of", "unlike", "as opposed to", "other than", "distinguished from",
// "confused with"; in Dutch "niet", "geen", "in plaats van", "anders dan"), with at most a few small words
// between ("not the dispatch date"), or a pointer in a clause that starts with "For" ("For handing goods to a
// carrier, see Dispatch"; "use", "zie", "gebruik"). A name right after a contrast, joined by "or" or "and",
// is one too ("not Dispatch or Shipment"). Other names are plain mentions: linked, and listed under
// "Mentioned in" on the page of the term they name.
//
//   textMentions(V, O, text, {lang, self})   [{iri, start, end, contrast}] in the text
//   contrastIndex(V, O, textsOf)             {out, into}: what each term's texts name, and the reverse
//   notConfusedWith(index, key)              [{key, from: [field and term]}]: both sides of every contrast
//   oneSided(index)                          [{from, to, field, lang}]: A sets itself apart from B; B names no A
//   graphIndex(g, lang)                      the index of a parsed graph (Graph of store.js), for the checks
//   lostLinks(before, after, lang)           contrasts the change loses: [{from, to, field, renamed}]
//
// `textsOf(iri)` gives a term's texts: [{field: "scope" | "usage", lang, text}]. Pure, without the DOM.

import { mentionsIn } from "./mentions.js";
import { NS, compareStrings } from "./turtle.js";

const USAGE = NS.cmnsav + "usageNote";
const SCOPE = NS.skos + "scopeNote";
const PREF = NS.skos + "prefLabel";

const WORD = /[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu;
const SMALL = new Set(["the", "a", "an", "any", "its", "their", "our", "this", "that", "these", "those", "de", "het", "een", "onze", "hun", "ons"]);
const CUES = [["not"], ["nor"], ["rather", "than"], ["instead", "of"], ["unlike"], ["as", "opposed", "to"], ["other", "than"],
  ["distinguished", "from"], ["confused", "with"], ["niet"], ["geen"], ["in", "plaats", "van"], ["anders", "dan"]];
const POINTERS = new Set(["see", "use", "zie", "gebruik"]);
const FOR = new Set(["for", "voor"]);
const JOIN = new Set(["or", "and", "nor", "of", "en", "noch"]);

const endsWith = (words, cue) => cue.length <= words.length && cue.every((w, i) => words[words.length - cue.length + i] === w);

/** The names of other terms in `text`, each marked as a contrast or not. */
export function textMentions(V, O, text, { lang = V.s.defaultLanguage, self = "" } = {}) {
  const found = mentionsIn(V, O, text, { lang, kind: "term", self });
  let previous = null; // the last contrast: a name joined to it by "or" is one too
  return found.map((m) => {
    const clauseStart = Math.max(...[".", ";", "!", "?", "\n"].map((c) => text.lastIndexOf(c, m.start - 1))) + 1;
    const clause = (text.slice(clauseStart, m.start).toLowerCase().match(WORD) || []);
    const before = [...clause];
    while (before.length && SMALL.has(before[before.length - 1]) && clause.length - before.length < 3) before.pop();
    let contrast = CUES.some((cue) => endsWith(before, cue))
      || (before.length > 0 && POINTERS.has(before[before.length - 1]) && FOR.has(clause[0]));
    if (!contrast && previous && previous.end <= m.start && previous.start >= clauseStart) {
      const between = text.slice(previous.end, m.start).toLowerCase().match(WORD) || [];
      contrast = between.every((w) => JOIN.has(w) || SMALL.has(w)) && between.some((w) => JOIN.has(w)) && !/[.;!?]/.test(text.slice(previous.end, m.start));
    }
    if (contrast) previous = m;
    return { ...m, contrast };
  });
}

/** What every term's scope note and usage rules name: `out` (by the term whose text it is) and `into` (by the
 * term named), each [{iri, field, lang, contrast}]: the other term, and where the text is. Kept with `V`. While a form
 * tries its changes (Vocabulary.asIf), only the texts of the terms it is about are read again. */
export function contrastIndex(V, O, textsOf) {
  const memo = (V._contrasts ||= { version: -1 });
  if (memo.version === V.version) return memo.index;
  if (memo.tried?.version === V.version) return memo.tried.index;
  if (V.tried && memo.version === V.trying) {
    memo.tried = { version: V.version, index: withTried(V, O, textsOf, memo.index) };
    return memo.tried.index;
  }
  const index = { out: new Map(), into: new Map() };
  for (const iri of V.terms.keys()) read(V, O, textsOf, index, iri);
  Object.assign(memo, { version: V.version, index, tried: null });
  return index;
}

/** Put what the texts of term `iri` name in `index`. */
function read(V, O, textsOf, { out, into }, iri) {
  const seen = new Set();
  for (const { field, lang, text } of textsOf(iri)) {
    for (const m of textMentions(V, O, text, { lang: lang || V.s.defaultLanguage, self: iri })) {
      const k = `${m.iri} ${field} ${lang} ${m.contrast}`;
      if (seen.has(k)) continue;
      seen.add(k);
      (out.get(iri) || out.set(iri, []).get(iri)).push({ iri: m.iri, field, lang, contrast: m.contrast });
      (into.get(m.iri) || into.set(m.iri, []).get(m.iri)).push({ iri, field, lang, contrast: m.contrast });
    }
  }
}

/** `index` with the texts of the terms in `V.tried` as they are now. The lists of `index` itself stay as they are. */
function withTried(V, O, textsOf, index) {
  const out = new Map(index.out), into = new Map(index.into);
  for (const iri of V.tried) {
    for (const m of index.out.get(iri) || []) into.set(m.iri, into.get(m.iri).filter((x) => x.iri !== iri));
    out.delete(iri);
  }
  const mine = { out, into: new Map() };
  for (const iri of V.tried) if (V.terms.has(iri)) read(V, O, textsOf, mine, iri);
  for (const [iri, list] of mine.into) into.set(iri, [...(into.get(iri) || []), ...list]);
  return { out, into };
}

/** The terms `key` is not to be confused with, from both sides: [{key, from: [{iri, field}]}], where `from`
 * says whose text (the term's own, or the other's) sets them apart. Ordered as `order` gives them. */
export function notConfusedWith(index, key) {
  const by = new Map();
  const add = (other, from, field) => {
    const e = by.get(other) || by.set(other, { key: other, from: [] }).get(other);
    if (!e.from.some((f) => f.iri === from && f.field === field)) e.from.push({ iri: from, field });
  };
  for (const m of index.out.get(key) || []) if (m.contrast) add(m.iri, key, m.field);
  for (const m of index.into.get(key) || []) if (m.contrast) add(m.iri, m.iri, m.field);
  return [...by.values()];
}

/** Contrasts made from one side only: A's text sets A apart from B, but none of B's texts names A. */
export function oneSided(index) {
  const out = [];
  for (const [from, list] of index.out) {
    for (const m of list) {
      if (!m.contrast) continue;
      if ((index.out.get(m.iri) || []).some((x) => x.iri === from)) continue;
      if (out.some((x) => x.from === from && x.to === m.iri)) continue;
      out.push({ from, to: m.iri, field: m.field, lang: m.lang });
    }
  }
  return out;
}

/** "the scope note of Dispatch", "a usage rule of Shipment". */
export function whereWords(field, name) {
  return field === "scope" ? `the scope note of ${name}` : `a usage rule of ${name}`;
}

/** The index of a graph's terms (skos:Concept), with their names as `label(iri, lang)` gives them. */
export function graphIndex(g, lang) {
  const concepts = g.subjects(NS.rdf + "type", { t: "iri", v: NS.skos + "Concept" }).filter((x) => x.t === "iri").map((x) => x.v).sort(compareStrings);
  const label = (v, l = lang) => {
    const names = g.objects({ t: "iri", v }, PREF).filter((o) => o.t === "lit");
    return (names.find((o) => (o.lang || "") === l) || names.find((o) => !o.lang) || names.find((o) => o.lang === lang) || { v: "" }).v;
  };
  const V = { version: 0, s: { defaultLanguage: lang }, terms: new Map(concepts.map((v) => [v, { iri: v }])), label };
  const index = contrastIndex(V, null, (v) => {
    const out = [];
    for (const [p, field] of [[SCOPE, "scope"], [USAGE, "usage"]]) {
      for (const o of g.objects({ t: "iri", v }, p)) if (o.t === "lit" && !o.dt) out.push({ field, lang: o.lang || "", text: o.v });
    }
    return out;
  });
  return { index, label, has: (v) => V.terms.has(v) };
}

/** The contrasts a change loses, between terms that are still there: [{from, to, field, renamed}], with
 * `renamed` the new name of `to` when its name changed (the text still says the old one). */
export function lostLinks(gb, ga, lang) {
  const b = graphIndex(gb, lang), a = graphIndex(ga, lang);
  const out = [];
  for (const [from, list] of b.index.out) {
    if (!a.has(from)) continue;
    for (const m of list) {
      if (!m.contrast || !a.has(m.iri)) continue;
      if ((a.index.out.get(from) || []).some((x) => x.iri === m.iri && x.contrast)) continue;
      if (out.some((x) => x.from === from && x.to === m.iri)) continue;
      const before = b.label(m.iri, m.lang || lang), after = a.label(m.iri, m.lang || lang);
      out.push({ from, to: m.iri, field: m.field, lang: m.lang, name: before, renamed: before !== after ? after : "" });
    }
  }
  return out;
}
