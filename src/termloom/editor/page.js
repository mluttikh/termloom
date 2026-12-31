// The entity page: what a term, class, property or individual is, for readers and for writers. The website
// renders it to static HTML when it is built (termloom build runs this module in V8; see engine.py), and the
// editor shows the same page in Read mode: one page, not a site template and an editor form that drift apart.
//
// The order follows schema.org's term pages: where it sits, what it is (its definition and a summary in
// plain words: what it is, what it must have, what it can't be), examples, its connections and rules, what
// uses it, other languages, history, and the technical details last.
//
// `entity(V, O, key, {lang})` collects what the page shows, as plain data; `pageHtml(data, ctx)` makes the
// HTML. Both are pure: no document, no fetch, so they run in the browser, in V8 and in Node.js alike.

import { mentionsIn, linkMentions } from "./mentions.js";
import { contrastIndex, notConfusedWith, whereWords } from "./contrasts.js";
import { NS, compareStrings } from "./turtle.js";
import { handle as expertHandle, stewardHref } from "./experts.js";
import { LINK_KINDS } from "./model.js";
import { citationText, replacementFor, shortName, sourceAt, sourceRead, sourceWords, dateWords } from "./sourcefiles.js";
import { followed } from "./el.js";
import { classesOfValue, topOf, valueIndex } from "./values.js";
import { CHARACTERISTICS, KIND_NAMES, classIndex, definedKinds, isReplaced } from "./ontology.js";
import { TITLES } from "./fields.js";
import { pathsTo } from "./tree.js";
import { codesOf } from "./codes.js";
import { iconSvg } from "./icons.js";
import { countWords, relationship, relationshipShort, relationshipText } from "./relationships.js";
import { wordPage } from "./words.js";
import { ADAPTED } from "./follow.js";
import { VIEW_WORDS, formalNotation, otherSide, placement, sameDefinition, thingsOf, viewWord } from "./twoviews.js";
import { groupIndex, groupsOf as groupsHolding, membersInOrder } from "./groups.js";

const RDF_TYPE = NS.rdf + "type";
const SKOS = (x) => NS.skos + x;
const RDFS = (x) => NS.rdfs + x;
/** What a page says about an entity in texts that may be things of their own, with a source of their own. */
export const DEFINITION_TEXTS = ["definition", "scopeNote", "example", "note", "historyNote", "changeNote"].map(SKOS);
const OWL = (x) => NS.owl + x;
const USAGE_NOTE = NS.cmnsav + "usageNote"; // a usage rule: how the term is used, and what to use instead
const CONCEPT_LINK = NS.dcterms + "subject";
const REPLACED_BY = NS.dcterms + "isReplacedBy";
const DEPRECATED = OWL("deprecated");
const NONE = Object.freeze([]);
const named = (o) => o && o.t === "iri";
const node = (v) => ({ t: "iri", v });

const AI_FIELDS = { name: SKOS("prefLabel"), definition: SKOS("definition"), synonym: SKOS("altLabel"), broader: SKOS("broader") };

/**
 * The texts of an entity that AI drafted and that are still exactly as accepted: of the records termloom keeps
 * (provenance.py; {entity, field, lang, text, model, accepted_by, date, source, edited}), those that hold. A person
 * who edits the text makes it theirs, and its record no longer holds.
 */
export function aiDrafted(O, key, records) {
  return records.filter((r) => r.entity === key && !r.edited && AI_FIELDS[r.field]
    && O.g.objects(node(key), AI_FIELDS[r.field]).some((o) => (r.field === "broader"
      ? o.t === "iri" && o.v === r.text
      : o.t === "lit" && o.v === r.text && (o.lang || "") === (r.lang || ""))));
}

/** In words: "Drafted by AI (model): the definition and the other name "XD". Accepted by … on …." per group. */
export function aiSentences(records, { name = (k) => k, langName = (l) => l, lang = "" } = {}) {
  const groups = new Map();
  for (const r of records) {
    const k = [r.model, r.accepted_by || "", r.date || "", r.source || ""].join("\u0000");
    (groups.get(k) || groups.set(k, []).get(k)).push(r);
  }
  const what = (r) => {
    const inLang = r.lang && r.lang !== lang ? ` (${langName(r.lang)})` : "";
    if (r.field === "definition") return `the definition${inLang}`;
    if (r.field === "name") return `the name${inLang}`;
    if (r.field === "synonym") return `the other name “${r.text}”${inLang}`;
    return `the broader term ${name(r.text)}`;
  };
  const list = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  return [...groups.values()].map((rs) => {
    const r = rs[0];
    const when = r.date ? ` on ${r.date}` : "";
    const how = r.accepted_by ? ` Accepted by ${r.accepted_by}${when}.` : r.source ? ` Proposed through ${r.source}${when}.` : "";
    return `Drafted by AI (${r.model || "a model"}): ${list([...new Set(rs.map(what))])}.${how}`;
  });
}

/** What each kind is in the standards, for those who know them (the fact box). */
const STANDARD_KINDS = { term: "SKOS concept", group: "SKOS collection", class: "OWL class", individual: "OWL individual", object: "OWL object property",
  datatype: "OWL datatype property", annotation: "OWL annotation property" };
/** The page's name for each kind: in words, with the OWL name for those who know it. */
export const PAGE_KINDS = { term: "Term", group: "Group of terms", ...KIND_NAMES, object: "Relationship (object property)", datatype: "Value (datatype property)",
  annotation: "Annotation property" };
// The kinds whose word is explained (words.js).
const KIND_WORDS = { class: "Class", individual: "Individual" };
// The icon beside what a page is about, and beside a status: for recognising them at a glance (the words say it).
const KIND_ICONS = { term: "tag", group: "layers", class: "box", individual: "circle-dot", object: "arrow-right-left", datatype: "type", annotation: "sticky-note" };
export const STATUS_ICONS = { approved: "circle-check", draft: "circle-dashed", deprecated: "archive", withdrawn: "ban" };

/** A status as a badge, with its icon. */
export function statusBadge(status) {
  return `<span class="badge s-${esc(status)}">${STATUS_ICONS[status] ? iconSvg(STATUS_ICONS[status]) : ""}${esc(status.charAt(0).toUpperCase() + status.slice(1))}</span>`;
}
/** A file's text in a box, with a quiet icon in its corner that copies it: a check mark says it is done, and screen
 * readers hear it. The website's app.js and the editor's wireCopy (widgets.js) make it work. */
export function sourceHtml(text, copy = "Copy the file") {
  return `<div class="copy-box"><pre class="source" tabindex="0"><code>${esc(text)}</code></pre>`
    + `<button type="button" class="copy-icon js-only" title="${esc(copy)}" aria-label="${esc(copy)}">${iconSvg("copy")}${iconSvg("check")}</button>`
    + '<span class="copy-said" role="status"></span></div>';
}
const WHAT = { term: "term", group: "group", class: "class", individual: "individual" };
const what = (kind) => WHAT[kind] || "property";

// -- what the page shows --------------------------------------------------------------------------------

/**
 * What the page of `key` shows, as plain data: texts per language, and other entities as their keys (IRIs),
 * which pageHtml names and links. `lang`: the page's language (texts missing in it fall back to the
 * project's main language, and the page says so). Null when `key` is no term, class, property or individual.
 */
export function entity(V, O, key, { lang = V.s.defaultLanguage, provenance = null, editorial = false } = {}) {
  const term = V.terms.get(key);
  const group = term ? null : V.groups.get(key);
  const item = term || group ? null : O.items.get(key);
  if (!term && !item && !group) return null;
  const g = O.g, s = node(key);
  const own = term || group || item;
  const kind = term ? "term" : group ? "group" : item.kind;
  const path = own.path;
  const moduleId = own.module;
  // Texts by language; a note that is a thing of its own (SKOS Primer 4.2: its text in rdf:value, with a source
  // or a date beside it) counts with its text.
  // A property's texts by language: plain ones, then those given as a node with a value of its own (rdf:value, as a
  // definition with a source of its own), each group sorted.
  const texts = (p) => {
    const plain = {}, nodes = {};
    for (const o of g.objects(s, p)) {
      const x = o.t === "lit" ? o : g.objects(o, NS.rdf + "value").find((v) => v.t === "lit");
      if (x && x.t === "lit" && !x.dt) ((o.t === "lit" ? plain : nodes)[x.lang || ""] ||= []).push(x.v);
    }
    const out = sorted(plain);
    for (const [l, vs] of Object.entries(sorted(nodes))) out[l] = [...(out[l] || []), ...vs.filter((v) => !(out[l] || []).includes(v))];
    return out;
  };
  // All of a language's texts, sorted; and the first of them, which the page leads with (forms and sheets too: the
  // first plain text, the one in the form's field).
  const sorted = (m) => Object.fromEntries(Object.entries(m).map(([l, vs]) => [l, [...new Set(vs)].sort(compareStrings)]));
  const first = (m) => Object.fromEntries(Object.entries(m).map(([l, vs]) => [l, vs[0]]));
  const iris = (p) => uniq(g.objects(s, p).filter(named).map((o) => o.v));
  const inverse = (p) => uniq(g.subjects(p, s).filter(named).map((x) => x.v));
  const labelProp = term || group ? SKOS("prefLabel") : g.objects(s, RDFS("label")).some((o) => o.t === "lit") ? RDFS("label") : SKOS("prefLabel");
  const allDefinitions = texts(SKOS("definition"));
  if (!term && !Object.keys(allDefinitions).length) Object.assign(allDefinitions, texts(RDFS("comment")));
  const definitions = first(allDefinitions);
  const settingsOf = V.s.modules.find((m) => m.id === moduleId);
  const d = {
    key, kind, id: own.id, path, lang,
    module: moduleId ? { ...settingsOf, id: moduleId, title: settingsOf?.title || moduleId } : null,
    labels: first(texts(labelProp)),
    definitions,
    // Every definition and scope note, where a language has more than one (definitions and scope hold the first).
    ...several({ allDefinitions, allScopes: texts(SKOS("scopeNote")) }),
    synonyms: texts(SKOS("altLabel")),
    ai: provenance ? aiDrafted(O, key, provenance) : [],
    examples: texts(SKOS("example")),
    scope: first(texts(SKOS("scopeNote"))),
    // Usage rules, one per literal, by language; sorted, as the file has them (they have no order).
    usage: Object.fromEntries(Object.entries(texts(USAGE_NOTE)).map(([l, xs]) => [l, [...xs].sort((a, b) => a.localeCompare(b))])),
    // Notes, by language: general notes (a class's or property's scope note too), and its history: history notes
    // and change notes. Notes for editors (skos:editorialNote) only where editors read the page (`editorial`).
    notes: merged(texts(SKOS("note")), term || group ? {} : texts(SKOS("scopeNote"))),
    history: merged(texts(SKOS("historyNote")), texts(SKOS("changeNote"))),
    // Where its definition comes from (dcterms:source): [{url}] for a link, [{text, lang}] for a text.
    // One of the project's own sources (sources/<key>.md) is a link too, with {title, line, place, words} (sourceLink).
    sources: sourcesOfNode(V, g, s, NS.dcterms + "source"),
    // Where its definition's words come from (cmns-av:directSource), in the same way.
    quotedFrom: sourcesOfNode(V, g, s, NS.cmnsav + "directSource"),
    ...(editorial ? { editorial: texts(SKOS("editorialNote")) } : {}),
    status: own.status,
    deprecated: g.objects(s, DEPRECATED).some((o) => o.v === "true"),
    replacedBy: [...iris(REPLACED_BY)].sort(compareStrings)[0] || null, // the first; all of them in replacements
    replacements: [...iris(REPLACED_BY)].sort(compareStrings),
    // why it was deprecated or withdrawn (the editor's Deprecate writes it as a history note)
    why: (Object.values(texts(SKOS("historyNote"))).flat().filter((t) => /^(Deprecated|Withdrawn)\b/.test(t)).pop() || ""),
    paths: [],
    things: NONE, // the particular things that a term is the word for, and the classes of each (twoviews.js)
    thingTypes: {},
    // The people to ask about it (dcat:contactPoint): not inherited from broader terms.
    experts: iris(NS.dcat + "contactPoint").map((v) => ({ iri: v, handle: expertHandle(v, V.s.githubWeb) })).sort((a, b) => compareStrings(a.handle, b.handle)),
  };
  const order = (xs) => sortedKeys(V, O, xs, lang);
  if (term) {
    const parents = (v) => (V.terms.get(v)?.broader || NONE).filter((b) => V.terms.has(b));
    d.paths = paths(V, O, key, parents);
    d.broader = order(term.broader);
    d.narrower = order(V.children.get(key) || NONE);
    d.related = order(uniq([...iris(SKOS("related")), ...inverse(SKOS("related"))]));
    d.codes = codesOf(g, key);
    // The codes of the narrower terms: the term's code list, as data tools make it.
    const coded = d.narrower.filter((k) => V.terms.get(k)?.codes.length);
    d.narrowerCodes = Object.fromEntries(coded.map((k) => [k, V.terms.get(k).codes]));
    d.mappings = Object.keys(LINK_KINDS).flatMap((p) => g.objects(s, p).filter(named).map((o) => {
      const e = O.external?.get(o.v); // of a vocabulary kept in external/: its name, and its code in a code list
      return { kind: LINK_KINDS[p], url: o.v, ...(e ? { name: e.label, code: e.code, from: O.externalTitle(o.v), definition: e.definition } : {}) };
    }));
    d.classes = order(g.subjects(CONCEPT_LINK, s).filter((x) => named(x) && O.items.get(x.v)?.kind === "class").map((x) => x.v));
    d.things = order(thingsOf(O, key));
    d.thingTypes = Object.fromEntries(d.things.map((k) => [k, order(O.items.get(k).types)]));
    d.valueOf = order(classesOfValue(g, key).filter((v) => O.items.has(v)));
    // Not to be confused with: the terms its scope note and usage rules set it apart from, and those whose
    // texts set themselves apart from it (contrasts.js); "Mentioned in": other terms' texts that name it.
    const index = termTexts(V, O);
    const apart = notConfusedWith(index, key).filter((x) => V.terms.has(x.key));
    const rank = new Map(order(apart.map((x) => x.key)).map((k, i) => [k, i]));
    d.notConfusedWith = apart.sort((a, b) => rank.get(a.key) - rank.get(b.key));
    const mentioned = new Map();
    for (const m of index.into.get(key) || []) if (!mentioned.has(m.iri + " " + m.field)) mentioned.set(m.iri + " " + m.field, { iri: m.iri, field: m.field });
    const by = new Map(order([...new Set([...mentioned.values()].map((m) => m.iri))]).map((k, i) => [k, i]));
    d.mentionedIn = [...mentioned.values()].sort((a, b) => by.get(a.iri) - by.get(b.iri) || (a.field < b.field ? -1 : 1));
    d.memberOf = order(groupsHolding(g, key));
    d.more = moreAbout(V, O, key, lang);
  } else if (group) {
    // A group: its members in its order, or by name; the groups it is part of.
    const found = groupIndex(g).groups.get(key);
    d.ordered = Boolean(found && found.ordered);
    d.members = membersInOrder(found, order);
    d.memberOf = order(groupsHolding(g, key));
    d.terms = NONE;
  } else {
    d.terms = order(iris(CONCEPT_LINK));
    if (kind === "class") Object.assign(d, classFacts(V, O, key, order));
    else if (kind === "individual") Object.assign(d, individualFacts(V, O, key, order));
    else Object.assign(d, propertyFacts(V, O, key, order));
  }
  d.usedBy = usedBy(V, O, key, kind, order);
  d.summary = summary(d, (v) => nameOf(V, O, v));
  d.examples = { texts: d.examples, items: kind === "class" ? d.members.filter((m) => !valueIndex(g).tops.has(key) || !O.items.has(m)).slice(0, 8) : NONE };
  d.nonExamples = kind === "class" ? d.disjointSiblings : NONE;
  return d;
}

