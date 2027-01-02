"""Who changed what, from Git: the history of a file, for the editor and the website.

The website reads the whole history in one pass (``project_history``); the local editor asks for one
file at a time (``file_history``). Without Git, or in a shallow clone, the history is just shorter.
"""

from __future__ import annotations

import re
import subprocess
from dataclasses import asdict, dataclass, field
from pathlib import Path

SEP = "\x1f"  # between the fields of a commit
START = "\x1e"  # before each commit
FORMAT = START + SEP.join(["%H", "%aI", "%an", "%ae", "%s", "%(trailers:key=Co-authored-by,valueonly,separator=%x1d)"])
CO_AUTHOR = re.compile(r"^\s*(.*?)\s*<([^>]*)>\s*$")


@dataclass
class Change:
    sha: str
    date: str  # ISO 8601
    author: str
    message: str  # the first line
    co_authors: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return asdict(self)


def is_bot(name: str, email: str = "") -> bool:
    n, e = name.lower(), email.lower()
    return n.endswith("[bot]") or e.endswith("[bot]@users.noreply.github.com") or n in {"github-actions", "dependabot"} \
        or e.startswith("noreply@") or "noreply@anthropic.com" in e


def _git(root: Path, *args: str) -> str | None:
    try:
        r = subprocess.run(["git", *args], cwd=root, capture_output=True, text=True, encoding="utf-8")
    except FileNotFoundError:
        return None
    return r.stdout if r.returncode == 0 else None


def read_versions(root: Path, wanted: list[tuple[str, str]]) -> dict[tuple[str, str], str]:
    """Files as they were: {(commit, path from the repository's root): text}, for those that were there. One `git
    cat-file` for all of them, so that asking for many is as fast as for one."""
    asked = [w for w in dict.fromkeys(wanted) if "\n" not in w[1]]
    if not asked:
        return {}
    try:
        r = subprocess.run(["git", "cat-file", "--batch"], cwd=root, capture_output=True,
                           input="".join(f"{sha}:{path}\n" for sha, path in asked).encode("utf-8"))
    except FileNotFoundError:
        return {}
    found, data, at = {}, r.stdout, 0
    for key in asked:
        end = data.find(b"\n", at)
        if end < 0:
            break
        head = data[at:end].split(b" ")
        at = end + 1
        if len(head) == 3 and head[2].isdigit():  # else "<name> missing"
            size = int(head[2])
            found[key] = data[at:at + size].decode("utf-8", errors="replace").replace("\r\n", "\n")
            at += size + 1
    return found


def _commits(out: str) -> list[tuple[Change, list[str]]]:
    """Commits of `git log --format=FORMAT [--name-only]`, each with the files it touched."""
    found = []
    for chunk in out.split(START)[1:]:
        head, _, names = chunk.partition("\n")
        sha, date, name, email, subject, trailers = (head.split(SEP) + [""] * 6)[:6]
        co = []
        for t in filter(None, trailers.split("\x1d")):
            m = CO_AUTHOR.match(t)
            if m and not is_bot(m[1], m[2]):
                co.append(m[1])
        author = "" if is_bot(name, email) else name
        found.append((Change(sha, date, author, subject, co), [n for n in names.splitlines() if n.strip()]))
    return found


def file_history(root: Path, rel: str, limit: int = 30) -> list[Change]:
    """The commits that changed one file (following renames), newest first."""
    out = _git(root, "log", f"-n{limit}", "--follow", f"--format={FORMAT}", "--", rel)
    return [c for c, _ in _commits(out)] if out else []


