"""Groups of terms: skos:Collection and skos:OrderedCollection (SKOS Reference, section 9).

A group names terms from any level and any module, beside the hierarchy: the load carriers a warehouse system
offers, the steps of a process in order. A group lives in `vocab/<module>/_groups/<id>.ttl`, with an IRI under
the base IRI like a term's; its folder says which module's steward looks after it. Its members may come from any
module. An ordered group keeps its order in one RDF list (skos:memberList), whose items are members too (S36).

The checks are the engine's (editor/groups.js, checks.js); this module reads groups for the website, the review
of pull requests and `termloom check --only tidy --fix`.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

from rdflib import Graph, Literal, URIRef
from rdflib.collection import Collection
from rdflib.namespace import RDF, SKOS
from rdflib.term import Node

from ..files.config import Config, Module

GROUPS_DIR = "_groups"  # <module>/_groups/<id>.ttl: one group each


@dataclass
class Group:
    iri: URIRef
    ordered: bool
    members: list[URIRef]  # an ordered group's in its order, then any others; else sorted by IRI
    labels: dict[str, str] = field(default_factory=dict)
    definition: str = ""

    def label(self, lang: str) -> str:
        return self.labels.get(lang) or self.labels.get("") or next(iter(sorted(self.labels.items())), ("", ""))[1]


def is_group(g: Graph, s) -> bool:
    """Typed as a group, or (as SKOS's domains say) with members."""
    return ((s, RDF.type, SKOS.Collection) in g or (s, RDF.type, SKOS.OrderedCollection) in g
            or any(True for _ in g.objects(s, SKOS.member)) or any(True for _ in g.objects(s, SKOS.memberList)))


def listed(g: Graph, s) -> list:
    """The items of a group's order (skos:memberList), each once, or [] without one."""
    head = g.value(s, SKOS.memberList)
    if head is None:
        return []
    try:
        items = list(Collection(g, head))
    except Exception:  # noqa: BLE001 (not a well-formed list: the checks say so)
        return []
    out = []
    for x in items:
        if x not in out:
            out.append(x)
    return out


def members(g: Graph, s) -> list[URIRef]:
    """A group's named members: an ordered group's in its order, then any others (sorted); else sorted."""
    order = [x for x in listed(g, s) if isinstance(x, URIRef)]
    rest = sorted({x for x in g.objects(s, SKOS.member) if isinstance(x, URIRef) and x not in order}, key=str)
    return order + rest


def read_group(g: Graph, s: URIRef, lang: str) -> Group:
    labels = {(o.language or ""): str(o) for o in g.objects(s, SKOS.prefLabel) if isinstance(o, Literal)}
    definition = next((str(o) for o in g.objects(s, SKOS.definition) if isinstance(o, Literal) and (o.language or "") == lang), "")
    ordered = (s, RDF.type, SKOS.OrderedCollection) in g or g.value(s, SKOS.memberList) is not None
    return Group(s, ordered, members(g, s), labels, definition)


def groups(g: Graph, lang: str) -> list[Group]:
    """Every named group, sorted by IRI."""
    found = set(g.subjects(RDF.type, SKOS.Collection)) | set(g.subjects(RDF.type, SKOS.OrderedCollection)) \
        | set(g.subjects(SKOS.member, None)) | set(g.subjects(SKOS.memberList, None))
    return [read_group(g, s, lang) for s in sorted((x for x in found if isinstance(x, URIRef)), key=str)]


def inferred_members(g: Graph) -> list[tuple]:
    """skos:member for each item of an ordered group's list (S36), for downloads read by tools that don't infer it."""
    out = []
    for s in set(g.subjects(SKOS.memberList, None)):
        for x in listed(g, s):
            if (s, SKOS.member, x) not in g and not isinstance(x, Literal):
                out.append((s, SKOS.member, x))
    return out


def group_home(module_path: str, gid: str) -> Path:
    return Path(module_path) / GROUPS_DIR / f"{gid}.ttl"


def module_of_group(config: Config, g: Graph, s) -> Module | None:
    """The module of a group that has no folder yet: the one it says it is in, or else that of most of its terms."""
    schemes: dict[Node, Module] = {URIRef(config.scheme_iri(m.id)): m for m in config.modules}
    for o in sorted(g.objects(s, SKOS.inScheme), key=str):
        if o in schemes:
            return schemes[o]
    found = Counter(o for x in members(g, s) for o in {*g.objects(x, SKOS.inScheme), *g.objects(x, SKOS.topConceptOf)} if o in schemes)
    return schemes[min(found, key=lambda o: (-found[o], str(o)))] if found else None


__all__ = ["GROUPS_DIR", "Group", "group_home", "groups", "inferred_members", "is_group", "listed", "members", "module_of_group", "read_group"]
