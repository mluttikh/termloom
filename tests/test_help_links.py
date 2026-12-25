"""The editor's "How this works" links (parts.js HELP) lead to a guide page and, where they name one, a heading on it; the
question marks (words.js) lead to the page that explains their words in full."""

import json
import re
from pathlib import Path
from urllib.parse import quote

import rdflib

ROOT = Path(__file__).resolve().parents[1]
# Names that the example has in another form, or only in the text.
SEEN_IN_WORDS = {"owl:disjointWith", "skos:closeMatch", "owl:unionOf"}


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


def test_old_links_to_the_editor_guide_go_on_to_the_right_page():
    script = (ROOT / "docs/javascripts/moved.js").read_text(encoding="utf-8")
    moved = json.loads(script[script.index("{"):script.index("\n};") + 2])
    # The headings the guide had when it was one page, which editors up to 0.16 link to.
    assert {"the-definition-assistant", "notes", "codes", "connections-the-picture", "link-terms-to-other-vocabularies",
            "the-workspace", "on-your-computer"} <= set(moved)
    now = {slug(h) for h in re.findall(r"^#{2,4} (.+)$", (ROOT / "docs/guides/stewards/editor.md").read_text(encoding="utf-8"), re.MULTILINE)}
    assert not now & set(moved), "a heading of the page itself can't lead away from it"
    for to in moved.values():
        leads_somewhere(f"guides/editor/{to}")


def test_each_word_has_a_way_to_say_that_it_is_not_clear():
    page = (ROOT / "docs/concepts/building-blocks.md").read_text(encoding="utf-8")
    parts = re.findall(r"^### (.+)\n([\s\S]*?)(?=^##|\Z)", page, re.MULTILINE)
    for name, text in parts:
        last = text.strip().splitlines()[-1]
        assert last.startswith(f"[Not clear?](https://github.com/mluttikh/termloom/issues/new?title={quote(f'Not clear: {name}')}&"), name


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
        assert sum(k in w for k in ("field", "section", "kind", "mark")) == 1, f"{w['name']}: where on the form?"
        assert parts[w["name"]].startswith(f"\n{w['say']}\n"), f"{w['name']}: not the editor's sentences"
        for part in ("**The mistake to watch for**", "**How to do it:**", f'!!! abstract "Formal definition: `{w["formal"].replace(", ", "`, `")}`"', "The standard: ",
                     '??? note "Compared with a database"'):
            assert part in parts[w["name"]], f"{w['name']}: {part}"
        leads_somewhere(f"concepts/building-blocks/#{slug(w['name'])}")


def test_a_question_mark_has_its_place_on_the_form():
    code = "".join((ROOT / f"src/termloom/editor/{f}.js").read_text(encoding="utf-8") for f in ("ontologyview", "termview", "formview"))
    for w in words():
        if "mark" in w:
            assert f'mark: "{w["mark"]}"' in code, w["name"]
        if w["name"] == "Functional":  # a relationship's form asks "how many", a value's has the characteristics
            assert all(f'field: "{f}"' in code for f in w["field"].split(", "))


def test_the_formal_definitions_are_turtle_that_can_be_read():
    page = (ROOT / "docs/concepts/building-blocks.md").read_text(encoding="utf-8")
    known = {"acme": "https://example.com/acme/", "acmeo": "https://example.com/acme/def/", "acmeid": "https://example.com/acme/id/",
             "skos": str(rdflib.SKOS), "owl": str(rdflib.OWL), "rdfs": str(rdflib.RDFS), "xsd": str(rdflib.XSD)}
    prefixes = "".join(f"@prefix {k}: <{v}> .\n" for k, v in known.items())
    blocks = re.findall(r"^    ```turtle\n([\s\S]*?)^    ```", page, re.MULTILINE)
    assert len(blocks) == len(words())
    for w, block in zip(words(), blocks, strict=True):
        g = rdflib.Graph().parse(data=prefixes + block, format="turtle")
        assert len(g), block
        named = {str(x) for t in g for x in t}
        for name in w["formal"].split(", "):
            prefix, _, local = name.partition(":")
            if name not in SEEN_IN_WORDS:
                assert known[prefix] + local in named, f"{w['name']}: {name} is not in its example"
