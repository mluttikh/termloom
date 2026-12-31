"""``termloom upgrade``: bring the files termloom made in a project (workflows, issue forms, the feedback bot, ...) to
this version.

A file nobody changed is recognised by comparing it with the text every release gave it (templates/history.json, made by
scripts/template_history.py), whatever the project's title or address: those are placeholders in the templates. It gets
this version's text, with the same values. A file someone changed is left alone, and what is new in termloom's text is
shown; only the version a workflow installs is updated in it. The project's own files (YOURS), its terms and its articles
are never touched. Nothing is committed: Git shows what changed, and can undo it."""

from __future__ import annotations

import difflib
import json
import re
import subprocess
from collections.abc import Collection
from dataclasses import dataclass, field
from pathlib import Path

from .. import __version__
from ..files.config import CONFIG_FILE, Config
from ..files.views import canonical, read_views, without_map
from .renamed import by_hand, renamed
from .scaffold import DEFAULT_SPEC, PARTS, TEMPLATE_DIR, part_of, template_values, templates

HISTORY = TEMPLATE_DIR.parent / "history.json"
YOURS = {"README.md", "ontology.yaml", "shapes/vocabulary.ttl"}  # a start, for the project to go on with
WORKFLOWS = ".github/workflows"

_PLACEHOLDER = re.compile(r"__[A-Z_]+__")
# What a workflow installs when that is one version of termloom, or the versions of one minor release (~=0.12.0, ==0.12.*).
# "~=0.12" and Git addresses move by themselves.
_PIN = re.compile(r"\btermloom(?:(?P<up>~=)(\d+)\.(\d+)\.\d+|==(\d+)\.(\d+)(?P<patch>\.(?:\d+|\*))?)(?![\w.*])")

# site.network in ontology.yaml, with the comment that termloom wrote above it.
_NETWORK = re.compile(r"(?m)(^site:[^\n]*\n(?:[ \t#][^\n]*\n|\n)*?)(?:[ \t]+# true: the Network page,[^\n]*\n)?[ \t]+network:[^\n]*(?:\n|\Z)")


class UpgradeError(Exception):
    """Why the project can't be upgraded now, in words for people."""


@dataclass
class Change:
    """A file to write: `kind` is "version" (only what it installs), "renewed", "added", "owners" or "gone"
    (what the project still says about a part that termloom no longer has)."""

    name: str
    path: Path
    before: str
    after: str
    kind: str

    def diff(self) -> list[str]:
        lines = difflib.unified_diff(self.before.splitlines(), self.after.splitlines(), lineterm="", n=1)
        return [x for x in lines if not x.startswith(("---", "+++"))]


@dataclass
class Plan:
    pins: list[str]  # the versions the workflows install now: "0.10"
    changes: list[Change] = field(default_factory=list)
    kept: dict[str, list[str]] = field(default_factory=dict)  # changed by people -> what is new in termloom's text
    missing: list[str] = field(default_factory=list)  # not in the project, though its version of termloom made them
    spec: str = DEFAULT_SPEC  # what the workflows install afterwards


def _minor(version: str) -> tuple[int, int]:
    major, minor = version.split(".")[:2]
    return int(major), int(minor)


def behind(plan: Plan) -> list[str]:
    """The older versions of termloom that the workflows install."""
    return [p for p in plan.pins if _minor(p) < _minor(__version__)]


def _pins(text: str) -> set[str]:
    return {f"{m[2] or m[4]}.{m[3] or m[5]}" for line in text.splitlines() if not line.lstrip().startswith("#")
            for m in _PIN.finditer(line)}


def _repin(text: str) -> str:
    """`text` with this version of termloom where it installs an older one. Comments stay as they are."""
    major, minor = _minor(__version__)

    def new(m: re.Match) -> str:
        if m["up"]:
            return m[0] if (int(m[2]), int(m[3])) == (major, minor) else f"termloom~={major}.{minor}.0"
        return f"termloom=={major}.{minor}.*" if m["patch"] == ".*" else f"termloom=={__version__}"

    return "".join(line if line.lstrip().startswith("#") else _PIN.sub(new, line) for line in text.splitlines(keepends=True))


