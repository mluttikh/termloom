"""The editor's "How this works" links (parts.js HELP) lead to a guide page and, where they name one, a heading on it; the
question marks (words.js) lead to the page that explains their words in full."""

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


def words() -> list[dict]:
    text = (ROOT / "src/termloom/editor/words.js").read_text(encoding="utf-8")
    start = text.index("\nexport const WORDS = ") + len("\nexport const WORDS = ")
    return json.loads(text[start:text.index("\n];", start) + 2])


def test_the_documentation_explains_each_word_in_full():
    page = (ROOT / "docs/concepts/building-blocks.md").read_text(encoding="utf-8")
    parts = dict(re.findall(r"^### (.+)\n([\s\S]*?)(?=^##|\Z)", page, re.MULTILINE))
    found = words()
    assert [w["name"] for w in found] == list(parts)
    for w in found:
        assert len(w["say"]) <= 160, w["name"]
        assert sum(k in w for k in ("field", "section", "kind")) == 1, f"{w['name']}: where on the form?"
        assert parts[w["name"]].startswith(f"\n{w['say']}\n"), f"{w['name']}: not the editor's sentences"
        for part in ("**The mistake to watch for**", "**How to do it:**", f'!!! abstract "Formal definition: `{w["formal"]}`"', "The standard: ",
                     '??? note "Compared with a database"'):
            assert part in parts[w["name"]], f"{w['name']}: {part}"
        leads_somewhere(f"concepts/building-blocks/#{slug(w['name'])}")
