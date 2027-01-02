"""One name per thing (docs/contributing/design.md, *One name per thing*): old names don't come back in the
editor, the website templates or the guides."""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLACES = [ROOT / "src/termloom/editor", ROOT / "src/termloom/templates/site", ROOT / "docs"]
# The changelog keeps history; the word list names the old names.
SKIP = {ROOT / "docs/changelog.md", ROOT / "docs/contributing/design.md"}
OLD = [
    r"Table of all terms", r"Board by status", r"[Mm]ap to another vocabulary", r"[Gg]raph of the classes",
    r"Suggest an edit", r"Propose a change", r"Give feedback", r"Leave feedback", r"Other actions",
    r'label\("Also called"', r">Also called<", r"<th>Synonyms</th>",
    r"On their own", r"[Nn]ot ready for AI", r"Problems by rule", r"Also in the file", r'"Identity"',
    r">Collections?<", r">Term sets?<",
    r'"Used for"', r'"Used on"', r">Used on<", r'"Links to"', r"Never together with", r"Follows from", r"Passes along",
]


def test_old_names_are_gone():
    found = []
    for place in PLACES:
        for path in place.rglob("*"):
            if path.suffix not in {".js", ".html", ".md", ".css"} or path in SKIP:
                continue
            text = path.read_text(encoding="utf-8")
            found += [f"{path.relative_to(ROOT)}: {m.group(0)}" for pattern in OLD for m in re.finditer(pattern, text)]
    assert not found, "Use the names in docs/contributing/design.md:\n" + "\n".join(found)
