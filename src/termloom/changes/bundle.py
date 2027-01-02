"""One Turtle file for tools that expect a single file (Protégé, TopBraid, VocBench), and back.

`merge` writes the module files as they are stored (no derived narrower links), so an engineer can
open it in such a tool. `split` puts the edited file back into the term files: only files whose
content changed are rewritten, new terms get a file in their module, and nothing is written when
anything can't be placed. The result is an ordinary change for a pull request."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

from rdflib import BNode, Graph, URIRef
from rdflib.namespace import FOAF, OWL, RDF, SKOS
from rdflib.term import Node

from ..files.config import ID_PATTERN, Config, Module, reserved_id
from ..files.fmt import prefixes_for
from ..files.namespaces import CMNS_AV, declarations
from ..files.project import IGNORED_DIRS
from ..files.source_files import SOURCES_DIR
from ..files.turtle import parse_turtle, serialize
from ..model.facts import DERIVED, about_module, names
from ..model.foundation_out import copy_of, named, take_out
from ..model.groups import group_home, is_group, listed, module_of_group
from ..model.ontology import focus, is_class, is_individual, module_of, property_kind, value_types
from ..model.source_graph import Outward, outward_prefixes
from .source_return import take_back
from .unchanged import keep_order, keep_sides, meaning, says


class BundleError(Exception):
    pass


def _modules(config: Config, ids: list[str] | None) -> list[Module]:
    return [config.module(m) for m in ids] if ids else list(config.modules)


def _files(config: Config, modules: list[Module]) -> list[Path]:
    out = []
    for m in modules:
        folder = config.root / m.path
        if folder.is_dir():
            out += sorted(folder.rglob("*.ttl"))
    return out


def check_output(config: Config, out: Path) -> None:
    """A merged file inside the project would be read as part of it, doubling every term."""
    root, out = config.root.resolve(), out.resolve()
    if root in out.parents:
        parts = out.relative_to(root).parts[:-1]
        if not any(p in IGNORED_DIRS or p.startswith(".") for p in parts):
            raise BundleError(f"Write the merged file outside the project, or into dist/: inside the project it "
                              f"would be read as part of the vocabulary. ({out})")


def merge(config: Config, modules: list[str] | None = None, sources: bool = True) -> str:
    """With classes or properties, the file gets the ontology's header too, so ontology tools show its IRI
    (split leaves the header out again: it is made from ontology.yaml). With `sources`, the sources go by their own address and in words,
    with what they are (source_graph.py; split takes them back)."""
    from ..model.ontology import classes, header, properties

    g = Graph()
    for path in _files(config, _modules(config, modules)):
        g += parse_turtle(path.read_text(encoding="utf-8"), str(path))
    head = header(config) if classes(config, g) or properties(config, g) else Graph()
    prefixes = prefixes_for(config, g)
    if sources:
        names = Outward(config)
        g, prefixes = names.translate(g) + names.named(g), outward_prefixes(prefixes)
    g += head
    g += declarations(g)
    if config.foundation:
        g += named(config, copy_of(config), g)
    return serialize(g, prefixes, config.languages)


@dataclass
class SplitResult:
    changed: list[Path] = field(default_factory=list)
    added: list[Path] = field(default_factory=list)
    removed: list[Path] = field(default_factory=list)  # deleted (with allow_delete) or kept (without)
    ignored: list[str] = field(default_factory=list)  # what the editing tool added that is not vocabulary
    left_out: list[str] = field(default_factory=list)  # what the file says about names of others: no file here describes them
    sources: list[str] = field(default_factory=list)  # the sources that the file says something else about: to change in their own files
    unclear: list[str] = field(default_factory=list)  # what has a restricted source now: which one can't be told from the file
    problems: list[str] = field(default_factory=list)


def _curie(config: Config, node) -> str:
    s = str(node)
    best = max(((p, ns) for p, ns in config.all_prefixes().items() if s.startswith(ns)), key=lambda x: len(x[1]), default=None)
    return f"{best[0]}:{s[len(best[1]):]}" if best else s


def _closure(g: Graph, subject) -> Graph:
    """A subject's triples, with the blank nodes they lead to."""
    out, todo, seen = Graph(), [subject], set()
    while todo:
        s = todo.pop()
        if s in seen:
            continue
        seen.add(s)
        for p, o in g.predicate_objects(s):
            out.add((s, p, o))
            if isinstance(o, BNode):
                todo.append(o)
    return out


