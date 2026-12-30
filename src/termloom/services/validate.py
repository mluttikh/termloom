"""Validation: parse errors, SHACL shapes and the engine's checks of terms, classes and individuals, in plain
language."""

from __future__ import annotations

import json
import os
import re
from dataclasses import asdict, dataclass
from pathlib import Path

from rdflib import Graph, Literal, URIRef
from rdflib.namespace import OWL, RDF, SKOS

from .. import PACKAGE
from ..files.config import CONFIG_FILE
from ..files.namespaces import ADMS, SH, STATUSES
from ..files.project import LoadedProject

ERROR, WARNING, INFO = "error", "warning", "info"
_SEVERITY = {SH.Violation: ERROR, SH.Warning: WARNING, SH.Info: INFO}


# Every rule `check` can report: rule id -> (severity, what it means, how to fix it). The catalogue is
# editor/rules.json, which the editor reads too; the documentation's rule reference is generated from it,
# and a test checks it is complete. Most rules are checked by the engine (editor/checks.js, see engine.py);
# those marked "python" here, because they need pyshacl, SPARQL or the files on disk.
RULES_FILE = PACKAGE / "editor" / "rules.json"
RULES: dict[str, tuple[str, str, str]] = {k: (v["severity"], v["what"], v["fix"])
                                          for k, v in json.loads(RULES_FILE.read_text(encoding="utf-8")).items()}


def rule_page(rule: str) -> str:
    """Where the documentation says what a rule means and how to repair it; a project's own shapes are its own."""
    return f"https://mluttikh.github.io/termloom/reference/validation-rules/#{rule}"


@dataclass
class Issue:
    severity: str
    rule: str
    message: str
    focus: str = ""
    file: str = ""

    def to_dict(self) -> dict:
        return asdict(self)


def validate(project: LoadedProject) -> list[Issue]:
    issues: list[Issue] = []
    root = project.config.root

    def rel(path: Path | None) -> str:
        if path is None:
            return ""
        try:
            return str(path.resolve().relative_to(root.resolve()))
        except ValueError:
            return str(path)

    def add(severity: str, rule: str, node, text: str) -> None:
        focus = str(node) if node is not None else ""
        where = project.file_of(node) if isinstance(node, URIRef) else None
        subject = project.describe(node) if node is not None else ""
        message = f"{subject}: {text}" if subject else text
        issues.append(Issue(severity, rule, message, focus, rel(where)))

    for err in project.errors:
        issues.append(Issue(ERROR, "syntax", f"The file could not be read: {err.message}", "", rel(err.path)))

    for text in project.config.unknown:
        issues.append(Issue(ERROR, "unknown-setting", text, "", CONFIG_FILE))

    from ..model.engine import analyze
    from ..model.pipeline import question_checks, run_questions

    questions = run_questions(project)
    # The engine checks the shapes' counts for the editor (rule "shape"); here pyshacl checks all of the shapes.
    issues += [Issue(**i) for i in analyze(project, questions)["issues"] if i["rule"] != "shape"]
    _shacl(project, add)
    question_checks(project, add, questions)
    _layout_checks(project, issues, rel)
    from ..model.campaigns import load_campaigns

    for problem in load_campaigns(project)[1]:
        issues.append(Issue(ERROR, "review-campaign", f"Review campaign {problem.file}: {problem.message}", "", problem.file))
    _view_checks(project, issues)
    _guide_checks(project, issues)
    _foundation_checks(project, issues)
    _pattern_checks(project, issues)
    _data_checks(project, issues)
    _article_checks(project, issues)
    _source_checks(project, issues)
    # A term with a module's identifier: the warnings that follow from it (two definitions, say) would only hide the cause.
    mixed = {i.focus for i in issues if i.rule == "module-identifier"}
    issues = [i for i in issues if i.focus not in mixed or i.severity == ERROR or i.rule not in ("shape", "circular-definition")]

    order = {ERROR: 0, WARNING: 1, INFO: 2}
    issues.sort(key=lambda i: (order[i.severity], i.file, i.message))
    return issues


# -- articles -----------------------------------------------------------------------
def _article_checks(project: LoadedProject, issues: list) -> None:
    """The articles' problems (articles.py, editor/articles.js): what they are about, their links and pictures."""
    from ..model.articles import check

    issues += [Issue(**i) for i in check(project)["issues"]]


