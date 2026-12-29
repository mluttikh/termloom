"""What every command does the same way: help with examples, a suggestion after a typing mistake, `--json`, `--dry-run` and the exit codes.
commands/ says what each command does; about.py says of each whether it writes, and shows its examples."""

from __future__ import annotations

import argparse
import contextlib
import difflib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Generator, Iterator
from pathlib import Path
from typing import Any

from ..files.config import CONFIG_FILE, find_root
from .about import ABOUT, GITHUB, OWN, SERVES, WRITES

#: Exit codes. 1 is also what Python itself gives when a program stops unexpectedly.
FINE, FOUND, WRONG, OFFLINE = 0, 1, 2, 3
CODES = {FINE: "it did what you asked, and found nothing wrong",
         FOUND: "it looked, and there is something to do: a check failed, a search found nothing, or you answered no",
         WRONG: "it couldn't start: a wrong option, a name or file that isn't there, or a setting that is missing. Nothing was changed",
         OFFLINE: "GitHub or another website couldn't be reached, didn't let you in, or refused"}
JSON_HELP = "for programs: give the result as JSON; messages go to standard error"
DRY_HELP = "only show what would change"
#: What people type that has another name here.
OTHER_WORDS = {"--synonym": "--other-name", "--alt-label": "--other-name", "--label": "--name", "--overwrite": "--force", "--parent": "--broader",
               "--output": "--out", "--out": "--output"}
#: Folders that are no part of the vocabulary.
ASIDE = {".git", "dist", ".termloom", "node_modules", ".venv", "venv", "__pycache__"}


class Stop(Exception):
    """A command can't go on: what to say, and the exit code."""

    def __init__(self, message: str, code: int = WRONG):
        super().__init__(message)
        self.code = code


def tell(args, **said) -> None:
    """The result for `--json`."""
    args.result.update(said)


def code_of(exc: BaseException) -> int:
    """The exit code for an error: 3 when GitHub or another website is behind it, also when that was said in other words."""
    from urllib.error import URLError

    seen: BaseException | None = exc
    while seen is not None:
        if getattr(seen, "offline", False) or isinstance(seen, (URLError, ConnectionError, TimeoutError)):
            return OFFLINE
        seen = seen.__cause__
    return exc.code if isinstance(exc, Stop) else WRONG


# -- reading what somebody typed --------------------------------------------------------------------------


class Usage(Exception):
    """What was typed isn't a command that termloom knows."""

    def __init__(self, message: str, parser: argparse.ArgumentParser):
        super().__init__(message)
        self.parser = parser


def _near(word: str, known) -> str:
    known = list(known)
    if other := OTHER_WORDS.get(word):
        if other in known:
            return other
    longer = [k for k in known if len(word) > 3 and k.startswith(word)]
    return (longer or difflib.get_close_matches(word, known, 1, 0.6) or [""])[0]


class Command(argparse.ArgumentParser):
    """A command: no guessed abbreviations, its examples in the help, and errors that say what to type instead."""

    examples: tuple[str, ...] = ()

    def __init__(self, **kwargs: Any):
        kwargs["allow_abbrev"] = False
        super().__init__(**kwargs)

    def format_help(self) -> str:
        shown = "".join(f"\n  {x}" for x in self.examples)
        return super().format_help() + (f"\nexamples:{shown}\n" if shown else "")

    def error(self, message: str):
        if m := re.fullmatch(r"the following arguments are required: (.*)", message):
            message = f"it also needs: {m[1]}"
        raise Usage(message, self)

    def _check_value(self, action, value):
        try:
            super()._check_value(action, value)
        except argparse.ArgumentError:
            choices = [str(c) for c in action.choices]
            what = "/".join(action.option_strings) or action.metavar or action.dest
            if isinstance(action, argparse._SubParsersAction):
                said = f"there is no command '{value}'"
            else:
                said = f"{what} can't be '{value}'"
            if value == "json" and "--format" in action.option_strings:
                hint = "For JSON, use --json."
            elif near := _near(str(value), choices):
                hint = f"Did you mean {near}?"
            else:
                hint = "" if isinstance(action, argparse._SubParsersAction) and len(choices) > 10 else f"Choose from: {', '.join(choices)}."
            raise argparse.ArgumentError(None, f"{said}. {hint}".strip()) from None


