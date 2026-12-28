"""Sources from a list that somebody has already (`termloom sources --from references.bib`): CSL JSON or BibTeX, such as an export
from Zotero; or an RDF file that describes them, such as what termloom exports. editor/sourceimport.js reads the list and makes the
plan; `write` of collect_sources.py writes it."""

from __future__ import annotations

from pathlib import Path

from rdflib import BNode, Graph, Literal, URIRef
from rdflib.namespace import DC, DCTERMS, OWL, RDF, SKOS
from rdflib.term import Node

from ..files.config import Config
from ..files.namespaces import CMNS_AV

MOST = 50_000_000  # bytes


def plan_list(cfg: Config, path: Path, pick: dict[str, str] | None = None) -> dict:
    """What it would make (sourceimport.js plan). `pick`: {name: another name for it, or ""}, only these. Nothing is written.
    OSError or ValueError when the file can't be read."""
    from ..files.source_files import read_sources
    from ..model import engine

    if path.stat().st_size > MOST:
        raise ValueError(f"{path} is too large to be a list of sources.")
    from .bundle import FORMATS, BundleError, read_edited

    if path.suffix.lower() in FORMATS:
        try:
            return plan_graph(cfg, read_edited(path), pick)
        except BundleError as e:
            raise ValueError(str(e)) from e
    raw = path.read_bytes()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1252", "replace")  # an older .bib file
    return engine.module("sourceimport").call("plan", {"text": text, "sourceFiles": read_sources(cfg.root), "pick": pick or {}})


def plan_graph(cfg: Config, g: Graph, pick: dict[str, str] | None = None) -> dict:
    """The same for the sources that `g` describes; also `keys`: {IRI in the file: the source's name here}."""
    from ..files.source_files import read_sources
    from ..model import engine

    found = [{"node": str(s), "says": _says(g, s)} for s in described(g)]
    return engine.module("sourceimport").call("plan", {"described": found, "sourceFiles": read_sources(cfg.root), "pick": pick or {}})


def described(g: Graph) -> list[URIRef]:
    """What `g` describes as a source: with a title, and of that type, or with a reference in words and named as a source."""
    out = []
    for s in {s for s in g.subjects(DCTERMS.title) if isinstance(s, URIRef)}:
        types = set(g.objects(s, RDF.type))
        named = DCTERMS.BibliographicResource in types or ((s, DCTERMS.bibliographicCitation, None) in g and any((None, p, s) in g for p in (DC.source, DCTERMS.source, CMNS_AV.directSource)))
        if named and not types & {OWL.Ontology, OWL.Class, SKOS.Concept, SKOS.ConceptScheme, SKOS.Collection}:
            out.append(s)
    return sorted(out, key=str)


def _says(g: Graph, node: Node, deep: int = 1) -> list:
    """What `g` says of it, as editor/sourceout.js does: [[property, {iri} or {text, lang} or {has: [...]}]]."""
    out: list = []
    for p, o in sorted(g.predicate_objects(node), key=lambda x: (str(x[0]), str(x[1]))):
        if isinstance(o, Literal):
            out.append([str(p), {"text": str(o), "lang": o.language or ""}])
        elif isinstance(o, BNode):
            if deep:
                out.append([str(p), {"has": _says(g, o, deep - 1)}])
        else:
            out.append([str(p), {"iri": str(o)}])
    return out
