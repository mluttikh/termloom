"""The editor's screens as one text, for the tests that read what they do: app.js and the files that share its things
(editor/shared.js), with E.V, E.go(…) as they would be in app.js: V, go(…)."""

import re
from pathlib import Path

EDITOR = Path(__file__).resolve().parents[1] / "src" / "termloom" / "editor"
SHARED = 'from "./shared.js"'


def screens() -> str:
    files = {p.name: p.read_text(encoding="utf-8") for p in sorted(EDITOR.glob("*.js"))}
    parts = [files.pop("app.js"), *(t for t in files.values() if SHARED in t)]
    return re.sub(r"\bE\.(?=[A-Za-z])", "", "\n".join(parts))
