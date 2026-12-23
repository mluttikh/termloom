// The spreadsheet round trip in the editor: export a module's terms to Excel or CSV, and import a changed
// sheet back as one change. The same format and rules as termloom's Python code (src/termloom/spreadsheet.py):
// one row per term; importing changes only the cells that differ from the term as it is now, keeps
// everything the sheet doesn't show, adds rows without an existing identifier as new terms, and never
// deletes. `_version` holds a checksum of the exported row, so a term changed after the export isn't
// overwritten by an old row.

import { NS, iri, lit, termKey, compareStrings } from "./turtle.js";
import { slugify } from "./model.js";
import { handle as expertHandle, iriOf as expertIri } from "./experts.js";
import { NOTATION, codesFrom, codesCell, codeLiteral, parseCodes, systemRefs, systemResolver } from "./codes.js";
import { setMember } from "./groups.js";

export const VERSION = "_version";
const SEP = "; ";
const SPLIT = /\s*[;|]\s*/;
const SKOS = (n) => NS.skos + n;
const RDF_TYPE = NS.rdf + "type";
const STATUS = NS.adms + "status";
const DEPRECATED = NS.owl + "deprecated";
const REPLACED_BY = NS.dcterms + "isReplacedBy";
const SEE_ALSO = NS.rdfs + "seeAlso";
const CONTACT = NS.dcat + "contactPoint";
const BOOLEAN = NS.xsd + "boolean";
const STAGE_ORDER = ["vocabulary", "metadata", "taxonomy", "thesaurus", "ontology", "knowledge-graph"];

export const FIELDS = {
  id: ["Identifier, part of the term's web address. Leave it empty for a new term.", "vocabulary"],
  label: ["The preferred name.", "vocabulary"],
  synonyms: ["Other names, separated by semicolons.", "vocabulary"],
  search_names: ["Search-only names: misspellings, old spellings and other words people search with that aren't right as a name, separated by semicolons. Searches find the term by them; pages don't show them.", "thesaurus"],
  definition: ["One or two sentences: what kind of thing it is, and what makes it different.", "vocabulary"],
  examples: ["Examples of the term in use, one per line.", "vocabulary"],
  scope_note: ["When to use the term, and when not.", "vocabulary"],
  usage_rules: ["Usage rules: how the term is used (what to use for what, and why), one per line. AI assistants are told these; a change is approved by the module's steward.", "vocabulary"],
  codes: ["Codes that data stores for the term, separated by semicolons, each with its code system in brackets: ROAD (Transport codes).", "vocabulary"],
  broader: ["The broader term(s), by name or identifier, separated by semicolons. Empty for a top term.", "taxonomy"],
  related: ["Related terms in other branches, separated by semicolons.", "thesaurus"],
  status: ["draft, approved, deprecated or withdrawn.", "vocabulary"],
  replaced_by: ["For a deprecated term: the term to use instead; for a term split in parts, each of them, separated by semicolons.", "vocabulary"],
  see_also: ["Web addresses about the same thing, separated by semicolons.", "thesaurus"],
  experts: ["Who to ask about the term: GitHub users or teams (@name, @organisation/team), separated by semicolons. Not taken over by narrower terms.", "vocabulary"],
  groups: ["The groups of terms it is in, by name or identifier, separated by semicolons. Only in a sheet whose terms are in a group; add the column to add one. A change is made in the group's own file.", ""],
  // Sources and notes: no stage offers them (""); a sheet has them when a term does, and an import takes them when given.
  sources: ["Where the definition comes from, one per line: a text (ISO 445:2013) or a web address. Only in a sheet whose terms have sources; add the column to add one.", ""],
  note: ["Notes: anything else readers should know, one per line. Only in a sheet whose terms have notes; add the column to add one.", ""],
  history_note: ["History notes: what the term used to mean or be called, one per line. Only in a sheet whose terms have them; add the column to add one.", ""],
  editorial_note: ["Notes for editors: questions and to-dos, not shown on the website, one per line. Only in a sheet whose terms have them; add the column to add one.", ""],
};
const TRANSLATED = ["label", "synonyms", "search_names", "definition", "scope_note"];
const ALIASES = { name: "label", preflabel: "label", altlabel: "synonyms", hiddenlabel: "search_names", scopenote: "scope_note",
  historynote: "history_note", editorialnote: "editorial_note", source: "sources",
  example: "examples", usage: "usage_rules", usagenote: "usage_rules", usage_note: "usage_rules", usagerules: "usage_rules", seealso: "see_also", replacedby: "replaced_by", identifier: "id",
  expert: "experts", contactpoint: "experts", contact_point: "experts" };
