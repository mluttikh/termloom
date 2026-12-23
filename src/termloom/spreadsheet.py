"""The spreadsheet round trip: export a module's terms to a spreadsheet (Excel or CSV), let people change
it, and import the changes back.

One row per term, one column per field. Importing compares each cell with the term as it is now: only
cells that differ change the term, and everything the sheet doesn't show (links of other kinds, notes,
anything written by other tools) stays as it is. Rows without an existing identifier become new terms;
rows that are missing change nothing (nothing is ever deleted by an import).

The `_version` column holds a short checksum of the row as it was exported. If a term was changed after
the export, and the row changes it too, the import refuses that row instead of undoing the other change.

The browser editor reads and writes the same format (src/termloom/editor/sheet.js); tests keep the two in
step.
"""

from __future__ import annotations

import csv
import io
import re
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape

from rdflib import Graph, Literal, URIRef
from rdflib.namespace import DCTERMS, OWL, RDF, RDFS, SKOS, XSD
from rdflib.term import Node

from .codes import NOTATION, Code, code_literal, code_systems, codes_cell, codes_from, parse_codes, system_refs, system_resolver
from .config import STAGES, Config, ConfigError, Module
from .experts import handle as expert_handle
from .experts import iri_of as expert_iri
from .namespaces import ADMS, CMNS_AV, DCAT, STATUS_NAMES, STATUSES
from .project import LoadedProject

VERSION = "_version"
OPTIONAL = ("codes", "usage_rules", "experts", "search_names", "note", "history_note", "editorial_note", "sources", "groups")  # columns left out of the checksum while empty (added after the first sheets)
OPTIONAL_TRANSLATED = ("scope_note",)  # the same, for the column in another language (scope_note@nl, since 0.6.0)
SEPARATOR = "; "
_SPLIT = re.compile(r"\s*[;|]\s*")

# key: (what the column holds, the stage from which it is offered)
FIELDS: dict[str, tuple[str, str]] = {
    "id": ("Identifier, part of the term's web address. Leave it empty for a new term.", "vocabulary"),
    "label": ("The preferred name.", "vocabulary"),
    "synonyms": ("Other names, separated by semicolons.", "vocabulary"),
    "search_names": ("Search-only names: misspellings, old spellings and other words people search with that aren't right as a name, separated by semicolons. Searches find the term by them; pages don't show them.", "thesaurus"),
    "definition": ("One or two sentences: what kind of thing it is, and what makes it different.", "vocabulary"),
    "examples": ("Examples of the term in use, one per line.", "vocabulary"),
    "scope_note": ("When to use the term, and when not.", "vocabulary"),
    "usage_rules": ("Usage rules: how the term is used (what to use for what, and why), one per line. AI assistants "
                    "are told these; a change is approved by the module's steward.", "vocabulary"),
    "codes": ("Codes that data stores for the term, separated by semicolons, each with its code system in brackets: "
              "ROAD (Transport codes).", "vocabulary"),
    "broader": ("The broader term(s), by name or identifier, separated by semicolons. Empty for a top term.", "taxonomy"),
    "related": ("Related terms in other branches, separated by semicolons.", "thesaurus"),
    "status": ("draft, approved, deprecated or withdrawn.", "vocabulary"),
    "replaced_by": ("For a deprecated term: the term to use instead; for a term split in parts, each of them, separated by semicolons.", "vocabulary"),
    "see_also": ("Web addresses about the same thing, separated by semicolons.", "thesaurus"),
    "experts": ("Who to ask about the term: GitHub users or teams (@name, @organisation/team)"
                ", separated by semicolons. Not taken over by narrower terms.", "vocabulary"),
    "groups": ("The groups of terms it is in, by name or identifier, separated by semicolons. Only in a sheet whose terms"
               " are in a group; add the column to add one. A change is made in the group's own file.", ""),
    # Sources and notes: no stage offers them (""); a sheet has them when a term does, and an import takes them when given.
    "sources": ("Where the definition comes from, one per line: a text (ISO 445:2013) or a web address."
                " Only in a sheet whose terms have sources; add the column to add one.", ""),
    "note": ("Notes: anything else readers should know, one per line."
             " Only in a sheet whose terms have notes; add the column to add one.", ""),
    "history_note": ("History notes: what the term used to mean or be called, one per line."
                     " Only in a sheet whose terms have them; add the column to add one.", ""),
    "editorial_note": ("Notes for editors: questions and to-dos, not shown on the website, one per line."
                       " Only in a sheet whose terms have them; add the column to add one.", ""),
}
TRANSLATED = ("label", "synonyms", "search_names", "definition", "scope_note")
ALIASES = {"name": "label", "preflabel": "label", "altlabel": "synonyms", "hiddenlabel": "search_names", "scopenote": "scope_note",
           "historynote": "history_note", "editorialnote": "editorial_note", "source": "sources",
           "example": "examples", "usage": "usage_rules", "usagenote": "usage_rules", "usage_note": "usage_rules", "usagerules": "usage_rules",
           "seealso": "see_also", "replacedby": "replaced_by", "identifier": "id",
           "expert": "experts", "contactpoint": "experts", "contact_point": "experts"}
LIST_FIELDS = {"synonyms", "search_names", "codes", "broader", "related", "see_also"}
NAME_PROPS = {"synonyms": SKOS.altLabel, "search_names": SKOS.hiddenLabel}
# Columns of texts, one per line in the cell.
LINE_PROPS = {"examples": SKOS.example, "usage_rules": CMNS_AV.usageNote, "note": SKOS.note,
              "history_note": SKOS.historyNote, "editorial_note": SKOS.editorialNote}
REF_FIELDS = {"broader", "related", "replaced_by"}
TEXT_PROPS = {"label": SKOS.prefLabel, "definition": SKOS.definition,
              "scope_note": SKOS.scopeNote}