def _drop(g: Graph, subjects) -> None:
    """Remove all that `g` says about `subjects`, with the blank nodes only they lead to: half a rule says nothing."""
    inside = {x for s in subjects for x in _closure(g, s).subjects() if isinstance(x, BNode)}
    for s in subjects:
        g.remove((s, None, None))
    # What is still said by something else stays (a blank node two subjects share).
    kept, todo = set(), [x for x in inside if any(s not in inside for s in g.subjects(None, x))]
    while todo:
        x = todo.pop()
        if x not in kept:
            kept.add(x)
            todo += [o for o in g.objects(x) if isinstance(o, BNode)]
    for x in inside - kept:
        g.remove((x, None, None))


def _normalise(config: Config, sources: Outward, g: Graph, result: SplitResult, known, before: Graph) -> Graph:
    """Undo what ontology tools add: declarations of SKOS's own terms, owl:NamedIndividual types,
    and narrower links (stored as broader); ontology headers are not part of a term file. `known`: what has
    a file in the project, which a tool can't have added; `before`: what those files say."""
    g = Graph() + g
    for x, y in list(g.subject_objects(SKOS.narrower)):
        g.remove((x, SKOS.narrower, y))
        g.add((y, SKOS.broader, x))
    for scheme, c in list(g.subject_objects(SKOS.hasTopConcept)):
        g.remove((scheme, SKOS.hasTopConcept, c))
        g.add((c, SKOS.topConceptOf, scheme))
    # Protégé declares SKOS concepts and schemes as individuals; termloom's files don't say so.
    skos_things = {s for t in (SKOS.Concept, SKOS.ConceptScheme, SKOS.Collection, SKOS.OrderedCollection) for s in g.subjects(RDF.type, t)}
    individuals = [s for s in g.subjects(RDF.type, OWL.NamedIndividual) if s in skos_things]
    for s in individuals:
        g.remove((s, RDF.type, OWL.NamedIndividual))
    if individuals:
        result.ignored.append(f"{len(individuals)} 'owl:NamedIndividual' types")
    undeclare(g)
    g = take_out(config, g)
    for s in sorted(set(g.subjects(RDF.type, OWL.Ontology)), key=str):
        result.ignored.append(f"the ontology header {s}")
        _drop(g, [s])
    leave_about(config, g, before)
    _leave_sources(config, sources, g, result, known)
    others = sorted({s for s in g.subjects() if isinstance(s, URIRef) and s not in known
                     and not str(s).startswith(config.namespaces)}, key=str)
    for s in others:
        said = sorted({_curie(config, p) for p in g.predicates(s) if p != RDF.type})
        if said:
            result.left_out.append(f"{_curie(config, s)} ({', '.join(said)})")
        else:  # Protégé declares every name it meets
            result.ignored.append(f"the declaration of {s}")
    _drop(g, others)
    return g


def leave_about(config: Config, g: Graph, before: Graph) -> None:
    """Take out what a download says about the vocabulary as a whole (facts.py): ontology.yaml says it. What the project's files
    say too stays."""
    said = names(config)
    for s in {*g.subjects(RDF.type, SKOS.ConceptScheme)}:
        about_module(said, s, config, whole=True)
        for p in DERIVED:
            said += g.triples((s, p, None))
    said += focus(config, g)  # publishing works these out: the thing a term is the word for, the class of a value, ...
    said += ((s, RDF.type, c) for s, c in value_types(g))
    said += ((s, SKOS.member, x) for s in g.subjects(SKOS.memberList) for x in listed(g, s))
    for t in said:
        if t not in before:
            g.remove(t)


def undeclare(g: Graph) -> None:
    """Take out what merge adds about borrowed properties: not part of a term file."""
    used = Graph()  # also of one that isn't used any more
    for p in (CMNS_AV.usageNote, CMNS_AV.directSource, CMNS_AV.adaptedFrom, FOAF.focus):
        used.add((BNode(), p, BNode()))
    for t in declarations(used):
        g.remove(t)


def _leave_sources(config: Config, sources: Outward, g: Graph, result: SplitResult, known) -> None:
    """Take out what the file says about the project's sources (merge describes them): their own files say it, sources/<key>.md."""
    nodes = {n.iri: k for k, n in sources.names.items() if n.iri} | {URIRef(sources.base + k): k for k in sources.names}
    found = [s for s in nodes if s not in known and (s, None, None) in g]
    ours = sources.about({nodes[s] for s in found})
    for s in found:
        now, was = ({(p, meaning(x, o, p)) for p, o in x.predicate_objects(s) if p != RDF.type} for x in (g, ours))
        if now and now != was:
            result.sources.append(f"{SOURCES_DIR}/{nodes[s]}.md")
    result.sources = sorted(set(result.sources))
    _drop(g, found)


