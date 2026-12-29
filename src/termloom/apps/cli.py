"""Command-line interface: ``termloom <command>``. The commands are in commands/."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .. import __version__
from ..files.config import ConfigError, find_root, not_utf8
from .commands import assistants, checks, lookup, project, reviews, terms, website
from .renamed import new_name

#: Every command, as `termloom --help` and the documentation group them.
COMMANDS = {
    "Every day": [website.options_edit, lookup.options_find, lookup.options_show, terms.options_add, lookup.options_set, terms.options_rename,
                  checks.options_check, checks.options_guide, checks.options_explain],
    "Share": [checks.options_diff, reviews.options_propose, website.options_build, website.options_serve, website.options_release],
    "Project": [project.options_init, project.options_doctor, project.options_upgrade],
    "More": [terms.options_sheet, terms.options_external, terms.options_source, terms.options_data, website.options_convert,
             reviews.options_github, assistants.options_ai, reviews.options_ci],
}
EXAMPLES = """  termloom edit                                          open the editor in your browser
  termloom add term "Euro pallet" --broader Pallet       add a term
  termloom show Pallet                                   read what is there
  termloom check                                         find mistakes"""


class _Parser(argparse.ArgumentParser):
    """The help of `termloom` itself: its commands in groups."""

    groups: dict[str, list[tuple[str, str]]]

    def format_help(self) -> str:
        width = max(len(name) for commands in self.groups.values() for name, _ in commands)
        out = [f"{self.description}\n", "Usage: termloom [-C FOLDER] COMMAND ...\n"]
        for title, commands in self.groups.items():
            out += [title, *(f"  {name:{width}}  {what}" for name, what in commands), ""]
        out += ["Options", "  -C, --project FOLDER  the project (default: the nearest folder upwards with an ontology.yaml)",
                "  --version             show termloom's version", "", "Examples", EXAMPLES, "",
                "Help for one command: termloom add term --help    Guide: https://mluttikh.github.io/termloom/", ""]
        return "\n".join(out)


def build_parser() -> _Parser:
    # The help texts are also the documentation's command reference (scripts/docs.py).
    p = _Parser(prog="termloom", description="Build a shared vocabulary with the people who know the subject.")
    p.add_argument("--version", action="version", version=f"termloom {__version__}", help="show termloom's version")
    p.add_argument("-C", "--project", help="project folder (default: the nearest folder upwards with an ontology.yaml)")
    sub = p.add_subparsers(dest="command", metavar="COMMAND", parser_class=argparse.ArgumentParser)
    p.groups = {}
    for title, commands in COMMANDS.items():
        before = len(sub._choices_actions)
        for options in commands:
            options(sub)
        p.groups[title] = [(a.dest, a.help or "") for a in sub._choices_actions[before:]]
    return p


def _which_file(args, exc: UnicodeDecodeError) -> str:
    """The file that couldn't be read as text: Python's error has its bytes, but not its name."""
    given = [Path(v) for v in vars(args).values() if isinstance(v, str)]
    root = find_root(Path(args.project) if args.project else None)
    for path in (*given, *(p for p in root.rglob("*") if p.suffix in (".ttl", ".md", ".yaml", ".yml", ".json", ".csv"))):
        if path.is_file() and path.stat().st_size == len(exc.object) and path.read_bytes() == exc.object:
            return str(path.relative_to(root)) if path.is_relative_to(root) else str(path)
    return "a file of the project"


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if said := new_name(argv):
        print(said, file=sys.stderr)
        return 2
    parser = build_parser()
    args = parser.parse_args(argv)
    if not args.command:
        parser.print_help()
        return 0
    try:
        return args.func(args)
    except (ConfigError, FileExistsError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2
    except UnicodeDecodeError as exc:
        print(f"Error: {_which_file(args, exc)} {not_utf8(exc)}", file=sys.stderr)
        return 2
    except Exception as exc:
        from ..changes.bundle import BundleError
        from ..files.names import AuthoringError
        from ..model.engine import EngineError
        from ..model.ontology import OntologyError
        from .api import ProjectError

        if isinstance(exc, (AuthoringError, BundleError, OntologyError, EngineError, ProjectError)):
            print(f"Error: {exc}", file=sys.stderr)
            return 2
        raise


if __name__ == "__main__":
    sys.exit(main())
