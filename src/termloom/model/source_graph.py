"""The project's sources (files/source_files.py) as RDF, for the downloads and each source's own page: in the words that
library catalogues use (Dublin Core), with the source on one line for tools that only show that."""

from __future__ import annotations

from rdflib import Graph, Literal, URIRef
from rdflib.namespace import DCTERMS, RDF

from ..files.config import Config
from ..files.source_files import SOURCES_DIR, shown_sources

SCHEMA = "https://schema.org/"
FIELDS = {"publisher": DCTERMS.publisher, "number": DCTERMS.identifier, "date": DCTERMS.date, "language": DCTERMS.language}


def source_graph(config: Config) -> Graph:
    """Each source as others may see it (`shown`): of a restricted one only that it is one."""
    from . import engine

    g = Graph()
    sources = shown_sources(config.root)
    if not sources:
        return g
    base = f"{config.base_iri}{SOURCES_DIR}/"
    said = engine.module("sourcelists")
    for s, line, address, genre in zip(sources, said.call("citations", sources), said.call("addresses", sources),
                                       said.call("genres", sources), strict=True):
        node, data = URIRef(base + s["key"]), s["data"]
        g.add((node, RDF.type, DCTERMS.BibliographicResource))
        g.add((node, DCTERMS.bibliographicCitation, Literal(line)))
        if data.get("access") == "restricted":
            continue
        g.add((node, DCTERMS.title, Literal(_text(data.get("title")) or s["key"])))
        g.add((node, DCTERMS.type, Literal(genre)))
        for field, prop in FIELDS.items():
            if data.get(field):
                g.add((node, prop, Literal(_text(data[field]))))
        if address:
            g.add((node, URIRef(SCHEMA + "url"), URIRef(address)))
        if data.get("replaced_by"):
            g.add((node, DCTERMS.isReplacedBy, URIRef(base + _text(data["replaced_by"]).strip())))
    return g


def _text(value) -> str:
    return ", ".join(value) if isinstance(value, list) else str(value or "")