FORMATS = {".ttl": "turtle", ".owl": "xml", ".rdf": "xml", ".xml": "xml", ".nt": "nt", ".jsonld": "json-ld"}


def read_edited(path: Path) -> Graph:
    """Turtle, RDF/XML (Protégé's default 'RDF/XML Syntax'), N-Triples or JSON-LD, by file extension."""
    fmt = FORMATS.get(path.suffix.lower(), "turtle")
    text = path.read_text(encoding="utf-8")
    try:
        if fmt == "xml" and text.lstrip().startswith("<?xml") and "<Ontology" in text[:2000]:
            raise BundleError("This is OWL/XML, which termloom can't read. In Protégé choose File > Save as > "
                              "'Turtle Syntax' (or 'RDF/XML Syntax').")
        if fmt == "turtle":
            return parse_turtle(text, str(path))
        from ..files.turtle import keep_literals

        keep_literals()
        return Graph().parse(data=text, format=fmt)
    except BundleError:
        raise
    except Exception as e:
        raise BundleError(f"{path.name} can't be read as {fmt}: {str(e).strip().splitlines()[0]}") from e


def split(config: Config, edited: Graph | str, modules: list[str] | None = None, allow_delete: bool = False,
          dry_run: bool = False) -> SplitResult:
    """`edited`: the edited graph, or Turtle text."""
    result = SplitResult()
    if isinstance(edited, str):
        try:
            edited = parse_turtle(edited, "merged file")
        except Exception as e:
            raise BundleError(f"The file can't be read as Turtle: {str(e).strip().splitlines()[0]}") from e
    mods = _modules(config, modules)

    # Which subjects live in which file today.
    owner: dict = {}
    current: dict[Path, tuple[str, list, Graph]] = {}
    for path in _files(config, mods):
        file_text = path.read_text(encoding="utf-8")
        g = parse_turtle(file_text, str(path))
        named = sorted({s for s in g.subjects() if isinstance(s, URIRef)}, key=str)
        current[path] = (file_text, named, g)
        for s in named:
            if s in owner:
                result.problems.append(f"{s} is described in two files ({owner[s].relative_to(config.root)} and "
                                       f"{path.relative_to(config.root)}); merge them by hand first.")
            owner[s] = path
    before = Graph()
    for _, _, g in current.values():
        before += g
    sources = Outward(config)
    edited, unclear = take_back(sources, edited, before)
    result.unclear = sorted(_curie(config, s) if isinstance(s, URIRef) else "a definition" for s in unclear)
    edited = _normalise(config, sources, edited, result, owner, before)
    keep_sides(edited, before)

    # New subjects: terms go into their module (by skos:inScheme), a module's scheme into its scheme file,
    # classes and properties into the module's _ontology/ (by rdfs:isDefinedBy).
    from .authoring import SCHEME_FILE
    from .tidy import ONTOLOGY_FILE, home

    scheme_module: dict[Node, Module] = {URIRef(config.scheme_iri(m.id)): m for m in mods}
    other_schemes = {URIRef(config.scheme_iri(m.id)) for m in config.modules} - set(scheme_module)
    new_files: dict[Path, list] = {}
    for s in sorted({s for s in edited.subjects() if isinstance(s, URIRef)} - set(owner), key=str):
        name = _curie(config, s)
        if s in scheme_module:
            path = config.root / scheme_module[s].path / SCHEME_FILE
        elif (s, RDF.type, SKOS.Concept) not in edited and is_group(edited, s):  # in the module of most of its terms
            module = module_of_group(config, edited, s)
            gid = str(s)[len(config.base_iri):] if str(s).startswith(config.base_iri) else ""
            if module is None or module not in mods:
                result.problems.append(f"New group {name}: " + ("it belongs to another module; merge and split that module too." if module
                                                                else "it has no terms of a module, so it has no folder. Put a term in it."))
                continue
            if not ID_PATTERN.fullmatch(gid) or reserved_id(gid):
                result.problems.append(f"New group {name}: its IRI must be {config.base_iri}<identifier>.")
                continue
            path = config.root / group_home(module.path, gid)
        elif (s, RDF.type, SKOS.Concept) not in edited and (is_class(edited, s) or property_kind(edited, s)
                                                             or is_individual(config, edited, s)):
            target, why = home(config, edited, s)
            if target is None:
                result.problems.append(f"{name}: {why}.")
                continue
            if not any(Path(m.path) in target.parents for m in mods):
                result.problems.append(f"{name} belongs to another module; merge and split that module too.")
                continue
            path = config.root / target
        elif (s, RDF.type, SKOS.Concept) in edited:
            schemes = set(edited.objects(s, SKOS.inScheme)) | set(edited.objects(s, SKOS.topConceptOf))
            targets = [scheme_module[x] for x in schemes if x in scheme_module]
            if len(targets) != 1:
                where = ("is in another module's scheme; merge and split that module too" if schemes & other_schemes
                         else "needs skos:inScheme with exactly one module's scheme")
                result.problems.append(f"New term {name} {where}.")
                continue
            cid = str(s)[len(config.base_iri):]
            if not cid or "/" in cid or "#" in cid:
                result.problems.append(f"New term {name}: its IRI must be {config.base_iri}<identifier>.")
                continue
            path = config.root / targets[0].term_file(cid)
        else:
            result.problems.append(f"{name} is neither a term, a group, a class, a property, an individual nor a module, so it has no "
                                   "file to go into. Remove it, or add it to a file by hand.")
            continue
        new_files.setdefault(path, []).append(s)
    reachable = set()
    for s in set(owner) | {s for subs in new_files.values() for s in subs}:
        reachable |= set(_closure(edited, s).subjects())
    # Axioms about no single resource (owl:AllDisjointClasses, ...) go to their module's _ontology.ttl.
    axioms: dict[Path, Graph] = {}
    loose = {s for s in edited.subjects() if isinstance(s, BNode)} - reachable
    tops = {b for b in loose if not any(isinstance(x, BNode) and x in loose for x in edited.subjects(None, b))}
    for b in sorted(tops, key=str):
        closure = _closure(edited, b)
        named = {o for o in closure.objects() if isinstance(o, URIRef)
                 and (is_class(edited, o) or property_kind(edited, o))}
        modules_ = {m.id: m for o in named if (m := module_of(config, edited, o)) is not None and m in mods}
        if len(modules_) != 1:
            result.problems.append(f"A blank node ({', '.join(sorted(edited.qname(str(p)) for p in set(edited.predicates(b))))}) "
                                   "is not attached to any term, and its classes don't belong to one module.")
            continue
        target = config.root / next(iter(modules_.values())).path / ONTOLOGY_FILE
        axioms.setdefault(target, Graph()).__iadd__(closure)
    for path in new_files:
        if path.exists() and path not in current:
            result.problems.append(f"{path.relative_to(config.root)} already exists but is not part of this merge.")

    # Case clashes among new and existing ids (the same file on Windows and macOS).
    from .authoring import _case_clash

    def short(iri: str) -> str:
        return iri[len(ns):] if (ns := max((n for n in config.namespaces if iri.startswith(n)), key=len, default="")) else iri

    known = [str(s) for s in owner]
    for subjects in new_files.values():
        for s in subjects:
            other = _case_clash(str(s), known)
            if other:
                result.problems.append(f"New term '{short(str(s))}' differs from '{short(other)}' only in upper/lower case.")
            known.append(str(s))
    if result.problems:
        return result

    # The new content of every file.
    writes: dict[Path, str] = {}
    for path, (old_text, named, old) in current.items():
        g = Graph() + axioms.pop(path, Graph())
        for s in named + new_files.get(path, []):
            g += _closure(edited, s)
        if len(g) == 0:
            result.removed.append(path)
            continue
        if says(g) == says(old):
            continue
        keep_order(g, old, _closure)
        new_text = serialize(g, prefixes_for(config, g), config.languages)
        if new_text != old_text:
            writes[path] = new_text
            result.changed.append(path)
    for path in axioms:  # a module's first _ontology.ttl
        new_files.setdefault(path, [])
    for path, subjects in new_files.items():
        if path in current:
            continue
        g = Graph() + axioms.get(path, Graph())
        for s in subjects:
            g += _closure(edited, s)
        writes[path] = serialize(g, prefixes_for(config, g), config.languages)
        result.added.append(path)
    if dry_run:
        return result
    for path, content in writes.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
    if allow_delete:
        for path in result.removed:
            path.unlink()
    return result
