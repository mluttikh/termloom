"""The website's feeds of changes (Atom, RFC 4287): feed.xml for the whole vocabulary and m/<module>.xml for each module.
Feed readers, chat programs and mail services follow them, so termloom needn't send anything itself.

An entry is a change (a commit), with what it changed: an import of 500 terms is one message, not 500. It has the same
things as the Changes page, and also the changes that a later one to the same thing came after, so an entry doesn't
change afterwards. A feed needs full addresses, so there is none without site.url, nor in a preview.
"""

from __future__ import annotations

from datetime import UTC, datetime
from html import escape
from typing import TYPE_CHECKING
from xml.etree import ElementTree as ET

if TYPE_CHECKING:
    from .site import SiteBuilder

ATOM = "http://www.w3.org/2005/Atom"
ENTRIES = 40  # the newest changes in a feed
LISTED = 50  # of what one change changed


def address(site: SiteBuilder) -> str:
    """The website's address when it has feeds, else ""."""
    return "" if site.preview or not site.cfg.site_url else site.cfg.site_url.rstrip("/") + "/"


def _moment(date: str) -> datetime:
    return datetime.fromisoformat(date).astimezone(UTC)


def _entries(changed: list[dict]) -> list[dict]:
    """The commits that changed these things, newest first: {sha, date, message, things}."""
    commits: dict[str, dict] = {}
    for thing in changed:
        for c in thing["changes"]:
            commits.setdefault(c.sha, {"sha": c.sha, "date": _moment(c.date), "message": c.message, "things": []})["things"].append(thing)
    return sorted(commits.values(), key=lambda e: (e["date"], e["sha"]), reverse=True)[:ENTRIES]


def _content(entry: dict, base: str) -> str:
    things = sorted(entry["things"], key=lambda t: t["label"].casefold())
    items = [f'<li><a href="{escape(base + t["url"])}">{escape(t["label"])}</a> ({escape(t["what"])})</li>' for t in things[:LISTED]]
    if len(things) > LISTED:
        items.append(f"<li>and {len(things) - LISTED} more</li>")
    return f"<ul>{''.join(items)}</ul>"


def make(title: str, base: str, own: str, page: str, changed: list[dict], lang: str) -> bytes:
    """One feed: `own` is its file and `page` the page it belongs to, both from the website's address `base`."""
    ET.register_namespace("", ATOM)
    entries = _entries(changed)

    def add(parent: ET.Element, tag: str, text: str | None = None, **attributes: str) -> ET.Element:
        e = ET.SubElement(parent, f"{{{ATOM}}}{tag}", attributes)
        e.text = "".join(ch for ch in text if ch in "\t\n" or ch >= " ") if text else text
        return e

    feed = ET.Element(f"{{{ATOM}}}feed", {"{http://www.w3.org/XML/1998/namespace}lang": lang})
    add(feed, "id", base + own)
    add(feed, "title", title)
    add(feed, "updated", (entries[0]["date"] if entries else datetime(1970, 1, 1, tzinfo=UTC)).isoformat())
    add(add(feed, "author"), "name", title)
    add(feed, "link", rel="self", type="application/atom+xml", href=base + own)
    add(feed, "link", rel="alternate", type="text/html", href=base + page)
    for x in entries:
        e = add(feed, "entry")
        add(e, "id", f"{base}{own}#{x['sha']}")
        add(e, "title", x["message"] or "Changed")
        add(e, "updated", x["date"].isoformat())
        add(e, "link", rel="alternate", type="text/html", href=base + (x["things"][0]["url"] if len(x["things"]) == 1 else page))
        add(e, "content", _content(x, base), type="html")
    return ET.tostring(feed, encoding="utf-8", xml_declaration=True)


def write_feeds(site: SiteBuilder, changed: list[dict]) -> None:
    base, cfg = address(site), site.cfg
    if not base:  # also those of the last build, which had an address
        for old in ["feed.xml", *(f"m/{m.id}.xml" for m in cfg.modules)]:
            (site.out / old).unlink(missing_ok=True)
        return
    (site.out / "m").mkdir(exist_ok=True)
    (site.out / "feed.xml").write_bytes(make(cfg.title, base, "feed.xml", "recent.html", changed, cfg.default_language))
    for m in cfg.modules:
        own = [t for t in changed if t["module_id"] == m.id]
        (site.out / "m" / f"{m.id}.xml").write_bytes(make(f"{m.title} · {cfg.title}", base, f"m/{m.id}.xml", f"m/{m.id}.html", own, cfg.default_language))
