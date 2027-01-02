"""The facts about the vocabulary as a whole, which published files carry: who made it, its license, its version, how to cite it.

They come from ontology.yaml and from the releases in CHANGELOG.md, and aren't stored in the vocabulary's files. The ontology's
header gets them all. A module (a skos:ConceptScheme) gets those that are true of each part; the only module of a vocabulary
without classes is the whole of it. What a module says itself, in _scheme.ttl, goes first.
"""

from __future__ import annotations

from collections.abc import Iterator

from rdflib import Graph, Literal, URIRef
from rdflib.namespace import DC, DCTERMS, OWL, RDFS, VANN, XSD
from rdflib.term import Node

from ..files.changelog import releases
from ..files.config import Config, Credit

Facts = tuple[tuple[URIRef, ...], list[tuple[Node, Node]]]  # the properties that say it, and what is said: [(property, value)]


def _date(text: str) -> Literal:
    kind = {4: XSD.gYear, 7: XSD.gYearMonth}.get(len(text), XSD.date)
    return Literal(text, datatype=kind)


def _by(name: str, who: list[Credit]) -> Facts:
    """DCMI's terms want a resource, so who has no address is a text, with the older property of the same name."""
    return (DCTERMS[name], DC[name]), [(DCTERMS[name], URIRef(x.url)) if x.url else (DC[name], Literal(x.title)) for x in who]


def _every(config: Config) -> Iterator[Facts]:
    """What is true of each part of the vocabulary too. DCMI's license and source are resources, so one without an address
    is a text: dcterms:rights for a license, a literal for a source."""
    if said := config.license:
        yield (DCTERMS.license, DCTERMS.rights), [(DCTERMS.license, URIRef(said.url)) if said.url else (DCTERMS.rights, Literal(said.title))]
    yield (DCTERMS.source,), [(DCTERMS.source, URIRef(x.url) if x.url else Literal(x.title)) for x in config.sources]
    yield _by("creator", config.creators)
    yield _by("contributor", config.contributors)
    yield _by("publisher", [config.publisher] if config.publisher else [])
    if config.version:
        yield (OWL.versionInfo,), [(OWL.versionInfo, Literal(config.version))]
    if text := cite(config):
        yield (DCTERMS.bibliographicCitation,), [(DCTERMS.bibliographicCitation, Literal(text))]


def _dates(config: Config) -> Iterator[Facts]:
    """What is only true of the whole: a module may be younger."""
    if config.created:
        yield (DCTERMS.created,), [(DCTERMS.created, _date(config.created))]
    if day := released(config):
        yield (DCTERMS.modified,), [(DCTERMS.modified, _date(day))]


def _prefix(prefix: str, namespace: str) -> Facts:
    return ((VANN.preferredNamespacePrefix, VANN.preferredNamespaceUri),
            [(VANN.preferredNamespacePrefix, Literal(prefix)), (VANN.preferredNamespaceUri, Literal(namespace))])


def _add(g: Graph, node: Node, config: Config, facts: list[Facts]) -> None:
    for properties, said in facts:
        if not any((node, p, None) in g for p in properties):
            for p, o in said:
                g.add((node, p, o))
    for s, p, o in names(config):
        if any(g.triples((node, None, s))):
            g.add((s, p, o))


def about_ontology(g: Graph, node: Node, config: Config) -> None:
    """Add the facts to the ontology's header. Its prefix is that of the classes and properties."""
    facts: list[Facts] = [*_every(config), *_dates(config), _prefix(config.ontology_prefix, config.ontology_ns)]
    if config.version:
        facts.append(((OWL.versionIRI,), [(OWL.versionIRI, version_iri(config, config.version))]))
        if before := previous(config):
            facts.append(((OWL.priorVersion,), [(OWL.priorVersion, version_iri(config, before))]))
    _add(g, node, config, facts)


def about_module(g: Graph, node: Node, config: Config, whole: bool) -> None:
    """Add the facts to a module. `whole`: it is all there is, so the dates are its own."""
    _add(g, node, config, [*_every(config), _prefix(config.prefix, config.base_iri), *(_dates(config) if whole else ())])


def names(config: Config) -> Graph:
    """The names of the people and organizations that have an address, so a reader of the file isn't left with a number."""
    g = Graph()
    for x in [*config.creators, *config.contributors, *([config.publisher] if config.publisher else [])]:
        if x.url:
            g.add((URIRef(x.url), RDFS.label, Literal(x.title)))
    return g


MOST = 6  # names in how to cite it; with more, only the first
#: What only publishing says of a module, so another value is that of another version.
DERIVED = (OWL.versionInfo, DCTERMS.bibliographicCitation, VANN.preferredNamespacePrefix, VANN.preferredNamespaceUri)


def version_iri(config: Config, version: str) -> URIRef:
    return URIRef(f"{config.ontology_iri}/{version}")


def released(config: Config) -> str:
    """The day of the last release, or ""."""
    return dict(releases(config.root)).get(config.version, "") if config.version else ""


def previous(config: Config) -> str:
    """The release before the last one, or ""."""
    versions = [v for v, _ in releases(config.root)]
    after = versions[versions.index(config.version) + 1:] if config.version in versions else []
    return after[0] if after else ""


def cite(config: Config) -> str:
    """How to name the vocabulary in a document, or "" while nobody is named and nothing is released:
    Example Institute (2026). Acme Logistics (version 1.2.0). https://acme.example.com/"""
    who = [x.title for x in config.creators] or ([config.publisher.title] if config.publisher else [])
    if not who and not config.version:
        return ""
    version, year = f" (version {config.version})" if config.version else "", released(config)[:4]
    parts = [f"{config.title}{version}"]
    if who:
        named = f"{who[0]} and others" if len(who) > MOST else " and ".join(filter(None, [("; " if "," in "".join(who) else ", ").join(who[:-1]), who[-1]]))
        parts.insert(0, named + (f" ({year})" if year else ""))
    elif year:
        parts.append(year)
    if config.publisher and config.publisher.title not in who:
        parts.append(config.publisher.title)
    return ". ".join(p.rstrip(".") for p in parts) + f". {config.site_url or config.base_iri}"
