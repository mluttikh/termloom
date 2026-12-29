"""Where term files live inside a module folder, and moving them when a module's layout changes.

GitHub shows at most 1,000 files per folder (on its website and in its file-listing API), so a large
module stores its terms in sub-folders by first letter: vocab/<module>/p/pallet.ttl. Codes, and names that
begin alike, need more letters than one: vocab/<module>/3/0/30213100.ttl."""

from __future__ import annotations

import re
import subprocess
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass, replace
from pathlib import Path

from rdflib import RDF, SKOS, URIRef

from .config import CONFIG_FILE, LAYOUTS, MAX_LETTERS, Config, ConfigError, Module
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
    Files with several terms (or none) aren't term files; `termloom check --only tidy --fix` can split them."""
    return {path: ids[0] for path, ids in _module_files(config, module, graphs) if len(ids) == 1}


def shared_files(config: Config, module: Module, graphs: dict | None = None) -> list[Path]:
    """Files of a module that hold several terms."""
    return [path for path, ids in _module_files(config, module, graphs) if len(ids) > 1]


def planned_moves(config: Config, module: Module, graphs: dict | None = None,
                  files: dict[Path, str] | None = None) -> list[Move]:
    """The files that are not where the module's layout puts them (`files`: what term_files says, if known)."""
    moves = []
    for path, cid in (term_files(config, module, graphs) if files is None else files).items():
        target = config.root / module.term_file(cid)
        if path.resolve() != target.resolve():
            moves.append(Move(path, target))
    return moves


def letters_for(module: Module, ids: Iterable[str]) -> int:
    """How many letters `layout: by-letter` needs, so that no folder comes near GitHub's limit: the fewest, but never
    fewer than the module has now, so that a second run moves nothing back. When none is enough, one that gives the
    smallest folders."""
    ids = list(ids)

    def fullest(letters: int) -> int:
        places = replace(module, layout="by-letter", letters=letters)
        folders = Counter(places.term_file(cid).rsplit("/", 1)[0] for cid in ids)
        return max(folders.values(), default=0)

    choices = range(module.letters if module.layout == "by-letter" else 1, MAX_LETTERS + 1)
    return next((n for n in choices if fullest(n) < WARN_AT), min(choices, key=fullest))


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


def _move_in_index(root: Path, moves: list[Move]) -> None:
    """Tell Git about files that were moved, as `git mv` does: only the place changes, and an edit that wasn't staged
    stays unstaged. In one go, as a `git mv` for each file takes minutes for a module of 10,000 terms."""
    def git(*args: str, text: str | None = None) -> str:
        return subprocess.run(["git", *args], cwd=root, check=True, capture_output=True, input=text, encoding="utf-8").stdout

    prefix = git("rev-parse", "--show-prefix").rstrip("\n")
    known = {}
    for entry in filter(None, git("ls-files", "--stage", "--full-name", "-z").split("\0")):
        info, name = entry.split("\t", 1)
        known.setdefault(name, []).append(info.split())
    gone, there = [], []
    for m in moves:
        source, target = (prefix + p.relative_to(root).as_posix() for p in (m.source, m.target))
        for mode, sha, stage in known.get(source, []):
            if stage == "0":  # not one with a merge conflict: that is for a person
                gone.append(f"0 {'0' * len(sha)}\t{source}")
                there.append(f"{mode} {sha}\t{target}")
    if gone:  # first all old places, as one can be the new place of another file
        git("update-index", "-z", "--index-info", text="\0".join(gone + there) + "\0")
        subprocess.run(["git", "update-index", "-q", "--refresh"], cwd=root, capture_output=True)  # says 1 when files differ


def set_layout_in_config(config: Config, module_id: str, layout: str, letters: int = 1) -> None:
    """Write `layout:` and `letters:` into the module's entry in ontology.yaml, keeping the file's comments."""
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
    values = {"layout": None if layout == "flat" else layout,
              "letters": letters if layout == "by-letter" and letters > 1 else None}
    after = "path"
    for key, value in values.items():
        at = next((i for i in range(start + 1, end) if re.match(rf"^{indent}{key}:", lines[i])), None)
        if value is None:
            if at is not None:
                del lines[at]
                end -= 1
            continue
        if at is None:
            at = next((i for i in range(start + 1, end) if re.match(rf"^{indent}{after}:", lines[i])), end - 1) + 1
            lines.insert(at, "")
            end += 1
        lines[at] = f"{indent}{key}: {value}"
        after = key
    path.write_text("\n".join(lines), encoding="utf-8")


def relayout(config: Config, module_id: str, layout: str, dry_run: bool = False, letters: int | None = None) -> list[Move]:
    """Change a module's layout and move its term files accordingly (also in Git's index, so each term keeps its
    history). Ids and IRIs do not change. `letters`: for by-letter; without it, as many as the terms need."""
    if layout not in LAYOUTS:
        raise ConfigError(f"Unknown layout '{layout}' (use one of {', '.join(LAYOUTS)})")
    if letters is not None and layout != "by-letter":
        raise ConfigError("Only the layout by-letter has a number of letters")
    if letters is not None and not 1 <= letters <= MAX_LETTERS:
        raise ConfigError(f"The number of letters must be from 1 to {MAX_LETTERS}")
    module = config.module(module_id)
    files = term_files(config, module)
    if layout == "flat":
        letters = 1
    elif letters is None:
        letters = letters_for(module, files.values())
    moves = planned_moves(config, replace(module, layout=layout, letters=letters), files=files)
    targets: dict[str, Path] = {}
    sources = {m.source.resolve() for m in moves}
    for m in moves:  # never let two files end up at the same place (or one differing only in case)
        key = str(m.target).casefold()
        if key in targets or (m.target.exists() and m.target.resolve() not in sources):
            raise ConfigError(f"Can't move {m.source.relative_to(config.root)}: "
                              f"{m.target.relative_to(config.root)} is already taken.")
        targets[key] = m.target
    if dry_run:
        return moves
    waiting = []
    for m in moves:
        m.target.parent.mkdir(parents=True, exist_ok=True)
        if m.target.exists() and not m.target.samefile(m.source):  # taken by a file that moves too: step aside first
            waiting.append((m.source.rename(m.source.with_name(m.source.name + ".moving")), m.target))
        else:
            m.source.rename(m.target)
    for path, target in waiting:
        path.rename(target)
    if moves and _in_git(config.root):
        _move_in_index(config.root, moves)
    folder = config.root / module.path
    for d in sorted((p for p in folder.rglob("*") if p.is_dir()), key=lambda p: len(p.parts), reverse=True):
        if not any(d.iterdir()):
            d.rmdir()
    set_layout_in_config(config, module_id, layout, letters)
    module.layout, module.letters = layout, letters
    return moves
