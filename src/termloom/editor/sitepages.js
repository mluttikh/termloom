// The website's entity pages, made with the editor's own page (page.js) when the site is built: termloom
// build calls load() once with the project, then render() for the pages, a few hundred at a time (engine.py).

import { Vocabulary } from "./model.js";
import { Ontology } from "./ontology.js";
import { entity, pageHtml } from "./page.js";

let V = null, O = null, urls = {};

/** Load the project: the editor's settings, its files {path: text}, the external ontologies (external.json)
 * and each entity's page {key: "c/pallet.html"}. Returns the files the editor's parser can't read. */
export function load({ settings, files, external, urls: pageUrls }) {
  V = new Vocabulary(settings, files);
  O = new Ontology(V);
  O.setExternal(external);
  urls = pageUrls;
  return { unreadable: [...V.files].filter(([, f]) => f.error).map(([path]) => path) };
}

/** Forget the project (after the last render), so its memory can be given back. */
export function unload() {
  V = O = null;
  urls = {};
}

/** The <article> of each page, or null for a key that isn't a term, class, property or individual.
 * pages: [{key, history, repo, file, slots}], as pageHtml takes them. Pages are one folder deep (c/, o/, i/). */
export function render({ pages }) {
  const href = (k) => (urls[k] ? `../${urls[k]}` : null);
  return pages.map((p) => {
    const d = entity(V, O, p.key);
    if (!d) return null;
    return pageHtml(d, {
      V, O, href,
      home: { href: "../index.html", label: "Home" },
      moduleHref: (m) => `../m/${m.id}.html${d.kind === "term" ? "" : "#classes"}`,
      history: p.history || [], historyMore: p.repo ? p.repo.history : "",
      repo: p.repo || null, file: p.file || "", source: V.files.get(d.path)?.text || "", slots: p.slots || {},
    });
  });
}
