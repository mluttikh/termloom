// The spreadsheet round trip in the editor: export a module's terms to Excel or CSV, and import a changed
// sheet back as one change. `termloom sheet export` and `sheet import` run this too (spreadsheet.py,
// forpython.js); the files themselves are read and written by workbook.js here, and by spreadsheet.py there. One row
// per term; importing changes only the cells that differ from the term as it is now, keeps everything the sheet
// doesn't show, adds rows without an existing identifier as new terms, and never deletes. `_version` holds a checksum
// of the exported row, so a term changed after the export isn't overwritten by an old row.

import { NS, compareStrings } from "./turtle.js";
import { LINK_KINDS, slugify } from "./model.js";
import { FIELDS as ALL_FIELDS, changed, propertyOf } from "./fields.js";
import { Edits } from "./edits.js";
import { handle as expertHandle, iriOf as expertIri } from "./experts.js";
import { sourceWords } from "./sourcefiles.js";
import { NOTATION, codesFrom, codesCell, parseCodes, systemRefs, systemResolver } from "./codes.js";

export const VERSION = "_version";
const SEP = "; ";
const SPLIT = /\s*[;|]\s*/;
const SKOS = (n) => NS.skos + n;
const STATUS = NS.adms + "status";
const REPLACED_BY = NS.dcterms + "isReplacedBy";
const SEE_ALSO = NS.rdfs + "seeAlso";
const CONTACT = NS.dcat + "contactPoint";

const COLUMNS = ALL_FIELDS.filter((f) => f.sheet);
const byColumn = (fields, value) => Object.fromEntries(fields.map((f) => [f.sheet.column, value(f)]));
const withCell = (cell) => byColumn(COLUMNS.filter((f) => f.sheet.cell === cell), propertyOf);
export const FIELDS = byColumn(COLUMNS, (f) => [f.sheet.help, !f.sheet.extra]);
const TRANSLATED = COLUMNS.filter((f) => f.sheet.translated).map((f) => f.sheet.column);
const ALIASES = Object.fromEntries(COLUMNS.flatMap((f) => (f.sheet.aliases || []).map((a) => [a, f.sheet.column])));
const LIST_FIELDS = new Set(["synonyms", "search_names", "codes", "broader", "related", "see_also"]);
// Columns of links to other vocabularies.
const MATCH_PROPS = byColumn(COLUMNS.filter((f) => f.properties && propertyOf(f) in LINK_KINDS && propertyOf(f) !== SEE_ALSO), propertyOf);
const NAME_PROPS = withCell("names");
// Columns of texts, one per line in the cell.
const LINE_PROPS = withCell("lines");
const TEXT_PROPS = withCell("text");
export const FIELD_WORDS = byColumn(COLUMNS, changed);

/** A short checksum (32-bit FNV-1a of the UTF-8 bytes, 8 hex digits). Written out: V8 on its own
 * has no TextEncoder. */
export function fnv1a(text) {
  let h = 0x811c9dc5;
  const add = (b) => { h = Math.imul(h ^ b, 0x01000193) >>> 0; };
  for (const ch of text.toWellFormed()) {
    const c = ch.codePointAt(0);
    if (c < 0x80) add(c);
    else {
      if (c < 0x800) add(0xc0 | c >> 6);
      else {
        if (c < 0x10000) add(0xe0 | c >> 12);
        else { add(0xf0 | c >> 18); add(0x80 | c >> 12 & 63); }
        add(0x80 | c >> 6 & 63);
      }
      add(0x80 | c & 63);
    }
  }
  return h.toString(16).padStart(8, "0");
}

const items = (value) => (value || "").split(SPLIT).filter(Boolean);
const USAGE_NOTE = NS.cmnsav + "usageNote";
const OPTIONAL = ["codes", "usage_rules", "experts", "search_names", "note", "history_note", "editorial_note", "sources", "quoted_from", "groups", ...Object.keys(MATCH_PROPS)]; // columns left out of the checksum while empty (added after the first sheets)
const OPTIONAL_TRANSLATED = ["scope_note", "examples", "usage_rules"]; // the same, for the column in another language (scope_note@nl)
const RARELY_TRANSLATED = ["examples", "usage_rules"]; // examples@nl is in the sheet only when a term has one
/** A usage rule on one line of its cell, and the rules in a cell: one per line, in order, each once. */
const oneLine = (text) => text.split(/\s+/).filter(Boolean).join(" ");
const SOURCE_COLUMNS = { quoted_from: NS.cmnsav + "directSource", sources: NS.dcterms + "source" };
const rules = (value) => [...new Set((value || "").split(/\r?\n|\r/).filter((x) => x.trim()).map(oneLine))];
const sorted = (xs) => [...xs].sort(compareStrings);

