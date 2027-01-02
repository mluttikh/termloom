"""Releases: a version number for the vocabulary and ontology, release notes in sentences, and release files.

A release is a version others can rely on. `termloom release prepare 1.2.0` sets `version` in
ontology.yaml and adds the release notes (what changed since the last release, in sentences) to
CHANGELOG.md, as an ordinary change for a pull request. When that is merged, the Release workflow runs
`termloom release files`, which writes the release files (one Turtle file, JSON-LD, CSV and the SHACL
rules) and the notes, and creates the Git tag and the GitHub release with them.

The version appears in the published data as owl:versionInfo (on the ontology header and every module's
concept scheme) and owl:versionIRI <ontology IRI>/<version>, which the website sends on to the release (addresses.py).
"""

from __future__ import annotations

import re
import subprocess
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

from ..files.changelog import CHANGELOG, VERSION
from ..files.config import CONFIG_FILE, Config
from ..files.project import LoadedProject


class ReleaseError(Exception):
    pass


def tag_name(config: Config, version: str) -> str:
    """The Git tag of a release: v1.2.0, or <folder>-v1.2.0 for a project in a folder of a repository."""
    folder = config.github.path.strip("/").replace("/", "-")
    return f"{folder}-v{version}" if folder else f"v{version}"


def _key(version: str) -> tuple:
    numbers = re.split(r"[^\d.]", version)[0].strip(".").split(".")
    return tuple(int(n) for n in numbers) + (0,) * (3 - len(numbers)) + (0 if "-" in version else 1,)