/** What a page says of one of the project's own sources, by its IRI: {url: the IRI, title, line: the source on one line, place,
 * read: the address where it can be read, words: "@key, place"}; {} for any other address. */
function sourceLink(V, url) {
  const at = sourceAt(V.s, url);
  if (!at) return {};
  const { key, place, record } = at;
  const hidden = record && record.data.access === "restricted"; // nor where in it
  const next = record && replacementFor(V.s, record);
  return { title: record ? shortName(record) : key, ...(next ? { newer: shortName(next) } : {}), line: record ? citationText(record, V.s.defaultLanguage) : "", place: hidden ? "" : place, read: record ? sourceRead(record) : "",
    words: sourceWords(V.s, url) || url };
}
function sourcesOfNode(V, g, s, property) {
  return g.objects(s, property).filter((o) => named(o) || (o.t === "lit" && !o.dt))
    .map((o) => (named(o) ? { url: o.v, ...sourceLink(V, o.v) } : { text: o.v, lang: o.lang || "" }))
    .sort((a, b) => compareStrings(a.url || a.text, b.url || b.text));
}
/** A source in words: one of the project's own by its line and the place in it, else its address or text. */
const sourceText = (x) => (x.words ? [x.line || x.title, x.place, x.newer && `replaced by ${x.newer}`].filter(Boolean).join(", ") : x.url || x.text);

/** The sources a page in `lang` shows: links, and texts in no language or in `lang` (or else in `main`). */
export function sourcesIn(sources, lang, main) {
  const texts = (l) => sources.filter((x) => x.text !== undefined && x.lang === l);
  const shown = texts(lang).length ? lang : main;
  return sources.filter((x) => x.url || x.lang === "" || x.lang === shown);
}
/** A web address as a page shows it: without https:// and www., and without a / at the end. */
export const shortUrl = (u) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

/** A link to an address the vocabulary gives: a web page or an e-mail address. Any other is only text, as a
 * javascript: address would run on the page. */
const webLink = (url, text, title = "") => (/^(?:https?|mailto):/i.test(url) ? `<a href="${esc(url)}" rel="noopener"${title ? ` title="${esc(title)}"` : ""}>${esc(text)}</a>` : esc(text));
/** A link to another vocabulary: its name there, its code and whose it is, or the bare address when we don't know it. */
const mapped = (m) => (m.name ? `${webLink(m.url, m.name, m.definition)} <span class="muted">${esc([m.code, m.from].filter(Boolean).join(" · "))}</span>` : webLink(m.url, shortUrl(m.url)));

/** Of {name: {lang: [texts]}}, those where a language has more than one text. */
function several(maps) {
  return Object.fromEntries(Object.entries(maps).filter(([, m]) => Object.values(m).some((xs) => xs.length > 1)));
}

