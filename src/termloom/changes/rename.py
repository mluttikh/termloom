"""Change the identifier of a term, class, property or individual (`termloom rename`).

The module and SHACL files change as the editor's "Change identifier…" changes them (editor/bulk.js
renamePlan, run in the engine): the entity moves to its new IRI and file, what referred to it refers to the
new IRI, and the old IRI stays as a tombstone, deprecated and replaced by the new one, with a history note
that says it was renamed. The command also updates what the editor doesn't see: the project's other
Turtle files (such as example data), saved views, the queries of competency questions and patterns, and the
articles' `about` and [[wikilinks]].
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import date

from rdflib import Graph, URIRef

from ..files.config import Config


@dataclass
class Renamed:
    old: str = ""
    new: str = ""
    name: str = ""
    path: str = ""  # its new file
    home: str = ""  # its old file, which keeps the tombstone
    changes: dict[str, str] = field(default_factory=dict)  # path -> new text
    created: set[str] = field(default_factory=set)
    moved: list[dict] = field(default_factory=list)  # [{iri, name}]: what now refers to the new IRI
    kept: list[dict] = field(default_factory=list)  # [{s, p, path}]: still refers to the old one
    problems: list[str] = field(default_factory=list)


def _swap(graph: Graph, old: URIRef, new: URIRef) -> Graph | None:
    """The graph with `old` replaced by `new` everywhere, or None when it doesn't use `old`."""
    if not any(old in t for t in graph):
        return None
    out = Graph()
    for s, p, o in graph:
        out.add((new if s == old else s, new if p == old else p, new if o == old else o))
    return out


def _in_text(text: str, old: str, new: str, prefixes: dict[str, str]) -> str:
    """`text` (a query in YAML) with the IRI `old` written as new, in full or as prefix:name."""
    text = re.sub(r"(?<![\w/#.:-])" + re.escape(old) + r"(?![\w-]|\.[\w-])", new, text)
    for prefix, ns in prefixes.items():
        if prefix and old.startswith(ns) and new.startswith(ns):
            text = re.sub(r"(?<![\w:/#.-])" + re.escape(f"{prefix}:{old[len(ns):]}") + r"(?![\w-]|\.[\w-])",
                          f"{prefix}:{new[len(ns):]}", text)
    return text


def _term_names(cfg: Config, but: URIRef) -> frozenset[str]:
    """The names and synonyms of the terms, in lower case, but not those of `but`."""
    from rdflib.namespace import RDF, SKOS

    from ..files.project import load_project

    data = load_project(cfg).data
    return frozenset(str(name).strip().lower() for term in data.subjects(RDF.type, SKOS.Concept) if term != but
                     for p in (SKOS.prefLabel, SKOS.altLabel) for name in data.objects(term, p))


def rename(cfg: Config, old: str, new: str, today: str | None = None) -> Renamed:
    """What renaming `old` (an IRI, prefix:name or identifier) to `new` (an identifier, or prefix:name or IRI
    in the same namespace) changes. Nothing is written."""
    from ..files.external import files as external_files
    from ..files.fmt import prefixes_for
    from ..files.project import iter_ttl_files
    from ..files.turtle import parse_turtle, serialize
    from ..files.views import read_views
    from ..model import engine
    from ..model.guidefile import GuideFileError, check, dumps, read_guide_files
    from ..model.project_data import module_files, project_settings, snapshot

    plan = engine.module("rename").call("renameFiles", {
        "settings": project_settings(cfg), "files": snapshot(cfg)["files"], "from": old, "to": new,
        "today": today or date.today().isoformat()})
    out = Renamed(old=plan.get("from", ""), new=plan.get("to", ""), name=plan.get("name", ""), path=plan.get("path", ""),
                  home=plan.get("home", ""),
                  moved=plan.get("moved", []), kept=plan.get("kept", []), problems=plan.get("problems", []))
    if out.problems:
        return out
    for c in plan["changes"]:
        out.changes[c["path"]] = c["text"]
        if not (cfg.root / c["path"]).exists():
            out.created.add(c["path"])

    seen = {p.resolve() for p in module_files(cfg)} | set(external_files(cfg))
    a, b = URIRef(out.old), URIRef(out.new)
    for p in iter_ttl_files(cfg.root):
        if p.resolve() in seen:
            continue
        try:
            graph = parse_turtle(p.read_text(encoding="utf-8"), str(p))
        except Exception:  # noqa: BLE001 (termloom check reports files it can't read)
            continue
        swapped = _swap(graph, a, b)
        if swapped is not None:  # with the file's own prefixes, as termloom check --fix writes it
            out.changes[p.relative_to(cfg.root).as_posix()] = serialize(swapped, prefixes_for(cfg, graph), cfg.languages)

    quoted_old, quoted_new = json.dumps(out.old, ensure_ascii=False), json.dumps(out.new, ensure_ascii=False)
    for path, text in read_views(cfg).items():
        if quoted_old in text:
            out.changes[path] = text.replace(quoted_old, quoted_new)

    for path, text in read_guide_files(cfg).items():
        if quoted_old in text:
            try:  # in the order of the identifiers, as termloom writes it
                out.changes[path] = dumps(check(text.replace(quoted_old, quoted_new)))
            except GuideFileError:  # termloom check reports it
                out.changes[path] = text.replace(quoted_old, quoted_new)

    prefixes = cfg.all_prefixes()
    for folder in ("questions", "patterns"):
        d = cfg.root / folder
        for p in sorted(d.glob("*.y*ml")) if d.is_dir() else []:
            text = p.read_text(encoding="utf-8")
            changed = _in_text(text, out.old, out.new, prefixes)
            if changed != text:
                out.changes[p.relative_to(cfg.root).as_posix()] = changed

    from ..model.articles import find, rename_forms, rename_in

    articles = find(cfg).texts
    forms = rename_forms(cfg, out.old, out.new, _term_names(cfg, a) if articles else frozenset())  # about and [[wikilinks]]
    for path, text in articles.items():
        changed = rename_in(text, forms)
        if changed != text:
            out.changes[path] = changed
    return out


def write(cfg: Config, result: Renamed) -> None:
    for path, text in result.changes.items():
        target = cfg.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")
