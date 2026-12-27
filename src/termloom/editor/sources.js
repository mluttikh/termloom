// What the vocabulary rests on: the sources that its terms (dcterms:source), its articles (footnotes) and ontology.yaml
// (`sources`) name, each once, with everything that names it. Nobody keeps this list: it is read from what is there.
// Pure, without the DOM, like articles.js.

import { DEFINITION_TEXTS, nameOf, shortUrl, sourcesIn } from "./page.js";
import { NS, compareStrings } from "./turtle.js";

const SOURCE = NS.dcterms + "source";
const WEB = /^https?:\/\/[^\s/]/i;

/** The same for every way to write one web address: with http or https, www. or not, a / at the end, a place on the page. */
export function sameAddress(url) {
  const [rest, place = ""] = url.split(/#(.*)/s);
  const [, host, path] = /^https?:\/\/(?:www\.|dx\.(?=doi\.org))?([^/?]*)(.*)$/is.exec(rest) || ["", "", rest];
  const route = /^[!/]/.test(place) ? `#${place}` : ""; // a website that keeps its pages after the #
  return host.toLowerCase() + path.replace(/\/+$/, "") + route;
}

const words = (text) => text.replace(/\s+/g, " ").trim();
const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** The most used of some texts; of those used as often, the first. */
function mostUsed(texts) {
  const n = new Map();
  for (const t of texts) n.set(t, (n.get(t) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || compareStrings(a[0], b[0]))[0]?.[0] || "";
}

/** Every source: {sources: [{title, url ("" for one in words), whole (ontology.yaml names it), modules: [id], entities: [{key, name}],
 * articles: [{id, title, lang, notes: [the footnote's words]}]}], notes: [{text, articles}]}. The whole vocabulary's come first, then the
 * most used. `notes` are the footnotes without a web address: a source in words, or a remark; only a person can tell.
 * index: indexArticles, or null; credits: ontology.yaml's sources. */
export function sourcesOf(V, O, index = null, credits = []) {
  const found = new Map(), remarks = new Map();
  const at = (map, id, url = "") => {
    if (!map.has(id)) map.set(id, { url, names: [], whole: false, modules: new Set(), entities: new Map(), articles: new Map() });
    return map.get(id);
  };
  const add = ({ url, text }) => {
    const x = url ? at(found, sameAddress(url), url) : at(found, `text ${words(text).toLowerCase()}`);
    if (text) x.names.push(words(text));
    return x;
  };
  for (const c of credits) {
    const x = add({ url: c.url || "", text: c.title || "" });
    x.whole = true;
    if (c.title) x.given = c.title; // the name the vocabulary gives it goes before a footnote's
  }
  const said = (s) => O.g.objects(s, SOURCE).filter((o) => o.t === "iri" || (o.t === "lit" && !o.dt && words(o.v)))
    .map((o) => (o.t === "iri" || WEB.test(o.v) ? { url: o.v.trim() } : { text: o.v, lang: o.lang || "" }));
  const shown = (s) => sourcesIn(said(s), V.s.defaultLanguage, V.s.defaultLanguage);
  for (const m of V.s.modules || []) for (const x of shown({ t: "iri", v: V.s.baseIri + m.id })) add(x).modules.add(m.id);
  for (const key of [...V.terms.keys(), ...V.groups.keys(), ...O.items.keys()]) {
    const s = { t: "iri", v: key };
    // a definition, note or example that is a thing of its own may have a source of its own (page.js entity)
    const own = DEFINITION_TEXTS.flatMap((p) => O.g.objects(s, p)).filter((o) => o.t !== "lit").flatMap(shown);
    for (const x of [...shown(s), ...own]) add(x).entities.set(key, nameOf(V, O, key));
  }
  for (const a of index ? index.articles : []) {
    for (const { text, links } of a.footnotes) {
      const web = links.filter((l) => WEB.test(l.url));
      const named = web.length ? web.map((l) => add({ url: l.url, text: WEB.test(l.text) ? "" : l.text }))
        : [found.get(`text ${words(text).toLowerCase()}`) || at(remarks, words(text))]; // the words of a term's source: that source
      for (const x of new Set(named)) {
        if (!x.articles.has(a.id)) x.articles.set(a.id, { id: a.id, title: a.title, lang: a.lang, notes: [] });
        const { notes } = x.articles.get(a.id);
        if (!notes.includes(words(text))) notes.push(words(text));
      }
    }
  }
  const byName = (x, y) => compareStrings((x.name || x.title).toLowerCase(), (y.name || y.title).toLowerCase());
  const articles = (x) => [...x.articles.values()].sort(byName);
  const sources = [...found.values()].map((x) => ({ title: x.given || sentence(mostUsed(x.names)) || shortUrl(x.url), url: x.url, whole: x.whole, modules: [...x.modules],
    entities: [...x.entities].map(([key, name]) => ({ key, name })).sort(byName), articles: articles(x) }));
  const uses = (x) => x.modules.length + x.entities.length + x.articles.length;
  sources.sort((x, y) => Number(y.whole) - Number(x.whole) || uses(y) - uses(x) || byName(x, y));
  return { sources, notes: [...remarks].map(([text, x]) => ({ text, articles: articles(x) })).sort((x, y) => compareStrings(x.text, y.text)) };
}
