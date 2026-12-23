"""What the editor loads before its first screen, and what it loads when it is used (editor/loading.js)."""

import gzip
import re

from termloom.publishing.editor_site import EDITOR_DIR, EDITOR_FILES, editor_page, first_load, write_editor

BUDGET = 340  # KB of scripts before the first screen, compressed as a web server does
IMPORTED = re.compile(r'\bimport\("\./([\w-]+\.js)"\)')


def source(name: str) -> str:
    return (EDITOR_DIR / name).read_text(encoding="utf-8")


def on_demand() -> set[str]:
    return set(IMPORTED.findall(source("loading.js")))


def test_the_first_screen_stays_within_its_budget():
    sizes = {name: len(gzip.compress((EDITOR_DIR / name).read_bytes(), 6)) / 1024 for name in first_load()}
    largest = ", ".join(f"{n} {sizes[n]:.0f}" for n in sorted(sizes, key=sizes.__getitem__, reverse=True)[:8])
    assert sum(sizes.values()) < BUDGET, f"{sum(sizes.values()):.0f} KB; the largest: {largest}"


def test_what_loads_when_it_is_used_is_not_in_the_first_load():
    parts = on_demand()
    assert {"articles.js", "ontologyview.js", "reviewroomview.js", "sheet.js"} <= parts <= set(EDITOR_FILES)
    assert not parts & set(first_load())
    assert not {"katex.js", "markdownit.js", "mdfootnote.js"} & set(first_load())


def test_only_loading_js_loads_on_demand():
    """The libraries' own files aside. In one place, the list of what loads later can be read and checked."""
    vendored = {"katex.js", "markdownit.js", "mdfootnote.js"}
    assert [n for n in EDITOR_FILES if n.endswith(".js") and n not in vendored and re.search(r"\bimport\(", re.sub(r"//.*|/\*[\s\S]*?\*/", "", source(n)))] == ["loading.js"]


def test_the_page_names_the_first_scripts(config, tmp_path):
    """So that the browser asks for them at once; at the same address as the imports, or it loads them twice."""
    page = editor_page(config, "local")
    assert re.findall(r'<link rel="modulepreload" href="([^"]+)">', page) == first_load()
    assert page.index("Content-Security-Policy") < page.index("modulepreload") < page.index('<script type="module"')

    write_editor(config, tmp_path / "edit", version="abc")
    site = (tmp_path / "edit/index.html").read_text(encoding="utf-8")
    assert re.findall(r'<link rel="modulepreload" href="([^"]+)">', site) == [f"{n}?v=abc" for n in first_load()]
    written = (tmp_path / "edit/loading.js").read_text(encoding="utf-8")
    assert re.findall(r'\bimport\("\./([^"]+)"\)', written) == [f"{n}?v=abc" for n in IMPORTED.findall(source("loading.js"))]