def _options(parser) -> list[str]:
    return [o for a in parser._actions for o in a.option_strings]


def read(parser: Command, argv: list[str]):
    """The arguments; raises Usage with a hint for what nobody knows."""
    args, extra = parser.parse_known_args(argv)
    if not extra:
        return args
    leaf = getattr(args, "parser", parser)
    known = _options(leaf)
    for word in extra:
        name = word.partition("=")[0]
        if name in ("-C", "--project"):
            raise Usage(f"{name} goes before the command: termloom {name} FOLDER {leaf.prog.partition(' ')[2]}", leaf)
        if name.startswith("-") and len(name) > 1:
            near = _near(name, known)
            raise Usage(f"there is no option {name}." + (f" Did you mean {near}?" if near else ""), leaf)
    raise Usage(f"'{extra[0]}' is one word too many. Put a name of several words between quotes.", leaf)


def leaves(parser, name: tuple[str, ...] = ()) -> Iterator[tuple[str, Command]]:
    """Every command that does something, with its whole name: "sheet import"."""
    inner = next((a.choices for a in parser._actions if isinstance(a, argparse._SubParsersAction)), None)
    if inner is None:
        yield " ".join(name), parser
        return
    for part, sub in inner.items():
        yield from leaves(sub, (*name, part))


def equip(parser: Command) -> None:
    """Give every command its examples, `--json` and, when it writes, `--dry-run`."""
    for name, s in leaves(parser):
        about, has = ABOUT[name], _options(s)
        s.examples = about.examples
        if about.does in (WRITES, GITHUB, OWN) and "--dry-run" not in has:
            s.add_argument("--dry-run", action="store_true", help=DRY_HELP)
        if about.does != SERVES:
            s.add_argument("--json", action="store_true", help=JSON_HELP)
        s.set_defaults(called=name, parser=s)


# -- running it -------------------------------------------------------------------------------------------


def _files(root: Path) -> dict[str, tuple[int, int]]:
    """The project's files, each with what changes when it is written."""
    out = {}
    for folder, inner, names in os.walk(root):
        inner[:] = [d for d in inner if d not in ASIDE]
        for n in names:
            path = Path(folder, n)
            with contextlib.suppress(OSError):
                s = path.stat()
                out[path.relative_to(root).as_posix()] = (s.st_mtime_ns, s.st_size)
    return out


def _difference(before: dict, after: dict) -> dict[str, list[str]]:
    return {"added": sorted(after.keys() - before.keys()), "changed": sorted(k for k in after.keys() & before.keys() if after[k] != before[k]),
            "removed": sorted(before.keys() - after.keys())}


@contextlib.contextmanager
def _copy(root: Path) -> Generator[Path]:
    """The project in a temporary folder, which reads the same Git history."""
    with tempfile.TemporaryDirectory(prefix="termloom-") as tmp:
        top = Path(tmp).resolve()
        git = subprocess.run(["git", "rev-parse", "--show-prefix", "--absolute-git-dir"], cwd=root, capture_output=True, text=True) if shutil.which("git") else None
        place = top / root.name
        if git and git.returncode == 0:
            prefix, folder = git.stdout.split("\n")[:2]
            place = top / prefix if prefix else place
            place.mkdir(parents=True, exist_ok=True)
            (top / ".git" if prefix else place / ".git").write_text(f"gitdir: {folder}\n", encoding="utf-8")
        for here, there in zip((place, *place.parents), (root, *root.parents), strict=False):  # what lies beside it, such as ../mart/manifest.json
            if here == top:
                break
            here.parent.mkdir(parents=True, exist_ok=True)
            with contextlib.suppress(OSError):
                for x in there.parent.iterdir():
                    if x != there and x.name not in ASIDE and not (here.parent / x.name).exists():
                        (here.parent / x.name).symlink_to(x)
        shutil.copytree(root, place, symlinks=True, dirs_exist_ok=True, ignore=lambda _, names: ASIDE & set(names))
        locks = os.environ.get("GIT_OPTIONAL_LOCKS")
        os.environ["GIT_OPTIONAL_LOCKS"] = "0"  # reading the history from here leaves the project's own index alone
        try:
            yield place
        finally:
            if locks is None:
                del os.environ["GIT_OPTIONAL_LOCKS"]
            else:
                os.environ["GIT_OPTIONAL_LOCKS"] = locks


