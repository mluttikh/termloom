"""The website's menu: the sections (Terms, Modules, Articles, Changes, Explore) on one line, with what doesn't fit
under More (assets/app.js), and the page you are on marked."""

import base64
import hashlib
import re
from pathlib import Path

from termloom.changes.authoring import add_module_to_config
from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.publishing.site import SiteBuilder
from termloom.publishing.site_html import nav_current


def current(page: str) -> list[str]:
    nav = page[page.index('<nav class="site-nav"'):page.index("</nav>")]
    return re.findall(r'<a href="[^"]+" aria-current="page">([^<]+)</a>', nav)


def test_the_menu_marks_the_page_you_are_on(config, tmp_path):
    out = tmp_path / "site"
    SiteBuilder(load_project(load_config(config.root)), out).build()
    home = (out / "index.html").read_text(encoding="utf-8")
    assert '<ul class="nav-list">' in home and '<details class="nav-menu nav-more js-only" hidden>' in home
    nav = home[home.index('<nav class="site-nav"'):home.index("</nav>")]
    assert re.findall(r'<a href="([^"]+)"', nav) == ["terms.html", "m/fleet.html", "index.html#modules", "recent.html", "map.html"]
    assert "The module, with its progress" in nav and "Explore</summary>" in nav
    assert current(home) == []
    assert current((out / "m" / "fleet.html").read_text(encoding="utf-8")) == ["Fleet"]
    assert current((out / "c" / "truck.html").read_text(encoding="utf-8")) == ["Fleet"]  # a term: its module
    assert current((out / "map.html").read_text(encoding="utf-8")) == ["Map"]
    assert '<summary aria-current="page">Explore</summary>' in (out / "map.html").read_text(encoding="utf-8")
    assert current((out / "terms.html").read_text(encoding="utf-8")) == ["Terms"]
    assert current((out / "recent.html").read_text(encoding="utf-8")) == ["Changes"]
    assert "function fit()" in (out / "assets" / "app.js").read_text(encoding="utf-8")


def test_terms_a_to_z_and_the_latest_changes(config, tmp_path):
    out = tmp_path / "site"
    SiteBuilder(load_project(load_config(config.root)), out).build()
    terms = (out / "terms.html").read_text(encoding="utf-8")
    names = re.findall(r'<li><a href="c/[^"]+">([^<]+)</a>', terms)
    assert names == sorted(names, key=str.casefold) and "Truck" in names
    assert '<nav class="az" aria-label="Letters">' in terms and 'id="letter-t"' in terms
    recent = (out / "recent.html").read_text(encoding="utf-8")
    assert "<h1>Changes</h1>" in recent  # with the history of the files, or saying it has none


def test_terms_by_subject(config, tmp_path):
    """Every term once, each subject with how many are below it at every level, on a page that needs no JavaScript."""
    fleet = config.root / "vocab" / "fleet"
    van = next(p for p in fleet.rglob("*.ttl") if "t:van" in p.read_text(encoding="utf-8"))
    text = van.read_text(encoding="utf-8")
    broader = re.search(r"skos:broader +t:vehicle", text)
    assert broader
    van.write_text(text.replace(broader.group(), "skos:broader t:truck"), encoding="utf-8")
    out = tmp_path / "site"
    SiteBuilder(load_project(load_config(config.root)), out).build()
    page = (out / "terms-by-subject.html").read_text(encoding="utf-8")
    assert current(page) == ["Terms"]
    assert '<a href="terms-by-subject.html" aria-current="true">By subject</a>' in page
    assert 'href="terms-by-subject.html">By subject</a>' in (out / "terms.html").read_text(encoding="utf-8")
    main = page[page.index('<ul class="tree root subjects">'):page.index("</main>")]
    rows = re.findall(r'<span class="subject"><a href="([^"]+)".*?<span class="count">(\d+)<', main, re.DOTALL)
    assert rows == [("m/fleet.html", "4"), ("c/vehicle.html", "2"), ("c/truck.html", "1")]
    assert sorted(re.findall(r'href="c/([^"]+)\.html"', main)) == ["driver", "truck", "van", "vehicle"]
    assert "A term is approved unless it says something else." in page and main.count('class="badge') == 1  # Van, a draft
    module = (out / "m" / "fleet.html").read_text(encoding="utf-8")
    assert 'title="2 below, at every level">2</span>' in module


def test_which_item_a_page_is():
    assert nav_current("m/fleet.html", {}) == "m:fleet"
    assert nav_current("views/pallets.html", {}) == nav_current("views.html", {}) == "pictures"
    assert nav_current("data/src/table.html", {}) == "data"
    assert nav_current("r/q1.html", {}) == nav_current("reviews.html", {}) == "reviews"
    assert nav_current("feedback.html", {}) == ""
    assert nav_current("terms.html", {}) == "terms"
    assert nav_current("recent.html", {}) == nav_current("changes.html", {}) == "changes"


