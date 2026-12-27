"""Whether the project's sources are still where they were: ``termloom sources --check``.

Only when somebody asks for it and the project allows it (`lookups.sources`). It visits the address of each public source
that has a file and changes nothing: a page can be away for a day, so a person decides. Only the page's own title can be taken over
(`take_titles`), when somebody asks for that too. Nothing about the project is sent, also not
the quote that it looks for."""

from __future__ import annotations

import re
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

from ..adapters import web_page
from ..files.source_files import SOURCES_DIR, parse_source, read_sources, shown
from ..model import engine

AT_ONCE = 8  # websites at the same time; the pages of one website go one after the other
TITLED = ("webpage", "article", "dataset")  # a page that is the source itself: that of a standard may be a shop's
PAUSE = 1.0  # seconds between two pages of one website
DOI = re.compile(r"(?:doi:|https?://(?:dx\.)?doi\.org/)?\s*(10\.\d+/\S+)", re.IGNORECASE)


@dataclass
class Checked:
    key: str
    url: str
    state: str  # here, gone, moved, words (the quote isn't there) or unsure
    why: str = ""
    to: str = ""  # its new address
    saved: str = ""  # the saved copy that the source names
    copies: str = ""  # where to look for one
    title: str = ""  # the page's own title, when the source has another
    about: dict | None = field(default=None, repr=False)  # what the page says about itself


def _one(value) -> str:
    return ", ".join(value) if isinstance(value, list) else value or ""


def address_of(data: dict) -> tuple[str, bool]:
    """(the address where the source is, whether it is that of its DOI), as sourceUrl in sourcefiles.js."""
    url, doi = _one(data.get("url")).strip(), DOI.fullmatch(_one(data.get("doi")).strip())
    if re.match(r"https?://[^\s/]", url, re.IGNORECASE):
        return url, False
    return (f"https://doi.org/{doi[1]}", True) if doi else ("", False)


def _copies(url: str, day: str) -> str:
    """The Internet Archive's copies of the page, around the day that somebody read it. Nobody visits it here."""
    when = day.replace("-", "") if re.fullmatch(r"\d{4}-\d\d-\d\d", day) else "*"
    return f"https://web.archive.org/web/{when}/{web_page.address(url)}"


def _check(key: str, data: dict) -> Checked:
    url, is_doi = address_of(data)
    out = Checked(key, url, "here", saved=_one(data.get("archived")))
    try:
        v = web_page.visit(url, _one(data.get("quote")), follow=not is_doi or bool(data.get("quote")))
    except web_page.PageError as e:
        out.state, out.why = "unsure", str(e)
        return out
    out.state, out.why, out.to = v["state"], v["why"], v["to"]
    out.about = None if is_doi or v["home"] else v.get("about")
    if out.state in ("gone", "words") or v["home"]:
        out.copies = "" if is_doi else _copies(url, _one(data.get("accessed")))
    return out


def check_sources(root: Path, names: list[str] | None = None, tell: Callable[[int], None] | None = None) -> dict:
    """{checked: [Checked], hidden: how many internal or restricted ones were left out, without: how many have no address,
    problems: [message]}. tell(n) hears how many pages it is going to visit."""
    sources = read_sources(root)
    problems = [f"There is no source {n!r}: the project has no file sources/{n}.md." for n in names or [] if n not in {s["key"] for s in sources}]
    if names:
        sources = [s for s in sources if s["key"] in names]
    public = [s for s in map(shown, sources) if s["data"].get("access", "public") == "public"]
    websites: dict[str, list[dict]] = {}
    for s in public:
        url = address_of(s["data"])[0]
        if url:
            websites.setdefault(re.split(r"[/?#]", url.split("//", 1)[1])[0].lower(), []).append(s)
    n = sum(map(len, websites.values()))
    if problems or not n:
        return {"checked": [], "hidden": len(sources) - len(public), "without": len(public) - n, "problems": problems}
    if tell:
        tell(n)

    def one_website(pages: list[dict]) -> list[Checked]:
        out = []
        for i, s in enumerate(pages):
            if i:
                time.sleep(PAUSE)
            out.append(_check(s["key"], s["data"]))
        return out

    with ThreadPoolExecutor(AT_ONCE) as pool:
        checked = [c for website in pool.map(one_website, websites.values()) for c in website]
    data = {s["key"]: s["data"] for s in public}
    for c in checked:
        if c.about and _one(data[c.key].get("type")) in TITLED:
            c.title = engine.module("sourcelookup").call("otherTitle", {"page": c.about, "data": data[c.key]})
    return {"checked": sorted(checked, key=lambda c: c.key), "hidden": len(sources) - len(public), "without": len(public) - n, "problems": []}


def take_titles(root: Path, checked: list[Checked]) -> list[str]:
    """Give the sources the title of their page. The rest of each file stays as it is. Returns their names."""
    write = engine.module("sourceedit")
    taken = []
    for c in checked:
        path = root / SOURCES_DIR / f"{c.key}.md"
        if not c.title or not path.is_file():
            continue
        text = path.read_text(encoding="utf-8")
        path.write_text(write.call("retitled", {"text": text, "source": parse_source(c.key, text), "title": c.title}), encoding="utf-8")
        taken.append(c.key)
    return taken
