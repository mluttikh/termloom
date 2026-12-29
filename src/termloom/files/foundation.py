"""The project's foundation: a top-level ontology that its classes build on (`foundation` in ontology.yaml).

A choice, and by default there is none. The copies come with termloom (foundations/, made by scripts/foundations.py), so
nothing is downloaded and everybody gets the same version. In a project they are ordinary external ontologies
(external.py), with an entry and a file each: from then on the project has its own version, also after an upgrade of termloom.
"""

from __future__ import annotations

import re
import textwrap
from collections.abc import Callable
from dataclasses import dataclass

import yaml

from .. import PACKAGE
from .config import CONFIG_FILE, FOUNDATIONS, Config, ConfigError, External

FOLDER = PACKAGE / "foundations"
SIGN = "# The top-level ontology that the classes build on (termloom "
COMMENT = f"{SIGN}external foundation)."


@dataclass(frozen=True)
class Part:
    """One of the ontologies: its copy is foundations/<prefix>.ttl."""

    title: str
    version: str
    namespace: str
    source: str
    license: str
    iri: str  # the ontology's own identifier


@dataclass(frozen=True)
class Foundation:
    title: str
    parts: tuple[str, ...]  # the prefixes of its ontologies
    suits: str
    costs: str


_GITHUB = "https://raw.githubusercontent.com/"
PARTS: dict[str, Part] = {
    "bfo": Part("Basic Formal Ontology", "2020", "http://purl.obolibrary.org/obo/BFO_",
                _GITHUB + "BFO-ontology/BFO-2020/release-2024-01-29/src/owl/bfo-core.ttl", "CC BY 4.0", "http://purl.obolibrary.org/obo/bfo.owl"),
    "cco": Part("Common Core Ontologies", "2.2", "https://www.commoncoreontologies.org/",
                _GITHUB + "CommonCoreOntology/CommonCoreOntologies/v2.2/src/cco-merged/CommonCoreOntologiesMerged.ttl",
                "BSD 3-Clause", "https://www.commoncoreontologies.org/CommonCoreOntologiesMerged"),
    "iof": Part("IOF Core", "202604", "https://spec.industrialontologies.org/ontology/construct/",
                _GITHUB + "iofoundry/ontology/Release_202604/core/Core.rdf", "CC BY 4.0", "https://spec.industrialontologies.org/ontology/core/Core/"),
}
CHOICES: dict[str, Foundation] = {
    "bfo": Foundation(
        "Basic Formal Ontology (BFO)", ("bfo",),
        "Fields that have a middle layer of their own, such as biomedicine, or people who know BFO well.",
        "Small, but abstract: 36 classes such as process, role and quality, and nothing as familiar as an organization."),
    "cco": Foundation(
        "BFO with the Common Core Ontologies (CCO)", ("bfo", "cco"),
        "Most projects that want a foundation: organizations, people, vehicles, acts, information and measurements are in it.",
        "About 1,400 classes, of which you need only a few. It still changes; your copy stays at one version."),
    "iof": Foundation(
        "BFO with IOF Core, of the Industrial Ontologies Foundry", ("bfo", "iof"),
        "Manufacturing, supply chain and maintenance, and work with partners who use the IOF ontologies.",
        "Smaller than Common Core, and made for industry. Its modules, such as Supply Chain, are not included."),
}
assert tuple(CHOICES) == FOUNDATIONS


def entry(config: Config, part: str) -> External | None:
    """The project's copy of a part. Somebody may have added it before, under a prefix of their own."""
    return next((e for e in config.external if e.namespace == PARTS[part].namespace), None)


def foundation_title(config: Config) -> str:
    """The name of the foundation for visitors of the website, who don't know that word: "Common Core Ontologies"."""
    return PARTS[CHOICES[config.foundation].parts[-1]].title if config.foundation else ""


def missing(config: Config) -> list[str]:
    """The parts of the project's foundation that it has no copy of, as when only the setting was written."""
    return [p for p in (CHOICES[config.foundation].parts if config.foundation else ())
            if not (e := entry(config, p)) or not (config.root / e.file).is_file()]


def missing_without(config: Config, prefix: str) -> bool:
    """Whether the foundation needs the external ontology with this prefix."""
    return any((e := entry(config, p)) and e.prefix == prefix for p in (CHOICES[config.foundation].parts if config.foundation else ()))