FIELD_WORDS = {"label": "name", "synonyms": "synonyms", "search_names": "search-only names", "definition": "definition", "examples": "examples",
               "scope_note": "scope note", "usage_rules": "usage rules", "codes": "codes", "broader": "broader term", "related": "related terms",
               "status": "status", "replaced_by": "replacement", "see_also": "links", "experts": "experts",
               "note": "notes", "history_note": "history notes", "editorial_note": "notes for editors", "sources": "sources", "groups": "groups"}


class SheetError(Exception):
    pass


# -- reading a term ------------------------------------------------------------------------------------


def fnv1a(text: str) -> str:
    """A short checksum (32-bit FNV-1a of the UTF-8 bytes, 8 hex digits); sheet.js computes the same."""
    h = 0x811C9DC5
    for b in text.encode("utf-8"):
        h = ((h ^ b) * 0x01000193) & 0xFFFFFFFF
    return f"{h:08x}"


class Terms:
    """The vocabulary's terms as the sheet shows them: names, references and values per column."""

    def __init__(self, project: LoadedProject):
        self.p = project
        self.cfg = project.config
        self.lang = self.cfg.default_language
        from .term_rules import term_rules

        rules = term_rules(project.shapes)
        # The text columns whose texts are one per line: those the rules for terms allow several of in a language.
        self.lines = {k for k, f in (("definition", "definitions"), ("scope_note", "scopeNotes")) if not rules[f]["single"]}
        g = project.data
        self.concepts = sorted({s for s in g.subjects(RDF.type, SKOS.Concept) if isinstance(s, URIRef)}, key=str)
        self.module: dict[URIRef, str] = {}
        self.path: dict[URIRef, Path] = {}
        for c in self.concepts:
            # The file that says it is a term, as the editor reads it (a term may be mentioned elsewhere too).
            typed = [p for p in project.subject_files[c] if (c, RDF.type, SKOS.Concept) in project.files[p]]
            path = next((p for p in typed if self._module_of_path(p)), typed[0])  # a module's file first
            self.path[c] = path
            self.module[c] = self._module_of_path(path)
        names: dict[str, list[URIRef]] = {}
        for c in self.concepts:
            names.setdefault(self.name(c).casefold(), []).append(c)
        self.unique_names = {k: v[0] for k, v in names.items() if len(v) == 1}
        self.systems = code_systems(g, self.cfg)
        self.system_refs = system_refs(self.systems, self.lang)
        # Groups of terms (groups.py): who is in which, and the words a cell may name a group by.
        from .groups import groups as read_groups

        concepts = set(self.concepts)
        self.groups = {x.iri: x for x in read_groups(g, self.lang) if x.iri not in concepts}
        self.groups_of: dict[URIRef, list[URIRef]] = {}
        for x in self.groups.values():
            for m in x.members:
                self.groups_of.setdefault(m, []).append(x.iri)
        group_names: dict[str, list[URIRef]] = {}
        for x in self.groups.values():
            group_names.setdefault(x.label(self.lang).casefold(), []).append(x.iri)
        self.group_names = {k: v[0] for k, v in group_names.items() if len(v) == 1}
        self.group_refs: dict[str, URIRef] = {**self.group_names}
        for x in self.groups.values():
            self.group_refs.update({self.id(x.iri).casefold(): x.iri, project.curie(x.iri).casefold(): x.iri, str(x.iri).casefold(): x.iri})
        self.resolve_system = system_resolver(self.systems, self.cfg)

    def group_ref(self, x: URIRef) -> str:
        """A group as a cell names it: its name, or its identifier when two groups share the name."""
        name = self.groups[x].label(self.lang)
        return name if self.group_names.get(name.casefold()) == x else self.id(x)

    def group_set(self, value: str) -> tuple[set[URIRef], str]:
        """The groups a cell names, and the first word that names none ("" when all do)."""
        out = set()
        for item in _items(value):
            x = self.group_refs.get(item.casefold())
            if x is None:
                return set(), item
            out.add(x)
        return out, ""

    def codes(self, c) -> list[Code]:
        return codes_from(self.graph(c).objects(c, NOTATION))

    def _module_of_path(self, path: Path) -> str:
        rel = self.cfg.rel(path)
        for m in self.cfg.modules:
            if rel.startswith(m.path.strip("/") + "/"):
                return m.id
        return ""

    def id(self, c) -> str:
        s = str(c)
        return s.removeprefix(self.cfg.base_iri)

    def graph(self, c) -> Graph:
        return self.p.files[self.path[c]]

    def texts(self, c, prop, lang: str) -> list[str]:
        return sorted(str(o) for o in self.graph(c).objects(c, prop)
                      if isinstance(o, Literal) and (o.language or "") == lang and o.datatype is None)

    def sources(self, c) -> dict[str, URIRef | Literal]:
        """Its sources a sheet shows, by the text a cell has for them: links, and texts in no language or the sheet's."""
        out = {}
        for o in self.graph(c).objects(c, DCTERMS.source):
            if isinstance(o, URIRef) or (isinstance(o, Literal) and o.datatype is None and (o.language or "") in ("", self.lang)):
                out[_one_line(str(o))] = o
        return out

    def name(self, c) -> str:
        """The name the sheet shows and sorts by, as the editor's Vocabulary.label."""
        for lang in (self.lang, ""):
            found = self.texts(c, SKOS.prefLabel, lang)
            if found:
                return found[0]
        others = sorted(str(o) for o in self.graph(c).objects(c, SKOS.prefLabel) if isinstance(o, Literal))
        return others[0] if others else self.id(c)

    def ref(self, node) -> str:
        """How a reference to another term is written: its name if no other term has it, else its id."""
        if node in self.module and self.unique_names.get(self.name(node).casefold()) == node:
            return self.name(node)
        return self.id(node)

    def several(self, c, prop, lang: str) -> str:
        """A definition or scope note cell: the text, or each on a line of its own for a term with more than one in
        the language, or where the rules for terms allow several (then always)."""
        texts = self.texts(c, prop, lang)
        many = len(texts) > 1 or ("definition" if prop == SKOS.definition else "scope_note") in self.lines
        return "\n".join(_one_line(x) for x in texts) if many else (texts[0] if texts else "")

    def values(self, c) -> dict[str, str]:
        """Every column's value for term `c`, in every language."""
        g = self.graph(c)
        first = lambda xs: xs[0] if xs else ""  # noqa: E731
        iris = lambda p: [o for o in g.objects(c, p) if isinstance(o, URIRef)]  # noqa: E731
        status = [STATUS_NAMES.get(o, str(o)) for o in iris(ADMS.status)]
        out = {
            "id": self.id(c),
            "label": first(self.texts(c, SKOS.prefLabel, self.lang)),
            "synonyms": SEPARATOR.join(self.texts(c, SKOS.altLabel, self.lang)),
            "search_names": SEPARATOR.join(self.texts(c, SKOS.hiddenLabel, self.lang)),
            "definition": self.several(c, SKOS.definition, self.lang),
            "examples": "\n".join(_one_line(x) for x in self.texts(c, SKOS.example, self.lang)),
            "scope_note": self.several(c, SKOS.scopeNote, self.lang),
            "usage_rules": "\n".join(_one_line(x) for x in self.texts(c, CMNS_AV.usageNote, self.lang)),
            "codes": codes_cell(self.codes(c), self.system_refs),
            "broader": SEPARATOR.join(sorted(self.ref(o) for o in iris(SKOS.broader))),
            "related": SEPARATOR.join(sorted(self.ref(o) for o in iris(SKOS.related))),
            "status": min(status) if status else "",
            "replaced_by": SEPARATOR.join(sorted(self.ref(o) for o in iris(DCTERMS.isReplacedBy))),
            "see_also": SEPARATOR.join(sorted(str(o) for o in iris(RDFS.seeAlso))),
            "experts": SEPARATOR.join(sorted(expert_handle(str(o), self.cfg.github.web_url) for o in iris(DCAT.contactPoint))),
            **{k: "\n".join(_one_line(x) for x in self.texts(c, LINE_PROPS[k], self.lang))
               for k in ("note", "history_note", "editorial_note")},
            "sources": "\n".join(sorted(self.sources(c))),
            "groups": SEPARATOR.join(sorted(self.group_ref(x) for x in self.groups_of.get(c, []))),
        }
        for lang in self.cfg.languages:
            if lang == self.lang:
                continue
            out[f"label@{lang}"] = first(self.texts(c, SKOS.prefLabel, lang))
            out[f"synonyms@{lang}"] = SEPARATOR.join(self.texts(c, SKOS.altLabel, lang))
            out[f"search_names@{lang}"] = SEPARATOR.join(self.texts(c, SKOS.hiddenLabel, lang))
            out[f"definition@{lang}"] = self.several(c, SKOS.definition, lang)
            out[f"scope_note@{lang}"] = self.several(c, SKOS.scopeNote, lang)
        return out

    def version(self, values: dict[str, str]) -> str:
        """The row's checksum. Without codes, usage rules, experts or search-only names, it leaves those columns out:
        a sheet made before termloom had them still imports."""
        def optional(k):
            base, _, lang = k.partition("@")
            return base in OPTIONAL or (lang and base in OPTIONAL_TRANSLATED)

        return fnv1a("\x1f".join(values[k] for k in all_columns(self.cfg) if not optional(k) or values[k]))

    def in_order(self, module_id: str) -> list[URIRef]:
        """A module's terms in the order of its tree: top terms by name, each followed by its narrower terms."""
        mine = [c for c in self.concepts if self.module[c] == module_id]
        key = lambda c: (self.name(c).lower(), str(c))  # noqa: E731
        children: dict[Node, list[URIRef]] = {}
        roots = []
        for c in mine:
            parents = [b for b in self.graph(c).objects(c, SKOS.broader) if self.module.get(b) == module_id]
            if not parents:
                roots.append(c)
            for b in parents:
                children.setdefault(b, []).append(c)
        out: list[URIRef] = []
        seen: set = set()

        def walk(c):
            if c in seen:
                return
            seen.add(c)
            out.append(c)
            for k in sorted(children.get(c, []), key=key):
                walk(k)

        for r in sorted(roots, key=key):
            walk(r)
        out += sorted((c for c in mine if c not in seen), key=key)  # terms in a loop
        return out


