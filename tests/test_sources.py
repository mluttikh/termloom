"""The website's page Sources (sources.html, editor/sources.js): what the vocabulary rests on, and what names it."""

from rdflib import Graph

from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.publishing.site import SiteBuilder

SOURCE = "\n<https://example.org/test/truck> <http://purl.org/dc/terms/source> <https://trucks.example/rules> .\n"


def build(root, out, cache=None):
    builder = SiteBuilder(load_project(load_config(root)), out, cache=cache)
    builder.build()
    return builder


def read(out, page):
    return (out / page).read_text(encoding="utf-8")


def test_without_a_source_there_is_no_page_and_no_menu_item(config, tmp_path):
    build(config.root, tmp_path / "site")
    assert not (tmp_path / "site/sources.html").exists() and "sources.html" not in read(tmp_path / "site", "index.html")


def test_the_page_lists_what_names_a_source(config, tmp_path):
    root, out = config.root, tmp_path / "site"
    truck = root / "vocab/fleet/truck.ttl"
    truck.write_text(truck.read_text() + SOURCE)
    assert len(Graph().parse(truck)) > 1
    (root / "articles").mkdir()
    (root / "articles/trucks.md").write_text(
        "# Trucks\n\nHeavy[^1], or not[^2].\n\n[^1]: The Office, [rules <for> trucks](http://www.trucks.example/rules#weight), rule 3.\n[^2]: By eye.\n")
    build(root, out)
    page = read(out, "sources.html")
    assert "1 source, with" in page and "Rules &lt;for&gt; trucks</a>" in page and '<span class="muted small">trucks.example</span>' in page
    assert '1 definition: <a href="c/truck.html">Truck</a>' in page
    assert '<a href="a/trucks.html">Trucks</a><br><span class="muted small">The Office, rules &lt;for&gt; trucks, rule 3.</span>' in page
    assert "Footnotes without a web address" in page and "By eye." in page
    assert '<a href="sources.html" aria-current="page">Sources</a>' in page
    assert '<a href="../sources.html">Sources</a>' in read(out, "c/driver.html")


def test_an_address_that_would_run_is_only_text(config, tmp_path):
    truck = config.root / "vocab/fleet/truck.ttl"
    truck.write_text(truck.read_text() + SOURCE.replace("https://trucks.example/rules", "javascript:alert(1)"))
    build(config.root, tmp_path / "site")
    page = read(tmp_path / "site", "sources.html")
    assert "javascript:alert(1)" in page and 'href="javascript' not in page


def test_building_on_the_last_build_the_first_source_reaches_every_menu_and_the_last_leaves_it(config, tmp_path):
    out, cache = tmp_path / "site", tmp_path / "cache"
    truck = config.root / "vocab/fleet/truck.ttl"
    before = truck.read_text()
    build(config.root, out, cache)
    truck.write_text(before + SOURCE)
    build(config.root, out, cache)
    assert "sources.html" in read(out, "c/driver.html") and "Truck" in read(out, "sources.html")
    truck.write_text(before + SOURCE.replace("rules", "laws"))
    assert build(config.root, out, cache).rendered < 5 and "trucks.example/laws" in read(out, "sources.html")
    truck.write_text(before)
    build(config.root, out, cache)
    assert "sources.html" not in read(out, "c/driver.html") and not (out / "sources.html").exists()
