"""Several examples per term (skos:example, one text each): in spreadsheets one per line, in termloom add term and CSV
import (the editor's form: tests/js/model.test.mjs)."""

import pytest
from rdflib import Literal, URIRef
from rdflib.namespace import SKOS

from termloom.apps.cli import main
from termloom.changes.authoring import import_csv
from termloom.changes.spreadsheet import VERSION, apply_import, export, plan_import
from termloom.files.config import load_config
from termloom.files.project import load_project

T = "https://example.org/test/"
pytestmark = pytest.mark.filterwarnings("ignore:ConjunctiveGraph is deprecated:DeprecationWarning")


def table(sheet):
    return [list(sheet.columns), *[list(r) for r in sheet.rows]]


def examples(config, term: str) -> set[str]:
    g = load_project(load_config(config.root)).data
    return {str(o) for o in g.objects(URIRef(T + term), SKOS.example) if isinstance(o, Literal) and o.language == "en"}


def test_the_spreadsheet_has_one_example_per_line_and_takes_the_old_column_name(config):
    truck = config.root / "vocab/fleet/truck.ttl"
    truck.write_text(truck.read_text().replace("a skos:Concept ;\n", 'a skos:Concept ;\n    skos:example "A Volvo FH."@en, "A DAF\\nXF."@en ;\n', 1))
    project = load_project(config)
    tbl = table(export(project, ["fleet"]))
    col = tbl[0].index("examples")
    row = next(r for r in tbl[1:] if r[0] == "truck")
    assert row[col] == "A DAF XF.\nA Volvo FH."  # one per line; a line break inside one becomes a space
    assert not plan_import(project, tbl, "fleet").changes
    row[col] = "A DAF XF.\r\nA Scania R."
    plan = plan_import(project, tbl, "fleet")
    assert [c.sentence for c in plan.changes] == ["Truck: examples changed"]
    apply_import(plan)
    assert examples(config, "truck") == {"A DAF\nXF.", "A Scania R."}  # the unchanged one is kept as written
    old = table(export(load_project(config), ["fleet"]))  # a sheet made before the column was renamed
    old[0][old[0].index("examples")] = "example"
    van = next(r for r in old[1:] if r[0] == "van")
    before = van[old[0].index(VERSION)]
    van[old[0].index("example")] = "A Ford Transit."
    plan = plan_import(load_project(config), old, "fleet")
    assert [c.sentence for c in plan.changes] == ["Van: examples changed"] and before
    apply_import(plan)
    assert examples(config, "van") == {"A Ford Transit."}


def test_termloom_add_takes_several_examples(config):
    assert main(["-C", str(config.root), "add", "term", "--module", "fleet", "Tractor unit",
                 "--example", "A DAF XF.", "--example", "A Volvo FH."]) == 0
    assert examples(config, "tractor-unit") == {"A DAF XF.", "A Volvo FH."}


def test_csv_import_reads_one_example_per_line(config, tmp_path):
    csv = tmp_path / "terms.csv"
    csv.write_text('label,module,examples\nTractor unit,fleet,"A DAF XF.\nA Volvo FH."\nTrailer,fleet,\n', encoding="utf-8")
    import_csv(config, csv)
    assert examples(config, "tractor-unit") == {"A DAF XF.", "A Volvo FH."}
    old = tmp_path / "old.csv"
    old.write_text("label,module,example\nSemi-trailer,fleet,A Krone Cool Liner.\n", encoding="utf-8")
    import_csv(config, old)
    assert examples(config, "semi-trailer") == {"A Krone Cool Liner."}