# -- sources ------------------------------------------------------------------------
def _source_checks(project: LoadedProject, issues: list) -> None:
    """The problems of the source files (sources/*.md, editor/sourcechecks.js); in a GitHub workflow also what a public
    repository tells that the website doesn't."""
    from ..files.source_files import read_sources
    from ..model import engine

    if files := read_sources(project.config.root):
        found = engine.module("sourcechecks").call("sourceProblems", {"files": files, "publicRepository": _public_repository()})
        issues += [Issue(**i) for i in found]


def _public_repository() -> bool | None:
    """Whether everybody can read the repository, as GitHub tells its workflows; None when it isn't known, as on your own
    computer (there `termloom doctor` asks GitHub)."""
    try:
        event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
        return not event["repository"]["private"]
    except (KeyError, OSError, ValueError, TypeError):
        return None


# -- data that uses the vocabulary ---------------------------------------------------
def _data_checks(project: LoadedProject, issues: list) -> None:
    """The pinned manifests of the data sources (data.py): a retired entity data still uses is a warning, so the
    reviewers of a deprecation see who follows it; one removed outright an error, because the data team then
    learns nothing about what to use instead. A manifest that can't be read is an error too."""
    from rdflib import Literal
    from rdflib.namespace import DCTERMS, OWL

    from ..files.project import status_of
    from ..model.data import by_entity, file_of, label, pinned, places

    cfg = project.config
    own = (cfg.base_iri, cfg.ontology_ns, cfg.individuals_ns)
    g = project.data
    known: set[str] = set()  # the tables and columns of the pinned data sources, for unknown-data-name
    readable = False
    for source, manifest, problem in pinned(cfg):
        where = cfg.rel(file_of(cfg, source))
        if problem:
            issues.append(Issue(ERROR, "data-manifest", f"The manifest of data source '{source.name}' can't be read: "
                                f"{problem}. Pull it again with 'termloom data pull {source.name}'.", "", where))
            continue
        if manifest is None:
            issues.append(Issue(WARNING, "data-not-pulled", f"Data source '{source.name}' isn't pulled yet, so the "
                                "checks don't know what it uses. Run 'termloom data pull "
                                f"{source.name}' and commit {where}.", "", where))
            continue
        readable = True
        for table in manifest.get("tables") or []:
            tname = str(table.get("name", "")).lower()
            known.update({tname, tname.rsplit(".", 1)[-1]})
            for column in table.get("columns") or []:
                cname = str(column.get("name", "")).lower()
                known.update({cname, f"{tname}.{cname}", f"{tname.rsplit('.', 1)[-1]}.{cname}"})
        name = label(manifest)
        _answer_checks(project, issues, source.name, manifest)
        for iri, found in sorted(by_entity(manifest).items()):
            node = URIRef(iri)
            if not iri.startswith(own):
                continue
            if project.file_of(node) is None:
                issues.append(Issue(ERROR, "data-missing", f"{project.curie(node)} isn't in the vocabulary, but {name} "
                                    f"uses it: {places(found)}. Put it back and deprecate it instead, so the data "
                                    "team learns what to use in its place.", iri, where))
                continue
            status = status_of(g, node)
            if status not in ("deprecated", "withdrawn") and (node, OWL.deprecated, Literal(True)) not in g:
                continue
            home = project.file_of(node)
            instead = [project.describe(o) for o in g.objects(node, DCTERMS.isReplacedBy) if isinstance(o, URIRef)]
            then = (f"They'll be told to use {' or '.join(sorted(instead))} when they next pull the digest."
                    if instead else "Say what replaces it, so they know what to use instead.")
            issues.append(Issue(WARNING, "data-retired", f"{project.describe(node)} is {status or 'deprecated'}, but "
                                f"{name} still uses it: {places(found)}. {then}", iri,
                                str(cfg.rel(home)) if home else ""))
    if readable:
        _data_name_checks(project, issues, known)


