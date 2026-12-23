"""Pattern forms: files in patterns/ that describe a kind of term or class to make many of. The pattern is
read and filled in by the engine (editor/patterns.js), for the editor and for `termloom new-from-pattern`."""

from __future__ import annotations

from pathlib import Path

import yaml

from ..files.config import Config

PATTERNS_DIR = "patterns"


def pattern_paths(config: Config) -> list[Path]:
    folder = config.root / PATTERNS_DIR
    if not folder.is_dir():
        return []
    return sorted(p for p in folder.iterdir() if p.is_file() and p.suffix in (".yaml", ".yml"))


def read_patterns(config: Config) -> dict[str, object]:
    """{patterns/<name>.yaml: its content}; a file that isn't YAML is {"error": why}."""
    out: dict[str, object] = {}
    for p in pattern_paths(config):
        try:
            out[f"{PATTERNS_DIR}/{p.name}"] = yaml.safe_load(p.read_text(encoding="utf-8"))
        except yaml.YAMLError as e:
            out[f"{PATTERNS_DIR}/{p.name}"] = {"error": str(e).splitlines()[0]}
    return out


def check_patterns(config: Config) -> dict[str, list[str]]:
    """The problems of each pattern file, as the engine finds them."""
    from . import engine
    from .project_data import project_settings

    settings = project_settings(config)
    m = engine.module("patterns")
    out = {}
    for path, raw in read_patterns(config).items():
        if isinstance(raw, dict) and set(raw) == {"error"}:
            out[path] = [f"it isn't valid YAML: {raw['error']}"]
            continue
        out[path] = m.call("checkPattern", {"raw": raw, "path": path, "settings": settings})["problems"] if raw is not None else ["it is empty"]
    return out


def find_pattern(config: Config, ref: str) -> Path | None:
    """A pattern by its file name (with or without .yaml) or its path."""
    p = Path(ref)
    if p.is_file():
        return p
    for path in pattern_paths(config):
        if path.stem == ref or path.name == ref:
            return path
    return None


def rows_of(table: list[list[str]], fields: list[dict]) -> list[dict]:
    """Rows of a spreadsheet as {field id: value}: the first row names the fields, by id or title."""
    if not table:
        return []
    by_name = {}
    for f in fields:
        by_name[f["id"].lower()] = f["id"]
        by_name[str(f.get("title", "")).strip().lower()] = f["id"]
    head = [by_name.get(h.strip().lower(), "") for h in table[0]]
    return [{k: v for k, v in zip(head, r, strict=False) if k} for r in table[1:] if any(c.strip() for c in r)]
