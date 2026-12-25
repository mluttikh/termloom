"""What an ontology tool wrote differently but still says the same.

Protégé and ROBOT write the classes of a division, a union or a group in their own order, and say on either of
two classes that they never overlap. split puts back how the project's files say it, so that a file changes only
when what it says changes."""

from __future__ import annotations

from rdflib import BNode, Graph, URIRef
from rdflib.namespace import OWL, RDF

# Lists whose order means nothing.
UNORDERED = {OWL.unionOf, OWL.intersectionOf, OWL.oneOf, OWL.members, OWL.distinctMembers, OWL.disjointUnionOf, OWL.hasKey}
# Statements that say the same from either side.
SYMMETRIC = (OWL.disjointWith, OWL.propertyDisjointWith, OWL.equivalentClass, OWL.equivalentProperty, OWL.inverseOf,
             OWL.sameAs, OWL.differentFrom)


def meaning(g: Graph, node, p=None, above: tuple = ()) -> str:
    """What `node` says, as a text: equal for two nodes that say the same. `p`: the property that leads to it."""
    if not isinstance(node, BNode):
        return node.n3()
    if node in above:
        return "loop"
    above = (*above, node)
    if (node, RDF.first, None) in g:
        items, at, seen = [], node, set()
        while isinstance(at, BNode) and at not in seen:
            seen.add(at)
            items += [meaning(g, o, None, above) for o in g.objects(at, RDF.first)]
            at = next(iter(g.objects(at, RDF.rest)), RDF.nil)
        return "(" + " ".join(sorted(items) if p in UNORDERED else items) + ")"
    return "[" + "; ".join(sorted(f"{q.n3()} {meaning(g, o, q, above)}" for q, o in g.predicate_objects(node))) + "]"


def _tops(g: Graph) -> set:
    """Blank nodes nothing leads to: statements about no single class, such as owl:AllDisjointClasses."""
    return {s for s in g.subjects() if isinstance(s, BNode)} - set(g.objects())


def says(g: Graph) -> set[str]:
    named = {f"{s.n3()} {p.n3()} {meaning(g, o, p)}" for s, p, o in g if isinstance(s, URIRef)}
    return named | {meaning(g, b) for b in _tops(g)}


def keep_sides(edited: Graph, before: Graph) -> None:
    """Say "A and B never overlap" (and the like) on the side the files say it."""
    for p in SYMMETRIC:
        for a, b in list(edited.subject_objects(p)):
            if not isinstance(a, URIRef) or not isinstance(b, URIRef) or (b, p, a) not in before or (b, p, a) in edited:
                continue
            edited.add((b, p, a))
            if (a, p, b) not in before:
                edited.remove((a, p, b))


def keep_order(g: Graph, old: Graph, closure) -> None:
    """Put back the file's own way of writing (its order) for every part that says the same. `closure(g, node)`:
    the statements about a node, with the blank nodes they lead to."""
    def replace(new, was) -> None:
        for t in closure(g, new):
            g.remove(t)
        for t in closure(old, was):
            g.add(t)

    for s, p, was in list(old):
        if not isinstance(s, URIRef) or not isinstance(was, BNode):
            continue
        said = meaning(old, was, p)
        for new in list(g.objects(s, p)):
            if isinstance(new, BNode) and len(list(g.subject_predicates(new))) == 1 and meaning(g, new, p) == said:
                g.remove((s, p, new))
                replace(new, was)
                g.add((s, p, was))
                break
    mine = {meaning(g, b): b for b in _tops(g)}
    for was in _tops(old):
        new = mine.get(meaning(old, was))
        if new is not None:
            replace(new, was)
