"""``termloom init``: create a new ontology repository from templates."""

from __future__ import annotations

import json
from pathlib import Path

import yaml

from .. import PACKAGE
from ..files.config import ConfigError, iri_problem

TEMPLATE_DIR = PACKAGE / "templates" / "project"
RENAMES = {"_github": ".github", "gitignore": ".gitignore", "pre-commit-config.yaml": ".pre-commit-config.yaml"}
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
) -> list[Path]:
    if not base_iri.endswith(("/", "#")):
        base_iri += "/"
    if problem := iri_problem(base_iri):
        raise ConfigError(f"The base IRI {problem}. Every identifier starts with it, so choose an address that stays yours.")
    if (target / "ontology.yaml").exists() and not force:
        raise FileExistsError(f"{target / 'ontology.yaml'} already exists (use --force to overwrite templates)")
    values = template_values(title, base_iri, prefix, repo, description, tool_spec, host)
    written = []
    for name, text in templates().items():
        dest = target / name
        if dest.exists() and not force:
            continue
        for key, value in values.items():
            text = text.replace(key, value)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(text, encoding="utf-8")
        written.append(dest)
    (target / "vocab").mkdir(exist_ok=True)
    return written