const LIST_FIELDS = new Set(["synonyms", "search_names", "codes", "broader", "related", "see_also"]);
const NAME_PROPS = { synonyms: SKOS("altLabel"), search_names: SKOS("hiddenLabel") };
// Columns of texts, one per line in the cell.
const LINE_PROPS = { examples: SKOS("example"), usage_rules: NS.cmnsav + "usageNote", note: SKOS("note"), history_note: SKOS("historyNote"), editorial_note: SKOS("editorialNote") };
const TEXT_PROPS = { label: SKOS("prefLabel"), definition: SKOS("definition"), scope_note: SKOS("scopeNote") };
export const FIELD_WORDS = { label: "name", synonyms: "synonyms", search_names: "search-only names", definition: "definition", examples: "examples", scope_note: "scope note",
  usage_rules: "usage rules", codes: "codes", broader: "broader term", related: "related terms", status: "status", replaced_by: "replacement", see_also: "links", experts: "experts",
  note: "notes", history_note: "history notes", editorial_note: "notes for editors", sources: "sources", groups: "groups" };

/** A short checksum (32-bit FNV-1a of the UTF-8 bytes, 8 hex digits), as spreadsheet.fnv1a. */
export function fnv1a(text) {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(text)) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

const items = (value) => (value || "").split(SPLIT).filter(Boolean);
const USAGE_NOTE = NS.cmnsav + "usageNote";
const OPTIONAL = ["codes", "usage_rules", "experts", "search_names", "note", "history_note", "editorial_note", "sources", "groups"]; // columns left out of the checksum while empty (added after the first sheets)
const OPTIONAL_TRANSLATED = ["scope_note"]; // the same, for the column in another language (scope_note@nl, since 0.6.0)
/** A usage rule on one line of its cell, and the rules in a cell: one per line, in order, each once (as spreadsheet._rules). */
const oneLine = (text) => text.split(/\s+/).filter(Boolean).join(" ");
const SOURCE = NS.dcterms + "source";
/** A source as a cell gives it: a link when it is a web address, else a text in no language (a title, a standard). */
const sourceOf = (text) => (isUrl(text) ? iri(text) : lit(text, ""));

/** The experts in a cell ("@ana-ops; @acme/fleet"), as IRIs, and what is wrong with it ("" when nothing). */
function expertsOf(value, web) {
  const want = [];
  for (const x of items(value)) {
    const v = expertIri(x, web);
    if (!v) return { want: [], bad: `not a GitHub user or team, e-mail address or web address in 'experts': ${x}. Write @name.` };
    if (!want.includes(v)) want.push(v);
  }
  return { want, bad: "" };
}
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
    // Groups of terms (groups.js): the words a cell may name a group by, as spreadsheet.Terms.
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

  ref(node) {
    if (this.V.terms.has(node) && this.uniqueNames.get(this.name(node).toLowerCase()) === node) return this.name(node);
    return this.id(node);
  }

  /** Its sources a sheet shows, by the text a cell has for them: links, and texts in no language or the sheet's. */
  sources(c) {
    const out = new Map();
    for (const [, p, o] of this.triples(c)) {
      if (p.v === SOURCE && (o.t === "iri" || (o.t === "lit" && !o.dt && ["", this.lang].includes(o.lang || "")))) out.set(oneLine(o.v), o);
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
      sources: sorted([...this.sources(c).keys()]).join("\n"),
      groups: sorted(this.V.groupsHolding(c).filter((x) => !this.V.terms.has(x)).map((x) => this.groupRef(x))).join(SEP),
    };
    for (const l of this.S.languages) {
      if (l === this.lang) continue;
      out[`label@${l}`] = first(this.texts(c, SKOS("prefLabel"), l));
      out[`synonyms@${l}`] = this.texts(c, SKOS("altLabel"), l).join(SEP);
      out[`search_names@${l}`] = this.texts(c, SKOS("hiddenLabel"), l).join(SEP);
      out[`definition@${l}`] = this.several(c, SKOS("definition"), l);
      out[`scope_note@${l}`] = this.several(c, SKOS("scopeNote"), l);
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

function stageAtLeast(module, stage) {
  const at = STAGE_ORDER.indexOf(STAGE_ORDER.includes(module.stage) ? module.stage : "ontology");
  return at >= STAGE_ORDER.indexOf(stage);
}

/** The sheet for some modules (all when none are given): { columns, rows, title }. */
export function exportSheet(V, moduleIds = null) {
  const S = V.s;
  const terms = new SheetTerms(V);
  const modules = moduleIds ? moduleIds.map((id) => S.modules.find((m) => m.id === id)) : S.modules;
  const order = modules.flatMap((m) => terms.inOrder(m.id));
  const values = new Map(order.map((c) => [c, terms.values(c)]));
  const columns = allColumns(S).filter((col) => {
    const base = col.split("@")[0];
    // Codes when the project has code systems, or a term has a code.
    const stage = FIELDS[base][1];
    const offered = base === "codes" ? terms.systems.length > 0 : !!stage && modules.some((m) => stageAtLeast(m, stage));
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
    ["How to use", "Change cells, add rows for new terms, then give the file back (or import it with 'termloom import-sheet' or the editor). Removing a row doesn't delete the term."],
  ];
}

// -- CSV ------------------------------------------------------------------------------------------------

// A spreadsheet runs a cell that starts with one of these as a formula. A ' before it makes it text; a text that
// starts so itself gets one more, so that reading a file back gives exactly what was written. As spreadsheet.py.
const FORMULA = /^'*[=+\-@\t\r]/;
const plainCell = (v) => (v.startsWith("'") && FORMULA.test(v) ? v.slice(1) : v);

export function toCsv(sheet) {
  const q = (text) => {
    const v = FORMULA.test(text) ? `'${text}` : text;
    return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  return "﻿" + [sheet.columns, ...sheet.rows].map((r) => r.map(q).join(",")).join("\r\n") + "\r\n";
}

export function parseCsv(text) {
  text = text.replace(/^﻿/, "");
  const firstLine = text.split("\n", 1)[0];
  const count = (c) => firstLine.split(c).length - 1;
  const delim = [",", ";", "\t"].reduce((a, b) => (count(b) > count(a) ? b : a));
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map(plainCell));
}

// -- Excel (.xlsx): a zip of XML files --------------------------------------------------------------

const enc = new TextEncoder();
const dec = new TextDecoder();
let crcTable = null;
function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A zip file of `files` ({name: text}), stored without compression. */
function zip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  const u16 = (v) => [v & 0xff, (v >>> 8) & 0xff];
  const u32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
  const DOS_DATE = ((2020 - 1980) << 9) | (1 << 5) | 1; // 1 January 2020, as Python writes it
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = enc.encode(name);
    const data = enc.encode(text);
    const crc = crc32(data);
    const common = [...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(DOS_DATE), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nameBytes.length), ...u16(0)];
    const local = new Uint8Array([...u32(0x04034b50), ...common, ...nameBytes]);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...common, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...nameBytes]));
    parts.push(local, data);
    offset += local.length + data.length;
  }
  const size = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(central.length), ...u16(central.length), ...u32(size), ...u32(offset), ...u16(0)]);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}