def _answer_checks(project: LoadedProject, issues: list, source: str, manifest: dict) -> None:
    """The answers to what a source asks for (answers.py): readable, and to terms that are there. An answer whose term
    is gone counts as none, so the request is open again; without this nobody would hear of it."""
    from ..model.answers import AnswersError, answers_file, asked, read, request_id, standing
    from ..model.data import wanted

    where = project.config.rel(answers_file(project.config, source))
    try:
        given = read(project.config, source)
    except AnswersError as exc:
        issues.append(Issue(ERROR, "data-answers", f"The answers to '{source}' can't be read: {exc}.", "", where))
        return
    now = {request_id(w): asked(w) for w in wanted(manifest)}
    for key, a in given.items():
        if "term" in a and now.get(key) == a["asked"] and not standing(project, a["term"]):
            node = URIRef(a["term"])
            gone = "isn't in the vocabulary" if project.file_of(node) is None else "is retired without one replacement"
            issues.append(Issue(WARNING, "data-answers", f"The answer to {source}/{key} is {project.curie(node)}, which "
                                f"{gone}. The request is open again: answer it in the Review room, or with 'termloom data "
                                f"answer {source}/{key} TERM'.", a["term"], where))


DATA_NAME = re.compile(r"(?<![\w.@/-])[a-z][a-z0-9]*(?:_[a-z0-9]+)+(?:\.[a-z][a-z0-9_]*)*(?![\w@/-])"
                       r"|(?<![\w.@/-])[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*_[a-z0-9_]*(?:\.[a-z][a-z0-9_]*)?(?![\w@/-])")


def _data_name_checks(project: LoadedProject, issues: list, known: set[str]) -> None:
    """Names of tables and columns (snake_case, or table.column) in usage rules, scope notes and guidance that
    the pinned data sources don't have: rules about data go stale when the data changes."""
    from rdflib import Literal

    from ..files.namespaces import CMNS_AV

    g = project.data
    for pred, word in ((CMNS_AV.usageNote, "usage rule"), (SKOS.scopeNote, "scope note")):
        for s, o in sorted(g.subject_objects(pred), key=lambda x: (str(x[0]), str(x[1]))):
            if not isinstance(s, URIRef) or not isinstance(o, Literal):
                continue
            unknown = sorted({m for m in DATA_NAME.findall(str(o)) if m.lower() not in known})
            if not unknown:
                continue
            what = "guidance" if (s, RDF.type, SKOS.ConceptScheme) in g else f"a {word}"
            where = project.file_of(s)
            issues.append(Issue(WARNING, "unknown-data-name", f"{project.describe(s)}: {what} names "
                                f"{', '.join(unknown)}, which the pinned data sources don't have. Check the name, or "
                                "say it in words, so the text doesn't go stale when the data changes.", str(s),
                                str(project.config.rel(where)) if where else ""))


# -- pattern forms -----------------------------------------------------------------
def _pattern_checks(project: LoadedProject, issues: list) -> None:
    """A pattern file the editor and new-from-pattern can't use is an error."""
    from ..model.patterns import check_patterns, pattern_paths

    if not pattern_paths(project.config):
        return
    for path, problems in check_patterns(project.config).items():
        for problem in problems:
            issues.append(Issue(ERROR, "pattern", f"The pattern can't be used: {problem}", "", path))


# -- saved views ------------------------------------------------------------------
def _view_checks(project: LoadedProject, issues: list) -> None:
    """A view file that can't be read is an error; a picture or map of what is no longer in the project
    (renamed, deleted) a warning: the view would show nothing."""
    from ..files.views import ViewError, check, read_views, view_target_problems

    cfg = project.config
    modules = {m.id for m in cfg.modules}
    for path, text in read_views(cfg).items():
        try:
            view = check(text)
        except ViewError as e:
            issues.append(Issue(ERROR, "view", f"The saved view can't be read: {e}.", "", path))
            continue
        for problem in view_target_problems(view, lambda iri: project.file_of(URIRef(iri)) is not None, modules):
            issues.append(Issue(WARNING, "view-target", f'The saved view "{view["title"]}": {problem}. Save it again, '
                                "or delete it.", "", path))


# -- the answers to the guide -----------------------------------------------------
def _guide_checks(project: LoadedProject, issues: list) -> None:
    from ..model.guidefile import GuideFileError, check, read_guide_files

    for path, text in read_guide_files(project.config).items():
        try:
            check(text)
        except GuideFileError as e:
            issues.append(Issue(ERROR, "guide-answers", f"The answers to the guide can't be read: {e}.", "", path))


