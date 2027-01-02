"""The releases that CHANGELOG.md names: `termloom release prepare` writes a heading such as `## 1.2.0 (2026-12-30)` for each."""

from __future__ import annotations

import re
from pathlib import Path

CHANGELOG = "CHANGELOG.md"
VERSION = re.compile(r"\d+(\.\d+){0,2}([-+][0-9A-Za-z.-]+)?")
_HEADING = re.compile(rf"(?m)^## ({VERSION.pattern})(?: \((\d{{4}}-\d\d-\d\d)\))?[ \t]*$")


def releases(root: Path) -> list[tuple[str, str]]:
    """(version, date) of every release, newest first; the date is "" when its heading has none."""
    try:
        text = (root / CHANGELOG).read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return []
    return [(m[1], m[4] or "") for m in _HEADING.finditer(text)]