def _on_a_copy(args, about) -> int:
    """What a command would do: it does it to a copy of the project, and GitHub is asked but not told anything."""
    from ..adapters import github_api

    root = find_root(Path(args.project) if args.project else None)
    if not (root / CONFIG_FILE).is_file():
        return args.func(args)  # it says that there is no project
    with _copy(root) as copy:
        def as_here(text: str) -> str:
            return (text.replace(str(pretend), args.output) if pretend else text).replace(str(copy), str(root))

        out = Path(args.output).resolve() if getattr(args, "output", None) else None  # a file somebody named: not written either
        inside = out is not None and out.is_relative_to(root)
        pretend = copy / out.relative_to(root) if out and inside else copy.parent / ".output" / out.name if out else None
        if pretend and not inside:
            pretend.parent.mkdir()
        given = {**vars(args), **({"output": str(pretend)} if pretend else {}), "project": str(copy), "dry_run": False, **({"yes": True} if hasattr(args, "yes") else {})}
        before, said, errors = _files(copy), io.StringIO(), io.StringIO()
        github_api.rehearsal = [] if about.does == GITHUB else None
        try:
            with contextlib.redirect_stdout(said), contextlib.redirect_stderr(errors):
                code = args.func(argparse.Namespace(**given))
            told = github_api.rehearsal or []
        except Exception as exc:
            exc.args = tuple(as_here(a) if isinstance(a, str) else a for a in exc.args)
            raise
        finally:
            github_api.rehearsal = None
            sys.stderr.write(as_here(errors.getvalue()))
        files = _difference(before, _files(copy))
        args.result.update(json.loads(as_here(json.dumps(args.result, ensure_ascii=False))))
    tell(args, files=files, **({"github": told} if about.does == GITHUB else {}))
    if code:
        print(as_here(said.getvalue()), end="")
        return code
    if out and not inside:
        print(f"Would write {args.output}")
    for what, names in (("add", files["added"]), ("change", files["changed"]), ("remove", files["removed"])):
        for n in names:
            print(f"Would {what} {n}")
    for line in told:
        print(f"Would tell GitHub: {line}")
    print("Nothing was changed (--dry-run)." if told or (out and not inside) or any(files.values()) else "Nothing to change.")
    return code


def _run(args, about) -> int:
    dry = getattr(args, "dry_run", False)
    if dry and (about.does == GITHUB or (about.does == WRITES and (args.json or not about.previews))):
        return _on_a_copy(args, about)
    if not args.json or about.does not in (WRITES, GITHUB):
        return args.func(args)
    root = find_root(Path(args.project) if args.project else None)
    before = _files(root) if (root / CONFIG_FILE).is_file() else {}
    try:
        return args.func(args)
    finally:
        tell(args, files=_difference(before, _files(root)) if before else {"added": [], "changed": [], "removed": []})


class _Both(io.StringIO):
    """Standard error, kept as well: what went wrong is part of the JSON."""

    def __init__(self, real):
        super().__init__()
        self.real = real

    def write(self, text: str) -> int:
        self.real.write(text)
        return super().write(text)


def failed(message: str, code: int, as_json: bool) -> int:
    print(f"Error: {message}", file=sys.stderr)
    if as_json:
        print(json.dumps({"ok": False, "error": message}, ensure_ascii=False, indent=2))
    return code


def run(args) -> int:
    """Do what was asked. With --json, standard output has one JSON object and nothing else."""
    about = ABOUT[args.called]
    args.result = {}
    args.json = getattr(args, "json", False)
    if not args.json:
        return _run(args, about)
    errors = _Both(sys.stderr)
    with contextlib.redirect_stdout(sys.stderr), contextlib.redirect_stderr(errors):
        code = _run(args, about)
    result = {"ok": code == FINE, **({"dryRun": args.dry_run} if hasattr(args, "dry_run") else {}), **args.result}
    if code and errors.getvalue().strip():
        result.setdefault("error", errors.getvalue().strip().removeprefix("Error: "))
    print(json.dumps(result, ensure_ascii=False, indent=2, default=str))
    return code
