"""The website's menu: one line, with what doesn't fit under More (assets/app.js), and the page you are on marked."""

import re

from termloom.config import load_config
from termloom.project import load_project
from termloom.site import SiteBuilder, nav_current


def current(page: str) -> list[str]:
    nav = page[page.index('<nav class="site-nav"'):page.index("</nav>")]
    return re.findall(r'<a href="[^"]+" aria-current="page">([^<]+)</a>', nav)


def test_the_menu_marks_the_page_you_are_on(config, tmp_path):
    out = tmp_path / "site"
    SiteBuilder(load_project(load_config(config.root)), out).build()
    home = (out / "index.html").read_text(encoding="utf-8")
    assert '<ul class="nav-list">' in home and '<details class="nav-more js-only" hidden>' in home
    assert current(home) == []
    assert current((out / "m" / "fleet.html").read_text(encoding="utf-8")) == ["Fleet"]
    assert current((out / "c" / "truck.html").read_text(encoding="utf-8")) == ["Fleet"]  # a term: its module
    assert current((out / "map.html").read_text(encoding="utf-8")) == ["Map"]
    assert "function fit()" in (out / "assets" / "app.js").read_text(encoding="utf-8")


def test_which_item_a_page_is():
    assert nav_current("m/fleet.html", {}) == "m:fleet"
    assert nav_current("views/pallets.html", {}) == nav_current("views.html", {}) == "pictures"
    assert nav_current("data/src/table.html", {}) == "data"
    assert nav_current("r/q1.html", {}) == nav_current("reviews.html", {}) == "reviews"
    assert nav_current("feedback.html", {}) == ""