def _git(root: Path, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run(["git", *args], cwd=root, capture_output=True, text=True)


def tag_exists(config: Config, tag: str) -> bool:
    return _git(config.root, "rev-parse", "-q", "--verify", f"refs/tags/{tag}").returncode == 0


# -- release notes in sentences ----------------------------------------------------------------------

def _quote(text: str) -> str:
    return text if text.startswith(("\"", "“")) else f"*{text}*"


def _field_sentence(name: str, old: list[str], new: list[str], many: str) -> str:
    if name == "status" and len(new) == 1:
        return f"is now {new[0]}" + (f" (was {old[0]})" if len(old) == 1 else "")
    if len(old) == 1 and len(new) == 1:
        return f"the {name} changed from {_quote(old[0])} to {_quote(new[0])}"
    parts = []
    if new:
        parts.append(f"added the {name if len(new) == 1 else many} {', '.join(_quote(x) for x in new)}")
    if old:
        parts.append(f"removed the {name if len(old) == 1 else many} {', '.join(_quote(x) for x in old)}")
    return " and ".join(parts)


def notes(base: LoadedProject | None, head: LoadedProject, previous: str = "") -> str:
    """What changed since `base` (the last release), in sentences, as Markdown. Without a base: a summary."""
    from ..changes.diff import compute_changes
    from ..model.ontology import classes, properties

    cfg = head.config
    if base is None:
        n_terms, n_classes, n_props = len(head.concepts()), len(classes(cfg, head.data)), len(properties(cfg, head.data))
        parts = [f"{n_terms} term{'s' if n_terms != 1 else ''}"]
        if n_classes or n_props:
            parts.append(f"{n_classes} class{'es' if n_classes != 1 else ''} and "
                         f"{n_props} propert{'ies' if n_props != 1 else 'y'}")
        modules = ", ".join(f"*{m.title}*" for m in cfg.modules)
        return f"The first release: {' and '.join(parts)}" + (f", in the modules {modules}." if modules else ".") + "\n"
    items = compute_changes(base, head)
    since = f" since {previous}" if previous else ""
    if not items:
        return f"No changes to the content{since}.\n"
    groups: dict[str, list[str]] = {"added": [], "changed": [], "removed": []}
    for item in items:
        name = item.title
        if item.kind == "added":
            text = f"- New {item.entity}{'' if item.curie else ':'} {name}"
            if item.parents:
                text += f", a kind of {', '.join(f'*{p}*' for p in item.parents)}"
            text += f": {item.definition}" if item.definition else "."
            groups["added"].append(text)
        elif item.kind == "removed":
            groups["removed"].append(f"- The {item.entity} {name} was removed." if item.curie else f"- This {item.entity} was removed: {name}.")
        else:
            said = "; ".join(_field_sentence(f.name, f.old, f.new, f.many) for f in item.fields)
            groups["changed"].append(f"- {name}: {said}." if said else f"- {name} changed.")
    counts = [f"{len(groups['added'])} new", f"{len(groups['changed'])} changed", f"{len(groups['removed'])} removed"]
    out = [f"{len(items)} change{'s' if len(items) != 1 else ''}{since}: {', '.join(counts)}.", ""]
    for key, title in (("added", "New"), ("changed", "Changed"), ("removed", "Removed")):
        if groups[key]:
            out += [f"### {title}", "", *groups[key], ""]
    return "\n".join(out).rstrip() + "\n"


# -- preparing a release -----------------------------------------------------------------------------

@dataclass
class Prepared:
    version: str
    previous: str
    tag: str
    notes: str
    files: list[Path] = field(default_factory=list)


def set_version(config: Config, version: str) -> Path:
    """Set `version` in ontology.yaml, keeping the rest of the file."""
    path = config.root / CONFIG_FILE
    text = path.read_text(encoding="utf-8")
    line = f"version: {version}"
    if re.search(r"(?m)^version:", text):
        text = re.sub(r"(?m)^version:.*$", line, text, count=1)
    else:
        text = re.sub(r"(?m)^(prefix:[^\n]*\n)",
                      rf"\1\n# The version of the last release (termloom release prepare sets it).\n{line}\n", text, count=1)
    path.write_text(text, encoding="utf-8")
    return path


def prepare(config: Config, version: str, today: date | None = None, dry_run: bool = False) -> Prepared:
    """Set the version and add the release notes to CHANGELOG.md. Changes only these two files; with `dry_run` nothing."""
    from ..files.project import load_project, load_project_at_revision

    version = version.strip().removeprefix("v")
    if not VERSION.fullmatch(version):
        raise ReleaseError(f"'{version}' isn't a version number such as 1.2.0.")
    previous = config.version
    if previous and version == previous:
        raise ReleaseError(f"{version} is the current version already.")
    if previous and VERSION.fullmatch(previous) and _key(version) < _key(previous):
        raise ReleaseError(f"{version} is lower than the current version, {previous}.")
    tag = tag_name(config, version)
    if tag_exists(config, tag):
        raise ReleaseError(f"The tag {tag} exists already.")
    head = load_project(config)
    if head.errors:
        raise ReleaseError("Some files can't be read; run 'termloom check' and fix them first.")
    base = None
    if previous and tag_exists(config, tag_name(config, previous)):
        base = load_project_at_revision(config, tag_name(config, previous))
    elif previous:
        raise ReleaseError(f"The last release, {previous}, has no tag {tag_name(config, previous)} here. "
                           "Run 'git fetch --tags' and try again.")
    text = notes(base, head, previous)
    changelog = config.root / CHANGELOG
    old = changelog.read_text(encoding="utf-8") if changelog.is_file() else ""
    intro = "# Changelog\n\nThe releases of this vocabulary, newest first (written by `termloom release prepare`).\n"
    body = old.split("\n## ", 1)[1] if "\n## " in old else ""
    head_part = old.split("\n## ", 1)[0].rstrip() + "\n" if "\n## " in old else (old.rstrip() + "\n" if old.strip() else intro)
    section = f"## {version} ({(today or date.today()).isoformat()})\n\n{text}"
    if dry_run:
        return Prepared(version, previous, tag, text, [config.root / CONFIG_FILE, changelog])
    changelog.write_text(head_part + "\n" + section + ("\n## " + body if body else ""), encoding="utf-8")
    files = [set_version(config, version), changelog]
    return Prepared(version, previous, tag, text, files)


def section(config: Config, version: str) -> str:
    """The release notes of `version` from CHANGELOG.md, without their heading ("" if there are none)."""
    path = config.root / CHANGELOG
    if not path.is_file():
        return ""
    for part in path.read_text(encoding="utf-8").split("\n## ")[1:]:
        heading, _, body = part.partition("\n")
        if heading.split(" ", 1)[0] == version:
            return body.strip() + "\n"
    return ""


# -- publishing on GitHub ----------------------------------------------------------------------------

CONTENT_TYPES = {".ttl": "text/turtle", ".jsonld": "application/ld+json", ".csv": "text/csv", ".json": "application/json"}


def publish(config: Config, api, files: list[Path], notes_text: str, target: str = "") -> dict | None:
    """Create the GitHub release (and with it the tag) for the current version, with the release files.
    Returns the release, or None when it exists already (nothing to do)."""
    from urllib.parse import quote

    from ..adapters.github_api import GitHubError

    tag = tag_name(config, config.version)
    try:
        api.request("GET", f"releases/tags/{quote(tag)}")
        return None
    except GitHubError as e:
        if e.status != 404:
            raise
    made = api.request("POST", "releases", {
        "tag_name": tag, "name": f"{config.title} {config.version}", "body": notes_text,
        **({"target_commitish": target} if target else {}),
    })
    upload = made["upload_url"].split("{", 1)[0]
    for f in files:
        api.request("POST", f"{upload}?name={quote(f.name)}",
                    upload=(f.read_bytes(), CONTENT_TYPES.get(f.suffix, "application/octet-stream")))
    return made


# -- release files -----------------------------------------------------------------------------------

def write_files(project: LoadedProject, out: Path) -> list[Path]:
    """The release files: <prefix>-<version>.ttl, .jsonld, .csv, -shapes.ttl (if there are SHACL rules) and
    -digest.json (the ontology digest, for tools that bind data to it: see digest.py)."""
    from .digest import write as write_digest
    from .site_files import write_downloads
    from .site_views import SiteViews

    cfg = project.config
    name = f"{cfg.prefix}-{cfg.version}" if cfg.version else cfg.prefix
    out.mkdir(parents=True, exist_ok=True)
    views = SiteViews(project)
    files = [out / f["name"] for f in write_downloads(views, out, name)]
    return [*files, write_digest(views, out / f"{name}-digest.json")]