/** "A", "A or B", "A, B or C". */
const orList = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}` : xs[0] || "");

/** Texts by language, of two or more properties: {lang: [text]}, each language's sorted. */
function merged(...maps) {
  const out = {};
  for (const m of maps) for (const [l, xs] of Object.entries(m)) (out[l] ||= []).push(...xs);
  for (const xs of Object.values(out)) xs.sort((a, b) => a.localeCompare(b));
  return out;
}

/** The contrast index of the vocabulary: every term's scope notes and usage rules, by language. */
export function termTexts(V, O) {
  return contrastIndex(V, O, (iri) => {
    const out = [];
    for (const [p, field] of [[SKOS("scopeNote"), "scope"], [USAGE_NOTE, "usage"]]) {
      for (const o of O.g.objects(node(iri), p)) if (o.t === "lit" && !o.dt) out.push({ field, lang: o.lang || "", text: o.v });
    }
    return out;
  });
}

/** Make what a page needs of every term, before a form tries its changes (Vocabulary.asIf): it then stays for each
 * pause in the typing, until something is saved. */
export function readyToTry(V, O) {
  for (const kind of ["term", "class"]) mentionsIn(V, O, "-", { kind });
  termTexts(V, O);
}

function classFacts(V, O, key, order) {
  const g = O.g, s = node(key);
  const k = classIndex(g);
  const parents = (v) => (O.items.get(v)?.parents || NONE).filter((p) => O.items.get(p)?.kind === "class");
  const supers = g.objects(s, RDFS("subClassOf"));
  const disjoint = new Set([...g.objects(s, OWL("disjointWith")), ...g.subjects(OWL("disjointWith"), s)].filter(named).map((o) => o.v));
  for (const t of g.withPredicate(OWL("members"))) {
    const members = g.list(t[2]).filter(named).map((o) => o.v);
    if (members.includes(key) && g.has(t[0], RDF_TYPE, node(OWL("AllDisjointClasses")))) for (const m of members) if (m !== key) disjoint.add(m);
  }
  const lists = (p) => g.objects(s, p).map((x) => g.list(x)).filter((ms) => ms.length && ms.every(named)).map((ms) => ms.map((o) => o.v));
  const ancestors = [...O.ancestors(key)];
  // Properties used on this class (their domain), then those from each broader class: schema.org's
  // "Properties from Thing".
  const propsOf = (owner) => order(g.subjects(RDFS("domain"), node(owner)).filter((x) => named(x) && O.items.has(x.v)).map((x) => x.v))
    .map((p) => ({ key: p, range: g.objects(node(p), RDFS("range")).map((r) => words(O, r, g)) }));
  const rulesOf = (owner) => g.objects(node(owner), RDFS("subClassOf")).filter((b) => b.t === "bnode").map((b) => words(O, b, g)).sort(byText);
  const siblings = new Set(parents(key).flatMap((p) => O.subclassesOf(p)));
  return {
    paths: paths(V, O, key, parents),
    superclasses: order(uniq([...supers.filter(named), ...definedKinds(g, key).map(node)], (o) => o.v).map((o) => o.v)),
    ...waysUp(O, supers.filter(named).map((o) => o.v)),
    subclasses: order(O.subclassesOf(key)),
    follows: followed(g, key, { name: (v) => nameOf(V, O, v), known: (v) => O.items.get(v)?.kind === "class" }),
    disjoint: order([...disjoint]),
    inheritedDisjoint: inheritedDisjoint(k, key, ancestors, disjoint, (v) => O.items.has(v), order),
    disjointSiblings: order([...disjoint].filter((x) => siblings.has(x))),
    rules: rulesOf(key),
    inheritedRules: ancestors.map((a) => ({ from: a, rules: rulesOf(a) })).filter((x) => x.rules.length),
    equivalent: uniq([...g.objects(s, OWL("equivalentClass")), ...g.subjects(OWL("equivalentClass"), s)].filter((x) => x.v !== key && !topOf(g, x)), (x) => x.t + x.v)
      .map((x) => words(O, x, g)).sort(byText),
    valuesUnder: valueIndex(g).tops.get(key) || NONE, values: (valueIndex(g).of.get(key) || NONE).length,
    divisions: lists(OWL("disjointUnionOf")),
    keys: lists(OWL("hasKey")),
    properties: propsOf(key),
    inheritedProperties: ancestors.map((a) => ({ from: a, properties: propsOf(a) })).filter((x) => x.properties.length),
    members: order(membersIndex(O, k).get(key) || NONE),
  };
}

/** With a foundation: from each broader class the way up into it ({ways: [[key]], foundation: its ontologies}). */
function waysUp(O, supers) {
  const ways = supers.map((k) => [k, ...O.wayUp(k)]).filter((w) => w.length > 1 && w.some((k) => O.inFoundation(k)));
  return ways.length ? { ways, foundation: Object.values(O.foundation) } : {};
}

/** What a class never is because a broader class never is: [{from, disjoint}], each class once. */
function inheritedDisjoint(k, key, ancestors, own, known, order) {
  const seen = new Set(own), out = [];
  for (const from of ancestors) {
    const more = [...(k.disjoint.get(from) || [])].filter((v) => v !== key && known(v) && !seen.has(v));
    for (const v of more) seen.add(v);
    if (more.length) out.push({ from, disjoint: order(more) });
  }
  return out;
}

function propertyFacts(V, O, key, order) {
  const g = O.g, s = node(key);
  const both = (p) => order(uniq([...g.objects(s, p), ...g.subjects(p, s)].filter((x) => named(x) && x.v !== key).map((x) => x.v)));
  const parents = (v) => g.objects(node(v), RDFS("subPropertyOf")).filter((x) => named(x) && O.items.has(x.v)).map((x) => x.v);
  return {
    paths: paths(V, O, key, parents),
    domain: g.objects(s, RDFS("domain")).map((x) => words(O, x, g)).sort(byText),
    range: g.objects(s, RDFS("range")).map((x) => words(O, x, g)).sort(byText),
    superproperties: order(g.objects(s, RDFS("subPropertyOf")).filter(named).map((x) => x.v)),
    subproperties: order(g.subjects(RDFS("subPropertyOf"), s).filter(named).map((x) => x.v)),
    inverse: both(OWL("inverseOf")),
    characteristics: Object.values(CHARACTERISTICS).filter((c) => g.has(s, RDF_TYPE, node(c.type))).map((c) => c.label.toLowerCase()),
    same: both(OWL("equivalentProperty")),
    disjointProperties: both(OWL("propertyDisjointWith")),
    chains: g.objects(s, OWL("propertyChainAxiom")).map((x) => g.list(x)).filter((ms) => ms.length && ms.every(named)).map((ms) => ms.map((o) => o.v)),
    relationship: g.has(s, RDF_TYPE, node(OWL("ObjectProperty"))) ? relationshipFacts(V, O, key) : null,
  };
}

/** How many each side of a relationship has (relationships.js), in words: {shape, text, short, toWords, from, to, forward,
 * reverse}; toWords: "exactly one Shipper". */
export function relationshipFacts(V, O, key) {
  const rel = relationship(O.g, key);
  const name = (v) => nameOf(V, O, v);
  return { ...rel, text: relationshipText(rel, name), short: relationshipShort(rel, name), toWords: countWords(rel.forward, rel.to, name) };
}

function individualFacts(V, O, key, order) {
  const g = O.g, s = node(key);
  const both = (p) => order(uniq([...g.objects(s, p), ...g.subjects(p, s)].filter((x) => named(x) && x.v !== key).map((x) => x.v)));
  const own = new Set([RDF_TYPE, RDFS("label"), SKOS("prefLabel"), SKOS("altLabel"), SKOS("definition"), RDFS("comment"), NS.adms + "status",
    DEPRECATED, REPLACED_BY, RDFS("isDefinedBy"), SKOS("note"), SKOS("changeNote"), SKOS("historyNote"), SKOS("scopeNote"), USAGE_NOTE, SKOS("example"), OWL("sameAs"), OWL("differentFrom"),
    // shown elsewhere on the page (sources), or not at all (search-only names; notes for editors, but in the editor)
    NS.dcterms + "source", NS.cmnsav + "directSource", SKOS("hiddenLabel"), SKOS("editorialNote")]);
  const values = g.about(s).filter(([, p, o]) => !own.has(p.v) && o.t !== "bnode" && !(p.v === CONCEPT_LINK && named(o))) // the term it is
    .map(([, p, o]) => ({ prop: p.v, value: o.t === "iri" ? { key: o.v } : { text: o.v + (o.dt && V.s.datatypeNames?.[o.dt] && o.dt !== NS.xsd + "string" ? ` (${V.s.datatypeNames[o.dt]})` : "") } }));
  values.sort((a, b) => byName(O, a.prop, b.prop) || (a.value.key || a.value.text).localeCompare(b.value.key || b.value.text));
  return {
    types: order(g.objects(s, RDF_TYPE).filter((x) => named(x) && x.v !== OWL("NamedIndividual")).map((x) => x.v)),
    values,
    sameAs: both(OWL("sameAs")),
    differentFrom: both(OWL("differentFrom")),
  };
}

/** The paths from the top down to `key` (without it): the shortest first, then by name. */
function paths(V, O, key, parents) {
  const named = (p) => p.map((k) => nameOf(V, O, k).toLowerCase()).join("\u0000");
  return pathsTo(key, parents, 4).map((p) => p.slice(0, -1)).filter((p) => p.length)
    .sort((a, b) => a.length - b.length || (named(a) < named(b) ? -1 : named(a) > named(b) ? 1 : 0));
}

/** For each class, the individuals and the terms (values.js) that are members of it, directly or through a narrower class (kept with
 * the store until it changes: one pass for all the pages of a site). */
function membersIndex(O, k) {
  return O.g.memo("page-members", () => {
    const out = new Map();
    for (const [c, terms] of valueIndex(O.g).of) for (const b of k.up(c)) (out.get(b) || out.set(b, []).get(b)).push(...terms.filter((t) => O.V.terms.has(t)));
    for (const i of O.individuals()) if (!isReplaced(i)) for (const t of i.types) for (const c of k.up(t)) (out.get(c) || out.set(c, []).get(c)).push(i.iri);
    for (const [c, xs] of out) out.set(c, uniq(xs));
    return out;
  });
}

const SKOSXL = "http://www.w3.org/2008/05/skos-xl#";
// SKOS-XL: a label as a thing of its own, with its text in skosxl:literalForm
const literalForm = (g, x) => g.objects(x, SKOSXL + "literalForm").find((o) => o.t === "lit");

// What a term's page shows in its own sections (or, for search-only names and notes for editors, on purpose
// not at all): "Other facts" lists every other statement about it.
const TERM_SHOWN = new Set([SKOS("prefLabel"), SKOS("altLabel"), SKOS("hiddenLabel"), SKOS("definition"), SKOS("scopeNote"), SKOS("example"),
  USAGE_NOTE, SKOS("note"), SKOS("historyNote"), SKOS("changeNote"), SKOS("editorialNote"), NS.dcterms + "source", NS.cmnsav + "directSource", SKOS("broader"),
  SKOS("narrower"), SKOS("related"), SKOS("inScheme"), SKOS("topConceptOf"), SKOS("notation"), ...Object.keys(LINK_KINDS), NS.adms + "status",
  DEPRECATED, REPLACED_BY, NS.dcat + "contactPoint", SKOSXL + "hiddenLabel"]);

/** Names for the properties people meet in vocabularies, for "Other facts"; others are named by
 * their label in the external ontologies or the files, or else by their short form (Ontology.name). */
export const PROPERTY_NAMES = Object.fromEntries(Object.entries({
  [RDF_TYPE]: "Also a", [RDFS("label")]: "Label",
  [SKOSXL + "prefLabel"]: "Name (SKOS-XL)", [SKOSXL + "altLabel"]: "Other name (SKOS-XL)", [RDFS("comment")]: "Comment", [RDFS("isDefinedBy")]: "Defined by",
  [SKOS("semanticRelation")]: "Linked to", [SKOS("mappingRelation")]: "Mapped to",
  [OWL("sameAs")]: "Same as", [OWL("versionInfo")]: "Version", [OWL("equivalentClass")]: "Same class as",
  [NS.cmnsav + "adaptedFrom"]: "Definition adapted from", [NS.dcterms + "title"]: "Title", [NS.dcterms + "description"]: "Description", [NS.dcterms + "creator"]: "Created by",
  [NS.dcterms + "contributor"]: "Contributors", [NS.dcterms + "publisher"]: "Publisher", [NS.dcterms + "created"]: "Created",
  [NS.dcterms + "modified"]: "Changed", [NS.dcterms + "issued"]: "Published", [NS.dcterms + "date"]: "Date",
  [NS.dcterms + "identifier"]: "Identifier", [NS.dcterms + "subject"]: "Subject", [NS.dcterms + "license"]: "Licence",
  [NS.dcterms + "rights"]: "Rights", [NS.dcterms + "rightsHolder"]: "Rights holder", [NS.dcterms + "language"]: "Language",
  [NS.dcterms + "isPartOf"]: "Part of", [NS.dcterms + "hasPart"]: "Has part", [NS.dcterms + "references"]: "Refers to",
  [NS.dcterms + "isReferencedBy"]: "Referred to by", [NS.dcterms + "replaces"]: "Replaces", [NS.dcterms + "conformsTo"]: "Conforms to",
  [NS.dcterms + "type"]: "Type", [NS.dcterms + "coverage"]: "Coverage", [NS.dcterms + "spatial"]: "Place", [NS.dcterms + "temporal"]: "Period",
  [NS.dcterms + "audience"]: "Audience", [NS.dcterms + "bibliographicCitation"]: "Cite as", [NS.dcterms + "relation"]: "Related resource",
  [NS.dcterms + "valid"]: "Valid", [NS.dcterms + "abstract"]: "Summary", [NS.dcterms + "alternative"]: "Other title",
  [NS.dcat + "keyword"]: "Keyword", [NS.dcat + "theme"]: "Theme", [NS.dcat + "landingPage"]: "Web page",
  "http://www.w3.org/ns/prov#wasDerivedFrom": "Derived from", "http://www.w3.org/ns/prov#wasAttributedTo": "Attributed to",
  "http://www.w3.org/ns/prov#generatedAtTime": "Made on", "http://www.w3.org/ns/prov#wasRevisionOf": "Revision of",
  "http://www.w3.org/ns/prov#hadPrimarySource": "Primary source", "http://www.w3.org/ns/prov#invalidatedAtTime": "No longer valid on",
  "http://schema.org/name": "Name", "http://schema.org/description": "Description", "http://schema.org/url": "Web page",
  "http://schema.org/image": "Picture", "http://schema.org/sameAs": "Same as", "http://schema.org/identifier": "Identifier",
  "http://schema.org/termCode": "Code", "http://schema.org/inDefinedTermSet": "In term set", "http://schema.org/alternateName": "Other name",
  "http://xmlns.com/foaf/0.1/page": "Web page", "http://xmlns.com/foaf/0.1/depiction": "Picture", "http://xmlns.com/foaf/0.1/homepage": "Home page",
}).flatMap(([k, v]) => (k.startsWith("http://schema.org/") ? [[k, v], [k.replace("http:", "https:"), v]] : [[k, v]])));

/** Every statement about a term that no other part of its page shows: [{prop, name, values}], by name; a value
 * is {key} for anything with an address (linked like the rest of the page), or {text, lang, type}. Values
 * in another language than the page's are left out when the page's language (or the main one) has some. */
function moreAbout(V, O, key, lang) {
  const byProp = new Map();
  for (const [, p, o] of O.g.about(node(key))) {
    if (TERM_SHOWN.has(p.v) || (p.v === RDF_TYPE && o.v === SKOS("Concept"))) continue;
    const form = o.t === "lit" ? null : literalForm(O.g, o); // a SKOS-XL label: its text
    if (o.t === "bnode" && !form) continue; // a structure: in the file (Technical details)
    const date = o.t === "lit" && (o.dt === NS.xsd + "date" || o.dt === NS.xsd + "dateTime") && day(o.v); // as the page's other dates
    const value = form ? { text: form.v, lang: form.lang || "", type: "" } : o.t === "iri" ? { key: o.v } : date ? { text: date, lang: "", type: "", date: o.v }
      : { text: o.v, lang: o.lang || "", type: o.dt && o.dt !== NS.xsd + "string" ? (V.s.datatypeNames?.[o.dt] || O.name(o.dt)) : "" };
    (byProp.get(p.v) || byProp.set(p.v, []).get(p.v)).push(value);
  }
  const out = [];
  for (const [prop, all] of byProp) {
    const langs = new Set(all.map((x) => x.lang).filter(Boolean));
    const shown = langs.has(lang) ? lang : langs.has(V.s.defaultLanguage) ? V.s.defaultLanguage : null;
    const values = all.filter((x) => x.key || !x.lang || shown === null || x.lang === shown);
    values.sort((a, b) => compareStrings(a.key ? nameOf(V, O, a.key, lang) : a.text, b.key ? nameOf(V, O, b.key, lang) : b.text));
    const name = PROPERTY_NAMES[prop] || O.name(prop);
    out.push({ prop, name, values, named: Boolean(PROPERTY_NAMES[prop]) || (name !== prop && name !== curie(V, prop)) });
  }
  // by name; those known only by their short form or address after the rest
  out.sort((a, b) => Number(b.named) - Number(a.named) || compareStrings(a.name.toLowerCase(), b.name.toLowerCase()) || compareStrings(a.prop, b.prop));
  return out.map(({ named: _, ...m }) => m);
}

// Statements that the page shows in their own sections, so "Used by" leaves them out.
const SHOWN = new Set([RDF_TYPE, SKOS("broader"), SKOS("narrower"), SKOS("related"), CONCEPT_LINK, RDFS("subClassOf"), RDFS("subPropertyOf"),
  RDFS("domain"), OWL("disjointWith"), OWL("members"), OWL("inverseOf"), OWL("equivalentProperty"), OWL("propertyDisjointWith"),
  OWL("sameAs"), OWL("differentFrom"), SKOS("inScheme"), SKOS("topConceptOf"), SKOS("hasTopConcept"), RDFS("isDefinedBy")]);

/**
 * What uses `key` elsewhere, grouped by how: [{how, keys}]. A statement in a blank node (a rule, a list)
 * counts for the class or property it belongs to.
 */
function usedBy(V, O, key, kind, order) {
  const g = O.g;
  const groups = new Map();
  const add = (how, v) => { if (v && v !== key) (groups.get(how) || groups.set(how, new Set()).get(how)).add(v); };
  const shapeNs = V.s.shapes?.ns || "";
  for (const [x, p] of g.pointingTo(node(key))) {
    if ((SHOWN.has(p.v) || p.v === ADAPTED) && x.t === "iri") continue; // the views say when a class has a definition of its own
    const owner = x.t === "bnode" ? O.ownerOf(x) : x.v;
    if (!owner) continue;
    if ((kind === "term" || kind === "group") && (p.v === SKOS("member") || (x.t === "bnode" && p.v === NS.rdf + "first" && g.objects(node(owner), SKOS("memberList")).length))) continue; // "Member of"
    if (shapeNs && owner.startsWith(shapeNs)) add("Checked by the SHACL rules", owner);
    else if (p.v === RDFS("range")) add("The value of", owner);
    else if (p.v === REPLACED_BY) add("Replaces", owner);
    else if (x.t === "bnode" && O.items.get(owner)?.kind === "class") add("In the rules of", owner);
    else if (x.t === "bnode") add(SHOWN.has(p.v) ? null : "Mentioned by", owner);
    else if (O.items.get(owner)?.kind === "individual") add(`The value of “${O.name(p.v)}” for`, owner);
    else add("Mentioned by", owner);
  }
  if (kind !== "term" && kind !== "class" && kind !== "individual") {
    // A property: the rules that use it, and the individuals that have a value for it.
    for (const t of g.withPredicate(key)) if (t[0].t === "iri") add("Given a value by", t[0].v);
  }
  groups.delete(null);
  return [...groups].map(([how, keys]) => ({ how, keys: order([...keys]) }));
}

/** A class expression as words and links: [text or {key}], as Ontology.describe puts it in words. */
function words(O, x, g) {
  const keys = [];
  const text = O.describe(x, (v) => { keys.push(v); return `\u0000${keys.length - 1}\u0000`; }, g);
  return text.split(/\u0000(\d+)\u0000/).map((part, i) => (i % 2 ? { key: keys[Number(part)] } : part)).filter((p) => p !== "");
}

/**
 * The summary in plain words, by aspect: what it is, what it must have, what it can't be. Each sentence is a
 * list of texts and {key} references: [{aspect, parts}].
 */
function summary(d, name) {
  const out = [];
  const say = (aspect, ...parts) => out.push({ aspect, parts: parts.flat(Infinity).filter((p) => p !== "" && p !== null) });
  const and = (keys, max = 6) => {
    const shown = keys.slice(0, max).map((k) => ({ key: k }));
    const parts = shown.flatMap((p, i) => [i ? (i === shown.length - 1 && keys.length <= max ? " and " : ", ") : "", p]);
    if (keys.length > max) parts.push(` and ${keys.length - max} more`);
    return parts;
  };
  const self = { key: d.key };
  /** "a " or "an ", as the name after it needs. */
  const a = (key) => (/^[aeiou]/i.test(name(key)) ? "an " : "a ");
  // A term's broader, narrower and related terms: said in words for the JSON and llms-full.txt, and
  // marked `listed`, as the page shows them once, in its lists under Connections.
  const listed = (...args) => { say(...args); out[out.length - 1].listed = true; };
  if (d.kind === "term") {
    if (d.broader.length) listed("is", self, " is a kind of ", and(d.broader), ".");
    else if (d.module) listed("is", self, ` is a top term of ${d.module.title}.`);
    if (d.narrower.length) listed("has", `It has ${d.narrower.length} narrower term${d.narrower.length === 1 ? "" : "s"}: `, and(d.narrower), ".");
    if (d.related.length) listed("is", "It is related to ", and(d.related), ".");
    if (d.classes.length) {
      say("is", "In the ontology it is the class ", and(d.classes), ".");
      out[out.length - 1].inViews = true; // on the website the views above the card say it
    }
    for (const k of d.things) {
      const types = d.thingTypes[k];
      say("is", "It is the word for one particular thing: ", { key: k }, types.length ? [", ", a(types[0]), and(types)] : "", ".");
      out[out.length - 1].inViews = true;
    }
    if (d.valueOf.length) say("is", "It is a value of the class", d.valueOf.length === 1 ? " " : "es ", and(d.valueOf), ".");
  } else if (d.kind === "group") {
    const n = d.members.length;
    if (n) listed("has", self, ` is a group of ${n} member${n === 1 ? "" : "s"}${d.ordered ? ", in this order" : ""}: `, and(d.members, 100), ".");
    else say("has", self, " is a group without members yet.");
    if (d.memberOf.length) listed("is", "It is part of the group", d.memberOf.length === 1 ? " " : "s ", and(d.memberOf), ".");
  } else if (d.kind === "class") {
    if (d.superclasses.length) say("is", "Every ", self, " is ", a(d.superclasses[0]), and(d.superclasses), ".");
    else say("is", self, " is a top class: it is not a kind of another class.");
    for (const f of d.follows) say("is", "It follows from the rules that every ", self, " is ", a(f.key), { key: f.key }, ".");
    for (const e of d.equivalent) say("is", "Anything that is ", e, " is ", a(d.key), self, ", and the other way round.");
    for (const r of d.rules) say("has", "Every ", self, " ", r, ".");
    for (const { from, rules } of d.inheritedRules) for (const r of rules) say("has", "Every ", self, " ", r, " (as every ", { key: from }, ").");
    for (const div of d.divisions) say("is", "Every ", self, " is exactly one of ", and(div, 12), ".");
    for (const top of d.valuesUnder) say("has", "Its values are the terms under ", { key: top }, d.values ? `: ${d.values} now.` : ".");
    for (const k of d.keys) say("has", "No two have the same ", and(k), ".");
    if (d.disjoint.length) say("not", a(d.key).replace("a", "A"), self, " is never also ", a(d.disjoint[0]), and(d.disjoint).map((p) => (p === " and " ? " or " : p)), ".");
    if (d.subclasses.length) say("has", `It has ${d.subclasses.length} narrower class${d.subclasses.length === 1 ? "" : "es"}: `, and(d.subclasses), ".");
  } else if (d.kind === "individual") {
    if (d.types.length) say("is", self, " is ", a(d.types[0]), and(d.types), ".");
    if (d.sameAs.length) say("is", "It is the same as ", and(d.sameAs), ".");
    if (d.differentFrom.length) say("not", "It is not ", and(d.differentFrom).map((p) => (p === " and " ? " or " : p)), ".");
  } else {
    // Several domains or ranges mean "and": whatever has the property is a member of each (rdfs:domain).
    const list = (xs) => (xs.length < 2 ? xs : [`${d.kind === "datatype" && xs === d.range ? "a value" : "anything"} that is ${xs.length === 2 ? "both " : ""}`,
      ...xs.flatMap((x, i) => [i ? (i === xs.length - 1 ? " and " : ", ") : "", x])]);
    const on = d.domain.length ? list(d.domain) : ["anything"];
    const to = d.range.length ? list(d.range) : ["anything"];
    if (d.kind === "object") say("is", self, " links ", on, " to ", to, ".");
    else if (d.kind === "datatype") say("is", self, " gives ", on, " a value: ", to, ".");
    else say("is", self, " is said of ", on, ".");
    if (d.superproperties.length) say("is", "It is a more specific kind of ", and(d.superproperties), ".");
    if (d.relationship) say("has", d.relationship.text.slice(0, -1), ` (${d.relationship.shape}).`);
    if (d.same.length) say("is", "It means exactly the same as ", and(d.same), ".");
    for (const c of Object.values(CHARACTERISTICS)) {
      if (!d.characteristics.includes(c.label.toLowerCase())) continue;
      if (d.relationship && [CHARACTERISTICS.functional, CHARACTERISTICS.inverseFunctional].includes(c)) continue; // said above, as how many
      say("has", `It is ${c.label.toLowerCase()}: ${c.means[0].toLowerCase()}${c.means.slice(1)}.`);
    }
    if (d.inverse.length) say("is", "The other direction is ", and(d.inverse), ".");
    for (const chain of d.chains) say("is", "It follows from ", chain.flatMap((k, i) => [i ? ", then " : "", { key: k }]), ".");
    if (d.disjointProperties.length) say("not", "Two things never have both it and ", and(d.disjointProperties).map((p) => (p === " and " ? " or " : p)), ".");
  }
  return out;
}

// -- names ----------------------------------------------------------------------------------------------

/** The name of `v` in language `lang` (falling back to the main language): terms, classes, properties,
 * individuals, external ones and datatypes. */
export function nameOf(V, O, v, lang = V.s.defaultLanguage) {
  if (V.terms.has(v)) return V.label(v, lang);
  const item = O.items.get(v);
  if (item && item.labels[lang]) return item.labels[lang];
  if (!item) { // a group (skos:Collection) or anything else the files name with skos:prefLabel
    const names = O.g.objects(node(v), SKOS("prefLabel")).filter((o) => o.t === "lit");
    const found = names.find((o) => o.lang === lang) || names.find((o) => o.lang === V.s.defaultLanguage) || names[0];
    if (found) return found.v;
  }
  return O.name(v);
}

/** A short description of `v`, for a link's tooltip. */
function about(V, O, v) {
  const t = V.terms.get(v) || V.groups.get(v);
  if (t) return t.definition;
  const item = O.items.get(v);
  if (item) return item.definition;
  return (O.external && O.external.get(v)?.definition) || "";
}

const uniq = (xs, key = (x) => x) => { const seen = new Set(); return xs.filter((x) => { const k = key(x); return seen.has(k) ? false : (seen.add(k), true); }); };
const byName = (O, a, b) => O.name(a).toLowerCase().localeCompare(O.name(b).toLowerCase());
const plain = (ws) => ws.map((p) => (typeof p === "string" ? p : p.key)).join("");
const byText = (a, b) => (plain(a) < plain(b) ? -1 : plain(a) > plain(b) ? 1 : 0);

/** Keys by name, as the page shows them. */
function sortedKeys(V, O, keys, lang) {
  return uniq(keys).map((k) => [nameOf(V, O, k, lang).toLowerCase(), k]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map((x) => x[1]);
}

// -- the HTML -------------------------------------------------------------------------------------------

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

/**
 * The page of `d` (from entity()) as HTML: an <article>. `ctx` says how to link and what else to show:
 *   V, O         the model, for names and tooltips
 *   href(key)    the address of an entity's page, or null (then an IRI links to itself, and a datatype to nothing)
 *   home         {href, label}: the first crumb (the website's home page), or null
 *   moduleHref(m) the address of a module's page, or null; moduleWord: what a module is called (the website says Subject)
 *   history      [{date, message, author, url?}] newest first, or null to leave the section out; historyMore: a link to all
 *   slots        HTML to add: top (under the name), afterDefinition, connections (the Lens figure: lenspage.js), aside
 *   source       the item's file, as text; file: its path; repo: {view, history, edit} links
 *   languageNames {lang: name}; languages: the project's languages, in order
 */
/** What drawing a page's sections needs: links, names and language-aware texts. */
function kit(d, ctx) {
  const { V, O } = ctx;
  const lang = d.lang;
  const main = V.s.defaultLanguage;
  const langName = (l) => (ctx.languageNames || V.s.languageNames || {})[l] || l || "no language";
  const name = (k) => nameOf(V, O, k, lang);
  const link = (k) => {
    const href = ctx.href(k);
    const title = about(V, O, k);
    const t = title ? ` title="${esc(title.slice(0, 300))}"` : "";
    if (href) return `<a href="${esc(href)}"${t}>${esc(name(k))}</a>`;
    // An address outside the project is its own page; one of the project's without a page (a SHACL shape) isn't.
    if (/^https?:\/\//.test(k) && !O.isDatatype(k) && !k.startsWith(V.s.baseIri)) return `<a href="${esc(k)}" rel="noopener"${t}>${esc(name(k))}</a>`;
    return t ? `<span${t}>${esc(name(k))}</span>` : esc(name(k));
  };
  const parts = (ps) => ps.map((p) => (typeof p === "string" ? esc(p) : p.key === d.key ? `<strong>${esc(name(p.key))}</strong>` : link(p.key))).join("");
  const links = (keys, sep = ", ") => keys.map(link).join(sep);
  const list = (keys, empty = "None") => (keys.length ? `<ul class="refs">${keys.map((k) => `<li>${link(k)}</li>`).join("")}</ul>` : `<p class="muted">${esc(empty)}</p>`);
  // A text in the page's language, or in the main language with a note that says so.
  const pick = (m) => {
    if (m[lang]) return [m[lang], lang];
    if (m[main]) return [m[main], main];
    if (m[""]) return [m[""], ""];
    const l = Object.keys(m)[0];
    return l === undefined ? ["", null] : [m[l], l];
  };
  const fallback = (what, used) => (used !== null && used !== lang && used !== "" ? ` <span class="fallback muted small">(no ${esc(langName(lang))} ${what}; showing ${esc(langName(used))})</span>` : "");
  // Texts say their language; the page's own words (headings, labels) are in the page's language.
  const langAttr = (l) => (l ? ` lang="${esc(l)}"` : "");
  // On the website: a question mark beside a word that needs explaining (words.js). It leads to the documentation, and
  // with JavaScript it shows the explanation in its place (app.js).
  const explain = (word) => (ctx.words ? ` <a class="explain" data-word="${esc(word)}" href="${esc(wordPage(word))}" title="What this means" aria-label="${esc(word)}: what this means">?</a>` : "");
  const label = (k, text, word) => `<span class="label">${esc(k)}${word ? explain(word) : ""}</span> ${text}`;
  return { V, O, lang, main, langName, name, link, parts, links, list, pick, fallback, langAttr, label, explain };
}

/** The summary in plain words, by aspect ("" without one). On the page (`all` false) without what its lists
 * show; a form's read-back has no lists, so says it all. */
export function summaryHtml(d, ctx, { all = false } = {}) {
  const said = all ? d.summary : d.summary.filter((x) => !x.listed && !(ctx.views && x.inViews));
  if (!said.length) return "";
  const { parts } = kit(d, ctx);
  return `<section class="summary" aria-label="In short"><ul>${said.map((x) => `<li class="aspect-${x.aspect}">${parts(x.parts)}</li>`).join("")}</ul></section>`;
}

/** What uses it, by how ("" when nothing does). */
export function usedByHtml(d, ctx, { heading = true } = {}) {
  if (!d.usedBy.length) return "";
  const { links } = kit(d, ctx);
  return `${heading ? "<h2>Used by</h2>" : ""}<dl class="facts used-by">${d.usedBy.map((u) => `<dt>${esc(u.how)}</dt><dd>${links(u.keys.slice(0, 50))}${u.keys.length > 50 ? ` <span class="muted small">and ${u.keys.length - 50} more</span>` : ""}</dd>`).join("")}</dl>`;
}

export function pageHtml(d, ctx) {
  const { V, O, lang, langName, name, link, parts, links, list, pick, fallback, langAttr, label, explain } = kit(d, ctx);
  const status = d.status ? ` ${statusBadge(d.status)}` : "";
  const out = [];
  const w = what(d.kind);

  // Where it sits: the module and every path down from the top.
  const crumbStart = [ctx.home ? `<a href="${esc(ctx.home.href)}">${esc(ctx.home.label)}</a>` : "",
    d.module ? (ctx.moduleHref && ctx.moduleHref(d.module) ? `<a href="${esc(ctx.moduleHref(d.module))}">${esc(d.module.title)}</a>` : esc(d.module.title)) : ""].filter(Boolean);
  const paths = d.paths.length ? d.paths : [[]];
  out.push(`<nav class="crumbs" aria-label="${d.paths.length > 1 ? `Where it sits (it has ${d.paths.length} broader ones)` : "Where it sits"}">`
    + paths.map((p) => `<div>${[...crumbStart, ...p.map(link)].join(" › ")}</div>`).join("") + "</nav>");

  // The page in three parts: a card with what most readers need (name, status, definition, other names,
  // In short); then how to use it; then reference, lighter and partly folded.
  const others = ctx.views ? otherSide(V, O, d) : NONE;
  const place = others.length === 1 && d.kind !== "individual" && O.items.get(others[0])?.kind !== "individual"; // a thing has no tree
  if (others.length) out.push(viewsHtml(d, others, ctx));
  out.push('<div class="card-top"><div class="card-lead">');
  const [title, titleLang] = pick(d.labels);
  out.push(`<p class="kind">${KIND_ICONS[d.kind] ? iconSvg(KIND_ICONS[d.kind]) : ""}${esc(PAGE_KINDS[d.kind] || "Property")}${ctx.views && VIEW_WORDS[d.kind] ? `<span class="kind-means">: ${esc(VIEW_WORDS[d.kind])}</span>` : ""}${KIND_WORDS[d.kind] ? explain(KIND_WORDS[d.kind]) : ""}</p>`);
  out.push(`<h1${langAttr(titleLang)}>${esc(title || d.id)}${status}</h1>`);
  if (titleLang !== null && titleLang !== lang && titleLang !== "") out.push(`<p class="fallback muted small">No ${esc(langName(lang))} name yet; showing the ${esc(langName(titleLang))} one.</p>`);
  // Its identifier, short, where who works with the data looks first; Copy gives the whole address.
  out.push(`<p class="ident"><code>${esc(curie(V, d.key))}</code> <button type="button" class="copy js-only" data-copy="${esc(d.key)}" title="Copy the full identifier" aria-label="Copy the full identifier">Copy</button></p>`);
  // Under the name: when it last changed and who looks after it, with a jump to whom to ask (the trust signals
  // a reader looks for first).
  const changed = (ctx.history || []).find((c) => c.date && !c.draft);
  const steward = d.module && d.module.steward;
  const stewardLink = steward ? (stewardHref(steward, V.s.githubWeb) ? `<a href="${esc(stewardHref(steward, V.s.githubWeb))}" rel="noopener">${esc(steward)}</a>` : esc(steward)) : "";
  // (When it changed and who looks after it are in the fact box beside the lead.)
  if (ctx.slots?.top) out.push(ctx.slots.top);
  if (d.deprecated) {
    const word = d.status === "withdrawn" ? "withdrawn" : "deprecated";
    const why = d.why.replace(/^(Deprecated|Withdrawn)(\s+on\s+\S+)?:\s*/, "");
    const instead = (d.replacements || (d.replacedBy ? [d.replacedBy] : [])).map(link);
    out.push(`<p class="notice">This ${w} is ${word}${instead.length ? `. Use ${orList(instead)} instead` : ""}.${why ? ` ${esc(why)}` : ""}</p>`);
  }

  const [definition, defLang] = pick(d.definitions);
  if (definition) { // the other terms (or classes) it names, linked: unlinked mentions
    const kind = d.kind === "term" ? "term" : "class";
    const linked = (x) => linkMentions(x, mentionsIn(V, O, x, { lang: defLang || V.s.defaultLanguage, kind, self: d.key }), (k) => ctx.href(k), esc);
    const all = d.allDefinitions?.[defLang] || [definition];
    if (all.length > 1) out.push(`<ol class="definition"${langAttr(defLang)}>${all.map((x) => `<li>${linked(x)}</li>`).join("")}</ol>${fallback("definition", defLang).trim()}`);
    else out.push(`<p class="definition"${langAttr(defLang)}>${linked(definition)}${fallback("definition", defLang)}</p>`);
  }
  else if (d.kind !== "individual") out.push('<p class="definition muted">No definition yet.</p>');
  if (others.length === 1 && definition) {
    const same = sameDefinition(O, d.key, others[0], defLang || lang);
    const word = (k) => viewWord(O, k, name), other = word(others[0]);
    if (same) out.push(`<p class="shared muted small">The term and the ${esc(word(d.kind === "term" ? others[0] : d.key))} share this definition.</p>`);
    else if (same === false) out.push(`<p class="shared muted small">The <a href="${esc(ctx.href(others[0]) || "")}">${esc(other)}</a> has a definition of its own.</p>`);
  }
  if (d.ai && d.ai.length) {
    const nm = (k) => (V.terms.has(k) ? V.label(k, lang) : O.name(k));
    for (const s of aiSentences(d.ai, { name: nm, langName, lang })) out.push(`<p class="ai-mark small"><span class="chip ai" title="Drafted by AI and accepted by a person; it stays marked until a person edits the text">AI</span> ${esc(s)}</p>`);
  }
  // One of the project's own sources: its page, where the page has one (the website), else where it can be read.
  const ownSource = (x) => {
    const to = ctx.href(x.url.split("#")[0]) || x.read, t = x.line ? ` title="${esc(x.line)}"` : "";
    return (to ? `<a href="${esc(to)}"${t}>${esc(x.title)}</a>` : `<span${t}>${esc(x.title)}</span>`) + (x.place ? `, ${esc(x.place)}` : "") + (x.newer ? ` <span class="muted">(replaced by ${esc(x.newer)})</span>` : "");
  };
  for (const [words, all] of [[["Quoted from", "Quoted from"], d.quotedFrom || []], [["Source", "Sources"], d.sources]]) {
    const sources = sourcesIn(all, lang, V.s.defaultLanguage);
    if (sources.length) {
      out.push(`<p class="sources small">${label(words[sources.length === 1 ? 0 : 1], sources.map((x) => (x.words ? ownSource(x) : x.url
        ? webLink(x.url, shortUrl(x.url))
        : `<span${x.lang && x.lang !== lang ? langAttr(x.lang) : ""}>${esc(x.text)}</span>`)).join(" · "))}</p>`);
    }
  }
  if (ctx.slots?.afterDefinition) out.push(ctx.slots.afterDefinition);

  if (d.notConfusedWith && d.notConfusedWith.length) { // a hatnote: where nobody misses it, kept short
    const names = d.notConfusedWith.map((x) => link(x.key));
    const others = d.notConfusedWith.flatMap((x) => x.from.filter((f) => f.iri !== d.key).map((f) => whereWords(f.field, name(f.iri))));
    const mine = d.notConfusedWith.some((x) => x.from.some((f) => f.iri === d.key));
    const where = [...(mine ? ["How to use, below"] : []), ...new Set(others)];
    out.push(`<p class="hatnote">Not to be confused with ${names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}` : names[0]}. <span class="muted small">See ${esc(where.join("; "))}.</span></p>`);
  }
  const [syns, synLang] = pick(d.synonyms);
  if (syns && syns.length) out.push(`<p class="also"${langAttr(synLang)}>${label("Other names", [...syns].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())).map((x) => `<span class="also-name">${esc(x)}</span>`).join(", "))}</p>`);
  out.push(summaryHtml(d, ctx));
  out.push("</div>");
  out.push(factsBox(d, ctx, { changed, stewardLink, w, lang }));
  out.push("</div>");
  // How to use it: what it covers (scope) and the usage rules, with the names of other terms in them linked.
  // The part's heading only above them: never straight on top of Connections.
  const [scope, scopeLang] = pick(d.scope);
  const [rules, rulesLang] = pick(d.usage);
  const [exs, exLang] = pick(d.examples.texts);
  const using = scope || (rules && rules.length) || (exs && exs.length) || d.examples.items.length || d.nonExamples.length;
  out.push(`<div class="part part-use">${using ? `<p class="part-head">Using this ${esc(w)}</p>` : ""}`);
  if (scope || (rules && rules.length)) {
    const kind = d.kind === "term" ? "term" : "class";
    const linked = (text, l) => linkMentions(text, mentionsIn(V, O, text, { lang: l || V.s.defaultLanguage, kind, self: d.key }), (k) => ctx.href(k), esc);
    out.push('<section class="usage"><h2>How to use</h2>');
    const scopes = d.allScopes?.[scopeLang] || [scope];
    if (scopes.length > 1) out.push(`<p>${label("Scope", "")}</p><ul class="scope"${langAttr(scopeLang)}>${scopes.map((x) => `<li>${linked(x, scopeLang)}</li>`).join("")}</ul>`);
    else if (scope) out.push(`<p${langAttr(scopeLang)}>${label("Scope", linked(scope, scopeLang))}</p>`);
    if (rules && rules.length) out.push(`<h3>Usage rules</h3><ul class="usage-rules"${langAttr(rulesLang)}>${rules.map((r) => `<li>${linked(r, rulesLang)}</li>`).join("")}</ul>`);
    out.push("</section>");
  }

  // Examples: what the item gives as examples and, for a class, its individuals; non-examples: classes
  // beside it that nothing can be at the same time.
  if ((exs && exs.length) || d.examples.items.length || d.nonExamples.length) {
    out.push('<section class="examples"><h2>Examples</h2>');
    if (exs && exs.length) out.push(`<ul${langAttr(exLang)}>${exs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`);
    if (d.examples.items.length) out.push(`<p>${label(d.kind === "class" ? "For instance" : "Such as", links(d.examples.items))}</p>`);
    if (d.nonExamples.length) out.push(`<p>${label("Not to be confused with", links(d.nonExamples))} <span class="muted small">(nothing is both)</span></p>`);
    out.push("</section>");
  }

  if (d.kind === "term") {
    out.push("<h2>Connections</h2>");
    if (ctx.slots?.connections) out.push(ctx.slots.connections);
    // Each relation once, as chips; a kind without any isn't listed (but a top term says so).
    const chips = (keys, codes = {}) => keys.map((k) => `<span class="chip${ctx.href(k) ? " chip-link" : ""}">${link(k)}${(codes[k] || []).map((c) => ` <code class="code" title="${esc(c.system ? V.systemName(c.system, lang) : "Code")}">${esc(c.code)}</code>`).join("")}</span>`).join("");
    const rel = [["Broader", "Broader term", d.broader.length ? chips(d.broader) : `<span class="muted">None: a top term of ${esc(d.module ? d.module.title : "its module")}</span>`],
      ["Narrower", "", d.narrower.length ? chips(d.narrower, d.narrowerCodes) : ""], ["Related", "Related term", chips(d.related)],
      ["Member of", "", d.memberOf && d.memberOf.length ? chips(d.memberOf) : ""]].filter(([, , v]) => v);
    if (rel.length === 1 && !d.broader.length) out.push(`<p class="muted relations-none">Not connected to other terms yet: a top term of ${esc(d.module ? d.module.title : "its module")}.</p>`);
    else out.push(`<dl class="relations">${rel.map(([k, word, v]) => `<dt>${k}${word ? explain(word) : ""}</dt><dd>${v}</dd>`).join("")}</dl>`);
    if (place) out.push(placeHtml(d, others[0], kit(d, ctx)));
    // The picture is always there (a small term's with its siblings, lens.js context); its class is said in In short.
    const apart = new Set((d.notConfusedWith || []).map((x) => x.key)); // already said in the hatnote
    const plain = d.mentionedIn.filter((m) => !apart.has(m.iri));
    if (plain.length) out.push(`<p>${label("Mentioned in", plain.map((m) => (m.field === "scope" ? "the scope note of " : "a usage rule of ") + link(m.iri)).join(", "))}</p>`);
  } else if (d.kind === "group") {
    groupHtml(d, out, { V, link, links, label, moduleWord: ctx.moduleWord || "Module" });
  } else {
    if (ctx.slots?.connections) out.push(`<h2>Connections</h2>${ctx.slots.connections}`);
    if (d.terms.length && !others.length) out.push(`<p>${label("Models the term", links(d.terms))}</p>`);
    const formal = formalHtml(d, ctx);
    if (d.kind === "class") classHtml(d, out, { V, link, links, list, parts, name, label, explain, formal, otherPlace: place ? placeHtml(d, others[0], kit(d, ctx)) : "" });
    else if (d.kind === "individual") individualHtml(d, out, { link, links, label });
    else {
      propertyHtml(d, out, { link, links, parts, explain });
      out.push(formal);
    }
  }

  const ask = [...d.experts.map((x) => `${webLink(x.iri, x.handle)} (expert)`),
    ...(d.module && d.module.steward ? [`${stewardHref(d.module.steward, V.s.githubWeb) ? `<a href="${esc(stewardHref(d.module.steward, V.s.githubWeb))}" rel="noopener">${esc(d.module.steward)}</a>` : esc(d.module.steward)} (steward of ${esc(d.module.title)})`] : [])];
  if (ctx.slots?.inData) out.push(ctx.slots.inData); // the website: where data uses it
  if (d.experts.length) out.push(`<p class="ask" id="ask">${label(`Ask about this ${w}`, ask.join(" · "))}</p>`);
  else if (ask.length) out.push(`<p class="ask muted small" id="ask">${label(`Ask about this ${w}`, ask.join(" · "))}</p>`);
  out.push("</div>");

  if (ctx.articles) out.push(articlesHtml(ctx.articles));

  // Reference: looked up now and then. A long section is folded to its heading and a count.
  const fold = (title, count, body, open, word) => (open
    ? `<h2>${title}${word ? explain(word) : ""}</h2>${body}`
    : `<details class="ref-fold"><summary><h2>${title}${word ? explain(word) : ""}</h2> <span class="muted small">${esc(count)}</span></summary>${body}</details>`);
  out.push('<div class="part part-ref"><p class="part-head">Reference</p>');
  if (d.usedBy.length) {
    const n = d.usedBy.reduce((s, u) => s + u.keys.length, 0);
    out.push(fold("Used by", `${n} place${n === 1 ? "" : "s"}`, usedByHtml(d, ctx, { heading: false }), n <= 8));
  }

  const languages = (ctx.languages || V.s.languages || []).filter((l) => d.labels[l] || d.definitions[l]);
  if (languages.length > 1) {
    const syn = (l) => (d.synonyms[l] || []).join(", ");
    // How to use it, in the languages that the page doesn't show above.
    const use = (l) => [["Scope", scopeLang, d.allScopes?.[l] || (d.scope[l] ? [d.scope[l]] : [])], ["Usage rules", rulesLang, d.usage[l] || []], ["Examples", exLang, d.examples.texts[l] || []]]
      .filter(([, shown, xs]) => l !== shown && xs.length).map(([what, , xs]) => `<p><span class="label" lang="${esc(lang)}">${what}</span> ${xs.map(esc).join("<br>")}</p>`).join("");
    out.push(fold("Other languages", languages.filter((l) => l !== lang).map(langName).join(", "),
      `<table class="langs"><thead><tr><th>Language</th><th>Name</th>${d.kind === "term" ? "<th>Other names</th>" : ""}<th>Definition</th></tr></thead><tbody>`
      + languages.map((l) => `<tr><td>${esc(langName(l))}</td><td lang="${esc(l)}">${esc(d.labels[l] || "")}</td>${d.kind === "term" ? `<td lang="${esc(l)}">${esc(syn(l))}</td>` : ""}<td lang="${esc(l)}">${(d.allDefinitions?.[l] || [d.definitions[l] || ""]).map(esc).join("<br>")}${use(l)}</td></tr>`).join("")
      + "</tbody></table>", languages.length <= 3));
  }
  if (d.mappings && d.mappings.length) {
    out.push(fold("Links to other vocabularies", `${d.mappings.length}`, `<ul class="plain">${d.mappings.map((m) => `<li><span class="label">${esc(m.kind)}</span> ${mapped(m)}</li>`).join("")}</ul>`, d.mappings.length <= 3, "Links to other vocabularies"));
  }
  const textsOf = (m) => pick(m)[0] || [];
  const textsIn = (m) => { const [xs, l] = pick(m); return (xs || []).map((x) => `<li${l && l !== lang ? ` lang="${esc(l)}"` : ""}>${esc(x)}</li>`).join(""); };
  const count = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
  if (Object.keys(d.notes).length) out.push(fold("Notes", count(textsOf(d.notes).length, "note"), `<ul class="notes">${textsIn(d.notes)}</ul>`, false));
  if (d.editorial && Object.keys(d.editorial).length) {
    out.push(fold("Notes for editors", count(textsOf(d.editorial).length, "note"), `<p class="muted small">Not shown on the website.</p><ul class="notes">${textsIn(d.editorial)}</ul>`, false));
  }
  const before = Object.keys(d.history).length ? textsIn(d.history) : "";
  if (ctx.history || before) out.push(historyHtml(ctx.history || [], ctx.historyMore, before, { folded: true }));

  if (d.more && d.more.length) out.push(moreHtml(d, ctx));

  out.push('<details class="expert"><summary>Technical details</summary>'
    + `<p>${label("Identifier", `<code class="iri">${esc(d.key)}</code>`)} <button type="button" class="copy js-only" data-copy="${esc(d.key)}">Copy</button></p>`
    + `<p>${label("Short form", `<code>${esc(curie(V, d.key))}</code>`)}${ctx.file ? ` · ${label("File", `<code>${esc(ctx.file)}</code>`)}` : ""}</p>`
    + (ctx.repo && !ctx.formats ? `<p><a href="${esc(ctx.repo.view)}">View on GitHub</a> · <a href="${esc(ctx.repo.history)}">Change history</a> · <a href="${esc(ctx.repo.edit)}">Edit file</a></p>` : "")
    + (ctx.source ? sourceHtml(ctx.source) : "")
    + "</details>");
  out.push("</div>");
  return `<article class="entity entity-${esc(d.kind)}" data-key="${esc(d.key)}">${out.join("\n")}</article>`;
}

