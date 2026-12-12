"""Experts: the people to ask about a term, as ``dcat:contactPoint`` (R9.1); editor/experts.js does the same.

An expert is a user or team of the project's GitHub server (``github.host``; github.com by default), written as
its page (``https://github.com/ana-ops``, ``https://github.com/orgs/acme/teams/fleet``) and shown as
``@ana-ops`` or ``@acme/fleet``; an e-mail address (``mailto:``) or another page works too. Not inherited from
broader terms.
"""

from __future__ import annotations

import re

from rdflib import Graph, URIRef

from .namespaces import DCAT

MAX_EXPERTS = 3
GITHUB = "https://github.com"


def _base(web: str) -> str:
    return (web or GITHUB).rstrip("/")


def handle(iri: str, web: str = GITHUB) -> str:
    """How an expert's IRI is shown: @user, @org/team, the e-mail address, or the IRI itself. `web`: the GitHub
    server (config.github.web_url)."""
    v = str(iri or "")
    at = re.sub(r"^https", "https?", re.escape(_base(web)))
    if m := re.match(rf"^{at}/orgs/([A-Za-z0-9-]+)/teams/([A-Za-z0-9_.-]+)/?$", v):
        return f"@{m[1]}/{m[2]}"
    if m := re.match(rf"^{at}/([A-Za-z0-9-]+)/?$", v):
        return f"@{m[1]}"
    return v[len("mailto:"):] if v.startswith("mailto:") else v


def iri_of(text: str, web: str = GITHUB) -> str:
    """The IRI of an expert as people write it (@user, @org/team, an e-mail address or a page); "" for none."""
    v = str(text or "").strip().rstrip(";,")
    if not v:
        return ""
    if m := re.match(r"^@([A-Za-z0-9-]+)/([A-Za-z0-9_.-]+)$", v):
        return f"{_base(web)}/orgs/{m[1]}/teams/{m[2]}"
    if m := re.match(r"^@([A-Za-z0-9-]+)$", v):
        return f"{_base(web)}/{m[1]}"
    if v.startswith("mailto:") or re.match(r"^https?://", v):
        return v
    if re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", v):
        return f"mailto:{v}"
    return f"{_base(web)}/{v}" if re.match(r"^[A-Za-z0-9-]+$", v) else ""


def parse(text: str) -> list[str]:
    """Experts as people write them in one field: "@ana-ops; @acme/fleet" (also with commas or new lines)."""
    return [x.strip() for x in re.split(r"[;,\n]+", str(text or "")) if x.strip()]


def experts_of(g: Graph, subject, web: str = GITHUB) -> list[str]:
    """A term's experts, as handles (@user), sorted."""
    return sorted(handle(str(o), web) for o in g.objects(URIRef(str(subject)), DCAT.contactPoint) if isinstance(o, URIRef))


def mentions(handles: list[str]) -> list[str]:
    """The GitHub users and teams among `handles` (what can be @-mentioned)."""
    return [h for h in handles if re.match(r"^@[A-Za-z0-9-]+(/[A-Za-z0-9_.-]+)?$", h)]