export function allColumns(S) {
  return [...Object.keys(FIELDS), ...S.languages.filter((l) => l !== S.defaultLanguage).flatMap((l) => TRANSLATED.map((f) => `${f}@${l}`))];
}

/** The vocabulary's terms as the sheet shows them. */
export class SheetTerms {
  constructor(V) {
    this.V = V;
    this.S = V.s;
    this.lang = V.s.defaultLanguage;
    // The text columns whose texts are one per line: those the rules for terms allow several of in a language.
    this.lines = new Set([["definition", "definitions"], ["scope_note", "scopeNotes"]].filter(([, f]) => !V.rules[f].single).map(([k]) => k));
    const groups = new Map();
    for (const t of V.terms.values()) {
      const k = this.name(t.iri).toLowerCase();
      groups.set(k, [...(groups.get(k) || []), t.iri]);
    }
    this.uniqueNames = new Map([...groups].filter(([, v]) => v.length === 1).map(([k, v]) => [k, v[0]]));
    this.systems = V.codeSystems();
    this.systemRefs = systemRefs(this.systems, this.lang);
    this.resolveSystem = systemResolver(this.systems, this.S);
    // Groups of terms (groups.js): the words a cell may name a group by,
    const lower = (x) => x.toLowerCase();
    const byName = new Map();
    for (const x of V.groups.values()) if (!V.terms.has(x.iri)) byName.set(lower(V.groupName(x.iri)), [...(byName.get(lower(V.groupName(x.iri))) || []), x.iri]);
    this.groupNames = new Map([...byName].filter(([, v]) => v.length === 1).map(([k, v]) => [k, v[0]]));
    this.groupRefs = new Map(this.groupNames);
    const curie = (v) => (v.startsWith(this.S.baseIri) && this.S.prefix ? `${this.S.prefix}:${v.slice(this.S.baseIri.length)}` : v);
    for (const x of V.groups.values()) if (!V.terms.has(x.iri)) for (const k of [this.id(x.iri), curie(x.iri), x.iri]) this.groupRefs.set(lower(k), x.iri);
  }

  /** A group as a cell names it: its name, or its identifier when two groups share the name. */
  groupRef(x) {
    const name = this.V.groupName(x);
    return this.groupNames.get(name.toLowerCase()) === x ? name : this.id(x);
  }

  /** The groups a cell names ({ want: [IRI] }), or the first word that names none ({ bad }). */
  groupSet(value) {
    const want = [];
    for (const item of items(value)) {
      const x = this.groupRefs.get(item.toLowerCase());
      if (!x) return { want: [], bad: item };
      if (!want.includes(x)) want.push(x);
    }
    return { want, bad: "" };
  }

  codes(c) {
    return codesFrom(this.triples(c).filter(([, p]) => p.v === NOTATION).map(([, , o]) => o));
  }

  triples(c) {
    const t = this.V.terms.get(c);
    return this.V.files.get(t.path).triples.filter(([s]) => s.v === c);
  }

  id(c) {
    return c.startsWith(this.S.baseIri) ? c.slice(this.S.baseIri.length) : c;
  }

  texts(c, prop, lang) {
    return sorted(this.triples(c).filter(([, p, o]) => p.v === prop && o.t === "lit" && !o.dt && (o.lang || "") === lang).map(([, , o]) => o.v));
  }

  iris(c, prop) {
    return this.triples(c).filter(([, p, o]) => p.v === prop && o.t === "iri").map(([, , o]) => o.v);
  }