def all_columns(config: Config) -> list[str]:
    return list(FIELDS) + [f"{f}@{lang}" for lang in config.languages if lang != config.default_language
                           for f in TRANSLATED]


def _stage_at_least(module: Module, stage: str) -> bool:
    keys = list(STAGES)
    return keys.index(module.stage if module.stage in keys else "ontology") >= keys.index(stage)


# -- export --------------------------------------------------------------------------------------------


@dataclass
class Sheet:
    columns: list[str]
    rows: list[list[str]]
    title: str = "Terms"


def export(project: LoadedProject, module_ids: list[str] | None = None) -> Sheet:
    """The sheet for some modules (all when None). Columns a module's stage doesn't use are left out,
    unless a term uses them."""
    cfg = project.config
    terms = Terms(project)
    modules = [cfg.module(m) for m in module_ids] if module_ids else list(cfg.modules)
    order = [c for m in modules for c in terms.in_order(m.id)]
    values = {c: terms.values(c) for c in order}
    columns = []
    for col in all_columns(cfg):
        base = col.split("@")[0]
        # Codes when the project has code systems, or a term has a code.
        stage = FIELDS[base][1]
        offered = bool(terms.systems) if base == "codes" else bool(stage) and any(_stage_at_least(m, stage) for m in modules)
        if offered or any(values[c][col] for c in order):
            columns.append(col)
    if len(modules) > 1:
        columns.insert(1, "module")
    columns.append(VERSION)
    rows = []
    for c in order:
        v = {**values[c], "module": terms.module[c], VERSION: terms.version(values[c])}
        rows.append([v[col] for col in columns])
    title = modules[0].title if len(modules) == 1 else cfg.title
    return Sheet(columns, rows, title)


