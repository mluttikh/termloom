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


def test_save_is_never_turned_off():
    """A turned-off Save doesn't say why (Primer, Saving): it stays on, and says "No changes to save" beside it."""
    buttons = re.findall(r'const saveBtn = h\("button", \{[^}]*\}', APP)
    assert len(buttons) >= 3 and not any("disabled" in b for b in buttons), buttons
    for name in ("save", "saveItem"):  # the forms' own, not the nested save( of other screens
        start = APP.index(f"async function {name}()")
        assert "return nothingToSave();" in APP[start:APP.index("\n}\n", start)], name
    assert "saveBtn.disabled = !" not in APP


def test_several_values_are_chips_everywhere_in_the_forms():
    """Other names in the + New term panel and a term's experts are chips, as in the full form (chipList): no
    "separated by ;" box. Table view keeps semicolons, as the spreadsheets do."""
    assert "const otherIn = chipList(" in body("quickAdd")
    assert 'chipList(form.experts ||= [], { ro, label: "Experts"' in APP
    assert 'separated by ;"' not in APP and 'separated by ";"' not in APP


def test_the_palette_knows_the_words_people_use():
    """Actions are found by task words (matchAction), the rare ones only when typed for."""
    acts = body("actions")
    for title, word in [("Deprecate this term…", "retire"), ("Change the other names", "synonym"),
                        ("Change the broader term", "parent"), ("download for Excel", "export")]:
        line = next(x for x in acts.splitlines() if title in x)
        assert word in line and ("also:" in line or "fieldAction(" in line), title
    assert "if (!q) return a.rare ? null : a;" in body("matchAction")
    assert "actions().map((a) => matchAction(a, q))" in APP
