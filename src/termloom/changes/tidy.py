"""Put hand-written files into termloom's standard structure: one home file per resource.

The standard structure is one rule: every named resource has exactly one home file.

- a module's scheme:  <module>/_scheme.ttl
- a term:             <module>/<id>.ttl, or <module>/<letter>/<id>.ttl with layout: by-letter
                      (its module comes from skos:inScheme), with the blank nodes it leads to
- a group of terms:   <module>/_groups/<id>.ttl, in the module whose folder holds it now (groups.py)
- reserved:           names starting with "_" directly in a module folder (files and folders, except
                      the by-letter folder "_") are module-level: _scheme.ttl now; for OWL later
                      _ontology.ttl (header, imports, axioms about no single resource) and
                      _ontology/<Id>.ttl (one class or property each, IRIs <base_iri>ontology/<Id>).
                      Term ids can't start with "_" or contain "/".

The rule is about resources, not SKOS: when termloom supports OWL, classes and properties get their
home in _ontology/, apart from the terms, so a concept `pallet` and a class `Pallet` can both exist
and no term moves. Until then `tidy` leaves everything that isn't a term or a scheme where it is,
and lists it, except what is already in a module-level file or folder.

Free structure keeps working: files with several terms are valid, and nothing runs `tidy` by itself.
It only rewrites files whose statements change, moves a file with `git mv` when all of it goes to
one new place (so its history is kept), and changes nothing when anything conflicts.
"""

from __future__ import annotations

import subprocess
from dataclasses import dataclass, field
from pathlib import Path

from rdflib import BNode, Graph, Literal, URIRef
from rdflib.compare import isomorphic
from rdflib.namespace import DCTERMS, RDF, SKOS
from rdflib.term import Node

from ..files.config import RESERVED_PREFIX, Config, reserved_id, reserved_name
from ..files.fmt import prefixes_for
from ..files.project import LoadedProject, is_shape_file, load_project
from ..files.turtle import serialize
from ..model.foundation_out import take_out
from .authoring import SCHEME_FILE

ONTOLOGY_DIR = "_ontology"  # <module>/_ontology/<Id>.ttl: one class or property each
ONTOLOGY_FILE = "_ontology.ttl"  # <module>/_ontology.ttl: axioms about no single class


class TidyError(Exception):
    pass


@dataclass
class Move:
    source: Path
    target: Path


@dataclass
class TidyPlan:
    moves: list[Move] = field(default_factory=list)  # whole files, with git mv
    writes: dict[Path, str] = field(default_factory=dict)  # new or changed content (after the moves)
    added: list[Path] = field(default_factory=list)  # files that didn't exist
    changed: list[Path] = field(default_factory=list)  # existing files whose statements change
    deleted: list[Path] = field(default_factory=list)  # files whose content all went elsewhere
    converted: list[str] = field(default_factory=list)  # narrower -> broader and the like
    left: dict[Path, list[str]] = field(default_factory=dict)  # what stays, per file, and why
    problems: list[str] = field(default_factory=list)
    read: dict[Path, Graph] = field(default_factory=dict)  # files that described sources, without those descriptions
    skipped: list[str] = field(default_factory=list)  # described sources that get no file, and why
    lost: list[str] = field(default_factory=list)  # what a description says that no source file takes over

    @property
    def empty(self) -> bool:
        return not (self.moves or self.writes or self.deleted)