/** The two views of a word that is a term and a class, or a term and one particular thing: links to the two pages, each with its own address. */
function viewsHtml(d, others, ctx) {
  const { name } = kit(d, ctx);
  const mine = name(d.key).toLowerCase(), word = (k) => esc(viewWord(ctx.O, k, name));
  const plain = others.length === 1 && name(others[0]).toLowerCase() === mine; // the same word: no need to say which
  const links = others.map((k) => `<a href="${esc(ctx.href(k) || "")}">The ${word(k)}${plain ? "" : ` ${esc(name(k))}`}</a>`);
  const here = `<a href="${esc(ctx.href(d.key) || "")}" aria-current="page">The ${word(d.key)}</a>`;
  return `<nav class="views" aria-label="${esc(name(d.key))}: the views of this word">${(d.kind === "term" ? [here, ...links] : [...links, here]).join("")}</nav>`;
}

/** Where the other of the two sits in its own tree, when that isn't the same place ("" when it is). */
function placeHtml(d, other, { V, O, links, name }) {
  const term = d.kind === "term";
  const { up, down } = term ? placement(V, O, d.key, other) : placement(V, O, other, d.key);
  if (!up && !down) return "";
  const said = [];
  const list = (x) => [...(term ? x.classes : x.terms)].sort((a, b) => name(a).toLowerCase().localeCompare(name(b).toLowerCase()));
  const some = (xs) => links(xs.slice(0, 6)) + (xs.length > 6 ? ` and ${xs.length - 6} more` : "");
  if (up) said.push(list(up).length ? (term ? `It is a kind of ${some(list(up))}.` : `Its broader term${list(up).length > 1 ? "s are" : " is"} ${some(list(up))}.`) : term ? "It is a top class." : "It is a top term.");
  if (down) {
    const xs = list(down), what = term ? "class" : "term", many = term ? "classes" : "terms";
    said.push(xs.length ? `Its narrower ${xs.length > 1 ? `${many} are` : `${what} is`} ${some(xs)}.` : `It has no narrower ${many}.`);
  }
  return `<p class="other-place small">The ${term ? "class" : "term"} has a place of its own. ${said.join(" ")}</p>`;
}

