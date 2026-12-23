"""Where term files live inside a module folder, and moving them when a module's layout changes.

GitHub shows at most 1,000 files per folder (on its website and in its file-listing API), so a large
module stores its terms in sub-folders by first letter: vocab/<module>/p/pallet.ttl."""

from __future__ import annotations

import re
import subprocess
from dataclasses import dataclass
from pathlib import Path

from rdflib import RDF, SKOS, URIRef

from .config import CONFIG_FILE, LAYOUTS, Config, ConfigError, Module
from .turtle import parse_turtle

GITHUB_FOLDER_LIMIT = 1000
WARN_AT = 800  # files in one folder; leaves room to grow while the layout is changed


@dataclass
class Move:
    source: Path
    target: Path


def _module_files(config: Config, module: Module, graphs: dict | None = None):
    """(path, ids of the terms in it) for every Turtle file of a module except module-level files and
    folders (_scheme.ttl, later _ontology.ttl and _ontology/)."""
    from .config import reserved_name

    folder = config.root / module.path
    for path in sorted(folder.rglob("*.ttl")) if folder.is_dir() else []:
        if reserved_name(path.relative_to(folder).parts[0]):
            continue
        try:
            g = graphs[path] if graphs and path in graphs else parse_turtle(path.read_text(encoding="utf-8"), str(path))
        except Exception:  # noqa: BLE001 (validate reports it; the file name is the best guess)
            yield path, [path.stem]
            continue
        yield path, [str(c)[len(config.base_iri):] for c in g.subjects(RDF.type, SKOS.Concept)
                     if isinstance(c, URIRef) and str(c).startswith(config.base_iri)]


def term_files(config: Config, module: Module, graphs: dict | None = None) -> dict[Path, str]:
    """The term files of a module, with the id of the term each one holds (`graphs`: files already parsed).
    Files with several terms (or none) aren't term files; `termloom tidy` can split them."""
    return {path: ids[0] for path, ids in _module_files(config, module, graphs) if len(ids) == 1}


def shared_files(config: Config, module: Module, graphs: dict | None = None) -> list[Path]:
    """Files of a module that hold several terms."""
    return [path for path, ids in _module_files(config, module, graphs) if len(ids) > 1]


def planned_moves(config: Config, module: Module, graphs: dict | None = None) -> list[Move]:
    """The files that are not where the module's layout puts them."""
    moves = []
    for path, cid in term_files(config, module, graphs).items():
        target = config.root / module.term_file(cid)
        if path.resolve() != target.resolve():
            moves.append(Move(path, target))
    return moves


def crowded_folders(config: Config, threshold: int | None = None) -> list[tuple[Path, int]]:
    """Folders with many term files (GitHub lists at most 1,000 files per folder)."""
    threshold = WARN_AT if threshold is None else threshold
    out = []
    for module in config.modules:
        folder = config.root / module.path
        if not folder.is_dir():
            continue
        for d in [folder, *(p for p in folder.rglob("*") if p.is_dir())]:
            n = sum(1 for p in d.iterdir() if p.is_file())
            if n >= threshold:
                out.append((d, n))
    return out


def _in_git(root: Path) -> bool:
    return subprocess.run(["git", "rev-parse", "--is-inside-work-tree"], cwd=root, capture_output=True).returncode == 0


def _tracked(root: Path, path: Path) -> bool:
    return subprocess.run(["git", "ls-files", "--error-unmatch", str(path)], cwd=root, capture_output=True).returncode == 0


def set_layout_in_config(config: Config, module_id: str, layout: str) -> None:
    """Write `layout:` into the module's entry in ontology.yaml, keeping the file's comments."""
    path = config.root / CONFIG_FILE
    lines = path.read_text(encoding="utf-8").split("\n")
    start = next((i for i, line in enumerate(lines) if re.match(rf"^\s*-\s+id:\s*['\"]?{re.escape(module_id)}['\"]?\s*$", line)), None)
    if start is None:
        raise ConfigError(f"Module '{module_id}' not found in {CONFIG_FILE}")
    indent = " " * (len(lines[start]) - len(lines[start].lstrip()) + 2)
    end = start + 1
    while end < len(lines) and (lines[end].startswith(indent) or not lines[end].strip()):
        end += 1
    while end > start + 1 and not lines[end - 1].strip():
        end -= 1
    for i in range(start + 1, end):
        if re.match(rf"^{indent}layout:", lines[i]):
            if layout == "flat":
                del lines[i]
            else:
                lines[i] = f"{indent}layout: {layout}"
            break
    else:
        if layout != "flat":
            after = next((i for i in range(start + 1, end) if re.match(rf"^{indent}path:", lines[i])), end - 1)
            lines.insert(after + 1, f"{indent}layout: {layout}")
    path.write_text("\n".join(lines), encoding="utf-8")


def relayout(config: Config, module_id: str, layout: str, dry_run: bool = False) -> list[Move]:
    """Change a module's layout and move its term files accordingly (with `git mv` where possible,
    so each term keeps its history). Ids and IRIs do not change."""
    if layout not in LAYOUTS:
        raise ConfigError(f"Unknown layout '{layout}' (use one of {', '.join(LAYOUTS)})")
    module = config.module(module_id)
    old = module.layout
    module.layout = layout
    moves = planned_moves(config, module)
    module.layout = old
    targets: dict[str, Path] = {}
    for m in moves:  # never let two files end up at the same place (or one differing only in case)
        key = str(m.target).casefold()
        if key in targets or (m.target.exists() and m.target.resolve() not in {x.source.resolve() for x in moves}):
            raise ConfigError(f"Can't move {m.source.relative_to(config.root)}: "
                              f"{m.target.relative_to(config.root)} is already taken.")
        targets[key] = m.target
    if dry_run:
        return moves
    git = _in_git(config.root)
    for m in moves:
        m.target.parent.mkdir(parents=True, exist_ok=True)
        if git and _tracked(config.root, m.source):
            subprocess.run(["git", "mv", str(m.source), str(m.target)], cwd=config.root, check=True, capture_output=True)
        else:
            m.source.rename(m.target)
    folder = config.root / module.path
    for d in sorted((p for p in folder.rglob("*") if p.is_dir()), key=lambda p: len(p.parts), reverse=True):
        if not any(d.iterdir()):
            d.rmdir()
    set_layout_in_config(config, module_id, layout)
    module.layout = layout
    return moves
