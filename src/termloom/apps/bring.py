"""`termloom init --from FILE`: a new project from a SKOS vocabulary that was made elsewhere (changes/from_skos.py reads it).

The project is made beside its place first. termloom then writes the vocabulary out again and compares that with the file, statement by
statement. Only when every difference is explained does the project go to its folder, with a report: import-report.md."""

from __future__ import annotations

import json
import re
import shutil
import tempfile
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from rdflib import Graph, URIRef
from rdflib.namespace import RDF, RDFS, SKOS
from rdflib.term import Node

from ..changes.bundle import _closure
from ..changes.from_skos import NotBrought, Plan, spoken
from ..files.config import CONFIG_FILE, MAX_LETTERS, Config, Credit, load_config
from ..files.fmt import prefixes_for
from ..files.project import load_project
from ..files.turtle import serialize
from ..model.facts import about_module
from ..model.groups import group_home
from .scaffold import yaml_text

REPORT = "import-report.md"
SHOWN = 200  # of one kind in the report
MOST = 1000  # files in a folder


@dataclass
class Brought:
    plan: Plan
    files: list[str]  # of the whole project, sorted
    statements: int = 0  # in the file
    wrong: list[tuple[str, int, str]] = field(default_factory=list)  # the errors that `check` finds: (rule, how many, the first)
    report: str = ""


def bring(plan: Plan, target: Path, source: Graph, name: str, make: Callable[[Path], object], dry_run: bool = False, force: bool = False) -> Brought:
    """`make` writes the files of an empty project into a folder. `source`: the file as it was read, `name`: what it is called."""
    from ..publishing.site_files import published_graph
    from ..publishing.site_views import SiteViews
    from ..services.validate import ERROR, validate

    with tempfile.TemporaryDirectory(prefix="termloom-") as made:
        root = Path(made).resolve() / "project"
        root.mkdir()
        make(root)
        _settings(root / CONFIG_FILE, plan)
        config = load_config(root)
        _vocabulary(config, plan)
        project = load_project(config)
        if project.errors:
            raise NotBrought(f"termloom couldn't read its own copy of this file, so nothing was made: {project.errors[0].message}")
        _compare(plan, source, published_graph(SiteViews(project)))
        issues = [i for i in validate(project) if i.severity == ERROR]
        found = Counter(i.rule for i in issues)
        out = Brought(plan, [], len(source), [(rule, n, next(i.message for i in issues if i.rule == rule)) for rule, n in found.most_common()])
        out.report = _report(out, name)
        (root / REPORT).write_text(out.report, encoding="utf-8")
        shutil.rmtree(root / ".termloom", ignore_errors=True)
        out.files = sorted(p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file())
        if not dry_run:
            if (target / "vocab").is_dir() and any((target / "vocab").rglob("*.ttl")):
                raise NotBrought(f"{target / 'vocab'} has terms already. Choose an empty or new folder.")
            there = [f for f in out.files if (target / f).exists()]
            for f in out.files:
                if f in there and not force:
                    continue  # as `init` does: a file of yours stays
                (target / f).parent.mkdir(parents=True, exist_ok=True)
                shutil.copy(root / f, target / f)
    return out


# -- the project's files ------------------------------------------------------------------------------------

def _credits(name: str, who: list[Credit]) -> str:
    return f"{name}:\n" + "".join(f"  - name: {yaml_text(x.title)}\n" + (f"    url: {yaml_text(x.url)}\n" if x.url else "") for x in who) if who else ""


def _settings(path: Path, plan: Plan) -> None:
    """What the file says of the whole goes into ontology.yaml, in the places of the template."""
    text = path.read_text(encoding="utf-8")

    def put(pattern: str, new: str) -> None:
        nonlocal text
        text, n = re.subn(pattern, lambda _: new, text, count=1, flags=re.MULTILINE)
        if n != 1:
            raise AssertionError(f"the template of ontology.yaml has no {pattern}")

    made = _credits("creators", plan.creators) + _credits("contributors", plan.contributors)
    if plan.publisher:
        made += f"publisher:\n  name: {yaml_text(plan.publisher.title)}\n" + (f"  url: {yaml_text(plan.publisher.url)}\n" if plan.publisher.url else "")
    put(r"^created: .*\n", f"created: {plan.created}\n" if plan.created else "# created: 2019-03-01\n")
    put(r"^(?=# creators:\n)", "# Others used it before it came into termloom, so every identifier stays from the start.\npublished_before: true\n")
    if made:
        put(r"^# creators:\n(#   .*\n)+", made)
    if plan.license:
        put(r"^# license:\n(#   .*\n)+", f"license:\n  title: {yaml_text(plan.license.title)}\n" + (f"  url: {yaml_text(plan.license.url)}\n" if plan.license.url else ""))
    put(r"^languages: .*", f"languages: [{', '.join(json.dumps(x) for x in plan.languages)}]")
    own = {str(m.iri): m for m in plan.modules}
    modules = "".join(
        f"  - id: {yaml_text(m.id)}\n" + (f"    iri: {yaml_text(iri)}   # the address it had before\n" if iri != plan.base_iri + m.id else "")
        + f"    title: {json.dumps(m.title, ensure_ascii=False)}\n    path: vocab/{m.id}\n    aim: vocabulary\n{_layout(plan, m.id)}    steward: \"\"\n"
        + (f"    description: {json.dumps(m.description, ensure_ascii=False)}\n" if m.description else "") for iri, m in own.items())
    put(r"^modules: \[\]", f"modules:\n{modules}".rstrip("\n"))
    path.write_text(text, encoding="utf-8")


