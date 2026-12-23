"""The editor's "How this works" links (parts.js HELP) lead to a guide page and, where they name one, a heading on it."""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def slug(heading: str) -> str:
    """The anchor the docs site gives a heading (lower case, punctuation dropped, spaces to hyphens)."""
    text = re.sub(r"[^\w\s-]", "", heading.strip().lower())
    return re.sub(r"\s+", "-", text)


def test_help_links_lead_somewhere():
    app = (ROOT / "src/termloom/editor/parts.js").read_text()
    block = app[app.index("const HELP = {"):]
    block = block[:block.index("};")]
    links = re.findall(r'"((?:guides|concepts)/[^"]+)"', block)
    assert len(links) > 10
    for link in links:
        page, _, anchor = link.partition("#")
        md = ROOT / "docs" / (page.rstrip("/") + ".md")
        assert md.exists(), link
        if anchor:
            heads = {slug(h) for h in re.findall(r"^#{2,4} (.+)$", md.read_text(), re.MULTILINE)}
            assert anchor in heads, f"{link}: no heading with that anchor"