/** The files in a zip: {name: Uint8Array}. */
async function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("This is not an Excel workbook (.xlsx) or CSV file.");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const out = {};
  for (let i = 0; i < count; i++) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = dec.decode(bytes.subarray(at + 46, at + 46 + nameLen));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + size);
    if (method === 0) out[name] = raw;
    else if (method === 8) out[name] = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const xmlEscape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const xmlUnescape = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) =>
  e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
    : { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[e.toLowerCase()]);
const attr = (tag, name) => { const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag); return m ? xmlUnescape(m[1]) : null; };

function colName(n) {
  let s = "";
  for (n += 1; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
const colIndex = (ref) => [...ref.match(/^[A-Z]+/)[0]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

const WIDTHS = { id: 18, label: 24, synonyms: 24, search_names: 20, definition: 60, examples: 40, scope_note: 40, usage_rules: 60, codes: 22, broader: 22, related: 22, status: 12, replaced_by: 18, see_also: 30, experts: 22, note: 40, history_note: 40, editorial_note: 40, sources: 40, module: 14, [VERSION]: 10 };
const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1">' +
  '<alignment vertical="top" wrapText="1"/></xf></cellXfs>' +
  "</styleSheet>";
const XML_BAD = /[\x00-\x08\x0b\x0c\x0e-\x1f]/g;

function sheetXml(rows, widths) {
  const out = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>',
    "<cols>" + widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("") + "</cols><sheetData>"];
  rows.forEach((row, r) => {
    const cells = row.map((value, c) => (value === "" ? "" :
      `<c r="${colName(c)}${r + 1}" t="inlineStr" s="${r === 0 ? 1 : 2}"><is><t xml:space="preserve">${xmlEscape(value.replace(XML_BAD, ""))}</t></is></c>`)).join("");
    out.push(`<row r="${r + 1}">${cells}</row>`);
  });
  out.push("</sheetData></worksheet>");
  return out.join("");
}

/** An Excel workbook (bytes) with the terms and an 'About' sheet; the same files as spreadsheet.write_xlsx. */
export function writeXlsx(sheet, about = null) {
  const title = (sheet.title.replace(/[[\]:*?/\\]/g, " ").trim() || "Terms").slice(0, 31);
  const sheets = [[title, [sheet.columns, ...sheet.rows], sheet.columns.map((c) => WIDTHS[c.split("@")[0]] || 20)]];
  if (about) sheets.push(["About", about, [18, 100]]);
  const ws = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const files = {
    "[Content_Types].xml": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") +
      "</Types>",
    "_rels/.rels": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      `<Relationship Id="rId1" Type="${ws}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${ws}"><sheets>` +
      sheets.map(([name], i) => `<sheet name="${xmlEscape(name).replace(/"/g, "&quot;")}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") + "</sheets></workbook>",
    "xl/_rels/workbook.xml.rels": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ws}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") +
      `<Relationship Id="rId${sheets.length + 1}" Type="${ws}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": STYLES,
  };
  sheets.forEach(([, rows, widths], i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(rows, widths); });
  return zip(files);
}

/** The cells of the first sheet of an Excel workbook, as text. */
export async function readXlsx(bytes) {
  const files = await unzip(bytes);
  const text = (name) => { if (!files[name]) throw new Error(`This Excel file has no ${name}.`); return dec.decode(files[name]); };
  const workbook = text("xl/workbook.xml");
  const first = /<(?:\w+:)?sheet\b[^>]*>/.exec(workbook);
  if (!first) throw new Error("This Excel file has no sheets.");
  const rid = attr(first[0], "r:id") || attr(first[0], "[\\w]+:id");
  const rel = [...text("xl/_rels/workbook.xml.rels").matchAll(/<(?:\w+:)?Relationship\b[^>]*>/g)].map((m) => m[0]).find((t) => attr(t, "Id") === rid);
  const target = attr(rel, "Target");
  const path = target.startsWith("/") ? target.slice(1) : "xl/" + target;
  const runs = (xml) => [...xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, "").matchAll(/<(?:\w+:)?t\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?t>)/g)].map((m) => xmlUnescape(m[1] || "")).join("");
  const shared = files["xl/sharedStrings.xml"] ? [...text("xl/sharedStrings.xml").matchAll(/<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => runs(m[1])) : [];
  const rows = [];
  for (const rm of text(path).matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
    const r = Number(attr(rm[1], "r")) || rows.length + 1;
    while (rows.length < r) rows.push([]);
    const cells = rows[r - 1];
    let n = 0;
    for (const cm of (rm[2] || "").matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const ref = attr(cm[1], "r");
      const col = ref ? colIndex(ref) : n;
      n = col + 1;
      const kind = attr(cm[1], "t") || "n";
      const body = cm[2] || "";
      let value;
      if (kind === "inlineStr") value = runs(body);
      else {
        const v = /<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body);
        value = v ? xmlUnescape(v[1]) : "";
        if (kind === "s" && value) value = shared[Number(value)];
        else if (kind === "b") value = value === "1" ? "TRUE" : "FALSE";
        else if (kind === "n" && /^-?\d+\.0+$/.test(value)) value = value.split(".")[0];
      }
      while (cells.length <= col) cells.push("");
      cells[col] = value;
    }
  }
  return rows;
}

/** The table in a file the person picked: an Excel workbook or a CSV file. */
export async function readTable(bytes) {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return readXlsx(bytes);
  return parseCsv(dec.decode(bytes));
}

// -- import -----------------------------------------------------------------------------------------------

/** [row number, {column: value}] for every row with something in it; columns by their key. */
export function records(table) {
  if (!table.length) return [];
  const header = table[0].map((h) => {
    const k = (h || "").trim().toLowerCase().replace(/ /g, "_");
    const at = k.indexOf("@");
    let base = at < 0 ? k : k.slice(0, at);
    const lang = at < 0 ? "" : k.slice(at + 1);
    base = ALIASES[base.replace(/_/g, "")] || ALIASES[base] || base;
    return lang ? `${base}@${lang}` : base;
  });
  const out = [];
  table.slice(1).forEach((row, i) => {
    const values = {};
    header.forEach((k, j) => { if (k) values[k] = (row[j] || "").replace(/\r\n/g, "\n").trim(); });
    if (Object.entries(values).some(([k, v]) => k !== VERSION && v)) out.push([i + 2, values]);
  });
  return out;
}

const statusWords = (S) => Object.keys(S.statuses).join(", ");
const isUrl = (u) => /^https?:\/\/\S+$/.test(u);

/** Loops in the hierarchy, each as the terms in it (first and last the same); as spreadsheet._loops. */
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
 * unchanged, message }. Nothing is saved; with problems, nothing should be. */