def starting_points(config: Config, parents: dict[str, list[str]], names: set[str]) -> dict:
    """Where to start in the project's foundation, for the editor (foundations/starting-points.yaml): {"start": [[a group's title,
    [IRI, …]], …], "plain": {IRI: a plain explanation}, "words": {IRI: [everyday words that lead to it]}}. Only classes in
    `parents` (every class of the copies, with the classes above it; `names` are their names): a project keeps the version of its copy, and that may not have them all. Empty without a foundation."""
    if not config.foundation:
        return {}
    given = yaml.safe_load((FOLDER / "starting-points.yaml").read_text(encoding="utf-8"))

    def full(curie: str) -> str:
        prefix, local = curie.split(":")
        return PARTS[prefix].namespace + local

    starts = [[title, [x for c in points if (x := full(c)) in parents]] for title, points in given["starts"][config.foundation].items()]
    questions = _questions(config.foundation, lambda c: full(c) if c.split(":")[0] in PARTS and full(c) in parents else "")
    plain, words, begin = ({x: v for c, v in given[key].items() if (x := full(c)) in parents} for key in ("plain", "words", "begin"))

    named = {name.lower().removesuffix(" role") for name in names} - set(given["also"])

    def above(iri: str) -> set[str]:
        found, todo = set(), [iri]
        while todo:
            new = [p for p in parents.get(todo.pop(), []) if p not in found]
            found.update(new)
            todo += new
        return found

    # A word that leads to a class and to one above it: only to the first, which says more. And no word that is a class's name.
    general = {(up, w) for x, ws in words.items() for up in above(x) - {x} for w in ws}
    return {"foundation": {e.prefix: f"{e.title} {e.version}".strip() for p in CHOICES[config.foundation].parts if (e := entry(config, p))},
            "start": [s for s in starts if s[1]], "plain": plain, "begin": begin, "questions": questions,
            "words": {x: left for x, ws in words.items() if (left := [w for w in ws if (x, w) not in general and w not in named])}}


def meanings(config: Config) -> dict[str, str]:
    """What the most general classes of the foundation mean in a few words, for messages: {IRI: "what is said or written"}."""
    if not config.foundation:
        return {}
    given = yaml.safe_load((FOLDER / "starting-points.yaml").read_text(encoding="utf-8"))["meaning"]
    return {PARTS[c.split(":")[0]].namespace + c.split(":")[1]: text for c, text in given.items()}


def _questions(name: str, known: Callable[[str], str]) -> dict:
    """The questions of "Where does it belong?" (foundations/questions.yaml) for this foundation: {"first": id, "questions": {id: {"ask",
    "help", "answers": [{"say", "example", "then": id or "is": IRI or "leave": why without a class}], "unsure": IRI or ""}}, "follows": {IRI: what follows}}.
    `known`: the IRI of a class, or "" when the project doesn't have it."""
    given = yaml.safe_load((FOLDER / "questions.yaml").read_text(encoding="utf-8"))

    def leads(classes) -> str:
        return next((x for c in ([classes] if isinstance(classes, str) else classes or []) if (x := known(c))), "")

    out: dict[str, dict] = {}

    def add(key: str) -> dict:
        """What an answer that goes on to this question leads to: the question, or its end when there is nothing to choose."""
        q, answers = given["questions"][key], []
        for a in q["answers"]:
            if a.get("for", name) != name:
                continue
            to = {"leave": a["leave"]} if "leave" in a else add(a["then"]) if "then" in a else {"is": leads(a["is"])}
            if to.get("then") or to.get("is") or to.get("leave"):
                answers.append({"say": a["say"], "example": a["example"], **to})
        unsure = leads(q.get("unsure"))
        if len(answers) < 2:
            return {"is": unsure or (answers[0].get("is", "") if answers else "")}
        out[key] = {"ask": q["ask"], "help": q.get("help", ""), "answers": answers, "unsure": unsure}
        return {"then": key}

    add(given["first"])
    return {"first": given["first"], "kinds": given["kinds"], "questions": out, "follows": {x: text for c, text in given["follows"].items() if (x := known(c))}}