def column_help(config: Config) -> list[list[str]]:
    """The 'About' sheet: what each column means."""
    langs = [lang for lang in config.languages if lang != config.default_language]
    rows = [["Column", "What it holds"]]
    rows += [[k, text] for k, (text, _) in FIELDS.items()]
    for lang in langs:
        rows += [[f"{f}@{lang}", f"The {FIELD_WORDS[f]} in '{lang}'."] for f in TRANSLATED]
    rows += [["module", "The module of a new term (when the sheet has several modules)."],
             [VERSION, "Leave as it is. It tells the import whether a term changed after this sheet was made."],
             ["", ""],
             ["How to use", "Change cells, add rows for new terms, then give the file back (or import it with "
                            "'termloom import-sheet' or the editor). Removing a row doesn't delete the term."]]
    return rows


# -- files: CSV and Excel ------------------------------------------------------------------------------


# A spreadsheet runs a CSV cell that starts with one of these as a formula. A ' before it makes it text; a text
# that starts so itself gets one more, so that reading a file back gives exactly what was written. As sheet.js.
_FORMULA = re.compile(r"'*[=+\-@\t\r]")


def safe_cell(text: str) -> str:
    return "'" + text if _FORMULA.match(text) else text


def plain_cell(text: str) -> str:
    """A cell as it was before safe_cell."""
    return text[1:] if text.startswith("'") and _FORMULA.match(text) else text


def write_csv(sheet: Sheet) -> bytes:
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\r\n")
    w.writerow(sheet.columns)
    w.writerows([safe_cell(x) for x in row] for row in sheet.rows)
    return ("﻿" + buf.getvalue()).encode("utf-8")  # the BOM makes Excel read UTF-8


def read_csv(data: bytes) -> list[list[str]]:
    text = data.decode("utf-8-sig")
    first = text.split("\n", 1)[0]
    delimiter = max([",", ";", "\t"], key=first.count)  # Excel saves with ';' in many countries
    return [[plain_cell(x) for x in row] for row in csv.reader(io.StringIO(text, newline=""), delimiter=delimiter)]


def _col_name(n: int) -> str:
    s = ""
    n += 1
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


def _col_index(ref: str) -> int:
    n = 0
    letters = re.match(r"[A-Z]+", ref)
    if letters is None:
        raise SheetError(f"This is not an Excel workbook termloom can read (a cell is called '{ref}').")
    for ch in letters.group(0):
        n = n * 26 + ord(ch) - 64
    return n - 1


_XML_BAD = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f]")


def _sheet_xml(rows: list[list[str]], widths: list[int], freeze: bool) -> str:
    out = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
           '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">']
    if freeze:
        out.append('<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" '
                   'state="frozen"/></sheetView></sheetViews>')
    out.append("<cols>" + "".join(f'<col min="{i + 1}" max="{i + 1}" width="{w}" customWidth="1"/>'
                                  for i, w in enumerate(widths)) + "</cols><sheetData>")
    for r, row in enumerate(rows, start=1):
        cells = []
        for c, value in enumerate(row):
            if value == "":
                continue
            style = ' s="1"' if r == 1 else ' s="2"'
            text = escape(_XML_BAD.sub("", value))
            cells.append(f'<c r="{_col_name(c)}{r}" t="inlineStr"{style}><is><t xml:space="preserve">{text}</t></is></c>')
        out.append(f'<row r="{r}">{"".join(cells)}</row>')
    out.append("</sheetData></worksheet>")
    return "".join(out)


WIDTHS = {"id": 18, "label": 24, "synonyms": 24, "search_names": 20, "definition": 60, "examples": 40, "scope_note": 40, "usage_rules": 60, "codes": 22, "broader": 22,
          "related": 22, "status": 12, "replaced_by": 18, "see_also": 30, "experts": 22, "note": 40, "history_note": 40,
          "editorial_note": 40, "sources": 40, "groups": 24, "module": 14, VERSION: 10}

STYLES = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
          '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
          '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
          '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
          '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
          '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
          '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
          '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
          '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1">'
          '<alignment vertical="top" wrapText="1"/></xf></cellXfs>'
          '</styleSheet>')


def write_xlsx(sheet: Sheet, about: list[list[str]] | None = None) -> bytes:
    """A minimal Excel workbook: the terms, and an 'About' sheet explaining the columns. Cells are text
    (format @), so Excel doesn't turn identifiers into numbers or dates."""
    sheets = [(_safe_title(sheet.title), [sheet.columns, *sheet.rows],
               [WIDTHS.get(c.split("@")[0], 20) for c in sheet.columns], True)]
    if about:
        sheets.append(("About", about, [18, 100], True))
    files = {
        "[Content_Types].xml": (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            + "".join(f'<Override PartName="/xl/worksheets/sheet{i + 1}.xml" '
                      'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
                      for i in range(len(sheets)))
            + "</Types>"),
        "_rels/.rels": (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            "</Relationships>"),
        "xl/workbook.xml": (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
            + "".join(f'<sheet name="{escape(name, {chr(34): "&quot;"})}" sheetId="{i + 1}" r:id="rId{i + 1}"/>'
                      for i, (name, *_) in enumerate(sheets))
            + "</sheets></workbook>"),
        "xl/_rels/workbook.xml.rels": (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + "".join(f'<Relationship Id="rId{i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
                      f'Target="worksheets/sheet{i + 1}.xml"/>' for i in range(len(sheets)))
            + f'<Relationship Id="rId{len(sheets) + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
            "</Relationships>"),
        "xl/styles.xml": STYLES,
    }
    for i, (_, rows, widths, freeze) in enumerate(sheets):
        files[f"xl/worksheets/sheet{i + 1}.xml"] = _sheet_xml(rows, widths, freeze)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name, text in files.items():
            info = zipfile.ZipInfo(name, date_time=(2020, 1, 1, 0, 0, 0))  # the same bytes for the same sheet
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, text.encode("utf-8"))
    return buf.getvalue()


def _safe_title(title: str) -> str:
    return (re.sub(r"[\[\]:*?/\\]", " ", title).strip() or "Terms")[:31]


_NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
       "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
       "rel": "http://schemas.openxmlformats.org/package/2006/relationships"}


