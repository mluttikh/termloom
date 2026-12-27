"""One edit gives one result, whichever way it is made: the editor's form, Suggest mode, a suggestion, an AI
assistant's proposal, a spreadsheet, a bulk change (edit-cases.json). The files must be the same, to the letter."""

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest
from rdflib import Graph, URIRef

from termloom.changes.spreadsheet import export, plan_import
from termloom.files.config import load_config
from termloom.files.fields import FIELDS
from termloom.files.fmt import file_text
from termloom.files.project import load_project
from termloom.files.turtle import parse_turtle
from termloom.model.engine import EDITOR
from termloom.model.project_data import editor_settings, snapshot
from termloom.services.proposals import suggestion as proposal
from termloom.services.suggestions import Suggestion, plan_change

HERE = Path(__file__).parent
DATA = json.loads((HERE / "edit-cases.json").read_text(encoding="utf-8"))
T = "https://example.org/test/"
SINGLE = {"definition": "definition", "otherName": "synonyms", "usageRule": "usage", "related": "related"}
FIELD = {f.id: f for f in FIELDS}


def name(project, term_id):
    return project.label(URIRef(T + term_id))


# -- the edit, as each route asks for it: None when the route can't make it ------------------------------------------


def one_suggestion(project, e):
    """(what, text) of a suggestion of one change, as the issue form and propose_change have it."""
    if e.get("lang", "en") != "en" or e.get("keepOldName") is False:
        return None
    if e["edit"] == "rename":
        return "name", e["to"]
    if e["edit"] == "move" and e["to"]:
        return "broader", "; ".join(name(project, x) for x in e["to"])
    if e["edit"] in ("setText", "addText", "addLink") and e["field"] in SINGLE:
        return SINGLE[e["field"]], name(project, e["to"]) if e["edit"] == "addLink" else e.get("to", e.get("text"))
    return None


def change_lines(project, e):
    """The lines of the website's Suggest mode (editor/suggest.js)."""
    kind, lang = e["edit"], e.get("lang", "")
    if kind == "rename" and (e["keepOldName"] or lang != "en"):
        return [f'- Name ({lang}): {json.dumps(e["to"])}']
    if kind == "setText":
        return [f'- {FIELD[e["field"]].one.capitalize()} ({lang}): {json.dumps(e["to"])}']
    if kind in ("addText", "removeText"):
        return [f'- {kind[:-4].capitalize()} {FIELD[e["field"]].one} ({lang}): {json.dumps(e["text"])}']
    if kind in ("addLink", "removeLink"):
        return [f'- {kind[:-4].capitalize()} {FIELD[e["field"]].one}: {json.dumps(name(project, e["to"]))}']
    if kind == "move":
        return [f'- {op} broader term: {json.dumps(name(project, x))}' for op, xs in (("Add", e["to"]), ("Remove", e["from"])) for x in xs]
    return None


def sheet(project, e, term):
    """The module's sheet with the term's cells changed. The sheet lists the other names itself, so what becomes of
    the old name is typed there too."""
    exported = export(project, ["fleet"])
    cols, rows = exported.columns, [list(r) for r in exported.rows]
    row = next(r for r in rows if r[0] == term)

    def cell(column, change):
        i = cols.index(column if e.get("lang", "en") == "en" else f"{column}@{e['lang']}")
        row[i] = change(row[i])

    def items(change, sep="; "):
        return lambda old: sep.join(change([x for x in old.split(sep) if x]))

    kind = e["edit"]
    if kind == "rename":
        cell("label", lambda _: e["to"])
        cell("synonyms", items(lambda xs: [x for x in xs if x.casefold() != e["to"].casefold()]
                               + ([e["from"]] if e["keepOldName"] and e["from"].casefold() != e["to"].casefold() else [])))
    elif kind == "setText":
        cell(FIELD[e["field"]].sheet["column"], items(lambda xs: [e["to"], *(x for x in xs if x != e["from"])], "\n"))
    elif kind in ("addText", "removeText"):
        change = (lambda xs: [*xs, e["text"]]) if kind == "addText" else (lambda xs: [x for x in xs if x != e["text"]])
        cell(FIELD[e["field"]].sheet["column"], items(change, "; " if e["field"] == "otherName" else "\n"))
    elif kind == "setList":
        cell(FIELD[e["field"]].sheet["column"], lambda _: "; ".join(e["to"]))
    elif kind in ("addLink", "removeLink"):
        other = name(project, e["to"])
        cell(FIELD[e["field"]].sheet["column"], items((lambda xs: [*xs, other]) if kind == "addLink" else (lambda xs: [x for x in xs if x != other])))
    elif kind == "move":
        cell("broader", lambda _: "; ".join(name(project, x) for x in e["to"]))
    elif kind == "setStatus":
        cell("status", lambda _: e["to"])
    return [list(cols), *rows]


