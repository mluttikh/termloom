"""The project's foundation (files/foundation.py) in the files that leave the project. The project's own files say only
`acme:Pallet rdfs:subClassOf cco:ont00000995`, and nobody can read that number. So the downloads, a merged file and the file of one
class also have the name of each class of the foundation that they refer to, the classes above it, and the version:

    cco:ont00000995 a owl:Class ; rdfs:label "Material Artifact"@en ; rdfs:subClassOf bfo:0000040 ;
        rdfs:isDefinedBy <https://www.commoncoreontologies.org/CommonCoreOntologiesMerged> .
    <https://www.commoncoreontologies.org/CommonCoreOntologiesMerged> dcterms:title "Common Core Ontologies" ; owl:versionInfo "2.2" .

`named` makes that. Two more downloads differ: `without` has nothing of the foundation, and `importing` gets it from its makers.
The foundation isn't an owl:Ontology in these files: a file with two of those confuses ontology tools."""

from __future__ import annotations

from rdflib import BNode, Graph, Literal, URIRef
from rdflib.namespace import DCTERMS, OWL, RDF, RDFS
from rdflib.term import Node

from ..files.config import Config, External
from ..files.foundation import CHOICES, PARTS, entry


def _parts(config: Config) -> list[tuple[External, URIRef]]:
    """The entries of the foundation's ontologies, each with the ontology's own identifier."""
    names = CHOICES[config.foundation].parts if config.foundation else ()
    return [(e, URIRef(PARTS[p].iri)) for p in names if (e := entry(config, p))]


def copy_of(config: Config) -> Graph:
    """The project's copy of the foundation."""
    from ..files.turtle import parse_turtle

    g = Graph()
    for e, _ in _parts(config):
        if (path := config.root / e.file).is_file():
            g += parse_turtle(path.read_text(encoding="utf-8"), str(path))
    return g


def named(config: Config, copy: Graph, g: Graph) -> Graph:
    """What a file with `g` says of the foundation: of the classes and properties that `g` refers to, and those above them."""
    out, parts = Graph(), _parts(config)
    spaces = tuple(e.namespace for e, _ in parts)
    if not spaces:
        return out
    todo = {x for t in g for x in t if isinstance(x, URIRef) and str(x).startswith(spaces)}
    seen: set[Node] = set()
    while todo:
        x = todo.pop()
        kinds = [t for t in copy.objects(x, RDF.type) if str(t).startswith(str(OWL))]
        if x in seen or not kinds:  # not in this copy: `validate` reports it
            continue
        seen.add(x)
        for p, values in ((RDF.type, kinds), (RDFS.label, copy.objects(x, RDFS.label))):
            for o in values:
                out.add((x, p, o))
        for p in (RDFS.subClassOf, RDFS.subPropertyOf):
            for o in copy.objects(x, p):
                if isinstance(o, URIRef):
                    out.add((x, p, o))
                    todo.add(o)
        e, iri = next((e, iri) for e, iri in parts if str(x).startswith(e.namespace))
        out.add((x, RDFS.isDefinedBy, iri))
        out.add((iri, DCTERMS.title, Literal(e.title)))
        if e.version:
            out.add((iri, OWL.versionInfo, Literal(e.version)))
        if e.source:
            out.add((iri, DCTERMS.source, URIRef(e.source)))
    return out


def take_out(config: Config, g: Graph) -> Graph:
    """`g` as the project's own files have it: without what `named` said. What somebody else said of a class of the foundation stays."""
    if not (parts := _parts(config)):
        return g
    nodes = tuple(e.namespace for e, _ in parts)
    about = {s for s in g.subjects() if isinstance(s, URIRef) and (str(s).startswith(nodes) or s in {iri for _, iri in parts})}
    if not about:
        return g
    refer = Graph()
    for s in about:
        refer.add((s, RDF.type, OWL.Class))
    said = named(config, copy_of(config), refer)
    out = Graph()
    for t in g:
        if t not in said:
            out.add(t)
    return out


def _own(config: Config, g: Graph) -> Graph:
    """`g` without what it says about the foundation's classes; the project's own statements still refer to them."""
    spaces, nodes = tuple(e.namespace for e, _ in _parts(config)), {iri for _, iri in _parts(config)}
    out = Graph()
    for s, p, o in g:
        if not (isinstance(s, URIRef) and (s in nodes or str(s).startswith(spaces))):
            out.add((s, p, o))
    return out


def importing(config: Config, g: Graph) -> Graph:
    """For Protégé and reasoners: instead of the names, an import of the whole foundation, with all its rules. The address is where
    the project's copy came from, a fixed version: the makers' own address of Common Core gives what they are working on."""
    if not (parts := _parts(config)):
        return g
    out, last = _own(config, g), parts[-1][0]  # Common Core and IOF Core bring BFO with them
    if last.source:
        out.add((URIRef(config.ontology_iri), RDF.type, OWL.Ontology))
        out.add((URIRef(config.ontology_iri), OWL.imports, URIRef(last.source)))
    return out


def without(config: Config, g: Graph) -> Graph:
    """For who doesn't use the foundation: no statement that refers to it, also not inside a rule (half a rule says something else)."""
    if not (parts := _parts(config)):
        return g
    spaces = tuple(e.namespace for e, _ in parts)
    own = _own(config, g)
    into: dict[Node, set[Node]] = {}  # a blank node -> what has it as a value
    gone: set[Node] = set()  # the blank nodes that refer to the foundation, also through another one
    ours = lambda x: not (isinstance(x, URIRef) and str(x).startswith(spaces))  # noqa: E731
    for s, p, o in own:
        if isinstance(o, BNode):
            into.setdefault(o, set()).add(s)
        if isinstance(s, BNode) and not (ours(p) and ours(o)):
            gone.add(s)
    todo = list(gone)
    while todo:
        for s in into.get(todo.pop(), ()):
            if isinstance(s, BNode) and s not in gone:
                gone.add(s)
                todo.append(s)
    out = Graph()
    for s, p, o in own:
        if s not in gone and o not in gone and ours(p) and ours(o):
            out.add((s, p, o))
    # What only a rule that is gone led to.
    kept: set[Node] = {s for s in out.subjects() if s not in into}  # a named one, or an axiom of its own, such as owl:AllDisjointClasses
    left = list(kept)
    while left:
        for o in out.objects(left.pop()):
            if isinstance(o, BNode) and o not in kept:
                kept.add(o)
                left.append(o)
    for s in {s for s in out.subjects() if s not in kept}:
        out.remove((s, None, None))
    return out
