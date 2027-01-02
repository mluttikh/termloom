"""The project's sources (files/source_files.py) in the files that leave the project: the downloads, a merged file and the file
of one term. Such a file can be read without the website, so it doesn't lead to our pages about the sources:

    acme:euro-pallet dcterms:source <urn:isbn:9780691170817> ;           the source's own address, or else its name here
        dc:source "Marc Levinson, The Box, 2016, page 7" .               the same in words, with the place in it

and it describes each source with all its fields, in the words that library catalogues use (Dublin Core, schema.org). The project's own files keep
<.../sources/the-box#page%207>. `Outward` makes the one from the other; split (changes/source_return.py) goes the other way."""

from __future__ import annotations

import hashlib
from collections.abc import Iterable
from typing import NamedTuple
from urllib.parse import unquote

from rdflib import BNode, Graph, Literal, URIRef
from rdflib.namespace import DC, DCTERMS, VANN
from rdflib.term import Node

from ..files.config import Config
from ..files.namespaces import CMNS_AV
from ..files.source_files import SOURCES_DIR, shown_sources

SOURCE_PROPERTIES = (DCTERMS.source, CMNS_AV.directSource)
RESTRICTED = "A restricted source"  # all that others see of one
QUOTED = " (quoted)"  # the words of a source whose words the definition has: two places in one source share their link


class Name(NamedTuple):
    iri: URIRef | None  # None: a restricted source, of which others only see that it is one
    words: str
    next: str = ""  # the key of the source that came in its place
    says: tuple = ()  # what a file says of it (editor/sourceout.js)
    at: tuple = ()  # its addresses, as sources.js addressKey writes them


class Outward:
    """The project's sources as a file that leaves names them."""

    def __init__(self, config: Config, more: Iterable[dict] = ()):
        """`more`: sources that the project is going to have too (source_files.py shown)."""
        from . import engine

        self.base = f"{config.base_iri}{SOURCES_DIR}/"
        sources = [*shown_sources(config.root), *more]
        settings = {"baseIri": config.base_iri, "defaultLanguage": config.default_language, "sourceFiles": sources}
        found = engine.module("sourceout").call("outwardNames", settings) if sources else []
        self.names = {x["key"]: Name(URIRef(x["iri"]) if x["iri"] else None, x["words"], x["next"], tuple(x["says"]), tuple(x["at"])) for x in found}

        self._at = {a: key for key, n in self.names.items() for a in n.at}
        self._seen: dict[str, str] = {}

    def at(self, p: Node, o: Node) -> str:
        """The key of the source whose web address a term names as its source, instead of the source itself; "" for any other."""
        from . import engine

        if p not in SOURCE_PROPERTIES or not self._at or not isinstance(o, URIRef) or not str(o).startswith(("http://", "https://")):
            return ""
        if str(o) not in self._seen:
            self._seen[str(o)] = self._at.get(engine.module("sources").call("addressKey", str(o)), "")
        return self._seen[str(o)]

    def key(self, node: Node) -> str:
        """The key of the source that an IRI names, also with a place in it; "" for any other."""
        key = str(node)[len(self.base):].split("#")[0] if isinstance(node, URIRef) and str(node).startswith(self.base) else ""
        return key if key in self.names else ""

    def said(self, p: Node, o: Node) -> list[tuple[Node, Node]] | None:
        """What a file that leaves says for `p o`: the link, if there is one, and the source in words. None: just the same."""
        quoted = QUOTED if p == CMNS_AV.directSource else ""
        if isinstance(o, Literal):
            return [(DC.source, Literal(f"{o}{quoted}", lang=o.language))] if p in SOURCE_PROPERTIES else None
        own = self.key(o)
        if not (key := own or self.at(p, o)):
            return None
        name = self.names[key]
        out: list[tuple[Node, Node]] = [(p, name.iri)] if name.iri else []
        if p in SOURCE_PROPERTIES:
            place = " ".join(unquote(str(o).partition("#")[2]).split()) if own and name.iri else ""
            out.append((DC.source, Literal(name.words + (f", {place}" if place else "") + (quoted if name.iri else ""))))
        return out

    def translate(self, g: Graph) -> Graph:
        """`g` as it leaves; what the sources are goes beside it (`about`, `named`)."""
        out = Graph()
        for s, p, o in g:
            for q, x in [(p, o)] if (said := self.said(p, o)) is None else said:
                out.add((s, q, x))
        return out

    def about(self, keys: Iterable[str] | None = None) -> Graph:
        """What these sources are, else all of them, as others may see them (`shown`); a restricted one isn't there."""
        g = Graph()
        for name in self.names.values() if keys is None else [self.names[k] for k in keys]:
            if name.iri is None:
                continue
            _say(g, name.iri, name.says)
            newer = self.names.get(name.next)
            if newer and newer.iri:
                g.add((name.iri, DCTERMS.isReplacedBy, newer.iri))
        return g

    def named(self, g: Graph) -> Graph:
        """`about`, but only the sources that `g` (as it is in the project) names, and those that came in their place."""
        todo, seen = sorted({key for _, p, o in g if (key := self.key(o) or self.at(p, o))}), set()
        while todo:
            key = todo.pop()
            if key not in seen and self.names[key].iri:
                seen.add(key)
                todo += [self.names[key].next] if self.names[key].next in self.names else []
        return self.about(sorted(seen))


def _say(g: Graph, node: Node, says) -> None:
    for i, (p, value) in enumerate(says):
        # A part without a name gets the same one at every build, so that a file changes only when what it says changes.
        part = BNode("s" + hashlib.sha256(f"{node} {i}".encode()).hexdigest()[:12])
        o: Node = URIRef(value["iri"]) if "iri" in value else part if "has" in value else Literal(value["text"], lang=value["lang"] or None)
        g.add((node, URIRef(p), o))
        _say(g, o, value.get("has", ()))


def outward_prefixes(prefixes: dict[str, str]) -> dict[str, str]:
    """With those of what these files say of a source (unless the project uses such a name for something else)."""
    from . import engine

    more = {**engine.module("sourceout").call("outwardPrefixes", {}), "vann": str(VANN)}  # vann: facts.py
    return {**{k: v for k, v in more.items() if v not in prefixes.values()}, **prefixes}
