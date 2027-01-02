"""Loading an ontology project from disk (or from a Git revision)."""

from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import threading
from dataclasses import dataclass, field
from pathlib import Path

from rdflib import BNode, Graph, Literal, URIRef
from rdflib.namespace import RDF, SKOS

from .config import Config, not_utf8
from .namespaces import ADMS, STATUS_NAMES
from .turtle import file_prefixes, keep_literals, parse_turtle

IGNORED_DIRS = {".git", "dist", "node_modules", ".venv", "__pycache__"}
SITE_MARKER = ".termloom-site"  # in the folder of a built site: not part of the vocabulary


@dataclass
class ParseError:
    path: Path
    message: str


@dataclass
class LoadedProject:
    config: Config
    data: Graph  # vocabulary / ontology content
    shapes: Graph  # SHACL shapes
    files: dict[Path, Graph] = field(default_factory=dict)
    subject_files: dict[URIRef, list[Path]] = field(default_factory=dict)
    errors: list[ParseError] = field(default_factory=list)
    prefixes: dict[str, str] = field(default_factory=dict)
    external: Graph = field(default_factory=Graph)  # ontologies used read-only (external/), not part of `data`
    texts: dict[Path, str] = field(default_factory=dict)  # the Turtle of `files`, for the checks engine
    external_texts: dict[Path, str] = field(default_factory=dict)
    engine_results: dict | None = None  # what the checks engine found (engine.analyze), once per project

    # -- helpers used by validation, site and diff ---------------------------
    def label(self, node, lang: str | None = None) -> str:
        graph = self.data
        if len(self.external) and not _named(self.data, node) and _named(self.external, node):
            graph = self.external
        return label_of(graph, node, lang or self.config.default_language)

    def curie(self, node) -> str:
        s = str(node)
        best = None
        for p, ns in self.prefixes.items():
            if s.startswith(ns) and (best is None or len(ns) > len(best[1])):
                best = (p, ns)
        return f"{best[0]}:{s[len(best[1]):]}" if best else s

    def describe(self, node) -> str:
        """'Label (prefix:id)' for messages."""
        lbl = self.label(node)
        cur = self.curie(node)
        return f"{lbl} ({cur})" if lbl != cur else cur

    def concepts(self) -> list[URIRef]:
        return sorted({s for s in self.data.subjects(RDF.type, SKOS.Concept) if isinstance(s, URIRef)}, key=str)

    def file_of(self, subject: URIRef) -> Path | None:
        files = self.subject_files.get(subject)
        return files[0] if files else None


def _named(graph: Graph, node) -> bool:
    from rdflib.namespace import DCTERMS, RDFS

    return any(True for p in (SKOS.prefLabel, RDFS.label, DCTERMS.title) for _ in graph.objects(node, p))


def label_of(graph: Graph, node, lang: str = "en") -> str:
    labels = list(graph.objects(node, SKOS.prefLabel))
    if not labels:
        from rdflib.namespace import DCTERMS, RDFS

        labels = list(graph.objects(node, RDFS.label)) + list(graph.objects(node, DCTERMS.title))
    if labels:
        for wanted in (lang, None, ""):
            for lit in labels:
                if isinstance(lit, Literal) and (lit.language or None) == (wanted or None):
                    return str(lit)
        return str(min(labels, key=str))
    s = str(node)
    return s.rsplit("/", 1)[-1].rsplit("#", 1)[-1] or s


def status_of(graph: Graph, node) -> str:
    st = graph.value(node, ADMS.status)
    return STATUS_NAMES.get(st, "") if st is not None else ""


def is_tombstone(graph: Graph, node) -> bool:
    """A retired entity with a replacement and no place in a hierarchy: the old IRI a rename leaves behind
    (as the editor's checks and trees see it)."""
    from rdflib.namespace import DCTERMS, OWL, RDFS, SKOS

    retired = status_of(graph, node) in ("deprecated", "withdrawn") or (node, OWL.deprecated, Literal(True)) in graph
    placed = any(True for _ in graph.objects(node, SKOS.broader)) or any(True for _ in graph.objects(node, SKOS.topConceptOf)) \
        or any(isinstance(o, URIRef) and o != OWL.Thing for o in graph.objects(node, RDFS.subClassOf))
    return retired and not placed and any(isinstance(o, URIRef) for o in graph.objects(node, DCTERMS.isReplacedBy))


def iter_ttl_files(root: Path) -> list[Path]:
    """The Turtle files of the project, leaving out hidden and ignored folders (without descending into them)."""
    out = []
    for folder, dirs, files in os.walk(root):
        if SITE_MARKER in files:  # a site termloom built (its pages have .ttl files next to them)
            dirs[:] = []
            continue
        dirs[:] = [d for d in dirs if d not in IGNORED_DIRS and not d.startswith(".")]
        out.extend(Path(folder, f) for f in files if f.endswith(".ttl"))
    return sorted(out)


