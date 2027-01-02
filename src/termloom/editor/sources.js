// What the vocabulary rests on: the sources that its terms (dcterms:source, cmns-av:directSource), its articles (footnotes and
// [@references]) and ontology.yaml (`sources`) name, each once, with everything that names it. Nobody keeps this list: it is read
// from what is there. A source with a file of its own (sources/<key>.md) is there too, also when nothing names it yet; what
// names it by its address or number belongs to it.
// Pure, without the DOM, like articles.js.

import { schemeIri } from "./modules.js";
import { DEFINITION_TEXTS, nameOf, shortUrl, sourcesIn } from "./page.js";
import { citation, sourceAt, sourceBase, sourceName, sourceRead, sourceUrl } from "./sourcefiles.js";
import { NS, compareStrings } from "./turtle.js";

const SOURCE = NS.dcterms + "source", QUOTED = NS.cmnsav + "directSource";
const WEB = /^https?:\/\/[^\s/]/i;

/** The same for every way to write one web address: with http or https, www. or not, a / at the end, a place on the page. */
export function sameAddress(url) {
  const [rest, place = ""] = url.split(/#(.*)/s);
  const [, host, path] = /^https?:\/\/(?:www\.|dx\.(?=doi\.org))?([^/?]*)(.*)$/is.exec(rest) || ["", "", rest];
  const route = /^[!/]/.test(place) ? `#${place}` : ""; // a website that keeps its pages after the #
  return host.toLowerCase() + path.replace(/\/+$/, "") + route;
}

/** The same for each way to write an address. One with a place on the page says more than the source does, so it is only itself. */
export const addressKey = (url) => (url.includes("#") ? url : sameAddress(url));

const words = (text) => text.replace(/\s+/g, " ").trim();
const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** The most used of some texts; of those used as often, the first. */
function mostUsed(texts) {
  const n = new Map();
  for (const t of texts) n.set(t, (n.get(t) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || compareStrings(a[0], b[0]))[0]?.[0] || "";
}

/** Every source: {sources: [{key (of its file, or "": it has none), title, line: {before, title, after} (of its file), url ("" for one
 * in words), whole (ontology.yaml names it), modules: [id], entities: [{key, name, places, quoted: whether it has the source's words}],
 * articles: [{id, title, lang, notes: [the footnote's words, or the place in the source]}]}], notes: [{text, articles}]}. The whole vocabulary's come first, then the
 * most used. `notes` are the footnotes without a web address: a source in words, or a remark; only a person can tell.
 * index: indexArticles, or null; credits: ontology.yaml's sources. */
export function sourcesOf(V, O, index = null, credits = []) {
  const found = new Map(), remarks = new Map(), alias = new Map();
  const at = (map, id, url = "") => {
    if (alias.has(id)) id = alias.get(id);
    if (!map.has(id)) map.set(id, { url, names: [], whole: false, modules: new Set(), entities: new Map(), articles: new Map() });
    return map.get(id);
  };
  // The sources with a file: also found by the address and the number or title that they give themselves.
  for (const record of V.s.sourceFiles || []) {
    const id = `file ${record.key}`, url = sourceUrl(record), inWords = [record.data.number, record.data.title].filter((x) => typeof x === "string");
    Object.assign(at(found, id, url), { record, given: sourceName(record) });
    if (record.data.access === "restricted") continue; // its title says nothing
    for (const x of [...(url ? [sameAddress(url)] : []), ...inWords.map((w) => `text ${words(w).toLowerCase()}`)]) if (!alias.has(x)) alias.set(x, id);
  }
  /** @param {{url?: string, text?: string}} o */
  const add = ({ url, text }) => {
    const own = url ? sourceAt(V.s, url) : null;
    if (own) {
      const x = at(found, `file ${own.key}`);
      x.given ||= `@${own.key}`; // there is no such file: validate says so
      return x;
    }
    const x = url ? at(found, sameAddress(url), url) : at(found, `text ${words(text).toLowerCase()}`);
    if (text) x.names.push(words(text));
    return x;
  };
  for (const c of credits) {
    const x = add({ url: c.url || "", text: c.title || "" });
    x.whole = true;
    if (c.title && !x.record) x.given = c.title; // the name the vocabulary gives it goes before a footnote's
  }
  const said = (s, property) => O.g.objects(s, property).filter((o) => o.t === "iri" || (o.t === "lit" && !o.dt && words(o.v)))
    .map((o) => (o.t === "iri" || WEB.test(o.v) ? { url: o.v.trim() } : { text: o.v, lang: o.lang || "" }));
  const shown = (s) => [QUOTED, SOURCE].flatMap((p) => sourcesIn(said(s, p), V.s.defaultLanguage, V.s.defaultLanguage).map((x) => ({ ...x, quoted: p === QUOTED })));
  for (const m of V.s.modules || []) for (const x of shown({ t: "iri", v: schemeIri(V.s, m) })) add(x).modules.add(m.id);
  for (const key of [...V.terms.keys(), ...V.groups.keys(), ...O.items.keys()]) {
    const s = { t: "iri", v: key };
    // a definition, note or example that is a thing of its own may have a source of its own (page.js entity)
    const own = DEFINITION_TEXTS.flatMap((p) => O.g.objects(s, p)).filter((o) => o.t !== "lit").flatMap(shown);
    for (const x of [...shown(s), ...own]) {
      const { entities } = add(x), place = x.url ? sourceAt(V.s, x.url)?.place : "";
      const e = entities.get(key) || entities.set(key, { key, name: nameOf(V, O, key), places: [], quoted: false }).get(key);
      e.quoted ||= x.quoted;
      if (place && !e.places.includes(place)) e.places.push(place);
    }
  }
  for (const a of index ? index.articles : []) {
    const names = (x, note) => {
      if (!x.articles.has(a.id)) x.articles.set(a.id, { id: a.id, title: a.title, lang: a.lang, notes: [] });
      const { notes } = x.articles.get(a.id);
      if (note && !notes.includes(note)) notes.push(note);
    };
    for (const { text, links, refs = [] } of a.footnotes) {
      for (const { key, place } of refs) names(add({ url: sourceBase(V.s) + key }), place);
      if (refs.length && !links.length) continue; // what else it says is about them
      const web = links.filter((l) => WEB.test(l.url));
      const named = web.length ? web.map((l) => add({ url: l.url, text: WEB.test(l.text) ? "" : l.text }))
        : [found.get(alias.get(`text ${words(text).toLowerCase()}`) || `text ${words(text).toLowerCase()}`) || at(remarks, words(text))]; // the words of a term's source: that source
      for (const x of new Set(named)) names(x, words(text));
    }
  }
  const byName = (x, y) => compareStrings((x.name || x.title).toLowerCase(), (y.name || y.title).toLowerCase());
  const articles = (x) => [...x.articles.values()].sort(byName);
  // of a restricted source, nor where in it
  const placed = (x, notes) => (x.record?.data.access === "restricted" ? [] : notes);
  const sources = [...found.values()].map((x) => ({ key: x.record?.key || "", read: x.record ? sourceRead(x.record) : x.url, line: x.record ? citation(x.record, V.s.defaultLanguage) : null, title: x.given || sentence(mostUsed(x.names)) || shortUrl(x.url), url: x.url, whole: x.whole, modules: [...x.modules],
    entities: [...x.entities.values()].map((e) => ({ ...e, places: placed(x, e.places) })).sort(byName), articles: articles(x).map((a) => ({ ...a, notes: placed(x, a.notes) })) }));
  const uses = (x) => x.modules.length + x.entities.length + x.articles.length;
  sources.sort((x, y) => Number(y.whole) - Number(x.whole) || uses(y) - uses(x) || byName(x, y));
  return { sources, notes: [...remarks].map(([text, x]) => ({ text, articles: articles(x) })).sort((x, y) => compareStrings(x.text, y.text)) };
}

/** The sources with a file, by title: {mine: those that the module, its terms or its articles name, others}. sources: sourcesOf's;
 * moduleOf: (the key of a term, class or group, or null, and the id of an article) => its module. */
export function sourcesFor(module, files, sources, moduleOf) {
  const here = new Set(sources.filter((s) => s.modules.includes(module) || s.entities.some((e) => moduleOf(e.key) === module) || s.articles.some((a) => moduleOf(null, a.id) === module)).map((s) => s.key));
  const sorted = [...files].sort((a, b) => compareStrings(sourceName(a).toLowerCase(), sourceName(b).toLowerCase()));
  return { mine: sorted.filter((r) => here.has(r.key)), others: sorted.filter((r) => !here.has(r.key)) };
}
