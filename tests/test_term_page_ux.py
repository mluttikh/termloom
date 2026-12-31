"""The term page's first lines and feedback panel (GUI proposal, wave 1): who looks after the term under its name,
two feedback buttons with one set of names, and no setup advice for the site's readers."""

import json
import re

import pytest

from termloom.apps.cli import main
from termloom.apps.scaffold import init_project
from termloom.changes.authoring import add_module_to_config, import_csv
from termloom.files.config import ConfigError, load_config
from termloom.files.project import load_project
from termloom.publishing.site import SiteBuilder


def test_the_fact_box_says_who_looks_after_it(config, tmp_path):
    """Beside the lead (item 23): the module, the steward, when it changed, its short form and its data, and
    Ask a question; on the website it goes beside the page (app.js)."""
    out = tmp_path / "site"
    SiteBuilder(load_project(config), out).build()
    page = (out / "c" / "truck.html").read_text(encoding="utf-8")
    box = page[page.index('<aside class="facts-box" aria-label="About this term">'):]
    box = box[:box.index("</aside>")]
    assert "<dt>Steward</dt>" in box and "@fleet-owner" in box and '<a href="#ask">Ask a question</a>' in box
    assert '<dt>Subject</dt><dd><a href="../m/fleet.html">Fleet</a></dd>' in box
    # Item 26: one menu for using the page: copying it, the page as data, the file on GitHub; nothing else in the box.
    menu = box[box.index('<details class="page-actions"><summary>Use this page</summary>'):]
    assert '<button type="button" class="pa-item js-only" data-copy-url="truck.md">Copy as Markdown' in menu
    assert 'data-copy="https://example.org/' in menu and "Ask Claude" not in menu  # AI chats: only when turned on
    assert ('<span class="pa-label">As data</span> <a href="truck.md">Markdown</a> · <a href="truck.ttl">Turtle</a> · '
            '<a href="truck.jsonld">JSON-LD</a> · <a href="truck.json">JSON</a>') in menu
    assert "<dt>As data</dt>" not in box and "View on GitHub" not in page
    assert (out / "c" / "truck.md").read_text(encoding="utf-8").startswith("# Truck\n")
    assert '<link rel="alternate" type="text/markdown" href="truck.md">' in page
    assert 'class="meta muted small"' not in page
    assert "facts-box" in (out / "assets" / "app.js").read_text(encoding="utf-8")
    assert 'id="ask"' in page  # where it jumps to
    # Two buttons; the kinds of change under the second, with the same names as on feedback.html.
    start = page.index('<aside class="feedback"')
    aside = page[start:page.index("</aside>", start)]
    assert 'class="btn primary"' in aside and ">Ask or comment<" in aside
    assert '<summary class="btn">Suggest a change</summary>' in aside
    assert "Comment or ask a question" not in page and "Suggest changes" not in page
    assert '<p class="fb-jump">Is this right?' in page  # on a phone, under the definition
    assert "Ask or comment" in (out / "feedback.html").read_text(encoding="utf-8")


def test_without_feedback_readers_see_no_setup_advice(tmp_path, capsys):
    root = tmp_path / "p"
    init_project(root, title="Plain", base_iri="https://example.org/plain/", prefix="p")
    add_module_to_config(load_config(root), "fleet", "Fleet", "vocabulary", "")
    (root / "g.csv").write_text("id,module,label,definition\ntruck,fleet,Truck,A large motor vehicle.\n")
    import_csv(load_config(root), root / "g.csv")
    assert main(["-C", str(root), "build", "--out", str(tmp_path / "site")]) == 0
    page = (tmp_path / "site" / "c" / "truck.html").read_text(encoding="utf-8")
    assert "ontology.yaml" not in page and "not set up" not in page
    assert '<aside class="feedback"' not in page and "fb-jump" not in page
    assert "Add github.repo" in capsys.readouterr().err  # said to whoever builds it


def test_links_to_terms_get_a_hover_card(config, tmp_path):
    """Item 24: from the term's .json, on hover or keyboard focus; Escape closes it; not on touch screens."""
    out = tmp_path / "site"
    SiteBuilder(load_project(config), out).build()
    app = (out / "assets" / "app.js").read_text(encoding="utf-8")
    cards = app[app.index("hover cards"):]
    for part in ('role", "tooltip"', "aria-describedby", '"Escape"', "(hover: hover) and (pointer: fine)", "focus-visible",
                 '.replace(/\\.html$/, ".json")'):
        assert part in cards, part
    data = json.loads((out / "c" / "truck.json").read_text(encoding="utf-8"))
    assert data["where"][0] == "Fleet"
    # The Connections picture's boxes are links to term pages too: they get the card (a preview of each box).
    skip = re.search(r'const SKIP = "([^"]*)"', cards).group(1)
    assert "lens" not in skip and "svg" not in skip and 'closest("a[href]")' in cards and 'getAttribute("href")' in cards
    assert 'querySelectorAll("svg.lens a g > title")) t.remove()' in cards  # not the browser's tooltip as well


def test_ai_chats_are_offered_only_when_turned_on(project_dir, tmp_path):
    """site.ai_chats: the reader's question goes to an outside service, so a project lists the chats it offers."""
    cfg_file = project_dir / "ontology.yaml"
    raw = cfg_file.read_text(encoding="utf-8")
    import yaml

    data = yaml.safe_load(raw)
    data["site"] = {**(data.get("site") or {}), "url": "https://terms.example.org/", "ai_chats": ["claude"]}
    cfg_file.write_text(yaml.safe_dump(data, sort_keys=False), encoding="utf-8")
    out = tmp_path / "site"
    SiteBuilder(load_project(load_config(project_dir)), out).build()
    page = (out / "c" / "truck.html").read_text(encoding="utf-8")
    assert '<a class="pa-item" href="https://claude.ai/new?q=Read%20https%3A%2F%2Fterms.example.org%2Fc%2Ftruck.md' in page
    assert "ChatGPT" not in page
    data["site"]["ai_chats"] = ["bard"]
    cfg_file.write_text(yaml.safe_dump(data, sort_keys=False), encoding="utf-8")
    with pytest.raises(ConfigError, match="claude, chatgpt"):
        load_config(project_dir)