def read_xlsx(data: bytes) -> list[list[str]]:
    """The cells of the first sheet of an Excel workbook, as text."""
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
        workbook = ET.fromstring(z.read("xl/workbook.xml"))
        first = workbook.find("m:sheets/m:sheet", _NS)
        rid = first.get(f"{{{_NS['r']}}}id") if first is not None else None
        rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        target = next(r.attrib["Target"] for r in rels if rid and r.get("Id") == rid)
        path = target.lstrip("/") if target.startswith("/") else "xl/" + target
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", _NS):
                shared.append(_text_of(si))
        sheet = ET.fromstring(z.read(path))
    except (zipfile.BadZipFile, KeyError, ET.ParseError, StopIteration, AttributeError) as exc:
        raise SheetError(f"This is not an Excel workbook termloom can read ({str(exc) or 'it has no sheet'}).") from exc
    rows: list[list[str]] = []
    for row in sheet.iterfind("m:sheetData/m:row", _NS):
        r = int(row.get("r") or len(rows) + 1)
        while len(rows) < r:
            rows.append([])
        cells = rows[r - 1]
        for n, cell in enumerate(row.iterfind("m:c", _NS)):
            ref = cell.get("r")
            col = _col_index(ref) if ref else n
            kind = cell.get("t", "n")
            if kind == "inlineStr":
                value = _text_of(cell.find("m:is", _NS))
            else:
                v = cell.find("m:v", _NS)
                value = v.text or "" if v is not None else ""
                if kind == "s" and value:
                    value = shared[int(value)]
                elif kind == "b":
                    value = "TRUE" if value == "1" else "FALSE"
                elif kind == "n" and re.fullmatch(r"-?\d+\.0+", value):
                    value = value.split(".")[0]
            while len(cells) <= col:
                cells.append("")
            cells[col] = value
    return rows


def _text_of(el) -> str:
    if el is None:
        return ""
    return "".join(t.text or "" for t in el.iter(f"{{{_NS['m']}}}t"))


def read_table(path: Path) -> list[list[str]]:
    data = path.read_bytes()
    if data[:2] == b"PK":
        return read_xlsx(data)
    return read_csv(data)


def save(sheet: Sheet, path: Path, config: Config) -> None:
    path.write_bytes(write_csv(sheet) if path.suffix.lower() == ".csv" else write_xlsx(sheet, column_help(config)))


# -- import --------------------------------------------------------------------------------------------


@dataclass
class Change:
    label: str
    id: str
    new: bool = False
    fields: list[str] = field(default_factory=list)
    old_name: str = ""  # a name the change takes away

    def sentence(self) -> str:
        if self.new:
            return f"New term: {self.label} ({self.id})"
        said = f"{self.label}: {', '.join(self.fields)} changed"
        if self.old_name:
            said += f". The name \"{self.old_name}\" goes; to keep it as another name, add it to 'synonyms'"
        return said


@dataclass
class ImportPlan:
    files: dict[Path, str] = field(default_factory=dict)
    changes: list[Change] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    unchanged: int = 0

    def message(self) -> str:
        new = sum(1 for c in self.changes if c.new)
        changed = len(self.changes) - new
        parts = ([f"change {changed} term{'s' if changed != 1 else ''}"] if changed else []) + \
                ([f"add {new} term{'s' if new != 1 else ''}"] if new else [])
        return ("Import a spreadsheet: " + " and ".join(parts)) if parts else "Import a spreadsheet: no changes"


def records(table: list[list[str]]) -> list[tuple[int, dict[str, str]]]:
    """(row number, {column: value}) for every row with something in it; columns by their key."""
    if not table:
        return []
    header = []
    for h in table[0]:
        k = (h or "").strip().lower().replace(" ", "_")
        base, _, lang = k.partition("@")
        base = ALIASES.get(base.replace("_", ""), ALIASES.get(base, base))
        header.append(f"{base}@{lang}" if lang else base)
    out = []
    for n, row in enumerate(table[1:], start=2):
        values = {header[i]: (row[i] if i < len(row) else "").replace("\r\n", "\n").strip()
                  for i in range(len(header)) if header[i]}
        if any(v for k, v in values.items() if k != VERSION):
            out.append((n, values))
    return out


def _one_line(text: str) -> str:
    """A usage rule or example on one line of its cell: line breaks inside it become spaces."""
    return " ".join(text.split())


def _source(text: str) -> URIRef | Literal:
    """A source as a cell gives it: a link when it is a web address, else a text in no language (a title, a standard)."""
    return URIRef(text) if re.fullmatch(r"https?://\S+", text) else Literal(text)


def _experts(value: str, web: str) -> tuple[list[URIRef], str]:
    """The experts in a cell ("@ana-ops; @acme/fleet"), as IRIs, and what is wrong with it ("" when nothing)."""
    out = []
    for x in _items(value):
        v = expert_iri(x, web)
        if not v:
            return [], f"not a GitHub user or team, e-mail address or web address in 'experts': {x}. Write @name."
        out.append(URIRef(v))
    return list(dict.fromkeys(out)), ""


def _rules(value: str) -> list[str]:
    """The usage rules in a cell, one per line, in order, each once."""
    return list(dict.fromkeys(_one_line(x) for x in (value or "").splitlines() if x.strip()))


def _items(value: str) -> list[str]:
    return [v for v in _SPLIT.split(value or "") if v]


