"""Sources from a list that somebody has already (`termloom sources --from references.bib`): CSL JSON or BibTeX, such as an export
from Zotero. editor/sourceimport.js reads the list and makes the plan; `write` of collect_sources.py writes it."""

from __future__ import annotations

from pathlib import Path

from ..files.config import Config

MOST = 50_000_000  # bytes


def plan_list(cfg: Config, path: Path, pick: dict[str, str] | None = None) -> dict:
    """What it would make (sourceimport.js plan). `pick`: {name: another name for it, or ""}, only these. Nothing is written.
    OSError or ValueError when the file can't be read."""
    from ..files.source_files import read_sources
    from ..model import engine

    if path.stat().st_size > MOST:
        raise ValueError(f"{path} is too large to be a list of sources.")
    raw = path.read_bytes()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1252", "replace")  # an older .bib file
    return engine.module("sourceimport").call("plan", {"text": text, "sourceFiles": read_sources(cfg.root), "pick": pick or {}})
