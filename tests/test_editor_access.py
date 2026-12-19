"""Without the right to change the vocabulary, a way to add something leads to sign-in rather than to a form that
can't be saved (app.js mayChange). A visitor of a published editor once got "Cannot read properties of null"."""

import re
from pathlib import Path

APP = (Path(__file__).resolve().parents[1] / "src/termloom/editor/app.js").read_text(encoding="utf-8")


def body(name: str) -> str:
    start = APP.index(f"function {name}(")
    return APP[start:APP.index("\n}\n", start)]


def test_the_new_term_panel_asks_first():
    first = body("quickAdd").split("\n")[1].strip()
    assert first == "if (!mayChange()) return;"


def test_the_sidebar_buttons_that_add_ask_first():
    for button in ("ed-new-class", "ed-new-property", "ed-new-article"):
        line = re.search(rf'\$\("#{button}"\)\.addEventListener\("click", (.+)\);', APP).group(1)
        assert "mayChange()" in line, button


def test_without_a_sign_in_it_leads_to_signing_in():
    rule = body("mayChange")
    assert 'go("signin")' in rule and "canWrite" in rule
