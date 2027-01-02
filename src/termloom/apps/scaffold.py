"""``termloom init``: create a new ontology repository from templates."""

from __future__ import annotations

import json
import re
from collections.abc import Callable, Collection
from dataclasses import dataclass
from datetime import date
from pathlib import Path

import yaml

from .. import PACKAGE
from ..files.config import FOUNDATIONS, Config, ConfigError, iri_problem

TEMPLATE_DIR = PACKAGE / "templates" / "project"
RENAMES = {"_github": ".github", "gitignore": ".gitignore", "pre-commit-config.yaml": ".pre-commit-config.yaml"}


@dataclass(frozen=True)
class Part:
    """Files that a project gets when it switches something on, not at the start: `termloom upgrade` adds them."""

    files: tuple[str, ...]  # a name that ends with / is a folder
    on: Callable[[Config], bool]  # whether ontology.yaml switches it on
    about: str


PARTS = {
    "feedback-bot": Part(("feedback-bot/", ".github/workflows/notify-senders.yml"), lambda cfg: cfg.feedback.enabled,
                         "feedback without a GitHub account"),
    "ai": Part((".github/workflows/ai-suggestions.yml",), lambda cfg: cfg.ai.enabled, "AI suggestions as feedback issues"),
    "data": Part((".github/workflows/data.yml",), lambda cfg: bool(cfg.data), "a weekly look at the data sources"),
    "reasoner": Part((".github/workflows/reasoner.yml",), lambda cfg: bool(cfg.reasoner), "a reasoner on every pull request"),
}


def part_of(name: str) -> str:
    """The optional part that a file of the project belongs to, or "" when every project has it."""
    return next((key for key, part in PARTS.items() for f in part.files if name == f or (f.endswith("/") and name.startswith(f))), "")


def _default_spec() -> str:
    """What a new project's workflows install: termloom from PyPI, at this version's minor release (0.1.x for
    0.1.0), so its workflows keep matching the templates they were made from. A project moves up with
    TERMLOOM_SPEC (a repository variable) or by changing the default in its workflows."""
    from .. import __version__

    major, minor = __version__.split(".")[:2]
    return f"termloom~={major}.{minor}.0"


DEFAULT_SPEC = _default_spec()


def target_name(rel: Path) -> Path:
    """Where a template goes in the project: _github/... is .github/..."""
    return Path(*[RENAMES.get(part, part) for part in rel.parts])


def templates() -> dict[str, str]:
    """The files of a new project, as templates: {path in the project: text}."""
    return {target_name(src.relative_to(TEMPLATE_DIR)).as_posix(): src.read_text(encoding="utf-8")
            for src in sorted(TEMPLATE_DIR.rglob("*")) if src.is_file() and src.name != ".DS_Store"}


# Words in a title that say nothing about its subject.
_PLAIN = {"a", "an", "and", "de", "en", "for", "glossary", "het", "my", "of", "ontology", "our", "shared", "terms", "the", "van", "vocabulary", "words"}


def short_name(title: str) -> str:
    """A prefix for a vocabulary: a short word of its title, or the first letters of its words."""
    from ..files.names import slugify
    from ..files.namespaces import STANDARD_PREFIXES

    words = [w for w in slugify(title).split("-") if w]
    words = [w for w in words if w not in _PLAIN] or words
    name = words[0][:8] if len(words) == 1 else "".join(w[0] for w in words)[:6]
    if not name[0].isalpha():
        name = f"v{name}"
    return f"{name}v" if len(name) < 2 or name in STANDARD_PREFIXES or name in FOUNDATIONS else name


def prefix_problem(prefix: str) -> str:
    """Why `prefix` can't be the short name of the project's identifiers, or "" when it can."""
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]*", prefix):
        return f"The prefix '{prefix}' can't be used: take a few letters and digits, starting with a letter, such as {short_name(prefix)}."
    return ""


def yaml_text(text: str) -> str:
    """`text` as a value in a YAML file: as it is when YAML reads it back as the same text, else in quotes. A
    colon, a # or a word such as `no` would otherwise make it something else, or the file unreadable."""
    try:
        if yaml.safe_load(f"value: {text}\n") == {"value": text}:
            return text
    except yaml.YAMLError:
        pass
    return json.dumps(text, ensure_ascii=False)


def template_values(title: str, base_iri: str, prefix: str, repo: str = "", description: str = "",
                    tool_spec: str = DEFAULT_SPEC, host: str = "github.com") -> dict[str, str]:
    """What the templates' placeholders stand for in a project."""
    from ..files.config import GitHubConfig

    gh = GitHubConfig(repo=repo, host=host or "github.com")
    owner, _, name = (repo or "").partition("/")
    slug = "".join(ch if ch.isalnum() else "-" for ch in (name or prefix).lower()).strip("-") or "vocabulary"
    description = description or f"Shared vocabulary for {title}."
    return {
        "__TITLE__": title,
        "__TITLE_YAML__": yaml_text(title),
        "__DESCRIPTION__": description,
        "__DESCRIPTION_YAML__": yaml_text(description),
        "__BASE_IRI__": base_iri,
        "__PREFIX__": prefix,
        "__PREFIX_YAML__": yaml_text(prefix),
        "__REPO__": repo or "your-org/your-repo",
        "__TERMLOOM_SPEC__": tool_spec,
        "__SLUG__": slug,
        # On github.com the site lives at <owner>.github.io; elsewhere setup-github finds the address.
        "__ORIGINS__": f"https://{owner.lower()}.github.io" if owner and name and gh.hostname == "github.com" else "",
        "__API_URL__": gh.api_url,
        "__HOST__": gh.hostname,
        "__CREATED__": date.today().isoformat(),
    }


def init_project(
    target: Path,
    title: str,
    base_iri: str,
    prefix: str,
    repo: str = "",
    description: str = "",
    tool_spec: str = DEFAULT_SPEC,
    host: str = "github.com",
    force: bool = False,
    parts: Collection[str] = (),
    dry_run: bool = False,
) -> list[Path]:
    """Write the files of a new project, with these optional PARTS, and return them. `dry_run`: only say which."""
    if not base_iri.endswith(("/", "#")):
        base_iri += "/"
    if problem := iri_problem(base_iri):
        raise ConfigError(f"The base IRI {problem}. Every identifier starts with it, so choose an address that stays yours.")
    if problem := prefix_problem(prefix):
        raise ConfigError(problem)
    if (target / "ontology.yaml").exists() and not force:
        raise FileExistsError(f"{target / 'ontology.yaml'} already exists (use --force to overwrite templates)")
    values = template_values(title, base_iri, prefix, repo, description, tool_spec, host)
    written = []
    for name, text in templates().items():
        if (part := part_of(name)) and part not in parts:
            continue
        dest = target / name
        if dest.exists() and not force:
            continue
        written.append(dest)
        if dry_run:
            continue
        for key, value in values.items():
            text = text.replace(key, value)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(text, encoding="utf-8")
    if not dry_run:
        (target / "vocab").mkdir(exist_ok=True)
    return written