/** A class or property in formal notation, folded; the website opens it again for who opened it before (app.js). */
function formalHtml(d, ctx) {
  if (d.kind === "individual") return "";
  const f = formalNotation(ctx.O, d, (v) => curie(ctx.V, v));
  if (!f) return "";
  return `<details class="formal"><summary>Formal notation</summary><p class="muted small">Manchester syntax, as in Protégé.${f.left ? ` ${f.left} rule${f.left === 1 ? "" : "s"} can't be written in it: see the file under Technical details.` : ""}</p>${sourceHtml(f.text, "Copy the notation")}</details>`;
}

/** The fact box (an infobox): what readers look up about an item first, and what they can do with it. On the
 * website it goes beside the page (app.js); in the card where there isn't room, and in the editor's Read mode. */
function factsBox(d, ctx, { changed, stewardLink, w, lang }) {
  const { V } = ctx;
  const rows = [];
  const { explain } = kit(d, ctx);
  const row = (k, v, word) => { if (v) rows.push(`<dt>${esc(k)}${word ? explain(word) : ""}</dt><dd>${v}</dd>`); };
  const moduleHref = d.module && ctx.moduleHref ? ctx.moduleHref(d.module) : "";
  row(ctx.moduleWord || "Module", d.module ? (moduleHref ? `<a href="${esc(moduleHref)}">${esc(d.module.title)}</a>` : esc(d.module.title)) : "");
  row("Steward", stewardLink);
  row(d.experts.length === 1 ? "Expert" : "Experts", d.experts.map((x) => webLink(x.iri, x.handle)).join(", "));
  row("Changed", changed ? esc(day(changed.date)) : "");
  if (d.codes && d.codes.length) row(d.codes.length === 1 ? "Code" : "Codes", codesHtml(d.codes, (v) => V.systemName(v, lang)), "Codes");
  const menu = ctx.formats ? pageActions(d, ctx) : ""; // the website: copying, the page as data, GitHub, in one menu
  row("Standard", esc(STANDARD_KINDS[d.kind] || "OWL property"));
  const actions = [d.experts.length || (d.module && d.module.steward) ? '<a href="#ask">Ask a question</a>' : "",
    ctx.repo && !menu ? `<a href="${esc(ctx.repo.view)}" rel="noopener">View on GitHub</a>` : ""].filter(Boolean);
  return `<aside class="facts-box" aria-label="About this ${esc(w)}"><dl>${rows.join("")}</dl>`
    + (actions.length || menu ? `<div class="facts-actions">${actions.length ? `<p>${actions.join(" · ")}</p>` : ""}${menu}</div>` : "")
    + "</aside>";
}