def plan_import(project: LoadedProject, table: list[list[str]], module_id: str | None = None) -> ImportPlan:
    """What importing `table` would change. Nothing is written; see apply_import."""
    from .authoring import ConceptSpec, _case_clash, _Resolver, _target_problem, build_concept, concept_path, slugify
    from .suggestions import _serialize

    cfg = project.config
    lang = cfg.default_language
    terms = Terms(project)
    plan = ImportPlan()
    rows = records(table)
    if not rows:
        plan.problems.append("The sheet has no rows with terms.")
        return plan
    columns = set(rows[0][1])
    if "label" not in columns and "id" not in columns:
        plan.problems.append("The sheet needs at least an 'id' or a 'label' column.")
        return plan
    known = set(all_columns(cfg)) | {"module", VERSION}
    for c in sorted(columns - known):
        plan.notes.append(f"The column '{c}' isn't one termloom knows, so it was left out.")
    by_id = {terms.id(c): c for c in terms.concepts}
    by_iri = {str(c): c for c in terms.concepts}
    # New rows may refer to each other, so collect their names first.
    new_rows, seen_ids = [], {}
    for n, r in rows:
        rid = r.get("id", "")
        existing = by_id.get(rid) or by_iri.get(rid)
        if rid and rid in seen_ids:
            plan.problems.append(f"Row {n}: the identifier '{rid}' is also on row {seen_ids[rid]}.")
            continue
        if not existing:
            rid = rid or slugify(r.get("label", ""))
            new_rows.append((n, r, rid))
        seen_ids[rid] = n
    new_names = {r.get("label", "").casefold(): cfg.concept_iri(rid) for _, r, rid in new_rows if r.get("label")}
    new_ids = {rid: URIRef(cfg.concept_iri(rid)) for _, _, rid in new_rows}

    def resolve(ref: str) -> URIRef | None:
        if ref.startswith(("http://", "https://")):
            return URIRef(ref)
        if ref.startswith(cfg.prefix + ":"):
            ref = ref[len(cfg.prefix) + 1:]
        if ref in by_id:
            return by_id[ref]
        if ref in new_ids:
            return new_ids[ref]
        hit = terms.unique_names.get(ref.casefold())
        if hit is not None:
            return hit
        if ref.casefold() in new_names:
            return URIRef(new_names[ref.casefold()])
        return None

    def refs(n: int, col: str, value: str) -> list[URIRef] | None:
        out = []
        for item in _items(value):
            target = resolve(item)
            if target is None:
                plan.problems.append(f"Row {n}: unknown term '{item}' in '{col}' (or more than one term has that name; "
                                     "use its identifier).")
                return None
            out.append(target)
        return out

    def codes_of_cell(value: str) -> tuple[list[Code], str]:
        return parse_codes(_items(value), terms.resolve_system)

    def code_key(value: str):
        codes, error = codes_of_cell(value)
        return ("\0", value) if error else tuple(codes)

    def code_problem(n: int, name: str, error: str) -> None:
        known = ", ".join(terms.system_refs[x.iri] for x in terms.systems)
        plan.problems.append(f"Row {n} ({name}): unknown code system '{error}' in 'codes'. Use the name of one of the "
                             f"project's code systems{f' ({known})' if known else ', once one is declared'}.")

    def group_key(value: str):
        found, bad = terms.group_set(value)
        return ("\0", value) if bad else frozenset(found)

    def group_problem(n: int, name: str, bad: str) -> None:
        plan.problems.append(f"Row {n} ({name}): there is no group '{bad}' in 'groups'. Use a group's name or identifier; "
                             "a new group is made in the editor or as a file in the module's _groups/ folder.")

    memberships: list[tuple[URIRef, set, set]] = []  # (term, its groups now, the groups the sheet says), applied last
    graphs: dict[Path, Graph] = {}
    broader_now: dict[URIRef, set] = {c: set(terms.graph(c).objects(c, SKOS.broader)) for c in terms.concepts}
    loops_before = [set(x) for x in _loops(broader_now)]

    for n, r in rows:
        rid = r.get("id", "")
        c = by_id.get(rid) or by_iri.get(rid)
        if c is None:
            continue
        current = terms.values(c)
        path = terms.path[c]
        name = current["label"] or rid
        if r.get("module") and r["module"] != terms.module[c]:
            plan.problems.append(f"Row {n} ({name}): moving a term to another module isn't done by an import; "
                                 "use the editor's Module field.")
            continue
        differs = [k for k in r if k in current and k != "id" and _differs(k, r[k], current[k], resolve, code_key, cfg.github.web_url, group_key)]
        if not differs:
            plan.unchanged += 1
            continue
        if r.get(VERSION) and r[VERSION] != terms.version(current):
            plan.problems.append(f"Row {n} ({name}): the term was changed after this sheet was made. Export a new "
                                 "sheet and make the change there, so the other change isn't undone.")
            continue
        g = graphs.setdefault(path, Graph() + project.files[path])
        ok = True
        joins = []
        for k in differs:
            base, _, col_lang = k.partition("@")
            col_lang = col_lang or lang
            value = r[k]
            if base in TEXT_PROPS:
                if base == "label" and col_lang == lang and not value:
                    plan.problems.append(f"Row {n} ({name}): the name can't be empty.")
                    ok = False
                    continue
                old = terms.texts(c, TEXT_PROPS[base], col_lang)
                if base != "label" and (len(old) > 1 or base in terms.lines):  # several, one per line: as the line columns
                    want = _rules(value)
                    for x in old:
                        if _one_line(x) not in want:
                            g.remove((c, TEXT_PROPS[base], Literal(x, lang=col_lang)))
                    for x in want:
                        if x not in {_one_line(o) for o in old}:
                            g.add((c, TEXT_PROPS[base], Literal(x, lang=col_lang)))
                    continue
                if old:
                    g.remove((c, TEXT_PROPS[base], Literal(old[0], lang=col_lang)))
                if value:
                    g.add((c, TEXT_PROPS[base], Literal(value, lang=col_lang)))
            elif base in LINE_PROPS:  # one text per line; one written over lines stays as it is
                prop = LINE_PROPS[base]
                want = _rules(value)
                have = terms.texts(c, prop, col_lang)
                for x in have:
                    if _one_line(x) not in want:
                        g.remove((c, prop, Literal(x, lang=col_lang)))
                for x in want:
                    if x not in {_one_line(h) for h in have}:
                        g.add((c, prop, Literal(x, lang=col_lang)))
            elif base in NAME_PROPS:
                prop = NAME_PROPS[base]
                want = set(_items(value))
                have = set(terms.texts(c, prop, col_lang))
                for x in have - want:
                    g.remove((c, prop, Literal(x, lang=col_lang)))
                for x in want - have:
                    g.add((c, prop, Literal(x, lang=col_lang)))
            elif base == "codes":
                want, error = codes_of_cell(value)
                if error:
                    code_problem(n, name, error)
                    ok = False
                    continue
                have = set(terms.codes(c))
                for o in list(g.objects(c, NOTATION)):
                    found = codes_from([o])
                    if not found or found[0] not in want:
                        g.remove((c, NOTATION, o))
                for x in want:
                    if x not in have:
                        g.add((c, NOTATION, code_literal(x.code, x.system)))
            elif base in ("broader", "related"):
                targets = refs(n, k, value)
                if targets is None:
                    ok = False
                    continue
                prop = SKOS.broader if base == "broader" else SKOS.related
                if c in targets:
                    plan.problems.append(f"Row {n} ({name}): a term can't be its own {FIELD_WORDS[base]}.")
                    ok = False
                    continue
                for o in set(terms.graph(c).objects(c, prop)) - set(targets):
                    g.remove((c, prop, o))
                for o in targets:
                    g.add((c, prop, o))
                if base == "broader":
                    broader_now[c] = set(targets)
                    scheme = URIRef(cfg.scheme_iri(terms.module[c])) if terms.module[c] else None
                    if scheme is not None:
                        if targets:
                            g.remove((c, SKOS.topConceptOf, scheme))
                        else:
                            g.add((c, SKOS.topConceptOf, scheme))
            elif base == "status":
                if value.lower() not in STATUSES:
                    plan.problems.append(f"Row {n} ({name}): unknown status '{value}'. Use one of: {', '.join(STATUSES)}.")
                    ok = False
                    continue
                g.remove((c, ADMS.status, None))
                g.add((c, ADMS.status, STATUSES[value.lower()]))
                true = Literal(True, datatype=XSD.boolean)
                if value.lower() == "deprecated":
                    g.add((c, OWL.deprecated, true))
                else:
                    g.remove((c, OWL.deprecated, true))
            elif base == "replaced_by":
                targets = refs(n, k, value)
                if targets is None:
                    ok = False
                    continue
                g.remove((c, DCTERMS.isReplacedBy, None))
                for o in targets:
                    g.add((c, DCTERMS.isReplacedBy, o))
            elif base == "sources":  # one per line: a web address is a link; one unchanged stays as it is
                want = _rules(value)
                have = terms.sources(c)
                for x, o in have.items():
                    if x not in want:
                        g.remove((c, DCTERMS.source, o))
                for x in want:
                    if x not in have:
                        g.add((c, DCTERMS.source, _source(x)))
            elif base == "experts":
                want, bad = _experts(value, cfg.github.web_url)
                if bad:
                    plan.problems.append(f"Row {n} ({name}): {bad}")
                    ok = False
                    continue
                for o in set(g.objects(c, DCAT.contactPoint)) - set(want):
                    g.remove((c, DCAT.contactPoint, o))
                for o in want:
                    g.add((c, DCAT.contactPoint, o))
            elif base == "groups":  # in the groups' own files: applied after every row
                want, bad = terms.group_set(value)
                if bad:
                    group_problem(n, name, bad)
                    ok = False
                    continue
                joins.append((c, set(terms.groups_of.get(c, [])), want))
            elif base == "see_also":
                urls = _items(value)
                bad = [u for u in urls if not re.fullmatch(r"https?://\S+", u)]
                if bad:
                    plan.problems.append(f"Row {n} ({name}): not a web address: {bad[0]}")
                    ok = False
                    continue
                for o in {o for o in terms.graph(c).objects(c, RDFS.seeAlso) if isinstance(o, URIRef)} - set(map(URIRef, urls)):
                    g.remove((c, RDFS.seeAlso, o))
                for u in urls:
                    g.add((c, RDFS.seeAlso, URIRef(u)))
        if ok:
            memberships += joins
            words = []
            for k in differs:
                base, _, col_lang = k.partition("@")
                word = FIELD_WORDS[base] + (f" ({col_lang})" if col_lang else "")
                if word not in words:
                    words.append(word)
            # The sheet lists the other names itself, so a rename doesn't add the old one: say that it goes.
            finds = [r.get("label", current["label"]), *_items(r.get("synonyms", current.get("synonyms", ""))),
                     *_items(r.get("search_names", current.get("search_names", "")))]
            gone = current["label"].casefold() not in {x.casefold() for x in finds}
            plan.changes.append(Change(name, rid, fields=words, old_name=current["label"] if gone else ""))

    # New terms.
    resolver = _Resolver(cfg)
    existing_ids = set(resolver.by_id)
    for _, r, rid in new_rows:
        resolver.register(URIRef(cfg.concept_iri(rid)), r.get("label", ""))
    for n, r, rid in new_rows:
        label = r.get("label", "")
        if not label:
            plan.problems.append(f"Row {n}: there is no term '{r.get('id')}'; to add it, give it a name in 'label'.")
            continue
        mid = r.get("module") or module_id
        if not mid:
            plan.problems.append(f"Row {n} ({label}): which module? Add a 'module' column.")
            continue
        try:
            module = cfg.module(mid)
        except ConfigError:
            plan.problems.append(f"Row {n} ({label}): unknown module '{mid}'.")
            continue
        path = concept_path(cfg, module, rid)
        if path in graphs:
            plan.problems.append(f"Row {n} ({label}): another row also makes a term '{rid}'.")
            continue
        clash = _case_clash(rid, existing_ids)
        if clash:
            plan.problems.append(f"Row {n} ({label}): there is already a term '{clash}'; identifiers that differ only "
                                 "in upper/lower case are not allowed.")
            continue
        problem = _target_problem(cfg, resolver, rid, path, overwrite=False)
        if problem:
            plan.problems.append(f"Row {n} ({label}): {problem}")
            continue
        status = (r.get("status") or "draft").lower()
        if status not in STATUSES:
            plan.problems.append(f"Row {n} ({label}): unknown status '{r.get('status')}'. Use one of: {', '.join(STATUSES)}.")
            continue
        found = {k: refs(n, k, r.get(k, "")) for k in ("broader", "related", "replaced_by")}
        targets = {k: v for k, v in found.items() if v is not None}
        if len(targets) < len(found):  # refs says what is wrong
            continue
        bad = [u for u in _items(r.get("see_also", "")) if not re.fullmatch(r"https?://\S+", u)]
        if bad:
            plan.problems.append(f"Row {n} ({label}): not a web address: {bad[0]}")
            continue
        new_codes, error = codes_of_cell(r.get("codes", ""))
        if error:
            code_problem(n, label, error)
            continue
        experts, bad = _experts(r.get("experts", ""), cfg.github.web_url)
        if bad:
            plan.problems.append(f"Row {n} ({label}): {bad}")
            continue
        in_groups, bad = terms.group_set(r.get("groups", ""))
        if bad:
            group_problem(n, label, bad)
            continue
        translations = {}
        for other in cfg.languages:
            if other == lang:
                continue
            tr = {"label": r.get(f"label@{other}", ""), "definition": r.get(f"definition@{other}", ""),
                  "scope_note": r.get(f"scope_note@{other}", ""),
                  "synonyms": _items(r.get(f"synonyms@{other}", "")),
                  "search_names": _items(r.get(f"search_names@{other}", ""))}
            if any(tr.values()):
                translations[other] = tr
        spec = ConceptSpec(
            label=label, module=module.id, id=rid, definition=r.get("definition", ""),
            broader=[str(t) for t in targets["broader"]], related=[str(t) for t in targets["related"]],
            synonyms=_items(r.get("synonyms", "")), search_names=_items(r.get("search_names", "")), status=status, examples=_rules(r.get("examples", "")),
            scope_note=r.get("scope_note", ""), see_also=_items(r.get("see_also", "")),
            replaced_by=[str(t) for t in targets["replaced_by"]],
            translations=translations)
        c, g = build_concept(cfg, spec, resolver)
        for key in sorted(terms.lines):  # several allowed: a text per line
            for col_lang in cfg.languages:
                cell = r.get(key if col_lang == lang else f"{key}@{col_lang}", "")
                if cell:
                    g.remove((c, TEXT_PROPS[key], Literal(cell.strip(), lang=col_lang)))
                    for x in _rules(cell):
                        g.add((c, TEXT_PROPS[key], Literal(x, lang=col_lang)))
        for x in new_codes:
            g.add((c, NOTATION, code_literal(x.code, x.system)))
        for key in ("usage_rules", "note", "history_note", "editorial_note"):
            for x in _rules(r.get(key, "")):
                g.add((c, LINE_PROPS[key], Literal(x, lang=lang)))
        for x in _rules(r.get("sources", "")):
            g.add((c, DCTERMS.source, _source(x)))
        for o in experts:
            g.add((c, DCAT.contactPoint, o))
        broader_now[c] = set(targets["broader"])
        if in_groups:
            memberships.append((c, set(), in_groups))
        graphs[path] = g
        existing_ids.add(rid)
        plan.changes.append(Change(label, rid, new=True))

    from .groups import set_member

    for c, now, want in memberships:
        for x in sorted(now ^ want, key=str):
            where = project.file_of(x)
            if where is None:  # a group is read from a file
                continue
            gg = graphs.setdefault(where, Graph() + project.files[where])
            set_member(gg, x, c, x in want)

    for loop in _loops(broader_now):
        if set(loop) in loops_before:
            continue
        names = " → ".join(terms.name(x) if x in terms.module else str(x).rsplit("/", 1)[-1] for x in loop)
        plan.problems.append(f"The broader terms would make a loop: {names}.")
    if not plan.problems:
        for path, g in graphs.items():
            text = _serialize(cfg, g)
            if not path.exists() or path.read_text(encoding="utf-8") != text:
                plan.files[path] = text
    return plan