  name(c) {
    for (const l of [this.lang, ""]) {
      const found = this.texts(c, SKOS("prefLabel"), l);
      if (found.length) return found[0];
    }
    const others = sorted(this.triples(c).filter(([, p, o]) => p.v === SKOS("prefLabel") && o.t === "lit").map(([, , o]) => o.v));
    return others.length ? others[0] : this.id(c);
  }

  /** The address of something in another vocabulary, as a cell names it: schema:Organization, when a prefix fits. */
  outside(address) {
    const [prefix, namespace] = Object.entries(this.S.prefixes).filter(([, ns]) => address.startsWith(ns)).sort((a, b) => b[1].length - a[1].length || compareStrings(a[0], b[0]))[0] || [];
    const name = namespace ? address.slice(namespace.length) : "";
    return /^[\w.-]+$/.test(name) ? `${prefix}:${name}` : address;
  }

  /** That address, from what a cell says, or "" when it is none. */
  outsideAddress(text) {
    if (isUrl(text)) return text;
    const at = text.indexOf(":"), namespace = at > 0 && Object.hasOwn(this.S.prefixes, text.slice(0, at)) ? this.S.prefixes[text.slice(0, at)] : "";
    return namespace && /^[\w.-]+$/.test(text.slice(at + 1)) ? namespace + text.slice(at + 1) : "";
  }

  ref(node) {
    if (this.V.terms.has(node) && this.uniqueNames.get(this.name(node).toLowerCase()) === node) return this.name(node);
    return this.id(node);
  }

  /** Its sources a sheet shows, by the text a cell has for them: links, and texts in no language or the sheet's. */
  sources(c, column) {
    const out = new Map();
    for (const [, p, o] of this.triples(c)) {
      if (p.v === SOURCE_COLUMNS[column] && (o.t === "iri" || (o.t === "lit" && !o.dt && ["", this.lang].includes(o.lang || "")))) out.set(oneLine((o.t === "iri" && sourceWords(this.S, o.v)) || o.v), o);
    }
    return out;
  }

  /** A definition or scope note cell: the text, or, for a term with more than one in the language (the editor
   * warns), each on a line of its own. */
  several(c, prop, lang) {
    const texts = this.texts(c, prop, lang);
    const many = texts.length > 1 || this.lines.has(prop === SKOS("definition") ? "definition" : "scope_note");
    return many ? texts.map(oneLine).join("\n") : texts[0] || "";
  }

  values(c) {
    const first = (xs) => xs[0] || "";
    const statusByIri = Object.fromEntries(Object.entries(this.S.statuses).map(([k, v]) => [v, k]));
    const status = sorted(this.iris(c, STATUS).map((o) => statusByIri[o] || o));
    const out = {
      id: this.id(c),
      label: first(this.texts(c, SKOS("prefLabel"), this.lang)),
      synonyms: this.texts(c, SKOS("altLabel"), this.lang).join(SEP),
      search_names: this.texts(c, SKOS("hiddenLabel"), this.lang).join(SEP),
      definition: this.several(c, SKOS("definition"), this.lang),
      examples: this.texts(c, SKOS("example"), this.lang).map(oneLine).join("\n"),
      scope_note: this.several(c, SKOS("scopeNote"), this.lang),
      usage_rules: this.texts(c, USAGE_NOTE, this.lang).map(oneLine).join("\n"),
      codes: codesCell(this.codes(c), this.systemRefs),
      broader: sorted(this.iris(c, SKOS("broader")).map((o) => this.ref(o))).join(SEP),
      related: sorted(this.iris(c, SKOS("related")).map((o) => this.ref(o))).join(SEP),
      status: status[0] || "",
      replaced_by: sorted(this.iris(c, REPLACED_BY).map((o) => this.ref(o))).join(SEP),
      see_also: sorted(this.iris(c, SEE_ALSO)).join(SEP),
      experts: sorted(this.iris(c, CONTACT).map((v) => expertHandle(v, this.S.githubWeb))).join(SEP),
      ...Object.fromEntries(["note", "history_note", "editorial_note"].map((k) => [k, this.texts(c, LINE_PROPS[k], this.lang).map(oneLine).join("\n")])),
      ...Object.fromEntries(Object.keys(SOURCE_COLUMNS).map((k) => [k, sorted([...this.sources(c, k).keys()]).join("\n")])),
      ...Object.fromEntries(Object.entries(MATCH_PROPS).map(([k, p]) => [k, sorted(this.iris(c, p).map((v) => this.outside(v))).join(SEP)])),
      groups: sorted(this.V.groupsHolding(c).filter((x) => !this.V.terms.has(x)).map((x) => this.groupRef(x))).join(SEP),
    };
    for (const l of this.S.languages) {
      if (l === this.lang) continue;
      out[`label@${l}`] = first(this.texts(c, SKOS("prefLabel"), l));
      out[`synonyms@${l}`] = this.texts(c, SKOS("altLabel"), l).join(SEP);
      out[`search_names@${l}`] = this.texts(c, SKOS("hiddenLabel"), l).join(SEP);
      out[`definition@${l}`] = this.several(c, SKOS("definition"), l);
      out[`scope_note@${l}`] = this.several(c, SKOS("scopeNote"), l);
      for (const k of RARELY_TRANSLATED) out[`${k}@${l}`] = this.texts(c, LINE_PROPS[k], l).map(oneLine).join("\n");
    }
    return out;
  }