export function planImport(V, table, moduleId = "") {
  const S = V.s;
  const lang = S.defaultLanguage;
  const terms = new SheetTerms(V);
  const plan = { changes: [], items: [], problems: [], notes: [], unchanged: 0, message: "" };
  const rows = records(table);
  if (!rows.length) { plan.problems.push("The sheet has no rows with terms."); return finish(plan); }
  const columns = Object.keys(rows[0][1]);
  if (!columns.includes("label") && !columns.includes("id")) { plan.problems.push("The sheet needs at least an 'id' or a 'label' column."); return finish(plan); }
  const known = new Set([...allColumns(S), "module", VERSION]);
  for (const c of sorted(columns.filter((c) => !known.has(c)))) plan.notes.push(`The column '${c}' isn't one termloom knows, so it was left out.`);
  const byId = new Map([...V.terms.values()].map((t) => [terms.id(t.iri), t.iri]));
  const existing = (rid) => byId.get(rid) || (V.terms.has(rid) ? rid : null);
  const newRows = [];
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
  const refs = (n, col, value) => {
    const out = [];
    for (const item of items(value)) {
      const target = resolve(item);
      if (!target) {
        plan.problems.push(`Row ${n}: unknown term '${item}' in '${col}' (or more than one term has that name; use its identifier).`);
        return null;
      }
      out.push(target);
    }
    return out;
  };
  const differs = (key, cell, current) => {
    if (key === VERSION || key === "module") return false;
    const base = key.split("@")[0];
    const asSet = (xs) => JSON.stringify([...new Set(xs)].sort());
    if (["broader", "related", "replaced_by"].includes(base)) return asSet(items(cell).map((x) => resolve(x) || x)) !== asSet(items(current).map((x) => resolve(x) || x));
    if (base in LINE_PROPS || base === "sources") return JSON.stringify(rules(cell)) !== JSON.stringify(rules(current)); // one per line
    if (base === "experts") return asSet(items(cell).map((x) => expertIri(x, S.githubWeb) || x)) !== asSet(items(current).map((x) => expertIri(x, S.githubWeb) || x));
    if (base === "codes") return codeKeys(cell) !== codeKeys(current);
    if (base === "groups") return groupKeys(cell) !== groupKeys(current);
    if (LIST_FIELDS.has(base)) return asSet(items(cell)) !== asSet(items(current));
    if (base === "status") return cell.toLowerCase() !== current.toLowerCase();
    return cell !== current;
  };

  const codesOfCell = (value) => parseCodes(items(value), terms.resolveSystem);
  function groupKeys(value) {
    const r = terms.groupSet(value);
    return r.bad ? `\u0000${value}` : JSON.stringify([...r.want].sort());
  }
  const groupProblem = (n, name, bad) => plan.problems.push(`Row ${n} (${name}): there is no group '${bad}' in 'groups'. Use a group's name or identifier; a new group is made in the editor or as a file in the module's _groups/ folder.`);
  const memberships = []; // [term, its groups now, the groups the sheet says], applied last
  function codeKeys(value) {
    const r = codesOfCell(value);
    return r.error !== undefined ? `\u0000${value}` : JSON.stringify(r.codes.map((c) => [c.system, c.code]));
  }
  const codeProblem = (n, name, r) => plan.problems.push(`Row ${n} (${name}): unknown code system '${r.error}' in 'codes'. Use the name of one of the project's code systems${terms.systems.length ? ` (${terms.systems.map((x) => terms.systemRefs[x.iri]).join(", ")})` : ", once one is declared"}.`);

  const files = new Map(); // path -> triples
  const broaderNow = new Map([...V.terms.values()].map((t) => [t.iri, new Set(terms.iris(t.iri, SKOS("broader")))]));
  const loopsBefore = loops(broaderNow).map((l) => new Set(l));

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
    const changed = Object.keys(r).filter((k) => k in current && k !== "id" && differs(k, r[k], current[k]));
    if (!changed.length) { plan.unchanged++; continue; }
    if (r[VERSION] && r[VERSION] !== terms.version(current)) {
      plan.problems.push(`Row ${n} (${name}): the term was changed after this sheet was made. Export a new sheet and make the change there, so the other change isn't undone.`);
      continue;
    }
    if (!files.has(t.path)) files.set(t.path, [...V.files.get(t.path).triples]);
    let triples = files.get(t.path);
    const s = iri(c);
    const remove = (p, o) => { const k = termKey(o); triples = triples.filter(([x, q, y]) => !(x.v === c && q.v === p && termKey(y) === k)); };
    const removeAll = (p) => { triples = triples.filter(([x, q]) => !(x.v === c && q.v === p)); };
    const add = (p, o) => { if (!triples.some(([x, q, y]) => x.v === c && q.v === p && termKey(y) === termKey(o))) triples.push([s, iri(p), o]); };
    let ok = true;
    const joins = [];
    for (const k of changed) {
      const [base, colLang = lang] = k.split("@");
      const value = r[k];
      if (base in TEXT_PROPS) {
        if (base === "label" && colLang === lang && !value) { plan.problems.push(`Row ${n} (${name}): the name can't be empty.`); ok = false; continue; }
        const old = terms.texts(c, TEXT_PROPS[base], colLang);
        if (base !== "label" && (old.length > 1 || terms.lines.has(base))) { // several, one per line: as the line columns
          const want = rules(value);
          for (const x of old) if (!want.includes(oneLine(x))) remove(TEXT_PROPS[base], lit(x, colLang));
          const kept = new Set(old.map(oneLine));
          for (const x of want) if (!kept.has(x)) add(TEXT_PROPS[base], lit(x, colLang));
          continue;
        }
        if (old.length) remove(TEXT_PROPS[base], lit(old[0], colLang));
        if (value) add(TEXT_PROPS[base], lit(value, colLang));
      } else if (base in LINE_PROPS) { // one text per line; one written over lines stays as it is
        const prop = LINE_PROPS[base];
        const want = rules(value);
        const have = terms.texts(c, prop, colLang);
        for (const x of have) if (!want.includes(oneLine(x))) remove(prop, lit(x, colLang));
        const kept = new Set(have.map(oneLine));
        for (const x of want) if (!kept.has(x)) add(prop, lit(x, colLang));
      } else if (base in NAME_PROPS) {
        const prop = NAME_PROPS[base];
        const want = new Set(items(value));
        const have = new Set(terms.texts(c, prop, colLang));
        for (const x of have) if (!want.has(x)) remove(prop, lit(x, colLang));
        for (const x of want) if (!have.has(x)) add(prop, lit(x, colLang));
      } else if (base === "codes") {
        const r = codesOfCell(value);
        if (r.error !== undefined) { codeProblem(n, name, r); ok = false; continue; }
        const key = (x) => `${x.system}\u0000${x.code}`;
        const want = new Set(r.codes.map(key));
        const have = new Set(terms.codes(c).map(key));
        for (const [x, q, y] of [...triples]) if (x.v === c && q.v === NOTATION && !want.has(key(codesFrom([y])[0] || { system: "", code: "" }))) remove(NOTATION, y);
        for (const x of r.codes) if (!have.has(key(x))) add(NOTATION, codeLiteral(x.code, x.system));
      } else if (base === "broader" || base === "related") {
        const targets = refs(n, k, value);
        if (!targets) { ok = false; continue; }
        if (targets.includes(c)) { plan.problems.push(`Row ${n} (${name}): a term can't be its own ${FIELD_WORDS[base]}.`); ok = false; continue; }
        const prop = SKOS(base);
        for (const o of terms.iris(c, prop)) if (!targets.includes(o)) remove(prop, iri(o));
        for (const o of targets) add(prop, iri(o));
        if (base === "broader") {
          broaderNow.set(c, new Set(targets));
          if (t.module) {
            const scheme = iri(S.baseIri + t.module);
            if (targets.length) remove(SKOS("topConceptOf"), scheme);
            else add(SKOS("topConceptOf"), scheme);
          }
        }
      } else if (base === "status") {
        const st = value.toLowerCase();
        if (!(st in S.statuses)) { plan.problems.push(`Row ${n} (${name}): unknown status '${value}'. Use one of: ${statusWords(S)}.`); ok = false; continue; }
        removeAll(STATUS);
        add(STATUS, iri(S.statuses[st]));
        if (st === "deprecated") add(DEPRECATED, lit("true", "", BOOLEAN));
        else remove(DEPRECATED, lit("true", "", BOOLEAN));
      } else if (base === "replaced_by") {
        const targets = refs(n, k, value);
        if (!targets) { ok = false; continue; }
        removeAll(REPLACED_BY);
        for (const o of targets) add(REPLACED_BY, iri(o));
      } else if (base === "sources") { // one per line: a web address is a link; one unchanged stays as it is
        const want = rules(value);
        const have = terms.sources(c);
        for (const [x, o] of have) if (!want.includes(x)) remove(SOURCE, o);
        for (const x of want) if (!have.has(x)) add(SOURCE, sourceOf(x));
      } else if (base === "experts") {
        const { want, bad } = expertsOf(value, S.githubWeb);
        if (bad) { plan.problems.push(`Row ${n} (${name}): ${bad}`); ok = false; continue; }
        for (const o of terms.iris(c, CONTACT)) if (!want.includes(o)) remove(CONTACT, iri(o));
        for (const o of want) add(CONTACT, iri(o));
      } else if (base === "groups") { // in the groups' own files: applied after every row
        const { want, bad } = terms.groupSet(value);
        if (bad) { groupProblem(n, name, bad); ok = false; continue; }
        joins.push([c, V.groupsHolding(c), want]);
      } else if (base === "see_also") {
        const urls = items(value);
        const bad = urls.filter((u) => !isUrl(u));
        if (bad.length) { plan.problems.push(`Row ${n} (${name}): not a web address: ${bad[0]}`); ok = false; continue; }
        for (const o of terms.iris(c, SEE_ALSO)) if (!urls.includes(o)) remove(SEE_ALSO, iri(o));
        for (const u of urls) add(SEE_ALSO, iri(u));
      }
    }
    files.set(t.path, triples);
    if (ok) {
      memberships.push(...joins);
      const words = [];
      for (const k of changed) {
        const [base, l] = k.split("@");
        const word = FIELD_WORDS[base] + (l ? ` (${l})` : "");
        if (!words.includes(word)) words.push(word);
      }
      // The sheet lists the other names itself, so a rename doesn't add the old one: say that it goes.
      const was = current.label.toLowerCase();
      const finds = [r.label ?? current.label, ...items(r.synonyms ?? current.synonyms ?? ""), ...items(r.search_names ?? current.search_names ?? "")];
      const oldName = current.label && !finds.some((x) => x.toLowerCase() === was) ? current.label : "";
      plan.items.push({ label: name, id: r.id, isNew: false, fields: words, oldName });
    }
  }

  // New terms.
  const ids = [...V.terms.values()].map((t) => t.id);
  const newFiles = new Map();
  for (const [n, r, rid] of newRows) {
    const label = r.label || "";
    if (!label) { plan.problems.push(`Row ${n}: there is no term '${r.id}'; to add it, give it a name in 'label'.`); continue; }
    const mid = r.module || moduleId;
    if (!mid) { plan.problems.push(`Row ${n} (${label}): which module? Add a 'module' column.`); continue; }
    if (!S.modules.some((m) => m.id === mid)) { plan.problems.push(`Row ${n} (${label}): unknown module '${mid}'.`); continue; }
    const path = V.pathFor(mid, rid);
    if (newFiles.has(path)) { plan.problems.push(`Row ${n} (${label}): another row also makes a term '${rid}'.`); continue; }
    const clash = ids.find((x) => x !== rid && x.toLowerCase() === rid.toLowerCase());
    if (clash) { plan.problems.push(`Row ${n} (${label}): there is already a term '${clash}'; identifiers that differ only in upper/lower case are not allowed.`); continue; }
    if (rid.startsWith("_")) { plan.problems.push(`Row ${n} (${label}): the identifier '${rid}' starts with '_', which is reserved for module files such as _scheme.ttl. Choose another identifier.`); continue; }
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(rid)) { plan.problems.push(`Row ${n} (${label}): the identifier '${rid}' may only contain letters, digits, dashes, dots and underscores, and must start with a letter or digit.`); continue; }
    const taken = [...V.files.keys()].find((p) => p.toLowerCase() === path.toLowerCase());
    if (taken) { plan.problems.push(`Row ${n} (${label}): ${taken} already exists and holds something else. Choose another identifier.`); continue; }
    const status = (r.status || "draft").toLowerCase();
    if (!(status in S.statuses)) { plan.problems.push(`Row ${n} (${label}): unknown status '${r.status}'. Use one of: ${statusWords(S)}.`); continue; }
    const targets = Object.fromEntries(["broader", "related", "replaced_by"].map((k) => [k, refs(n, k, r[k] || "")]));
    if (Object.values(targets).some((v) => !v)) continue;
    const bad = items(r.see_also).filter((u) => !isUrl(u));
    if (bad.length) { plan.problems.push(`Row ${n} (${label}): not a web address: ${bad[0]}`); continue; }
    const newCodes = codesOfCell(r.codes || "");
    if (newCodes.error !== undefined) { codeProblem(n, label, newCodes); continue; }
    const experts = expertsOf(r.experts || "", S.githubWeb);
    if (experts.bad) { plan.problems.push(`Row ${n} (${label}): ${experts.bad}`); continue; }
    const inGroups = terms.groupSet(r.groups || "");
    if (inGroups.bad) { groupProblem(n, label, inGroups.bad); continue; }
    const c = S.baseIri + rid;
    const s = iri(c);
    const scheme = iri(S.baseIri + mid);
    const out = [];
    const add = (p, o) => out.push([s, iri(p), o]);
    add(RDF_TYPE, iri(SKOS("Concept")));
    add(SKOS("prefLabel"), lit(label, lang));
    // A definition or scope note: the cell, or a text per line where several are allowed.
    const texts = (key, cell, l) => (!cell ? [] : terms.lines.has(key) ? rules(cell) : [l === lang ? cell : cell.trim()]);
    for (const x of texts("definition", r.definition, lang)) add(SKOS("definition"), lit(x, lang));
    for (const x of items(r.synonyms)) add(SKOS("altLabel"), lit(x, lang));
    for (const x of items(r.search_names)) add(SKOS("hiddenLabel"), lit(x, lang));
    for (const x of rules(r.examples)) add(SKOS("example"), lit(x, lang));
    for (const x of texts("scope_note", r.scope_note, lang)) add(SKOS("scopeNote"), lit(x, lang));
    for (const x of rules(r.usage_rules)) add(USAGE_NOTE, lit(x, lang));
    for (const k of ["note", "history_note", "editorial_note"]) for (const x of rules(r[k])) add(LINE_PROPS[k], lit(x, lang));
    for (const l of S.languages) {
      if (l === lang) continue;
      if (r[`label@${l}`]) add(SKOS("prefLabel"), lit(r[`label@${l}`], l));
      for (const x of texts("definition", r[`definition@${l}`], lang)) add(SKOS("definition"), lit(x, l));
      for (const x of texts("scope_note", r[`scope_note@${l}`], l)) add(SKOS("scopeNote"), lit(x, l));
      for (const x of items(r[`synonyms@${l}`])) add(SKOS("altLabel"), lit(x, l));
      for (const x of items(r[`search_names@${l}`])) add(SKOS("hiddenLabel"), lit(x, l));
    }
    add(SKOS("inScheme"), scheme);
    for (const b of targets.broader) add(SKOS("broader"), iri(b));
    if (!targets.broader.length) add(SKOS("topConceptOf"), scheme);
    for (const x of targets.related) add(SKOS("related"), iri(x));
    for (const u of items(r.see_also)) add(SEE_ALSO, iri(u));
    for (const x of rules(r.sources)) add(SOURCE, sourceOf(x));
    for (const o of experts.want) add(CONTACT, iri(o));
    add(STATUS, iri(S.statuses[status]));
    if (status === "deprecated") add(DEPRECATED, lit("true", "", BOOLEAN));
    for (const x of targets.replaced_by) add(REPLACED_BY, iri(x));
    for (const x of newCodes.codes) add(NOTATION, codeLiteral(x.code, x.system));
    broaderNow.set(c, new Set(targets.broader));
    if (inGroups.want.length) memberships.push([c, [], inGroups.want]);
    newFiles.set(path, out);
    ids.push(rid);
    plan.items.push({ label, id: rid, isNew: true, fields: [] });
  }

  for (const [c, now, want] of memberships) {
    for (const x of [...new Set([...now, ...want])].filter((g) => now.includes(g) !== want.includes(g)).sort(compareStrings)) {
      const path = V.groups.get(x).path;
      if (!files.has(path)) files.set(path, [...V.files.get(path).triples]);
      const next = setMember(files.get(path), x, c, want.includes(x));
      if (next) files.set(path, next);
    }
  }

  for (const loop of loops(broaderNow)) {
    const set = new Set(loop);
    if (loopsBefore.some((b) => b.size === set.size && [...set].every((x) => b.has(x)))) continue;
    const names = loop.map((x) => (V.terms.has(x) ? terms.name(x) : x.split("/").pop())).join(" → ");
    plan.problems.push(`The broader terms would make a loop: ${names}.`);
  }
  if (!plan.problems.length) {
    for (const [path, triples] of files) {
      const f = V.files.get(path);
      const text = V.write(triples, f.prefixes);
      if (text !== f.text) plan.changes.push({ path, text });
    }
    for (const [path, triples] of newFiles) plan.changes.push({ path, text: V.write(triples, {}) });
  }
  return finish(plan);

  function finish(p) {
    const added = p.items.filter((i) => i.isNew).length;
    const changedN = p.items.length - added;
    const parts = [...(changedN ? [`change ${changedN} term${changedN !== 1 ? "s" : ""}`] : []), ...(added ? [`add ${added} term${added !== 1 ? "s" : ""}`] : [])];
    p.message = parts.length ? `Import a spreadsheet: ${parts.join(" and ")}` : "Import a spreadsheet: no changes";
    return p;
  }
}

/** A sentence for one item of the plan. */
export function sentence(item) {
  return item.isNew ? `New term: ${item.label} (${item.id})` : `${item.label}: ${item.fields.join(", ")} changed`
    + (item.oldName ? `. The name "${item.oldName}" goes; to keep it as another name, add it to 'synonyms'` : "");
}
