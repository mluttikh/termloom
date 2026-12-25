"""The editor's "How this works" links (parts.js HELP) lead to a guide page and, where they name one, a heading on it; so
do those of what a word is like in a database (likeness.js)."""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def slug(heading: str) -> str:
    """The anchor the docs site gives a heading (lower case, punctuation dropped, spaces to hyphens)."""
    text = re.sub(r"[^\w\s-]", "", heading.strip().lower())
    return re.sub(r"\s+", "-", text)


def leads_somewhere(link: str) -> None:
    page, _, anchor = link.partition("#")
    md = ROOT / "docs" / (page.rstrip("/") + ".md")
    assert md.exists(), link
    if anchor:
        heads = {slug(h) for h in re.findall(r"^#{2,4} (.+)$", md.read_text(), re.MULTILINE)}
        assert anchor in heads, f"{link}: no heading with that anchor"


def test_help_links_lead_somewhere():
    app = (ROOT / "src/termloom/editor/parts.js").read_text()
    block = app[app.index("const HELP = {"):]
    block = block[:block.index("};")]
    links = re.findall(r'"((?:guides|concepts)/[^"]+)"', block)
    assert len(links) > 10
    for link in links:
        leads_somewhere(link)


def likeness() -> list[dict]:
    text = (ROOT / "src/termloom/editor/likeness.js").read_text(encoding="utf-8")
    start = text.index("\nexport const LIKENESS = ") + len("\nexport const LIKENESS = ")
    return json.loads(text[start:text.index("\n];", start) + 2])


def test_a_likeness_never_comes_without_its_difference():
    words = likeness()
    assert len({w["name"] for w in words}) == len(words) == 10
    for w in words:
        for part in ("like", "but"):
            assert w[part].endswith(".") and len(w[part]) <= 110, f"{w['name']}: {part}"
        assert sum(k in w for k in ("field", "section", "kind")) == 1, f"{w['name']}: where on the form?"
        leads_somewhere(w["read"])