  /** The row's checksum. Without codes, usage rules, experts or search-only names, it leaves those columns
   * out: a sheet made before termloom had them still imports. */
  version(values) {
    const optional = (k) => { const [base, l] = k.split("@"); return OPTIONAL.includes(base) || (l !== undefined && OPTIONAL_TRANSLATED.includes(base)); };
    return fnv1a(allColumns(this.S).filter((k) => !optional(k) || values[k]).map((k) => values[k]).join("\x1f"));
  }

  /** A module's terms in the order of its tree: top terms by name, each followed by its narrower terms. */
  inOrder(moduleId) {
    const mine = [...this.V.terms.values()].filter((t) => t.module === moduleId).map((t) => t.iri);
    const key = (a, b) => compareStrings(this.name(a).toLowerCase(), this.name(b).toLowerCase()) || compareStrings(a, b);
    const children = new Map();
    const roots = [];
    for (const c of mine) {
      const parents = this.iris(c, SKOS("broader")).filter((b) => this.V.terms.get(b)?.module === moduleId);
      if (!parents.length) roots.push(c);
      for (const b of parents) children.set(b, [...(children.get(b) || []), c]);
    }
    const out = [];
    const seen = new Set();
    const walk = (c) => {
      if (seen.has(c)) return;
      seen.add(c);
      out.push(c);
      for (const k of [...(children.get(c) || [])].sort(key)) walk(k);
    };
    roots.sort(key).forEach(walk);
    out.push(...mine.filter((c) => !seen.has(c)).sort(key));
    return out;
  }
}

/** The sheet for some modules (all when none are given): { columns, rows, title }. */
export function exportSheet(V, moduleIds = null) {
  const S = V.s;
  const terms = new SheetTerms(V);
  const modules = moduleIds ? moduleIds.map((id) => S.modules.find((m) => m.id === id)) : S.modules;
  const order = modules.flatMap((m) => terms.inOrder(m.id));
  const values = new Map(order.map((c) => [c, terms.values(c)]));
  const columns = allColumns(S).filter((col) => {
    const [base, l] = col.split("@");
    // Codes when the project has code systems, or a term has a code.
    const offered = base === "codes" ? terms.systems.length > 0 : FIELDS[base][1] && !(l && RARELY_TRANSLATED.includes(base));
    return offered || order.some((c) => values.get(c)[col]);
  });
  if (modules.length > 1) columns.splice(1, 0, "module");
  columns.push(VERSION);
  const rows = order.map((c) => {
    const v = { ...values.get(c), module: V.terms.get(c).module, [VERSION]: terms.version(values.get(c)) };
    return columns.map((col) => v[col]);
  });
  return { columns, rows, title: modules.length === 1 ? modules[0].title : S.title };
}

