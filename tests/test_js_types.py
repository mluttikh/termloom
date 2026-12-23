"""scripts/js_types.py: which type reports count as new. (CI runs the check itself; it needs npx.)"""

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import js_types  # noqa: E402

OUT = """src/termloom/editor/lens.js(717,73): error TS2339: Property 'lang' does not exist on type '{ id?: string; }'.
src/termloom/editor/lens.js(20,7): error TS2554: Expected 0 arguments, but got 1.
  Type 'string' is not assignable to type '""'.
src/termloom/editor/katex.js(1,1): error TS2339: Property 'x' does not exist on type 'Y'.
"""


def test_a_report_is_known_by_its_file_and_kind_not_its_line():
    found = js_types.reports(OUT)
    known = js_types.grouped(found)
    assert known == {"lens.js": {"TS2339 lang": 1, "TS2554": 1}}  # not katex.js: others' code
    moved = OUT.replace("717,73", "9,9").replace("id?: string", "id?: string; band?: any")
    assert js_types.compare(js_types.reports(moved), known) == ([], 0)


def test_a_new_report_and_a_solved_one_are_noticed():
    found = js_types.reports(OUT)
    known = js_types.grouped(found)
    more = js_types.reports(OUT + "src/termloom/editor/map.js(3,1): error TS2554: Expected 0 arguments, but got 1.\n")
    assert js_types.compare(more, known) == (["src/termloom/editor/map.js(3,1): error TS2554: Expected 0 arguments, but got 1."], 0)
    assert js_types.compare(found[:1], known) == ([], 1)


def test_a_mistake_in_the_settings_is_not_no_reports():
    with pytest.raises(SystemExit, match="TS5024"):
        js_types.reports("error TS5024: Compiler option 'checkJs' requires a value of type boolean.")
