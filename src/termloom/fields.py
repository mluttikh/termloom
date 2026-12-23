"""What each field of a term, class, property or individual is called: read from editor/fields.js, the one list that the
editor, the checks and this package share. The keys of an entry are explained there."""

from __future__ import annotations

import json
from pathlib import Path

from rdflib import URIRef

from .namespaces import STANDARD_PREFIXES

SOURCE = Path(__file__).parent / "editor" / "fields.js"


class Field:
    def __init__(self, entry: dict):
        self.id: str = entry["id"]
        self.one: str = entry["one"]
        self.many: str = entry["many"]
        self.with_article: str = entry.get("a") or f"{'an' if self.one[0] in 'aeiou' else 'a'} {self.one}"
        self.list: bool = entry.get("list", False)
        self.change: str = entry.get("change", "")  # "minor", "language", or "" (major, or routing.py says when)
        self.told: bool = entry.get("told", False)
        self.sheet: dict = entry.get("sheet", {})
        self.properties = [URIRef(STANDARD_PREFIXES[prefix] + name) for prefix, name in
                           (p.split(":") for p in entry.get("properties", []))]

    @property
    def changed(self) -> str:
        """Its name in a list of what changed: "definition", "examples"."""
        return self.many if self.list else self.one


def _read(text: str) -> list[Field]:
    begin = "\nexport const FIELDS = "
    start = text.index(begin) + len(begin)
    return [Field(entry) for entry in json.loads(text[start:text.index("\n];", start) + 2])]


FIELDS = _read(SOURCE.read_text(encoding="utf-8"))
BY_PROPERTY = {p: f for f in FIELDS for p in f.properties}
#: The fields with a column in a spreadsheet, by column.
BY_COLUMN = {f.sheet["column"]: f for f in FIELDS if f.sheet}
