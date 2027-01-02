// A source that was replaced (replaced_by), and what still rests on it: a term, a module or an article that names the old one
// and not the new one, unless somebody said that it goes by the old one on purpose (kept_for, in the old one's file). Pure,
// without the DOM; replacedview.js shows it.
//
//   replacedSources(V, O, index)       [{key, record, next, uses: [{name, kind, key | id, title, places, quoted}]}], only with uses
//   replacedItems(list, {me, modules}) the Inbox's items (inbox.js), one for each source, for those who look after some of it
//   renewed(V, key, from, to, places)  the changed files when an entity names `to` instead of `from`: [{path, text}]
//   renewedArticle(text, from, to, places)  the same of an article's text
import { schemeIri } from "./modules.js";
import { myModules } from "./inbox.js";
import { DEFINITION_TEXTS } from "./page.js";
import { Draft } from "./edits.js";
import { articleFileName, nameForSource, one, readRefs, replacementFor, sourceAt, sourceBase, sourceByKey, sourceIri, sourceUrl } from "./sourcefiles.js";
import { sameAddress, sourcesOf } from "./sources.js";
import { NS, iri } from "./turtle.js";

const RELATIONS = [NS.dcterms + "source", NS.cmnsav + "directSource"];
const spaces = (s) => s.replace(/\s+/g, " ").trim();

export function replacedSources(V, O, index = null) {
  if (!(V.s.sourceFiles || []).some((r) => one(r.data.replaced_by))) return [];
  const all = sourcesOf(V, O, index).sources, out = [];
  for (const s of all) {
    const record = s.key && sourceByKey(V.s, s.key), next = record && replacementFor(V.s, record);
    if (!next) continue;
    const newer = all.find((x) => x.key === next.key), named = new Set([...(newer?.modules || []), ...(newer?.entities || []).map((e) => e.key), ...(newer?.articles || []).map((a) => `article ${a.id}`)]);
    const uses = [
      ...s.modules.filter((id) => !named.has(id)).map((id) => ({ kind: "module", key: schemeIri(V.s, id), id, title: V.s.modules.find((m) => m.id === id)?.title || id, places: [], quoted: false, name: nameForSource(V.s, schemeIri(V.s, id)) })),
      ...s.entities.filter((e) => !named.has(e.key)).map((e) => ({ kind: "entity", key: e.key, id: "", title: e.name, places: e.places, quoted: e.quoted, name: nameForSource(V.s, e.key) })),
      ...s.articles.filter((a) => !named.has(`article ${a.id}`)).map((a) => ({ kind: "article", key: "", id: a.id, title: a.title, places: [], quoted: false, name: articleFileName(index, a.id) })),
    ].filter((u) => replacementFor(V.s, record, u.name));
    if (uses.length) out.push({ key: s.key, record, next, uses });
  }
  return out;
}

/** list: [{key, title, next (its title), uses: [{name, kind, module}]}]. For everybody when nobody looks after what rests on it, or
 * when the editor doesn't know who you are. */
export function replacedItems(list, { me = "", modules = [] } = {}) {
  const looked = new Set(myModules(me, modules)), stewarded = new Set(modules.filter((m) => m.steward).map((m) => m.id));
  const counted = (n, word) => (n ? `${n} ${word}${n === 1 ? "" : "s"}` : "");
  return list.map((r) => ({ ...r, mods: [...new Set(r.uses.map((u) => u.module))] })).filter((r) => !me || r.mods.some((m) => looked.has(m) || !stewarded.has(m))).map((r) => {
    const n = r.uses.length, articles = r.uses.filter((u) => u.kind === "article").length, own = modules.find((m) => looked.has(m.id) && r.mods.includes(m.id));
    return { key: `src:${r.key}`, title: `${r.title} was replaced by ${r.next}`, hash: `#replaced=${encodeURIComponent(r.key)}`,
      reason: `${[counted(n - articles, "definition"), counted(articles, "article")].filter(Boolean).join(" and ")} ${n === 1 ? "rests" : "rest"} on the old one. ${n === 1 ? "Does it" : "Do they"} still hold?${own ? ` (${own.title}, which you look after)` : ""}`,
      stamp: [r.next, ...r.uses.map((u) => u.name)].join("|"), created: "", over: false };
  });
}

