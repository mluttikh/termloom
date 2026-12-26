"""The browser editor (src/termloom/editor/) as files for a website: its page, its scripts and its data."""

from __future__ import annotations

import base64
import hashlib
import json
import re
import shutil
from functools import cache
from pathlib import Path

from .. import PACKAGE
from ..files.config import Config
from ..model.engine import IMPORT
from ..model.project_data import editor_settings, external_data, mermaid_source, snapshot

EDITOR_DIR = PACKAGE / "editor"
KATEX_DIR = PACKAGE / "templates" / "site" / "katex"  # served as edit/katex/, for the article preview
EDITOR_FILES = sorted(p.name for p in EDITOR_DIR.iterdir() if p.suffix in (".js", ".css", ".html", ".json"))


@cache
def first_load() -> list[str]:
    """The scripts that load before the editor's first screen: app.js and what it imports, also through others, the ones
    needed first in front. The others load when they are used (editor/loading.js)."""
    found = ["app.js"]
    for name in found:  # it grows while it is read
        new = [f"{dep}.js" for _, dep in IMPORT.findall((EDITOR_DIR / name).read_text(encoding="utf-8"))]
        found += [n for n in new if n not in found]
    return found


def editor_page(config: Config, mode: str, version: str = "") -> str:
    """index.html, with a policy that lets it run the editor's own scripts (and Mermaid, from where the project has
    it) and nothing else: the page keeps the person's GitHub token, so a script that got into a text or an address
    must not run. A meta tag, as GitHub Pages sends no headers of a site's own.

    It names every script of the first screen, so that the browser asks for all of them at once, instead of finding them
    one level of imports after another."""
    page = (EDITOR_DIR / "index.html").read_text(encoding="utf-8")
    start = '<script type="module" src="app.js"></script>'
    page = page.replace(start, "\n".join([*(f'<link rel="modulepreload" href="{n}">' for n in first_load()), start]), 1)
    if version:
        page = versioned(page, version)
    inline = [base64.b64encode(hashlib.sha256(s.encode()).digest()).decode() for s in re.findall(r"<script>(.*?)</script>", page, re.DOTALL)]
    m = mermaid_source(config, mode) if config.articles_path else None
    scripts = " ".join(["'self'", *(f"'sha256-{x}'" for x in inline), *([m["src"]] if m and m["sri"] else [])])
    policy = f"script-src {scripts}; object-src 'none'; base-uri 'self'"
    return page.replace('<meta charset="utf-8">', f'<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="{policy}">', 1)


def write_editor(config: Config, out: Path, readiness: dict | None = None, version: str = "", articles=None,
                 questions: dict | None = None) -> None:
    """Put the editor at <site>/edit/, for editing on GitHub from the published website. With a `version`
    (site.code_version), its files ask for each other with ?v=<version>, so that a browser loads all the new
    ones after a new build rather than a mix of new and kept old ones (see versioned)."""
    out.mkdir(parents=True, exist_ok=True)
    for name in EDITOR_FILES:
        if name == "index.html":
            (out / name).write_text(editor_page(config, "github", version), encoding="utf-8")
        elif version and name.endswith(".js"):
            (out / name).write_text(versioned((EDITOR_DIR / name).read_text(encoding="utf-8"), version), encoding="utf-8")
        else:
            shutil.copy(EDITOR_DIR / name, out / name)
    (out / "settings.json").write_text(json.dumps(editor_settings(config, "github", readiness, questions), ensure_ascii=False),
                                       encoding="utf-8")
    (out / "snapshot.json").write_text(json.dumps(snapshot(config, published=True, articles=articles), ensure_ascii=False),
                                       encoding="utf-8")
    shutil.rmtree(out / "katex", ignore_errors=True)
    if config.articles_path:  # for formulas in the article preview
        shutil.copytree(KATEX_DIR, out / "katex")
    (out / "external.json").write_text(json.dumps(external_data(config), ensure_ascii=False, separators=(",", ":")),
                                       encoding="utf-8")


# The editor's own files as other files name them: "./ui.js" in an import, "checks-worker.js" for the Worker,
# "rules.json", "app.js" and "editor.css" in index.html, and the site's "../assets/tokens.css" and "style.css".
_OWN_FILE = re.compile(r"""(?P<q>["'])(?P<path>(?:\./)?(?:""" + "|".join(re.escape(n) for n in EDITOR_FILES if n != "index.html")
                       + r""")|\.\./assets/(?:tokens|style)\.css)(?P=q)""")


def versioned(text: str, version: str) -> str:
    """`text` (one of the editor's files) with ?v=<version> on the names of the editor's own files."""
    return _OWN_FILE.sub(lambda m: f"{m['q']}{m['path']}?v={version}{m['q']}", text)
