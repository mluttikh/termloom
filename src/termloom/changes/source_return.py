"""The sources in a file that comes back (split): from what `Outward` made of them, the source's own address and the source in
words, to the project's <.../sources/en-13698-1#clause%203.1>. What nobody changed comes back exactly as it was; a place that
somebody changed in the words, and a source they added, are found by the words or the address."""

from __future__ import annotations

from rdflib import BNode, Graph, Literal, URIRef
from rdflib.namespace import DC, DCTERMS
from rdflib.term import Node

from ..files.namespaces import CMNS_AV
from ..files.source_files import source_iri
from ..model.source_graph import QUOTED, SOURCE_PROPERTIES, Outward

ALL = (DC.source, *SOURCE_PROPERTIES)


def take_back(sources: Outward, edited: Graph, before: Graph, others: dict[Node, str] | None = None) -> tuple[Graph, list[Node]]:
    """`edited` with its sources as the project's files name them (`before`: those files), and the subjects with a restricted
    source that wasn't there before: nobody can tell which one that is. `others`: more names of sources, {IRI in the file: key}."""
    g = Graph() + edited
    keys, words = _known(sources, g, others or {})
    restricted = {n.words for n in sources.names.values() if n.iri is None}
    unclear = []
    twins = {_who(before, b): b for b in set(before.subjects()) if isinstance(b, BNode)}
    for s in set(g.subjects()):
        here = {(p, o) for p in ALL for o in g.objects(s, p)}
        was = twins.get(_who(g, s)) if isinstance(s, BNode) else s
        olds = list(before.predicate_objects(was)) if was is not None else []
        _other_links(sources, g, s, olds)
        if not here:
            continue
        # What the project's file has just like this. Not a link to the source's own name here: that can stand for a place in it too.
        stay = {(p, o) for p, o in olds if (p, o) in here and (p, o) not in (sources.said(p, o) or [])}
        back, used = _unchanged(sources, olds, here)
        for p, o in sorted(here - stay - used, key=lambda x: (x[0] != DC.source, str(x[1]))):  # the words first: they have the place
            if p == DC.source and isinstance(o, Literal):
                text, quoted = str(o), str(o).endswith(QUOTED)
                text = text.removesuffix(QUOTED)
                if text in restricted:
                    unclear.append(s)
                    continue
                said = next((w for w in words if text == w or text.startswith(f"{w}, ")), None)
                q = CMNS_AV.directSource if quoted else DCTERMS.source
                back.add((q, _iri(sources, words[said], text[len(said) + 2:]) if said else Literal(text, lang=o.language)))
            elif o in keys:
                if not any(sources.key(x) == keys[o] for _, x in back | stay):
                    back.add((p, _iri(sources, keys[o])))
            else:
                stay.add((p, o))
        for p, o in here - stay - back:
            g.remove((s, p, o))
        for p, o in back:
            g.add((s, p, o))
    return g, unclear


def _iri(sources: Outward, key: str, place: str = "") -> URIRef:
    return URIRef(source_iri(sources.base.removesuffix("sources/"), f"@{key}, {place}" if place.strip() else f"@{key}"))


def _known(sources: Outward, g: Graph, others: dict[Node, str]) -> tuple[dict[Node, str], dict[str, str]]:
    """The sources by address and by words, the longest first: as they are now, and as the file describes them, when a source was
    changed here in the meantime. Not those with the same words as another one."""
    keys: dict[Node, str] = {**{n.iri: k for k, n in sources.names.items() if n.iri}, **others}
    every = [n.words for n in sources.names.values()]
    words = {n.words: k for k, n in sources.names.items() if n.iri and every.count(n.words) == 1}
    now = dict(words)
    for node, text in g.subject_objects(DCTERMS.bibliographicCitation):
        if node in keys:
            words.setdefault(str(text), keys[node])
        elif str(text) in now:
            keys[node] = now[str(text)]
    return keys, dict(sorted(words.items(), key=lambda x: -len(x[0])))


def _unchanged(sources: Outward, olds: list, here: set) -> tuple[set, set]:
    """What the project's file says and the edited one still has in words: (that, what it became)."""
    back, used = set(), set()
    text = lambda o: (str(o), getattr(o, "language", None))  # noqa: E731
    texts = {text(o): (p, o) for p, o in here if p == DC.source}
    for p, o in olds:
        said = sources.said(p, o) if p in SOURCE_PROPERTIES else None
        if not said or (at := texts.get(text(said[-1][1]))) is None:
            continue
        used.add(at)
        for _, link in said[:-1]:
            if (p, link) not in here:  # somebody made "quoted" of "based on", or the other way round
                p = next((q for q in SOURCE_PROPERTIES if (q, link) in here), p)
            used.add((p, link))
        back.add((p, o))
    return back, used


def _other_links(sources: Outward, g: Graph, s: Node, olds: list) -> None:
    """Any other property that names a source, such as rdfs:seeAlso: its link, back to the source's name here."""
    for p, o in olds:
        said = None if p in SOURCE_PROPERTIES else sources.said(p, o)
        if said is None or any((s, *x) not in g for x in said):
            continue
        for x in said:
            if x not in olds:
                g.remove((s, *x))
        g.add((s, p, o))


def _who(g: Graph, node: Node) -> tuple:
    """A blank node, which gets another name in every file, by what it says and the thing it belongs to."""
    top, seen = node, set()
    while isinstance(top, BNode) and top not in seen:
        seen.add(top)
        top = next(iter(g.subjects(None, top)), top)
    return ("" if isinstance(top, BNode) else str(top),
            frozenset((str(p), str(o)) for p, o in g.predicate_objects(node) if p not in ALL and not isinstance(o, BNode)))
