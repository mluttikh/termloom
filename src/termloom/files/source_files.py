"""The project's sources: one Markdown file each, sources/<key>.md, with the fields (type, title, date, ...) in its front
matter and, below them, what it is or why it matters. What the fields mean is in editor/sourcefiles.js, and the
checks in sourcechecks.js.

What others may see of a source follows from its `access`. Everything that termloom makes (the website, the downloads,
the answers to AI assistants, the editor) gets the sources through `shown`; only the checks read the files in full."""

from __future__ import annotations

import re
from pathlib import Path
from urllib.parse import quote

import yaml

SOURCES_DIR = "sources"
FILE = re.compile(r"sources/(?!readme\.md$)[A-Za-z0-9][A-Za-z0-9_-]*\.md", re.IGNORECASE)  # as isSourcePath in sourcefiles.js
INTERNAL = ("type", "genre", "title", "number", "language", "access", "owner", "replaced_by", "kept_for")  # an internal source: what it is, and whom to ask


def split_front_matter(text: str) -> tuple[str | None, str]:
    """(the front matter's YAML, the text after it); None without front matter."""
    text = text.replace("\r\n", "\n").replace("\r", "\n").lstrip("\ufeff")
    lines = text.split("\n")
    if lines[0].rstrip() != "---":
        return None, text
    end = next((i for i, line in enumerate(lines[1:], 1) if line.rstrip() in ("---", "...")), None)
    return (None, text) if end is None else ("\n".join(lines[1:end]), "\n".join(lines[end + 1:]))


def yaml_problem(e: yaml.YAMLError) -> str:
    mark = getattr(e, "problem_mark", None)
    said = getattr(e, "problem", None) or str(e).splitlines()[0]
    return f"{said} (line {mark.line + 2})" if mark else str(said)


def read_source(path: Path) -> dict:
    return parse_source(path.stem, path.read_text(encoding="utf-8", errors="replace"))


def parse_source(key: str, text: str) -> dict:
    """{key, path, data: {field: text or list of texts}, text, unread: [field], error}. Values are texts as they are written:
    version 3.10 isn't 3.1, and a date stays what it says."""
    out: dict = {"key": key, "path": f"{SOURCES_DIR}/{key}.md", "data": {}, "text": "", "unread": [], "error": ""}
    head, body = split_front_matter(text)
    out["text"] = body.strip()
    if head is None:
        return {**out, "error": "the file has no fields between --- and ---, such as type: book and title: The Craft of Research"}
    try:
        data = yaml.load(head, Loader=yaml.BaseLoader) or {}
    except yaml.YAMLError as e:
        return {**out, "error": yaml_problem(e)}
    if not isinstance(data, dict):
        return {**out, "error": "it isn't a list of fields (name: value)"}
    for k, v in data.items():
        if isinstance(v, str) or (isinstance(v, list) and all(isinstance(x, str) for x in v)):
            if v:
                out["data"][str(k)] = v
        else:
            out["unread"].append(str(k))
    return out


def read_sources(root: Path) -> list[dict]:
    """Every source of the project, in full (for the checks)."""
    folder = root / SOURCES_DIR
    files = sorted(folder.glob("*.md")) if folder.is_dir() else []
    return [read_source(f) for f in files if f.is_file() and not f.name.startswith(("_", ".")) and f.stem.lower() != "readme"]


def shown(source: dict) -> dict:
    """What others may see of it: {key, data, text}. Of an internal source its title, number and whom to ask, of a restricted one
    only that there is one. An access that isn't known counts as restricted."""
    data, access = source["data"], source["data"].get("access", "public")
    if source["error"] or "access" in source["unread"]:  # its access isn't known
        access = "restricted"
    if access == "public":
        return {"key": source["key"], "data": data, "text": source["text"]}
    if access == "internal":
        return {"key": source["key"], "data": {k: data[k] for k in INTERNAL if k in data}, "text": ""}
    return {"key": source["key"], "data": {"type": "other", "title": "A restricted source", "access": "restricted"}, "text": ""}


def shown_sources(root: Path) -> list[dict]:
    return [shown(s) for s in read_sources(root)]


REFERENCE = re.compile(r"\s*@([A-Za-z0-9][A-Za-z0-9_-]*)(?:\s*,\s*(\S.*?))?\s*", re.DOTALL)


def source_iri(base_iri: str, text: str) -> str:
    """The IRI for "@en-13698-1, clause 4.2", or "" for any other text (as sourcefiles.js sourceIri)."""
    m = REFERENCE.fullmatch(text)
    if not m:
        return ""
    place = quote(" ".join(m[2].split()), safe="!'()*-._~,:/") if m[2] else ""
    return f"{base_iri}{SOURCES_DIR}/{m[1]}" + (f"#{place}" if place else "")