# -- the test ---------------------------------------------------------------------------------------------------------


def results(config, e, term):
    """{route: {path: text}} for every route that can make edit `e` on `term`."""
    project = load_project(config)
    iri, out = URIRef(T + term), {}

    def add(route, plan):
        assert not getattr(plan, "problems", None), f"{route}: {plan.problems}"
        out[route] = {p.relative_to(config.root).as_posix(): text for p, text in plan.files.items()}

    if one := one_suggestion(project, e):
        what, text = one
        current = e["from"] if e["edit"] == "setText" else ""
        add("a suggestion", plan_change(project, Suggestion(issue=1, kind="change", term=iri, what=what, text=text, current=current)))
        if what != "usage":  # not offered to assistants: a usage rule changes what they are told themselves
            add("an assistant's proposal", plan_change(project, proposal(project, {"kind": "change", "term": term, "what": what, "text": text, "why": "x"})))
    if lines := change_lines(project, e):
        add("Suggest mode", plan_change(project, Suggestion(issue=1, kind="change", term=iri, what="several", text="\n".join(lines))))
    table = sheet(project, e, term)
    add("the spreadsheet", plan_import(project, table, "fleet"))
    if shutil.which("node"):
        r = subprocess.run(["node", str(HERE / "js" / "edit_routes.mjs")], capture_output=True, text=True, input=json.dumps(
            {"settings": editor_settings(config, "local"), "files": snapshot(config)["files"], "iri": iri, "edit": e, "table": table, "module": "fleet"}))
        assert r.returncode == 0, r.stderr
        out |= json.loads(r.stdout)
    return out


@pytest.fixture
def lorry(config):
    prefixes = "".join(f"@prefix {p}: <{ns}> .\n" for p, ns in config.all_prefixes().items())
    path = config.root / "vocab" / "fleet" / "lorry.ttl"
    path.write_text(file_text(config, parse_turtle(prefixes + DATA["term"], "lorry")), encoding="utf-8")
    return load_config(config.root)


@pytest.mark.parametrize("case", DATA["cases"], ids=lambda c: c["case"])
def test_every_way_to_make_an_edit_gives_the_same_file(lorry, case):
    e = case["edit"]
    term = e.get("term", "lorry")
    path = f"vocab/fleet/{term}.ttl"
    prefixes = "".join(f"@prefix {p}: <{ns}> .\n" for p, ns in lorry.all_prefixes().items())

    def statements(lines):
        return parse_turtle(prefixes + "".join(f"t:{term} {x} .\n" for x in lines), "case")

    before = Graph() + load_project(lorry).files[lorry.root / path]
    gone = statements(case["removes"])
    assert all(t in before for t in gone), "the case removes something the term doesn't have"
    expected = file_text(lorry, before - gone + statements(case["adds"]))
    found = results(lorry, e, term)
    assert len(found) >= (3 if shutil.which("node") else 1), sorted(found)  # at least the form and both spreadsheets
    different = {route: files for route, files in found.items() if files != {path: expected}}
    assert not different, "\n\n".join(f"{route}:\n{json.dumps(files, indent=1, ensure_ascii=False)}" for route, files in different.items()) \
        + f"\n\nexpected:\n{expected}"


def test_the_cases_cover_every_edit_and_field_that_a_term_shares_with_them():
    """edits.js says at its top which edits there are; a new one needs a case. Sources, experts and new terms have no
    cell or box that works the same way: test_suggestions.py has them. test_spreadsheet.py has groups."""
    edits = [c["edit"] for c in DATA["cases"]]
    known = set(re.findall(r"^//   (\w+)  ", (EDITOR / "edits.js").read_text(encoding="utf-8"), re.MULTILINE))
    assert known - {e["edit"] for e in edits} == {"addTerm", "setGroups"}
    lines = (EDITOR / "edits.js").read_text(encoding="utf-8").split("const LINE_FIELDS = ", 1)[1].split("]", 1)[0]
    assert "...SOURCE_FIELDS" in lines  # quotedFrom and source
    assert set(re.findall(r'"(\w+)"', lines)) - {e.get("field") for e in edits} == {"name", "broader", "expert"}