def _differs(key: str, cell: str, current: str, resolve, code_key=None, web: str = "https://github.com", group_key=None) -> bool:
    if key == VERSION or key == "module":
        return False
    base = key.split("@")[0]
    if base == "groups" and group_key is not None:
        return group_key(cell) != group_key(current)
    if base in ("broader", "related", "replaced_by"):
        mine = {resolve(x) or x for x in _items(cell)}
        theirs = {resolve(x) or x for x in _items(current)}
        return mine != theirs
    if base in LINE_PROPS or base == "sources":  # one per line
        return _rules(cell) != _rules(current)
    if base == "experts":
        return {expert_iri(x, web) or x for x in _items(cell)} != {expert_iri(x, web) or x for x in _items(current)}
    if base == "codes" and code_key is not None:
        return code_key(cell) != code_key(current)
    if base in LIST_FIELDS:
        return set(_items(cell)) != set(_items(current))
    if base == "status":
        return cell.lower() != current.lower()
    return cell != current


def _loops(broader: dict) -> list[list]:
    """Loops in the hierarchy, each as the terms in it (starting and ending with the same term)."""
    found, done = [], set()
    for start in broader:
        if start in done:
            continue
        stack, on_path = [(start, iter(sorted(broader.get(start, ()), key=str)))], [start]
        visiting = {start}
        while stack:
            node, it = stack[-1]
            nxt = next(it, None)
            if nxt is None:
                stack.pop()
                on_path.pop()
                visiting.discard(node)
                done.add(node)
                continue
            if nxt in visiting:
                cycle = [*on_path[on_path.index(nxt):], nxt]
                if not any(set(cycle) == set(f) for f in found):
                    found.append(cycle)
                continue
            if nxt in done or nxt not in broader:
                continue
            visiting.add(nxt)
            on_path.append(nxt)
            stack.append((nxt, iter(sorted(broader.get(nxt, ()), key=str))))
    return found


def apply_import(plan: ImportPlan) -> list[Path]:
    if plan.problems:
        raise SheetError("Nothing was imported:\n  - " + "\n  - ".join(plan.problems))
    for path, text in plan.files.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    return list(plan.files)