export function columnHelp(S) {
  const langs = S.languages.filter((l) => l !== S.defaultLanguage);
  return [
    ["Column", "What it holds"],
    ...Object.entries(FIELDS).map(([k, [text]]) => [k, text]),
    ...langs.flatMap((l) => TRANSLATED.map((f) => [`${f}@${l}`, `The ${FIELD_WORDS[f]} in '${l}'.`])),
    ["module", "The module of a new term (when the sheet has several modules)."],
    [VERSION, "Leave as it is. It tells the import whether a term changed after this sheet was made."],
    ["", ""],
    ["How to use", "Change cells, add rows for new terms, then give the file back (or import it with 'termloom sheet import' or the editor). Removing a row doesn't delete the term."],
  ];
}

// -- import -----------------------------------------------------------------------------------------------

/** A column's key, from its heading in a sheet. */
function columnKey(heading) {
  const k = (heading || "").trim().toLowerCase().replace(/ /g, "_");
  const at = k.indexOf("@");
  let base = at < 0 ? k : k.slice(0, at);
  const lang = at < 0 ? "" : k.slice(at + 1);
  base = ALIASES[base.replace(/_/g, "")] || ALIASES[base] || base;
  return lang ? `${base}@${lang}` : base;
}

/** Whether these cells are a sheet's heading: one of them is the column with the names. */
export const isHeading = (cells) => cells.some((c) => columnKey(c) === "label");

/** Somebody's own list of words as a sheet to import. Its heading decides what the columns are. Without one that termloom
 * knows, the names are in the first column and what they mean in the second; `skipFirst`: the first row isn't a word.
 * `firstRow` is the number of the first word's row, for planImport. */
export function listAsSheet(rows, skipFirst = false) {
  if (rows.length && isHeading(rows[0])) return { table: rows, firstRow: 2 };
  const words = rows.slice(skipFirst ? 1 : 0).map((r) => [r[0] || "", r[1] || ""]);
  return { table: [["label", "definition"], ...words], firstRow: skipFirst ? 2 : 1 };
}

/** [row number, {column: value}] for every row with something in it; columns by their key. */
export function records(table, firstRow = 2) {
  if (!table.length) return [];
  const header = table[0].map(columnKey);
  const out = [];
  table.slice(1).forEach((row, i) => {
    const values = {};
    header.forEach((k, j) => { if (k) values[k] = (row[j] || "").replace(/\r\n/g, "\n").trim(); });
    if (Object.entries(values).some(([k, v]) => k !== VERSION && v)) out.push([i + firstRow, values]);
  });
  return out;
}

/** The identifiers that the rows of a list get, without looking at anything else. */
export const listedIds = (table) => new Set(records(table).map(([, r]) => r.id || slugify(r.label || "")));

/** Those of these headings that aren't a column of a sheet. */
export function unknownColumns(headings, S) {
  const known = new Set([...allColumns(S), "module", VERSION]);
  return sorted(headings.map(columnKey).filter((x) => x && !known.has(x)));
}

const isUrl = (u) => /^https?:\/\/\S+$/.test(u);

/** Loops in the hierarchy, each as the terms in it (first and last the same). */
function loops(broader) {
  const found = [];
  const done = new Set();
  const keys = [...broader.keys()];
  for (const start of keys) {
    if (done.has(start)) continue;
    const next = (n) => [...(broader.get(n) || [])].sort(compareStrings)[Symbol.iterator]();
    const stack = [[start, next(start)]];
    const onPath = [start];
    const visiting = new Set([start]);
    while (stack.length) {
      const [node, it] = stack[stack.length - 1];
      const step = it.next();
      if (step.done) {
        stack.pop();
        onPath.pop();
        visiting.delete(node);
        done.add(node);
        continue;
      }
      const nxt = step.value;
      if (visiting.has(nxt)) {
        const cycle = [...onPath.slice(onPath.indexOf(nxt)), nxt];
        const set = new Set(cycle);
        if (!found.some((f) => f.length === cycle.length && f.every((x) => set.has(x)))) found.push(cycle);
        continue;
      }
      if (done.has(nxt) || !broader.has(nxt)) continue;
      visiting.add(nxt);
      onPath.push(nxt);
      stack.push([nxt, next(nxt)]);
    }
  }
  return found;
}

/** What importing `table` changes: { changes: [{path, text}], items: [{label, id, isNew, fields}], problems, notes,
 * unchanged, message }. Nothing is saved; with problems, nothing should be. A cell that differs becomes a named edit
 * (edits.js), so the files are as the term's form would save them. */