/** The page's actions on the website, in one menu: copy it as Markdown or its identifier, ask an AI chat about it
 * (only the chats the project turned on: site.ai_chats), the page as data, and its file on GitHub. A <details>,
 * so it opens without JavaScript too; copying needs it. */
function pageActions(d, ctx) {
  const f = ctx.formats;
  const item = (inner, hint) => `${inner}${hint ? `<span class="pa-hint">${esc(hint)}</span>` : ""}`;
  const items = [];
  if (f.md) items.push(`<button type="button" class="pa-item js-only" data-copy-url="${esc(f.md)}">${item("Copy as Markdown", "As text, for a document or a chat")}</button>`);
  items.push(`<button type="button" class="pa-item js-only" data-copy="${esc(d.key)}">${item("Copy the identifier", d.key)}</button>`);
  for (const c of f.chats || []) items.push(`<a class="pa-item" href="${esc(c.href)}" target="_blank" rel="noopener">${item(`Ask ${esc(c.name)} about it`, `Opens ${c.name} with a link to this page`)}</a>`);
  const data = [["Markdown", f.md], ["Turtle", f.ttl], ["JSON-LD", f.jsonld], ["JSON", f.json]].filter(([, href]) => href);
  items.push(`<p class="pa-row"><span class="pa-label">As data</span> ${data.map(([k, href]) => `<a href="${esc(href)}">${k}</a>`).join(" · ")}</p>`);
  if (ctx.repo) {
    items.push(`<p class="pa-row"><span class="pa-label">On GitHub</span> <a href="${esc(ctx.repo.view)}" rel="noopener">The file</a> · `
      + `<a href="${esc(ctx.repo.history)}" rel="noopener">Its history</a> · <a href="${esc(ctx.repo.edit)}" rel="noopener">Edit it</a></p>`);
  }
  return `<details class="page-actions"><summary>Use this page</summary><div class="pa-menu">${items.join("")}</div></details>`;
}

