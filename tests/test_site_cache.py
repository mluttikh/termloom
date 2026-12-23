"""The website's code is asked for with ?v=<code_version>, so that a browser that keeps scripts and stylesheets
for a while loads the new ones after a new build, and the published editor's files all move together."""

import re

from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.publishing.editor_site import EDITOR_DIR, versioned
from termloom.publishing.site import SiteBuilder
from termloom.publishing.site_html import code_version


def test_pages_ask_for_this_builds_code(config, tmp_path):
    out = tmp_path / "site"
    SiteBuilder(load_project(load_config(config.root)), out).build()
    v = code_version()
    assert re.fullmatch(r"[0-9a-f]{10}", v)
    home = (out / "index.html").read_text(encoding="utf-8")
    for asset in ("style.css", "search.js", "app.js"):
        assert f'assets/{asset}?v={v}"' in home
    assert f'data-v="{v}"' in home  # for the data the search, map and network load
    assert f"assets/map.js?v={v}" in (out / "map.html").read_text(encoding="utf-8")
    assert "dataset.v" in (out / "assets" / "search.js").read_text(encoding="utf-8")
    assert f"../assets/style.css?v={v}" in (out / "c" / "truck.html").read_text(encoding="utf-8")

    edit = out / "edit"
    page = (edit / "index.html").read_text(encoding="utf-8")
    assert f'src="app.js?v={v}"' in page and f'href="editor.css?v={v}"' in page and f"../assets/style.css?v={v}" in page
    app = (edit / "app.js").read_text(encoding="utf-8")
    assert f'from "./ui.js?v={v}"' in app
    checking = (edit / "checking.js").read_text(encoding="utf-8")
    assert f'"checks-worker.js?v={v}"' in checking and f'"rules.json?v={v}"' in checking
    # Every import of one of the editor's files carries the version, so no module is loaded twice.
    for f in edit.glob("*.js"):
        for spec in re.findall(r'from\s+"(\./[^"]+)"', f.read_text(encoding="utf-8")):
            assert spec.endswith(f"?v={v}"), (f.name, spec)


def test_the_editor_as_served_locally_is_unchanged():
    text = (EDITOR_DIR / "app.js").read_text(encoding="utf-8")
    assert "?v=" not in text
    assert versioned('import { a } from "./ui.js";\nconst x = "ui.json";', "abc") == \
        'import { a } from "./ui.js?v=abc";\nconst x = "ui.json";'
