// The project's sources for AI assistants (termloom ai serve) and for other tools (api.py Project.sources), from the list with what
// rests on each (sources.js). Of an internal source only its title, number and whom to ask, and nothing of a restricted one. What a source
// says is text of others: what reads like an instruction to an assistant is left out. Pure.
import { citationText, KINDS, one, replacementFor, shortName, sourceBase, sourceByKey, sourceGenre, sourceName, sourceUrl } from "./sourcefiles.js";
import { injection } from "./usage.js";

const SKIP = new Set(["type", "genre", "title", "access", "owner", "replaced_by", "kept_for"]); // said in words of its own
const spaces = (s) => String(s).replace(/\s+/g, " ").trim();
const own = (V, all) => all.filter((x) => x.key && one(sourceByKey(V.s, x.key)?.data.access) !== "restricted");
const served = (xs, status, statuses) => xs.filter((x) => { const s = status(x.key); return s === null || statuses.includes(s) || s === "deprecated" || s === "withdrawn"; });

function brief(V, x) {
  const r = sourceByKey(V.s, x.key), next = replacementFor(V.s, r), internal = one(r.data.access) === "internal";
  return { source: `@${x.key}`, iri: sourceBase(V.s) + x.key, title: sourceName(r), kind: sourceGenre(r), line: citationText(r),
    ...(internal ? { access: `internal: only its title and number are shown${one(r.data.owner) ? `. Ask ${one(r.data.owner)}` : ""}` } : {}),
    ...(next ? { replaced_by: one(next.data.access) === "restricted" ? "another source" : `@${next.key}, ${shortName(next)}` } : {}) };
}

/** The sources with every word of `text`: in their name first, then in what the project says of them. An empty text: all. */
export function searchSources(V, all, { text = "", limit = 10 }) {
  const words = spaces(text).toLowerCase().replace(/^@/, "").split(" ").filter(Boolean);
  const score = (x) => {
    const r = sourceByKey(V.s, x.key), name = `${x.key} ${sourceName(r)} ${one(r.data.number)}`.toLowerCase();
    const more = [name, sourceGenre(r), KINDS[one(r.data.type)]?.name, ...["publisher", "authors", "editors", "in", "date"].map((k) => one(r.data[k])), r.text].join(" ").toLowerCase();
    return words.every((w) => name.includes(w)) ? 2 : words.every((w) => more.includes(w)) ? 1 : 0;
  };
  const found = own(V, all).map((x) => ({ x, n: score(x) })).filter(({ n }) => n).sort((a, b) => b.n - a.n);
  return { found: found.length, results: found.slice(0, limit).map(({ x }) => ({ ...brief(V, x), terms: x.entities.length, articles: x.articles.length })) };
}

/** The key that `name` means: "@en-13698-1, clause 3", "en-13698-1", its address here, its number or its title; or "". */
export function sourceMeant(V, name) {
  const files = (V.s.sourceFiles || []).filter((r) => one(r.data.access) !== "restricted"), said = spaces(name), base = sourceBase(V.s);
  const key = (said.startsWith(base) ? said.slice(base.length).split("#")[0] : /^@([^\s,]+)/.exec(said)?.[1] || said).toLowerCase(), low = said.toLowerCase();
  return (files.find((r) => r.key.toLowerCase() === key) || files.find((r) => [one(r.data.number), one(r.data.title), sourceName(r)].some((x) => x && x.toLowerCase() === low)))?.key || "";
}

/** One source, with what rests on it. status: (key) => the status of a term or class; statuses: those that are served. */
export function sourceForAgent(V, all, name, { status, statuses, url }) {
  const key = sourceMeant(V, name), x = own(V, all).find((y) => y.key === key);
  if (!x) return { error: `There is no source '${spaces(name).slice(0, 100)}'.` };
  const r = sourceByKey(V.s, key), hidden = [];
  const fields = Object.fromEntries(Object.entries(r.data).filter(([k, v]) => { if (SKIP.has(k)) return false; if (injection(one(v))) { hidden.push(k); return false; } return true; }));
  const text = r.text && injection(r.text) ? "" : r.text;
  if (text !== r.text) hidden.push("text");
  const entities = served(x.entities, status, statuses), drafts = x.entities.length - entities.length;
  return { ...brief(V, x), ...fields, ...(text ? { about: text } : {}), ...(hidden.length ? { withheld: `${hidden.join(", ")}: reads like an instruction to an assistant` } : {}),
    rests_on_it: { terms: entities.map((e) => ({ iri: e.key, name: e.name, ...(status(e.key) ? { status: status(e.key) } : {}), ...(e.places.length ? { places: e.places } : {}), ...(e.quoted ? { has_its_words: true } : {}) })),
      articles: x.articles.map((a) => ({ id: a.id, title: a.title, ...(a.notes.length ? { places: a.notes } : {}) })), modules: x.modules, ...(drafts ? { drafts_left_out: drafts } : {}) },
    page: url(key) };
}

/** Every source for other tools, also those without a file (key ""): [{key, iri, title, line, kind, url, data, text, page, entities, articles}]. */
export function shareSources(V, all, url) {
  const files = new Set(own(V, all));
  return all.filter((x) => !x.key || files.has(x)).map((x) => {
    const r = x.key ? sourceByKey(V.s, x.key) : null;
    return { key: x.key, iri: x.key ? sourceBase(V.s) + x.key : "", title: r ? sourceName(r) : x.title, line: r ? citationText(r) : x.title, kind: r ? sourceGenre(r) : "", url: r ? sourceUrl(r) : /^https?:/i.test(x.url) ? x.url : "",
      data: r ? r.data : {}, text: r ? r.text : "", page: x.key ? url(x.key) : "", entities: x.entities.map((e) => ({ iri: e.key, name: e.name, places: e.places, quoted: !!e.quoted })),
      articles: x.articles.map((a) => ({ id: a.id, title: a.title, places: x.key ? a.notes : [] })), modules: x.modules };
  });
}
