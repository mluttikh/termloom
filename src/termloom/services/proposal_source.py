"""The source that an AI assistant names with a proposal (termloom ai serve's propose_change): one of the project's own, `@en-13698-1,
clause 3`, or a web address. A name without a file is refused, so nobody makes up a source. A web address stays a remark for
the reviewer: only a person makes it a source.

A quote is looked for in what the project keeps of the source and, when `lookups.sources` is on, on the source's page. Only the page of
one of the project's own sources is opened, never an address that the assistant gave: that could carry something out."""

from __future__ import annotations

import difflib
import re
from dataclasses import dataclass, field

from ..files.config import Config
from ..files.source_files import REFERENCE, SOURCES_DIR, parse_source, shown
from ..model import engine

MOST = 600  # characters of a quote
NOT_FOUND = "The quote isn't there"


class SourceError(Exception):
    """The source can't be named like this: said to the assistant."""


@dataclass
class Named:
    words: str = ""  # "@en-13698-1, clause 3", or the web address, or ""
    key: str = ""
    title: str = ""
    quote: str = ""
    verdict: str = ""  # what became of looking for the quote
    source: dict = field(default_factory=dict)  # as others may see it (shown)

    def lines(self) -> list[str]:
        """For the commit, which the reviewer reads."""
        from .suggestions import quote_user_text

        if not self.words:
            return ["", "**Source**: none given."]
        out = ["", "**Source**", "", f"- `{self.words}`: {self.title}" if self.key else f"- {self.words}"]
        if not self.key:
            out.append("- This isn't a source of the project: a person decides whether it becomes one.")
        if self.quote:
            out += [f"- {self.verdict}", "", quote_user_text(self.quote)]
        return out

    def to_dict(self) -> dict:
        return {"source": self.words, **({"title": self.title} if self.title else {}), **({"quote": self.verdict} if self.quote else {})}


def _missing(key: str, keys: list[str]) -> SourceError:
    near = difflib.get_close_matches(key, keys, 3, 0.5)
    return SourceError(f"There is no source @{key} in this project" + (f". Did you mean {', '.join('@' + x for x in near)}?" if near else ".")
                       + " search_sources finds the ones there are. Never make one up: for a web page give its address, or leave the source out.")


def new_names(replaced: str, text: str) -> list[str]:
    """The sources that a new text of an article names ([@key, place]) and the old one didn't."""
    read = engine.module("sourcefiles")

    def names(s: str) -> list[str]:
        return [r["key"] for m in re.finditer(r"\[([^\[\]]*@[^\[\]]*)\]", s) for r in read.call("readRefs", m[1]) or []]

    return [x for x in dict.fromkeys(names(text)) if x not in names(replaced)]


def named(config: Config, args: dict, files: dict[str, str]) -> Named:
    """What the proposal gives as its source. files: {key: text} of the project's sources, as they are committed."""
    text, quote = str(args.get("source") or "").strip(), " ".join(str(args.get("quote") or "").split())
    for c in args.get("changes") or []:
        for key in new_names(str(c.get("replace") or ""), str(c.get("with") or "")) if isinstance(c, dict) else []:
            if key not in files:
                raise _missing(key, list(files))
    if not text:
        if quote:
            raise SourceError("Say which source the quote is from (source).")
        return Named()
    if quote and not 10 <= len(quote) <= MOST:
        raise SourceError(f"A quote is the few words that matter, exactly as they are there: 10 to {MOST} characters.")
    m = REFERENCE.fullmatch(text)
    sources = {k: shown(parse_source(k, t)) for k, t in files.items()}
    if m:
        if m[1] not in files:
            raise _missing(m[1], list(files))
        return _own(sources[m[1]], " ".join((m[2] or "").split()), quote)
    if not re.fullmatch(r"https?://[^\s/`<>]+[^\s`<>]*", text, re.IGNORECASE) or len(text) > 500:
        raise SourceError("Give the source as @name, @name, clause 3 or a web address. search_sources finds the names.")
    if engine.module("sourcechecks").call("inside", text):
        raise SourceError("This address is within a company's network. Name the source as @name, or leave it out.")
    same = engine.module("sources")
    for s in sources.values():
        url = s["data"].get("url")
        if isinstance(url, str) and same.call("sameAddress", url) == same.call("sameAddress", text):
            return _own(s, "", quote)
    return Named(words=text, quote=quote, verdict="Nobody looked for the quote: termloom opens only the pages of the project's own sources.")


def _own(source: dict, place: str, quote: str) -> Named:
    title = engine.module("sourcefiles").call("sourceName", source)
    return Named(words=f"@{source['key']}" + (f", {place}" if place else ""), key=source["key"], title=title, quote=quote, source=source)


def look_for_quote(config: Config, n: Named) -> None:
    """Fill in the verdict on the quote. It may open the source's page (lookups.sources)."""
    from ..adapters import web_page
    from .check_sources import address_of

    if not n.quote or not n.key:
        return
    data = n.source["data"]
    kept = " ".join([*([data["quote"]] if isinstance(data.get("quote"), str) else []), n.source["text"]])
    if web_page.contains(kept, n.quote):
        n.verdict = f"The quote is in what the project keeps of this source ({SOURCES_DIR}/{n.key}.md)."
        return
    unsure = "Couldn't check the quote: "
    url = address_of(data)[0]
    if data.get("access", "public") != "public":
        n.verdict = unsure + "the source isn't public. Ask " + (data["owner"] if isinstance(data.get("owner"), str) else "somebody who has it") + "."
    elif not url:
        n.verdict = unsure + "the source has no web address."
    elif not config.lookups.sources:
        n.verdict = unsure + "this project doesn't let termloom visit web pages (lookups.sources)."
    else:
        try:
            v = web_page.visit(url, n.quote)
        except web_page.PageError as e:
            n.verdict = unsure + str(e)
            return
        n.verdict = {"here": "The quote is on the source's page.", "moved": "The quote is on the source's page.", "words": NOT_FOUND + ": the source's page doesn't have these words."}.get(v["state"], unsure + v["why"])