def _foundation_checks(project: LoadedProject, issues: list) -> None:
    from ..files.config import CONFIG_FILE
    from ..files.foundation import PARTS, missing

    if parts := missing(project.config):
        name = project.config.foundation
        issues.append(Issue(WARNING, "foundation", f"{CONFIG_FILE} says 'foundation: {name}', but the project has no copy of "
                            f"{' and '.join(PARTS[p].title for p in parts)}. Run 'termloom external foundation {name}'.", "", CONFIG_FILE))


# -- the files' layout ------------------------------------------------------------
def _layout_checks(project: LoadedProject, issues: list, rel) -> None:
    from ..files.config import LAYOUTS
    from ..files.layout import GITHUB_FOLDER_LIMIT, crowded_folders, letters_for, planned_moves, term_files

    cfg = project.config
    for folder, n in crowded_folders(cfg):
        module = next((m for m in cfg.modules if (cfg.root / m.path) in (folder, *folder.parents)), None)
        # Classes, properties and individuals (_ontology/, _individuals/) have no layout of their own.
        terms = not any(p.startswith("_") for p in folder.relative_to(cfg.root).parts)
        flat = module and module.layout == "flat"
        # By letter already: only when more letters help.
        helps = terms and module and (flat or letters_for(module, term_files(cfg, module, project.files).values()) > module.letters)
        hint = (f"Run 'termloom set {module.id} --layout by-letter' to put the terms in sub-folders by "
                f"{'first letter' if flat else 'more letters'}."
                if module and helps else "Split the module into smaller modules.")
        issues.append(Issue(ERROR if n > GITHUB_FOLDER_LIMIT else WARNING, "crowded-folder",
                            f"This folder holds {n} files; GitHub shows at most {GITHUB_FOLDER_LIMIT} files per folder, "
                            f"and the website's editor can't list more. {hint}", "", rel(folder)))
    for module in cfg.modules:
        moves = planned_moves(cfg, module, project.files)
        if not moves:
            continue
        other = next((x for x in LAYOUTS if x != module.layout), "")
        fix = (f"Run 'termloom set {module.id} --layout {module.layout}' to move the files, or "
               f"'termloom set {module.id} --layout {other}' if the module should use that layout instead.")
        if len(moves) == 1:
            issues.append(Issue(WARNING, "file-location", f"This term belongs in {rel(moves[0].target)} (the module's "
                                f"layout is '{module.layout}'). {fix}", "", rel(moves[0].source)))
        else:
            examples = ", ".join(rel(m.source) for m in moves[:3])
            issues.append(Issue(WARNING, "file-location", f"{len(moves)} files of module '{module.id}' are not where "
                                f"its layout '{module.layout}' puts them (for example {examples}). {fix}",
                                "", rel(cfg.root / module.path)))


# -- SHACL ------------------------------------------------------------------
def _shacl_results(project: LoadedProject, data: Graph, ont: Graph | None = None):
    """(focus, severity, message) for every SHACL result, each once: the check's own message, or else words for it."""
    from pyshacl import validate as shacl_validate

    from ..files.turtle import keep_literals
    from .shape_words import ShapeWords

    shapes, words = project.shapes, ShapeWords(project, data)
    _, report, _ = shacl_validate(data, shacl_graph=shapes, ont_graph=ont, inference="none", allow_warnings=True,
                                  advanced=True)
    keep_literals()  # pyshacl switches rdflib back to rewriting literals
    seen = set()
    for result in report.subjects(RDF.type, SH.ValidationResult):
        focus = report.value(result, SH.focusNode)
        severity = _SEVERITY.get(report.value(result, SH.resultSeverity), ERROR)
        source = report.value(result, SH.sourceShape)
        if (severity == ERROR and report.value(result, SH.resultPath) == SKOS.definition and (source, SH.severity, None) not in shapes
                and report.value(result, SH.sourceConstraintComponent) == SH.MinCountConstraintComponent
                and (focus, ADMS.status, STATUSES["draft"]) in data):
            severity = WARNING  # a draft may still wait for its definition; an approved term may not (checks.js: the same)
        own = (source, SH.message, None) in shapes or (source, SH.sparql, None) in shapes or (source, SH.js, None) in shapes
        lang = project.config.default_language
        msgs = sorted((m for m in report.objects(result, SH.resultMessage) if isinstance(m, Literal)),
                      key=lambda m: (m.language != lang, bool(m.language), str(m)))
        text = str(msgs[0]) if own and msgs else words.words(report, result, shapes)
        if text and (str(focus), text) not in seen:
            seen.add((str(focus), text))
            yield focus, severity, text