/** "Other facts", folded: every statement no other part of the page shows, as name and values. */
export function moreHtml(d, ctx, { bare = false } = {}) {
  const { link, langAttr, lang } = kit(d, ctx);
  const value = (x) => (x.key ? link(x.key)
    : `<span${x.lang && x.lang !== lang ? langAttr(x.lang) : ""}>${esc(x.text)}</span>${x.type ? ` <span class="muted small">(${esc(x.type)})</span>` : ""}`);
  const n = d.more.reduce((s, m) => s + m.values.length, 0);
  const title = "Other facts";
  const facts = `<dl class="more-facts">${d.more.map((m) => `<dt title="${esc(m.prop)}">${esc(m.name)}</dt><dd>${m.values.map(value).join(", ")}</dd>`).join("")}</dl>`;
  if (bare) return `<h3>${title}</h3>${facts}`; // the editor's form: in its Technical details
  return `<details class="ref-fold more"><summary><h2>${title}</h2> <span class="muted small">${n}</span></summary>${facts}</details>`;
}

/** The articles about an entity (articles.js articlesFor, made into links by the caller), between how to use it and
 * reference: its main article, its lead shown and the rest folded (so the page works without JavaScript), under a
 * line that says it isn't part of the definition; then the other articles about it and those that mention it.
 * a: {main: {title, href, lead, rest, stale, lang, translations: [{title, href, lang, language}]}, about: [{title, href, summary}], mentions: [{title, href}], more}.
 * The article HTML is articles.js renderArticle's, safe by construction. */
export function articlesHtml(a) {
  const out = ['<section class="part part-articles" aria-labelledby="articles-head">'];
  const item = (x) => `<li>${x.href ? `<a href="${esc(x.href)}">${esc(x.title)}</a>` : esc(x.title)}${x.summary ? ` <span class="muted small">${esc(x.summary)}</span>` : ""}${x.stale ? ` <span class="chip stale" title="${esc(x.stale)}">may be out of date</span>` : ""}</li>`;
  if (a.main) {
    const m = a.main;
    out.push('<p class="part-head" id="articles-head">Article · not part of the definition</p>');
    out.push(`<div class="article-main"${m.lang ? ` lang="${esc(m.lang)}"` : ""}><h2>${esc(m.title)}</h2>`);
    if ((m.translations || []).length) out.push(`<p class="small" lang="en">Also in ${m.translations.map((x) => `${esc(x.language)}: ${x.href ? `<a href="${esc(x.href)}" lang="${esc(x.lang)}">${esc(x.title)}</a>` : esc(x.title)}`).join(" · ")}</p>`);
    if (m.stale) out.push(`<p class="notice warn small">May be out of date: ${esc(m.stale)}.</p>`);
    out.push(`<div class="article-body">${m.lead}</div>`);
    if (m.rest) out.push(`<details class="article-more"><summary>Show the whole article</summary><div class="article-body">${m.rest}</div></details>`);
    if (m.href) out.push(`<p class="small"><a href="${esc(m.href)}">Open the article as a page</a></p>`);
    out.push("</div>");
  } else out.push('<p class="part-head" id="articles-head">Articles</p>');
  if (a.about.length) out.push(`<h3>More about this</h3><ul class="refs">${a.about.map(item).join("")}</ul>`);
  if (a.mentions.length) {
    out.push(`<h3>Mentioned in</h3><ul class="refs">${a.mentions.map(item).join("")}</ul>`);
    if (a.more) out.push(`<p class="muted small">and ${esc(a.more)} more article${a.more === 1 ? "" : "s"}</p>`);
  }
  out.push("</section>");
  return out.join("\n");
}

/** Codes as "ROAD in Transport codes; R": each code, and the name of its system. */
function codesHtml(codes, systemName) {
  return codes.map((c) => `<code class="code">${esc(c.code)}</code>${c.system ? ` <span class="muted">in ${esc(systemName(c.system))}</span>` : ""}`).join("; ");
}

/** The way up from the broader classes into the foundation, folded: each step is a kind of the next. */
function waysHtml({ ways, foundation }, link) {
  if (!ways) return "";
  return `<details><summary>All the way up</summary>${ways.map((w) => `<p class="small">${w.map(link).join(" → ")}</p>`).join("")}<p class="muted small">Each is a kind of the next. Built on ${esc(foundation.join(" and "))}.</p></details>`;
}