def is_shape_file(config: Config, path: Path) -> bool:
    first = config.rel(path).split("/")[0]
    return any(first == s.strip("/").split("/")[0] for s in config.shapes)


class ParseCache:
    """What each file parsed into (its triples and prefixes), by the hash of its text, kept in a file between
    runs: a file that didn't change isn't parsed again. JSON, so that a cache file that came with a cloned
    repository can't run code (as a pickle could); at worst it gives wrong data, which its owner wrote."""

    VERSION = 1

    def __init__(self, path: Path | None):
        self.path = path
        self.old: dict[str, list] = {}
        self.new: dict[str, list] = {}
        self.terms: dict = {}
        if path and path.is_file():
            from .. import __version__

            try:
                data = json.loads(path.read_text(encoding="utf-8"))
                if data.get("version") == [self.VERSION, __version__]:
                    self.old = data["files"]
            except (OSError, ValueError, AttributeError, KeyError):  # unreadable or old: parse everything
                self.old = {}

    @staticmethod
    def _encode(t):
        if isinstance(t, Literal):
            return [str(t), t.language, str(t.datatype) if t.datatype else None]
        return ("_" if isinstance(t, BNode) else "<") + str(t)

    def _decode(self, x):
        if isinstance(x, list):
            return Literal(x[0], lang=x[1], datatype=URIRef(x[2]) if x[2] else None)
        t = self.terms.get(x)
        if t is None:
            t = self.terms[x] = BNode(x[1:]) if x[0] == "_" else URIRef(x[1:])
        return t

    def parse(self, text: str, source: str) -> Graph:
        key = hashlib.sha1(text.encode("utf-8")).hexdigest()
        hit = self.old.get(key)
        if hit is None:
            g = parse_turtle(text, source)
            enc = self._encode
            self.new[key] = [[[enc(s), enc(p), enc(o)] for s, p, o in g], file_prefixes(g)]
            return g
        triples, prefixes = hit
        self.new[key] = hit
        keep_literals()  # literals as they were written
        g = Graph(bind_namespaces="none")
        for p, ns in prefixes.items():
            g.bind(p, ns)
        dec = self._decode
        g.addN((dec(s), dec(p), dec(o), g) for s, p, o in triples)
        return g

    def save(self) -> None:
        if not self.path:
            return
        from .. import __version__

        self.path.parent.mkdir(parents=True, exist_ok=True)
        ignore = self.path.parent / ".gitignore"  # the cache folder ignores itself: not for Git
        if not ignore.exists():
            ignore.write_text("*\n", encoding="utf-8")
        tmp = self.path.with_suffix(f".{os.getpid()}.{threading.get_ident()}.tmp")  # two may save at once
        tmp.write_text(json.dumps({"version": [self.VERSION, __version__], "files": self.new}, ensure_ascii=False,
                                  separators=(",", ":")), encoding="utf-8")
        tmp.replace(self.path)


def load_texts(config: Config, texts: dict[Path, str], cache: Path | None = None) -> LoadedProject:
    data, shapes = Graph(), Graph()
    prefixes = config.all_prefixes()
    project = LoadedProject(config=config, data=data, shapes=shapes, prefixes=prefixes)
    from .questions import example_files

    examples = example_files(config)  # example data of competency questions: not part of the vocabulary
    from .external import files as external_files

    examples = {config.rel(p) for p in examples}
    external = {config.rel(p) for p in external_files(config)}
    parsed = ParseCache(cache)
    for path, text in sorted(texts.items()):
        rel = config.rel(path)
        if rel in examples:
            continue
        if rel in external:  # used read-only, not part of the vocabulary
            try:
                project.external += parse_turtle(text, str(path))
                project.external_texts[path] = text
            except Exception as exc:  # noqa: BLE001 (rdflib raises several exception types)
                project.errors.append(ParseError(path, _short_error(exc, text)))
            continue
        try:
            g = parsed.parse(text, str(path))
        except Exception as exc:  # noqa: BLE001 (rdflib raises several exception types)
            project.errors.append(ParseError(path, _short_error(exc, text)))
            continue
        project.files[path] = g
        project.texts[path] = text
        for p, ns in file_prefixes(g).items():
            if p not in prefixes and ns not in prefixes.values():
                prefixes[p] = ns
        target = shapes if is_shape_file(config, path) else data
        for t in g:
            target.add(t)
        if target is data:
            for s in set(g.subjects()):
                if isinstance(s, URIRef):
                    project.subject_files.setdefault(s, []).append(path)
    parsed.save()
    return project


