// The project's sources (sources/<key>.md) in the editor: the list with what rests on each, the form of one, and making one
// while a term is open. The lists and pages have what others may see of a source (S.sourceFiles, as shownSource gives it); the
// form reads the file itself.

import { articleHash, moduleOf, X } from "./articleparts.js";
import { ConflictError } from "./backends.js";
import { load } from "./loading.js";
import { go, hashOfSource, mayChange, pageHash, renderTree } from "./nav.js";
import { closeButton, dialog, helpLink, plural, renderMessage } from "./parts.js";
import { nothingToSave, refreshChanges, saveButtons, saveThen } from "./saving.js";
import { sourceProblems } from "./sourcechecks.js";
import { findSources, FITS, GUESSED, KEY, newKey, PEOPLE, readSource, shownSource, UNNAMED, writeSource } from "./sourceedit.js";
import { citation, citationText, KINDS, one, replacementFor, shortName, SOURCE_FIELDS, sourceByKey, sourceGenre, sourceName, sourceRead } from "./sourcefiles.js";
import { fill, lookUp, recognise } from "./sourcelookup.js";
import { sourcesFor, sourcesOf } from "./sources.js";
import { B, canWrite, changed, lastHash, moduleTitle, O, S, setState, V } from "./state.js";
import { compareStrings } from "./turtle.js";
import { $, failed, h, toast } from "./ui.js";

const FIELDS = {
  genre: ["Kind, in your own words", "Such as handbook or policy. Leave it empty when the kind above says enough."],
  number: ["Number", "What people know it by, such as EN 13698-1:2003, SOP-22 or CHG0031337."],
  version: ["Version or edition", "The one that you used."],
  language: ["Language", "The language it is written in, such as en or nl."],
  authors: ["Authors", "One on each line. Write a person as Jansen, Ann."],
  editors: ["Editors", "One on each line. Write a person as Jansen, Ann."],
  publisher: ["Published by", "The organisation that brought it out."],
  date: ["Date", "2026, 2026-12 or 2026-12-27. 2019/ means since 2019."],
  url: ["Web address", "Where to read or find it."],
  doi: ["DOI", "Such as 10.1000/182."],
  isbn: ["ISBN", ""],
  issn: ["ISSN", ""],
  in: ["Part of", "The journal, book, website or system that it is in."],
  volume: ["Volume", ""],
  issue: ["Issue", ""],
  pages: ["Pages", "Where it is in the journal or book."],
  place: ["Place", "Where it was or is: a town, a building, a shared drive."],
  archived: ["Saved copy", "The address of a copy that stays the same, for a page that can change."],
  accessed: ["Day you read it", "Such as 2026-12-27. Good to know for a page that can change."],
  quote: ["Quote", "The words that matter, exactly as they are there. The link opens the page at these words, and termloom sources --check looks whether they are still there."],
  owner: ["Whom to ask", "Better a role or a team than a person, such as the warehouse team: it still answers when somebody leaves."],
  replaced_by: ["Replaced by", "The name of the source that came in its place."],
};
const LABELS = { type: "Kind", title: "Title" };
const ACCESS = [
  ["public", "Everybody", "Readers of the website see everything you fill in here."],
  ["internal", "Only people in our organisation", "Others see its kind, its title, its number and whom to ask. They don't see the address or the rest."],
  ["restricted", "Only a few people", "Others see only “A restricted source”."],
];

// -- the project's sources -------------------------------------------------------------------------------------------------

/** Keep a source's file as it is now, or null when it is gone: lists, pages and checks follow. */
export function setSource(path, text) {
  const key = path.split("/").pop().replace(/\.md$/, "");
  const others = (S.sourceFiles || []).filter((x) => x.key !== key);
  S.sourceFiles = text === null ? others : [...others, shownSource(readSource(path, text))].sort((a, b) => compareStrings(a.key, b.key));
  setState({ checksRun: null });
}
const used = () => sourcesOf(V, O, X.on ? X.index : null).sources;
const taken = () => new Set((S.sourceFiles || []).map((x) => x.key.toLowerCase()));