def home(config: Config, data: Graph, s, file_of=None) -> tuple[Path | None, str]:
    """The home file of subject `s` (relative to the project root), or None with the reason. `file_of`: where a
    subject is now (a group stays in the module whose folder holds it)."""
    from ..files.config import ID_PATTERN
    from ..model.ontology import INDIVIDUALS_DIR, in_namespace, individual_id, is_class, is_individual, local_id, module_of, property_kind

    for m in config.modules:
        if s == URIRef(config.scheme_iri(m.id)):
            return Path(m.path) / SCHEME_FILE, ""
    if (s, RDF.type, SKOS.Concept) not in data and is_individual(config, data, s) \
            and not (is_class(data, s) or property_kind(data, s)):
        rid = individual_id(config, s)
        if not ID_PATTERN.fullmatch(rid):
            return None, "its identifier can't be a file name"
        module = module_of(config, data, s)
        if module is None:
            return None, "it has no module (rdfs:isDefinedBy)"
        return Path(module.path) / INDIVIDUALS_DIR / f"{rid}.ttl", ""
    if (s, RDF.type, SKOS.Concept) not in data and (is_class(data, s) or property_kind(data, s)):
        if not in_namespace(config, s):
            return None, f"it is a class or property outside the ontology's namespace ({config.ontology_ns})"
        rid = local_id(config, s)
        if not ID_PATTERN.fullmatch(rid):
            return None, "its identifier can't be a file name"
        module = module_of(config, data, s)
        if module is None:
            return None, "it has no module (rdfs:isDefinedBy)"
        return Path(module.path) / ONTOLOGY_DIR / f"{rid}.ttl", ""
    from ..model.groups import group_home, is_group, module_of_group

    if (s, RDF.type, SKOS.Concept) not in data and is_group(data, s):  # <module>/_groups/<id>.ttl
        iri = str(s)
        gid = iri[len(config.base_iri):] if iri.startswith(config.base_iri) else ""
        if not ID_PATTERN.fullmatch(gid or "-") or not gid:
            return None, f"it is a group whose identifier isn't a name under {config.base_iri}"
        now = file_of(s) if file_of else None
        module = (config.module_for_path(now) if now else None) or module_of_group(config, data, s)
        if module is None:
            return None, "it is a group outside the module folders, without terms of a module"
        return group_home(module.path, gid), ""
    if (s, RDF.type, SKOS.Concept) not in data:
        return None, "not a term, group, class, property, individual or module; termloom doesn't place these"
    iri = str(s)
    if not iri.startswith(config.base_iri):
        return None, f"its identifier isn't under {config.base_iri}"
    cid = iri[len(config.base_iri):]
    if not cid or "/" in cid or "#" in cid:
        return None, "its identifier can't be a file name"
    if reserved_id(cid):
        return None, f"its id starts with '{RESERVED_PREFIX}', which is reserved for module files"
    schemes = (set(data.objects(s, SKOS.inScheme)) | set(data.objects(s, SKOS.topConceptOf))
               | set(data.subjects(SKOS.hasTopConcept, s)))
    modules = [m for m in config.modules if URIRef(config.scheme_iri(m.id)) in schemes]
    if len(modules) > 1 and file_of and (now := file_of(s)):  # in several: it stays where it is
        modules = [m for m in modules if m == config.module_for_path(now)] or modules
    if len(modules) != 1:
        return None, "it is in no module (skos:inScheme)" if not modules else "it is in more than one module"
    return Path(modules[0].term_file(cid)), ""


def _normalise(g: Graph) -> tuple[Graph, list[str]]:
    """termloom stores only broader links and skos:topConceptOf (narrower links and top concepts are
    derived when publishing)."""
    g, notes = Graph() + g, []
    narrower = list(g.subject_objects(SKOS.narrower))
    for x, y in narrower:
        g.remove((x, SKOS.narrower, y))
        g.add((y, SKOS.broader, x))
    tops = list(g.subject_objects(SKOS.hasTopConcept))
    for scheme, c in tops:
        g.remove((scheme, SKOS.hasTopConcept, c))
        g.add((c, SKOS.topConceptOf, scheme))
    if narrower:
        notes.append(f"{len(narrower)} narrower link(s) as broader links on the narrower terms")
    if tops:
        notes.append(f"{len(tops)} top-term link(s) as skos:topConceptOf on the terms")
    return g, notes


def _owners(g: Graph) -> dict[BNode, set]:
    """For every blank node, the named subjects whose statements lead to it."""
    owners: dict[BNode, set] = {}
    for s in {s for s in g.subjects() if isinstance(s, URIRef)}:
        todo, seen = [o for o in g.objects(s) if isinstance(o, BNode)], set()
        while todo:
            b = todo.pop()
            if b in seen:
                continue
            seen.add(b)
            owners.setdefault(b, set()).add(s)
            todo += [o for o in g.objects(b) if isinstance(o, BNode)]
    return owners