def _shacl(project: LoadedProject, add) -> None:
    if len(project.shapes) == 0:
        return
    from ..model.ontology import with_values

    for focus, severity, text in _shacl_results(project, with_values(project.data)):
        add(severity, "shape", focus, text)


def check_data(project: LoadedProject, paths: list[Path]) -> list[Issue]:
    """Data files (Turtle, JSON-LD, N-Triples, ...) against the SHACL rules: the classes' checks on data. The
    ontology and the vocabulary are mixed in, so sh:class knows the class hierarchy and what the individuals
    are. Only problems with things a data file describes are reported, not those of the vocabulary itself."""
    from rdflib.util import guess_format

    from ..model.ontology import all_values, with_values
    from .shape_words import ShapeWords

    issues: list[Issue] = []
    whole = with_values(project.data)
    if values := all_values(whole):  # pyshacl takes classes and individuals from the ontology, so say that they are
        whole = whole + Graph()
        for s in values:
            whole.add((s, RDF.type, OWL.NamedIndividual))
    for path in paths:
        where = str(path)
        g = Graph()
        try:
            g.parse(path, format=guess_format(str(path)) or "turtle")
        except Exception as e:  # noqa: BLE001 - any parser error is the file's problem
            issues.append(Issue(ERROR, "syntax", f"The file could not be read: {e}", "", where))
            continue
        if len(project.shapes) == 0:
            continue
        described, words = set(g.subjects()), ShapeWords(project, g)
        found = [Issue(severity, "shape", f"{words.thing(focus)}: {text}", str(focus), where)
                 for focus, severity, text in _shacl_results(project, g, whole) if focus in described]
        issues += sorted(found, key=lambda i: (i.message, i.focus))
    return issues


# -- reporting ------------------------------------------------------------------
def format_issues(issues: list[Issue], fmt: str = "text") -> str:
    errors = sum(i.severity == ERROR for i in issues)
    warnings = sum(i.severity == WARNING for i in issues)
    if fmt == "json":
        return json.dumps([i.to_dict() for i in issues], indent=2)
    if fmt == "github":
        lines = []
        for i in issues:
            kind = {"error": "error", "warning": "warning"}.get(i.severity, "notice")
            loc = f" file={i.file}" if i.file else ""
            lines.append(f"::{kind}{loc}::{i.message}%0AWhy: {rule_page(i.rule)}")  # %0A: a new line
        lines.append(_summary(errors, warnings))
        return "\n".join(lines)
    if fmt == "markdown":
        if not issues:
            return "**Validation passed.** No problems found."
        out = [f"**{_summary(errors, warnings)}**", ""]
        icons = {ERROR: "Error", WARNING: "Warning", INFO: "Note"}
        for i in issues:
            where = f" — `{i.file}`" if i.file else ""
            out.append(f"- **{icons[i.severity]}:** {i.message} ([why]({rule_page(i.rule)})){where}")
        return "\n".join(out)
    if not issues:
        return "Validation passed. No problems found."
    out = []
    for i in issues:
        where = f"  [{i.file}]" if i.file else ""
        out.append(f"{i.severity.upper():8} {i.message}{where}")
    out += ["", _summary(errors, warnings), "", "What each rule means, and how to fix it:"]
    rules = list(dict.fromkeys(i.rule for i in issues))
    width = max(map(len, rules))
    out += [f"  {rule:{width}}  {rule_page(rule)}" for rule in rules]
    return "\n".join(out)


def _summary(errors: int, warnings: int) -> str:
    if not errors and not warnings:
        return "Validation passed."
    return f"{errors} error(s), {warnings} warning(s)."