/** What rests on a source, as a list of links; null when nothing does. */
function restsOn(s) {
  const place = (xs) => (xs.length ? h("span", { class: "muted small" }, ` ${xs.join("; ")}`) : null);
  const items = [...s.modules.map((id) => h("li", {}, h("a", { href: `#module=${encodeURIComponent(id)}` }, `Module ${S.modules.find((m) => m.id === id)?.title || id}`))),
    ...s.entities.map((e) => h("li", {}, h("a", { href: `#${pageHash(e.key)}` }, e.name), e.quoted ? h("span", { class: "muted small" }, " has its words") : null, place(e.places))),
    ...s.articles.map((a) => h("li", {}, h("a", { href: articleHash(a.id) }, a.title), h("span", { class: "muted small" }, s.key && a.notes.length ? ` article, ${a.notes.join("; ")}` : " article")))];
  return items.length ? h("ul", { class: "ed-source-uses" }, items) : null;
}
const count = (s) => {
  const n = s.entities.length + s.modules.length, parts = [n ? plural(n, "definition") : "", s.articles.length ? plural(s.articles.length, "article") : ""].filter(Boolean);
  return parts.length ? parts.join(" and ") : "nothing names it yet";
};

/** The sidebar's rows: the sources that the module's terms and articles name, then the others; or the search hits.
 * @returns {any[]} */
export function sourceRows(module, query) {
  const files = S.sourceFiles || [], q = query.trim(), first = canWrite ? { label: "Add the first", href: "#newsource=" } : null;
  const row = (r) => ({ kind: "source", v: `source:${r.key}`, key: r.key, title: sourceName(r), sub: sourceGenre(r), replaced: !!replacementFor(S, r), changed: changed.has(`sources/${r.key}.md`), depth: 0 });
  if (q) {
    const hits = findSources(files, q, 200);
    return hits.length ? hits.map(row) : [{ note: "No sources found.", action: canWrite ? { label: `Add "${q}"`, href: `#newsource=${encodeURIComponent(q)}` } : null }];
  }
  const all = used(), loose = all.filter((s) => !s.key).length;
  const { mine, others } = sourcesFor(module, files, all, (key, article) => (key ? (V.terms.get(key) || V.groups.get(key) || O.items.get(key))?.module
    : moduleOf(X.index.articles.find((a) => a.id === article))));
  return [...(!files.length ? [{ note: "No sources yet.", action: first }] : [{ head: `Used in ${moduleTitle(module)}` }, ...(mine.length ? mine.map(row) : [{ note: "None yet." }])]),
    ...(others.length ? [{ head: "Other sources" }, ...others.map(row)] : []),
    ...(loose ? [{ note: `${loose} without a file.`, action: { label: loose === 1 ? "Show it" : "Show them", href: `#sources=${encodeURIComponent(module)}` } }] : [])];
}
/** The row of the source that is open, as the sidebar marks it. */
export const openSourceRow = () => { const m = /^(?:source|replaced)=([^&]+)/.exec(lastHash || ""); return m ? `source:${decodeURIComponent(m[1])}` : null; };
export function drawSourceRow(r, current) {
  const cls = [current ? "current" : "", r.changed ? "changed" : ""].join(" ").trim() || null;
  return h("div", { class: "ed-row", role: "treeitem", "aria-level": "1", "aria-selected": String(current), style: "padding-left: 16px" },
    h("a", { href: hashOfSource(r.key), class: cls, title: `${r.title} (${r.sub})` }, r.title),
    r.replaced ? h("span", { class: "ed-stale", title: "A newer source came in its place" }, "replaced") : null);
}

/** Every source, the most used first, and those that terms and articles name without a file. */
export function renderSources() {
  renderTree();
  const all = used(), own = all.filter((s) => s.key && s.line), loose = all.filter((s) => !s.key);
  const row = (s) => {
    const record = sourceByKey(S, s.key);
    return h("li", { class: "ed-source" }, record ? h("a", { href: hashOfSource(s.key) }, s.line.title) : h("strong", {}, s.title),
      h("small", { class: "muted" }, ` ${[record && sourceGenre(record), record && replacementFor(S, record) && `replaced by ${shortName(replacementFor(S, record))}`, count(s)].filter(Boolean).join(" · ")}`),
      record ? null : [s.url && s.title !== s.url ? h("small", { class: "ed-source-url muted" }, s.url) : null,
        canWrite ? h("button", { class: "ed-btn link", type: "button", "aria-label": `Give ${s.title} a file`, onclick: () => go(`newsource=${encodeURIComponent(s.url || s.title)}`) }, "Give it a file") : null]);
  };
  const list = (rows, label) => h("ul", { class: "ed-source-list", "aria-label": label }, rows.map(row));
  const box = h("div", {}, list(own, "Sources"));
  const looseBox = h("div", {}, list(loose, "Sources without a file"));
  const filter = h("input", { type: "search", class: "ed-input", placeholder: "Filter the sources…", "aria-label": "Filter the sources", oninput: (e) => {
    const q = e.target.value.trim().toLowerCase();
    for (const li of [...box.querySelectorAll(".ed-source"), ...looseBox.querySelectorAll(".ed-source")]) li.hidden = !!q && !li.textContent.toLowerCase().includes(q);
  } });
  $("#ed-content").replaceChildren(h("div", { class: "ed-form ed-sources-page" },
    h("h1", {}, "Sources", helpLink("Sources")),
    h("p", { class: "ed-sub" }, "What definitions and articles rest on: standards, books and web pages, but also procedures, meetings and what somebody knows."),
    canWrite ? h("p", {}, h("button", { class: "ed-btn primary", type: "button", onclick: () => go("newsource=") }, "+ New source")) : null,
    own.length + loose.length > 8 ? filter : null,
    own.length ? box : h("p", { class: "muted" }, loose.length ? "No source has a file of its own yet." : "No sources yet. Start with the standard, contract or web page that most of your definitions come from."),
    loose.length ? [h("h2", {}, "Without a file"),
      h("p", { class: "ed-hint" }, "Terms or articles name these by their address or title. Give one a file when more than one uses it, or when readers should know more about it. What names it now then belongs to it."), looseBox] : null));
}