def plan(config: Config, modules: list[str] | None = None, project: LoadedProject | None = None) -> TidyPlan:
    """What `tidy` would do. `modules`: only place the terms of these modules."""
    project = project or load_project(config)
    result = TidyPlan()
    root = config.root
    if project.errors:
        result.problems += [f"{e.path.relative_to(root)} can't be read ({e.message}); fix it first."
                            for e in project.errors]
        return result
    selected = [Path(config.module(m).path) for m in modules] if modules else None
    homes: dict = {}

    def allowed(h: Path | None) -> bool:
        return h is not None and (selected is None or any(m in h.parents for m in selected))

    def home_of(s) -> tuple[Path | None, str]:
        if s not in homes:
            h, why = home(config, project.data, s, project.file_of)
            if h is not None and not allowed(h):
                h, why = None, "its module wasn't selected"
            homes[s] = (h, why)
        return homes[s]

    def axiom_home(g: Graph, b: BNode) -> Path | None:
        """An axiom about no single resource (owl:AllDisjointClasses, ...) goes to the _ontology.ttl of the
        module its classes and properties belong to, if they all belong to one."""
        from ..model.ontology import in_namespace, is_class, module_of, property_kind

        top, seen = b, set()
        while top not in seen:
            seen.add(top)
            up = [x for x in g.subjects(None, top) if isinstance(x, BNode)]
            if not up:
                break
            top = up[0]
        named, todo, visited = set(), [top], set()
        while todo:
            n = todo.pop()
            if n in visited:
                continue
            visited.add(n)
            for o in g.objects(n):
                (todo.append(o) if isinstance(o, BNode) else named.add(o))
        data = project.data
        mods = {m.id: m for x in named if in_namespace(config, x) and (is_class(data, x) or property_kind(data, x))
                and (m := module_of(config, data, x)) is not None}
        if len(mods) != 1:
            return None
        h = Path(next(iter(mods.values())).path) / ONTOLOGY_FILE
        return h if allowed(h) else None

    def module_level(path: Path) -> bool:  # _ontology.ttl, _ontology/...: not tidy's business yet
        module = config.module_for_path(path)
        return module is not None and reserved_name(path.resolve().relative_to((root / module.path).resolve()).parts[0])

    sources = {p: g for p, g in project.files.items() if not is_shape_file(config, p)}
    if not modules:
        sources_back(config, sources, result)
        if config.foundation:  # an export also says what the classes of the foundation are
            for p, g in sources.items():
                if (own := take_out(config, now := result.read.get(p, g))) is not now:
                    result.read[p] = own
    target: dict[Path, Graph] = {}  # absolute path -> its new content
    contributors: dict[Path, set[Path]] = {}  # target -> the files its statements come from
    for path, original in sorted(sources.items()):
        g, converted = _normalise(result.read.get(path, original))
        result.converted += [f"{path.relative_to(root)}: {c}" for c in converted]
        owners = _owners(g)
        for t in g:
            s = t[0]
            if isinstance(s, BNode):  # goes with the named subject(s) that lead to it
                dests = {home_of(x)[0] for x in owners.get(s, set())}
                if len(dests) > 1:
                    names = ", ".join(sorted(project.curie(x) for x in owners[s]))
                    result.problems.append(f"{path.relative_to(root)}: a blank node is shared by {names}, which "
                                           "belong in different files. Give each its own copy first.")
                    continue
                dest = next(iter(dests), None) if dests else axiom_home(g, s)
            else:
                dest, why = home_of(s)
                entry = f"{project.describe(s)}: {why}"
                if dest is None and not module_level(path) and entry not in result.left.get(path, []):
                    result.left.setdefault(path, []).append(entry)
            dest = root / dest if dest is not None else path
            target.setdefault(dest, Graph()).add(t)
            contributors.setdefault(dest, set()).add(path)

    # Two homes that are the same file on Windows and macOS.
    seen: dict[str, Path] = {}
    for p in target:
        other = seen.setdefault(str(p).casefold(), p)
        if other != p:
            result.problems.append(f"{other.relative_to(root)} and {p.relative_to(root)} differ only in "
                                   "upper/lower case; rename one of the terms first.")
    # A home that exists but isn't a vocabulary file would be overwritten.
    for p in target:
        if p.exists() and p not in sources:
            result.problems.append(f"{p.relative_to(root)} already exists and isn't a vocabulary file.")
    if result.problems:
        return result

    # A file whose statements all go to one new place is moved (git mv), so its history is kept.
    moved_to: dict[Path, Path] = {}
    for dest, srcs in sorted(contributors.items()):
        if dest in sources or len(srcs) != 1:
            continue
        (src,) = srcs
        if src not in moved_to and all(src not in s2 for d2, s2 in contributors.items() if d2 != dest):
            moved_to[src] = dest
            result.moves.append(Move(src, dest))
    moved_from = {d: s for s, d in moved_to.items()}

    for dest, g in sorted(target.items()):
        before = sources.get(dest, sources.get(moved_from.get(dest)))
        if before is not None and isomorphic(before, g):
            continue  # nothing changes, or a pure move
        result.writes[dest] = serialize(g, prefixes_for(config, g), config.languages)
        (result.changed if before is not None else result.added).append(dest)
    result.deleted = [s for s in sources if s not in target and s not in moved_to]
    return result


