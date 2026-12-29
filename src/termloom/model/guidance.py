"""A module's guidance: what holds across its terms, for people and AI assistants (R9.1).

It is one ``cmns-av:usageNote`` per language on the module's ``skos:ConceptScheme`` (``vocab/<module>/_scheme.ttl``),
in Markdown with up to four headings, all optional::

    ## Covers           what the module is about and what it isn't, and where to look instead
    ## Defaults         units, time zones, default periods and filters
    ## Ask first        words that need a question back
    ## Common mistakes  one line per mistake people actually make

A term's usage rule comes before its module's guidance where the two differ. Packs, the module page,
``llms-full.txt`` and ``termloom ai serve`` carry it; the checks keep it short (about 1,500 characters, a warning
above 2,000).
"""

from __future__ import annotations

import html
import re

from rdflib import Graph, Literal, URIRef

from ..files.namespaces import CMNS_AV

HEADINGS = ("Covers", "Defaults", "Ask first", "Common mistakes")
PRECEDENCE = "A term's usage rule comes before this guidance where the two differ."


def text_of(g: Graph, scheme: URIRef | str, lang: str) -> str:
    """The guidance of the module with scheme `scheme`, in `lang` (else without a language), or ""."""
    found = {(o.language or ""): str(o) for o in g.objects(URIRef(str(scheme)), CMNS_AV.usageNote) if isinstance(o, Literal)}
    return (found.get(lang) or found.get("") or "").strip()


def sections(text: str) -> list[dict]:
    """The guidance by heading: [{"title", "text"}]; text before the first heading has the title ""."""
    out: list[dict] = []
    title, lines = "", []
    for line in (text or "").splitlines():
        m = re.match(r"^#{1,6}\s+(.+?)\s*#*\s*$", line)
        if m:
            if title or "\n".join(lines).strip():
                out.append({"title": title, "text": "\n".join(lines).strip()})
            title, lines = m.group(1).strip(), []
        else:
            lines.append(line)
    if title or "\n".join(lines).strip():
        out.append({"title": title, "text": "\n".join(lines).strip()})
    return out


def section(text: str, title: str) -> str:
    """One section's text (by its heading, case ignored), or ""."""
    return next((s["text"] for s in sections(text) if s["title"].lower() == title.lower()), "")


def markdown(text: str, level: int = 3) -> str:
    """The guidance with its headings at `level` (### in a pack, under its own ## heading)."""
    out = []
    for s in sections(text):
        if s["title"]:
            out += [f"{'#' * level} {s['title']}", ""]
        if s["text"]:
            out += [s["text"], ""]
    return "\n".join(out).strip() + "\n" if out else ""


def to_html(text: str) -> str:
    """The guidance as HTML: a heading per section, its lines as a list where they start with "- ", else
    paragraphs. Nothing else of Markdown: the text is escaped."""
    out = []
    for s in sections(text):
        if s["title"]:
            out.append(f"<h3>{html.escape(s['title'])}</h3>")
        items: list[str] = []
        para: list[str] = []

        def flush(items=items, para=para):
            if items:
                out.append("<ul>" + "".join(f"<li>{html.escape(x)}</li>" for x in items) + "</ul>")
                items.clear()
            if para:
                out.append(f"<p>{html.escape(' '.join(para))}</p>")
                para.clear()

        for line in s["text"].splitlines():
            stripped = line.strip()
            if re.match(r"^[-*]\s+", stripped):
                if para:
                    flush()
                items.append(re.sub(r"^[-*]\s+", "", stripped))
            elif not stripped:
                flush()
            else:
                if items:
                    flush()
                para.append(stripped)
        flush()
    return "\n".join(out)