/** The places in `from` that an entity or an article's text names: [place]. */
export const placesIn = (text, from) => [...new Set(refsIn(text).flat().filter((x) => x.key === from && x.place).map((x) => x.place))];

/** places: {place in the old one: place in the new one, or ""}; a place that isn't there stays as it was. */
const placed = (to, place, places) => { const p = places[place] ?? place; return `@${to}${p ? `, ${p}` : ""}`; };

export function renewed(V, key, from, to, places = {}) {
  const record = sourceByKey(V.s, from), url = record ? sourceUrl(record) : "", words = record ? [record.data.number, record.data.title].filter((x) => typeof x === "string").map((x) => spaces(x).toLowerCase()) : [];
  const web = (v) => /^https?:\/\//i.test(v);
  const names = (o) => { // the place in it when it names the old one, by its name, address, number or title; else null
    const at = o.t === "iri" ? sourceAt(V.s, o.v) : null;
    if (at) return at.key === from ? at.place : null;
    if (web(o.v.trim())) return url && sameAddress(o.v.trim()) === sameAddress(url) ? "" : null;
    return o.t === "lit" && !o.dt && words.includes(spaces(o.v).toLowerCase()) ? "" : null;
  };
  const draft = new Draft(V);
  for (const [path, f] of V.files) {
    if (f.error || !f.triples) continue;
    // a definition, note or example that is a thing of its own may have a source of its own
    const mine = new Set([`iri ${key}`, ...f.triples.filter(([s, p, o]) => s.v === key && DEFINITION_TEXTS.includes(p.v) && o.t !== "lit").map(([, , o]) => `${o.t} ${o.v}`)]);
    const seen = new Set();
    let changed = false;
    const out = f.triples.map((t) => {
      const [s, p, o] = t, place = RELATIONS.includes(p.v) && mine.has(`${s.t} ${s.v}`) ? names(o) : null;
      if (place === null) return t;
      changed = true;
      return [s, p, iri(sourceIri(V.s, placed(to, place, places)) || sourceBase(V.s) + to)];
    }).filter(([s, p, o]) => { // two ways to name the old one are one now
      if (!RELATIONS.includes(p.v)) return true;
      const same = `${s.t} ${s.v} ${p.v} ${o.t} ${o.v} ${o.lang || ""}`;
      return !seen.has(same) && seen.add(same);
    });
    if (changed) draft.set(path, out);
  }
  return draft.changes();
}

/** An article's text with `to(refs)` for the inside of each [@source], outside code; null: it stays. */
function mapRefs(text, to) {
  const lines = text.split("\n"), out = [];
  let run = [], fence = "";
  const flush = () => {
    if (!run.length) return;
    out.push(run.join("\n").split(/((?<!`)(`+)(?!`)[\s\S]*?(?<!`)\2(?!`))/).filter((x, i) => i % 3 !== 2)
      .map((x, i) => (i % 2 ? x : x.replace(/(?<!\\)\[((?:[^[\]\\]|\\.)*)\](?![[(])/g, (all, inner) => { const refs = readRefs(inner), now = refs && to(refs); return now ? `[${now}]` : all; }))).join(""));
    run = [];
  };
  for (const line of lines) {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (!fence && !f) { run.push(line); continue; }
    flush();
    if (!fence) fence = f[1];
    else if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !line.trim().slice(f[1].length).trim()) fence = "";
    out.push(line);
  }
  flush();
  return out.join("\n");
}
function refsIn(text) {
  const out = [];
  mapRefs(text, (refs) => { out.push(refs); return null; });
  return out;
}

export function renewedArticle(text, from, to, places = {}) {
  return mapRefs(text, (refs) => {
    if (!refs.some((x) => x.key === from)) return null;
    return [...new Set(refs.map((x) => (x.key === from ? placed(to, x.place, places) : placed(x.key, x.place, {}))))].join("; ");
  });
}

/** The paragraphs of an article's text that name `from`. */
export const paragraphsWith = (text, from) => text.split(/\n\s*\n/).filter((p) => refsIn(p).flat().some((x) => x.key === from)).map(spaces);