// -- filling in from a DOI, ISBN or web address ---------------------------------------------------------------------------------

const today = () => { const d = new Date(), two = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
const WHERE = { doi: "doi.org", isbn: "openlibrary.org" };

/** The first fields of a new source, from what somebody typed: an address, a DOI, an ISBN or a title. */
function startOf(from) {
  const what = recognise(from) || { url: "" };
  return what.url ? { type: "webpage", url: what.url } : what.doi ? { type: "paper", doi: what.doi } : what.isbn ? { type: "book", isbn: what.isbn } : { type: "document", ...(from ? { title: from } : {}) };
}

/** The box that fills in a source, when the project allows it. get: the fields now; free: () => those that nobody chose;
 * put: (fields) => shows them in the form. */
function lookUpBox({ get, free, put }) {
  if (!S.lookups?.sources) return null;
  const now = get();
  const input = h("input", { class: "ed-input", name: "lookup", spellcheck: "false", autocomplete: "off", value: one(now.doi) || one(now.isbn) || one(now.url), placeholder: "10.1000/182, 978-… or https://…",
    oninput: () => { said.replaceChildren(); sends(); }, onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); ask(); } } });
  const button = h("button", { class: "ed-btn", type: "button", onclick: () => ask() }, "Look it up");
  const hint = h("span", { class: "ed-hint" }), said = h("div", { class: "ed-lookup-said", role: "status" });
  const sends = () => {
    const what = recognise(input.value), k = what && Object.keys(what)[0];
    hint.textContent = k === "url" ? (B?.readPage ? "Look it up opens this page and reads its title and date." : "The editor on the website can't read other web pages.") : WHERE[k] ? `Look it up sends this ${k.toUpperCase()} to ${WHERE[k]}.` : "Then termloom can fill in the title and more. It asks only when you click.";
  };
  const show = (k, v) => (k === "type" ? KINDS[v]?.name || v : lines(v).split("\n").join("; "));
  async function ask() {
    const what = recognise(input.value);
    if (!what) { said.replaceChildren("This is no web address, DOI or ISBN."); return; }
    if (!what.wrong) { put({ type: get().type, ...fill(typed(), startOf(input.value.trim()), [...free(), ...Object.keys(what)]).data }); auto = {}; }
    button.disabled = true;
    said.replaceChildren("Looking it up…");
    try {
      const { from, data } = await lookUp(what, { readPage: B?.readPage ? (url) => B.readPage(url) : null, today: today() });
      if (!input.isConnected) return; // somebody went on
      const r = fill(get(), data, [...free(), ...Object.keys(what)]);
      auto = Object.fromEntries(Object.keys(data).filter((k) => one(r.data[k]) === one(data[k])).map((k) => [k, one(data[k])]));
      const kept = r.other.filter((k) => k !== "genre");
      put(r.data);
      said.replaceChildren(`Filled in from ${from === "The page" ? "the page" : from}. Is it right? Check it before you save.`, kept.length ? h("ul", {}, kept.map((k) => {
        const li = h("li", {}, `${LABELS[k] || FIELDS[k][0]}: ${from === "The page" ? "the page" : from} says “${show(k, data[k])}”. `, h("button", { class: "ed-btn link small", type: "button", onclick: () => { put({ ...get(), [k]: data[k] }); li.remove(); } }, "Use that"));
        return li;
      })) : "");
    } catch (e) { said.replaceChildren(e.github || e.message); } finally { button.disabled = false; }
  }
  sends();
  let auto = {}; // what an earlier look filled in and nobody changed: it goes when somebody looks up another source
  const typed = () => Object.fromEntries(Object.entries(get()).filter(([k, v]) => !(k in auto) || one(v) !== auto[k]));
  return h("div", { class: "ed-field ed-lookup" }, h("label", {}, h("span", {}, "Web address, DOI or ISBN"), hint, input), button, said);
}

