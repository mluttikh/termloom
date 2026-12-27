"""Saved views: files in views/ that the editor writes and the local editor checks (views.py)."""

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from termloom.apps.editing import EditError, LocalEditor
from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.files.views import FACETS, ViewError, canonical, check, is_view_path
from termloom.model.project_data import snapshot
from termloom.publishing.site import SiteBuilder

ROOT = Path(__file__).parents[1]


def test_a_view_file_is_checked():
    assert check('{"title": "Drafts", "filters": {"status": ["draft"]}, "query": ""}')["title"] == "Drafts"
    for bad, why in [("[]", "not a view"), ('{"title": ""}', "needs a title"), ('{"title": "x", "sort": 1}', "unknown key"),
                     ('{"title": "x", "filters": {"colour": ["red"]}}', "unknown facet"),
                     ('{"title": "x", "filters": {"status": "draft"}}', "must be a list"), ("{", "not JSON")]:
        with pytest.raises(ViewError, match=why):
            check(bad)
    assert is_view_path("views/drafts-2.json")
    assert not any(map(is_view_path, ["views/../x.json", "views/a/b.json", "views/Drafts.json", "other/x.json"]))


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node.js")
def test_the_editor_writes_views_as_termloom_does():
    view = {"title": "Réception & co", "filters": {"module": ["shipping"], "definition": ["missing"]}, "query": "pal"}
    script = ("import('./src/termloom/editor/facets.js').then(m => process.stdout.write(m.viewText("
              + json.dumps(view) + ")))")
    r = subprocess.run(["node", "-e", script], cwd=ROOT, capture_output=True, text=True, check=True)
    assert r.stdout == canonical(check(r.stdout))


def test_the_local_editor_saves_views_and_only_good_ones(config):
    editor = LocalEditor(config)
    good = canonical({"title": "Drafts", "filters": {"status": ["draft"]}, "query": ""})
    editor.write("views/drafts.json", good, None)
    assert (config.root / "views/drafts.json").read_text() == good
    assert snapshot(config)["views"] == {"views/drafts.json": good}
    with pytest.raises(EditError, match="can't be saved"):
        editor.write("views/bad.json", '{"title": ""}\n', None)
    with pytest.raises(EditError, match="differently"):
        editor.write("views/ugly.json", '{"title":"Drafts"}', None)
    with pytest.raises(EditError, match="Not a term"):
        editor.write("views/../ontology.json", good, None)


T = "https://example.org/test/"


def test_a_picture_or_a_map_is_a_view():
    pic = check(json.dumps({"title": "Trucks", "connections": {"focus": T + "truck", "open": [T + "vehicle"], "hidden": ["related"]}}))
    assert pic["connections"]["focus"] == T + "truck"
    assert check('{"title": "Fleet", "map": {"of": "terms", "at": "fleet", "colour": "definition"}}')["map"]["of"] == "terms"
    for bad, why in [('{"title": "x", "connections": {}}', "needs a focus"),
                     ('{"title": "x", "connections": {"focus": "a", "hidden": ["friends"]}}', "unknown kind of connection"),
                     ('{"title": "x", "connections": {"focus": "a", "zoom": 2}}', "unknown key"),
                     ('{"title": "x", "connections": {"focus": "a"}, "filters": {}}', "no filters"),
                     ('{"title": "x", "connections": {"focus": "a"}, "map": {"of": "terms"}}', "not both"),
                     ('{"title": "x", "map": {"of": "concepts"}}', '"of"'),
                     ('{"title": "x", "map": {"of": "terms", "colour": "pink"}}', "unknown colour")]:
        with pytest.raises(ViewError, match=why):
            check(bad)


def test_the_editor_writes_pictures_and_maps_as_termloom_does():
    from termloom.model import engine

    facets = engine.module("facets")
    for view in ({"title": "Trucks", "description": "For the fleet team", "connections": {"focus": T + "truck", "open": [T + "vehicle"], "hidden": ["related", "broader"]}},
                 {"title": "Trucks", "connections": {"focus": T + "truck"}},
                 {"title": "Fleet", "map": {"of": "classes", "at": "fleet", "colour": "status"}},
                 {"title": "Drafts", "filters": {"status": ["draft"]}, "query": "x"}):
        text = facets.call("viewText", view)
        assert text == canonical(check(text))
        back = facets.call("readView", text)
        assert back["title"] == view["title"] and ("connections" in back) == ("connections" in view) and ("map" in back) == ("map" in view)


