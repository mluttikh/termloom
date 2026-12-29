"""The spreadsheet round trip: export a module's terms to a spreadsheet (Excel or CSV), let people change
it, and import the changes back.

One row per term, one column per field. Importing compares each cell with the term as it is now: only
cells that differ change the term, and everything the sheet doesn't show (links of other kinds, notes,
anything written by other tools) stays as it is. Rows without an existing identifier become new terms;
rows that are missing change nothing (nothing is ever deleted by an import).

The `_version` column holds a short checksum of the row as it was exported. If a term was changed after
the export, and the row changes it too, the import refuses that row instead of undoing the other change.

What a sheet shows and what importing it changes is worked out by the editor's code (editor/sheet.js). This
file reads and writes the Excel and CSV files, as editor/workbook.js does in the browser.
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

from ..files.config import Config
from ..files.project import LoadedProject
from ..model import engine
from ..model.project_data import project_settings

VERSION = "_version"


class SheetError(Exception):
    pass


@dataclass
class Sheet:
    columns: list[str]
    rows: list[list[str]]
    title: str = "Terms"


def export(project: LoadedProject, module_ids: list[str] | None = None) -> Sheet:
    """The sheet for some modules (all when None). Columns that few terms need (sources, notes, matches) are left out,
    unless a term uses them."""
    for m in module_ids or []:
        project.config.module(m)  # an unknown module stops here, with its message
    return Sheet(**engine.ask(project, "sheetOf", {"modules": module_ids or None}))


def column_help(config: Config) -> list[list[str]]:
    """The 'About' sheet: what each column means."""
    return engine.module("forpython").call("columnHelp", project_settings(config))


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
    return [[plain_cell(x) for x in row] for row in csv.reader(io.StringIO(text, newline=""), delimiter=delimiter_of(text))]


def delimiter_of(text: str) -> str:
    """What separates the cells of a CSV file, by its first line: Excel saves with ';' in many countries."""
    return max([",", ";", "\t"], key=text.split("\n", 1)[0].count)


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
          "editorial_note": 40, "sources": 40, "groups": 24, "exact_match": 30, "close_match": 30, "broad_match": 30,
          "narrow_match": 30, "related_match": 30, "module": 14, VERSION: 10}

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
    try:
        data = path.read_bytes()
    except FileNotFoundError:
        raise SheetError("there is no such file.") from None
    except OSError as exc:  # a folder, or a file you may not read
        raise SheetError(f"{exc.strerror}.") from None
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
    new: bool
    fields: list[str]  # what changes, in words
    sentence: str


@dataclass
class ImportPlan:
    files: dict[Path, str] = field(default_factory=dict)
    changes: list[Change] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    unchanged: int = 0
    message: str = ""
    skipped: int = 0  # rows left out, as the project has those terms


def plan_import(project: LoadedProject, table: list[list[str]], module_id: str | None = None, new_only: bool = False) -> ImportPlan:
    """What importing `table` would change. Nothing is written; see apply_import. `new_only`: leave out the rows of terms that the
    project has; `skipped` says how many."""
    plan = engine.ask(project, "importPlan", {"table": table, "module": module_id or "", "newOnly": new_only})
    return ImportPlan(
        files={project.config.root / c["path"]: c["text"] for c in plan["changes"]},
        changes=[Change(x["label"], x["id"], x["isNew"], x["fields"], x["sentence"]) for x in plan["items"]],
        problems=plan["problems"], notes=plan["notes"], unchanged=plan["unchanged"], message=plan["message"], skipped=plan["skipped"])


def apply_import(plan: ImportPlan) -> list[Path]:
    if plan.problems:
        raise SheetError("Nothing was imported:\n  - " + "\n  - ".join(plan.problems))
    for path, text in plan.files.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    return list(plan.files)