def describe(config: Config) -> str:
    """The choices, in words."""
    now = config.foundation
    out = [f"This project builds on: {CHOICES[now].title}." if now else "This project has no foundation, and it doesn't need one.", ""]
    for name, f in CHOICES.items():
        out.append(f"{name}  {f.title}")
        rows = [("Suits", f.suits), ("Consider", f.costs),
                ("Version", ", ".join(f"{PARTS[p].title} {PARTS[p].version} ({PARTS[p].license})" for p in f.parts))]
        out += [textwrap.fill(text, 100, initial_indent=f"     {label + ':':<10}", subsequent_indent=" " * 15) for label, text in rows]
        out.append("")
    out.append("Choose one with: termloom external foundation cco" if not now else "Take it away with: termloom external foundation none")
    out.append("When it helps, and when not: https://mluttikh.github.io/termloom/guides/engineers/foundation/")
    return "\n".join(out)


def choose(config: Config, name: str) -> list[str]:
    """Set the project's foundation ("none": take it away), with its copies. Returns what was done, in sentences.
    Everything is checked first: when it can't be done, nothing has changed."""
    from . import external

    wanted = CHOICES[name].parts if name != "none" else ()
    old = CHOICES[config.foundation].parts if config.foundation else ()
    drop = [e for p in old if p not in wanted and (e := entry(config, p))]
    _refuse_used(config, drop)
    for p in wanted:
        if not entry(config, p):
            _refuse_prefix(config, p)

    _write_setting(config, "" if name == "none" else name)
    config.foundation = "" if name == "none" else name
    out = []
    for e in drop:
        external.remove(config, e.prefix)
        config.external.remove(e)
        out.append(f"Removed {e.title} ({e.file}).")
    for p in wanted:
        part, e = PARTS[p], entry(config, p)
        if e and (config.root / e.file).is_file():  # never another version unasked, nor over a copy that somebody added
            out.append(f"{e.title}{' ' + e.version if e.version else ''} was already in {e.file}, and stays as it is."
                       + (f" termloom comes with version {part.version}. What it would change for you: termloom external update {e.prefix} --dry-run"
                          if newer(part.version, e.version) else ""))
            continue
        new = External(prefix=e.prefix if e else p, namespace=part.namespace, title=part.title, source=part.source, version=part.version)
        path = config.root / new.file
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes((FOLDER / f"{p}.ttl").read_bytes())
        external._write_config(config, new)
        config.external = [x for x in config.external if x.prefix != new.prefix] + [new]
        out.append(f"Added {part.title} {part.version} as '{new.prefix}' in {new.file} ({part.license}).")
    if name == "none":
        return [*out, "The project has no foundation now."]
    return [*out, f"The project builds on {CHOICES[name].title}. The editor offers the classes at Subclass of. A class without a place in it is fine.",
            f"Commit {CONFIG_FILE} and the folder external/."]


def newer(a: str, b: str) -> bool:
    """Whether version `a` is a later one than `b`, for versions of numbers with dots. Not when one of them isn't."""
    parts = [[int(x) for x in v.split(".")] if re.fullmatch(r"\d+(\.\d+)*", v) else [] for v in (a, b)]
    return bool(parts[0] and parts[1]) and parts[0] > parts[1]


def _refuse_prefix(config: Config, part: str) -> None:
    taken = config.all_prefixes().get(part)
    if taken and taken != PARTS[part].namespace:
        raise ConfigError(f"The prefix '{part}' already means <{taken}> in this project, and {PARTS[part].title} needs it.")


def _refuse_used(config: Config, drop: list[External]) -> None:
    """Classes would lose their place, so say which instead."""
    if not drop:
        return
    from .project import load_project

    project = load_project(config)
    for e in drop:
        files = sorted(config.rel(path) for path, g in project.files.items()
                       if any(str(n).startswith(e.namespace) for t in g for n in t))
        if files:
            more = f" and {len(files) - 3} more" if len(files) > 3 else ""
            raise ConfigError(f"{e.title} is in use, in {', '.join(files[:3])}{more}. Change those first; nothing was changed.")


def _write_setting(config: Config, name: str) -> None:
    path = config.root / CONFIG_FILE
    lines = path.read_text(encoding="utf-8").rstrip("\n").split("\n")
    at = next((i for i, line in enumerate(lines) if re.match(r"foundation\s*:", line)), None)
    if at is not None and name:
        lines[at] = f"foundation: {name}"
    elif at is not None:
        start = at - 1 if at and lines[at - 1].startswith(SIGN) else at
        if start and not lines[start - 1].strip():
            start -= 1
        del lines[start:at + 1]
    elif name:
        lines += ["", COMMENT, f"foundation: {name}"]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