def test_many_modules_go_under_one_menu(project_dir, tmp_path):
    for i in range(12):
        add_module_to_config(load_config(project_dir), f"area{i}", f"Area {i}", "vocabulary", "@someone")
    out = tmp_path / "site"
    SiteBuilder(load_project(load_config(project_dir)), out).build()
    home = (out / "index.html").read_text(encoding="utf-8")
    nav = home[home.index('<nav class="site-nav"'):home.index("</nav>")]
    assert '<details class="nav-menu nav-modules">' in nav
    assert nav.count('href="m/') == 13 and "All 13 modules" in nav
    assert 'class="nav-menu-list columns"' in nav  # more than 12: in columns
    assert 'class="module-filter js-only"' in home  # the home page can filter them
    fleet = (out / "m" / "fleet.html").read_text(encoding="utf-8")
    assert '<summary aria-current="page">Modules</summary>' in fleet
    assert current(fleet) == ["Fleet"]  # and marked inside the menu


def test_an_entity_page_has_its_modules_tree_beside_it(config, tmp_path):
    """m/<module>.tree.js holds the module's terms and classes with their parents; an entity's page loads its
    module's and has the column the tree goes in (drawn by app.js, so not without JavaScript)."""
    import json

    out = tmp_path / "site"
    SiteBuilder(load_project(load_config(config.root)), out).build()
    script = (out / "m" / "fleet.tree.js").read_text(encoding="utf-8")
    assert script.startswith('(window.termloomTrees = window.termloomTrees || {})["fleet"] = ')
    data = json.loads(script.rsplit("] = ", 1)[1].rstrip().rstrip(";"))
    terms = {name: (page, [data["terms"][i][0] for i in parents]) for name, page, parents, *_ in data["terms"]}
    assert terms["Truck"] == ("c/truck.html", ["Vehicle"]) and terms["Vehicle"][1] == []
    assert not [row for row in data["terms"] if len(row) > 3]  # a status only when it is no longer to be used
    van = config.root / "vocab/fleet/van.ttl"
    van.write_text(van.read_text().replace("admsstatus:UnderDevelopment", "admsstatus:Deprecated"))
    SiteBuilder(load_project(load_config(config.root)), out).build()
    script = (out / "m" / "fleet.tree.js").read_text(encoding="utf-8")
    assert '["Van", "c/van.html"' in script.replace('","', '", "') and '"deprecated"]' in script
    page = (out / "c" / "truck.html").read_text(encoding="utf-8")
    assert '<script src="../m/fleet.tree.js" defer></script>' in page
    assert page.index("fleet.tree.js") < page.index("assets/app.js")
    assert 'class="side-tree js-only" aria-label="Terms in Fleet" data-module="fleet" data-kind="terms" data-current="c/truck.html"' in page
    assert '<body class="site has-side"' in page and '<main class="wrap with-side">' in page
    home = (out / "index.html").read_text(encoding="utf-8")
    assert "side-tree" not in home and "tree.js" not in home
    app = (out / "assets" / "app.js").read_text(encoding="utf-8")
    assert "window.termloomTrees" in app and '"On this page"' in app


def test_pages_open_quickly_and_read_easily(config, tmp_path):
    """Item 27: speculation rules (also allowed by an article page's policy), a fade between pages without
    motion for those who turned it off, and reading text sized for reading."""
    import json

    from termloom.publishing.article_site import SPECULATION_RULES

    rules = json.loads(SPECULATION_RULES)["prerender"][0]
    assert rules["eagerness"] == "moderate"
    assert {"pathname": "/*.html"} in [x.get("href_matches") for x in rules["where"]["and"]]
    assert {"not": {"href_matches": {"pathname": "/edit/*"}}} in rules["where"]["and"]
    css = (Path(__file__).parent.parent / "src" / "termloom" / "templates" / "site" / "static" / "style.css").read_text(encoding="utf-8")
    motion = css[css.index("@media (prefers-reduced-motion: no-preference) {\n  @view-transition"):]
    assert "navigation: auto" in motion[:200]
    assert "clamp(var(--text-md), 0.95rem + 0.25vw, var(--text-lg)); line-height: 1.6; max-width: 70ch;" in css
    out = tmp_path / "site"
    builder = SiteBuilder(load_project(config), out)
    builder.build()
    page = (out / "c" / "truck.html").read_text(encoding="utf-8")
    assert f'<script type="speculationrules">{SPECULATION_RULES}</script>' in page and '<body class="site has-side"' in page
    digest = base64.b64encode(hashlib.sha256(SPECULATION_RULES.encode()).digest()).decode()
    assert f"'sha256-{digest}'" in builder.articles.csp()  # an article page's policy lets the rules run