def load_project(config: Config, cache: Path | None = None) -> LoadedProject:
    """The project as its files are now. `cache`: a file to keep what the files parsed into, so that the next
    load parses only the files that changed."""
    texts, unreadable = {}, []
    for p in iter_ttl_files(config.root):
        try:
            texts[p] = p.read_text(encoding="utf-8")
        except UnicodeDecodeError as exc:
            unreadable.append(ParseError(p, f"it {not_utf8(exc)}"))
    project = load_texts(config, texts, cache)
    project.errors += unreadable
    return project


def load_project_at_revision(config: Config, rev: str, cache: Path | None = None) -> LoadedProject:
    """Load the project as it was at a Git revision (for diffs). `cache`: as load_project's."""
    root = config.root.resolve()
    top = Path(_git(root, "rev-parse", "--show-toplevel").strip())
    rel_root = root.relative_to(top)
    listing = _git(top, "ls-tree", "-r", "-z", rev, "--", str(rel_root) if str(rel_root) != "." else ".")
    wanted = {}  # blob -> paths
    for entry in listing.split("\0"):
        if not entry or "\t" not in entry:
            continue
        meta, name = entry.split("\t", 1)
        kind, blob = meta.split()[1:3]
        if kind != "blob" or not name.endswith(".ttl"):
            continue
        path = top / name
        rel = path.relative_to(root)
        if any(part in IGNORED_DIRS or part.startswith(".") for part in rel.parts[:-1]):
            continue
        wanted.setdefault(blob, []).append(path)
    texts = {}
    for blob, data in _blobs(top, list(wanted)).items():  # one git process for all of them
        for path in wanted[blob]:
            texts[path] = data.decode("utf-8")
    return load_texts(config, texts, cache)


def replace_files(project: LoadedProject, texts: dict[Path, str]) -> LoadedProject:
    """The project with these files' texts instead (new files added), changed in place: quicker than loading it
    again when few files change. A triple another file also has stays."""
    config = project.config
    for path, text in texts.items():
        g = parse_turtle(text, str(path))
        target = project.shapes if is_shape_file(config, path) else project.data
        old = project.files.get(path)
        if old is not None:
            others = [project.files[q] for s in set(old.subjects()) for q in project.subject_files.get(s, [])
                      if q != path and q in project.files]
            for tr in old:
                if not any(tr in o for o in others):
                    target.remove(tr)
            for s in set(old.subjects()):
                if isinstance(s, URIRef) and path in project.subject_files.get(s, []):
                    project.subject_files[s].remove(path)
        for tr in g:
            target.add(tr)
        if target is project.data:
            for s in set(g.subjects()):
                if isinstance(s, URIRef):
                    project.subject_files.setdefault(s, []).append(path)
        project.files[path], project.texts[path] = g, text
    project.engine_results = None
    return project


def _blobs(top: Path, blobs: list[str]) -> dict[str, bytes]:
    """The contents of Git objects, by their ids, read by one `git cat-file --batch`."""
    if not blobs:
        return {}
    result = subprocess.run(["git", "cat-file", "--batch"], cwd=top, input="\n".join(blobs).encode() + b"\n",
                            capture_output=True)
    if result.returncode != 0:
        raise RuntimeError(f"git cat-file failed: {result.stderr.decode(errors='replace').strip()}")
    out, data, at = {}, result.stdout, 0
    for blob in blobs:
        end = data.index(b"\n", at)
        header = data[at:end].split()
        if len(header) < 3 or header[1] == b"missing":
            raise RuntimeError(f"git cat-file: {blob} is missing")
        size = int(header[2])
        out[blob] = data[end + 1:end + 1 + size]
        at = end + 1 + size + 1  # the contents end with a newline of the batch's own
    return out


def files_at_revision(config: Config, rev: str, folder: str) -> dict[str, str]:
    """The files directly in `folder` (relative to the project) at a Git revision: {name: text}."""
    root = config.root.resolve()
    top = Path(_git(root, "rev-parse", "--show-toplevel").strip())
    where = (root / folder).relative_to(top).as_posix()
    out = {}
    for name in _git(top, "ls-tree", "--name-only", rev, "--", where + "/").splitlines():
        out[name.rsplit("/", 1)[-1]] = _git(top, "show", f"{rev}:{name}")
    return out