def sources_back(config: Config, files: dict[Path, Graph], result: TidyPlan) -> None:
    """A file from another project, or an export of this one, describes its sources (source_graph.py): they get files of their own,
    sources/<key>.md, and the terms name them as the project does."""
    from ..files.source_files import parse_source, shown
    from ..model.source_graph import RESTRICTED, Outward
    from .bundle import _drop, leave_about, undeclare
    from .import_sources import described, plan_graph
    from .source_return import take_back

    if not any((None, DCTERMS.bibliographicCitation, None) in g or (None, RDF.type, DCTERMS.BibliographicResource) in g for g in files.values()):
        return
    every = Graph()  # the terms can be in another file than the sources they name
    for g in files.values():
        every += g
    if not described(every):
        return
    found = plan_graph(config, every)
    result.skipped = [f"{s['id'] or s['title'] or 'a source'}: {s['why']}" for s in found["skipped"]]
    keys: dict[Node, str] = {URIRef(node): key for node, key in found["keys"].items()}
    result.lost = [f"{s['key']} has a file already, and stays as it is; the other file also says {'; '.join(s['more'])}" for s in found["there"] if s["more"]]
    if found["left"]:
        result.lost.append(f"a source file has no field for {', '.join(found['left'])}")
    names = Outward(config, [shown(parse_source(Path(c["path"]).stem, c["text"])) for c in found["changes"]])
    for path, g in files.items():
        if not any(s in keys for s in {*g.subjects(), *g.objects()}):
            continue  # it has nothing to do with them
        now, unclear = take_back(names, g, Graph(), keys)
        for s in unclear:  # nothing here says which one
            now.add((s, DCTERMS.source, Literal(RESTRICTED)))
        _drop(now, [s for s in keys if (s, None, None) in now])
        undeclare(now)
        leave_about(config, now, Graph())
        if not isomorphic(now, g):
            result.read[path] = now
    for c in found["changes"]:
        result.writes[config.root / c["path"]] = c["text"]
        result.added.append(config.root / c["path"])


def _git(root: Path, *args: str) -> bool:
    return subprocess.run(["git", *args], cwd=root, capture_output=True).returncode == 0


def apply(config: Config, p: TidyPlan) -> None:
    if p.problems:
        raise TidyError("\n".join(p.problems))
    root = config.root
    git = _git(root, "rev-parse", "--is-inside-work-tree")
    for m in p.moves:
        m.target.parent.mkdir(parents=True, exist_ok=True)
        if not (git and _git(root, "ls-files", "--error-unmatch", str(m.source))
                and _git(root, "mv", str(m.source), str(m.target))):
            m.source.rename(m.target)
    for path, text in p.writes.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        if git:  # staged like the moves and removals, so `git status` shows the whole change
            _git(root, "add", str(path))
    for path in p.deleted:
        if not (git and _git(root, "ls-files", "--error-unmatch", str(path)) and _git(root, "rm", "-q", str(path))):
            path.unlink(missing_ok=True)
    for module in config.modules:  # folders left empty by the moves
        folder = root / module.path
        for d in sorted((x for x in folder.rglob("*") if x.is_dir()), key=lambda x: len(x.parts), reverse=True):
            if not any(d.iterdir()):
                d.rmdir()