/** What a class also is because of the rules, with the steps folded. */
function followsHtml(d, link) {
  if (!d.follows.length) return "";
  return '<p class="muted small">It follows from the rules that it is also:</p>'
    + `<ul class="refs">${d.follows.map((f) => `<li>${link(f.key)}<details class="small"><summary>Why</summary><ul>${f.why.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></details></li>`).join("")}</ul>`;
}

function classHtml(d, out, { V, link, links, list, parts, name, label, explain, formal, otherPlace }) {
  out.push(`<h2>Place in the ontology</h2><div class="grid3"><div><h3>Is a kind of${explain("Subclass of")}</h3>${list(d.superclasses, "A top class")}${followsHtml(d, link)}</div>`
    + `<div><h3>Kinds of ${esc(name(d.key))}</h3>${list(d.subclasses)}</div><div><h3>Never also${explain("Disjoint with")}</h3>${d.disjoint.length || !d.inheritedDisjoint.length ? list(d.disjoint) : ""}`
    + d.inheritedDisjoint.map((x) => `<p class="muted small">As every ${link(x.from)}:</p>${list(x.disjoint)}`).join("") + `</div></div>${otherPlace}${waysHtml(d, link)}`);
  for (const div of d.divisions) out.push(`<p>${label("Divided into", links(div))} <span class="muted small">(every ${esc(name(d.key))} is exactly one of these)</span></p>`);
  for (const k of d.keys) out.push(`<p>${label("Identified by", links(k), "Keys")} <span class="muted small">(no two have the same)</span></p>`);
  if (d.rules.length || d.equivalent.length || d.inheritedRules.length) {
    // "Only" is easily read as "at least one": explained at the first rule that has it.
    let said = false;
    const only = (ps) => {
      if (said || !ps.some((p) => typeof p === "string" && /: only( |$)/.test(p))) return "";
      said = true;
      return explain("At least one and only");
    };
    out.push(`<h2>Rules${explain("Rules")}</h2><p class="muted small">Every ${esc(name(d.key))} …</p><ul class="rules">`
      + d.rules.map((r) => `<li>${parts(r)}${only(r)}</li>`).join("")
      + d.equivalent.map((e) => `<li>is the same as${explain("Full definition")}: ${parts(e)}</li>`).join("") + "</ul>");
    for (const { from, rules } of d.inheritedRules) {
      out.push(`<h3 class="from">Rules from ${link(from)}</h3><ul class="rules">${rules.map((r) => `<li>${parts(r)}${only(r)}</li>`).join("")}</ul>`);
    }
  }
  out.push(formal);
  const rows = (ps) => ps.map((p) => `<tr><td>${link(p.key)}</td><td>${p.range.length ? p.range.map(parts).join(", ") : "anything"}</td></tr>`).join("");
  out.push("<h2>Properties</h2>");
  if (d.properties.length) out.push(`<table class="props"><thead><tr><th>Property</th><th>Value</th></tr></thead><tbody>${rows(d.properties)}</tbody></table>`);
  else if (!d.inheritedProperties.length) out.push('<p class="muted">No properties have this class as their domain.</p>');
  for (const { from, properties } of d.inheritedProperties) {
    out.push(`<h3 class="from">Properties from ${link(from)}</h3><table class="props"><thead><tr><th>Property</th><th>Value</th></tr></thead><tbody>${rows(properties)}</tbody></table>`);
  }
  const values = d.members.filter((m) => V.terms.has(m)), things = d.members.filter((m) => !V.terms.has(m));
  const columns = (keys) => `<ul class="columns">${keys.map((m) => `<li>${link(m)}</li>`).join("")}</ul>`;
  if (values.length || d.valuesUnder.length) {
    out.push(`<h2>Values</h2><p class="muted small">Terms that are members of this class${d.valuesUnder.length ? `: every term under ${links(d.valuesUnder)}` : ""}.</p>`
      + (values.length ? columns(values) : '<p class="muted">None yet.</p>'));
  }
  if (things.length) out.push(`<h2>Individuals</h2><p class="muted small">Named members of this class.</p>${columns(things)}`);
}

/** A group's members: in its order (numbered) or A to Z, each with its module and broader terms, so the reader sees
 * where each comes from; then the groups it is part of. */
function groupHtml(d, out, { V, link, links, label, moduleWord }) {
  out.push("<h2>Members</h2>");
  if (!d.members.length) out.push('<p class="muted">No members yet.</p>');
  else {
    const n = d.members.length;
    out.push(`<p class="muted small">${n} member${n === 1 ? "" : "s"}, ${d.ordered ? "in this order" : "A to Z"}.</p>`);
    const moduleTitle = (id) => (V.s.modules.find((m) => m.id === id) || {}).title || id || "";
    const row = (k, i) => {
      const t = V.terms.get(k), grp = V.groups.get(k);
      const status = t && t.status && t.status !== "approved" ? ` ${statusBadge(t.status)}` : "";
      const up = t ? t.broader.filter((b) => V.terms.has(b)) : NONE;
      const where = t ? (up.length ? up.map(link).join(", ") : '<span class="muted">a top term</span>')
        : grp ? '<span class="muted">a group</span>' : '<span class="muted">not in the vocabulary</span>';
      return `<tr>${d.ordered ? `<td>${i + 1}</td>` : ""}<td>${link(k)}${status}</td><td>${esc(moduleTitle((t || grp || {}).module))}</td><td>${where}</td></tr>`;
    };
    out.push(`<table class="props members"><thead><tr>${d.ordered ? "<th>Step</th>" : ""}<th>Member</th><th>${esc(moduleWord)}</th><th>Broader terms</th></tr></thead>`
      + `<tbody>${d.members.map(row).join("")}</tbody></table>`);
  }
  if (d.memberOf.length) out.push(`<p>${label("Part of", links(d.memberOf))}</p>`);
}

function individualHtml(d, out, { link, links, label }) {
  if (d.types.length) out.push(`<p>${label("Is a", links(d.types))}</p>`);
  if (d.sameAs.length) out.push(`<p>${label("Same as", links(d.sameAs))}</p>`);
  if (d.differentFrom.length) out.push(`<p>${label("Different from", links(d.differentFrom))}</p>`);
  if (d.values.length) {
    out.push(`<h2>Values</h2><table class="props"><tbody>${d.values.map((x) => `<tr><td>${link(x.prop)}</td><td>${x.value.key ? link(x.value.key) : esc(x.value.text)}</td></tr>`).join("")}</tbody></table>`);
  }
}

function propertyHtml(d, out, { link, links, parts, explain }) {
  const dd = (title, html, word) => `<dt>${esc(title)}${word ? explain(word) : ""}</dt><dd>${html}</dd>`;
  const rows = [
    dd(TITLES.domain, d.domain.length ? d.domain.map(parts).join(" and ") : "anything", "Domain"),
    dd(TITLES.range, d.range.length ? d.range.map(parts).join(" and ") : "anything", d.kind === "object" ? "Range" : ""),
    d.superproperties.length ? dd(TITLES.superproperty, links(d.superproperties)) : "",
    d.subproperties.length ? dd("Superproperty of", links(d.subproperties)) : "",
    d.inverse.length ? dd(TITLES.inverse, links(d.inverse)) : "",
    d.relationship ? dd("How many", `${esc(d.relationship.shape[0].toUpperCase() + d.relationship.shape.slice(1))}: ${esc(d.relationship.short)}`) : "",
    d.characteristics.length ? dd("Characteristics", esc(d.characteristics.join(", ")), d.characteristics.includes("functional") ? "Functional" : "") : "",
    d.same.length ? dd("Equivalent to", links(d.same)) : "",
    d.disjointProperties.length ? dd("Disjoint with", links(d.disjointProperties)) : "",
    ...d.chains.map((c, i) => `<dt>${i ? "" : "Property chain"}</dt><dd>${c.map(link).join(", then ")}</dd>`),
  ];
  out.push(`<h2>Use</h2><dl class="facts">${rows.join("")}</dl>`);
}

/** "History": what its history notes say (`notes`, as <li> items), then the latest changes to the item's file
 * and who made them. `changes`: [{date, message, author, co_authors?, url?, draft?}], newest first; `more`: a
 * link to all of them. */
export function historyHtml(changes, more = "", notes = "", { folded = false } = {}) {
  if (!changes.length && !notes) return "";
  if (folded) { // the entity page: folded to its heading, with when it last changed
    const last = changes.find((c) => c.date && !c.draft);
    const inner = historyHtml(changes, more, notes).replace(/^<section class="history"><h2>History<\/h2>/, "").replace(/<\/section>$/, "");
    return `<details class="ref-fold history"><summary><h2>History</h2>${last ? ` <span class="muted small">last changed ${esc(day(last.date))}</span>` : ""}</summary>${inner}</details>`;
  }
  const told = notes ? `<ul class="notes history-notes">${notes}</ul>` : "";
  if (!changes.length) return `<section class="history"><h2>History</h2>${told}</section>`;
  const people = new Map();
  for (const c of changes) for (const n of [c.author, ...(c.co_authors || [])]) if (n) people.set(n, (people.get(n) || 0) + 1);
  const names = [...people].sort((a, b) => b[1] - a[1] || a[0].toLowerCase().localeCompare(b[0].toLowerCase())).map((x) => x[0]);
  return `<section class="history"><h2>History</h2>${told}<ol class="history">${changes.slice(0, 5).map((c) => `<li><span class="muted small">${esc(day(c.date))}</span> `
    + `${c.url ? `<a href="${esc(c.url)}" rel="noopener">${esc(c.message)}</a>` : esc(c.message)}`
    + `${c.author ? ` <span class="muted small">· ${esc(c.author)}</span>` : ""}${c.draft ? ' <span class="badge">draft</span>' : ""}</li>`).join("")}</ol>`
    + `<p class="muted small">${names.length ? `Contributors: ${esc(names.join(", "))}. ` : ""}${more ? `<a href="${esc(more)}">All changes</a>` : ""}</p></section>`;
}

/** "3 March 2026" from an ISO date (as the website writes dates). */
export function day(iso) {
  const m = /^\d{4}-\d\d-\d\d/.exec(iso || "");
  return m ? dateWords(m[0]) : "";
}

/** prefix:name for an IRI, with the longest namespace that fits. */
export function curie(V, v) {
  const fit = Object.entries(V.s.prefixes || {}).filter(([, ns]) => v.startsWith(ns) && v.length > ns.length).sort((a, b) => b[1].length - a[1].length)[0];
  return fit ? `${fit[0]}:${v.slice(fit[1].length)}` : v;
}

// -- the page for machines ---------------------------------------------------------------------------

/** A summary sentence in words, with names for the entities in it. */
const sentence = (V, O, parts, lang) => parts.map((p) => (typeof p === "string" ? p : nameOf(V, O, p.key, lang))).join("");

/**
 * The page's data as JSON, for the site's API (<page>.json): what the page shows, with entities by their
 * IRI, the summary in words, and `page`, the page's address relative to the site.
 */
export function entityJson(d, { V, O, page = "", sourceName = null }) {
  const { key, summary, lang, narrowerCodes, ...rest } = d;
  const module = rest.module ? { id: rest.module.id, title: rest.module.title } : null;
  const names = (k) => nameOf(V, O, k, lang);
  if (rest.notConfusedWith) rest.notConfusedWith = rest.notConfusedWith.map((x) => ({ iri: x.key, name: names(x.key), from: x.from.map((f) => whereWords(f.field, names(f.iri))) }));
  if (rest.mentionedIn) rest.mentionedIn = rest.mentionedIn.map((m) => ({ iri: m.iri, name: names(m.iri), field: m.field }));
  if (rest.ways) rest.ways = rest.ways.map((w) => w.map((k) => ({ iri: k, name: names(k) })));
  if (rest.memberOf) rest.memberOf = rest.memberOf.map((k) => ({ iri: k, name: names(k) }));
  if (d.kind === "group") {
    const groupModule = (k) => (V.terms.get(k) || V.groups.get(k) || {}).module || null;
    rest.members = rest.members.map((k) => ({ iri: k, name: names(k), kind: V.terms.has(k) ? "term" : V.groups.has(k) ? "group" : null, module: groupModule(k) }));
  }
  if (rest.more) rest.more = rest.more.map((m) => ({ ...m, values: m.values.map((x) => (x.key ? { iri: x.key, name: names(x.key) } : x)) }));
  rest.experts = rest.experts.map((x) => x.handle);
  if (!rest.experts.length) delete rest.experts;
  for (const k of ["sources", "quotedFrom"]) if (rest[k]) rest[k] = sourcesJson(V, rest[k], sourceName);
  if (!rest.quotedFrom?.length) delete rest.quotedFrom;
  if (d.module && d.module.steward) rest.stewards = [d.module.steward];
  const where = [module ? module.title : "", ...(d.paths[0] || []).map(names)].filter(Boolean); // the website's hover cards
  return { iri: key, page, name: nameOf(V, O, key, lang), ...rest, module, where, summary: summary.map((s) => ({ aspect: s.aspect, text: sentence(V, O, s.parts, lang) })) };
}

/** A term's sources for others: of a restricted one only that it is one, so not its key or the place in it, which its address has.
 * `sourceName(iri)`: how a file that leaves the project names one (sourceout.js); without it, as the project does. */
function sourcesJson(V, sources, sourceName) {
  const restricted = (x) => x.words && sourceAt(V.s, x.url)?.record?.data.access === "restricted";
  const out = sources.filter((x) => !restricted(x)).map((x) => {
    const name = x.words && sourceName ? sourceName(x.url) : "";
    if (!name) return x;
    const { words: _here, ...rest } = x;
    return { ...rest, url: name };
  });
  const hidden = sources.find(restricted);
  return hidden ? [...out, { title: hidden.title }] : out;
}

/**
 * The page in plain text (Markdown), for llms-full.txt: name, kind, definition, the summary, other names and
 * what it is connected to, by name.
 */
export function entityText(d, { V, O, page = "" }) {
  const lang = d.lang;
  const name = (k) => nameOf(V, O, k, lang);
  const pick = (m) => m[lang] || m[V.s.defaultLanguage] || Object.values(m)[0] || "";
  const out = [`## ${name(d.key)}`, "", `${PAGE_KINDS[d.kind] || "Property"}${d.module ? ` in ${d.module.title}` : ""}${d.status ? `, ${d.status}` : ""}. ${page ? `Page: ${page}. ` : ""}IRI: <${d.key}>`];
  const all = (m, one) => m?.[lang] || m?.[V.s.defaultLanguage] || (one ? [one] : []);
  const definition = pick(d.definitions);
  if (definition) out.push("", ...all(d.allDefinitions, definition).flatMap((x, i) => (i ? ["", x] : [x])));
  const lines = d.summary.map((s) => sentence(V, O, s.parts, lang));
  for (const w of d.ways || []) lines.push(`All the way up, each a kind of the next: ${w.map(name).join(" → ")} (${d.foundation.join(" and ")}).`);
  const syns = d.synonyms[lang] || d.synonyms[V.s.defaultLanguage] || [];
  if (syns.length) lines.push(`Also called: ${syns.join(", ")}.`);
  if (d.codes && d.codes.length) lines.push(`${d.codes.length === 1 ? "Code" : "Codes"}: ${d.codes.map((c) => (c.system ? `${c.code} (${V.systemName(c.system, lang)})` : c.code)).join("; ")}.`);
  for (const x of d.usage[lang] || d.usage[V.s.defaultLanguage] || []) lines.push(`Usage: ${x.replace(/\s*\n\s*/g, " ")}`);
  const scope = pick(d.scope);
  if (scope) for (const x of all(d.allScopes, scope)) lines.push(`Scope: ${x}`);
  for (const x of d.examples.texts[lang] || d.examples.texts[V.s.defaultLanguage] || []) lines.push(`Example: ${x}`);
  const quoted = sourcesIn(d.quotedFrom || [], lang, V.s.defaultLanguage);
  if (quoted.length) lines.push(`Quoted from: ${quoted.map(sourceText).join("; ")}.`);
  const sources = sourcesIn(d.sources || [], lang, V.s.defaultLanguage);
  if (sources.length) lines.push(`${sources.length === 1 ? "Source" : "Sources"}: ${sources.map(sourceText).join("; ")}.`);
  for (const x of d.notes[lang] || d.notes[V.s.defaultLanguage] || []) lines.push(`Note: ${x.replace(/\s*\n\s*/g, " ")}`);
  for (const x of d.history[lang] || d.history[V.s.defaultLanguage] || []) lines.push(`History: ${x.replace(/\s*\n\s*/g, " ")}`);
  if (d.kind === "term" && d.memberOf && d.memberOf.length) lines.push(`Member of: ${d.memberOf.map(name).join(", ")}.`); // a group's summary says it
  for (const m of d.more || []) lines.push(`${m.name}: ${m.values.map((x) => (x.key ? name(x.key) : x.text.replace(/\s*\n\s*/g, " "))).join("; ")}`);
  const apart = [...d.nonExamples, ...(d.notConfusedWith || []).map((x) => x.key)];
  if (apart.length) lines.push(`Not to be confused with: ${apart.map(name).join(", ")}.`);
  const instead = (d.replacements || (d.replacedBy ? [d.replacedBy] : [])).map(name);
  if (d.deprecated) lines.push(`Deprecated${instead.length ? `; use ${orList(instead)} instead` : ""}.`);
  if (d.ai && d.ai.length) lines.push(...aiSentences(d.ai, { name, lang }));
  if (lines.length) out.push("", ...lines.map((x) => `- ${x}`));
  return out.join("\n") + "\n";
}