def changed_paths(config: Config, base: str, head: str | None = None) -> list[str]:
    """The project's files that differ between `base` and `head` (default: the working tree, with new
    files), relative to the project, with forward slashes."""
    root = config.root.resolve()
    top = Path(_git(root, "rev-parse", "--show-toplevel").strip())
    names = _git(top, "diff", "--name-only", base, *([head] if head else []), "--", str(root)).splitlines()
    if not head:
        names += _git(top, "ls-files", "--others", "--exclude-standard", "--", str(root)).splitlines()
    out = set()
    for name in names:
        rel = (top / name).relative_to(root)
        if not any(part in IGNORED_DIRS for part in rel.parts[:-1]):
            out.add(rel.as_posix())
    return sorted(out)


def text_at_revision(config: Config, rev: str | None, path: str) -> str:
    """A project file's text at a Git revision (None: the working tree); "" if it isn't there."""
    if rev is None:
        f = config.root / path
        return f.read_text(encoding="utf-8") if f.is_file() else ""
    root = config.root.resolve()
    top = Path(_git(root, "rev-parse", "--show-toplevel").strip())
    try:
        return _git(top, "show", f"{rev}:{(root / path).relative_to(top).as_posix()}")
    except RuntimeError:
        return ""


def address_before(config: Config) -> str:
    """The web address of the identifiers in Git's last version, when it is another one now; else ""."""
    try:
        text = text_at_revision(config, "HEAD", "ontology.yaml")
    except (RuntimeError, OSError):  # no Git here
        return ""
    m = re.search(r"(?m)^base_iri:\s*[\"']?([^\s\"'#]+[/#])", text)
    return m[1] if m and m[1] != config.base_iri else ""


def modules_before(config: Config) -> list[dict]:
    """The modules of Git's last version that are gone or in another folder now: renamed, joined or removed. [{id, title, path}]"""
    try:
        before = config_at_revision(config, "HEAD")
    except (RuntimeError, OSError, ValueError):  # no Git here, or settings that can't be read
        return []
    now = {(m.id, m.path) for m in config.modules}
    return [{"id": m.id, "title": m.title, "path": m.path.strip("/")} for m in before.modules if (m.id, m.path) not in now]


def config_at_revision(config: Config, rev: str) -> Config:
    """The project's settings as they were at a Git revision; `config` when it had none yet (a new project)."""
    from .config import CONFIG_FILE, load_config

    text = text_at_revision(config, rev, CONFIG_FILE)
    return load_config(config.root, text) if text else config


def same_proposal(config: Config, base: str, one: str, other: str) -> bool:
    """Whether two commits of a branch propose the same: the same files changed since the branch left `base`, from
    and to the same content. So merging `base` into the branch leaves a proposal as it was, unless `base` changed
    one of its files too. False when a commit isn't in this clone (it was replaced by a forced push)."""
    def proposed(rev: str) -> str:
        start = _git(config.root, "merge-base", base, rev).strip()
        return _git(config.root, "diff", "--raw", "-z", "--no-renames", "--no-abbrev", start, rev)

    if one == other:
        return True
    try:
        return proposed(one) == proposed(other)
    except RuntimeError:
        return False


def _git(cwd: Path, *args: str) -> str:
    result = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError(f"git {' '.join(args)} failed: {result.stderr.strip()}")
    return result.stdout


# What rdflib's Turtle parser says, in words: (its message, ours). The first that fits counts.
_TURTLE_WORDS = [
    (r"Prefix \"(.*?):?\" not bound", r"the prefix '\1:' isn't declared. Add its @prefix line at the top, or correct the prefix"),
    (r"newline found in string literal", "a text has no closing quote on its line"),
    (r"EOF found (after object|when expected verb.*)|expected '\.' .*at end of statement",
     "a '.' or ';' is missing: a line ends with ';' when more about the same thing follows, and with '.' when it is the last"),
    (r"'\]' expected", "a ']' is missing"),
    (r"unterminated URI reference", "a web address between < and > isn't closed"),
    (r"expected directive or statement", "this isn't Turtle: a statement starts with an identifier, such as ex:pallet"),
]


def _short_error(exc: Exception, source: str) -> str:
    if conflict := re.search(r"^(<{7}|>{7}) ", source, re.MULTILINE):
        n = source[:conflict.start()].count("\n") + 1
        return f"at line {n}: Git left two versions here ({conflict[1]}). Keep one of them, and remove the lines with <<<<<<<, ======= and >>>>>>>."
    why, line = getattr(exc, "_why", None), getattr(exc, "lines", None)
    if isinstance(why, str) and isinstance(line, int):  # rdflib's BadSyntax: its text has the line, then the reason
        said = next((re.sub(f"^.*?(?:{p}).*$", w, why, flags=re.DOTALL) for p, w in _TURTLE_WORDS if re.search(p, why)), why)
        return f"at line {line + 1}, or just before it: {said}."
    text = str(exc).strip().splitlines()
    return text[0] if text else exc.__class__.__name__