def _now(text: str) -> str:
    """A workflow's text with this version of termloom, and the names its commands have now."""
    return renamed(_repin(text))


def _values_in(template: str, text: str) -> dict[str, str] | None:
    """What the placeholders of `template` are in `text`, or None when `text` isn't made from it."""
    seen: set[str] = set()
    pattern, at = "", 0
    for m in _PLACEHOLDER.finditer(template):
        name = m[0].strip("_")
        pattern += re.escape(template[at:m.start()]) + (f"(?P={name})" if name in seen else f"(?P<{name}>[^\\n]*?)")
        seen.add(name)
        at = m.end()
    found = re.fullmatch(pattern + re.escape(template[at:]), text)
    return {f"__{k}__": v for k, v in found.groupdict().items()} if found else None


def _fill(template: str, values: dict[str, str]) -> str:
    return _PLACEHOLDER.sub(lambda m: values.get(m[0], m[0]), template)


def _news(was: str, now: str, theirs: str) -> list[str]:
    """What a changed file lacks of termloom's text: the lines that came ("+ ...") or went ("- ...") since `was`."""
    have = {line.rstrip() for line in theirs.splitlines()}
    out = []
    a, b = was.splitlines(), now.splitlines()
    for op, i, j, k, m in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if op != "equal":
            out += [f"- {x}" for x in a[i:j] if x.strip() and x.rstrip() in have]
            out += [f"+ {x}" for x in b[k:m] if x.strip() and x.rstrip() not in have]
    return out


def _read(path: Path) -> str | None:
    """A file's text with plain line ends, or None when it isn't there or isn't text."""
    try:
        return path.read_bytes().decode("utf-8").replace("\r\n", "\n")
    except (OSError, UnicodeDecodeError):
        return None