def test_the_lists_of_connections_and_colours_are_the_editors():
    """views.py RELATIONS and COLOURS are lens.js RELATIONS and map.js MODES."""
    import re

    from termloom.files import views

    lens = (ROOT / "src/termloom/editor/lens.js").read_text()
    block = lens[lens.index("export const RELATIONS = {"):lens.index("};", lens.index("export const RELATIONS = {"))]
    assert tuple(re.findall(r"^  ([a-z]+):", block, re.MULTILINE)) == views.RELATIONS
    m = (ROOT / "src/termloom/editor/map.js").read_text()
    block = m[m.index("export const MODES = {"):m.index("\n};", m.index("export const MODES = {"))]
    assert tuple(re.findall(r"^  ([a-z]+):", block, re.MULTILINE)) == views.COLOURS


def test_validate_says_when_a_view_shows_what_is_gone(config):
    from termloom.files.project import load_project
    from termloom.services.validate import validate

    (config.root / "views").mkdir()
    (config.root / "views/trucks.json").write_text(canonical({"title": "Trucks", "connections": {"focus": T + "truck"}}))
    (config.root / "views/gone.json").write_text(canonical({"title": "Gone", "connections": {"focus": T + "boat", "open": [T + "truck", T + "ship"]}}))
    (config.root / "views/map.json").write_text(canonical({"title": "Map", "map": {"of": "terms", "at": "harbour"}}))
    (config.root / "views/fleet.json").write_text(canonical({"title": "Fleet", "map": {"of": "terms", "at": "fleet"}}))
    (config.root / "views/bad.json").write_text('{"title": "Bad", "map": {"of": "nothing"}}\n')
    found = [(i.rule, i.file, i.message) for i in validate(load_project(config)) if i.rule.startswith("view")]
    assert {(r, f) for r, f, _ in found} == {("view-target", "views/gone.json"), ("view-target", "views/map.json"), ("view", "views/bad.json")}
    gone = [m for r, f, m in found if f == "views/gone.json"]
    assert any(T + "boat" in m for m in gone) and any(T + "ship" in m and T + "truck" not in m for m in gone)


def test_the_website_shows_the_saved_pictures(config, tmp_path):
    from termloom.files.project import load_project
    from termloom.publishing.site import SiteBuilder

    (config.root / "views").mkdir()
    (config.root / "views/trucks.json").write_text(canonical({"title": "Trucks and what they are", "description": "For the fleet team",
                                                              "connections": {"focus": T + "truck", "hidden": ["related"]}}))
    (config.root / "views/fleet.json").write_text(canonical({"title": "The fleet, by definition", "map": {"of": "terms", "at": "fleet", "colour": "definition"}}))
    (config.root / "views/van.json").write_text(canonical({"title": "Vans", "map": {"of": "terms", "at": T + "van"}}))
    (config.root / "views/drafts.json").write_text(canonical({"title": "Drafts", "filters": {"status": ["draft"]}, "query": ""}))
    out = tmp_path / "site"
    SiteBuilder(load_project(config), out).build()
    index = (out / "views.html").read_text()
    assert "Drafts" not in index  # a table view is the editor's
    assert 'href="views/trucks.html"' in index and 'href="map.html#terms&amp;m=fleet&amp;colour=definition"' in index
    assert 'href="map.html#terms&amp;at=c/van.html"' in index
    page = (out / "views/trucks.html").read_text()
    assert "Trucks and what they are" in page and "For the fleet team" in page and 'class="lens"' in page
    assert 'href="../c/vehicle.html"' in page and 'href="../c/truck.html"' in page
    assert "Driver" not in page.split('class="lens"')[1].split("</figure>")[0]  # related: hidden, as saved
    assert "flowchart BT" in page and 'href="trucks.svg"' in page
    svg = (out / "views/trucks.svg").read_text()
    assert svg.startswith("<?xml") and "<style>" in svg and 'role="img"' in svg and "aria-hidden" not in svg
    assert 'href="../views.html">Pictures</a>' in (out / "c/truck.html").read_text()  # in the menu


def test_every_connections_picture_of_the_demo_fits_a_page(tmp_path):
    """On a laptop (a place of 604px in a window of 1280px) it fits with text of 11px, and else, as on a phone, the page
    has it in one column of at most 290px. The browser chooses (lenspage.js)."""
    out = tmp_path / "site"
    SiteBuilder(load_project(load_config(ROOT / "examples" / "acme-logistics")), out).build()
    pictures = 0
    for page in [*out.glob("c/*.html"), *out.glob("o/*.html")]:
        html = page.read_text(encoding="utf-8")
        for place, width in re.findall(r'<div class="lens-scroll( lens-across| lens-down|)"><svg class="lens" style="min-width:(\d+)px"', html):
            pictures += 1
            assert int(width) <= (604 if place == " lens-across" else 290), f"{page.name}: {width}px{place}"
    assert pictures > 100


def test_a_view_may_filter_on_every_facet_of_the_table():
    table = (ROOT / "src/termloom/editor/facets.js").read_text(encoding="utf-8").split("export const FACETS", 1)[1].split("];", 1)[0]
    assert sorted(re.findall(r'\{ key: "(\w+)"', table)) == sorted(FACETS)
