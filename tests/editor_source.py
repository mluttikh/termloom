"""The editor's screens as one text, for the tests that read what they do: app.js and every file that uses the editor's
state (editor/state.js) or its addresses (editor/nav.js), without the word export."""

import re
from pathlib import Path

EDITOR = Path(__file__).resolve().parents[1] / "src" / "termloom" / "editor"
USED = re.compile(r'from "\./(state|nav)\.js"')


def screens() -> str:
    files = {p.name: p.read_text(encoding="utf-8") for p in sorted(EDITOR.glob("*.js"))}
    parts = [files.pop("app.js"), files["state.js"], files["parts.js"], *(t for t in files.values() if USED.search(t))]
    return re.sub(r"^export (?!\{)", "", "\n".join(parts), flags=re.MULTILINE)
