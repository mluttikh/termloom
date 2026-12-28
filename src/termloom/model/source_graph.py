"""The project's sources (files/source_files.py) in the files that leave the project: the downloads, a merged file and the file
of one term. Such a file can be read without the website, so it doesn't lead to our pages about the sources:

    acme:euro-pallet dcterms:source <urn:isbn:9780691170817> ;           the source's own address, or else its name here
        dc:source "Marc Levinson, The Box, 2016, page 7" .               the same in words, with the place in it

and it describes each source, in the words that library catalogues use (Dublin Core). The project's own files keep
<.../sources/the-box#page%207>. `Outward` makes the one from the other; split (changes/source_return.py) goes the other way."""

from __future__ import annotations

from typing import NamedTuple
from urllib.parse import unquote

from rdflib import Graph, Literal, URIRef
from rdflib.namespace import DC, DCTERMS, RDF
from rdflib.term import Node

from ..files.config import Config
from ..files.namespaces import CMNS_AV
from ..files.source_files import SOURCES_DIR, shown_sources

SCHEMA = "https://schema.org/"
FIELDS = {"publisher": DCTERMS.publisher, "number": DCTERMS.identifier, "date": DCTERMS.date, "language": DCTERMS.language}
SOURCE_PROPERTIES = (DCTERMS.source, CMNS_AV.directSource)
QUOTED = " (quoted)"  # the words of a source whose words the definition has: two places in one source share their link


class Name(NamedTuple):
    iri: URIRef | None  # None: a restricted source, of which others only see that it is one
    words: str


class Outward:
    """The project's sources as a file that leaves names them."""

    def __init__(self, config: Config):
        from . import engine

        self.base = f"{config.base_iri}{SOURCES_DIR}/"
        self.sources = shown_sources(config.root)
        settings = {"baseIri": config.base_iri, "defaultLanguage": config.default_language, "sourceFiles": self.sources}
        found = engine.module("sourceout").call("names", settings) if self.sources else []
        self.names = {x["key"]: Name(URIRef(x["iri"]) if x["iri"] else None, x["words"]) for x in found}

    def key(self, node: Node) -> str:
        """The key of the source that an IRI names, also with a place in it; "" for any other."""
        key = str(node)[len(self.base):].split("#")[0] if isinstance(node, URIRef) and str(node).startswith(self.base) else ""
        return key if key in self.names else ""

    def said(self, p: Node, o: Node) -> list[tuple[Node, Node]] | None:
        """What a file that leaves says for `p o`: the link, if there is one, and the source in words. None: just the same."""
        quoted = QUOTED if p == CMNS_AV.directSource else ""
        if isinstance(o, Literal):
            return [(DC.source, Literal(f"{o}{quoted}", lang=o.language))] if p in SOURCE_PROPERTIES else None
        if not (key := self.key(o)):
            return None
        name = self.names[key]
        out: list[tuple[Node, Node]] = [(p, name.iri)] if name.iri else []
        if p in SOURCE_PROPERTIES:
            place = " ".join(unquote(str(o).partition("#")[2]).split()) if name.iri else ""
            out.append((DC.source, Literal(name.words + (f", {place}" if place else "") + (quoted if name.iri else ""))))
        return out

    def translate(self, g: Graph) -> Graph:
        """`g` as it leaves; what the sources are goes beside it (`about`, `named`)."""
        out = Graph()
        for s, p, o in g:
            for q, x in [(p, o)] if (said := self.said(p, o)) is None else said:
                out.add((s, q, x))
        return out

    def about(self) -> Graph:
        """Every source as others may see it (`shown`); a restricted one isn't there."""
        from . import engine

        g = Graph()
        if not self.sources:
            return g
        said = engine.module("sourcelists")
        for s, address, genre in zip(self.sources, said.call("addresses", self.sources), said.call("genres", self.sources), strict=True):
            (node, words), data = self.names[s["key"]], s["data"]
            if node is None:
                continue
            g.add((node, RDF.type, DCTERMS.BibliographicResource))
            g.add((node, DCTERMS.bibliographicCitation, Literal(words)))
            g.add((node, DCTERMS.title, Literal(_text(data.get("title")) or s["key"])))
            g.add((node, DCTERMS.type, Literal(genre)))
            for field, prop in FIELDS.items():
                if data.get(field):
                    g.add((node, prop, Literal(_text(data[field]))))
            if address:
                g.add((node, URIRef(SCHEMA + "url"), URIRef(address)))
            newer = self.names.get(_text(data.get("replaced_by")).strip())
            if newer and newer.iri:
                g.add((node, DCTERMS.isReplacedBy, newer.iri))
        return g

    def named(self, g: Graph) -> Graph:
        """`about`, but only the sources that `g` (as it is in the project) names, and those that came in their place."""
        todo = {x for o in g.objects() if (key := self.key(o)) and (x := self.names[key].iri)}
        every, out, seen = self.about() if todo else Graph(), Graph(), set()
        while todo:
            node = todo.pop()
            seen.add(node)
            for t in every.triples((node, None, None)):
                out.add(t)
            todo |= {o for o in every.objects(node, DCTERMS.isReplacedBy) if isinstance(o, URIRef)} - seen
        return out


def outward_prefixes(prefixes: dict[str, str]) -> dict[str, str]:
    """With one for the source in words, dc:source (unless the project uses that name for something else)."""
    return prefixes if str(DC) in prefixes.values() else {"dc": str(DC), **prefixes}


def _text(value) -> str:
    return ", ".join(value) if isinstance(value, list) else str(value or "")
