"""The drawings in the documentation: a page takes the SVG file in, so it has to be safe to put into a page, to say what it
shows to who can't see it, and to have the colours of the design kit."""

import re
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
PICTURES = sorted((ROOT / "docs/assets/pictures").glob("*.svg"))
PAGES = {p: p.read_text(encoding="utf-8") for p in (ROOT / "docs").rglob("*.md")}
CSS = (ROOT / "docs/stylesheets/pictures.css").read_text(encoding="utf-8")


def test_each_picture_is_used_and_says_what_it_shows():
    assert PICTURES
    for file in PICTURES:
        taken_in = [t for t in PAGES.values() if f'<div class="picture">\n--8<-- "docs/assets/pictures/{file.name}"\n</div>' in t]
        beside_words = [t for t in PAGES.values() if re.search(rf"\| !\[\]\(\S*/pictures/{file.name}\) \w", t)]
        assert taken_in or beside_words, file.name
        svg = ElementTree.fromstring(file.read_text(encoding="utf-8"))
        assert not {e.tag.rpartition("}")[2] for e in svg.iter()} & {"script", "style", "foreignObject", "image"}, file.name
        if taken_in:
            assert svg.get("role") == "img" and len(svg.get("aria-label", "")) > 60, file.name
            assert "\n\n" not in file.read_text(encoding="utf-8"), f"{file.name}: an empty line ends the drawing in Markdown"
            assert svg.get("viewBox", "").startswith("0 0 360 "), f"{file.name}: as wide as a phone, so that its text stays readable"


def test_the_pictures_have_a_look_for_each_class_and_the_colours_of_the_kit():
    for file in PICTURES:
        for classes in re.findall(r'class="([^"]+)"', file.read_text(encoding="utf-8")):
            assert all(f".{c}" in CSS for c in classes.split()), f"{file.name}: {classes}"
    kit = (ROOT / "docs/design-kit/tokens.css").read_text(encoding="utf-8")
    assert set(re.findall(r"#[0-9a-f]{6}", CSS)) <= set(re.findall(r"#[0-9a-f]{6}", kit))
