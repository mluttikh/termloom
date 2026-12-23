"""The icons (editor/icons.js, written by scripts/vendor_js.py): every one asked for exists, the website draws
them as the editor does, and none stands alone."""

import json
import re
import subprocess
from pathlib import Path

from editor_source import screens

from termloom.publishing.site_html import STATUS_ICONS, icon, icons

ROOT = Path(__file__).resolve().parents[1]
EDITOR = ROOT / "src" / "termloom" / "editor"
TEMPLATES = ROOT / "src" / "termloom" / "templates" / "site"


def asked_for() -> set[str]:
    names = set()
    for f in [*EDITOR.glob("*.js"), *EDITOR.glob("*.html"), *TEMPLATES.glob("*.html")]:
        text = f.read_text(encoding="utf-8")
        names |= set(re.findall(r'\bicon(?:Svg)?\("([a-z0-9-]+)"', text)) | set(re.findall(r'data-icon="([a-z0-9-]+)"', text))
    page = (EDITOR / "page.js").read_text(encoding="utf-8")
    for table in ("KIND_ICONS", "STATUS_ICONS"):
        names |= set(re.findall(r'"([a-z0-9-]+)"', re.search(rf"{table} = \{{([^}}]*)\}}", page).group(1)))
    return names


def test_every_icon_asked_for_is_there_and_every_one_there_is_used():
    assert asked_for() == set(icons())


def test_the_website_draws_an_icon_as_the_editor_does():
    page = (EDITOR / "page.js").read_text(encoding="utf-8")
    in_js = dict(re.findall(r'(\w+): "([a-z0-9-]+)"', re.search(r"STATUS_ICONS = \{([^}]*)\}", page).group(1)))
    assert in_js == STATUS_ICONS
    js = subprocess.run(["node", "--input-type=module", "-e", f'import {{ iconSvg }} from "{(EDITOR / "icons.js").as_uri()}"; '
                         'console.log(JSON.stringify([iconSvg("search"), iconSvg("external-link", "icon icon-end")]))'],
                        capture_output=True, text=True, check=True)
    assert json.loads(js.stdout) == [str(icon("search")), str(icon("external-link", end=True))]


def test_an_icon_is_hidden_from_screen_readers_and_comes_with_words():
    """The icon is aria-hidden; the words beside it name the control (scripts/screens.py --check finds any
    control in the running pages without a name)."""
    assert 'aria-hidden="true"' in str(icon("search")) and 'focusable="false"' in str(icon("search"))
    index = (EDITOR / "index.html").read_text(encoding="utf-8")
    for tag in re.findall(r"<(?:a|button)\b[^>]*data-icon=[^>]*>(.*?)</(?:a|button)>", index, re.DOTALL):
        assert re.sub(r"<[^>]+>", "", tag).strip(), tag
    app = screens()
    alone = re.findall(r'\}, icon\("[a-z0-9-]+"(?:, \{ end: true \})?\)\)', app)  # h(tag, {...}, icon(...))
    assert not alone, f"an icon alone in a control: {alone}"