// -- the form ---------------------------------------------------------------------------------------------------------------

const lines = (v) => [].concat(v ?? []).join("\n");

/** The form of the source `key`, or of a new one (null); from: the address or title that a new one starts with. */
export async function openSource(key, from = "") {
  renderTree();
  const at = location.hash, isNew = key === null, path = isNew ? "" : `sources/${key}.md`;
  const shown = isNew ? null : sourceByKey(S, key);
  if (!isNew && !shown) return renderMessage("Source not found", `There is no source "${key}".`);
  let file = null;
  if (!isNew && B) {
    $("#ed-content").replaceChildren(h("p", { class: "muted", "aria-busy": "true" }, "Loading…"));
    try { file = await B.read(path); } catch (e) { if (location.hash === at) { renderMessage("This source couldn't be opened", ""); failed("Could not open the source", e); } return; }
    if (location.hash !== at) return;
    if (!file) return renderMessage("Source not found", `There is no file ${path}.`);
  }
  const text = file ? file.text : "";
  const source = file ? readSource(path, text) : isNew ? { key: "", path, data: {}, text: "", unread: [], error: "" } : { ...shown, path, unread: [], error: "" };
  if (source.error) return renderMessage(key, `The form can't show ${path}: ${source.error}. Repair the file first.`);
  if (isNew) Object.assign(source.data, startOf(from));
  drawForm({ source, text, sha: file ? file.sha : null, isNew, readOnly: !canWrite || (!isNew && !file) });
}