export function planImport(V, table, moduleId = "", firstRow = 2) {
  const S = V.s;
  const main = S.defaultLanguage;
  const terms = new SheetTerms(V);
  const plan = { changes: [], items: [], problems: [], notes: [], unchanged: 0, message: "" };
  const rows = records(table, firstRow);
  if (!rows.length) { plan.problems.push("The sheet has no rows with terms."); return finish(); }
  const columns = Object.keys(rows[0][1]);
  if (!columns.includes("label") && !columns.includes("id")) { plan.problems.push(`The sheet needs at least an 'id' or a 'label' column. It starts with: ${table[0].filter(Boolean).slice(0, 6).join("; ")}`); return finish(); }
  const fields = allColumns(S);
  for (const c of unknownColumns(columns, S)) plan.notes.push(`The column '${c}' isn't one termloom knows, so it was left out.`);
  const byId = new Map([...V.terms.values()].map((t) => [terms.id(t.iri), t.iri]));
  const existing = (rid) => byId.get(rid) || (V.terms.has(rid) ? rid : null);
  const newRows = []; // they may refer to each other, so their names come first
  const seenIds = new Map();
  for (const [n, r] of rows) {
    let rid = r.id || "";
    if (rid && seenIds.has(rid)) { plan.problems.push(`Row ${n}: the identifier '${rid}' is also on row ${seenIds.get(rid)}.`); continue; }
    if (!existing(rid)) {
      rid = rid || slugify(r.label || "");
      newRows.push([n, r, rid]);
    }
    seenIds.set(rid, n);
  }
  const newNames = new Map(newRows.filter(([, r]) => r.label).map(([, r, rid]) => [r.label.toLowerCase(), S.baseIri + rid]));
  const newIds = new Map(newRows.map(([, , rid]) => [rid, S.baseIri + rid]));
  const resolve = (ref) => {
    if (/^https?:\/\//.test(ref)) return ref;
    if (ref.startsWith(S.prefix + ":")) ref = ref.slice(S.prefix.length + 1);
    return byId.get(ref) || newIds.get(ref) || terms.uniqueNames.get(ref.toLowerCase()) || newNames.get(ref.toLowerCase()) || null;
  };

  // A cell's value as something to compare: the same for two ways to write the same.
  const asSet = (xs) => JSON.stringify([...new Set(xs)].sort());
  const codesOfCell = (value) => parseCodes(items(value), terms.resolveSystem);
  const meant = (base, value) => {
    if (["broader", "related", "replaced_by"].includes(base)) return asSet(items(value).map((x) => resolve(x) || x));
    if (base in LINE_PROPS || base in SOURCE_COLUMNS) return JSON.stringify(rules(value)); // one per line
    if (base === "experts") return asSet(items(value).map((x) => expertIri(x, S.githubWeb) || x));
    if (base === "codes") { const r = codesOfCell(value); return r.error === undefined ? JSON.stringify(r.codes.map((c) => [c.system, c.code])) : `\u0000${value}`; }
    if (base === "groups") { const r = terms.groupSet(value); return r.bad ? `\u0000${value}` : asSet(r.want); }
    if (base in MATCH_PROPS) return asSet(items(value).map((x) => terms.outsideAddress(x) || x));
    if (LIST_FIELDS.has(base)) return asSet(items(value));
    return base === "status" ? value.toLowerCase() : value;
  };

  /** The edit that makes column `k` of term `c` say `value`: { edit }, or { problem }. */
  const editFor = (c, k, value) => {
    const [base, lang = main] = k.split("@");
    const field = COLUMNS.find((f) => f.sheet.column === base).id;
    const all = (to, perLanguage = false) => ({ edit: { edit: "setList", field, ...(perLanguage ? { lang } : {}), to } });
    if (base === "label") return value || lang !== main ? { edit: { edit: "rename", lang, to: value, keepOldName: false } } : { problem: "the name can't be empty." };
    if (base in TEXT_PROPS) {
      const several = terms.lines.has(base) || (V.terms.has(c) && terms.texts(c, TEXT_PROPS[base], lang).length > 1);
      return several ? all(rules(value), true) : { edit: { edit: "setText", field, lang, to: value } };
    }
    if (base in LINE_PROPS) return all(rules(value), true);
    if (base in NAME_PROPS) return all(items(value), true);
    if (base in SOURCE_COLUMNS) return all(rules(value));
    if (base === "codes") {
      const { codes, error } = codesOfCell(value);
      const systems = terms.systems.length ? ` (${terms.systems.map((x) => terms.systemRefs[x.iri]).join(", ")})` : ", once one is declared";
      return error === undefined ? all(codes) : { problem: `unknown code system '${error}' in 'codes'. Use the name of one of the project's code systems${systems}.` };
    }
    if (["broader", "related", "replaced_by"].includes(base)) {
      const words = items(value), unknown = words.find((x) => !resolve(x));
      if (unknown !== undefined) return { problem: `unknown term '${unknown}' in '${k}' (or more than one term has that name; use its identifier).` };
      const to = words.map(resolve);
      if (base !== "replaced_by" && to.includes(c)) return { problem: `a term can't be its own ${FIELD_WORDS[base]}.` };
      return base === "broader" ? { edit: { edit: "move", to } } : all(to);
    }
    if (base === "status") {
      const to = value.toLowerCase();
      return Object.hasOwn(S.statuses, to) ? { edit: { edit: "setStatus", to } } : { problem: `unknown status '${value}'. Use one of: ${Object.keys(S.statuses).join(", ")}.` };
    }
    if (base === "experts") {
      const bad = items(value).find((x) => !expertIri(x, S.githubWeb));
      return bad === undefined ? all(items(value)) : { problem: `not a GitHub user or team, e-mail address or web address in 'experts': ${bad}. Write @name.` };
    }
    if (base === "groups") {
      const { want, bad } = terms.groupSet(value);
      return bad ? { problem: `there is no group '${bad}' in 'groups'. Use a group's name or identifier; a new group is made in the editor or as a file in the module's _groups/ folder.` }
        : { edit: { edit: "setGroups", to: want } };
    }
    if (base in MATCH_PROPS) {
      const bad = items(value).find((x) => !terms.outsideAddress(x));
      return bad === undefined ? all(items(value).map((x) => terms.outsideAddress(x))) : { problem: `not a web address, or a name with a prefix the project knows, in '${k}': ${bad}` };
    }
    const bad = items(value).find((u) => !isUrl(u)); // see_also
    return bad === undefined ? all(items(value)) : { problem: `not a web address: ${bad}` };
  };

  const edits = new Edits(V, { loops: true }); // rows may move terms around each other: checked at the end
  const broaderNow = new Map([...V.terms.values()].map((t) => [t.iri, new Set(terms.iris(t.iri, SKOS("broader")))]));
  const loopsBefore = loops(broaderNow).map((l) => new Set(l));
  /** Make the edits for these columns of row `n`. Returns whether all of them could be made. */
  const makeEdits = (n, name, c, r, changed) => {
    let ok = true;
    // The name first: a new name is no longer another name, unless the cell with the other names says so.
    for (const k of [...changed].sort((a, b) => b.startsWith("label") - a.startsWith("label"))) {
      const { edit, problem } = editFor(c, k, r[k]);
      if (problem) { plan.problems.push(`Row ${n} (${name}): ${problem}`); ok = false; continue; }
      edits.apply({ ...edit, term: c });
      if (edit.edit === "move") broaderNow.set(c, new Set(edit.to));
    }
    return ok;
  };

  for (const [n, r] of rows) {
    const c = existing(r.id || "");
    if (!c) continue;
    const t = V.terms.get(c);
    const current = terms.values(c);
    const name = current.label || r.id;
    if (r.module && r.module !== t.module) {
      plan.problems.push(`Row ${n} (${name}): moving a term to another module isn't done by an import; use the editor's Module field.`);
      continue;
    }
    const changed = Object.keys(r).filter((k) => k in current && k !== "id" && meant(k.split("@")[0], r[k]) !== meant(k.split("@")[0], current[k]));
    if (!changed.length) { plan.unchanged++; continue; }
    if (r[VERSION] && r[VERSION] !== terms.version(current)) {
      plan.problems.push(`Row ${n} (${name}): the term was changed after this sheet was made. Export a new sheet and make the change there, so the other change isn't undone.`);
      continue;
    }
    if (!makeEdits(n, name, c, r, changed)) continue;
    const words = changed.map((k) => k.split("@")).map(([base, l]) => FIELD_WORDS[base] + (l ? ` (${l})` : ""));
    // The sheet lists the other names itself, so a rename doesn't add the old one: say that it goes.
    const was = current.label.toLowerCase();
    const finds = [r.label ?? current.label, ...items(r.synonyms ?? current.synonyms), ...items(r.search_names ?? current.search_names)];
    const oldName = finds.some((x) => x.toLowerCase() === was) ? "" : current.label;
    plan.items.push({ label: name, id: r.id, isNew: false, fields: [...new Set(words)], oldName });
  }

  const ids = new Map([...V.terms.values()].map((t) => [t.id.toLowerCase(), t.id]));
  for (const [n, r, rid] of newRows) {
    const label = r.label || "";
    if (!label) { plan.problems.push(`Row ${n}: there is no term '${r.id}'; to add it, give it a name in 'label'.`); continue; }
    const refuse = (problem) => plan.problems.push(`Row ${n} (${label}): ${problem}`);
    const module = r.module || moduleId;
    if (!module) { refuse("which module? Add a 'module' column."); continue; }
    if (!S.modules.some((m) => m.id === module)) { refuse(`unknown module '${module}'.`); continue; }
    if (edits.added.has(S.baseIri + rid)) { refuse(`another row also makes a term '${rid}'.`); continue; }
    const clash = ids.get(rid.toLowerCase());
    if (clash === rid) { refuse(`there is already a term '${rid}'. To change it, give the sheet a column 'id' with its identifier.`); continue; }
    if (clash) { refuse(`there is already a term '${clash}'; identifiers that differ only in upper/lower case are not allowed.`); continue; }
    if (rid.startsWith("_")) { refuse(`the identifier '${rid}' starts with '_', which is reserved for module files such as _scheme.ttl. Choose another identifier.`); continue; }
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(rid)) { refuse(`the identifier '${rid}' may only contain letters, digits, dashes, dots and underscores, and must start with a letter or digit.`); continue; }
    if (S.modules.some((m) => m.id === rid)) { refuse(`there is a module with the identifier '${rid}': the term's web address would be the same. Choose another identifier.`); continue; }
    const [taken] = V.lowerPaths.get(V.pathFor(module, rid).toLowerCase());
    if (taken) { refuse(`${taken} already exists and holds something else. Choose another identifier.`); continue; }
    const { term } = edits.apply({ edit: "addTerm", module, id: rid, name: label });
    broaderNow.set(term, new Set());
    if (!makeEdits(n, label, term, r, fields.filter((k) => k !== "id" && k !== "label" && r[k]))) continue;
    ids.set(rid.toLowerCase(), rid);
    plan.items.push({ label, id: rid, isNew: true, fields: [] });
  }

  for (const loop of loops(broaderNow)) {
    const set = new Set(loop);
    if (loopsBefore.some((b) => b.size === set.size && [...set].every((x) => b.has(x)))) continue;
    const names = loop.map((x) => (V.terms.has(x) ? terms.name(x) : x.split("/").pop())).join(" → ");
    plan.problems.push(`The broader terms would make a loop: ${names}.`);
  }
  if (!plan.problems.length) plan.changes = edits.changes();
  return finish();

  function finish() {
    const added = plan.items.filter((i) => i.isNew).length, changedN = plan.items.length - added;
    const parts = [...(changedN ? [`change ${changedN} term${changedN !== 1 ? "s" : ""}`] : []), ...(added ? [`add ${added} term${added !== 1 ? "s" : ""}`] : [])];
    plan.message = parts.length ? `Import a spreadsheet: ${parts.join(" and ")}` : "Import a spreadsheet: no changes";
    return plan;
  }
}

/** A sentence for one item of the plan. */
export function sentence(item) {
  return item.isNew ? `New term: ${item.label} (${item.id})` : `${item.label}: ${item.fields.join(", ")} changed`
    + (item.oldName ? `. The name "${item.oldName}" goes; to keep it as another name, add it to 'synonyms'` : "");
}