def _git(root: Path, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run(["git", *args], cwd=root, capture_output=True, text=True, encoding="utf-8")


def _new_in_a_fix(since: str, pin: str, repo: Path, path: Path) -> bool:
    """Whether a file that came in a fix release (0.14.3) is new to a project of that minor release. The pin (~=0.14.0) doesn't
    say which fix release made the project, but Git says whether the file was ever there: then somebody deleted it."""
    if _minor(since) != _minor(pin) or since.endswith(".0"):
        return False
    return _ever_there(repo, path) is False


def _ever_there(repo: Path, path: Path) -> bool | None:
    """Whether a commit had this file, or None when Git doesn't know."""
    seen = _git(repo, "log", "-1", "--format=%h", "--", str(path))
    return bool(seen.stdout.strip()) if seen.returncode == 0 else None


def _repo(cfg: Config) -> Path:
    top = _git(cfg.root, "rev-parse", "--show-toplevel")
    return Path(top.stdout.strip()) if top.returncode == 0 else cfg.root


def _github(cfg: Config, repo: Path) -> Path:
    """The folder with .github. GitHub reads it at the top of the repository, also when the project is in a folder of it.
    Workflows of something else there don't count."""
    return repo if any((repo / name).is_file() for name in templates() if name.startswith(WORKFLOWS)) else cfg.root


def plan(cfg: Config, add: Collection[str] = ()) -> Plan:
    """What `termloom upgrade` would do. `add`: the optional parts (scaffold.PARTS) to add, switched on or not."""
    repo = _repo(cfg)
    current = templates()
    github = _github(cfg, repo)

    def path_of(name: str) -> Path:
        return (github if name.startswith(".github/") else cfg.root) / name

    folder = path_of(WORKFLOWS)
    workflows = {f"{WORKFLOWS}/{f.name}": f for f in sorted(folder.iterdir()) if f.suffix in (".yml", ".yaml")} if folder.is_dir() else {}
    texts = {name: _read(f) or "" for name, f in workflows.items()}
    pins = sorted({p for text in texts.values() for p in _pins(text)}, key=_minor)
    if pins and _minor(pins[-1]) > _minor(__version__):
        raise UpgradeError(f"The project's workflows install termloom {pins[-1]}, which is newer than yours ({__version__}). "
                           "Upgrade termloom first: pip install --upgrade termloom (or: uv tool upgrade termloom).")
    out = Plan(pins)

    spec = DEFAULT_SPEC
    for text in texts.values():
        if m := re.search(r"vars\.TERMLOOM_SPEC \|\| '([^']+)'", text):
            spec = _repin(m[1])
            break
    values = template_values(cfg.title, cfg.base_iri, cfg.prefix, cfg.github.repo, cfg.description, spec, cfg.github.hostname)
    history = json.loads(HISTORY.read_text(encoding="utf-8"))
    parts = {key: [path_of(n) for n in current if part_of(n) == key] for key in PARTS}
    have = {key for key, paths in parts.items() if any(p.exists() for p in paths)}
    # Switched on, and never there: a part that somebody deleted stays deleted, unless they ask for it.
    new = {key for key, paths in parts.items() if key in add or (key not in have and PARTS[key].on(cfg) and not any(_ever_there(repo, p) for p in paths))}
    for name, template in current.items():
        part = part_of(name)
        if name in YOURS or (part and part not in have | new and not PARTS[part].on(cfg)):
            continue
        path, past = path_of(name), history.get(name, {"since": __version__, "older": []})
        text = _read(path)
        if text is None:
            if path.exists():
                out.kept[name] = []
            elif part in new or (pins and (_minor(past["since"]) > _minor(pins[0]) or _new_in_a_fix(past["since"], pins[0], repo, path))):
                # it came after the version the project is from
                out.changes.append(Change(name, path, "", _fill(template, values), "added"))
            else:
                out.missing.append(name)
            continue
        found = next((v for t in (template, *(x["text"] for x in reversed(past["older"]))) if (v := _values_in(t, text)) is not None), None)
        if found is None:
            made = next((x["text"] for x in past["older"] if not pins or _minor(pins[0]) <= _minor(x["to"])), template)
            out.kept[name] = _news(*(_repin(_fill(t, values)) for t in (made, template)), _now(text))
            after = _now(text) if name in workflows else text
        else:
            after = _repin(_fill(template, {**values, **found}))
        if after != text:
            only = after == _repin(text)  # not when a command has another name: with the old one the workflow stops
            out.changes.append(Change(name, path, text, after, "version" if only else "renewed"))
    for name, text in texts.items():  # the project's own workflows
        if name not in current and _now(text) != text:
            out.changes.append(Change(name, workflows[name], text, _now(text), "version" if _now(text) == _repin(text) else "renewed"))
    _owners(cfg, out)
    _gone(cfg, out)
    out.spec = spec
    return out


def _owners(cfg: Config, out: Plan) -> None:
    from ..changes.routing import CODEOWNERS, SIGN, codeowners

    path = cfg.root / CODEOWNERS
    text = _read(path)
    want = codeowners(cfg, text or "")
    if text and text != want and SIGN in text.splitlines()[0]:  # termloom wrote it
        out.changes.append(Change(CODEOWNERS, path, text, want, "owners"))


def _gone(cfg: Config, out: Plan) -> None:
    """The Map and the Network, which termloom had until 0.25: the setting site.network goes, and a saved map becomes a list."""
    path = cfg.root / CONFIG_FILE
    text = _read(path) or ""
    after = _NETWORK.sub(r"\1", text)
    if after != text:
        out.changes.append(Change(CONFIG_FILE, path, text, after, "gone"))
    for name, view in read_views(cfg).items():
        try:
            data = json.loads(view)
        except ValueError:
            continue
        if isinstance(data, dict) and "map" in data:
            out.changes.append(Change(name, cfg.root / name, view, canonical(without_map(data, {m.id for m in cfg.modules})), "gone"))


def left_to_do(cfg: Config, out: Plan) -> list[str]:
    """What a person still does after the upgrade."""
    from ..files.fmt import format_files

    todo = []
    if any(c.name.startswith(WORKFLOWS) for c in out.changes):
        todo.append("If the repository or organisation variable TERMLOOM_SPEC is set on GitHub, it decides which termloom the workflows "
                    "install: change it there.")
    if any(c.name.startswith("feedback-bot/") for c in out.changes):
        todo.append("Deploy the feedback bot: see feedback-bot/README.md." if all(c.kind == "added" for c in out.changes if c.name.startswith("feedback-bot/"))
                    else "If you use the feedback bot, deploy it again: see feedback-bot/README.md.")
    if stale := sum(r.changed for r in format_files(cfg, None, check=True)):
        todo.append(f"Run termloom check --fix: {stale} Turtle file{'s are' if stale > 1 else ' is'} not written as this version writes them.")
    readme = _read(cfg.root / "README.md") or ""
    if readme != _repin(readme):
        todo.append(f"README.md still says to install an older termloom: change that to {out.spec}.")
    written = {c.path: c.after for c in out.changes}
    folder = _github(cfg, _repo(cfg)) / WORKFLOWS
    for path in (*(sorted(folder.glob("*.y*ml")) if folder.is_dir() else ()), cfg.root / ".pre-commit-config.yaml", cfg.root / "AGENTS.md", cfg.root / "README.md"):
        if old := by_hand(written.get(path) or _read(path) or ""):
            todo.append(f"{cfg.rel(path)} uses old names of commands: {', '.join(f'{a} is now {b}' for a, b in old.items())}.")
    return todo


def check_undoable(cfg: Config, changes: list[Change]) -> None:
    """Raise UpgradeError unless Git can undo writing these files. Only new ones: nothing can be lost."""
    if all(c.kind == "added" for c in changes):
        return
    if _git(cfg.root, "rev-parse", "--show-toplevel").returncode != 0:
        raise UpgradeError("The project isn't in Git, so this couldn't be undone. Run git init and commit everything first.")
    status = _git(cfg.root, "status", "--porcelain", "-z", "--untracked-files=all", "--ignored", "--no-renames", "--", *(str(c.path) for c in changes))
    if status.returncode != 0:
        raise UpgradeError(f"Git couldn't say whether everything is committed: {status.stderr.strip()}")
    if dirty := [x[3:] for x in status.stdout.split("\0") if x]:
        raise UpgradeError("These files have changes that aren't committed, which would be lost: " + ", ".join(dirty) + ". Commit them first.")


def apply(changes: list[Change]) -> None:
    """Write the files, with the line ends they have."""
    for c in changes:
        crlf = c.path.is_file() and b"\r\n" in c.path.read_bytes()
        c.path.parent.mkdir(parents=True, exist_ok=True)
        c.path.write_bytes((c.after.replace("\n", "\r\n") if crlf else c.after).encode("utf-8"))


def render(p: Plan) -> str:
    """The plan in words, with the differences."""
    lines = [f"termloom upgrade: {'from ' + ' and '.join(p.pins) + ' ' if p.pins and p.pins != ['.'.join(__version__.split('.')[:2])] else ''}to {__version__}", ""]

    def part(title: str, body: list[str]) -> None:
        if body:
            lines.extend([title, *(f"  {x}" if x else "" for x in body), ""])

    by_kind = {k: [c for c in p.changes if c.kind == k] for k in ("version", "renewed", "added", "owners", "gone")}
    moves: dict[tuple[str, ...], list[str]] = {}  # the same lines in several workflows are said once
    for c in by_kind["version"]:
        moves.setdefault(tuple(x for x in c.diff() if not x.startswith(("@@", " "))), []).append(c.name)
    for diff, names in moves.items():
        part(f"Only the version it installs ({len(names)} file{'s' * (len(names) > 1)}):", [*names, "", *diff])
    for c in by_kind["renewed"]:
        part(f"Renewed: {c.name}", c.diff())
    part("Added:", [c.name for c in by_kind["added"]])
    for c in by_kind["owners"]:
        part(f"Made again from the stewards in ontology.yaml: {c.name}", c.diff())
    for c in by_kind["gone"]:
        part(f"The Map and the Network are gone, so this changes: {c.name}", c.diff())
    for name, news in p.kept.items():
        part(f"Left as it is, because it was changed here: {name}", ["New in termloom's version, to copy if you want it:", *news] if news else
             ["termloom has nothing new for it."])
    part("Not in your project, so left out:", p.missing)
    return "\n".join(lines).rstrip() + "\n"