function drawForm({ source, text, sha, isNew, readOnly }) {
  const data = { ...source.data };
  let chosen = false; // whether somebody chose the kind
  const form = { data, body: source.text, key: source.key };
  const before = JSON.stringify([data, form.body]);
  let touched = false, attempted = false; // whether somebody typed the name of the file; and pressed Save
  let everybody = null; // whether the repository is public, once GitHub said so
  if (!readOnly && B.isPublic) B.isPublic().then((x) => { everybody = x; showState(); });
  const guess = { type: text.includes(GUESSED), title: text.includes(UNNAMED) };
  const status = h("span", { class: "ed-status", role: "status" });
  const saveBtn = h("button", { class: "ed-btn primary", type: "submit" }, isNew ? "Add source" : "Save");
  const state = { group: true, form, dirty: false, readOnly, saveBtn, statusEl: status, subject: () => (isNew ? "the new source" : `the source "${one(data.title) || source.key}"`), save: () => save() };
  setState({ editor: state });
  const name = () => one(data.title) || (isNew ? "New source" : source.key);
  const heading = h("h1", {}, name());
  const problems = h("ul", { class: "ed-problems", "aria-live": "polite" });
  const preview = h("p", { class: "ed-source-line" });
  const record = () => ({ key: form.key || "x", path: source.path, data: Object.fromEntries(Object.entries(data).filter(([, v]) => one(v))), text: form.body, unread: source.unread, error: "" });

  const found = () => [...sourceProblems({ files: [record()], publicRepository: everybody, others: (S.sourceFiles || []).map((x) => x.key) }).filter((p) => isNew ? !/nothing can name it/.test(p.message) : true)
      .map((p) => ({ level: p.severity, message: p.message.replace(/^Source "[^"]*": ./, (x) => x.slice(-1).toUpperCase()) })),
    ...(isNew && !KEY.test(form.key) ? [{ level: "error", message: "Its short name can have only letters without accents, digits, - and _." }] : []),
    ...(isNew && taken().has(form.key.toLowerCase()) ? [{ level: "error", message: `There is already a source @${form.key}.` }] : [])];
  const showState = () => {
    if (isNew && !touched) { form.key = one(data.title) || one(data.number) || one(data.url) ? newKey({ number: one(data.number), title: one(data.title), url: one(data.url) }, taken()) : ""; if (keyBox) keyBox.value = form.key; }
    heading.textContent = name();
    problems.replaceChildren(...found().filter((p) => attempted || p.level !== "error").map((p) => h("li", { class: p.level }, p.message)));
    const seen = shownSource(record()), c = citation(one(data.title) ? seen : { ...seen, data: { ...seen.data, title: seen.data.title || "…" } }, S.defaultLanguage), href = sourceRead(seen);
    preview.replaceChildren(c.before ? `${c.before}, ` : "", href ? h("a", { href, target: "_blank", rel: "noopener" }, c.title) : h("cite", {}, c.title), c.after ? `, ${c.after}` : "");
  };
  const changed = () => {
    state.dirty = JSON.stringify([data, form.body]) !== before;
    status.textContent = state.dirty ? "Unsaved changes" : "";
    showState();
  };
  const set = (k, v) => { if (one(v)) data[k] = v; else delete data[k]; changed(); };

  const field = (label, hint, control, k = null) => h("label", { class: "ed-field", dataset: k ? { field: k } : null }, h("span", {}, label), hint ? h("span", { class: "ed-hint" }, hint) : null, control);
  const box = (k) => {
    const [label, hint] = FIELDS[k], v = data[k];
    if (source.unread.includes(k)) return field(label, "It is written in a way that this form can't show. It stays as it is in the file.", h("input", { class: "ed-input", disabled: true, name: k }), k);
    if (PEOPLE.includes(k)) {
      return field(label, hint, h("textarea", { class: "ed-input", rows: 2, name: k, disabled: readOnly, oninput: (e) => { // one name stays a text, as somebody wrote it
        const xs = e.target.value.split("\n").map((x) => x.trim()).filter(Boolean);
        set(k, xs.length === 1 && !Array.isArray(source.data[k]) ? xs[0] : xs);
      } }, lines(v)), k);
    }
    const genres = k === "genre" ? h("datalist", { id: "ed-source-genres" }, KINDS[data.type]?.genres.map((g) => h("option", { value: g }))) : k === "replaced_by" ? h("datalist", { id: "ed-source-keys" }, (S.sourceFiles || []).filter((x) => x.key !== source.key).map((x) => h("option", { value: x.key }, one(x.data.title)))) : null;
    return h("div", { class: "ed-field", dataset: { field: k } }, field(label, hint, h("input", { class: "ed-input", name: k, disabled: readOnly, spellcheck: "false", list: genres ? genres.id : null, value: one(v),
      oninput: (e) => set(k, e.target.value.trim()) })), genres,
      k === "replaced_by" && !readOnly && !v ? h("button", { class: "ed-btn link small", type: "button", onclick: () => quickSource("", (key) => put({ ...data, replaced_by: key }), Object.fromEntries(["type", "genre", "title", "publisher", "in", "language"].filter((x) => x in data).map((x) => [x, data[x]]))) }, "+ New source for the newer one") : null);
  };
  // The fields that fit the kind, and those with something in them; the others wait behind a button.
  const boxes = h("div", {}), open = new Set();
  const drawFields = () => {
    const fits = FITS[data.type] || [];
    const all = SOURCE_FIELDS.filter((k) => FIELDS[k] && !["genre", "owner"].includes(k));
    const now = [...fits, ...all.filter((k) => !fits.includes(k) && (one(data[k]) || source.unread.includes(k) || open.has(k)))];
    const rest = all.filter((k) => !now.includes(k));
    boxes.replaceChildren(box("genre"), ...now.map(box), !readOnly && rest.length ? h("div", { class: "ed-source-more" }, h("span", { class: "muted small" }, "Add: "),
      rest.map((k) => h("button", { class: "ed-btn link small", type: "button", onclick: () => { open.add(k); drawFields(); boxes.querySelector(`[name=${k}]`)?.focus(); } }, FIELDS[k][0]))) : "");
  };
  const kind = h("select", { class: "ed-input", name: "type", disabled: readOnly, onchange: (e) => { chosen = true; data.type = e.target.value; drawFields(); changed(); } },
    [...(data.type in KINDS ? [] : [[one(data.type), { name: one(data.type) || "Choose one" }]]), ...Object.entries(KINDS)].map((/** @type {[string, {name: string}]} */ [k, x]) => h("option", { value: k, selected: k === data.type }, x.name)));
  const titleBox = h("input", { class: "ed-input", name: "title", disabled: readOnly || source.unread.includes("title"), value: one(data.title), oninput: (e) => set("title", e.target.value.trim()) });
  const keyBox = isNew ? h("input", { class: "ed-input", name: "key", spellcheck: "false", value: form.key, oninput: (e) => { touched = true; form.key = e.target.value.trim(); changed(); } }) : null;
  // Replaces the fields in the form, except those that only the file can show.
  const put = (next) => {
    for (const k of SOURCE_FIELDS) if (!source.unread.includes(k)) { if (one(next[k])) data[k] = next[k]; else delete data[k]; }
    kind.value = data.type;
    titleBox.value = one(data.title);
    drawFields();
    changed();
  };
  const lookup = readOnly ? null : lookUpBox({ get: () => data, put, free: () => [...((isNew || guess.type) && !chosen ? ["type"] : []), ...(guess.title && data.title === source.data.title ? ["title"] : [])] });
  const access = one(data.access) || "public";
  const who = h("fieldset", { class: "ed-field ed-source-access", disabled: readOnly || source.unread.includes("access") }, h("legend", {}, "Who may see it"),
    ACCESS.map(([k, label, means]) => h("label", { class: "ed-check" }, h("input", { type: "radio", name: "access", value: k, checked: k === access,
      onchange: () => { if (k === "public" && !source.data.access) set("access", ""); else set("access", k); } }), ` ${label}`, h("span", { class: "ed-hint" }, means))));

  async function save() {
    attempted = true;
    showState();
    if (found().some((p) => p.level === "error")) { problems.scrollIntoView({ block: "center" }); return; }
    const now = writeSource(text, record().data, form.body);
    if (!isNew && now === text) { state.dirty = false; return nothingToSave(); }
    const path = isNew ? `sources/${form.key}.md` : source.path;
    saveBtn.disabled = true;
    status.textContent = "Saving…";
    try {
      if (isNew && await B.read(path)) throw new ConflictError(`There is already a file ${path}.`);
      await B.commit([{ path, text: now, sha }], `${isNew ? "Add" : "Change"} source "${one(data.title)}"`);
      setSource(path, now);
      state.dirty = false;
      await refreshChanges();
      const left = !isNew && one(data.replaced_by) !== one(source.data.replaced_by) && (await load("replaced")).leftOn(source.key);
      if (left) { toast(`Saved. ${plural(left, "thing")} still ${left === 1 ? "rests" : "rest"} on it: do they hold?`.replace("1 thing still rests on it: do they hold?", "One thing still rests on it: does it hold?")); return go(`replaced=${encodeURIComponent(source.key)}`); }
      toast(isNew ? `Added the source "${one(data.title)}". Name it as @${form.key}.` : `Saved "${one(data.title)}".`);
      go(hashOfSource(form.key).slice(1));
    } catch (e) {
      saveBtn.disabled = false;
      status.textContent = "";
      failed("Could not save", e);
    }
  }

  const uses = isNew ? null : used().find((s) => s.key === source.key);
  const list = uses && restsOn(uses);
  drawFields();
  const hidden = !isNew && !B && access !== "public"; // on the website, without a sign-in
  $("#ed-content").replaceChildren(h("form", { class: "ed-form ed-source-form", onsubmit: (e) => { e.preventDefault(); saveThen(save); } },
    h("p", { class: "kind" }, h("a", { href: "#sources" }, "Sources")),
    heading,
    hidden ? h("p", { class: "muted" }, "This is what everybody may see of it. Sign in to see the rest.") : null,
    h("section", { class: "ed-section" }, h("h2", {}, "What it is"), lookup,
      field("Kind", guess.type ? "termloom guessed this from the address. Is it right? Then save." : "The one that fits best.", kind, "type"),
      field("Title", guess.title ? "Nobody has written its title yet." : "As it calls itself. For what somebody told you: what it was about.", titleBox, "title"),
      isNew ? field("Short name", "What people type to name it, after an @. It can't be changed here later.", keyBox, "key") : null,
      boxes),
    h("section", { class: "ed-section" }, h("h2", {}, "Who may see it"), who, box("owner"),
      h("p", { class: "ed-hint" }, "The file itself stays readable for everybody who can read the project's files. So don't write a secret in it."),
      h("h3", {}, "What others see"), preview),
    h("section", { class: "ed-section" }, h("h2", {}, "About it"),
      field("What it is, or why it matters", "Only when the title doesn't say enough. Not required.", h("textarea", { class: "ed-input", rows: 3, name: "body", disabled: readOnly, oninput: (e) => { form.body = e.target.value.trim(); changed(); } }, form.body))),
    isNew ? null : howToUse(shownSource(source)),
    isNew ? null : h("section", { class: "ed-section" }, h("h2", {}, "What rests on it"), list && replacementFor(S, sourceByKey(S, source.key)) ? h("p", {}, h("a", { href: `#replaced=${encodeURIComponent(source.key)}` }, "Look whether it still holds"), " now that there is a newer source.") : null, list || h("p", { class: "muted" }, "No term or article names it yet.")),
    problems,
    readOnly ? h("p", { class: "muted" }, B ? "You can't change this source here." : "Sign in to change it.")
      : h("div", { class: "ed-actions" }, saveButtons(saveBtn, save),
        h("button", { class: "ed-btn", type: "button", onclick: () => { state.dirty = false; go("sources"); } }, "Cancel"), status,
        isNew ? null : h("button", { class: "ed-btn link danger", type: "button", onclick: () => askDelete(source, sha, uses) }, "Delete source…"))));
  showState();
  if (isNew) (one(data.title) ? kind : lookup?.querySelector("input") || titleBox).focus();
}

/** A place in a source of this kind, for an example. */
const PLACES = { law: "article 5", standard: "clause 3.1", document: "section 2", webpage: "section Introduction", dataset: "column weight", software: "file README", system: "screen Orders", ticket: "comment 3", message: "second paragraph",
  meeting: "point 4", media: "minute 4:30", talk: "slide 12", person: "question 2", other: "" };

/** Where to click to name it, and one example: what you write and what a reader then sees. `record`: as others see it. */
function howToUse(record) {
  const type = one(record.data.type), place = PLACES[type] ?? "page 12", closed = one(record.data.access) === "restricted"; // of a restricted one nobody sees the place
  const row = (name, ...what) => [h("dt", {}, name), h("dd", {}, ...what)];
  return h("section", { class: "ed-section ed-source-use" }, h("h2", {}, "How to use it", helpLink("Using a source")),
    h("p", {}, "Let a definition or an article say that it rests on this source:"),
    h("ul", {},
      h("li", {}, h("strong", {}, "On a term: "), "edit the term, and choose this source below the definition, at ", h("em", {}, "Source"), " or ", h("em", {}, "Quoted from"), "."),
      h("li", {}, h("strong", {}, "In an article: "), "click ", h("em", {}, "Source"), " in the toolbar, and choose it there.")),
    h("p", {}, "Both also ask where in the source a reader has to look. You may leave that empty."),
    h("div", { class: "ed-source-example" },
      h("p", {}, h("strong", {}, "Example. "), place ? ["Suppose you fill in ", h("em", {}, place), " as the place:"] : "In an article:"),
      h("dl", {}, row("The text of the article gets", h("code", {}, `[@${record.key}${place && `, ${place}`}]`)),
        row("A reader sees in the footnote", citationText(record) + (place && !closed ? `, ${place}` : "")))));
}

/** Delete a source, after asking. One that is named stays: the names would lead nowhere. */
function askDelete(source, sha, uses) {
  const title = one(source.data.title) || source.key;
  const n = uses ? uses.modules.length + uses.entities.length + uses.articles.length : 0;
  if (n) {
    return dialog(h("h2", {}, `“${title}” is still used`), h("p", {}, `${count(uses)} ${n === 1 ? "rests" : "rest"} on it. Change ${n === 1 ? "that" : "those"} first. Is there a newer one? Then keep this source, and fill in Replaced by.`),
      restsOn(uses), h("div", { class: "ed-actions" }, closeButton("Close")));
  }
  const del = h("button", { class: "ed-btn primary danger", type: "button", onclick: async () => {
    del.disabled = true;
    try {
      await B.commit([{ path: source.path, text: null, sha }], `Delete source "${title}"`);
      setSource(source.path, null);
      $("#ed-dialog").close();
      setState({ editor: null });
      await refreshChanges();
      toast(`Deleted the source "${title}".`);
      go("sources");
    } catch (e) { $("#ed-dialog").close(); failed("Could not delete", e); }
  } }, "Delete source");
  dialog(h("h2", {}, `Delete the source “${title}”?`), h("p", {}, "No term or article names it."), h("div", { class: "ed-actions" }, del, closeButton()));
}

/** Make a source while a term is open, with only what is required; its page has the rest. onAdded: (key) => …; older: what a
 * newer edition has from the one that it replaces, and then its number and date are asked too. */
export function quickSource(from, onAdded, older = null) {
  if (!mayChange()) return;
  const data = { title: "", url: "", ...startOf(from), ...older };
  let chosen = !!older; // whether somebody chose the kind
  const input = (k, label, hint) => h("label", { class: "ed-field" }, h("span", {}, label), hint ? h("span", { class: "ed-hint" }, hint) : null,
    h("input", { class: "ed-input", name: k, value: data[k] || "", oninput: (e) => { data[k] = e.target.value.trim(); } }));
  const more = h("p", { class: "ed-hint" });
  const wrong = h("p", { class: "ed-field-msg error", role: "alert", hidden: true });
  const add = h("button", { class: "ed-btn primary", type: "submit" }, "Add source");
  const save = async () => {
    const given = Object.fromEntries(Object.entries(data).filter(([, v]) => one(v))), key = newKey(given, taken()), path = `sources/${key}.md`;
    const problem = sourceProblems({ files: [{ key, path, data: given, text: "" }] }).find((p) => p.severity === "error");
    if (problem) { wrong.textContent = problem.message.replace(/^Source "[^"]*": ./, (x) => x.slice(-1).toUpperCase()); wrong.hidden = false; return; }
    add.disabled = true;
    try {
      if (await B.read(path)) throw new ConflictError(`There is already a file ${path}.`);
      const text = writeSource("", given, "");
      await B.commit([{ path, text, sha: null }], `Add source "${data.title}"`);
      setSource(path, text);
      $("#ed-dialog").close();
      onAdded(key);
      toast(`Added the source "${one(data.title)}".`);
      await refreshChanges();
    } catch (e) { add.disabled = false; wrong.textContent = e.message; wrong.hidden = false; }
  };
  // What the panel has no box for is said on a line; it is in the file, and on the source's page.
  const put = (next) => {
    for (const k of SOURCE_FIELDS) if (one(next[k])) data[k] = next[k]; else delete data[k];
    const boxes = ["type", "title", "url", ...(older ? ["number", "version", "date"] : [])];
    for (const k of boxes) dlg.querySelector(`[name=${k}]`).value = one(data[k]);
    const rest = Object.keys(data).filter((k) => FIELDS[k] && !boxes.includes(k) && one(data[k]));
    more.textContent = rest.map((k) => `${FIELDS[k][0]}: ${lines(data[k]).split("\n").join("; ")}`).join(" · ");
  };
  const dlg = dialog(h("form", { onsubmit: (e) => { e.preventDefault(); save(); } }, h("h2", {}, "New source"),
    h("p", { class: "muted" }, "Only what is needed now. You can add more later, under Sources."),
    lookUpBox({ get: () => data, put, free: () => (chosen ? [] : ["type"]) }),
    h("label", { class: "ed-field" }, h("span", {}, "Kind"), h("select", { class: "ed-input", name: "type", onchange: (e) => { chosen = true; data.type = e.target.value; } }, Object.entries(KINDS).map(([k, x]) => h("option", { value: k, selected: k === data.type }, x.name)))),
    input("title", "Title", ""), older ? ["number", "version", "date"].map((k) => input(k, ...FIELDS[k])) : null, input("url", "Web address", "If it has one."), more, wrong,
    h("div", { class: "ed-actions" }, add, closeButton())));
  put({ ...data });
  dlg.querySelector(`[name=${older ? "number" : data.title ? "type" : "title"}]`).focus();
}

/** A proposal's sources, in words (reviewroomview.js): [{path, before, after: text or null}]. */
export function sourcesChanged(list) {
  return list.map(({ path, before, after }) => {
    const [was, now] = [before, after].map((t) => (t === null ? null : readSource(path, t))), x = now || was, name = `“${one(x.data.title) || x.key}”`;
    if (!was || !now) return `${now ? "New" : "Deleted"}: ${name}${now ? ` (${[sourceGenre(now), one(now.data.url), one(now.data.access)].filter(Boolean).join(", ")})` : ""}`;
    const diff = [...new Set([...Object.keys(was.data), ...Object.keys(now.data)])].filter((k) => lines(was.data[k]) !== lines(now.data[k]))
      .map((k) => `${k === "type" ? "Kind" : k === "title" ? "Title" : k === "access" ? "Who may see it" : FIELDS[k]?.[0] || k}: ${one(was.data[k]) || "(nothing)"} → ${one(now.data[k]) || "(nothing)"}`);
    return `${name}: ${[...diff, ...(was.text !== now.text ? ["its text changed"] : [])].join("; ") || "only its layout"}`;
  });
}
