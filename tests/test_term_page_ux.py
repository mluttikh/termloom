"""The term page's first lines and feedback panel (GUI proposal, wave 1): who looks after the term under its name,
two feedback buttons with one set of names, and no setup advice for the site's readers."""

import json

from termloom.authoring import add_module_to_config, import_csv
from termloom.cli import main
from termloom.config import load_config
from termloom.project import load_project
from termloom.scaffold import init_project
from termloom.site import SiteBuilder


def test_the_fact_box_says_who_looks_after_it(config, tmp_path):
    """Beside the lead (item 23): the module, the steward, when it changed, its short form and its data, and
    Ask a question; on the website it goes beside the page (app.js)."""
    out = tmp_path / "site"
    SiteBuilder(load_project(config), out).build()
    page = (out / "c" / "truck.html").read_text(encoding="utf-8")
    box = page[page.index('<aside class="facts-box" aria-label="About this term">'):]
    box = box[:box.index("</aside>")]
    assert "<dt>Steward</dt>" in box and "@fleet-owner" in box and '<a href="#ask">Ask a question</a>' in box
    assert '<dt>Module</dt><dd><a href="../m/fleet.html">Fleet</a></dd>' in box
    assert '<dt>As data</dt><dd><a href="truck.ttl">Turtle</a> · <a href="truck.jsonld">JSON-LD</a> · <a href="truck.json">JSON</a></dd>' in box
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
    add_module_to_config(load_config(root), "fleet", "Fleet", "taxonomy", "")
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