def _layout(plan: Plan, module: str) -> str:
    """A folder for the first letters when there are more files than GitHub shows in one (validate.py)."""
    ids = [str(s)[len(plan.base_iri):].lower() for s, m in plan.home.items() if m == module]
    if len(ids) < MOST:
        return ""
    fits = (n for n in range(1, MAX_LETTERS + 1) if Counter(x[:n] for x in ids).most_common(1)[0][1] < MOST)
    return f"    layout: by-letter\n    letters: {next(fits, MAX_LETTERS)}\n"


def _vocabulary(config: Config, plan: Plan) -> None:
    from ..changes.authoring import SCHEME_FILE

    g = plan.graph
    _leave_to_settings(config, plan)
    prefixes = prefixes_for(config, g)
    files: dict[str, Graph] = {}
    for s, module in plan.home.items():
        m = config.module(module)
        if (s, RDF.type, SKOS.ConceptScheme) in g or (s, RDF.type, RDFS.Datatype) in g:
            path = f"{m.path}/{SCHEME_FILE}"
        elif (s, RDF.type, SKOS.Concept) in g:
            path = m.term_file(str(s)[len(config.base_iri):])
        else:
            path = str(group_home(m.path, str(s)[len(config.base_iri):]))
        files.setdefault(path, Graph()).__iadd__(_closure(g, s))
    for path, content in files.items():
        file = config.root / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(serialize(content, prefixes, config.languages), encoding="utf-8")


def _leave_to_settings(config: Config, plan: Plan) -> None:
    """Take out what ontology.yaml says of a module in the same words: a second copy would stay behind when the setting changes."""
    g, whole = plan.graph, len(plan.modules) == 1
    for m in plan.modules:
        said = Graph()
        about_module(said, m.iri, config, whole)
        for p in set(said.predicates(m.iri)):
            if (mine := set(g.objects(m.iri, p))) and mine == set(said.objects(m.iri, p)):
                g.remove((m.iri, p, None))


# -- comparing and the report ---------------------------------------------------------------------------------

def _compare(plan: Plan, source: Graph, published: Graph) -> None:
    """Every statement that was in the file and isn't published must be explained, and no other may be new."""
    from ..changes.from_skos import plain

    was, now = spoken(plain(source)), spoken(published)
    gone = {t for k, t in was.items() if k not in now}
    lost = {t for t in gone if t not in plan.gone}
    if lost:
        raise NotBrought(f"termloom would lose {len(lost)} statements of this file without a reason, so nothing was made. That is a mistake in termloom. "
                         f"One of them: {' '.join(x.n3() for x in min(lost, key=str))}")
    subjects: set[Node] = set(plan.home)
    made_up = {t for k, t in now.items() if k not in was and isinstance(t[0], URIRef) and t[0] in subjects and t not in plan.new
               and t[1] in (SKOS.prefLabel, SKOS.altLabel, SKOS.hiddenLabel, SKOS.definition, SKOS.related, SKOS.exactMatch)}
    if made_up:
        raise NotBrought(f"termloom would add {len(made_up)} statements that this file doesn't have, so nothing was made. That is a mistake in termloom. "
                         f"One of them: {' '.join(x.n3() for x in min(made_up, key=str))}")


def _report(b: Brought, name: str) -> str:
    p = b.plan
    lines = [f"# How {p.title} came to termloom", "",
             f"`termloom init --from {name}` read {b.statements:,} statements and wrote this project. Every address is the same as before. "
             "termloom then wrote the vocabulary out again and compared it with your file: every statement that isn't there in the same words is in this list. What termloom publishes of every vocabulary, such as its prefix, comes on top. "
             "You can delete this file when you have read it.", "",
             "## Kept", "", *[f"- {x}" for x in kept(p)], ""]
    for title, found, intro in (
            ("Changed", p.changed, "termloom writes this in another way than your file, or added it because every project needs it."),
            ("Left out", p.left_out, "This has no place in a termloom project. Your own file still has it."),
            ("For you to decide", p.decide, "termloom didn't change these, because the meaning depends on it.")):
        if not found:
            continue
        lines += [f"## {title}", "", intro, ""]
        for what, each in found.items():
            lines += [f"### {sentence(what, len(each))}", ""]
            lines += [f"- {x}" for x in each[:SHOWN]] + ([f"- and {len(each) - SHOWN:,} more"] if len(each) > SHOWN else [])
            lines += [""] if each else []
    if b.wrong:
        lines += ["## What the checks find", "", "These were in your file. `termloom check` lists them all.", ""]
        lines += [f"- {text}" + (f" And {n - 1:,} more like this." if n > 1 else "") for _, n, text in b.wrong] + [""]
    return "\n".join(lines).rstrip() + "\n"


def kept(p: Plan) -> list[str]:
    def many(n: int, one: str, more: str) -> str:
        return f"{n:,} {one if n == 1 else more}"

    return [x for x in (
        many(p.terms, "term", "terms") + f", in {many(len(p.modules), 'module', 'modules')}",
        many(p.groups, "group of terms", "groups of terms") if p.groups else "",
        many(p.links, "link to another vocabulary", "links to other vocabularies") if p.links else "",
        f"all addresses, which start with {p.base_iri}") if x]


def sentence(what: str, n: int) -> str:
    """With how many, unless it is about the whole."""
    return what[:1].upper() + what[1:] + (f": {n:,}" if n else "")