def project_history(root: Path, folders: list[str]) -> dict[str, list[Change]]:
    """For each file under `folders` (paths relative to `root`), the commits that changed it, newest first.
    One `git log` for the whole project; renamed files keep the history of their old name."""
    top = _git(root, "rev-parse", "--show-toplevel")
    if top is None:
        return {}
    prefix = Path(root).resolve().relative_to(Path(top.strip()).resolve()).as_posix()
    prefix = "" if prefix == "." else prefix + "/"
    out = _git(root, "log", "--name-status", "-M", f"--format={FORMAT}", "--", *(folders or ["."]))
    if not out:
        return {}
    history: dict[str, list[Change]] = {}
    renamed: dict[str, str] = {}  # old path -> current path (the log runs from new to old)
    for change, lines in _commits(out):
        for line in lines:
            parts = line.split("\t")
            path = parts[-1]
            current = renamed.get(path, path)
            if parts[0].startswith("R") and len(parts) == 3:
                renamed[parts[1]] = current
            if not current.startswith(prefix):
                continue
            history.setdefault(current[len(prefix):], []).append(change)
    return history


def renames(root: Path, folder: str) -> dict[str, str]:
    """Files under `folder` that Git saw renamed: {old path: current path}, relative to `root`. A path that is
    there again is left out. Empty without Git."""
    top = _git(root, "rev-parse", "--show-toplevel")
    if top is None:
        return {}
    prefix = Path(root).resolve().relative_to(Path(top.strip()).resolve()).as_posix()
    prefix = "" if prefix == "." else prefix + "/"
    out = _git(root, "log", "--name-status", "-M", "--diff-filter=R", "--format=", "--", folder)
    found: dict[str, str] = {}
    for line in (out or "").splitlines():  # newest first: a later rename of the new name is already known
        parts = line.split("\t")
        if len(parts) != 3 or not parts[0].startswith("R"):
            continue
        old, new = parts[1], parts[2]
        if not (old.startswith(prefix) and new.startswith(prefix)):
            continue
        old, new = old[len(prefix):], new[len(prefix):]
        found.setdefault(old, found.get(new, new))
    return {old: new for old, new in found.items() if old != new and not (Path(root) / old).exists()}


def line_changes(root: Path, folder: str, line: str) -> dict[str, str]:
    """{file under `folder` as it is called now: the last commit that changed a line matching `line` (a regular
    expression) in it}, relative to `root`. A move without such a change doesn't count."""
    prefix = (_git(root, "rev-parse", "--show-prefix") or "").strip()
    out = _git(root, "-c", "core.quotepath=off", "log", "-M", "-G", line, "--name-status", "--format=" + START + "%H", "--", folder)
    if not out:
        return {}
    moved = renames(root, folder)
    found: dict[str, str] = {}
    for chunk in out.split(START)[1:]:
        sha, _, names = chunk.partition("\n")
        for row in names.splitlines():
            path = row.split("\t")[-1]
            if path and path.startswith(prefix):
                path = path[len(prefix):]
                found.setdefault(moved.get(path, path), sha.strip())
    return found


def contributors(changes: list[Change]) -> list[str]:
    """Everyone who wrote or co-wrote one of the changes, most changes first, without bots."""
    count: dict[str, int] = {}
    for c in changes:
        for name in {c.author, *c.co_authors} - {""}:
            count[name] = count.get(name, 0) + 1
    return sorted(count, key=lambda n: (-count[n], n.lower()))


def rename_case(root: Path, gone: list[str], written: list[str]) -> None:
    """Tell Git about files whose names changed only in upper/lower case: pallet.ttl (`gone`) is Pallet.ttl now (`written`).
    On Windows and macOS Git doesn't see that by itself, and would commit the old name. Paths are relative to `root`."""
    new = {p.lower(): p for p in written}
    for old in gone:
        now = new.get(old.lower())
        if not now or _git(root, "ls-files", "--", old) in (None, ""):
            continue
        _git(root, "rm", "--cached", "--force", "--quiet", "--", old)
        if _git(root, "cat-file", "-e", f"HEAD:./{now}") is None:
            _git(root, "add", "--intent-to-add", "--", now)
        else:  # put back: as in the last commit
            _git(root, "reset", "--quiet", "--", now)
