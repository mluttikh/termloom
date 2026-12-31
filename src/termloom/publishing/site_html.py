"""Small pieces of HTML for the website's templates: icons, badges, dates and marked changes, and which menu item a
page belongs to."""

from __future__ import annotations

import difflib
import functools
import hashlib
import html
import json
import re
from datetime import datetime
from typing import TYPE_CHECKING

from markupsafe import Markup

from .. import PACKAGE, __version__

if TYPE_CHECKING:
    from ..files.config import Config, Credit


@functools.cache
def icons() -> dict[str, str]:
    """The icons the editor draws (editor/icons.js, written by scripts/vendor_js.py): the inside of each SVG."""
    text = (PACKAGE / "editor" / "icons.js").read_text(encoding="utf-8")
    found = re.search(r"^export const ICONS = (\{.*\});$", text, re.MULTILINE)
    assert found  # scripts/vendor_js.py writes it so
    return json.loads(found.group(1))


# The icon beside a status, as on the pages page.js draws (STATUS_ICONS there).
STATUS_ICONS = {"approved": "circle-check", "draft": "circle-dashed", "deprecated": "archive", "withdrawn": "ban"}


def icon(name: str, end: bool = False) -> Markup:
    """An icon for the website's templates, drawn as the editor draws it (iconSvg in icons.js): beside words,
    hidden from screen readers."""
    cls = "icon icon-end" if end else "icon"
    return Markup(f'<svg class="{cls}" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" '
                  f'stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" '
                  f'focusable="false">{icons()[name]}</svg>')


def credit(said: Credit | dict, rel: str = "") -> Markup:
    """A license or a source by its name, as a link when it has an address: ontology.yaml's own, or one another project
    wrote in its manifest, where only an address on the web counts."""
    title, url = (said.get("title"), said.get("url")) if isinstance(said, dict) else (said.title, said.url)
    name = html.escape(str(title or url or ""))
    if not re.match(r"https?://[^\s/]", str(url or "")):
        return Markup(name)
    how = f' rel="{rel}"' if rel else ""
    return Markup(f'<a href="{html.escape(str(url))}"{how}>{name}</a>')


def credits(cfg: Config) -> Markup:
    """The second line at the foot of a page: the license, and what the vocabulary was made from."""
    said = [f"License: {credit(cfg.license, 'license')}"] if cfg.license else []
    if cfg.sources:
        said.append(f"Made from {', '.join(credit(x) for x in cfg.sources)}")
    return Markup(f"<br>{' · '.join(said)}" if said else "")


def badge(label: str, score: float | None, minimum: float | None = None) -> str:
    """A badge (as shields.io draws them) with a score: green from 90%, yellow from 70%, else red; red too
    below the project's minimum."""
    value = "–" if score is None else f"{round(score * 100)}%"
    pct = None if score is None else score * 100
    colour = ("#9f9f9f" if pct is None else "#e05d44" if minimum is not None and pct < minimum
              else "#4c1" if pct >= 90 else "#dfb317" if pct >= 70 else "#e05d44")
    a, b = 6 * len(label) + 12, 7 * len(value) + 12
    w = a + b
    text = html.escape(f"{label}: {value}")
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="20" role="img" aria-label="{text}">'
            f"<title>{text}</title>"
            f'<rect width="{a}" height="20" fill="#555"/><rect x="{a}" width="{b}" height="20" fill="{colour}"/>'
            f'<g fill="#fff" text-anchor="middle" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11">'
            f'<text x="{a / 2}" y="14">{html.escape(label)}</text><text x="{a + b / 2}" y="14">{value}</text></g></svg>\n')


NAV_PAGES = {"map.html": "map", "network.html": "network", "views.html": "pictures", "views": "pictures", "sources.html": "sources", "sources": "sources",
             "data": "data", "reviews.html": "reviews", "r": "reviews", "terms.html": "terms", "terms-by-subject.html": "terms", "recent.html": "changes",
             "changes.html": "changes", "check-articles.html": "articles"}


