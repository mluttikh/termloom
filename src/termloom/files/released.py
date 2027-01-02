"""Which identifiers were in a release. The first release makes an identifier permanent, as from then on others may use it;
before that only the people who make the vocabulary do, so it can still change or go without a trace (editor/released.js).

Every identifier that a file of the vocabulary names at the tag of a release counts, which is a little more than those
described there, and never less. Git is asked, so a copy without the tags can't say: then every identifier counts."""

from __future__ import annotations

import re
import subprocess
from pathlib import Path

from .changelog import VERSION, releases
from .config import Config
from .project import IGNORED_DIRS, _blobs

_PREFIX = re.compile(r"(?mi)^\s*@?prefix\s+([\w.-]*):\s*<([^>]*)>")
_NAME = re.compile(r"<([^<>\s\"]+)>|(?<![\w:#.<-])([A-Za-z][\w.-]*|):([A-Za-z0-9](?:[\w.-]*[\w-])?)")


def tag_name(config: Config, version: str) -> str:
    """The Git tag of a release: v1.2.0, or <folder>-v1.2.0 for a project in a folder of a repository."""
    folder = config.github.path.strip("/").replace("/", "-")
    return f"{folder}-v{version}" if folder else f"v{version}"


def _git(root: Path, *args: str) -> str | None:
    try:
        r = subprocess.run(["git", *args], cwd=root, capture_output=True, text=True, encoding="utf-8")
    except FileNotFoundError:
        return None
    return r.stdout if r.returncode == 0 else None


def release_tags(config: Config) -> list[str]:
    """The tags of this project's releases. In a folder that `github.path` doesn't name, v1.2.0 is a tag of something else."""
    where = _git(config.root, "rev-parse", "--show-prefix")
    if where is None or (where.strip() and not config.github.path.strip("/")):
        return []
    start = tag_name(config, "")
    return [t for t in (_git(config.root, "tag", "--list", f"{start}*") or "").split("\n")
            if VERSION.fullmatch(t.removeprefix(start)) and t.startswith(start)]


def names_in(text: str, config: Config, prefixes: dict[str, str] | None = None) -> set[str]:
    """The identifiers of the vocabulary that a text names, in full or as prefix:name; a Turtle text says its own prefixes."""
    own = {**(prefixes or {}), **dict(_PREFIX.findall(text))}
    spaces = (config.base_iri, config.ontology_ns, config.individuals_ns)
    found = {m[1] or own.get(m[2], "") + m[3] for m in _NAME.finditer(text) if m[1] or m[2] in own}
    return {iri for iri in found if iri.startswith(spaces) and iri not in spaces}


def released(config: Config) -> list[str] | None:
    """The identifiers that were in a release, in order; [] when there is no release yet. None when that can't be said:
    the vocabulary was published before it came into termloom, or the tag of its last release isn't here."""
    tags = release_tags(config)
    known = {config.version, *(v for v, _ in releases(config.root))} - {""}
    if not tags:
        return None if known or config.published_before else []
    if config.version and tag_name(config, config.version) not in tags:
        return None
    top = Path((_git(config.root, "rev-parse", "--show-toplevel") or "").strip())
    where = (_git(config.root, "rev-parse", "--show-prefix") or "").strip()
    outside = {e.file for e in config.external}
    blobs: dict[str, None] = {}
    for tag in tags:
        for line in (_git(top, "ls-tree", "-r", "-z", tag, "--", where or ".") or "").split("\0"):
            about, _, path = line.partition("\t")
            rel = path.removeprefix(where)
            if path.endswith(".ttl") and rel not in outside and not any(x in IGNORED_DIRS for x in rel.split("/")[:-1]):
                blobs[about.split()[2]] = None
    out: set[str] = set()
    for data in _blobs(top, list(blobs)).values():
        out |= names_in(data.decode("utf-8", errors="replace"), config)
    return sorted(out)
