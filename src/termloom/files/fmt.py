"""Format Turtle files canonically (``termloom check --fix``)."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from .config import Config, not_utf8
from .project import iter_ttl_files
from .turtle import file_prefixes, parse_turtle, serialize


@dataclass
class FormatResult:
    path: Path
    changed: bool
    error: str = ""


def prefixes_for(config: Config, graph) -> dict[str, str]:
    prefixes = config.all_prefixes()
    for p, ns in file_prefixes(graph).items():
        if p not in prefixes and ns not in prefixes.values():
            prefixes[p] = ns
    return prefixes


def file_text(config: Config, graph) -> str:
    """A file with these statements, as termloom writes it."""
    return serialize(graph, prefixes_for(config, graph), config.languages)


def format_text(config: Config, text: str) -> str:
    return file_text(config, parse_turtle(text))


def format_files(config: Config, paths: list[Path] | None = None, check: bool = False) -> list[FormatResult]:
    from .external import files as external_files

    results = []
    external = set(external_files(config))  # other people's ontologies: termloom external add writes them
    for path in paths or [p for p in iter_ttl_files(config.root) if p.resolve() not in external]:
        try:
            original = path.read_text(encoding="utf-8")
        except UnicodeDecodeError as exc:
            results.append(FormatResult(path, False, f"The file could not be read: it {not_utf8(exc)}"))
            continue
        try:
            formatted = format_text(config, original)
        except Exception as exc:  # noqa: BLE001 (the file's problem, whatever it is: said in the result)
            results.append(FormatResult(path, False, (str(exc).strip() or type(exc).__name__).splitlines()[0]))
            continue
        changed = formatted != original
        if changed and not check:
            path.write_text(formatted, encoding="utf-8")
        results.append(FormatResult(path, changed))
    return results