def nav_current(target: str, ctx: dict) -> str:
    """The menu item of the page at `target` (marked in the menu): "m:<module>" for a module's pages and its
    terms', or a page's key (map, network, pictures, data, reviews), or ""."""
    if target.startswith("m/"):  # m/<id>.html, and m/<id>/progress.html
        return "m:" + target[2:].split("/")[0].removesuffix(".html")
    if target.startswith("a/"):  # the articles and their index
        return "articles"
    module = getattr(ctx.get("c"), "module", None) or ctx.get("module")
    if module is not None and getattr(module, "id", None):
        return f"m:{module.id}"
    return NAV_PAGES.get(target.split("/")[0], "")


@functools.cache
def code_version() -> str:
    """A short hash of termloom's code for the website: its version, the site's templates and scripts and the
    editor. Added to the addresses of the site's scripts and stylesheet (?v=), so that a browser that keeps
    them for a while (GitHub Pages: ten minutes) loads the new ones as soon as a page of a new build asks
    for them, rather than showing new pages with old code."""
    h = hashlib.sha1(__version__.encode())
    here = PACKAGE
    for folder in (here / "templates" / "site", here / "editor"):
        for f in sorted(folder.rglob("*")):
            if f.is_file() and "__pycache__" not in f.parts:
                h.update(f.relative_to(here).as_posix().encode() + b"\0" + f.read_bytes())
    return h.hexdigest()[:10]


def day_words(iso: str) -> str:
    """'3 March 2026' from an ISO date."""

    try:
        d = datetime.fromisoformat(iso)
    except (TypeError, ValueError):
        return ""
    return f"{d.day} {d.strftime('%B')} {d.year}"


def sends_on(lang: str, href: str, said: str, title: str = "Moved", places: dict[str, str] | None = None,
             data: dict[str, str] | None = None) -> str:
    """A page at an old address that sends readers on to `href`; `said` (HTML) for who isn't sent. `places`: where an
    anchor of the old page is now, as a browser doesn't take it along by itself. `data`: where the same is for
    programs, by its media type."""
    to = html.escape(href)
    go = f'<meta http-equiv="refresh" content="0; url={to}">'
    if places:
        known, new = (json.dumps(x, ensure_ascii=True).replace("<", "\\u003c") for x in (places, href))
        go = (f"<script>(function(){{var p={known},h=location.hash.slice(1);try{{h=decodeURIComponent(h)}}catch(e){{}}"
              f"location.replace(Object.prototype.hasOwnProperty.call(p,h)?p[h]:{new})}})()</script><noscript>{go}</noscript>")
    also = "".join(f'<link rel="alternate" type="{kind}" href="{html.escape(at)}">' for kind, at in (data or {}).items())
    return (f'<!DOCTYPE html>\n<html lang="{html.escape(lang)}"><head><meta charset="utf-8">{go}{also}'
            f'<link rel="canonical" href="{to}"><meta name="robots" content="noindex"><title>{html.escape(title)}</title></head>'
            f"<body><main><p>{said}</p></main></body></html>\n")


def _word_diff(old: str, new: str) -> Markup:
    """Show only the words that changed: removed words struck through, added words highlighted."""
    a, b = re.findall(r"\S+|\s+", old), re.findall(r"\S+|\s+", new)
    out = []
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if op == "equal":
            out.append(html.escape("".join(a[i1:i2])))
            continue
        if i2 > i1:
            out.append(f"<del>{html.escape(''.join(a[i1:i2]))}</del>")
        if j2 > j1:
            out.append(f"<ins>{html.escape(''.join(b[j1:j2]))}</ins>")
    return Markup("".join(out))


def change_html(f) -> Markup:
    """One field change (diff.FieldChange) as HTML."""
    esc = lambda items: html.escape(", ".join(items))  # noqa: E731
    if len(f.old) == 1 and len(f.new) == 1:
        old, new = f.old[0], f.new[0]
        if difflib.SequenceMatcher(None, old, new).ratio() > 0.5:
            return _word_diff(old, new)
        return Markup(f"<del>{html.escape(old)}</del> → <ins>{html.escape(new)}</ins>")
    if f.old and f.new:
        return Markup(f"<del>{esc(f.old)}</del> → <ins>{esc(f.new)}</ins>")
    if f.new:
        return Markup(f"<ins>{esc(f.new)}</ins> (added)")
    return Markup(f"<del>{esc(f.old)}</del> (removed)")
