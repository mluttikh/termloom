"""What another version of an ontology that the project uses read-only (external/) means for the project: what is gone,
retired, renamed or described differently there, and which of the project's own things refer to it."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field

from rdflib import OWL, BNode, Graph, Literal, URIRef
from rdflib.namespace import DCTERMS

from ..files.config import Config
from ..files.external import SCHEMA, Item, items
from ..files.project import LoadedProject

SHOWN = 30


@dataclass
class Touched:
    """Something of the other ontology that the project refers to, and what is different."""

    iri: str
    name: str
    level: str  # gone | retired | other
    what: list[str]  # "has another name now: Geospatial Site"
    used_by: list[str]  # names of the project's own things
    texts: tuple[str, str] | None = None  # the definition before and now


@dataclass
class OutsideChange:
    title: str
    before: str  # versions, "" when unknown
    after: str
    counts: dict[str, int] = field(default_factory=dict)  # new, gone, retired: of everything in it
    touched: list[Touched] = field(default_factory=list)


def used_by(project: LoadedProject) -> dict[str, set[URIRef]]:
    """What the project refers to in other ontologies, and which of its own things do: {IRI: {subject}}."""
    out: dict[str, set[URIRef]] = {}
    for g in project.files.values():
        for s, p, o in g:
            for node in (p, o):
                if isinstance(node, URIRef) and project.config.external_for(str(node)) and (owner := _owner(g, s)):
                    out.setdefault(str(node), set()).add(owner)
    return out


def _owner(g: Graph, node) -> URIRef | None:
    """The named thing that a part of a rule belongs to."""
    seen = set()
    while isinstance(node, BNode) and node not in seen:
        seen.add(node)
        node = next((s for s, _ in g.subject_predicates(node)), None)
    return node if isinstance(node, URIRef) else None


def retired(g: Graph, iri: str) -> bool:
    s = URIRef(iri)
    return (s, OWL.deprecated, Literal(True)) in g or bool(successors(g, iri))


def successors(g: Graph, iri: str) -> list[str]:
    """What the makers of the ontology say to use instead."""
    return sorted(str(o) for p in (DCTERMS.isReplacedBy, URIRef(SCHEMA + "supersededBy")) for o in g.objects(URIRef(iri), p) if isinstance(o, URIRef))


def compare(old_config: Config, old: Graph, project: LoadedProject, changed: set[str], new_config: Config | None = None,
            new: Graph | None = None) -> list[OutsideChange]:
    """What is different between `old` and `new`, the copies of all other ontologies together (default: the project's), for each
    ontology that is in both. `project`: whose references count. `changed`: the files (external/cco.ttl) that differ. The others
    are only named when something that the project uses is different: one ontology may say something about a class of another."""
    new_config, new = new_config or project.config, project.external if new is None else new
    was, now = ({i.iri: i for i in items(c, g)} for c, g in ((old_config, old), (new_config, new)))
    used, out = used_by(project), []
    curie = project.curie

    def name(iri: str) -> str:
        item = now.get(iri) or was.get(iri)
        return item.label if item else project.label(URIRef(iri))

    done = set()
    for e in new_config.external:
        before = next((x for x in old_config.external if x.namespace == e.namespace), None)
        if not before or e.namespace in done:
            continue
        done.add(e.namespace)
        mine = [{i for i in side if (x := c.external_for(i)) and x.namespace == e.namespace} for side, c in ((was, old_config), (now, new_config))]
        left = {i for i in mine[1] if retired(new, i)} - {i for i in mine[0] if retired(old, i)}
        change = OutsideChange(e.title or e.prefix, before.version, e.version,
                               {"new": len(mine[1] - mine[0]), "gone": len(mine[0] - mine[1]), "retired": len(left & mine[0])})
        for iri in sorted(mine[0] & set(used), key=lambda i: (was[i].label.casefold(), i)):
            t = _touched(iri, was, now, new, left, name, curie)
            if t:
                t.used_by = sorted({project.label(s) for s in used[iri]}, key=str.casefold)
                change.touched.append(t)
        change.touched.sort(key=lambda t: ("gone", "retired", "other").index(t.level))
        if change.touched or e.file in changed:
            out.append(change)
    return out


def _touched(iri: str, was: dict[str, Item], now: dict[str, Item], new: Graph, left: set[str], name: Callable[[str], str],
             curie: Callable[[URIRef], str]) -> Touched | None:
    a, b = was[iri], now.get(iri)

    def instead() -> str:
        if by := [x for x in successors(new, iri) if x in now]:
            return f"; use {' or '.join(f'{name(x)} ({curie(URIRef(x))})' for x in by)} instead"
        same = [x for x in now.values() if x.iri != iri and x.source == a.source and x.kind == a.kind and x.label.casefold() == a.label.casefold()
                and not retired(new, x.iri)]
        return f"; another one has that name now, {curie(URIRef(same[0].iri))}: check that it means the same" if len(same) == 1 else ""

    if not b:
        return Touched(iri, a.label, "gone", ["is gone" + instead()], [])
    what, texts = [], None
    if iri in left:
        what.append("is retired: it is still there, but its makers advise against using it" + instead())
    if a.label != b.label:
        what.append(f"has another name now: {b.label}")
    if a.definition != b.definition and a.definition and b.definition:
        what.append("has another definition")
        texts = (a.definition, b.definition)
    if a.kind == b.kind:
        up = [_above(iri, side) for side in (was, now)]
        for words, some in (("is no longer a kind of", up[0] - up[1]), ("is now also a kind of", up[1] - up[0])):
            if some:
                what.append(f"{words} {', '.join(sorted(name(x) for x in some))}")
        for words, x, y in (("domain (what it belongs to)", a.domain, b.domain), ("range (what it links to)", a.range, b.range)):
            if x != y:
                old, new_ = (", ".join(name(i) for i in side) or "anything" for side in (x, y))
                what.append(f"has another {words}: {old} → {new_}")
    else:
        what.append("is another kind of thing now")
    return Touched(iri, a.label, "retired" if iri in left else "other", what, [], texts) if what else None


def _above(iri: str, side: dict[str, Item]) -> set[str]:
    found, todo = set(), [iri]
    while todo:
        item = side.get(todo.pop())
        more = [p for p in item.parents if p not in found] if item else []
        found.update(more)
        todo += more
    return found - {iri}


def render(changes: list[OutsideChange], project: LoadedProject, markdown: bool = False) -> str:
    """The changes in words: for the terminal, or as a section of a pull request's comment. "" when there are none."""
    strong, mark = (lambda s: f"**{s}**" if markdown else s), "❗ " if markdown else ""
    lines = ["### Other ontologies that this project uses", ""] if markdown and changes else []
    for c in changes:
        versions = "" if c.before == c.after else f" {c.before} → {c.after or '?'}" if c.before else f" {c.after}"
        words = {"new": "new", "gone": "gone", "retired": "newly retired"}
        counts = ", ".join(f"{n:,} {words[k]}" for k, n in c.counts.items() if n)
        lines.append(f"{strong(c.title + versions)}: {counts or 'nothing new, gone or retired'}.")
        if not c.touched:
            lines += ["Nothing that this project uses of it is different.", ""]
            continue
        lines += [f"What this project uses, and is different ({len(c.touched)}):", ""]
        for t in c.touched[:SHOWN]:
            by = ", ".join(t.used_by[:5]) + (f" and {len(t.used_by) - 5} more" if len(t.used_by) > 5 else "")
            curie = project.curie(URIRef(t.iri))
            lines.append(f"- {mark if t.level != 'other' else ''}{strong(t.name)} ({curie}) {'. It '.join(t.what)}. Used by: {by}.")
            if t.texts:
                lines += [f"  {'> ' if markdown else ''}Before: {t.texts[0]}", *(["  >"] if markdown else []), f"  {'> ' if markdown else ''}Now: {t.texts[1]}"]
        if len(c.touched) > SHOWN:
            lines.append(f"- And {len(c.touched) - SHOWN} more.")
        lines.append("")
    return "\n".join(lines).rstrip() + "\n" if changes else ""


